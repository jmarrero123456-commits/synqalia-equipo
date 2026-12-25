/* Silaquia · firmar con Pulima (25/12/2026). Opcional por empresa: sin clave conectada, la ficha no enseña nada nuevo a quien no es administrador.
   - Ficha del local › Firmas: mandar a firmar un PDF, seguirlo y abrir el firmado, el certificado y el rastro.
   - Acuerdos: la misma tarjeta de conexión en Ajustes, y rastro de los acuerdos que se mandan con Pulima.
   - Menú «Firma con Pulima» (administrador): activar, con ida y vuelta a Pulima o pegando la clave, y desactivar.
   Quién manda y quién ve lo decide el servidor (firma_ext_puede). Las llamadas a Pulima las hace la función «pulima»; aquí nunca se ve la clave guardada. */
import { cliente, verUrl } from './archivos.js?v=20261224sil';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fh = (d) => (d ? new Date(d).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : '');
const ABIERTOS = ['pendiente', 'preparando', 'en_firma'];
const EST = { pendiente: ['Saliendo', ''], preparando: ['Saliendo', ''], en_firma: ['Esperando firmas', 'warn'], completado: ['Firmado', 'ok'], rechazado: ['No lo han firmado', 'bad'], caducado: ['Caducado sin firmar', 'bad'], retirado: ['Retirado', ''], fallido: ['No ha salido', 'bad'] };
const PASO = { enviado: 'Enviado a firmar', abierto: 'Abrió el documento', codigo_pedido: 'Pidió su código', codigo_incorrecto: 'Código equivocado', avisos_aceptados: 'Aceptó los avisos legales',
  firmado: 'Firmó', rechazado: 'No quiso firmar', recordado: 'Recordatorio enviado', completado: 'Firmado por todos', caducado: 'Caducado', retirado: 'Retirado', fallido: 'No ha salido' };

