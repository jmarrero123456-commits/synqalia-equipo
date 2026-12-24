// Synqalia · función web-metricas (24/12/2026): visitas de las webs de marca (Google Analytics y Search Console) para Locations › Web.
//   GET  /web-metricas/callback        vuelta de Google al conectar (sin sesión; se valida con «state» firmado)
//   POST { op: 'panel', sitio, dias, refrescar }   administrador y marketing: datos del periodo
//   POST { op: 'conectar' }, { op: 'desconectar' } solo administrador
// Permisos que se piden a Google: solo lectura de Analytics y de Search Console. No puede cambiar nada.
// La respuesta de Google se guarda HORAS_LECTURA; si Google falla se enseña la última guardada, con aviso.
//
// Portable: solo fetch, Web Crypto y PostgreSQL. Variables de entorno: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_KEY,
// GOOGLE_WEB_REDIRECT_URI (opcional), APP_URL (opcional).
import { clienteServicio, usuarioDePeticion } from '../_shared/auth.ts';
import { cifrar, descifrar } from '../_shared/cifrado.ts';
import { env } from '../_shared/env.ts';
import { elegirSitio, fechasBusqueda, ordenar, ordenarBusquedas, PERIODOS, tandas } from './informe.ts';

const CLIENT_ID = env('GOOGLE_CLIENT_ID') ?? '';
const CLIENT_SECRET = env('GOOGLE_CLIENT_SECRET') ?? '';
const REDIRECT = env('GOOGLE_WEB_REDIRECT_URI') || `${env('SUPABASE_URL')}/functions/v1/web-metricas/callback`;
const APP_URL = (env('APP_URL') || 'https://app.synqalia.com').replace(/\/$/, '');
const LEER_GA = 'https://www.googleapis.com/auth/analytics.readonly';
const LEER_SC = 'https://www.googleapis.com/auth/webmasters.readonly';
const HORAS_LECTURA = 6;

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const db = () => clienteServicio();
class Aviso extends Error {} // mensajes que se pueden enseñar tal cual

async function sql<T>(q: PromiseLike<{ data: T; error: any }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data;
}
const audit = (company_id: string, accion: string, detalle: Record<string, unknown>) => sql(db().from('audit_log').insert({ company_id, accion, detalle }));

