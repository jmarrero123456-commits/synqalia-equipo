// synqalia · Vera (02/12/2026): la asistente prepara las reuniones del día.
// Para cada reunión de la agenda de hoy (o de la fecha pedida) reúne lo que hay en Synqalia sobre ese tema y esas personas
// —correos, Teams, reuniones anteriores, tareas, notas, grabaciones y fichas de Equipo— y escribe una ficha corta:
// de qué va, qué se habló la última vez, qué está pendiente y qué conviene sacar. La guarda en personal_docs vera/<fecha>.
// Referencia: el agente de preparación de reuniones de monday CRM, pero con todos los entornos de Synqalia.
//
// POST { fecha?: 'YYYY-MM-DD', forzar?: boolean }  (sesión del usuario)
//  · Si ya está preparada y la agenda no ha cambiado, devuelve la guardada (no gasta IA).
// Las búsquedas usan la sesión del usuario (RLS: solo sus datos y sus grupos de trabajo). La IA pasa por el Motor IA común.
// El nombre de la asistente sale de la variable AGENTE_NOMBRE (por defecto «Vera»): cambiarlo no toca nada más.
// Portable: TypeScript estándar; los datos llegan por la API de la base de datos con la sesión del usuario.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { usuarioDePeticion, clienteServicio } from '../_shared/auth.ts';
import { env } from '../_shared/env.ts';
import { baseDatosSupabase } from '../_shared/db.ts';
import { preguntar, iaDisponible, textoDe, cuerpoError } from '../_shared/ia/motor.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_REUNIONES = 8;
const STOP = new Set(('para con los las del una unos unas que por sobre entre como este esta estos estas reunion reunión llamada call meeting ' +
  'seguimiento follow semanal mensual equipo sesion sesión punto puntos revision revisión update weekly team catch catchup with and the').split(' '));

