/* Synqalia · Red · Retroplanning
   Un plan por expediente del local (apertura, adquisición, traspaso) con fecha objetivo y owner.
   Las tareas salen de una plantilla editable (retro_plantillas) y cada una lleva departamento, responsable
   y fecha límite calculada hacia atrás desde la fecha objetivo. Mover la fecha objetivo mueve las pendientes.
   Quién ve y quién cambia lo decide el servidor (local_ve, retro_puede, red_permisos «retroplanning»). */

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const yo = () => String(C.S.me?.email || '').toLowerCase();
const fd = (d) => (d ? C.fmtD(String(d).slice(0, 10)) : '');
const hoy = () => new Date().toISOString().slice(0, 10);
const quien = (e) => C.member(e)?.name || e || '—';
export const TIPOS = { apertura: 'Apertura', adquisicion: 'Adquisición', traspaso: 'Traspaso', cierre: 'Cierre' };
// Grupos de trabajo que tienen Retroplanning en su menú y el departamento que les toca en las tareas.
const DEP_DE = { works: 'Obras', expansion: 'Expansión', propios: 'Área manager', franquicias: 'Franquicias', agenda: '' };
export const esRetro = (sid) => sid in DEP_DE;
const DEPTS = ['Expansión', 'Obras', 'Área manager', 'Franquicias', 'Financiero', 'Legal', 'RRHH', 'Compras', 'Marketing', 'Sistemas', 'Dirección'];
const EST = { pendiente: ['Pendiente', '#c4c4c4'], en_curso: ['En curso', '#fdab3d'], hecha: ['Hecha', '#00c875'], no_aplica: ['No aplica', '#7f8794'] };
const tarde = (t) => ['pendiente', 'en_curso'].includes(t.estado) && t.fecha_limite && t.fecha_limite < hoy();
const dias = (n) => (n === 0 ? 'el día' : n < 0 ? `${-n} días antes` : `${n} días después`);
const memberOpts = (sel) => '<option value="">—</option>' + (C.S.members || []).slice().sort((a, z) => String(a.name).localeCompare(String(z.name)))
  .map((m) => `<option value="${esc(m.email.toLowerCase())}" ${String(sel || '').toLowerCase() === m.email.toLowerCase() ? 'selected' : ''}>${esc(m.name)}</option>`).join('');

function css() {
  if (document.getElementById('rp-css')) return;
  const s = document.createElement('style'); s.id = 'rp-css';
  s.textContent = `
  .rp-plan { display:grid; gap:10px; }
  .rp-head { display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
  .rp-head h3 { margin:0; }
  .rp-bar { height:8px; border-radius:99px; background:var(--soft); overflow:hidden; min-width:160px; flex:1; max-width:320px; } .rp-bar i { display:block; height:100%; background:#00c875; }
  table.rp-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.rp-t th { text-align:left; font-size:11px; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); font-weight:700; padding:6px; border-bottom:1px solid var(--line); }
  table.rp-t td { padding:5px 6px; border-bottom:1px solid var(--line); vertical-align:middle; }
  table.rp-t .late { color:var(--bad); font-weight:700; }
  table.rp-t tr.done td { color:var(--muted); } table.rp-t tr.done .tt { text-decoration:line-through; }
  table.rp-t select, table.rp-t input { font-size:12.5px; padding:3px 6px; }
  .rp-dot { width:8px; height:8px; border-radius:50%; display:inline-block; margin-right:6px; }
  .rp-dep { font-size:11.5px; border:1px solid var(--line); border-radius:999px; padding:1px 8px; white-space:nowrap; }
  .rp-tl { position:relative; height:26px; border-radius:8px; background:var(--soft); margin:4px 0 2px; }
  .rp-tl b { position:absolute; top:3px; width:3px; height:20px; border-radius:2px; }
  .rp-tl .obj { background:var(--ink); width:2px; top:0; height:26px; } .rp-tl .hoy { background:#579bfc; width:2px; top:0; height:26px; }
  `;
  document.head.appendChild(s);
}

