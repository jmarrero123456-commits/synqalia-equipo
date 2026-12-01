// equipo-archivos: trae a Synqalia los adjuntos que siguen alojados en Monday (cola public.import_files).
// Solo un administrador con sesión puede lanzarlo. Descarga cada archivo, lo guarda en el bucket privado «equipo»
// y cambia en la ficha el enlace de Monday por la referencia interna «sq:equipo/<ruta>». Deja constancia en audit_log.
import { clienteServicio, usuarioDePeticion } from '../_shared/auth.ts';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const MIME: Record<string, string> = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', jpeg: 'image/jpeg', jpg: 'image/jpeg', png: 'image/png', dwg: 'application/acad' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const u = await usuarioDePeticion(req);
  if (!u || u === 'no_miembro') return json({ error: 'Sin sesión' }, 401);
  if (u.rol !== 'admin') return json({ error: 'Solo un administrador puede hacerlo' }, 403);
  const db = clienteServicio();
  const body = await req.json().catch(() => ({}));
  if (body.action === 'estado') {
    const { data } = await db.from('import_files').select('estado');
    const c = { pendiente: 0, hecho: 0, error: 0 } as Record<string, number>;
    for (const r of data || []) c[(r as any).estado]++;
    return json(c);
  }
  const { data: cola } = await db.from('import_files').select('*').in('estado', ['pendiente', 'error']).order('id').limit(40);
  const res = { hechos: 0, errores: [] as string[] };
  for (const f of (cola || []) as any[]) {
    try {
      const r = await fetch(f.src_url);
      if (!r.ok) throw new Error(`Monday respondió ${r.status}${r.status === 403 ? ' (enlace caducado)' : ''}`);
      const buf = new Uint8Array(await r.arrayBuffer());
      const ext = (f.path.split('.').pop() || '').toLowerCase();
      const up = await db.storage.from('equipo').upload(f.path, buf, { contentType: MIME[ext] || r.headers.get('content-type') || 'application/octet-stream', upsert: true });
      if (up.error) throw up.error;
      const { data: it } = await db.from('items').select('data').eq('id', f.item_id).single();
      const arr = ((it as any)?.data?.[f.col_key] || []) as string[];
      const ref = 'sq:equipo/' + f.path;
      const nd = { ...(it as any).data, [f.col_key]: arr.map((x) => x === f.old_url ? ref : x) };
      const { error: e2 } = await db.from('items').update({ data: nd }).eq('id', f.item_id);
      if (e2) throw e2;
      await db.from('import_files').update({ estado: 'hecho', error: null, done_at: new Date().toISOString() }).eq('id', f.id);
      res.hechos++;
    } catch (e) {
      const msg = String((e as any)?.message || e);
      await db.from('import_files').update({ estado: 'error', error: msg }).eq('id', f.id);
      res.errores.push(`${f.path}: ${msg}`);
    }
  }
  await db.from('audit_log').insert({ company_id: u.companyId || null, owner: u.id, accion: 'equipo_importar_adjuntos_monday', detalle: res }).then(() => {}, () => {});
  return json(res);
});
