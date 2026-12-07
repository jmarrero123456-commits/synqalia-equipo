// Proveedor: API directa de Anthropic. Variables: ANTHROPIC_API_KEY, IA_MODELO_BASICO, IA_MODELO_AVANZADO,
// IA_BUSQUEDA_WEB_TIPO (opcional; por defecto web_search_20250305, la búsqueda básica, sin contenedor de código).
import { env } from '../../env.ts';
import { ErrorIA } from '../errores.ts';
import type { EventoModelo, Nivel, PeticionModelo, Proveedor, RespuestaModelo } from '../tipos.ts';

export function codigoDesdeError(status: number, tipo: string, msg: string): ErrorIA {
  const m = (msg || '').toLowerCase();
  if (m.includes('credit') || m.includes('billing') || m.includes('balance')) return new ErrorIA('servicio_no_disponible', 'proveedor_sin_saldo');
  if (status === 401 || status === 403) return new ErrorIA('configuracion', 'clave');
  if (status === 429) return new ErrorIA('demasiadas_peticiones', 'rate_limit');
  if (status === 529 || status >= 500 || m.includes('overloaded')) return new ErrorIA('saturada', tipo || String(status));
  if (status === 404 || (status === 400 && m.includes('model'))) return new ErrorIA('modelo', msg.slice(0, 200));
  if (status === 400 || status === 413) return new ErrorIA('peticion', msg.slice(0, 200));
  return new ErrorIA('interno', `${status} ${msg.slice(0, 200)}`);
}

// Cuerpo de la petición: la búsqueda en internet genérica se convierte en la herramienta de servidor de Anthropic.
function cuerpo(modelo: string, p: PeticionModelo, enDirecto = false) {
  const { busqueda_web, ...resto } = p;
  const tools = [...(resto.tools || [])];
  if (busqueda_web) {
    tools.push({
      type: env('IA_BUSQUEDA_WEB_TIPO') || 'web_search_20250305', name: 'web_search', max_uses: Math.max(1, Math.min(busqueda_web.max_usos || 5, 10)),
      user_location: { type: 'approximate', country: 'ES', timezone: 'Europe/Madrid' },
    });
  }
  return JSON.stringify({ model: modelo, ...resto, ...(tools.length ? { tools } : {}), ...(enDirecto ? { stream: true } : {}) });
}

const cabeceras = (key: string) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' });

function uso(u: any) {
  return {
    entrada: u?.input_tokens || 0, salida: u?.output_tokens || 0, cache_lectura: u?.cache_read_input_tokens || 0,
    cache_escritura: u?.cache_creation_input_tokens || 0, busquedas_web: u?.server_tool_use?.web_search_requests || 0,
  };
}

async function abrir(modelo: string, p: PeticionModelo, enDirecto: boolean): Promise<Response> {
  const key = env('ANTHROPIC_API_KEY');
  if (!key) throw new ErrorIA('configuracion', 'falta ANTHROPIC_API_KEY');
  let r: Response;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: cabeceras(key), body: cuerpo(modelo, p, enDirecto) });
  } catch (e) {
    throw new ErrorIA('saturada', 'red: ' + String((e as Error)?.message || e));
  }
  if (!r.ok) {
    const out: any = await r.json().catch(() => ({}));
    const err = codigoDesdeError(r.status, out?.error?.type || '', out?.error?.message || '');
    const ra = Number(r.headers.get('retry-after')) || 0;
    if (ra) err.reintentarEn = ra * 1000;
    throw err;
  }
  return r;
}

export const anthropic: Proveedor = {
  nombre: 'anthropic',
  configurado: () => !!env('ANTHROPIC_API_KEY'),
  busquedaWeb: () => env('IA_BUSQUEDA_WEB') !== 'no',
  modelo(nivel: Nivel) {
    return nivel === 'avanzado'
      ? (env('IA_MODELO_AVANZADO') || 'claude-opus-5-5')
      : (env('IA_MODELO_BASICO') || env('ANTHROPIC_MODEL') || 'claude-sonnet-5-5');
  },
  async llamar(modelo: string, p: PeticionModelo): Promise<RespuestaModelo> {
    const r = await abrir(modelo, p, false);
    const out: any = await r.json().catch(() => ({}));
    return { content: out.content || [], stop_reason: out.stop_reason || '', modelo: out.model || modelo, uso: uso(out.usage) };
  },

  // Respuesta en directo (SSE): va pasando el texto según se escribe y devuelve al final el mensaje completo,
  // con los mismos bloques que la llamada normal (texto con citas, herramientas, búsquedas y razonamiento).
  async llamarEnDirecto(modelo: string, p: PeticionModelo, alEvento: (e: EventoModelo) => void): Promise<RespuestaModelo> {
    const r = await abrir(modelo, p, true);
    if (!r.body) throw new ErrorIA('interno', 'sin cuerpo en la respuesta en directo');
    const bloques: any[] = [];
    const json: Record<number, string> = {};
    let stop = '', modeloReal = modelo, u: any = {};
    const lector = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    const procesar = (ev: any) => {
      switch (ev.type) {
        case 'message_start': modeloReal = ev.message?.model || modelo; u = { ...(ev.message?.usage || {}) }; break;
        case 'content_block_start': {
          const b = { ...ev.content_block };
          if (b.type === 'text') { b.text = b.text || ''; if (b.text) alEvento({ tipo: 'texto', texto: b.text }); }
          if (b.type === 'tool_use' || b.type === 'server_tool_use') json[ev.index] = '';
          if (b.type === 'thinking') b.thinking = b.thinking || '';
          bloques[ev.index] = b;
          break;
        }
        case 'content_block_delta': {
          const b = bloques[ev.index]; const d = ev.delta || {};
          if (!b) break;
          if (d.type === 'text_delta') { b.text += d.text; alEvento({ tipo: 'texto', texto: d.text }); }
          else if (d.type === 'input_json_delta') json[ev.index] += d.partial_json || '';
          else if (d.type === 'citations_delta') (b.citations ||= []).push(d.citation);
          else if (d.type === 'thinking_delta') b.thinking += d.thinking || '';
          else if (d.type === 'signature_delta') b.signature = (b.signature || '') + (d.signature || '');
          break;
        }
        case 'content_block_stop': {
          const b = bloques[ev.index];
          if (b && ev.index in json) {
            try { b.input = json[ev.index] ? JSON.parse(json[ev.index]) : {}; } catch { b.input = {}; }
            delete json[ev.index];
            if (b.type === 'server_tool_use' && b.name === 'web_search' && b.input?.query) alEvento({ tipo: 'busqueda', consulta: String(b.input.query) });
          }
          break;
        }
        case 'message_delta':
          if (ev.delta?.stop_reason) stop = ev.delta.stop_reason;
          u = { ...u, ...(ev.usage || {}) };
          break;
        case 'error': {
          const e = ev.error || {};
          throw codigoDesdeError(e.type === 'overloaded_error' ? 529 : 500, e.type || '', e.message || '');
        }
      }
    };
    for (;;) {
      const { value, done } = await lector.read();
      if (done) break;
      buf += value;
      let i: number;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const trozo = buf.slice(0, i); buf = buf.slice(i + 2);
        const datos = trozo.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
        if (!datos) continue;
        let ev: any; try { ev = JSON.parse(datos); } catch { continue; }
        procesar(ev);
      }
    }
    if (!stop) throw new ErrorIA('saturada', 'respuesta en directo cortada');
    return { content: bloques.filter(Boolean), stop_reason: stop, modelo: modeloReal, uso: uso(u) };
  },
};