function linea(plan, tareas) {
  const ds = tareas.map((t) => t.fecha_limite).filter(Boolean).concat([plan.fecha_objetivo, hoy()]).sort();
  const a = new Date(ds[0]).getTime(); const z = new Date(ds[ds.length - 1]).getTime(); const w = Math.max(z - a, 864e5);
  const x = (d) => (((new Date(d).getTime() - a) / w) * 98 + 1).toFixed(2) + '%';
  return `<div class="rp-tl" title="Cada marca es una tarea; la línea negra es la fecha objetivo y la azul, hoy">${tareas.filter((t) => t.fecha_limite).map((t) => `<b style="left:${x(t.fecha_limite)};background:${tarde(t) ? 'var(--bad)' : EST[t.estado][1]}" title="${esc(t.tarea + ' · ' + fd(t.fecha_limite))}"></b>`).join('')}<b class="obj" style="left:${x(plan.fecha_objetivo)}"></b><b class="hoy" style="left:${x(hoy())}"></b></div>`;
}

/* ================= pestaña Retroplanning de la ficha ================= */
export async function fichaRetro(el, localId, puede, ctx, again) {
  C = ctx || C; css();
  const sb = C.sb; const co = EMPRESA();
  const [pl, ta] = await Promise.all([
    sb.from('retro_planes').select('*').eq('company_id', co).eq('local_id', localId).order('created_at', { ascending: false }),
    sb.from('retro_tareas').select('*').eq('company_id', co).eq('local_id', localId).order('fecha_limite', { nullsFirst: false }).order('orden'),
  ]);
  if (pl.error) return C.err(pl.error);
  const planes = pl.data || []; const tareas = ta.data || [];
  const crear = puede.has('retroplanning') || isAdmin();
  const puedePlan = (p) => isAdmin() || crear || String(p.owner_email).toLowerCase() === yo();
  const form = crear ? `<details class="card" ${planes.length ? '' : 'open'}><summary style="cursor:pointer;font-weight:700">Nuevo retroplanning</summary>
    <form class="lc-form" id="rp-new" style="margin-top:10px">
      <label class="field"><span>Expediente</span><select class="input" name="tipo">${Object.entries(TIPOS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <label class="field"><span>Fecha objetivo (apertura, firma, traspaso o cierre)</span><input class="input" type="date" name="fecha" required></label>
      <label class="field"><span>Owner (responde del plan)</span><select class="input" name="owner" required>${memberOpts(yo())}</select></label>
      <label class="field"><span>Nombre (opcional)</span><input class="input" name="nombre" placeholder="p. ej. Apertura CC Plaza Norte"></label>
      <div><button class="btn primary">Crear con la plantilla</button></div>
      <p class="sub" style="grid-column:1/-1">Las tareas salen de la plantilla del expediente con su fecha calculada hacia atrás. Cada responsable recibe un aviso con su tarea.</p></form></details>` : '';
  const bloques = planes.map((p) => {
    const ts = tareas.filter((t) => t.plan_id === p.id);
    const hechas = ts.filter((t) => ['hecha', 'no_aplica'].includes(t.estado)).length;
    const late = ts.filter(tarde).length;
    const ed = puedePlan(p);
    const filas = ts.map((t) => {
      const mia = String(t.responsable_email || '').toLowerCase() === yo();
      const est = ed || mia ? `<select class="input" data-te="${t.id}">${Object.entries(EST).map(([k, [n]]) => `<option value="${k}" ${k === t.estado ? 'selected' : ''}>${n}</option>`).join('')}</select>` : `<span><i class="rp-dot" style="background:${EST[t.estado][1]}"></i>${EST[t.estado][0]}</span>`;
      return `<tr class="${['hecha', 'no_aplica'].includes(t.estado) ? 'done' : ''}">
        <td class="tt">${ed ? `<input class="input" data-tt="${t.id}" value="${esc(t.tarea)}" style="width:100%">` : esc(t.tarea)}${t.nota ? `<div class="sub" style="font-size:12px">${esc(t.nota)}</div>` : ''}</td>
        <td><span class="rp-dep">${esc(t.departamento)}</span></td>
        <td>${ed ? `<select class="input" data-tr="${t.id}">${memberOpts(t.responsable_email)}</select>` : esc(quien(t.responsable_email))}</td>
        <td class="${tarde(t) ? 'late' : ''}" style="white-space:nowrap">${ed ? `<input class="input" type="date" data-tf="${t.id}" value="${esc(t.fecha_limite || '')}">` : esc(fd(t.fecha_limite))}${tarde(t) ? ' · tarde' : ''}</td>
        <td>${est}</td>
        <td>${ed || mia ? `<button class="btn sm ghost" data-tn="${t.id}" title="Anotar">✎</button>` : ''}${ed ? `<button class="btn sm ghost" data-td="${t.id}" title="Quitar tarea">✕</button>` : ''}</td></tr>`;
    }).join('');
    return `<div class="card rp-plan" data-plan="${p.id}">
      <div class="rp-head"><h3>${esc(p.nombre || TIPOS[p.tipo])}</h3><span class="tag muted">${esc(TIPOS[p.tipo])}</span>
        <span>Objetivo <b>${esc(fd(p.fecha_objetivo))}</b></span><span>Owner <b>${esc(quien(p.owner_email))}</b></span>
        <span>${hechas}/${ts.length} hechas</span>${late ? `<span class="lc-rev">${late} tarde</span>` : ''}${p.estado !== 'activo' ? `<span class="tag muted">${p.estado === 'cerrado' ? 'Cerrado' : 'Cancelado'}</span>` : ''}
        <div class="rp-bar"><i style="width:${ts.length ? Math.round((hechas / ts.length) * 100) : 0}%"></i></div></div>
      ${linea(p, ts)}
      <table class="rp-t"><thead><tr><th>Tarea</th><th>Departamento</th><th>Responsable</th><th>Fecha límite</th><th>Estado</th><th></th></tr></thead><tbody>${filas || '<tr><td colspan="6"><div class="empty">Sin tareas.</div></td></tr>'}</tbody></table>
      ${ed ? `<div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn sm" data-padd="${p.id}">+ Tarea</button>
        <button class="btn sm" data-pmove="${p.id}">Mover fecha objetivo</button>
        <label class="field" style="display:flex;gap:6px;align-items:center;font-size:13px">Owner <select class="input" data-pown="${p.id}">${memberOpts(p.owner_email)}</select></label>
        ${p.estado === 'activo' ? `<button class="btn sm" data-pclose="${p.id}">Cerrar plan</button>` : `<button class="btn sm" data-preopen="${p.id}">Reabrir</button>`}
        ${isAdmin() || String(p.owner_email).toLowerCase() === yo() ? `<button class="btn sm ghost" data-pdel="${p.id}">Eliminar</button>` : ''}</div>` : ''}
    </div>`;
  }).join('');
  el.innerHTML = form + (bloques || (crear ? '' : '<div class="card"><div class="empty">Este local no tiene retroplanning.</div></div>'));

  const nf = el.querySelector('#rp-new');
  if (nf) nf.onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(nf);
    const { error } = await sb.rpc('retro_crear', { p_local: localId, p_tipo: f.get('tipo'), p_fecha: f.get('fecha'), p_owner: f.get('owner'), p_nombre: f.get('nombre') || null });
    if (error) return C.err(error); C.toast('Retroplanning creado'); again();
  };
  const upT = async (id, patch) => { const { error } = await sb.from('retro_tareas').update(patch).eq('company_id', co).eq('id', id); if (error) { C.err(error); return false; } return true; };
  const upP = async (id, patch) => { const { error } = await sb.from('retro_planes').update({ ...patch, updated_at: new Date().toISOString() }).eq('company_id', co).eq('id', id); if (error) { C.err(error); return false; } return true; };
  el.querySelectorAll('[data-te]').forEach((x) => x.onchange = async () => { if (await upT(+x.dataset.te, { estado: x.value })) again(); });
  el.querySelectorAll('[data-tt]').forEach((x) => x.onchange = async () => { if (x.value.trim() && await upT(+x.dataset.tt, { tarea: x.value.trim() })) C.toast('Guardado'); });
  el.querySelectorAll('[data-tr]').forEach((x) => x.onchange = async () => { if (await upT(+x.dataset.tr, { responsable_email: x.value || null })) C.toast(x.value ? 'Asignada; le llega un aviso' : 'Guardado'); });
  el.querySelectorAll('[data-tf]').forEach((x) => x.onchange = async () => { if (await upT(+x.dataset.tf, { fecha_limite: x.value || null })) again(); });
  el.querySelectorAll('[data-tn]').forEach((b) => b.onclick = async () => {
    const t = tareas.find((z) => z.id === +b.dataset.tn); const v = await C.ask('Nota de la tarea', t?.tarea || '', t?.nota || '');
    if (v != null && await upT(t.id, { nota: v.trim() || null })) again();
  });
  el.querySelectorAll('[data-td]').forEach((b) => b.onclick = async () => {
    if (!(await C.confirmBox('Quitar tarea', 'La tarea desaparece de este plan (la plantilla no cambia).'))) return;
    const { error } = await sb.from('retro_tareas').delete().eq('company_id', co).eq('id', +b.dataset.td); if (error) return C.err(error); again();
  });
  el.querySelectorAll('[data-padd]').forEach((b) => b.onclick = async () => {
    const txt = await C.ask('Nueva tarea', 'Qué hay que hacer'); if (!txt) return;
    const dep = await C.ask('Departamento', DEPTS.join(', '), 'Expansión'); if (!dep) return;
    const p = planes.find((z) => z.id === +b.dataset.padd);
    const { error } = await sb.from('retro_tareas').insert({ company_id: co, plan_id: p.id, local_id: localId, orden: 999, tarea: txt.trim(), departamento: dep.trim(), responsable_email: String(p.owner_email).toLowerCase(), fecha_limite: p.fecha_objetivo });
    if (error) return C.err(error); again();
  });
  el.querySelectorAll('[data-pmove]').forEach((b) => b.onclick = async () => {
    const p = planes.find((z) => z.id === +b.dataset.pmove);
    const v = await C.ask('Mover fecha objetivo', 'Nueva fecha (AAAA-MM-DD). Las tareas pendientes se mueven los mismos días.', p.fecha_objetivo);
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v.trim())) return;
    const { error } = await sb.rpc('retro_mover', { p_plan: p.id, p_fecha: v.trim() }); if (error) return C.err(error); again();
  });
  el.querySelectorAll('[data-pown]').forEach((x) => x.onchange = async () => { if (x.value && await upP(+x.dataset.pown, { owner_email: x.value })) C.toast('Owner cambiado'); });
  el.querySelectorAll('[data-pclose]').forEach((b) => b.onclick = async () => { if (await upP(+b.dataset.pclose, { estado: 'cerrado' })) again(); });
  el.querySelectorAll('[data-preopen]').forEach((b) => b.onclick = async () => { if (await upP(+b.dataset.preopen, { estado: 'activo' })) again(); });
  el.querySelectorAll('[data-pdel]').forEach((b) => b.onclick = async () => {
    if (!(await C.confirmBox('Eliminar retroplanning', 'Se borran el plan y todas sus tareas. Queda en el registro de auditoría.'))) return;
    const { error } = await sb.from('retro_planes').delete().eq('company_id', co).eq('id', +b.dataset.pdel); if (error) return C.err(error); again();
  });
}

