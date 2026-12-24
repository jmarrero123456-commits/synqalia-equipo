/* Synqalia · Equipo y accesos (23/12/2026): grupos y módulos de cada persona, invitación por correo y supervisor.
   Antes de enviar una invitación se marca a qué da acceso (función SQL accesos_guardar, todo o nada) y se ve el correo.
   Los correos y las contraseñas van en la función del servidor «account»; aquí no se toca el inicio de sesión. */
let C = null, DATA = [], MARCADAS = new Set(), ORDEN = { k: '', d: 1 };
const MODS = [['tareas', 'Tareas'], ['notas', 'Notas'], ['lista', 'Listas'], ['mensajes', 'Mensajes'], ['asistente', 'Asistente'],
  ['correo', 'Correo', 1], ['reuniones', 'Agenda', 1], ['catchups', 'Reuniones', 1], ['grabaciones', 'Grabaciones', 1], ['xima', 'Xima']];
const MODS_DEF = ['tareas', 'notas', 'lista', 'mensajes'];
const baja = (x) => String(x || '').toLowerCase();
const pila = (n) => String(n).split(' ')[0];
const fecha = (d) => new Date(d).toLocaleDateString('es-ES');
const modsDe = (m) => { const x = m.modulos || {}; return new Set([...(Array.isArray(x.mi) ? x.mi : MODS_DEF), ...(x.xima ? ['xima'] : [])]); };
const aModulos = (s) => ({ mi: [...s].filter((k) => k !== 'xima'), xima: s.has('xima') });
const gruposDe = (m) => new Set(C.S.spaceMembers.filter((x) => baja(x.email) === baja(m.email)).map((x) => x.space_id));
const estado = (m) => m.activated ? 'dentro' : !m.invitada_at ? 'sin' : new Date(m.invite_expira) < new Date() ? 'caducada' : 'enviada';
const persona = (e) => DATA.find((m) => m.email === e);
const CSS = `table.acc-g{table-layout:auto;width:100%}table.acc-g td,table.acc-g th{overflow:visible;max-width:none;width:auto;white-space:nowrap;overflow-wrap:normal;word-break:normal}.acc-t td:last-child,.acc-t th:last-child{position:sticky;right:0;background:var(--panel);text-align:right}table.acc-t th:last-child{background:color-mix(in srgb,var(--ink) 4%,var(--panel))}
@media (max-width:760px){.acc-t thead{display:none}table.acc-t,.acc-t tbody{display:block}.acc-t tr{display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;padding:12px 0;border-bottom:1px solid var(--line)}table.acc-t td{display:flex;align-items:center;gap:8px;border:0;padding:4px 0;min-height:34px;white-space:normal}.acc-t td.v,.acc-t td:empty{display:none}.acc-t td.w,.acc-t td:last-child{grid-column:1/-1;position:static;text-align:left}.acc-t td.w>div{flex:1}.acc-t td.c{flex-direction:row-reverse;justify-content:flex-end}.acc-t td[data-l]::after{content:attr(data-l)}.acc-t td:last-child .btn{width:100%;justify-content:center;min-height:42px}}
.acc-g td.c,.acc-g th.c{text-align:center}.acc-g td{vertical-align:middle}.acc-g small{display:block;color:var(--muted)}.acc-g th button{all:unset;cursor:pointer}.acc-g th button:focus-visible{outline:2px solid var(--accent)}
.acc-yo td{background:var(--accent-soft)}.acc-ok{color:var(--ok);font-weight:700}.acc-w{color:var(--warn);font-weight:700}
.modal .box.acc-m{width:min(680px,100%);max-height:calc(100vh - 32px);overflow:auto;padding-bottom:0}.acc-m h4{margin:0;font-size:15px}
.acc-m details{border:1px solid var(--line);border-radius:12px;padding:0 14px}.acc-m summary{padding:10px 0;cursor:pointer}.acc-m summary span{display:block;color:var(--muted);font-size:13px}
.acc-m fieldset{border:0;margin:0 0 10px;padding:0}.acc-m legend{font-weight:700;font-size:13.5px;padding:0 0 4px}.acc-cs{display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:2px 12px}.acc-cs label{display:flex;gap:8px;align-items:center;min-height:34px}
.acc-mail{border:1px solid var(--line);border-radius:12px;overflow:hidden}.acc-mail dl{margin:0;padding:10px 14px;background:var(--soft);display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 12px;font-size:13.5px}.acc-mail dt{color:var(--muted)}.acc-mail dd{margin:0;overflow-wrap:anywhere}
.acc-mail div{padding:12px 14px}.acc-mail p{margin:0 0 10px}.acc-cta{display:inline-block;background:#0f766e;color:#fff;font-weight:700;border-radius:8px;padding:10px 16px;margin-bottom:10px}
.acc-pie{position:sticky;bottom:0;background:var(--panel);border-top:1px solid var(--line);margin:0 -20px;padding:12px 20px;display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;align-items:center}.acc-pie p{margin:0;flex:1 1 200px}`;

