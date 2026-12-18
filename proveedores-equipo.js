/* Synqalia · Works · Presupuestos de proveedores (portal) en la ficha (18/12/2026, Jaime).
   Desde la ficha de una obra, mantenimiento o clima: pedir presupuesto a proveedores de la Agenda (les llega un correo
   con acceso al portal), ver lo que envían lado a lado, elegir (pasa a la lista de la ficha como presupuesto de
   proveedor y se acepta con el circuito de siempre), pedir un cambio o rechazar con comentario para el proveedor.
   También las facturas que suben por el portal (pedir cambio o rechazar antes del visto bueno) y sus reclamaciones
   de pago (reenviar a financiero con el correo de siempre, o solo responder).
   Lee y escribe solo por funciones del servidor (prov_*), que comprueban empresa y acceso a la ficha. */

let X; // { C, b, it, rerender, eur, fd, quien, teamStorage, isRef, refName, categorias, reclamarPortal }
const PANEL = {};
const esc = (s) => X.C.esc(s);
const hoy = () => new Date().toISOString().slice(0, 10);
const masDias = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const ESTADO_OF = { enviada: ['Recibido', 'rev'], sustituida: ['Versión anterior', ''], elegida: ['Elegido · por aceptar', 'rev'], aceptada: ['Aceptado', 'ok'], cambio: ['Cambio pedido', 'warn'], rechazada: ['Rechazado', 'bad'], no_adjudicada: ['No adjudicado', ''] };
const ESTADO_FAC = { recibida: ['Sin visto bueno', 'warn'], validada: ['Con visto bueno', 'ok'], enviada: ['En financiero', 'ok'], cambio: ['Cambio pedido', 'warn'], rechazada: ['Rechazada', 'bad'], anulada: ['Anulada', ''] };
const pill = ([t, c]) => `<span class="pv-pill ${c}">${esc(t)}</span>`;

const CSS = `.pv .pv-pill{display:inline-block;font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:#eef0f4;color:#3d4452;white-space:nowrap}
.pv .pv-pill.ok{background:#d6f5f0;color:#0b5f55}.pv .pv-pill.rev{background:#dfe6fb;color:#2b4fd8}.pv .pv-pill.warn{background:#fff4e0;color:#8a5300}.pv .pv-pill.bad{background:#fdecea;color:#b0302a}
.pv-sol{border:1px solid var(--line);border-radius:10px;padding:9px 11px;display:grid;gap:8px;margin-top:8px}
.pv-t{width:100%;border-collapse:collapse;font-size:12.5px}.pv-t th{text-align:left;color:var(--muted);font-weight:600;padding:4px 6px;border-bottom:1px solid var(--line)}.pv-t td{padding:6px;border-bottom:1px solid var(--line);vertical-align:top}.pv-t td.n{text-align:right;font-variant-numeric:tabular-nums;font-weight:700}
.pv-wrap{overflow-x:auto}.pv-rec{border:1px solid #f0c9c5;background:#fdf3f2;border-radius:10px;padding:9px 11px;margin-top:8px}
.pv-provs{max-height:240px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:4px}.pv-provs label{display:grid;grid-template-columns:auto 1fr 1fr;gap:8px;align-items:center;padding:4px;font-size:13px}`;

export function html(it) {
  return `<div class="ob-ap pv" data-pv="${it.id}"><h4>Presupuestos de proveedores (portal)</h4><div class="sc">Cargando…</div></div>`;
}

export async function montar(root, ctx) {
  X = ctx; const el = root.querySelector('.pv'); if (!el) return;
  if (!document.getElementById('pv-css')) { const s = document.createElement('style'); s.id = 'pv-css'; s.textContent = CSS; document.head.appendChild(s); }
  const { data, error } = await X.C.sb.rpc('prov_panel', { p_item: X.it.id });
  if (error) { el.innerHTML = `<h4>Presupuestos de proveedores (portal)</h4><div class="sc">No se pueden leer (${esc(error.message)}).</div>`; return; }
  PANEL[X.it.id] = data || [];
  pintar(el);
  marcarLineas(root);
}

