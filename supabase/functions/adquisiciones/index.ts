// synqalia · función «adquisiciones» (19/12/2026): servidor de la página del vendedor (vendedor.html).
// verify_jwt = false: el vendedor no tiene sesión de Synqalia. Cada petición lleva el token del enlace privado que le
// mandó el equipo; TODO se comprueba en las funciones SQL adq_v_* (enlace vigente, solo documentos pedidos de esa
// adquisición) y queda en audit_log.
// Acciones: ver {t} · subida {t, doc, nombre, tamano, mime} · adjuntar {t, doc, ref} · responder {t, doc, texto}
// Portable: solo fetch, variables de entorno y SQL estándar; Deno.serve se cambia por un servidor HTTP de Node.
import { clienteServicio } from '../_shared/auth.ts';
import { almacen, nombreSeguro } from '../_shared/storage.ts';
import { env } from '../_shared/env.ts';

const db = clienteServicio();
const st = almacen(db);
const cors = {
  'Access-Control-Allow-Origin': env('PORTAL_ORIGEN') || '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword', 'text/csv'];
const MAX_MB = 25;

async function rpc(fn: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(/no válido|caducado|no pedid|Demasiados|Escriba|Archivo no válido/.test(error.message) ? error.message : 'No se ha podido completar');
  return data;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  const b = await req.json().catch(() => ({}));
  const t = String(b.t || '');
  if (t.length < 30 || t.length > 100) return json({ error: 'Enlace no válido o caducado' }, 403);
  try {
    switch (String(b.action || '')) {
      case 'ver': return json(await rpc('adq_v_ver', { p_token: t }));
      case 'subida': {
        if (!MIMES.includes(String(b.mime || ''))) return json({ error: 'Suba un PDF, una imagen, un Excel o un Word' }, 400);
        if (!(Number(b.tamano) > 0) || Number(b.tamano) > MAX_MB * 1024 * 1024) return json({ error: `El archivo pasa de ${MAX_MB} MB` }, 400);
        const ruta = await rpc('adq_v_ruta', { p_token: t, p_doc: Number(b.doc) });
        return json(await st.urlSubida('equipo', String(ruta) + nombreSeguro(String(b.nombre || 'archivo'))));
      }
      case 'adjuntar': {
        const ref = String(b.ref || '');
        if (!(await st.existe(ref))) return json({ error: 'El archivo no ha llegado. Vuelva a intentarlo.' }, 400);
        await rpc('adq_v_adjuntar', { p_token: t, p_doc: Number(b.doc), p_ref: ref });
        return json({ ok: true });
      }
      case 'responder':
        await rpc('adq_v_responder', { p_token: t, p_doc: Number(b.doc), p_texto: String(b.texto || '') });
        return json({ ok: true });
      default: return json({ error: 'Acción desconocida' }, 400);
    }
  } catch (e) {
    const m = (e as Error).message || 'Error';
    return json({ error: m }, /no válido|caducado/.test(m) ? 403 : 400);
  }
});
