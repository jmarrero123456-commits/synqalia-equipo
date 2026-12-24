// Synqalia · Visibilidad en asistentes de IA (23/12/2026). La pregunta en sí está en _shared/visibilidad/asistentes.ts.
//   tick     con cabecera x-cron-secret → segundo plano (vis_tick_llamar, cada 5 minutos si hay algo pendiente)
//   estado   administrador: qué claves faltan; el propietario de Synqalia ve además el gasto y lo pendiente de facturar
//   activar, pausar, reintentar, tope, facturar → solo el propietario (IA_PROPIETARIOS)
import { usuarioDePeticion, clienteServicio } from '../_shared/auth.ts';
import { env } from '../_shared/env.ts';
import { CLAVES, ErrorAsistente, resolver, type Consulta } from '../_shared/visibilidad/asistentes.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const propietarios = () => (env('IA_PROPIETARIOS') || 'j.marrero@correo-provalliance.es').toLowerCase().split(/[,;\s]+/).filter(Boolean);
async function rpc(fn: string, args: Record<string, unknown> = {}): Promise<any> {
  const { data, error } = await clienteServicio().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}
const faltan = () => Object.keys(CLAVES).filter((k) => !env(CLAVES[k]));

async function trabajar() {
  const lote: Consulta[] = await rpc('vis_tomar', { p_n: 8 });
  await Promise.all(lote.map(async (q) => {
    let r;
    try { r = await resolver(q); } catch (e) {
      console.error('visibilidad', q.asistente, (e as Error).message);
      return rpc('vis_fallar', { p_id: q.id, p_error: (e as Error).message, p_config: e instanceof ErrorAsistente && e.config });
    }
    await rpc('vis_guardar', { p_id: q.id, p: r });
  }));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const b = await req.json().catch(() => ({})), op = String(b.op || '');
    if (op === 'tick') {
      const { data } = await clienteServicio().from('vis_secretos').select('valor').eq('clave', 'cron_secret').maybeSingle();
      if (!data?.valor || req.headers.get('x-cron-secret') !== data.valor) return json({ error: 'No autorizado' }, 401);
      // se contesta enseguida y se sigue trabajando; en un servidor Node el proceso no se corta
      const t = trabajar().catch((e) => console.error('visibilidad', e.message)), rt = (globalThis as any).EdgeRuntime;
      if (rt?.waitUntil) rt.waitUntil(t); else await t;
      return json({ ok: true });
    }
    const u = await usuarioDePeticion(req);
    if (!u || u === 'no_miembro') return json({ error: 'Inicia sesión de nuevo' }, 401);
    const dueno = propietarios().includes(u.email);
    if (op === 'estado') {
      if (u.rol !== 'admin' && !dueno) return json({ error: 'Solo el administrador' }, 403);
      return json({ faltan: faltan(), propietario: dueno, coste: dueno ? await rpc('vis_coste', { p_company: u.companyId }) : null });
    }
    if (!['activar', 'pausar', 'reintentar', 'tope', 'facturar'].includes(op)) return json({ error: 'Operación no válida' }, 400);
    if (!dueno) return json({ error: 'Solo el propietario de Synqalia' }, 403);
    if (op === 'activar' && faltan().length) return json({ error: 'Faltan claves: ' + faltan().map((k) => CLAVES[k]).join(', ') }, 400);
    const p: Record<string, unknown> = {};
    if (op === 'tope') {
      p.tope_usd = Number(String(b.tope_usd).replace(',', '.'));
      if (!((p.tope_usd as number) > 0 && (p.tope_usd as number) <= 1000)) return json({ error: 'Escribe un tope entre 1 y 1.000 $' }, 400);
    }
    if (op === 'facturar') p.referencia = String(b.referencia || '');
    await rpc('vis_accion', { p_company: u.companyId, p_accion: op, p_por: u.email, p });
    return json({ ok: true });
  } catch (e) {
    console.error('visibilidad', (e as Error).message);
    return json({ error: (e as Error).message }, 500);
  }
});