async function llamar(cuerpo) {
  if (window.__sqVc) throw new Error('Con «Ver como» solo puedes mirar.'); // esta función va con la cuenta real: nunca en nombre de otro
  const sb = await cliente(), { data } = await sb.auth.getSession(), form = cuerpo instanceof FormData;
  if (!data.session) throw new Error('Tu sesión ha caducado. Vuelve a entrar.');
  const r = await fetch(sb.supabaseUrl + '/functions/v1/pulima', { method: 'POST', headers: { apikey: sb.supabaseKey, Authorization: 'Bearer ' + data.session.access_token, ...(form ? {} : { 'Content-Type': 'application/json' }) }, body: form ? cuerpo : JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'No se ha podido hacer. Prueba otra vez.');
  return j;
}
export const adelantar = () => llamar({ op: 'tick' }).catch(() => {}); // procesa la cola ya; si falla, la recoge el reloj
export const recordar = (id) => llamar({ op: 'recordar', id });
export async function conexion(sb) { const { data, error } = await sb.rpc('firma_ext_estado'); return error ? { conectada: false, sin: true } : data; }

export function css() {
  if (document.getElementById('pu-css')) return;
  const s = document.createElement('style'); s.id = 'pu-css';
  s.textContent = `.pu-l { display:grid; gap:10px; margin-top:12px; } .pu-e { border:1px solid var(--line,#e2e6eb); border-radius:12px; padding:12px 14px; display:grid; gap:8px; } .card.pu-e { padding:20px 22px; }
  .pu-c { display:flex; gap:8px 12px; justify-content:space-between; align-items:baseline; flex-wrap:wrap; } .pu-c b { overflow-wrap:anywhere; } .pu-m { font-size:13px; color:var(--muted,#5b6675); margin:0; }
  .pu-p { font-size:12.5px; font-weight:700; border-radius:99px; padding:2px 10px; background:var(--soft,#eef1f5); white-space:nowrap; } .pu-p.ok { color:var(--ok,#0f5f58); } .pu-p.warn { color:var(--warn,#8a4b08); } .pu-p.bad { color:var(--bad,#b4233a); }
  .pu-f { list-style:none; margin:0; padding:0; display:grid; gap:4px; font-size:14px; } .pu-f span { color:var(--muted,#5b6675); } .pu-b { display:flex; gap:8px; flex-wrap:wrap; } .pu-b a.btn { text-decoration:none; }
  .pu-e details { font-size:13px; } .pu-e summary { cursor:pointer; min-height:28px; } .pu-e ol { margin:6px 0 0; padding-left:20px; display:grid; gap:3px; } .pu-e code { font-size:11px; overflow-wrap:anywhere; }
  .pu-d { width:min(640px,100%); max-height:calc(100dvh - 32px); overflow:auto; display:grid; gap:12px; } .pu-d h3 { margin:0; } .pu-d fieldset { border:1px solid var(--line,#e2e6eb); border-radius:12px; padding:10px 12px; margin:0; display:grid; gap:8px; grid-template-columns:1fr 1fr; } .pu-d legend { font-weight:700; font-size:13px; padding:0 4px; }
  .pu-d fieldset .an { grid-column:1/-1; display:flex; gap:8px; align-items:end; } .pu-d fieldset .an label { flex:1; } .pu-d .er { color:var(--bad,#b4233a); margin:0; font-size:14px; } .pu-d .er:empty, .pu-er:empty { display:none; }
  .pu-pasos { margin:4px 0 0; padding-left:20px; display:grid; gap:18px; } .pu-pasos p { margin:2px 0 8px; } .pu-pasos ol { margin:12px 0; } .pu-pasos details { margin-top:10px; }
  .pu-pasos a.pu-ir.pu-ir { display:inline-flex; align-items:center; min-height:44px; padding:0 18px; border-radius:9px; background:#0b6b62; color:#fff; font-weight:700; font-size:14px; text-decoration:none; } .pu-pasos a.pu-ir:hover { filter:brightness(1.1); } .pu-er { color:var(--bad,#b4233a); margin:0; font-size:14px; }
  @media (max-width:560px) { .pu-d fieldset { grid-template-columns:1fr; } }`;
  document.head.appendChild(s);
}

/* ---------- un envío ---------- */
const comoVa = (f) => f.estado === 'firmado' ? `Firmó el ${fh(f.firmado)}` : f.estado === 'rechazado' ? `No quiso firmar${f.motivo_rechazo ? `: «${f.motivo_rechazo}»` : ''}` : f.estado === 'abierto' ? `Lo abrió el ${fh(f.abierto)}` : f.estado === 'enviado' ? `Le llegó el ${fh(f.enviado)}` : 'Espera su turno';
export const firmantesHtml = (e) => `<ul class="pu-f">${(e.firmantes || []).map((f) => `<li><b>${esc(f.nombre)}</b> <span>· ${esc(f.correo)}${f.en_calidad_de ? ' · ' + esc(f.en_calidad_de) : ''}</span><br>${esc(comoVa(f))}</li>`).join('')}</ul>`;
export const rastroHtml = (e) => (e.historial?.length ? `<details><summary>Ver el rastro (${e.historial.length} ${e.historial.length === 1 ? 'paso' : 'pasos'})</summary><ol>${e.historial.map((h) => `<li>${esc(fh(h.fecha))} · ${esc(PASO[h.tipo] || h.tipo)}${h.quien ? ' · ' + esc(h.quien) : ''}${h.motivo ? ` · «${esc(h.motivo)}»` : ''}</li>`).join('')}</ol>
  ${e.firmado_sha256 ? `<p class="pu-m" style="margin-top:6px">Huella SHA-256 del archivo firmado: <code>${esc(e.firmado_sha256)}</code></p>` : ''}</details>` : '');
function envioHtml(e, quien) {
  const abierto = ABIERTOS.includes(e.estado), [t, c] = e.retirar_at && abierto ? ['Retirando', ''] : EST[e.estado] || [e.estado, ''];
  const doc = (ref, txt, n, ok) => (ref ? `<a class="btn ${ok ? 'primary' : ''}" href="${esc(verUrl(ref, `${e.nombre}${n}.pdf`))}" target="_blank" rel="noopener">${txt}</a>` : '');
  return `<article class="pu-e" aria-label="${esc(e.nombre)}"><div class="pu-c"><b>${esc(e.nombre)}</b><span class="pu-p ${c}">${t}</span></div>
    ${e.prueba ? '<p class="pu-m"><b>Prueba:</b> lo que se firme no tiene validez.</p>' : ''}${e.motivo && !abierto ? `<p class="pu-m">${esc(e.motivo)}</p>` : ''}
    <p class="pu-m">Lo mandó ${esc(quien(e.creado_por))} el ${fh(e.creado_at)}${e.estado === 'en_firma' && e.caduca_at ? ` · hay hasta el ${new Date(e.caduca_at).toLocaleDateString('es-ES')} para firmar` : ''}</p>
    ${firmantesHtml(e)}
    <div class="pu-b">${e.acuerdo_id ? `<a class="btn" href="acuerdos.html?id=${+e.acuerdo_id}">Abrir el acuerdo</a>` : doc(e.firmado_ref, 'Documento firmado', ' firmado', true) + doc(e.certificado_ref, 'Certificado de firma', ' certificado') + doc(e.original_ref, 'Documento original', '')
      + (e.estado === 'en_firma' && !e.retirar_at ? `<button class="btn" data-purec="${e.id}">Recordar</button>` : '') + (abierto && !e.retirar_at ? `<button class="btn ghost" data-puret="${e.id}">Retirar</button>` : '')}</div>
    ${rastroHtml(e)}</article>`;
}

/* ---------- ficha del local ---------- */
export async function datosFicha(id, C) {
  const { data: puede, error } = await C.sb.rpc('firma_ext_puede', { p_local: id });
  if (error || !puede) return null;
  const [con, ev] = await Promise.all([conexion(C.sb), C.sb.from('firma_envios').select('*').eq('company_id', C.S.me.company_id || 'provalliance').eq('local_id', id).order('id', { ascending: false }).limit(100)]);
  const envios = ev.data || [];
  return con.conectada || envios.length || C.S.me.role === 'admin' ? { con, envios } : null;
}
export function fichaHtml(d, C) {
  css();
  const { con, envios } = d, admin = C.S.me.role === 'admin';
  const quien = (e) => C.member(e)?.name || e;
  const como = !con.conectada ? (admin ? '<p class="sub">Para mandar documentos a firmar desde aquí, activa antes Pulima para tu empresa. <a href="./?z=equipo#firma-pulima">Activar Pulima</a></p>' : '<p class="sub">Pulima ya no está conectado. Lo que se mandó sigue aquí.</p>')
    : `<p class="sub">Sube un PDF y elige quién lo firma. A cada persona le llega un correo de Pulima, por orden. El documento firmado, su certificado y el rastro se guardan aquí.</p>
      ${con.prueba ? '<div class="lc-note"><span><b>Pulima está conectado con una cuenta de pruebas.</b> Puedes probar el circuito entero, pero lo que se firme no tiene validez.</span></div>' : ''}
      ${con.error ? `<div class="lc-note"><span><b>Pulima ya no acepta la conexión.</b> ${admin ? '<a href="./?z=equipo#firma-pulima">Volver a activarlo</a>' : 'Avisa a tu administrador.'}</span></div>` : '<div style="margin-top:10px"><button class="btn primary" id="pu-mandar">Mandar a firmar</button></div>'}`;
  return `<div class="card"><h3>Documentos para firmar</h3>${como}<div class="pu-l">${envios.map((e) => envioHtml(e, quien)).join('') || (con.conectada ? '<div class="empty">Todavía no se ha mandado ningún documento a firmar.</div>' : '')}</div></div>`;
}
export function bindFicha(el, l, fq, d, C, again) {
  const b = el.querySelector('#pu-mandar'); if (b) b.onclick = () => mandar(l, fq, d, C, again);
  el.querySelectorAll('[data-purec]').forEach((x) => x.onclick = async () => { x.disabled = true; try { await recordar(+x.dataset.purec); C.toast('Recordatorio enviado'); } catch (e) { C.err(e); } x.disabled = false; });
  el.querySelectorAll('[data-puret]').forEach((x) => x.onclick = async () => {
    if (!(await C.confirmBox('Retirar el envío', 'Los enlaces para firmar dejarán de servir. Para volver a mandarlo hay que hacer un envío nuevo.'))) return;
    const { error } = await C.sb.rpc('firma_ext_retirar', { p_id: +x.dataset.puret });
    if (error) return C.err(error);
    await adelantar(); again();
  });
  // Mientras sale, se mira otra vez a los pocos segundos (una vez: después lo cuenta el aviso)
  if (d.envios.some((e) => ['pendiente', 'preparando'].includes(e.estado) && Date.now() - new Date(e.creado_at) < 20_000)) setTimeout(() => { if (el.querySelector('.pu-l') && !document.querySelector('#modal-root .modal')) again(); }, 6000);
}
function mandar(l, fq, d, C, again) {
  const r = document.getElementById('modal-root'), p = fq?.persona, e = fq?.empresa;
  let fs = [{ nombre: p?.nombre || '', correo: p?.email || e?.email || '', en_calidad_de: e?.nombre && e.nombre !== p?.nombre ? `En nombre de ${e.nombre}`.slice(0, 120) : '' }, { nombre: '', correo: '', en_calidad_de: '' }];
  const gente = (C.S.members || []).filter((m) => m.email);
  r.innerHTML = `<div class="modal"><form class="box pu-d" role="dialog" aria-modal="true" aria-labelledby="pu-t"><h3 id="pu-t">Mandar a firmar</h3>
    ${d.con.prueba ? '<p class="pu-m"><b>Es una prueba:</b> los correos sí se mandan, pero la firma no tiene validez.</p>' : ''}
    <label class="field"><span>Documento (PDF, hasta 25 MB)</span><input class="input" type="file" name="pdf" accept="application/pdf,.pdf" required></label>
    <label class="field"><span>Nombre del documento (lo ven quienes firman)</span><input class="input" name="nombre" maxlength="150" autocomplete="off" required></label>
    <p class="pu-m">Firman por este orden. Cuando uno firma, le llega al siguiente.</p><div id="pu-fs" style="display:grid;gap:10px"></div>
    <datalist id="pu-g">${gente.map((m) => `<option value="${esc(m.email.toLowerCase())}">${esc(m.name)}</option>`).join('')}</datalist>
    <div><button type="button" class="btn" id="pu-mas">Añadir otro firmante</button></div>
    <p class="er" role="alert"></p><div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"><button type="button" class="btn" id="pu-no">Cancelar</button><button class="btn primary">Mandar a firmar</button></div></form></div>`;
  const f = r.querySelector('form'), caja = r.querySelector('#pu-fs'), er = r.querySelector('.er');
  const lee = () => { fs = [...caja.querySelectorAll('fieldset')].map((x) => Object.fromEntries(['nombre', 'correo', 'en_calidad_de'].map((k) => [k, x.querySelector(`[data-f="${k}"]`).value.trim()]))); };
  const pinta = () => {
    caja.innerHTML = fs.map((x, i) => `<fieldset><legend>Firmante ${i + 1}</legend>
      <label class="field"><span>Correo</span><input class="input" type="email" data-f="correo" list="pu-g" maxlength="254" autocomplete="off" required value="${esc(x.correo)}"></label>
      <label class="field"><span>Nombre y apellidos</span><input class="input" data-f="nombre" maxlength="120" autocomplete="off" required value="${esc(x.nombre)}"></label>
      <div class="an"><label class="field"><span>En calidad de (opcional)</span><input class="input" data-f="en_calidad_de" maxlength="120" autocomplete="off" value="${esc(x.en_calidad_de)}" placeholder="p. ej. Por la compañía"></label>${fs.length > 1 ? `<button type="button" class="btn ghost" data-q="${i}" aria-label="Quitar el firmante ${i + 1}">Quitar</button>` : ''}</div></fieldset>`).join('');
    r.querySelector('#pu-mas').hidden = fs.length >= 20;
    caja.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => { lee(); fs.splice(+b.dataset.q, 1); pinta(); });
    // Al elegir a alguien de la empresa se rellena su nombre
    caja.querySelectorAll('[data-f="correo"]').forEach((c) => c.onchange = () => { const m = gente.find((g) => g.email.toLowerCase() === c.value.trim().toLowerCase()), n = c.closest('fieldset').querySelector('[data-f="nombre"]'); if (m && !n.value.trim()) n.value = m.name; });
  };
  pinta();
  const cerrar = () => { r.innerHTML = ''; };
  r.querySelector('#pu-no').onclick = cerrar;
  f.onkeydown = (ev) => { if (ev.key === 'Escape') cerrar(); };
  r.querySelector('#pu-mas').onclick = () => { lee(); fs.push({ nombre: '', correo: '', en_calidad_de: '' }); pinta(); caja.querySelector('fieldset:last-child input').focus(); };
  f.elements.pdf.onchange = () => { const a = f.elements.pdf.files[0]; if (a && !f.elements.nombre.value.trim()) f.elements.nombre.value = a.name.replace(/\.pdf$/i, '').replace(/_/g, ' ').slice(0, 150); };
  f.elements.pdf.focus();
  f.onsubmit = async (ev) => {
    ev.preventDefault(); lee(); er.textContent = '';
    const pdf = f.elements.pdf.files[0], b = f.querySelector('.btn.primary');
    if (pdf.size > 25 * 1024 * 1024) { er.textContent = 'El PDF pasa de 25 MB.'; return; }
    if (new Set(fs.map((x) => x.correo.toLowerCase())).size < fs.length) { er.textContent = 'Dos firmantes no pueden tener el mismo correo.'; return; }
    const q = new FormData(); q.append('op', 'enviar'); q.append('local', l.id); q.append('nombre', f.elements.nombre.value); q.append('firmantes', JSON.stringify(fs)); q.append('pdf', pdf);
    b.disabled = true; b.textContent = 'Mandando…';
    try { await llamar(q); cerrar(); C.toast('Enviado. Te avisaremos cuando firmen.'); again(); }
    catch (x) { er.textContent = x.message; b.disabled = false; b.textContent = 'Mandar a firmar'; }
  };
}