function ofertasDe(s) { return s.invitados.flatMap((i) => i.ofertas.map((o) => ({ ...o, inv: i }))); }

function pintar(el) {
  const sols = PANEL[X.it.id] || [];
  const recs = sols.flatMap((s) => s.invitados.flatMap((i) => i.facturas.flatMap((f) => f.reclamaciones.filter((r) => r.estado === 'abierta').map((r) => ({ s, i, f, r })))));
  el.innerHTML = `<h4>Presupuestos de proveedores (portal)</h4>
    ${recs.map(({ i, f, r }) => `<div class="pv-rec" data-rec="${r.id}"><b style="color:#b0302a">Reclamación de ${esc(i.empresa)}</b> · ${esc(f.numero)} · ${X.eur(f.importe)} · ${esc(X.fd(r.created_at))}
      <div>«${esc(r.nota)}»</div><div class="sc">${f.enviada_at ? 'En financiero desde el ' + esc(X.fd(f.enviada_at)) : ''}${f.fecha_pago ? ' · pago previsto ' + esc(X.fd(f.fecha_pago)) : ''}</div>
      <div class="acts"><button class="btn sm primary" data-pva="reenviar">Reenviar a financiero</button><button class="btn sm" data-pva="responder">Responder sin reenviar</button></div></div>`).join('')}
    ${sols.map((s) => {
      const ofs = ofertasDe(s); const vivas = ofs.filter((o) => o.estado !== 'sustituida').sort((a, z) => a.importe - z.importe);
      const elegida = ofs.some((o) => ['elegida', 'aceptada'].includes(o.estado));
      const facs = s.invitados.flatMap((i) => i.facturas.map((f) => ({ ...f, inv: i })));
      return `<div class="pv-sol" data-sol="${s.id}"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><div><b>${esc(s.capitulo || 'Presupuesto')}</b> <span class="sc">· fecha límite ${esc(X.fd(s.fecha_limite))}${s.fecha_limite < hoy() && s.estado === 'abierta' ? ' (pasada)' : ''} · ${s.estado === 'adjudicada' ? 'adjudicada' : s.invitados.length + ' invitados, ' + new Set(vivas.map((o) => o.inv.id)).size + ' con oferta'}</span></div></div>
        <div class="sc" style="white-space:pre-wrap">${esc(s.descripcion)}</div>
        <div class="pv-wrap"><table class="pv-t"><thead><tr><th>Proveedor</th><th>Estado</th><th style="text-align:right">Sin IVA</th><th>Plazo</th><th>Pagos</th><th></th></tr></thead><tbody>
        ${s.invitados.map((i) => { const o = i.ofertas[0]; const st = i.estado === 'retirada' ? ['Acceso retirado', ''] : o ? ESTADO_OF[o.estado] : i.correo_error ? ['Correo no enviado', 'bad'] : i.correo_pendiente ? ['Correo pendiente', 'warn'] : i.vista_at ? ['Ha entrado, sin enviar', 'warn'] : ['Invitado', ''];
          return `<tr data-inv="${i.id}"><td><b>${esc(i.empresa)}</b><div class="sc">${esc(i.email)}${o ? ' · v' + o.version + ' ' + esc(X.fd(o.created_at)) : ''}</div>${o?.comentario ? `<div class="sc">«${esc(o.comentario)}»</div>` : ''}${o?.notas ? `<div class="sc">Nota: ${esc(o.notas)}</div>` : ''}</td>
            <td>${pill(st)}</td><td class="n">${o ? X.eur(o.importe) : '—'}</td><td>${esc(o?.plazo || '—')}</td><td class="sc">${o ? (o.plan || []).map((h) => esc(h.pct + ' %' + (h.cuando ? ' ' + h.cuando : ''))).join('<br>') || '—' : '—'}</td>
            <td style="white-space:nowrap">${o ? `<button class="btn sm" data-pva="pdf" data-of="${o.id}">PDF</button>` : ''}${o && o.estado === 'enviada' && !elegida ? `<button class="btn sm primary" data-pva="elegir" data-of="${o.id}">Elegir</button>` : ''}${o && ['enviada', 'elegida'].includes(o.estado) ? `<button class="btn sm" data-pva="cambio" data-of="${o.id}">Pedir cambio</button><button class="btn sm danger" data-pva="rechazar" data-of="${o.id}">Rechazar</button>` : ''}${s.estado === 'abierta' && i.estado !== 'retirada' && !o ? `<button class="btn sm" data-pva="retirar">Retirar acceso</button>` : ''}</td></tr>`; }).join('')}
        </tbody></table></div>
        ${ofs.some((o) => o.estado === 'elegida') ? '<div class="sc">La oferta elegida está en «Proveedores, certificaciones y facturas»: acéptala allí (o pide la aceptación a tu responsable). Al aceptarla, el proveedor lo ve y a los demás les sale «No adjudicado».</div>' : ''}
        ${facs.length ? `<div><b style="font-size:12.5px">Facturas subidas por el proveedor</b><div class="pv-wrap"><table class="pv-t"><tbody>${facs.map((f) => `<tr data-fac="${f.id}"><td>${esc(f.numero)}${f.tipo === 'certificacion' ? ' · certificación' : ''}<div class="sc">${esc(f.inv.empresa)} · subida ${esc(X.fd(f.created_at))}${f.fecha_pago ? ' · pago previsto ' + esc(X.fd(f.fecha_pago)) : ''}</div>${f.comentario ? `<div class="sc">«${esc(f.comentario)}»</div>` : ''}</td><td>${pill(ESTADO_FAC[f.estado] || [f.estado, ''])}</td><td class="n">${X.eur(f.importe)}</td><td style="white-space:nowrap">${f.estado === 'recibida' ? '<button class="btn sm" data-pva="fcambio">Pedir cambio</button><button class="btn sm danger" data-pva="frechazar">Rechazar</button>' : ''}</td></tr>`).join('')}</tbody></table></div><div class="sc">El visto bueno y el envío a financiero se hacen en «Proveedores, certificaciones y facturas», como siempre.</div></div>` : ''}
        ${s.estado === 'abierta' ? `<div class="acts"><button class="btn sm" data-pva="invitar">+ Invitar a otro proveedor</button><button class="btn sm" data-pva="recordar">Recordar a quien falta</button><button class="btn sm" data-pva="ampliar">Cambiar fecha límite</button></div>` : ''}</div>`;
    }).join('') || '<div class="sc">Pide presupuesto a uno o varios proveedores: les llega un correo desde tu Outlook y lo suben ellos aquí.</div>'}
    ${sols.some((s) => s.invitados.some((i) => i.correo_pendiente)) ? '<div class="sc" style="color:#9a6a00">Hay correos pendientes. Salen desde el Outlook de quien pidió el presupuesto: si no tiene Microsoft 365 conectado (Inicio › Conectar Microsoft 365), esperan hasta que lo conecte.</div>' : ''}
    <div class="acts"><button class="btn sm primary" data-pva="nueva">Pedir presupuesto a proveedores</button></div>`;
  el.onclick = (e) => { const bt = e.target.closest('[data-pva]'); if (bt) accion(el, bt).catch((er) => X.C.toast(er.message || String(er))); };
}