export async function render(el, ctx) {
  C = ctx; MARCADAS = new Set();
  if (!document.getElementById('acc-css')) { const st = document.createElement('style'); st.id = 'acc-css'; st.textContent = CSS; document.head.appendChild(st); }
  el.innerHTML = `<div class="page">${C.headHtml('Equipo y accesos', 'Quién entra, a qué grupo de trabajo y qué puede usar.', '<a class="btn" href="seguridad.html">Seguridad y descargas</a> <button class="btn primary" id="addm">+ Añadir persona</button>')}<div class="card" id="tm"><div class="empty">Cargando…</div></div>
  <div class="card" id="tmods"><div class="empty">Cargando…</div></div>
  <div class="card"><h3>Cómo dar acceso</h3><p class="sub">1. Añade a la persona con el mismo correo de su cuenta de Microsoft de Provalliance. No recibe nada todavía. 2. Pulsa «Enviar invitación de acceso», marca a qué le das acceso y envía. 3. Entra con «Entrar con Microsoft» o, si Microsoft le pide la aprobación de un administrador, crea una contraseña desde el mismo correo. Puedes comprobar antes lo que verá con «Ver como», en la franja de arriba.</p></div></div>`;
  C.bindMenu(el);
  el.querySelector('#addm').onclick = C.addMember;
  await recarga(el);
}
async function recarga(el) {
  const [{ data, error }, sm] = await Promise.all([C.sb.rpc('admin_members'), C.sb.from('space_members').select('*')]);
  if (error) return C.err(error);
  if (sm.error) return C.err(sm.error);
  DATA = data; C.S.spaceMembers = sm.data || [];
  if (el.querySelector('#tm')) { tabla(el); modulos(el); }
}

const ESTADO = { sin: 0, caducada: 1, enviada: 2, dentro: 3 };
const valor = (m, k) => k === 'nombre' ? baja(m.name) : k === 'rol' ? m.role : k === 'acceso' ? ESTADO[estado(m)]
  : k === 'supervisor' ? baja(persona(m.supervisor)?.name) : k.startsWith('g:') ? +!(m.role === 'admin' || gruposDe(m).has(k.slice(2))) : +!(m.role === 'admin' || modsDe(m).has(k.slice(2)));
