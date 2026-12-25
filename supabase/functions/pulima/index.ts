// Silaquia · función pulima (25/12/2026): firmar con Pulima. Opcional por empresa: sin clave guardada no hace ninguna llamada.
// Desplegar con verify_jwt = false: los avisos de Pulima llegan sin sesión y se comprueban con su firma.
//   POST /pulima/avisos/<conexión>      aviso de Pulima (cabecera Aviso-Firma)
//   POST { op } con la sesión de la persona: conectar { clave } y desconectar (administrador), recordar { id }, tick (procesar ya la cola)
//   POST { op } del administrador: opciones, autorizar (devuelve la dirección de Pulima) y terminar { codigo, estado }
//   POST formulario con sesión: op=enviar, local, nombre, firmantes (JSON) y pdf
//   POST { op: 'tick' } con x-cron-secret: el reloj de cada minuto
// La lógica está en _shared/firma (portable). Variables: TOKEN_KEY, y opcionales PULIMA_URL y PULIMA_AVISOS_URL. Para el botón «Activar»,
// PULIMA_CLIENTE_SECRETO (sin él solo se puede pegar la clave) y, si no valen las de fábrica, PULIMA_CLIENTE_ID, PULIMA_AUTORIZAR_URL,
// PULIMA_CANJE_URL y PULIMA_VUELTA_URL (la página pulima.html, tal como esté registrada en Pulima).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { clienteServicio, type Usuario, usuarioDePeticion } from '../_shared/auth.ts';
import { env } from '../_shared/env.ts';
import { almacen } from '../_shared/storage.ts';
import * as M from '../_shared/firma/motor.ts';
import { puedeAutorizar } from '../_shared/firma/pulima.ts';

const cors = {
  'Access-Control-Allow-Origin': env('APP_URL') || 'https://app.synqalia.com',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const db = clienteServicio(), st = almacen(db);
const m: M.Medios = {
  async rpc(f, a) { const { data, error } = await db.rpc(f, a); if (error) throw new Error(error.message); return data; },
  archivos: { subir: (cubo, ruta, bytes) => st.subir(cubo, ruta, bytes, 'application/pdf'), bajar: (r) => st.bajar(r), borrar: (r) => st.borrar(r) },
  avisosUrl: env('PULIMA_AVISOS_URL') || `${env('SUPABASE_URL')}/functions/v1/pulima`,
  vueltaUrl: env('PULIMA_VUELTA_URL') || `${(env('APP_URL') || 'https://app.synqalia.com').replace(/\/+$/, '')}/pulima.html`,
};
// Adelanta la cola sin hacer esperar a nadie; si no termina, la recoge el reloj
const adelantar = () => { M.tick(m).catch((e) => console.error('tick', e)); };
// Las preguntas de permiso se hacen con la sesión de la persona: lo decide la base de datos
async function suya(u: Usuario, f: string, a: Record<string, unknown>) {
  const cli = createClient(env('SUPABASE_URL')!, env('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: 'Bearer ' + u.token } } });
  const { data, error } = await cli.rpc(f, a);
  if (error) throw new Error(error.message);
  return data;
}

async function atender(req: Request): Promise<Response> {
  const aviso = /\/avisos\/([^/]+)$/.exec(new URL(req.url).pathname);
  if (aviso) {
    const s = await M.recibirAviso(m, aviso[1], req.headers.get('Aviso-Firma'), await req.text());
    if (s === 200) adelantar();
    return json({ bien: s === 200 }, s);
  }
  const form = (req.headers.get('content-type') || '').startsWith('multipart/form-data');
  if (form && Number(req.headers.get('content-length') || 0) > M.MAX_PDF + 200_000) throw new M.Aviso('El PDF pasa de 25 MB.');
  const cron = req.headers.get('x-cron-secret');
  if (cron) return await m.rpc('pulima_check_cron', { p: cron }) ? json({ hechos: await M.tick(m) }) : json({ error: 'No autorizado' }, 401);

  const u = await usuarioDePeticion(req);
  if (!u || u === 'no_miembro' || !u.companyId) return json({ error: 'Inicia sesión' }, 401);
  if (form) {
    const f = await req.formData(), pdf = f.get('pdf'), local = Number(f.get('local'));
    if (f.get('op') !== 'enviar' || !(pdf instanceof File)) throw new M.Aviso('Falta el PDF.');
    if (!Number.isInteger(local) || !await suya(u, 'firma_ext_puede', { p_local: local })) return json({ error: 'No puedes mandar a firmar documentos de este local.' }, 403);
    let firmantes; try { firmantes = JSON.parse(String(f.get('firmantes'))); } catch { throw new M.Aviso('Revisa los firmantes.'); }
    const id = await M.crear(m, u.companyId, u.email, { local, nombre: f.get('nombre'), firmantes, pdf: new Uint8Array(await pdf.arrayBuffer()) });
    adelantar();
    return json({ id });
  }
  const b = await req.json().catch(() => ({}));
  if (['conectar', 'desconectar', 'opciones', 'autorizar', 'terminar'].includes(b.op)) {
    if (u.rol !== 'admin') return json({ error: 'Solo un administrador puede hacerlo.' }, 403);
    if (b.op === 'opciones') return json({ activar: puedeAutorizar() });
    if (b.op === 'autorizar') return json({ url: await M.autorizar(m, u.companyId, u.email) });
    if (b.op === 'terminar') { const cuenta = await M.terminarAutorizacion(m, u.companyId, u.email, b); adelantar(); return json({ cuenta }); }
    if (b.op === 'conectar') return json({ cuenta: await M.conectar(m, u.companyId, u.email, b.clave) });
    await m.rpc('firma_ext_desconectar', { p_company: u.companyId, p_email: u.email });
    return json({ ok: true });
  }
  if (b.op === 'recordar') {
    // Con su sesión: la regla de la tabla solo le enseña los envíos que puede ver
    const cli = createClient(env('SUPABASE_URL')!, env('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: 'Bearer ' + u.token } } });
    const { data: e } = await cli.from('firma_envios').select('id').eq('company_id', u.companyId).eq('id', Number(b.id)).maybeSingle();
    if (!e) return json({ error: 'No tienes acceso a este envío.' }, 403);
    await M.recordar(m, u.companyId, e.id);
    await db.from('audit_log').insert({ company_id: u.companyId, owner: u.id, accion: 'firma_externa.recordar', detalle: { envio: e.id, por: u.email } });
    return json({ ok: true });
  }
  if (b.op === 'tick') { await M.tick(m); return json({ ok: true }); }
  return json({ error: 'Acción desconocida' }, 400);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  try { return await atender(req); } catch (e) {
    if (e instanceof M.Aviso) return json({ error: e.message }, 400);
    console.error((e as Error).message);
    return json({ error: 'Algo ha fallado. Prueba otra vez dentro de un rato.' }, 500);
  }
});