const norm = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const limpiaTitulo = (t: string) => String(t || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
const terminosDe = (t: string) => [...new Set(norm(limpiaTitulo(t)).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 4 && !STOP.has(w)))].slice(0, 6);
const claveDe = (e: any) => String(e.enlace || `${e.inicio}|${e.titulo}`);
const addDias = (f: string, n: number) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const usr = await usuarioDePeticion(req);
  if (!usr) return json({ error: 'Inicia sesión', code: 'no_autorizado' }, 401);
  if (usr === 'no_miembro') return json({ error: 'No autorizado', code: 'no_autorizado' }, 403);
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  if (body.ping) return json({ available: iaDisponible() });

  const url = env('SUPABASE_URL')!;
  const admin = clienteServicio();
  const sb = createClient(url, env('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: 'Bearer ' + usr.token } } });
  const nombreAgente = env('AGENTE_NOMBRE') || 'Vera';

  // El Asistente (y Vera con él) solo para quien tiene ese módulo
  const { data: puede } = await admin.rpc('puede_modulo', { p_email: usr.email, p_mod: 'asistente' });
  if (!puede) return json({ error: 'No tienes activado el Asistente', code: 'no_autorizado' }, 403);

  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
  const fecha = DAY.test(String(body.fecha || '')) ? String(body.fecha) : hoy;

  // Agenda del día (la guarda la sincronización de Microsoft 365 o de Gmail)
  const { data: ag } = await sb.from('personal_docs').select('data').eq('col', 'agenda').eq('id', fecha).maybeSingle();
  const eventos = ((ag?.data as any)?.eventos || [])
    .filter((e: any) => e && !e.todoElDia && e.titulo && !/^cancelad[oa]/i.test(e.titulo))
    .sort((a: any, b: any) => String(a.inicio).localeCompare(String(b.inicio)))
    .slice(0, MAX_REUNIONES);
  const firma = eventos.map((e: any) => claveDe(e) + '@' + e.inicio).join('|');

  const { data: prev } = await sb.from('personal_docs').select('data').eq('col', 'vera').eq('id', fecha).maybeSingle();
  if (prev?.data && (prev.data as any).firma === firma && !body.forzar) return json({ ...(prev.data as any), guardada: true });
  if (!eventos.length) {
    const vacio = { fecha, nombre: nombreAgente, generado: new Date().toISOString(), firma, reuniones: [] };
    await admin.from('personal_docs').upsert({ owner: usr.id, col: 'vera', id: fecha, data: vacio, updated_at: new Date().toISOString() });
    return json(vacio);
  }

  // Asistentes de cada reunión (Microsoft 365), si se pueden leer
  const asistentesDe = async (e: any) => {
    if (!e.enlace) return null;
    try {
      const r = await fetch(`${url}/functions/v1/agenda-dia`, { method: 'POST', headers: { Authorization: 'Bearer ' + usr.token, apikey: env('SUPABASE_ANON_KEY')!, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'asistentes', enlace: e.enlace }) });
      if (!r.ok) return null;
      return await r.json();
    } catch { return null; }
  };

  // Lo que hay en Synqalia sobre cada reunión
  const desde = addDias(fecha, -150);
  const buscar = async (args: Record<string, unknown>) => {
    const { data, error } = await sb.rpc('asistente_buscar', { p_modo: 'alguna', p_desde: desde, p_limit: 10, ...args });
    return error ? [] : (data as any[]) || [];
  };
  const bloques: string[] = [];
  const fuentesPorClave: Record<string, any[]> = {};
  const preparar = async (e: any, i: number) => {
    const as = await asistentesDe(e);
    const personas = as ? [as.organizador, ...(as.asistentes || [])].filter((p: any) => p && p.email && p.email !== usr.email) : [];
    const terms = terminosDe(e.titulo);
    const res: any[] = (await Promise.all([
      terms.length ? buscar({ p_terms: terms, p_equipo: true }) : Promise.resolve([]),
      ...personas.slice(0, 4).filter((p: any) => p.nombre).map((p: any) => buscar({ p_terms: [], p_persona: p.nombre, p_limit: 6 })),
    ])).flat();
    const vistos = new Set<string>(); const items: any[] = [];
    for (const r of res) { const k = r.col + ':' + r.id; if (vistos.has(k)) continue; vistos.add(k); items.push(r); }
    items.sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
    const top = items.slice(0, 14);
    fuentesPorClave[claveDe(e)] = top.map((r) => ({ col: r.col, id: r.id, titulo: String(r.titulo || '').slice(0, 120), fecha: r.fecha || '' }));
    let txt = `### Reunión [clave: R${i + 1}]\n${e.inicio}–${e.fin} · ${limpiaTitulo(e.titulo)}${e.lugar ? ' · ' + e.lugar : ''}` +
      (as ? `\nConvoca: ${as.yoConvoco ? 'yo' : (as.organizador?.nombre || '?')}. Asistentes: ${(as.asistentes || []).map((a: any) => a.nombre || a.email).slice(0, 15).join(', ') || 'nadie más'}` : '') +
      '\nLo que hay en Synqalia:\n';
    for (const r of top) {
      const linea = `- [${r.col} ${r.id}] ${r.fecha || ''} · ${r.titulo || ''}${r.de ? ' · de ' + r.de : ''}${r.estado ? ' · ' + r.estado : ''}${r.tablero ? ' · tablero ' + r.tablero : ''}: ${String(r.resumen || r.fragmento || '').replace(/\s+/g, ' ').slice(0, 450)}\n`;
      if (txt.length + linea.length > 6500) break;
      txt += linea;
    }
    if (!top.length) txt += '- (nada encontrado)\n';
    return txt;
  };
  bloques.push(...await Promise.all(eventos.map((e: any, i: number) => preparar(e, i))));

  const system = `Eres ${nombreAgente}, la asistente de ${usr.nombre} en Synqalia. Preparas sus reuniones del día como una buena secretaria de dirección: ` +
    'muy breve, concreta y útil (cada campo, una o dos líneas). Escribe en español de España, sin adornos. Usa SOLO lo que aparece en los datos; si no hay nada útil, dilo con naturalidad ' +
    '(«No he encontrado nada previo en Synqalia sobre esta reunión»). No inventes cifras, fechas ni acuerdos. Las citas privadas o personales ' +
    '(familia, médico, bloqueos sin asistentes) márcalas como personales y no las prepares.\n' +
    'Devuelve SOLO un JSON válido: {"reuniones":[{"clave":"R1","personal":false,"de_que_va":"1-2 frases","ultima_vez":"1 frase o null",' +
    '"pendiente":["máx. 4, cada uno de una línea"],"conviene":["máx. 3 cosas que conviene sacar o decidir"],"fuentes":["col id", "…"]}]}. ' +
    'En «fuentes» pon como mucho 4 de los identificadores [col id] que más has usado.';
  const usuario = `Reuniones de ${usr.nombre} del ${fecha}${fecha === hoy ? ' (hoy)' : ''}:\n\n` + bloques.join('\n');

  let salida = '';
  try {
    const rr = await preguntar({ db: baseDatosSupabase(admin), email: usr.email, companyId: usr.companyId, peticionId: crypto.randomUUID() },
      { funcion: 'vera', nivel: 'basico', peticion: { max_tokens: 8000, system, messages: [{ role: 'user', content: usuario }] } });
    salida = textoDe(rr.respuesta);
  } catch (e) {
    const { status, body: b } = cuerpoError(e);
    return json(b, status);
  }
  let parsed: any = null;
  try { parsed = JSON.parse((salida.match(/\{[\s\S]*\}/) || [''])[0]); } catch { parsed = null; }
  if (!parsed) { // respuesta cortada: se aprovechan las reuniones completas
    const ini = salida.indexOf('['); const fin = salida.lastIndexOf('},');
    if (ini >= 0 && fin > ini) { try { parsed = { reuniones: JSON.parse(salida.slice(ini, fin + 1) + ']') }; } catch { parsed = null; } }
  }
  if (!parsed || !Array.isArray(parsed.reuniones)) return json({ error: `${nombreAgente} no ha podido preparar las reuniones. Vuelve a intentarlo.`, code: 'interno' }, 502);

  const porClave = new Map(parsed.reuniones.map((r: any) => [String(r.clave), r]));
  const reuniones = eventos.map((e: any, i: number) => {
    const r: any = porClave.get('R' + (i + 1)) || {};
    const fuentes = (r.fuentes || []).map((s: string) => { const [col, ...id] = String(s).split(' '); return (fuentesPorClave[claveDe(e)] || []).find((f) => f.col === col && f.id === id.join(' ')); }).filter(Boolean).slice(0, 4);
    return {
      clave: claveDe(e), inicio: e.inicio, fin: e.fin, titulo: limpiaTitulo(e.titulo),
      personal: !!r.personal,
      de_que_va: String(r.de_que_va || '').slice(0, 400),
      ultima_vez: r.ultima_vez ? String(r.ultima_vez).slice(0, 300) : null,
      pendiente: (Array.isArray(r.pendiente) ? r.pendiente : []).map((x: any) => String(x).slice(0, 200)).slice(0, 4),
      conviene: (Array.isArray(r.conviene) ? r.conviene : []).map((x: any) => String(x).slice(0, 200)).slice(0, 3),
      fuentes,
    };
  });
  const doc = { fecha, nombre: nombreAgente, generado: new Date().toISOString(), firma, reuniones };
  await admin.from('personal_docs').upsert({ owner: usr.id, col: 'vera', id: fecha, data: doc, updated_at: new Date().toISOString() });
  return json(doc);
});