/* ================= Red › Retroplanning: planes activos, mis tareas y plantillas ================= */
export async function renderRetro(el, sid, ctx) {
  C = ctx || C; css();
  const F = (C.S.rpF ||= { vista: 'planes', tipo: 'apertura' });
  if (F.sid !== sid) { F.sid = sid; F.dep = DEP_DE[sid] || ''; }
  el.innerHTML = `<div class="page">${C.headHtml('Retroplanning', 'Cargando…')}</div>`;
  const sb = C.sb; const co = EMPRESA();
  const [pl, ta] = await Promise.all([
    sb.from('retro_planes').select('*').eq('company_id', co).eq('estado', 'activo').order('fecha_objetivo'),
    sb.from('retro_tareas').select('*').eq('company_id', co).in('estado', ['pendiente', 'en_curso']).order('fecha_limite', { nullsFirst: false }).limit(3000),
  ]);
  if (pl.error) return C.err(pl.error);
  const planes = pl.data || []; const tareas = ta.data || [];
  const { data: rl } = await sb.rpc('retro_locales');
  const loc = (id) => (C.S.locales || C.S.salones || []).find((l) => l.id === id) || (rl || []).find((l) => l.id === id);
  const locName = (id) => loc(id)?.nombre || 'Local ' + id;
  const mias = tareas.filter((t) => String(t.responsable_email || '').toLowerCase() === yo());
  const delDep = tareas.filter((t) => F.dep && t.departamento === F.dep);
  const deps = [...new Set(tareas.map((t) => t.departamento))].sort();
  const chip = (v, t) => `<button data-v="${v}" aria-pressed="${F.vista === v}">${t}</button>`;
  let body = '';
  if (F.vista === 'planes') {
    body = `<div class="card"><table class="rp-t"><thead><tr><th>Local</th><th>Expediente</th><th>Objetivo</th><th>Owner</th><th>Pendientes</th>${F.dep ? `<th>De ${esc(F.dep)}</th>` : ''}<th>Tarde</th><th>Próxima tarea</th></tr></thead><tbody>
      ${planes.map((p) => { const ts = tareas.filter((t) => t.plan_id === p.id); const nx = ts[0]; const late = ts.filter(tarde).length; return `<tr data-l="${p.local_id}" style="cursor:pointer"><td><b>${esc(locName(p.local_id))}</b>${p.nombre ? `<div class="sub" style="font-size:12px">${esc(p.nombre)}</div>` : ''}</td><td>${esc(TIPOS[p.tipo])}</td><td>${esc(fd(p.fecha_objetivo))}</td><td>${esc(quien(p.owner_email))}</td><td>${ts.length}</td>${F.dep ? `<td>${ts.filter((t) => t.departamento === F.dep).length || ''}</td>` : ''}<td class="${late ? 'late' : ''}">${late || ''}</td><td>${nx ? esc(nx.tarea) + ` <span class="sub">· ${esc(nx.departamento)} · ${esc(fd(nx.fecha_limite))}</span>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="8"><div class="empty">No hay retroplannings activos que puedas ver. Se crean desde la ficha del local, pestaña Retroplanning.</div></td></tr>'}
      </tbody></table></div>`;
  } else if (F.vista === 'dep') {
    body = `<div class="card"><div class="lc-bar"><select class="input" id="rp-dep" style="width:auto">${deps.concat(F.dep && !deps.includes(F.dep) ? [F.dep] : []).map((d) => `<option ${d === F.dep ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select><span class="sub">Tareas pendientes de este departamento en los retroplannings activos</span></div>
      <table class="rp-t"><thead><tr><th>Tarea</th><th>Local</th><th>Expediente</th><th>Responsable</th><th>Fecha límite</th><th>Estado</th></tr></thead><tbody>
      ${delDep.map((t) => { const p = planes.find((z) => z.id === t.plan_id); return `<tr><td>${esc(t.tarea)}</td><td><a href="#local-${t.local_id}">${esc(locName(t.local_id))}</a></td><td>${esc(p ? TIPOS[p.tipo] + ' · ' + fd(p.fecha_objetivo) : '')}</td><td>${esc(quien(t.responsable_email))}</td><td class="${tarde(t) ? 'late' : ''}">${esc(fd(t.fecha_limite))}${tarde(t) ? ' · tarde' : ''}</td><td><i class="rp-dot" style="background:${EST[t.estado][1]}"></i>${EST[t.estado][0]}</td></tr>`; }).join('') || '<tr><td colspan="6"><div class="empty">Este departamento no tiene tareas pendientes.</div></td></tr>'}
      </tbody></table></div>`;
  } else if (F.vista === 'mias') {
    body = `<div class="card"><table class="rp-t"><thead><tr><th>Tarea</th><th>Local</th><th>Departamento</th><th>Fecha límite</th><th>Estado</th></tr></thead><tbody>
      ${mias.map((t) => `<tr><td>${esc(t.tarea)}</td><td><a href="#local-${t.local_id}">${esc(locName(t.local_id))}</a></td><td><span class="rp-dep">${esc(t.departamento)}</span></td><td class="${tarde(t) ? 'late' : ''}">${esc(fd(t.fecha_limite))}${tarde(t) ? ' · tarde' : ''}</td><td><select class="input" data-te="${t.id}">${Object.entries(EST).map(([k, [n]]) => `<option value="${k}" ${k === t.estado ? 'selected' : ''}>${n}</option>`).join('')}</select></td></tr>`).join('') || '<tr><td colspan="5"><div class="empty">No tienes tareas pendientes.</div></td></tr>'}
      </tbody></table></div>`;
  } else {
    const { data: pt, error } = await sb.from('retro_plantillas').select('*').eq('company_id', co).eq('tipo', F.tipo).order('orden');
    if (error) return C.err(error);
    body = `<div class="card"><div class="lc-chips" style="margin-bottom:10px">${Object.entries(TIPOS).map(([k, t]) => `<button data-tp="${k}" aria-pressed="${F.tipo === k}">${t}</button>`).join('')}</div>
      <p class="sub">Plantilla de ${esc(TIPOS[F.tipo].toLowerCase())}. Los días son respecto a la fecha objetivo (negativo = antes). Cambiarla no toca los planes ya creados.${isAdmin() ? '' : ' Solo el administrador puede cambiarla.'}</p>
      <table class="rp-t"><thead><tr><th style="width:60px">Orden</th><th>Tarea</th><th>Departamento</th><th>Responsable por defecto</th><th style="width:90px">Días</th><th></th></tr></thead><tbody>
      ${(pt || []).map((t) => isAdmin() ? `<tr><td><input class="input" data-pk="orden" data-id="${t.id}" value="${t.orden}" inputmode="numeric" style="width:56px"></td><td><input class="input" data-pk="tarea" data-id="${t.id}" value="${esc(t.tarea)}" style="width:100%"></td><td><select class="input" data-pk="departamento" data-id="${t.id}">${DEPTS.concat(DEPTS.includes(t.departamento) ? [] : [t.departamento]).map((d) => `<option ${d === t.departamento ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></td><td><select class="input" data-pk="responsable_email" data-id="${t.id}">${memberOpts(t.responsable_email)}</select></td><td><input class="input" data-pk="dias" data-id="${t.id}" value="${t.dias}" inputmode="numeric" style="width:70px"></td><td><button class="btn sm ghost" data-pd="${t.id}">✕</button></td></tr>`
        : `<tr><td>${t.orden}</td><td>${esc(t.tarea)}</td><td><span class="rp-dep">${esc(t.departamento)}</span></td><td>${esc(t.responsable_email ? quien(t.responsable_email) : 'El owner')}</td><td>${esc(dias(t.dias))}</td><td></td></tr>`).join('') || '<tr><td colspan="6"><div class="empty">Plantilla vacía.</div></td></tr>'}
      </tbody></table>${isAdmin() ? '<div style="margin-top:10px"><button class="btn sm" id="rp-padd">+ Tarea en la plantilla</button></div><p class="sub" style="margin-top:8px">Si no pones responsable por defecto, la tarea se asigna al owner del plan.</p>' : ''}</div>`;
  }
  el.innerHTML = `<div class="page">${C.headHtml('Retroplanning', `${planes.length} planes activos · ${mias.length} tareas tuyas pendientes`)}
    <div class="lc-bar"><div class="lc-chips">${chip('planes', 'Planes activos')}${chip('dep', F.dep ? `${esc(F.dep)} (${delDep.length})` : 'Por departamento')}${chip('mias', `Mis tareas (${mias.length})`)}${chip('plantillas', 'Plantillas')}</div></div>${body}</div>`;
  const again = () => renderRetro(el, sid, C);
  C.bindMenu?.(el);
  el.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => { F.vista = b.dataset.v; again(); });
  const dsel = el.querySelector('#rp-dep'); if (dsel) dsel.onchange = () => { F.dep = dsel.value; again(); };
  if (!F.dep && F.vista === 'dep' && deps.length) { F.dep = deps[0]; again(); return; }
  el.querySelectorAll('[data-tp]').forEach((b) => b.onclick = () => { F.tipo = b.dataset.tp; again(); });
  el.querySelectorAll('tr[data-l]').forEach((r) => r.onclick = () => { C.S.lcTab = 'retro'; location.hash = 'local-' + r.dataset.l; });
  el.querySelectorAll('[data-te]').forEach((x) => x.onchange = async () => { const { error } = await sb.from('retro_tareas').update({ estado: x.value }).eq('company_id', co).eq('id', +x.dataset.te); if (error) return C.err(error); again(); });
  el.querySelectorAll('[data-pk]').forEach((x) => x.onchange = async () => {
    const k = x.dataset.pk; let v = x.value.trim();
    if (k === 'orden' || k === 'dias') { v = parseInt(v, 10); if (!Number.isFinite(v)) return C.toast('Pon un número'); }
    const { error } = await sb.from('retro_plantillas').update({ [k]: v === '' ? null : v, updated_at: new Date().toISOString() }).eq('company_id', co).eq('id', +x.dataset.id);
    if (error) return C.err(error); C.toast('Guardado'); if (k === 'orden') again();
  });
  el.querySelectorAll('[data-pd]').forEach((b) => b.onclick = async () => {
    if (!(await C.confirmBox('Quitar de la plantilla', 'Los planes ya creados no cambian.'))) return;
    const { error } = await sb.from('retro_plantillas').delete().eq('company_id', co).eq('id', +b.dataset.pd); if (error) return C.err(error); again();
  });
  const pa = el.querySelector('#rp-padd');
  if (pa) pa.onclick = async () => {
    const txt = await C.ask('Nueva tarea de plantilla', 'Qué hay que hacer'); if (!txt) return;
    const { error } = await sb.from('retro_plantillas').insert({ company_id: co, tipo: F.tipo, orden: 999, tarea: txt.trim(), departamento: 'Expansión', dias: 0 });
    if (error) return C.err(error); again();
  };
}
