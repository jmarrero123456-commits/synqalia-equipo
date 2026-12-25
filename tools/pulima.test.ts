// Prueba de la firma con Pulima, de punta a punta y sin salir de este ordenador: la migración y la función «pulima» de verdad contra un
// PostgreSQL vacío, un Supabase de mentira (tools/pulima/servidor.ts) y un Pulima simulado aquí. Nunca llama a pulima.es.
//   PRUEBAS_DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres deno run -A tools/pulima.test.ts
// Los roles anon, authenticated y service_role se crean en ese servidor: usa uno desechable.
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import pg from 'npm:pg@8';
import { archivos, servidor, testigo } from './pulima/servidor.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const raiz = Deno.env.get('PRUEBAS_DATABASE_URL')!, nombre = 'pulima_' + Date.now();
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex'), bytes = (t: string) => new TextEncoder().encode(t);
const [SB, PU, FN] = [18501, 18502, 18503];
let n = 0; const ok = (t: string) => { n++; console.log('✓', t); };

const adm = new pg.Client({ connectionString: raiz }); await adm.connect();
await adm.query('drop role if exists anon, authenticated, service_role').catch(() => { throw new Error('Este servidor ya tiene roles con permisos: usa uno desechable'); });
await adm.query(`create database ${nombre}`);
const db = new pg.Pool({ connectionString: Object.assign(new URL(raiz), { pathname: nombre }).href });
db.on('error', () => {}); // al borrar la base de datos se cortan las conexiones que queden
const q = async (s: string, v: unknown[] = []): Promise<Any[]> => (await db.query(s, v)).rows;
const leer = (f: string) => Deno.readTextFileSync(new URL(f, import.meta.url));
await db.query(leer('./pulima/base.sql'));
const MIG = leer('../supabase/migrations/20261225210000_firmar_con_pulima.sql');
const ACT = leer('../supabase/migrations/20261225230000_pulima_activar.sql');
await db.query(MIG); await db.query(MIG); await db.query(ACT); await db.query(ACT); ok('las migraciones se aplican, y repetirlas no rompe nada');

/* ---------- Pulima simulado: la parte de su API que usa Silaquia ---------- */
const REAL = 'clave_real_' + 'a'.repeat(43), PRUEBA = 'clave_prueba_' + 'b'.repeat(43), SECRETO = 'aviso_de_prueba', SECRETO_CLIENTE = 'cliente_de_prueba', VUELTA = 'https://silaquia.test/pulima.html';
const P = { caido: false, envios: new Map<string, Any>(), numeros: new Map<string, string>(), avisos: {} as Record<string, string>, anuladas: new Set<string>(), estropea: false, llamadas: [] as string[],
  codigos: new Map<string, Any>(), vivas: new Map<string, string>() }; // vivas: clave que vale ahora para cada cuenta conectada con «Activar»