function ordena(l) { const { k, d } = ORDEN; return k ? [...l].sort((a, b) => { const x = valor(a, k), y = valor(b, k); return (x < y ? -1 : x > y ? 1 : 0) * d || a.name.localeCompare(b.name, 'es'); }) : l; }
const th = (k, t, c = '') => `<th class="${c}" aria-sort="${ORDEN.k === k ? (ORDEN.d > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-ord="${C.esc(k)}">${t}${ORDEN.k === k ? (ORDEN.d > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
function enganchaOrden(box, el) { box.querySelectorAll('[data-ord]').forEach((b) => b.onclick = () => { ORDEN = { k: b.dataset.ord, d: ORDEN.k === b.dataset.ord ? -ORDEN.d : 1 }; tabla(el); modulos(el); }); }
const quien = (m, mail) => `<span style="display:flex;gap:8px;align-items:center">${C.avatar(m.email)} <span><b>${C.esc(m.name)}</b>${m.role === 'admin' ? `<small>Administrador${baja(m.email) === baja(C.S.me.email) ? ' (tú)' : ''}</small>` : ''}${mail ? `<small>${C.esc(m.email)}</small>` : ''}</span></span>`;

function acceso(m) {
  const e = estado(m);
  if (e === 'dentro') return `<span class="acc-ok">Ha entrado</span>${m.ultimo_acceso ? `<small>Última entrada: ${fecha(m.ultimo_acceso)}</small>` : ''}`;
  if (e === 'enviada') return `<span class="acc-w">Invitación enviada</span><small title="El enlace vale hasta el ${fecha(m.invite_expira)}">El ${fecha(m.invitada_at)}</small>`;
  if (e === 'caducada') return `<span class="acc-w">Invitación caducada</span><small>Se envió el ${fecha(m.invitada_at)}</small>`;
  return '<b>Sin invitar</b><small>No se le ha enviado nada</small>';
}
function tabla(el) {
  const box = el.querySelector('#tm'), esc = C.esc, sp = C.S.spaces, l = ordena(DATA), n = (e) => DATA.filter((m) => m.role !== 'admin' && estado(m) === e).length;
  const vc = !!window.__sqVc;
  box.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:center;margin-bottom:10px"><div><h3 style="margin:0">Personas y grupos de trabajo</h3><p class="sub" style="margin:0">Sin invitar: ${n('sin')} · Invitación enviada: ${n('enviada') + n('caducada')} · Ya han entrado: ${n('dentro')}</p></div><button class="btn primary" id="acc-varias"></button></div>
  <div class="tablewrap" style="border:0"><table class="grid acc-g acc-t"><thead><tr><th>Invitar</th>${th('nombre', 'Persona')}${sp.map((s) => th('g:' + s.id, esc(s.name), 'c')).join('')}${th('acceso', 'Acceso')}<th></th></tr></thead><tbody>
  ${l.map((m) => { const adm = m.role === 'admin', g = gruposDe(m), dentro = m.activated, e = esc(m.email); return `<tr><td class="${adm || dentro ? 'v' : 'w'}" ${adm || dentro ? '' : 'data-l="Marcar para invitar"'}>${adm || dentro ? '' : `<input type="checkbox" data-inv="${e}" aria-label="Marcar a ${esc(m.name)} para invitar" ${MARCADAS.has(m.email) ? 'checked' : ''}>`}</td><td class="w">${quien(m, 1)}</td>
    ${sp.map((s) => `<td class="c" data-l="${esc(s.name)}">${adm ? 'Todo' : `<input type="checkbox" data-sp="${esc(s.id)}" data-em="${e}" aria-label="${esc(s.name)}, ${esc(m.name)}" ${g.has(s.id) ? 'checked' : ''}>`}</td>`).join('')}
    <td class="w"><div>${acceso(m)}</div></td><td>${baja(m.email) === baja(C.S.me.email) ? '' : dentro ? `<button class="btn sm ghost" data-clave="${e}">Nueva contraseña</button>` : `<button class="btn sm" data-una="${e}">${m.invitada_at ? 'Reenviar invitación' : 'Enviar invitación de acceso'}</button>`}</td></tr>`; }).join('')}
  </tbody></table></div>`;
  const varias = box.querySelector('#acc-varias');
  const cuenta = () => { varias.disabled = !MARCADAS.size || vc; varias.textContent = MARCADAS.size ? `Enviar a las marcadas (${MARCADAS.size})` : 'Enviar a las marcadas'; }; cuenta();
  enganchaOrden(box, el);
  box.querySelectorAll('[data-inv]').forEach((c) => c.onchange = () => { MARCADAS[c.checked ? 'add' : 'delete'](c.dataset.inv); cuenta(); });
  box.querySelectorAll('[data-sp]').forEach((c) => c.onchange = async () => {
    const row = { space_id: c.dataset.sp, email: c.dataset.em };
    const { error } = c.checked ? await C.sb.from('space_members').insert(row) : await C.sb.from('space_members').delete().match(row);
    if (error) { c.checked = !c.checked; return C.err(error); }
    const sm = await C.sb.from('space_members').select('*'); if (!sm.error) C.S.spaceMembers = sm.data || []; C.toast('Acceso actualizado');
  });
  varias.onclick = () => invitar(DATA.filter((m) => MARCADAS.has(m.email)), el);
  box.querySelectorAll('[data-una]').forEach((b) => b.onclick = () => invitar([persona(b.dataset.una)], el));
  box.querySelectorAll('[data-clave]').forEach((b) => b.onclick = () => nuevaClave(persona(b.dataset.clave), el));
}