async function rpc(fn, args) { const { data, error } = await X.C.sb.rpc(fn, args); if (error) throw new Error(error.message); return data; }
async function enviarYa() { try { const { data } = await X.C.sb.functions.invoke('proveedores', { body: { action: 'enviar' } }); return data; } catch (e) { return null; } }
async function recargar(el) { PANEL[X.it.id] = await rpc('prov_panel', { p_item: X.it.id }); pintar(el); }

async function accion(el, bt) {
  const a = bt.dataset.pva; const C = X.C;
  const sid = +bt.closest('[data-sol]')?.dataset.sol; const s = (PANEL[X.it.id] || []).find((x) => x.id === sid);
  const ofId = +bt.dataset.of; const inv = +bt.closest('[data-inv]')?.dataset.inv;
  if (a === 'nueva') return formSolicitud(el);
  if (a === 'pdf') { const o = ofertasDe(s).find((x) => x.id === ofId); const w = window.open('about:blank', '_blank'); try { const u = await X.teamStorage(C.sb).url(o.archivo); if (w) w.location = u; } catch (e) { if (w) w.close(); C.toast('No se pudo abrir el PDF'); } return; }
  if (a === 'elegir') {
    const o = ofertasDe(s).find((x) => x.id === ofId);
    if (!(await C.confirmBox('Elegir oferta', `${o.inv.empresa} · ${X.eur(o.importe)} sin IVA.\n\nPasa a «Proveedores, certificaciones y facturas» como presupuesto de proveedor para aceptarlo (o pedir la aceptación a tu responsable). El proveedor la verá «en revisión» hasta que se acepte.`))) return;
    await rpc('prov_elegir', { p_oferta: ofId }); C.toast('Oferta elegida: acéptala en la lista de la ficha'); X.rerender(); return;
  }
  if (a === 'cambio' || a === 'rechazar') {
    const t = await C.ask(a === 'cambio' ? 'Pedir un cambio al proveedor' : 'Rechazar el presupuesto', 'Comentario que verá el proveedor', ''); if (!t) return;
    await rpc('prov_oferta_decidir', { p_oferta: ofId, p_decision: a === 'cambio' ? 'cambio' : 'rechazada', p_comentario: t });
    await enviarYa(); C.toast(a === 'cambio' ? 'Cambio pedido: le llega por correo' : 'Rechazado: le llega por correo'); X.rerender(); return;
  }
  if (a === 'fcambio' || a === 'frechazar') {
    const fid = +bt.closest('[data-fac]').dataset.fac;
    const t = await C.ask(a === 'fcambio' ? 'Pedir un cambio en la factura' : 'Rechazar la factura', 'Comentario que verá el proveedor (sale de la lista de la ficha)', ''); if (!t) return;
    await rpc('prov_factura_decidir', { p_factura: fid, p_decision: a === 'fcambio' ? 'cambio' : 'rechazada', p_comentario: t });
    await enviarYa(); C.toast('Hecho: le llega por correo'); X.rerender(); return;
  }
  if (a === 'retirar') { if (!(await C.confirmBox('Retirar acceso', 'El proveedor deja de ver esta solicitud.'))) return; await rpc('prov_retirar', { p_inv: inv }); return recargar(el); }
  if (a === 'recordar') { const n = await rpc('prov_recordar', { p_sol: sid }); await enviarYa(); C.toast(n ? `Recordatorio a ${n} proveedor${n > 1 ? 'es' : ''}` : 'Todos han enviado ya su presupuesto'); return recargar(el); }
  if (a === 'ampliar') { const d = await C.ask('Fecha límite', 'Nueva fecha (AAAA-MM-DD)', s.fecha_limite); if (!d) return; if (!/^\d{4}-\d{2}-\d{2}$/.test(d.trim())) return C.toast('Escribe la fecha como AAAA-MM-DD'); await rpc('prov_ampliar', { p_sol: sid, p_fecha: d.trim() }); await enviarYa(); C.toast('Fecha cambiada y avisados los proveedores'); return recargar(el); }
  if (a === 'invitar') { const inv2 = await elegirProveedores('Invitar a otro proveedor', s.invitados.map((i) => i.email)); if (!inv2?.length) return; await rpc('prov_invitar', { p_sol: sid, p_invitados: inv2 }); await enviarYa(); C.toast('Invitación enviada'); return recargar(el); }
  if (a === 'reenviar' || a === 'responder') {
    const rid = +bt.closest('[data-rec]').dataset.rec;
    const x = (PANEL[X.it.id] || []).flatMap((s2) => s2.invitados.flatMap((i) => i.facturas.flatMap((f) => f.reclamaciones.map((r) => ({ i, f, r }))))).find((y) => y.r.id === rid);
    const resp = await C.ask(a === 'reenviar' ? 'Reenviar a financiero' : 'Responder al proveedor', 'Respuesta que verá el proveedor (opcional)', a === 'reenviar' ? 'Hemos trasladado la reclamación a financiero.' : '');
    if (resp == null) return;
    if (a === 'reenviar') { const ok = await X.reclamarPortal(x.f.linea_id, x.i.empresa, x.r.nota); if (!ok) return; }
    await rpc('prov_reclamacion_atender', { p_rec: rid, p_reenviada: a === 'reenviar', p_respuesta: resp }); await enviarYa();
    C.toast(a === 'reenviar' ? 'Reclamación reenviada; el proveedor lo ve en su portal' : 'Respuesta enviada al proveedor'); X.rerender(); return;
  }
}