const duena = (clave: string) => [...P.vivas].find(([, k]) => k === clave)?.[0] ?? clave;
const sim = Deno.serve({ port: PU, hostname: '127.0.0.1', onListen: () => {} }, async (req) => {
  const u = new URL(req.url), clave = (req.headers.get('Authorization') || '').slice(7), r = (b: unknown, s = 200) => Response.json(b, { status: s });
  const baja = /^\/bajar\/(\w+)\/(\w+)$/.exec(u.pathname); if (baja) return new Response(P.envios.get(baja[1]).datosArchivos[baja[2]]);
  P.llamadas.push(`${req.method} ${u.pathname}`);
  if (P.caido) return r({ error: 'fallo', mensaje: 'Algo ha fallado.' }, 500);
  if (u.pathname === '/api/v1/conectar/token') {
    const b = await req.json(), c = P.codigos.get(b.code); P.codigos.delete(b.code); // de un solo uso
    if (b.client_id !== 'silaquia' || b.client_secret !== SECRETO_CLIENTE) return r({ error: 'programa_no_valido', mensaje: 'No.' }, 401);
    if (b.grant_type !== 'authorization_code' || !c || b.redirect_uri !== c.vuelta || createHash('sha256').update(b.code_verifier).digest('base64url') !== c.reto) return r({ error: 'codigo_no_valido', mensaje: 'No.' }, 400);
    const nueva = 'clave_real_' + crypto.randomUUID(); P.vivas.set(c.cuenta, nueva);
    return r({ clave: nueva, empresa: 'Empresa Uno SL', conexion: 'Silaquia', prueba: false });
  }
  if (![REAL, PRUEBA, ...P.vivas.values()].includes(clave) || P.anuladas.has(clave)) return r({ error: 'clave', mensaje: 'La clave no vale.' }, 401);
  const prueba = clave === PRUEBA, ruta = u.pathname.replace('/api/v1/', '');
  if (ruta === 'cuenta') return r({ empresa: 'Empresa Uno SL', conexion: 'Silaquia', prueba, puede_enviar: true, motivo: null, documentos_disponibles: 10 });
  if (ruta === 'conexion' && req.method === 'DELETE') { P.vivas.delete(duena(clave)); return r({ bien: true }); }
  if (ruta === 'avisos') { P.avisos[clave] = (await req.json()).url; return r({ url: P.avisos[clave], secreto: SECRETO }); }
  if (ruta === 'envios') {
    const num = clave + req.headers.get('Idempotency-Key'), f = await req.formData(), d = JSON.parse(String(f.get('datos'))), pdf = new Uint8Array(await (f.get('pdf') as File).arrayBuffer());
    if (!P.numeros.has(num)) {
      const id = 'e' + (P.envios.size + 1); P.numeros.set(num, id);
      P.envios.set(id, { id, clave: duena(clave), datos: d, estado: 'preparando', motivo: null, mensaje: null, prueba, caduca: null, datosArchivos: { original: pdf }, archivos: { original: { sha256: sha(pdf), bytes: pdf.length }, firmado: null, certificado: null },
        firmantes: d.firmantes.map((x: Any, i: number) => ({ orden: i + 1, nombre: x.nombre, correo: x.correo, estado: 'pendiente', enviado: null, abierto: null, firmado: null, motivo_rechazo: null })), historial: [{ n: 1, tipo: 'creado', fecha: new Date().toISOString(), quien: null, motivo: null }] });
    }
    return r(ver(P.numeros.get(num)!), 201);
  }
  const m = /^envios\/(\w+)(?:\/(.+))?$/.exec(ruta)!, e = P.envios.get(m[1]);
  if (!e || e.clave !== duena(clave)) return r({ error: 'no_existe', mensaje: 'No existe.' }, 404);
  if (!m[2]) return r(ver(e.id));
  if (m[2].startsWith('archivos/')) return r({ url: `http://127.0.0.1:${PU}/bajar/${e.id}/${m[2].slice(9)}` });
  if (!['preparando', 'en_firma'].includes(e.estado)) return r({ error: 'envio_cerrado', mensaje: 'Ese envío ya está cerrado.' }, 409);
  if (m[2] === 'recordatorio') return e.recordado ? r({ error: 'pronto', mensaje: 'Ya le hemos mandado un recordatorio hace poco.' }, 409) : (e.recordado = true, r({ bien: true }));
  e.estado = 'retirado'; return r(ver(e.id));
});
const ver = (id: string) => { const { clave: _c, datos: _d, datosArchivos: _a, recordado: _r, ...x } = P.envios.get(id); return x; };
function salir(id: string) { const e = P.envios.get(id); e.estado = 'en_firma'; e.caduca = new Date(Date.now() + 30 * 864e5).toISOString(); Object.assign(e.firmantes[0], { estado: 'enviado', enviado: new Date().toISOString() }); }
function firmar(id: string, i: number) {
  const e = P.envios.get(id); Object.assign(e.firmantes[i], { estado: 'firmado', firmado: new Date().toISOString() });
  e.historial.push({ n: e.historial.length + 1, tipo: 'firmado', fecha: new Date().toISOString(), quien: e.firmantes[i].nombre, motivo: null });
  if (e.firmantes[i + 1]) return Object.assign(e.firmantes[i + 1], { estado: 'enviado', enviado: new Date().toISOString() });
  for (const t of ['firmado', 'certificado']) { e.datosArchivos[t] = bytes(`%PDF-1.4 ${t} ${id}`); e.archivos[t] = { sha256: P.estropea ? '0'.repeat(64) : sha(e.datosArchivos[t]), bytes: 1 }; }
  e.estado = 'completado';
}
async function avisar(id: string, { secreto = SECRETO, hace = 0 } = {}) {
  const e = P.envios.get(id), cuerpo = JSON.stringify({ evento: 'envio.' + e.estado, envio: id }), t = Math.floor(Date.now() / 1000) - hace;
  const r = await fetch(P.avisos[P.vivas.get(e.clave) ?? e.clave], { method: 'POST', body: cuerpo, headers: { 'Aviso-Firma': `t=${t},v1=${createHmac('sha256', secreto).update(`${t}.${cuerpo}`).digest('hex')}` } });
  await r.body?.cancel(); await calma(); return r.status;
}