function modulos(el) {
  const box = el.querySelector('#tmods'), esc = C.esc, yo = baja(C.S.me.email);
  const l = ordena(DATA); if (!ORDEN.k) l.sort((a, b) => (baja(b.email) === yo) - (baja(a.email) === yo));
  box.innerHTML = `<h3>Qué puede usar cada persona</h3>
  <p class="sub">Mi trabajo y Xima. Los administradores lo tienen todo; de ellos solo se elige el supervisor. ★ necesita conectar Microsoft 365 (ampliación).</p>
  <div class="tablewrap" style="border:0"><table class="grid acc-g" style="white-space:nowrap"><thead><tr>${th('nombre', 'Persona')}${th('supervisor', 'Supervisor')}${MODS.map(([k, n, up]) => th('m:' + k, n + (up ? ' ★' : ''), 'c')).join('')}</tr></thead><tbody>
  ${l.map((m) => { const adm = m.role === 'admin', s = modsDe(m), e = esc(m.email); return `<tr class="${baja(m.email) === yo ? 'acc-yo' : ''}"><td>${quien(m)}</td>
    <td><select class="input" data-sup="${e}" aria-label="Supervisor de ${esc(m.name)}" style="width:auto;padding:3px 6px;font-size:12.5px"><option value="">Sin supervisor</option>${DATA.filter((x) => x.email !== m.email).map((x) => `<option value="${esc(x.email)}" ${baja(m.supervisor) === baja(x.email) ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></td>
    ${MODS.map(([k, n]) => `<td class="c"><input type="checkbox" data-mod="${k}" data-em="${e}" aria-label="${n}, ${esc(m.name)}" ${adm || s.has(k) ? 'checked' : ''} ${adm ? 'disabled' : ''}></td>`).join('')}</tr>`; }).join('')}
  </tbody></table></div><p class="sub" style="margin:8px 0 0">El supervisor aprueba lo que esa persona pide: sus presupuestos de obra, las facturas que pasan de lo aceptado y los acuerdos que propone.</p>`;
  enganchaOrden(box, el);
  box.querySelectorAll('[data-mod]').forEach((c) => c.onchange = async () => {
    const m = persona(c.dataset.em), s = modsDe(m); s[c.checked ? 'add' : 'delete'](c.dataset.mod);
    const { error } = await C.sb.from('members').update({ modulos: aModulos(s) }).eq('email', m.email);
    if (error) { c.checked = !c.checked; return C.err(error); }
    m.modulos = aModulos(s); C.toast('Permisos de ' + pila(m.name) + ' actualizados');
  });
  box.querySelectorAll('[data-sup]').forEach((c) => c.onchange = async () => {
    const m = persona(c.dataset.sup), sup = persona(c.value), vuelve = () => { c.value = persona(m.supervisor)?.email || ''; };
    if (sup && baja(m.email) === yo && !(await C.confirmBox(`¿Poner a ${sup.name} como tu supervisor?`, `Necesitarás su aprobación para tus presupuestos de obra, las facturas que pasen de lo aceptado y los acuerdos que propongas. Lo que te pide tu equipo te sigue llegando a ti.`))) return vuelve();
    const { error } = await C.sb.from('members').update({ supervisor: c.value || null }).eq('email', m.email);
    if (error) { vuelve(); return C.err(error); }
    m.supervisor = c.value || null; C.toast(c.value ? 'Supervisor de ' + pila(m.name) + ' guardado' : 'Supervisor quitado');
  });
}

async function llama(action, email) {
  const { data, error } = await C.sb.functions.invoke('account', { body: { action, email } });
  if (error) { let t = error.message; try { t = (await error.context.json()).error || t; } catch { /* sin detalle */ } throw new Error(t); }
  if (data?.error) throw new Error(data.error);
}
const cabecera = (m, asunto) => `<dl><dt>De</dt><dd>${C.esc(C.S.me.name)} (tu cuenta de Microsoft)</dd><dt>Para</dt><dd>${C.esc(m.email)}</dd><dt>Asunto</dt><dd>${asunto}</dd></dl>`;

/* Ventana de invitación: primero los accesos, después el correo. No se guarda nada hasta pulsar enviar. */
function invitar(l, el) {
  if (!l.length || window.__sqVc) return;
  const esc = C.esc, sp = C.S.spaces, r = document.getElementById('modal-root'), P = l.map((m) => ({ m, g: gruposDe(m), s: modsDe(m), hecho: false })), una = l.length === 1;
  const resumen = (p) => esc([...sp.filter((s) => p.g.has(s.id)).map((s) => s.name), ...MODS.filter(([k]) => p.s.has(k)).map(([, n]) => n)].join(', ') || 'Nada marcado');
  const casillas = (p, i, t, lista, set) => lista.map(([k, n]) => `<label><input type="checkbox" data-i="${i}" data-t="${t}" value="${esc(k)}" ${set.has(k) ? 'checked' : ''}>${esc(n)}</label>`).join('');
  const m0 = l[0];
  r.innerHTML = `<div class="modal"><div class="box acc-m" role="dialog" aria-modal="true" aria-labelledby="acc-t"><h3 id="acc-t">${una ? 'Enviar invitación a ' + esc(m0.name) : `Enviar ${l.length} invitaciones`}</h3>
    <h4>1. A qué ${una ? 'le' : 'les'} das acceso</h4>${una ? '' : '<p class="sub" style="margin:0">Pulsa cada nombre para cambiar lo que tiene marcado.</p>'}
    ${P.map((p, i) => `<details ${una ? 'open' : ''}><summary><b>${esc(p.m.name)}</b><span data-r="${i}">${resumen(p)}</span></summary><fieldset><legend>Grupos de Equipo</legend><div class="acc-cs">${casillas(p, i, 'g', sp.map((s) => [s.id, s.name]), p.g)}</div></fieldset><fieldset><legend>Mi trabajo y Xima</legend><div class="acc-cs">${casillas(p, i, 's', MODS, p.s)}</div></fieldset></details>`).join('')}
    <h4>2. El correo que ${una ? 'recibe' : 'recibe cada persona'}</h4><div class="acc-mail">${cabecera(m0, 'Ya puedes entrar en Silaquia')}<div><p>Hola, ${esc(pila(m0.name))}:</p><p>Te he dado acceso a Silaquia, la herramienta donde llevamos el trabajo del equipo.</p><span class="acc-cta">Entrar en Silaquia</span><p>Pulsa «Entrar con Microsoft» y usa tu cuenta de trabajo. No necesitas contraseña nueva.</p><p>¿Microsoft te pide la aprobación de un administrador? Entonces <u>crea una contraseña desde este enlace</u>. Vale 14 días y es solo para ti.</p><p style="margin:0">${esc(pila(C.S.me.name))}</p></div></div>
    <div class="acc-pie"><p id="acc-av" class="acc-w" role="status"></p><button class="btn" id="cx">Cancelar</button><button class="btn primary" id="ok">${una ? 'Guardar accesos y enviar' : `Guardar y enviar ${l.length} correos`}</button></div></div></div>`;
  const av = r.querySelector('#acc-av'), ok = r.querySelector('#ok'), cx = r.querySelector('#cx');
  const revisa = () => { const x = P.filter((p) => !p.g.size).map((p) => p.m.name); av.textContent = x.length ? `${x.join(', ')}: sin grupo de Equipo. Puedes enviarla igualmente.` : ''; ok.disabled = P.some((p) => !p.g.size && !p.s.size); }; revisa();
  let ocupado = false;
  const cierra = () => { if (ocupado) return; r.innerHTML = ''; document.removeEventListener('keydown', tecla); };
  const tecla = (e) => { if (e.key === 'Escape') cierra(); }; document.addEventListener('keydown', tecla);
  cx.onclick = cierra; r.querySelector('.modal').onclick = (e) => { if (e.target.classList.contains('modal')) cierra(); };
  r.querySelectorAll('[data-i]').forEach((c) => c.onchange = () => { const p = P[+c.dataset.i]; p[c.dataset.t][c.checked ? 'add' : 'delete'](c.value); r.querySelector(`[data-r="${c.dataset.i}"]`).innerHTML = resumen(p); revisa(); });
  ok.onclick = async () => {
    ocupado = true; ok.disabled = cx.disabled = true; r.querySelectorAll('[data-i]').forEach((c) => c.disabled = true);
    const mal = [];
    for (const p of P.filter((x) => !x.hecho)) { // de una en una: si una falla, las demás salen
      ok.textContent = 'Enviando a ' + pila(p.m.name) + '…';
      try {
        const { error } = await C.sb.rpc('accesos_guardar', { p_email: p.m.email, p_grupos: [...p.g], p_modulos: aModulos(p.s) });
        if (error) throw error;
        await llama('invitar', p.m.email); p.hecho = true; MARCADAS.delete(p.m.email);
      } catch (e) { mal.push(`${p.m.name}: ${e.message || e}`); }
    }
    ocupado = false; await recarga(el);
    const bien = P.filter((p) => p.hecho).length;
    if (!mal.length) { cierra(); C.toast(una ? 'Invitación enviada a ' + m0.name : `${bien} invitaciones enviadas`); return; }
    av.textContent = (bien ? (bien === 1 ? 'Una enviada. ' : `${bien} enviadas. `) : '') + 'No se ha podido enviar a ' + mal.join(' · ');
    ok.textContent = 'Reintentar'; ok.disabled = cx.disabled = false; cx.textContent = 'Cerrar';
    P.forEach((p, i) => { if (!p.hecho) r.querySelectorAll(`[data-i="${i}"]`).forEach((c) => c.disabled = false); });
  };
  ok.focus({ preventScroll: true });
}
async function nuevaClave(m, el) {
  if (!m || window.__sqVc) return;
  if (!(await C.confirmBox(`¿Enviar una contraseña nueva a ${m.name}?`, `Le llega a ${m.email} un enlace que vale 24 horas. Su contraseña actual deja de valer y se cierran sus sesiones. Sus tareas y notas no se tocan, y puede seguir entrando con Microsoft.`))) return;
  try { await llama('clave', m.email); C.toast('Enlace enviado a ' + m.name); recarga(el); } catch (e) { C.err(e); }
}