/* Proveedores de la Agenda (Empresas) con su correo; se puede escribir otro correo o añadir uno nuevo. */
function empresasAgenda() {
  const C = X.C; const ag = C.board(X.b?.columns?.find((c) => c.key === 'proveedor_ag')?.link?.board)
    || C.S.boards.find((b) => b.space_id === 'agenda' && b.name === 'Empresas');
  return ag ? C.topItems(ag.id).map((e) => ({ id: e.id, nombre: e.name, email: String(e.data?.email || '').trim(), tipo: e.data?.tipo || '' }))
    .sort((a, z) => (z.tipo === 'Proveedor de obra') - (a.tipo === 'Proveedor de obra') || a.nombre.localeCompare(z.nombre)) : [];
}
function provListHtml(ya) {
  return empresasAgenda().filter((e) => !ya.includes(e.email.toLowerCase())).slice(0, 400).map((e) => `<label data-n="${esc(e.nombre.toLowerCase())}"><input type="checkbox" data-eid="${e.id}" data-nom="${esc(e.nombre)}"><span>${esc(e.nombre)}${e.tipo ? `<span class="sc"> · ${esc(e.tipo)}</span>` : ''}</span><input class="input" type="email" placeholder="correo" value="${esc(e.email)}" data-mail></label>`).join('');
}
function leerProvs(r) {
  const out = [];
  r.querySelectorAll('.pv-provs input[type=checkbox]:checked').forEach((c) => { const m = c.closest('label').querySelector('[data-mail]').value.trim(); out.push({ empresa_id: +c.dataset.eid, empresa: c.dataset.nom, email: m }); });
  const nn = r.querySelector('[name=nuevo_nombre]')?.value.trim(), nm = r.querySelector('[name=nuevo_email]')?.value.trim();
  if (nn || nm) out.push({ empresa: nn || nm, email: nm });
  return out;
}
const provBloque = (ya) => `<div class="fl"><span>Proveedores (de la Agenda · marca y revisa su correo)</span><input class="input" placeholder="Buscar…" data-buscar>
  <div class="pv-provs">${provListHtml(ya) || '<div class="sc" style="padding:6px">No hay empresas en la Agenda.</div>'}</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px"><input class="input" name="nuevo_nombre" placeholder="Otro: nombre de la empresa"><input class="input" type="email" name="nuevo_email" placeholder="su correo"></div></div>`;