/* ---------- Silaquia ---------- */
const sup = servidor(db, SB, `http://127.0.0.1:${FN}`);
const proceso = new Deno.Command(Deno.execPath(), { args: ['run', '-A', new URL('../supabase/functions/pulima/index.ts', import.meta.url).pathname], stdout: 'null', stderr: 'piped', env: { DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${FN}`, SUPABASE_URL: `http://127.0.0.1:${SB}`,
  SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'servicio', TOKEN_KEY: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))), PULIMA_URL: `http://127.0.0.1:${PU}`, PULIMA_CLIENTE_SECRETO: SECRETO_CLIENTE, PULIMA_VUELTA_URL: VUELTA } }).spawn();
let registro = ''; const lector = proceso.stderr.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream({ write: (x) => { registro += x; } }));
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
// Hasta que la cola no tenga nada que hacer ahora
async function calma() { for (let i = 0; i < 100; i++) { await espera(40); if (!(await q(`select 1 from trabajos where tipo like 'pulima.%' and (estado = 'en_curso' or (estado = 'pendiente' and programado_at <= now()))`)).length) return; } throw new Error('la cola no termina'); }
const llamar = async (email: string, cuerpo: Any) => { const form = cuerpo instanceof FormData, r = await fetch(`http://127.0.0.1:${SB}/functions/v1/pulima`, { method: 'POST', headers: { Authorization: 'Bearer ' + (email ? testigo(email) : ''), ...(form ? {} : { 'Content-Type': 'application/json' }) }, body: form ? cuerpo : JSON.stringify(cuerpo) }); return { s: r.status, ...await r.json() }; };
const rpc = async (email: string, f: string, a: Any = {}) => { const r = await fetch(`http://127.0.0.1:${SB}/rest/v1/rpc/${f}`, { method: 'POST', headers: { Authorization: 'Bearer ' + (email ? testigo(email) : 'x') }, body: JSON.stringify(a) }); const j = await r.json(); return r.ok ? j : 'ERROR ' + j.message; };
const tabla = async (email: string, t: string) => await (await fetch(`http://127.0.0.1:${SB}/rest/v1/${t}?select=*`, { headers: { Authorization: 'Bearer ' + testigo(email) } })).json();
const PDF = bytes('%PDF-1.4 contrato'), DOS = [{ nombre: 'Ana Ejemplo', correo: 'Ana@Firma.test', en_calidad_de: 'Franquiciada' }, { nombre: 'Luis Ejemplo', correo: 'luis@firma.test' }];
function formulario(o: Any = {}) { const f = new FormData(); f.append('op', 'enviar'); f.append('local', String(o.local ?? 1)); f.append('nombre', o.nombre ?? 'Contrato.pdf'); f.append('firmantes', JSON.stringify(o.firmantes ?? DOS)); f.append('pdf', new File([o.pdf ?? PDF], 'x.pdf')); return f; }
const enviar = async (o: Any = {}, email = 'area@uno.test') => { const r = await llamar(email, formulario(o)); assert.equal(r.s, 200, JSON.stringify(r)); await calma(); return (await envio(r.id)) as Any; };
const envio = async (id: number) => (await q('select * from firma_envios where id = $1', [id]))[0];
const otraVez = async () => { await q(`update trabajos set programado_at = now() where estado = 'pendiente'`); await llamar('jefa@uno.test', { op: 'tick' }); };
const avisosDe = async (e: string) => (await q('select titulo, texto, enlace from avisos where email = $1 order by id desc', [e]))[0];