/* ---------- conectar (solo administradores): menú «Firma con Pulima» y Acuerdos › Ajustes ---------- */
const ACU = { campo: 'f', ok: 'b ok', b: 'b', p: 'msg', er: 'err' }, EQU = { campo: 'field', ok: 'btn primary', b: 'btn', p: 'pu-m', er: 'pu-er' }; // clases de cada pantalla
export async function ajustes(caja, sb, quien, k = ACU) {
  css();
  const [c, op] = await Promise.all([conexion(sb), window.__sqVc ? {} : llamar({ op: 'opciones' }).catch(() => ({}))]); // sin respuesta, queda pegar la clave
  if (c.sin) { // la base de datos todavía no lo tiene
    if (k === ACU) caja.hidden = true; else caja.innerHTML = `<p class="${k.p}">No se ha podido cargar. Vuelve a entrar dentro de un rato.</p>`;
    return;
  }
  caja.hidden = false;
  const pegar = `<ol class="${k.p}" style="padding-left:20px"><li>Entra en <a href="https://pulima.es/conexiones" target="_blank" rel="noopener">pulima.es/conexiones</a> con la cuenta de tu empresa. Si ya habías entrado con otra, sal antes de esa.</li><li>Escribe «Silaquia» como nombre del programa y crea la clave.</li><li>Cópiala y pégala aquí. Se guarda cifrada y no se vuelve a enseñar.</li></ol>
    <form><label class="${k.campo}"><span>Clave de Pulima</span><input class="input" name="clave" type="password" autocomplete="off" spellcheck="false" required placeholder="clave_…"></label><button class="${op.activar ? k.b : k.ok}" style="margin-top:10px">${c.conectada ? 'Cambiar la clave' : 'Conectar'}</button></form>`;
  const plegado = (t, abierto) => `<details ${abierto ? 'open' : ''}><summary style="cursor:pointer;min-height:32px">${t}</summary>${pegar}</details>`;
  const activar = (t, principal) => (op.activar ? `<div><button class="${principal ? k.ok : k.b}" data-act>${t}</button></div>` : '');
  caja.innerHTML = `${k === ACU && c.conectada ? '<h2>Firmar con Pulima</h2>' : ''}${c.conectada ? `<p style="margin:0 0 8px"><b class="pu-p ${c.error ? 'bad' : 'ok'}">${c.error ? 'Pulima ya no acepta la conexión' : 'Activada'}</b> · cuenta ${esc(c.cuenta || '')}${c.con_permiso ? '' : ` · clave acabada en ${esc(c.clave_final)}`}</p>
      ${c.prueba ? `<p class="${k.p}"><b>Es una conexión de pruebas.</b> Desde la ficha del salón puedes probar el circuito entero. En Acuerdos solo sirve para las copias de prueba, porque lo firmado no tiene validez.</p>` : ''}
      <p class="${k.p}">La activó ${esc(quien(c.por))} el ${fh(c.desde)}.</p>${activar(c.error ? 'Volver a activar' : 'Activar con otra cuenta de Pulima', c.error)}${plegado('Poner una clave a mano', c.error && !op.activar)}<div><button class="${k.b}" data-des style="margin-top:10px">Desactivar</button></div>`
    : `<h3 style="margin:0">Contrata Pulima para firmar tus documentos</h3>
      <p class="${k.p}" style="margin:0">Con Pulima, tus clientes firman desde el móvil y el documento firmado vuelve solo a Silaquia. Es un servicio aparte y opcional: hasta que lo conectes, nadie de tu empresa ve nada nuevo.</p>
      <ol class="pu-pasos"><li><b>Crea la cuenta de tu empresa</b><p class="${k.p}">Pulima todavía no está abierto a todo el mundo: para crear la cuenta hace falta un código. Si no lo tienes, pídelo en <a href="mailto:hola@pulima.es">hola@pulima.es</a>. De momento solo se pueden mandar documentos de prueba, que no tienen validez.</p>
          <a class="pu-ir" href="https://pulima.es/cuenta" target="_blank" rel="noopener">Crear cuenta en Pulima</a></li>
        <li><b>Conéctala con Silaquia</b><p class="${k.p}">${op.activar ? 'Entra en Pulima con la cuenta de tu empresa y pulsa «Permitir». Vuelves aquí con todo conectado.' : 'Vuelve a esta pantalla cuando tengas la cuenta. Solo se hace una vez.'}</p>
          <button class="${k.b}" ${op.activar ? 'data-act' : 'data-con aria-expanded="false" aria-controls="pu-man"'}>Ya tengo cuenta · Conectar</button>
          ${op.activar ? plegado('Prefiero pegar una clave') : `<div id="pu-man" hidden>${pegar}</div>`}</li></ol>`}
    <p class="${k.er}" role="alert"></p>`;
  const f = caja.querySelector('form'), er = caja.querySelector('[role="alert"]');
  f.onsubmit = async (e) => {
    e.preventDefault(); const b = f.querySelector('button'); b.disabled = true; er.textContent = '';
    try { await llamar({ op: 'conectar', clave: f.elements.clave.value }); await ajustes(caja, sb, quien, k); }
    catch (x) { er.textContent = x.message; b.disabled = false; }
  };
  const con = caja.querySelector('[data-con]'), man = caja.querySelector('#pu-man');
  if (con) con.onclick = () => { man.hidden = !man.hidden; con.setAttribute('aria-expanded', String(!man.hidden)); if (!man.hidden) man.querySelector('a').focus(); };
  const act = caja.querySelector('[data-act]');
  if (act) act.onclick = async () => {
    act.disabled = true; er.textContent = '';
    try { location.href = (await llamar({ op: 'autorizar' })).url; }
    catch (x) { er.textContent = x.message; act.disabled = false; }
  };
  const des = caja.querySelector('[data-des]');
  if (des) des.onclick = async () => {
    if (!confirm('Ya no se podrá mandar nada nuevo con Pulima. Lo que está en firma se sigue recibiendo. ¿Desactivar?')) return;
    try { await llamar({ op: 'desconectar' }); await ajustes(caja, sb, quien, k); } catch (x) { er.textContent = x.message; }
  };
}
export async function render(el, C) { // Administración › Firma con Pulima. Ruta: #firma-pulima
  if (C.S.me?.role !== 'admin') return C.go({ kind: 'home' });
  el.innerHTML = `<div class="page">${C.headHtml('Firma con Pulima', 'Manda documentos a firmar desde Silaquia.')}<div class="card" id="pu-aj"><div class="empty">Cargando…</div></div></div>`;
  C.bindMenu?.(el);
  await ajustes(el.querySelector('#pu-aj'), C.sb, (e) => C.member(e)?.name || e, EQU);
}
// pulima.html: vuelta de Pulima después de «Permitir». La clave la recoge el servidor; por aquí solo pasa el código de un solo uso
export const terminar = (codigo, estado) => llamar({ op: 'terminar', codigo, estado });