function bindBuscar(r) { const q = r.querySelector('[data-buscar]'); if (q) q.oninput = () => { const v = q.value.trim().toLowerCase(); r.querySelectorAll('.pv-provs label').forEach((l) => { l.hidden = v && !l.dataset.n.includes(v); }); }; }
function validar(list) {
  if (!list.length) return 'Elige al menos un proveedor';
  const mal = list.find((p) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)); if (mal) return `Falta un correo válido para ${mal.empresa}`;
  return '';
}

async function elegirProveedores(title, ya) {
  const r = document.getElementById('modal-root');
  return new Promise((res) => {
    r.innerHTML = `<div class="modal"><form class="box" style="width:min(560px,100%)"><h3>${esc(title)}</h3>${provBloque(ya)}
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button type="button" class="btn" id="cx">Cancelar</button><button class="btn primary">Invitar</button></div></form></div>`;
    bindBuscar(r);
    r.querySelector('#cx').onclick = () => { r.innerHTML = ''; res(null); };
    r.querySelector('form').onsubmit = (e) => { e.preventDefault(); const l = leerProvs(r); const m = validar(l); if (m) return X.C.toast(m); r.innerHTML = ''; res(l); };
  });
}

async function formSolicitud(el) {
  const C = X.C; const r = document.getElementById('modal-root');
  r.innerHTML = `<div class="modal"><form class="box" style="width:min(600px,100%);max-height:92vh;overflow:auto"><h3>Pedir presupuesto a proveedores</h3>
    <p class="sc" style="margin:0 0 8px">A cada proveedor le llega un correo de Obras Provalliance con acceso solo a esta solicitud. Lo que envíen aparece aquí.</p>
    <label class="fl">Capítulo<input class="input" name="capitulo" list="pv-caps" placeholder="Instalaciones, Obra civil…"><datalist id="pv-caps">${(X.categorias || []).map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
    <label class="fl">Qué se pide (lo verá el proveedor)<textarea class="input" name="descripcion" rows="4" required></textarea></label>
    <label class="fl">Fecha límite para enviar<input class="input" type="date" name="fecha" required value="${masDias(14)}" min="${hoy()}"></label>
    <label class="fl">Planos, fotos o pliego para el proveedor (opcional)<input class="input" type="file" name="adjuntos" multiple></label>
    ${provBloque([])}
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button type="button" class="btn" id="cx">Cancelar</button><button class="btn primary">Enviar invitaciones</button></div></form></div>`;
  bindBuscar(r);
  r.querySelector('#cx').onclick = () => { r.innerHTML = ''; };
  r.querySelector('form').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; const list = leerProvs(r); const m = validar(list); if (m) return C.toast(m);
    const bt = f.querySelector('button.primary'); bt.disabled = true; bt.textContent = 'Enviando…';
    try {
      const refs = [];
      for (const fl of [...f.adjuntos.files]) { if (fl.size > 50 * 1024 * 1024) { C.toast(`«${fl.name}» pasa de 50 MB`); continue; } refs.push(await X.teamStorage(C.sb).upload(X.b.id, X.it.id, fl)); }
      await rpc('prov_solicitud_crear', { p_item: X.it.id, p_capitulo: f.capitulo.value, p_descripcion: f.descripcion.value, p_fecha_limite: f.fecha.value, p_adjuntos: refs, p_invitados: list });
      r.innerHTML = '';
      const env = await enviarYa();
      C.toast(env?.sinConfigurar ? 'Solicitud creada. Los correos saldrán cuando se active el buzón de Obras Provalliance.' : `Solicitud enviada a ${list.length} proveedor${list.length > 1 ? 'es' : ''}`);
      await recargar(el);
    } catch (er) { bt.disabled = false; bt.textContent = 'Enviar invitaciones'; C.toast('No se pudo crear: ' + (er.message || er)); }
  };
}

/* En la lista de la ficha: marca las líneas que vienen del portal. */
function marcarLineas(root) {
  const fs = Array.isArray(X.it.data?.facturas) ? X.it.data.facturas : [];
  fs.filter((f) => f.origen === 'portal').forEach((f) => {
    const row = root.querySelector(`.ob-fac[data-fid="${window.CSS.escape(f.id)}"] .top > div`);
    if (row && !row.querySelector('.pv-tag')) row.insertAdjacentHTML('beforeend', ' <span class="pv-tag sc" style="color:#2b4fd8;font-weight:700">· subido por el proveedor</span>');
  });
}