/* ---------- Google ---------- */
async function token(params: Record<string, string>) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...params }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error_description || j.error || 'token de Google'), { code: j.error });
  return j;
}
async function google(tok: string, url: string, body?: unknown) {
  const pide = () => fetch(url, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let r = await pide();
  if (r.status === 429 || r.status >= 500) { await new Promise((ok) => setTimeout(ok, 1500)); r = await pide(); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Google ${r.status}: ${j?.error?.message || r.statusText}`), { status: r.status });
  return j;
}
async function acceso(c: any): Promise<string> {
  try {
    const t = await token({ grant_type: 'refresh_token', refresh_token: await descifrar(c.refresh_token) });
    if (c.last_error) await sql(db().from('web_conexion').update({ last_error: null }).eq('id', c.id));
    return t.access_token;
  } catch (e) {
    if ((e as any).code !== 'invalid_grant') throw e;
    await sql(db().from('web_conexion').update({ last_error: 'revocado' }).eq('id', c.id));
    throw new Aviso('Google ha cortado la conexión. Hay que volver a conectar la cuenta.');
  }
}

async function leer(tok: string, sitio: any, dias: number) {
  const ga = `https://analyticsdata.googleapis.com/v1beta/properties/${sitio.ga_propiedad}:batchRunReports`;
  const informes = (await Promise.all(tandas(dias).map((t) => google(tok, ga, t)))).flatMap((r) => r.reports || []);
  const datos: Record<string, unknown> = ordenar(informes, sitio.paginas || []);
  try { // Search Console es un extra: si falla, lo de Analytics se enseña igual
    const { siteEntry } = await google(tok, 'https://www.googleapis.com/webmasters/v3/sites');
    const s = elegirSitio(siteEntry, sitio.dominio);
    if (s) {
      const u = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(s)}/searchAnalytics/query`, f = fechasBusqueda(dias);
      const [t, c] = await Promise.all([google(tok, u, f), google(tok, u, { ...f, dimensions: ['query'], rowLimit: 15 })]);
      datos.busquedas = ordenarBusquedas(t, c);
    }
  } catch (e) { console.error('web-metricas search console', (e as Error).message); datos.busquedas_error = true; }
  return datos;
}

async function panel(companyId: string, b: any, admin: boolean) {
  const [sitios, con] = await Promise.all([
    sql<any[]>(db().from('web_sitios').select('id,nombre,dominio,ga_propiedad,paginas').eq('company_id', companyId).eq('activo', true).order('id')),
    sql<any>(db().from('web_conexion').select('*').eq('company_id', companyId).maybeSingle()),
  ]);
  const dias = PERIODOS.includes(Number(b.dias)) ? Number(b.dias) : 28;
  const sitio = sitios.find((s) => s.id === Number(b.sitio)) || sitios[0];
  const r: Record<string, unknown> = { dias, sitios: sitios.map((s) => ({ id: s.id, nombre: s.nombre, dominio: s.dominio, propiedad: s.ga_propiedad })), sitio: sitio?.id ?? null,
    conexion: con ? { email: admin ? con.email : null, desde: con.connected_at, error: con.last_error } : null };
  if (!sitio || !con) return r;
  const vieja = await sql<any>(db().from('web_lecturas').select('datos,leido_at').eq('sitio_id', sitio.id).eq('dias', dias).maybeSingle());
  if (vieja && !b.refrescar && Date.now() - Date.parse(vieja.leido_at) < HORAS_LECTURA * 36e5) return { ...r, datos: vieja.datos, leido_at: vieja.leido_at };
  try {
    const datos = await leer(await acceso(con), sitio, dias), leido_at = new Date().toISOString();
    await sql(db().from('web_lecturas').upsert({ sitio_id: sitio.id, dias, datos, leido_at }));
    return { ...r, datos, leido_at };
  } catch (e) {
    console.error('web-metricas', (e as Error).message);
    const aviso = e instanceof Aviso ? e.message
      : (e as any).status === 403 ? 'La cuenta conectada no tiene permiso para leer esta propiedad de Google Analytics, o falta activar la API de Analytics en Google Cloud.'
      : 'Google no ha respondido. Vuelve a probar en unos minutos.';
    return { ...r, aviso, datos: vieja?.datos ?? null, leido_at: vieja?.leido_at ?? null };
  }
}

/* ---------- servidor ---------- */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = new URL(req.url);
  if (req.method === 'GET' && url.pathname.endsWith('/callback')) {
    const volver = (m: string) => Response.redirect(`${APP_URL}/?z=equipo&gw=${encodeURIComponent(m)}#resenas-marketing`, 302);
    try {
      // el «state» va cifrado y autenticado con TOKEN_KEY: nadie puede fabricarlo ni cambiar la empresa
      const st = await descifrar(String(url.searchParams.get('state') || '')).then((t) => JSON.parse(t)).catch(() => null);
      if (st?.f !== 'web-metricas' || !(st.e > Date.now()) || !String(url.searchParams.get('state')).startsWith('c1.')) return volver('La conexión con Google ha caducado. Vuelve a intentarlo.');
      if (url.searchParams.get('error')) return volver('No se ha autorizado la conexión con Google.');
      const t = await token({ grant_type: 'authorization_code', code: url.searchParams.get('code') || '', redirect_uri: REDIRECT });
      if (!String(t.scope || '').split(' ').includes(LEER_GA)) return volver('Falta marcar el permiso de Google Analytics. Vuelve a conectar y deja las casillas marcadas.');
      if (!t.refresh_token) return volver('Google no ha dado acceso permanente. Vuelve a conectar.');
      const info = await google(t.access_token, 'https://openidconnect.googleapis.com/v1/userinfo');
      const email = String(info.email || '').toLowerCase();
      await sql(db().from('web_conexion').upsert({ company_id: st.c, email, refresh_token: await cifrar(t.refresh_token), conectado_por: st.u, connected_at: new Date().toISOString(), last_error: null }, { onConflict: 'company_id' }));
      await audit(st.c, 'web_metricas_conectar', { por: st.u, cuenta: email });
      return volver('ok');
    } catch (e) {
      console.error('web-metricas callback', (e as Error).message);
      return volver('No se ha podido conectar con Google. Vuelve a intentarlo.');
    }
  }
  try {
    const b = await req.json().catch(() => ({})), op = String(b.op || '');
    const u = await usuarioDePeticion(req);
    if (!u || u === 'no_miembro') return json({ error: 'Inicia sesión de nuevo' }, 401);
    const admin = u.rol === 'admin';
    if (op === 'panel') {
      const marketing = admin || !!(await sql<any>(db().from('google_gestores').select('rol').eq('company_id', u.companyId).eq('email', u.email).eq('rol', 'marketing').maybeSingle()));
      if (!marketing) return json({ error: 'Solo el administrador y marketing' }, 403);
      return json(await panel(u.companyId, b, admin));
    }
    if (!admin) return json({ error: 'Solo un administrador puede gestionar la conexión con Google' }, 403);
    if (op === 'conectar') {
      if (!CLIENT_ID || !CLIENT_SECRET) return json({ error: 'Falta configurar GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET' }, 500);
      const state = await cifrar(JSON.stringify({ f: 'web-metricas', c: u.companyId, u: u.email, e: Date.now() + 15 * 60000 }));
      const q = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: `openid email ${LEER_GA} ${LEER_SC}`, access_type: 'offline', prompt: 'consent', state });
      return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` });
    }
    if (op === 'desconectar') {
      // no se revoca en Google: la revocación quitaría también el permiso de las fichas si es la misma cuenta
      await sql(db().from('web_conexion').delete().eq('company_id', u.companyId));
      await audit(u.companyId, 'web_metricas_desconectar', { por: u.email });
      return json({ ok: true });
    }
    return json({ error: 'Operación no válida' }, 400);
  } catch (e) {
    console.error('web-metricas', (e as Error).message);
    return json({ error: 'No se han podido leer los datos de la web' }, 500);
  }
});