try {
  for (let i = 0; i < 200 && !/istening/.test(registro); i++) await espera(100);

  // Conectar
  assert.deepEqual(await rpc('area@uno.test', 'firma_ext_estado'), { conectada: false });
  assert.match((await llamar('area@uno.test', formulario())).error, /no tiene Pulima conectado/); assert.equal(archivos.size, 0);
  assert.equal((await llamar('area@uno.test', { op: 'conectar', clave: REAL })).s, 403);
  assert.equal((await llamar('', { op: 'conectar', clave: REAL })).s, 401);
  assert.match((await llamar('jefa@uno.test', { op: 'conectar', clave: 'hola' })).error, /no parece una clave/);
  assert.equal(P.llamadas.length, 0, 'sin una clave pegada por un administrador no se llama a Pulima');
  assert.match((await llamar('jefa@uno.test', { op: 'conectar', clave: 'clave_real_' + 'z'.repeat(43) })).error, /no reconoce esa clave/);
  P.caido = true; assert.match((await llamar('jefa@uno.test', { op: 'conectar', clave: REAL })).error, /no contesta/); P.caido = false;
  assert.equal((await llamar('jefa@uno.test', { op: 'conectar', clave: ` ${REAL}\n` })).cuenta.empresa, 'Empresa Uno SL');
  const [cx] = await q('select * from firma_conexiones');
  assert.ok(cx.clave.startsWith('c1.') && cx.secreto.startsWith('c1.') && !JSON.stringify(await q('select * from firma_conexiones, audit_log')).includes(REAL));
  const st = await rpc('area@uno.test', 'firma_ext_estado'); assert.equal(st.conectada, true); assert.equal(st.clave_final, 'aaaa'); assert.ok(!('clave' in st));
  assert.deepEqual(await rpc('jefe@dos.test', 'firma_ext_estado'), { conectada: false });
  ok('conectar: solo un administrador, la clave queda cifrada y no se devuelve, y cada empresa ve lo suyo');

  // Quién puede mandar
  const puede = async (e: string) => (await Promise.all([1, 2, 3, 4].map((l) => rpc(e, 'firma_ext_puede', { p_local: l })))).join();
  assert.equal(await puede('jefa@uno.test'), 'true,false,true,false'); assert.equal(await puede('area@uno.test'), 'true,false,false,false');
  assert.equal(await puede('expansion@uno.test'), 'false,false,true,false'); assert.equal(await puede('otra@uno.test'), 'false,false,false,false'); assert.equal(await puede('jefe@dos.test'), 'false,false,false,true');
  assert.equal((await llamar('otra@uno.test', formulario())).s, 403); assert.equal((await llamar('jefa@uno.test', formulario({ local: 4 }))).s, 403); assert.equal((await llamar('area@uno.test', formulario({ local: 2 }))).s, 403);
  for (const [o, m] of [[{ pdf: bytes('hola') }, /no es un PDF/], [{ firmantes: [] }, /entre 1 y 20/], [{ firmantes: [DOS[0], { nombre: 'Otra', correo: 'ana@firma.test' }] }, /mismo correo/], [{ firmantes: [{ nombre: 'Ana', correo: 'ana' }] }, /Revisa el correo/], [{ nombre: ' ' }, /nombre del documento/]] as [Any, RegExp][]) assert.match((await llamar('area@uno.test', formulario(o))).error, m);
  assert.equal(P.envios.size, 0);
  ok('mandar: solo franquicias y locales en estudio o apertura, y solo quien los lleva; lo mal rellenado se explica');

  // Un envío completo
  let e = await enviar(); assert.equal(e.estado, 'preparando'); assert.equal(e.nombre, 'Contrato');
  assert.deepEqual(P.envios.get(e.externo_id).datos.firmantes, [{ nombre: 'Ana Ejemplo', correo: 'ana@firma.test', en_calidad_de: 'Franquiciada' }, { nombre: 'Luis Ejemplo', correo: 'luis@firma.test' }]);
  salir(e.externo_id); assert.equal(await avisar(e.externo_id), 200); assert.equal((await envio(e.id)).estado, 'en_firma');
  assert.equal(await avisar(e.externo_id, { secreto: 'otro' }), 401); assert.equal(await avisar(e.externo_id, { hace: 900 }), 401);
  firmar(e.externo_id, 0); await avisar(e.externo_id); e = await envio(e.id); assert.equal(e.firmantes[0].estado, 'firmado'); assert.equal(e.firmantes[1].estado, 'enviado'); assert.equal(e.firmado_ref, null);
  assert.equal((await llamar('area@uno.test', { op: 'recordar', id: e.id })).s, 200); assert.match((await llamar('area@uno.test', { op: 'recordar', id: e.id })).error, /hace poco/); assert.equal((await llamar('otra@uno.test', { op: 'recordar', id: e.id })).s, 403);
  firmar(e.externo_id, 1); await avisar(e.externo_id); await avisar(e.externo_id); e = await envio(e.id);
  assert.equal(e.estado, 'completado'); assert.equal(sha(archivos.get(e.firmado_ref.slice(3))!), e.firmado_sha256); assert.equal(sha(archivos.get(e.certificado_ref.slice(3))!), e.certificado_sha256); assert.equal(e.historial.length, 3);
  assert.equal(archivos.size, 3); assert.equal((await q('select * from avisos')).length, 1); assert.deepEqual(await avisosDe('area@uno.test'), { titulo: 'Han firmado todos', texto: 'Contrato · Salón Franquicia', enlace: './?z=equipo#local-1' });
  ok('envío completo: el firmado, el certificado y el rastro quedan guardados con su huella, y se avisa una sola vez');

  // Quién ve
  assert.equal((await tabla('area@uno.test', 'firma_envios')).length, 1); for (const x of ['otra@uno.test', 'expansion@uno.test', 'jefe@dos.test']) assert.deepEqual(await tabla(x, 'firma_envios'), []);
  const ruta = e.firmado_ref.replace('sq:firmas/', '');
  assert.equal(await rpc('area@uno.test', 'archivo_puede', { p_bucket: 'firmas', p_ruta: ruta }), true); for (const x of ['otra@uno.test', 'jefe@dos.test']) assert.equal(await rpc(x, 'archivo_puede', { p_bucket: 'firmas', p_ruta: ruta }), false);
  for (const t of ['firma_conexiones', 'firma_secretos']) assert.match((await tabla('jefa@uno.test', t)).message, /permission denied/);
  for (const f of ['firma_ext_leer', 'firma_ext_conectar', 'pulima_tick_llamar']) assert.match(await rpc('jefa@uno.test', f, f === 'firma_ext_leer' ? { p_company: 'uno', p_id: 1 } : f === 'firma_ext_conectar' ? { p_company: 'uno', p_email: 'x', p: {} } : {}), /permission denied/);
  assert.deepEqual(await q(`select p.proname from pg_proc p where (p.proname like 'firma%' or p.proname like 'pulima%') and has_function_privilege('anon', p.oid, 'execute')`), []);
  ok('nadie ve lo de otro local ni lo de otra empresa, ni la clave, ni las funciones internas');

  // Cosas que salen mal
  P.caido = true; e = await enviar(); assert.equal(e.estado, 'pendiente'); assert.equal(e.externo_id, null); P.caido = false; await otraVez(); e = await envio(e.id); assert.equal(e.estado, 'preparando');
  await q(`update firma_envios set externo_id = null where id = $1`, [e.id]); const antes = P.envios.size; await q(`select trabajo_encolar('uno', 'pulima.enviar', jsonb_build_object('envio_id', $1::bigint))`, [e.id]); await otraVez(); assert.equal(P.envios.size, antes); assert.ok((await envio(e.id)).externo_id);
  ok('si Pulima no contesta se repite más tarde, y repetirlo no lo manda dos veces');
  P.estropea = true; salir(e.externo_id); firmar(e.externo_id, 0); firmar(e.externo_id, 1); const cuantos = archivos.size; await avisar(e.externo_id); assert.notEqual((await envio(e.id)).estado, 'completado'); assert.equal(archivos.size, cuantos);
  P.estropea = false; for (const t of ['firmado', 'certificado']) P.envios.get(e.externo_id).archivos[t].sha256 = sha(P.envios.get(e.externo_id).datosArchivos[t]); await otraVez(); assert.equal((await envio(e.id)).estado, 'completado');
  ok('un archivo que no coincide con su huella no se guarda');
  e = await enviar({ nombre: 'Rechazo' }); salir(e.externo_id); Object.assign(P.envios.get(e.externo_id), { estado: 'rechazado' }); Object.assign(P.envios.get(e.externo_id).firmantes[0], { estado: 'rechazado', motivo_rechazo: 'Falta una cláusula' }); await avisar(e.externo_id);
  assert.equal((await envio(e.id)).estado, 'rechazado'); assert.equal((await avisosDe('area@uno.test')).texto, 'Rechazo · Salón Franquicia · Ana Ejemplo: «Falta una cláusula»');
  e = await enviar(); salir(e.externo_id); await avisar(e.externo_id); assert.match(await rpc('otra@uno.test', 'firma_ext_retirar', { p_id: e.id }), /no_autorizado/); assert.equal(await rpc('area@uno.test', 'firma_ext_retirar', { p_id: e.id }), null); await otraVez();
  assert.equal(P.envios.get(e.externo_id).estado, 'retirado'); assert.equal((await envio(e.id)).estado, 'retirado'); assert.match(await rpc('area@uno.test', 'firma_ext_retirar', { p_id: e.id }), /ya_cerrado/);
  // Se retira justo cuando el último ya ha firmado: vale lo firmado
  e = await enviar(); salir(e.externo_id); await avisar(e.externo_id); firmar(e.externo_id, 0); firmar(e.externo_id, 1); await rpc('area@uno.test', 'firma_ext_retirar', { p_id: e.id }); await otraVez(); assert.equal((await envio(e.id)).estado, 'completado');
  // Se pierde el aviso: lo encuentra la consulta de cada 15 minutos
  e = await enviar(); salir(e.externo_id); firmar(e.externo_id, 0); firmar(e.externo_id, 1); await q(`update firma_envios set updated_at = now() - interval '20 minutes', consultado_at = null where id = $1`, [e.id]); await q('select pulima_repaso()'); await otraVez(); assert.equal((await envio(e.id)).estado, 'completado');
  ok('rechazo con su motivo, retirada, retirada cuando ya han firmado y aviso perdido');

  // Acuerdos
  archivos.set('acuerdos/uno/1.pdf', PDF);
  const nuevo = async (o = '') => (await q(`insert into acuerdos (company_id, tipo, numero, estado, local_id, propuesto_por, aprobador, pdf_ref, pdf_sha256, firma_cajas${o ? ', ' + o.split('=')[0] : ''}) values ('uno', 'bonificacion', 'BR-2026-0009', 'aprobado', 1, 'area@uno.test', 'jefa@uno.test', 'sq:acuerdos/uno/1.pdf', $1, '{"cajas": [{"parte": "franquiciado", "pag": 0, "x": 50, "y": 60, "w": 200, "h": 60}, {"parte": "compania", "pag": 1, "x": 300, "y": 60, "w": 200, "h": 60}]}'${o ? ', ' + o.split('=')[1] : ''}) returning id`, [sha(PDF)]))[0].id;
  const FA = [{ parte: 'franquiciado', nombre: 'Ana Ejemplo', email: 'ana@firma.test', movil: '', cargo: 'Representante' }, { parte: 'compania', nombre: 'Jefa Uno', email: 'jefa@uno.test', cargo: 'Directora' }];
  const ac = async (id: number) => (await q('select * from acuerdos where id = $1', [id]))[0], mandarA = (id: number, por = 'area@uno.test', f: Any = FA) => rpc(por, 'firma_ext_acuerdo', { p_id: id, p_firmantes: f });
  let a = await nuevo(); assert.match(await mandarA(a, 'otra@uno.test'), /no_autorizado/); assert.match(await mandarA(a, 'jefe@dos.test'), /no_existe/); assert.match(await mandarA(a, 'area@uno.test', [FA[0]]), /faltan_firmantes/); assert.match(await mandarA(await nuevo(`nivel_firma='reforzada'`)), /pulima_sin_sms/);
  let v = await mandarA(a); await otraVez(); e = await envio(v); assert.equal((await ac(a)).estado, 'en_firma'); assert.equal((await ac(a)).proveedor, 'pulima'); assert.match(await mandarA(a), /no_listo/); assert.equal((await q('select * from acuerdo_firmantes')).length, 0);
  assert.equal(P.envios.get(e.externo_id).datos.referencia, 'BR-2026-0009'); assert.deepEqual(P.envios.get(e.externo_id).datos.firmantes[0].cajas, [{ pagina: 1, x: 50, y: 60, ancho: 200, alto: 60 }]);
  salir(e.externo_id); firmar(e.externo_id, 0); firmar(e.externo_id, 1); await avisar(e.externo_id); const x = await ac(a); e = await envio(v);
  assert.equal(e.estado, 'completado'); assert.equal(x.firmado_ref, e.firmado_ref); assert.ok(x.firmado_ref.startsWith('sq:acuerdos/')); assert.equal(x.certificado_sha256, e.certificado_sha256);
  assert.deepEqual((await q('select parte, email, estado, cargo from acuerdo_firmantes where acuerdo_id = $1 order by orden', [a])).map((y) => Object.values(y).join()), ['franquiciado,ana@firma.test,firmado,Representante', 'compania,jefa@uno.test,firmado,Directora']);
  assert.equal((await q(`select * from trabajos where tipo = 'acuerdos.cerrar'`)).length, 1);
  await q(`update acuerdos set estado = 'firmado' where id = $1`, [a]); assert.equal((await ac(a)).proveedor, 'pulima'); assert.equal((await envio(v)).retirar_at, null);
  ok('acuerdo: sale con los huecos de firma en su sitio y, al firmar todos, pasa al cierre de siempre una sola vez');
  a = await nuevo(); v = await mandarA(a); await otraVez(); e = await envio(v); salir(e.externo_id); await avisar(e.externo_id); assert.equal(await rpc('area@uno.test', 'acuerdo_retirar_envio', { p_id: a }), null); await otraVez();
  assert.equal(P.envios.get(e.externo_id).estado, 'retirado'); assert.equal((await envio(v)).estado, 'retirado'); assert.deepEqual([(await ac(a)).estado, (await ac(a)).proveedor], ['aprobado', 'synqalia']);
  v = await mandarA(a); await otraVez(); e = await envio(v); salir(e.externo_id); Object.assign(P.envios.get(e.externo_id), { estado: 'caducado', mensaje: 'Han pasado 30 días.' }); await avisar(e.externo_id); assert.equal((await ac(a)).estado, 'caducado');
  ok('acuerdo: retirarlo aquí lo retira en Pulima, se puede volver a mandar y caduca bien');

  // Clave de pruebas, cambio de clave con un envío abierto y clave anulada
  const abierto = await enviar(); salir(abierto.externo_id); await avisar(abierto.externo_id);
  assert.equal((await llamar('jefa@uno.test', { op: 'conectar', clave: PRUEBA })).cuenta.prueba, true); assert.match(await mandarA(await nuevo()), /clave_de_prueba/);
  a = await nuevo('prueba_de=1'); v = await mandarA(a); await otraVez(); e = await envio(v); assert.equal(e.prueba, true); salir(e.externo_id); firmar(e.externo_id, 0); firmar(e.externo_id, 1); await avisar(e.externo_id); assert.ok((await ac(a)).firmado_ref);
  firmar(abierto.externo_id, 0); firmar(abierto.externo_id, 1); await avisar(abierto.externo_id); assert.equal((await envio(abierto.id)).estado, 'completado');
  await q(`update firma_conexiones set quitada_at = now() - interval '2 days' where not activa`); await q('select pulima_repaso()'); assert.equal((await q('select clave from firma_conexiones where not activa'))[0].clave, null);
  P.anuladas.add(PRUEBA); e = await enviar(); assert.equal(e.estado, 'fallido'); assert.ok((await rpc('jefa@uno.test', 'firma_ext_estado')).error); assert.equal((await avisosDe('jefa@uno.test')).enlace, './?z=equipo#firma-pulima');
  assert.equal((await llamar('jefa@uno.test', { op: 'desconectar' })).s, 200); assert.deepEqual(await rpc('jefa@uno.test', 'firma_ext_estado'), { conectada: false });
  ok('clave de pruebas solo para copias de prueba; cambiar la clave no pierde lo que está en firma; una clave anulada se avisa');

  // «Activar»: ida a Pulima y vuelta con un código de un solo uso
  const ida = async (email = 'jefa@uno.test') => { const r = await llamar(email, { op: 'autorizar' }); assert.equal(r.s, 200, JSON.stringify(r)); return new URL(r.url); };
  const permitir = (u: URL) => { const g = (k: string) => u.searchParams.get(k)!, codigo = crypto.randomUUID(); P.codigos.set(codigo, { cuenta: g('cuenta'), reto: g('code_challenge'), vuelta: g('redirect_uri') }); return { op: 'terminar', codigo, estado: g('state') }; };
  const activa = async () => (await q('select * from firma_conexiones where activa'))[0];
  for (const op of ['opciones', 'autorizar', 'terminar']) { assert.equal((await llamar('area@uno.test', { op })).s, 403); assert.equal((await llamar('', { op })).s, 401); }
  assert.equal((await llamar('jefa@uno.test', { op: 'opciones' })).activar, true);
  let u = await ida(); assert.equal(u.origin + u.pathname, `http://127.0.0.1:${PU}/conectar`); assert.equal(u.searchParams.get('redirect_uri'), VUELTA); assert.equal(u.searchParams.get('code_challenge_method'), 'S256'); assert.match(u.searchParams.get('cuenta')!, /^[0-9a-f]{64}$/);
  const [au] = await q('select * from firma_autorizaciones'); assert.ok(au.verificador.startsWith('c1.') && !JSON.stringify(au).includes(u.searchParams.get('state')!));
  assert.match((await tabla('jefa@uno.test', 'firma_autorizaciones')).message, /permission denied/); assert.match(await rpc('jefa@uno.test', 'firma_ext_autorizacion_usar', { p_company: 'uno', p_email: 'x', p_estado: 'x' }), /permission denied/);
  let vuelta = permitir(u); assert.match((await llamar('jefe@dos.test', vuelta)).error, /caducado/); assert.match((await llamar('jefa@uno.test', { ...vuelta, estado: 'x'.repeat(43) })).error, /caducado/); assert.equal(await activa(), undefined);
  const fin = await llamar('jefa@uno.test', vuelta); assert.equal(fin.s, 200, JSON.stringify(fin)); assert.ok(!JSON.stringify(fin).includes('clave_')); assert.match((await llamar('jefa@uno.test', vuelta)).error, /caducado/);
  let cn = await activa(); assert.ok(cn.con_permiso && cn.clave.startsWith('c1.')); assert.equal((await rpc('area@uno.test', 'firma_ext_estado')).conectada, true); assert.deepEqual(await rpc('jefe@dos.test', 'firma_ext_estado'), { conectada: false });
  ok('activar: solo un administrador, con su sesión y una vez; la clave no pasa por el navegador y cada empresa va por separado');
  u = await ida(); vuelta = permitir(u); await q(`update firma_autorizaciones set caduca_at = now()`); assert.match((await llamar('jefa@uno.test', vuelta)).error, /caducado/);
  vuelta = permitir(await ida()); P.codigos.clear(); assert.match((await llamar('jefa@uno.test', vuelta)).error, /no ha aceptado/); assert.equal((await activa()).id, cn.id);
  vuelta = permitir(await ida()); P.caido = true; assert.match((await llamar('jefa@uno.test', vuelta)).error, /no contesta/); P.caido = false; assert.equal((await activa()).id, cn.id);
  ok('activar: caducado, código no válido o Pulima caído se explican y no tocan la conexión que había');
  e = await enviar(); salir(e.externo_id); await avisar(e.externo_id); const vieja = cn.id;
  assert.equal((await llamar('jefa@uno.test', permitir(await ida()))).s, 200); await calma(); cn = await activa(); assert.notEqual(cn.id, vieja); assert.equal((await envio(e.id)).conexion_id, cn.id);
  await q('select pulima_repaso()'); await otraVez(); assert.equal((await q('select clave from firma_conexiones where id = $1', [vieja]))[0].clave, null); assert.equal(P.vivas.size, 1);
  firmar(e.externo_id, 0); firmar(e.externo_id, 1); await avisar(e.externo_id); assert.equal((await envio(e.id)).estado, 'completado');
  ok('volver a activar la misma cuenta: lo que estaba en firma sigue con la clave nueva');
  e = await enviar(); salir(e.externo_id); await avisar(e.externo_id); assert.equal((await llamar('jefa@uno.test', { op: 'desconectar' })).s, 200);
  await q('select pulima_repaso()'); await otraVez(); assert.equal(P.vivas.size, 1); firmar(e.externo_id, 0); firmar(e.externo_id, 1); await avisar(e.externo_id); assert.equal((await envio(e.id)).estado, 'completado');
  await q('select pulima_repaso()'); await otraVez(); assert.equal(P.vivas.size, 0); assert.equal((await q('select clave from firma_conexiones where id = $1', [cn.id]))[0].clave, null);
  ok('desactivar: se recibe lo que estaba en firma y después la clave se anula también en Pulima');
  assert.equal((await llamar('jefa@uno.test', { op: 'conectar', clave: REAL })).s, 200); assert.equal((await activa()).con_permiso, false);
  e = await enviar(); salir(e.externo_id); await avisar(e.externo_id); assert.equal((await llamar('jefa@uno.test', permitir(await ida()))).s, 200);
  firmar(e.externo_id, 0); firmar(e.externo_id, 1); await avisar(e.externo_id); assert.equal((await envio(e.id)).estado, 'completado');
  ok('pegar la clave sigue funcionando, y pasar de una clave pegada a «Activar» no pierde lo que está en firma');
  console.log(`\n${n} pruebas bien`);
} catch (e) { console.error(registro.slice(-3000)); throw e; } finally {
  proceso.kill(); await proceso.status; await lector.catch(() => {}); await sup.shutdown(); await sim.shutdown(); await db.end();
  await adm.query(`drop database ${nombre} with (force)`); await adm.end();
}
