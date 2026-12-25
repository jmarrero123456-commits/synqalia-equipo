/* Synqalia · Maestro de salones
   Foto de toda la red en consulta para cualquier usuario de cualquier tablero (rpc red_maestro, datos generales).
   La ficha completa solo la ve quien la puede ver (local_ve). Altas, aperturas y cierres se piden aquí o en la
   ficha (rpc local_pedir) y los aprueba el director de salones (rpc local_decidir); todo queda en el historial. */
import * as FB from './franq-buscar.js?v=1';

let C;
const esc = (s) => C.esc(s);
const isAdmin = () => C.S.me?.role === 'admin';
const yo = () => String(C.S.me?.email || '').toLowerCase();
const fd = (d) => (d ? C.fmtD(String(d).slice(0, 10)) : '');
const hoy = () => new Date().toISOString().slice(0, 10);
const ESTADO = { explotacion: ['Abierto', '#00c875'], apertura: ['En apertura', '#a25ddc'], estudio: ['En estudio', '#579bfc'], cerrado: ['Cerrado', '#7f8794'], descartado: ['Descartado', '#c4c4c4'] };
const TIPO = { alta: 'Alta de salón', apertura: 'Apertura', cierre: 'Cierre' };
const abierto = (l) => l.estado === 'explotacion';

function css() {
  if (document.getElementById('ms-css')) return;
  const s = document.createElement('style'); s.id = 'ms-css';
  s.textContent = `
  .ms-kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:10px; margin-bottom:10px; }
  .ms-kpi { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:9px 12px; }
  .ms-kpi .l { font-size:12px; color:var(--muted); font-weight:600; text-transform:uppercase; letter-spacing:.02em; }
  .ms-kpi .n { font-size:28px; font-weight:700; margin-top:4px; }
  .ms-kpi .s { font-size:12px; color:var(--muted); margin-top:2px; }
  .ms-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(300px,1fr)); gap:10px; margin-bottom:10px; }
  .ms-bar { display:grid; grid-template-columns:130px 1fr 74px; gap:10px; align-items:center; font-size:13px; margin-bottom:9px; }
  .ms-bar .b { display:flex; height:14px; border-radius:4px; overflow:hidden; background:var(--soft); }
  .ms-bar .p { background:#2457c5; } .ms-bar .f { background:#f0a35e; }
  .ms-bar .v { text-align:right; color:var(--muted); }
  .ms-leg { display:flex; gap:10px; font-size:12px; color:var(--muted); margin-top:6px; } .ms-leg i { display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:5px; vertical-align:-1px; }
  .ms-row { display:flex; justify-content:space-between; gap:10px; font-size:13px; padding:5px 0; border-bottom:1px solid var(--line); } .ms-row:last-child { border-bottom:0; }
  .ms-pet { display:flex; flex-wrap:wrap; gap:8px 10px; align-items:center; padding:10px 0; border-bottom:1px solid var(--line); font-size:13px; } .ms-pet:last-child { border-bottom:0; }
  .ms-pet .t { font-weight:700; } .ms-pet .x { color:var(--muted); flex:1 1 260px; }
  .ms-det td { background:var(--soft); font-size:13px; }
  .ms-form { display:grid; gap:10px; grid-template-columns:repeat(auto-fill,minmax(200px,1fr)); }
  .ms-form textarea { grid-column:1 / -1; min-height:70px; }
  .ms-rep { margin-top:10px; padding:10px 12px; border:1px solid #e5a93b; border-radius:10px; background:color-mix(in srgb, #e5a93b 12%, var(--panel)); font-size:13px; }
  .ms-rep ul { margin:6px 0 0; padding-left:18px; } .ms-rep li { margin:2px 0; }
  `;
  document.head.appendChild(s);
}

export function sideButton(sid, cur) {
  return `<button data-lcv="maestro" aria-current="${cur('maestro', sid)}">Maestro de salones</button>`;
}

/* Salones que ya existen y se parecen al que se quiere dar de alta. Si la consulta falla, no frena el alta. */
export async function parecidos(ctx, d) {
  C = ctx || C;
  const { data, error } = await C.sb.rpc('local_parecidos', { p_nombre: d.nombre, p_marca: d.marca || null, p_ciudad: d.ciudad || null });
  return error ? [] : data || [];
}
export const parecidoTxt = (l) => `${l.dni} ${l.nombre} (${[l.ciudad, ESTADO[l.estado]?.[0] || l.estado, l.motivo].filter(Boolean).join(', ')})`;

/* Ventana para pedir alta, apertura o cierre. tipo: 'alta' | 'apertura' | 'cierre'. local: {id, nombre} o null. */
export function pedirModal(ctx, tipo, local, marcas = [], onDone) {
  C = ctx || C;
  const r = document.getElementById('modal-root');
  const alta = tipo === 'alta';
  const directo = isAdmin();
  const titulo = (directo ? '' : 'Pedir ') + (alta ? (directo ? 'Dar de alta un salón' : 'alta de salón') : tipo === 'apertura' ? (directo ? 'Abrir ' : 'apertura de ') + (local?.nombre || '') : (directo ? 'Cerrar ' : 'cierre de ') + (local?.nombre || ''));
  r.innerHTML = `<div class="modal"><form class="box" style="max-width:640px;width:100%;max-height:calc(100dvh - 32px);overflow:auto"><h3>${esc(titulo.charAt(0).toUpperCase() + titulo.slice(1))}</h3>
    ${directo ? '' : '<p class="sub" style="margin:0 0 10px">Le llega al director de salones para que lo apruebe. Hasta entonces el salón no cambia.</p>'}
    <div class="ms-form">
    ${alta ? `<label class="field"><span>Nombre del salón</span><input class="input" name="nombre" required placeholder="p. ej. FP CC Plaza Norte"></label>
      <label class="field"><span>Marca</span><input class="input" name="marca" list="ms-marcas"><datalist id="ms-marcas">${marcas.map((m) => `<option value="${esc(m)}">`).join('')}</datalist></label>
      <label class="field"><span>Modelo</span><select class="input" name="modelo"><option value="propio">Propio</option><option value="franquicia">Franquicia</option></select></label>
      <label class="field"><span>Titular (sociedad o franquiciado)</span><input class="input" name="titular"></label>
      <label class="field"><span>Ciudad</span><input class="input" name="ciudad"></label>
      <label class="field"><span>Provincia</span><input class="input" name="provincia"></label>` : ''}
    <label class="field"><span>${alta ? 'Fecha prevista de apertura' : tipo === 'apertura' ? 'Fecha de apertura' : 'Fecha de cierre'}</span><input class="input" type="date" name="fecha" value="${hoy()}" required></label>
    <textarea class="input" name="motivo" placeholder="${tipo === 'cierre' ? 'Motivo del cierre (fin de contrato, rentabilidad, traspaso…)' : 'Comentario para el director de salones'}" ${tipo === 'cierre' && !directo ? 'required' : ''}></textarea>
    </div>
    <div class="ms-rep" role="alert" hidden></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px"><button type="button" class="btn" id="cx">Cancelar</button><button class="btn primary">${directo ? 'Guardar' : 'Enviar petición'}</button></div></form></div>`;
  const f = r.querySelector('form');
  const close = () => { r.innerHTML = ''; };
  r.querySelector('#cx').onclick = close;
  r.querySelector('.modal').onclick = (e) => { if (e.target.classList.contains('modal')) close(); };
  // aviso de salón repetido: se enseña una vez por cada nombre, marca y ciudad; si aun así se sigue, queda anotado en la petición
  const rep = f.querySelector('.ms-rep'); let visto = '', iguales = [];
  const clave = () => [f.nombre, f.marca, f.ciudad].map((x) => x.value.trim().toLowerCase()).join('|');
  if (alta) [f.nombre, f.marca, f.ciudad].forEach((x) => x.addEventListener('input', () => { if (visto && clave() !== visto) { rep.hidden = true; visto = ''; iguales = []; f.querySelector('.btn.primary').textContent = directo ? 'Guardar' : 'Enviar petición'; } }));
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector('.btn.primary'); btn.disabled = true;
    if (alta && visto !== clave()) {
      const k = clave();
      iguales = await parecidos(C, { nombre: f.nombre.value.trim(), marca: f.marca.value.trim(), ciudad: f.ciudad.value.trim() });
      visto = k;
      if (iguales.length) {
        rep.innerHTML = `<b>Puede que este salón ya exista.</b> Compruébalo antes de seguir:<ul>${iguales.map((l) => `<li><a href="#local-${+l.id}" target="_blank" rel="noopener">${esc(parecidoTxt(l))}</a></li>`).join('')}</ul>`;
        rep.hidden = false; btn.textContent = directo ? 'Es otro salón, guardar' : 'Es otro salón, enviar'; btn.disabled = false;
        btn.scrollIntoView({ block: 'nearest' }); return;
      }
    }
    const datos = alta ? { nombre: f.nombre.value.trim(), marca: f.marca.value.trim(), modelo: f.modelo.value, titular: f.titular.value.trim(), ciudad: f.ciudad.value.trim(), provincia: f.provincia.value.trim(), ...(iguales.length ? { parecidos: iguales.map(parecidoTxt) } : {}) } : {};
    const { data: pid, error } = await C.sb.rpc('local_pedir', { p_tipo: tipo, p_local: local?.id ?? null, p_fecha: f.fecha.value || null, p_motivo: f.motivo.value.trim(), p_datos: datos });
    if (error) { btn.disabled = false; return C.err(error); }
    if (directo) {
      const { data: lid, error: e2 } = await C.sb.rpc('local_decidir', { p_id: pid, p_aprobar: true, p_comentario: null });
      if (e2) { btn.disabled = false; return C.err(e2); }
      close(); C.toast(alta ? 'Salón dado de alta' : tipo === 'apertura' ? 'Salón abierto' : 'Salón cerrado');
      if (alta && lid) { location.hash = 'local-' + lid; return; }
    } else { close(); C.toast('Petición enviada al director de salones'); }
    onDone?.();
  };
  (f.nombre || f.fecha).focus();
}

/* Peticiones pendientes: el administrador decide; quien la pidió puede retirarla. */
export function peticionesHtml(pets, locById, ctx) {
  C = ctx || C; css();
  return pets.map((p) => {
    const nom = p.tipo === 'alta' ? (p.datos?.nombre || '') : (locById.get(p.local_id)?.nombre || '');
    const extra = p.tipo === 'alta' ? [p.datos?.marca, p.datos?.modelo === 'franquicia' ? 'Franquicia' : 'Propio', p.datos?.ciudad].filter(Boolean).join(' · ') : '';
    const mia = String(p.pedida_por || '').toLowerCase() === yo();
    return `<div class="ms-pet"><span class="t">${esc(TIPO[p.tipo])} · ${esc(nom)}</span><span class="x">${esc([extra, p.fecha ? fd(p.fecha) : '', p.motivo, 'pedida por ' + (C.member(p.pedida_por)?.name || p.pedida_por)].filter(Boolean).join(' · '))}</span>
      ${p.tipo === 'alta' && Array.isArray(p.datos?.parecidos) && p.datos.parecidos.length ? `<span class="ms-rep" style="flex:1 1 100%;margin:0"><b>Se parece a:</b> ${esc(p.datos.parecidos.join(' · '))}</span>` : ''}
      ${isAdmin() ? `<button class="btn sm" data-pno="${p.id}">Rechazar</button><button class="btn sm primary" data-psi="${p.id}">Aprobar</button>` : mia ? `<button class="btn sm ghost" data-pret="${p.id}">Retirar</button>` : '<span class="sub">Esperando aprobación</span>'}</div>`;
  }).join('');
}
export function bindPeticiones(el, ctx, again) {
  C = ctx || C;
  el.querySelectorAll('[data-psi]').forEach((b) => b.onclick = async () => {
    b.disabled = true;
    const { error } = await C.sb.rpc('local_decidir', { p_id: +b.dataset.psi, p_aprobar: true, p_comentario: null });
    if (error) { b.disabled = false; return C.err(error); }
    C.toast('Aprobado'); again();
  });
  el.querySelectorAll('[data-pno]').forEach((b) => b.onclick = async () => {
    const motivo = await C.ask('Rechazar la petición', 'Motivo (lo verá quien la pidió)');
    if (motivo === null) return;
    const { error } = await C.sb.rpc('local_decidir', { p_id: +b.dataset.pno, p_aprobar: false, p_comentario: motivo });
    if (error) return C.err(error);
    C.toast('Rechazada'); again();
  });
  el.querySelectorAll('[data-pret]').forEach((b) => b.onclick = async () => {
    const { error } = await C.sb.rpc('local_retirar', { p_id: +b.dataset.pret });
    if (error) return C.err(error);
    C.toast('Petición retirada'); again();
  });
}

/* Movimientos del año a partir de las etapas de cada local. */
function movimientos(locales, etapas, anio) {
  const porLocal = new Map();
  etapas.forEach((e) => { if (!porLocal.has(e.local_id)) porLocal.set(e.local_id, []); porLocal.get(e.local_id).push(e); });
  const y = String(anio); let aperturas = 0, cierres = 0, traspasos = 0, marcas = 0, titulares = 0;
  porLocal.forEach((es) => {
    es.sort((a, z) => String(a.desde || '').localeCompare(String(z.desde || '')));
    if (es[0]?.desde?.startsWith(y)) aperturas++;
    for (let i = 1; i < es.length; i++) {
      if (!es[i].desde?.startsWith(y)) continue;
      const a = es[i - 1], b = es[i];
      if (a.modelo && b.modelo && a.modelo !== b.modelo) traspasos++;
      else if ((a.marca || '') !== (b.marca || '') && a.marca && b.marca) marcas++;
      else if ((a.titular || '') !== (b.titular || '') && a.titular && b.titular) titulares++;
    }
  });
  locales.filter((l) => l.estado === 'cerrado').forEach((l) => {
    const es = porLocal.get(l.id) || [];
    const fin = es.map((e) => e.hasta || '').sort().pop();
    if (fin?.startsWith(y)) cierres++;
  });
  return { aperturas, cierres, traspasos, marcas, titulares };
}

export async function renderMaestro(el, sid, ctx) {
  C = ctx || C; css();
  el.innerHTML = `<div class="page">${C.headHtml('Maestro de salones', 'Cargando…')}</div>`;
  const [{ data, error }, fq] = await Promise.all([C.sb.rpc('red_maestro'), FB.nombres(C, C.S.me?.company_id || 'provalliance')]);
  if (error) return C.err(error);
  const all = data?.locales || []; const etapas = data?.etapas || []; const pets = data?.peticiones || [];
  const locById = new Map(all.map((l) => [l.id, l]));
  const F = (C.S.msF ||= { estado: 'abiertos' });
  const marcasTodas = [...new Set(all.map((l) => l.marca).filter(Boolean))].sort();
  const zonas = [...new Set(all.map((l) => l.provincia || l.zona).filter(Boolean))].sort();
  const anio = new Date().getFullYear();
  const puedePedirAlta = isAdmin() || (C.S.spaces || []).some((s) => ['expansion', 'propios', 'franquicias'].includes(s.id));
  const again = () => renderMaestro(el, sid, C);

  const draw = () => {
    const base = all.filter((l) => (!F.marca || l.marca === F.marca) && (!F.zona || (l.provincia || l.zona) === F.zona) && (!F.modelo || (F.modelo === 'propio') === !!l.propio));
    const ab = base.filter(abierto);
    const prop = ab.filter((l) => l.propio).length; const fran = ab.length - prop;
    const enApertura = base.filter((l) => l.estado === 'apertura').length;
    const pend = pets.filter((p) => p.estado === 'pendiente');
    const misPend = isAdmin() ? pend : pend.filter((p) => String(p.pedida_por || '').toLowerCase() === yo());
    const mv = movimientos(base, etapas, anio);
    const pct = (n) => (ab.length ? Math.round((n / ab.length) * 100) : 0);
    const titulares = new Set(ab.filter((l) => !l.propio && l.titular).map((l) => l.titular.trim().toLowerCase())).size;
    // por marca
    const pm = {}; ab.forEach((l) => { const k = l.marca || 'Sin marca'; (pm[k] ||= { p: 0, f: 0 }); pm[k][l.propio ? 'p' : 'f']++; });
    const pmL = Object.entries(pm).sort((a, z) => (z[1].p + z[1].f) - (a[1].p + a[1].f));
    const max = Math.max(1, ...pmL.map(([, v]) => v.p + v.f));
    // por área manager
    const am = {}; ab.forEach((l) => { const k = l.responsable || 'Sin asignar'; (am[k] ||= { p: 0, f: 0 }); am[k][l.propio ? 'p' : 'f']++; });
    const amL = Object.entries(am).sort((a, z) => (a[0] === 'Sin asignar') - (z[0] === 'Sin asignar') || (z[1].p + z[1].f) - (a[1].p + a[1].f));
    // ubicación
    const cc = ab.filter((l) => l.ubicacion === 'centro_comercial').length; const calle = ab.filter((l) => l.ubicacion === 'calle').length;
    // lista
    const q = (F.q || '').trim().toLowerCase();
    const est = F.estado || 'abiertos';
    const lista = base.filter((l) => (est === 'todos' || (est === 'abiertos' ? abierto(l) : l.estado === est))
      && FB.casa(q, [l.nombre, l.dni, l.ciudad, l.provincia, l.titular, l.responsable, l.marca, l.centro_comercial, fq.get(l.id)]));
    const chip = (k, v, t) => `<button data-mf="${k}" data-v="${v}" aria-pressed="${(F[k] || '') === v}">${t}</button>`;
    const sel = (k, opts, t) => `<label style="font-size:13px;display:flex;gap:6px;align-items:center;color:var(--muted)">${t}<select class="input" data-ms="${k}" style="width:auto"><option value="">Todas</option>${opts.map((o) => `<option ${F[k] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;

    el.innerHTML = `<div class="page">${C.headHtml('Maestro de salones', 'La foto de toda la red, para consulta. Cada ficha la edita quien lleva el salón.', puedePedirAlta ? `<button class="btn primary" id="ms-alta">${isAdmin() ? '+ Dar de alta un salón' : '+ Pedir alta de salón'}</button>` : '')}
      <div class="lc-bar" style="margin-bottom:10px">${sel('marca', marcasTodas, 'Marca')}${sel('zona', zonas, 'Zona')}
        <div class="lc-chips">${chip('modelo', '', 'Todos')}${chip('modelo', 'propio', 'Propios')}${chip('modelo', 'franquicia', 'Franquiciados')}</div></div>
      <div class="ms-kpis">
        <div class="ms-kpi"><div class="l">Salones abiertos</div><div class="n">${ab.length}</div><div class="s">${mv.aperturas} aperturas · ${mv.cierres} cierres en ${anio}</div></div>
        <div class="ms-kpi"><div class="l">Propios</div><div class="n" style="color:#2457c5">${prop}</div><div class="s">${pct(prop)} % de la red</div></div>
        <div class="ms-kpi"><div class="l">Franquiciados</div><div class="n" style="color:#c2610c">${fran}</div><div class="s">${pct(fran)} % · ${titulares} franquiciados</div></div>
        <div class="ms-kpi"><div class="l">En apertura</div><div class="n">${enApertura}</div><div class="s">salones en obras o por abrir</div></div>
        <div class="ms-kpi"><div class="l">${isAdmin() ? 'Pendientes de tu OK' : 'Tus peticiones'}</div><div class="n" style="color:${misPend.length ? '#b3261e' : 'inherit'}">${misPend.length}</div><div class="s">${misPend.length ? [...new Set(misPend.map((p) => TIPO[p.tipo].toLowerCase()))].join(' · ') : 'nada pendiente'}</div></div>
      </div>
      ${pend.length ? `<div class="card" style="margin-bottom:10px"><h3>Peticiones pendientes</h3>${peticionesHtml(pend, locById)}</div>` : ''}
      <div class="ms-grid">
        <div class="card"><h3>Por marca (abiertos)</h3>${pmL.map(([k, v]) => `<div class="ms-bar"><span>${esc(k)}</span><div class="b"><div class="p" style="width:${(v.p / max) * 100}%"></div><div class="f" style="width:${(v.f / max) * 100}%"></div></div><span class="v">${v.p} · ${v.f}</span></div>`).join('') || '<div class="empty">Sin datos.</div>'}
          <div class="ms-leg"><span><i style="background:#2457c5"></i>Propios</span><span><i style="background:#f0a35e"></i>Franquiciados</span></div></div>
        <div class="card"><h3>Por área manager (abiertos)</h3><table class="lc-t"><thead><tr><th>Lo lleva</th><th style="text-align:right">Propios</th><th style="text-align:right">Franq.</th></tr></thead><tbody>
          ${amL.map(([k, v]) => `<tr><td>${esc(k)}</td><td style="text-align:right">${v.p || ''}</td><td style="text-align:right">${v.f || ''}</td></tr>`).join('')}</tbody></table></div>
        <div class="card"><h3>Movimientos de ${anio}</h3>
          <div class="ms-row"><span>Aperturas</span><b>${mv.aperturas}</b></div><div class="ms-row"><span>Cierres</span><b>${mv.cierres}</b></div>
          <div class="ms-row"><span>Traspasos propio ↔ franquicia</span><b>${mv.traspasos}</b></div><div class="ms-row"><span>Cambios de marca</span><b>${mv.marcas}</b></div>
          <div class="ms-row"><span>Cambios de franquiciado o sociedad</span><b>${mv.titulares}</b></div>
          <h3 style="margin-top:10px">Ubicación (abiertos)</h3>
          <div class="ms-row"><span>Centro comercial</span><b>${cc}</b></div><div class="ms-row"><span>Calle</span><b>${calle}</b></div><div class="ms-row"><span>Sin indicar</span><b>${ab.length - cc - calle}</b></div></div>
      </div>
      <div class="card"><div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:center;margin-bottom:10px"><h3 style="margin:0">Salones (${lista.length})</h3>
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center"><div class="lc-chips">${chip('estado', 'abiertos', 'Abiertos')}${chip('estado', 'apertura', 'En apertura')}${chip('estado', 'cerrado', 'Cerrados')}${chip('estado', 'todos', 'Todos')}</div>
        <input class="input" id="ms-q" placeholder="Buscar nombre, ciudad, ID de salón, franquiciado…" value="${esc(F.q || '')}" style="width:280px;max-width:100%"></div></div>
        <div class="lc-wrap"><table class="lc-t"><thead><tr><th>ID de salón</th><th>Salón</th><th>Marca</th><th>Tipo</th><th>Ciudad</th><th>Ubicación</th><th>Lo lleva</th><th>Situación</th></tr></thead><tbody>
        ${lista.map((l) => { const [t, c] = ESTADO[l.estado] || [l.estado, '#ccc']; return `<tr data-ml="${l.id}" style="cursor:pointer"><td class="lc-dni">${esc(l.dni || '')}</td><td><b>${esc(l.nombre || '')}</b></td><td>${esc(l.marca || '')}</td><td>${l.propio ? 'Propio' : 'Franquicia'}</td><td>${esc(l.ciudad || l.provincia || '')}</td><td>${l.ubicacion === 'centro_comercial' ? esc(l.centro_comercial || 'C. comercial') : l.ubicacion === 'calle' ? 'Calle' : ''}</td><td>${esc(l.responsable || '')}</td><td><span class="lc-st"><i style="background:${c}"></i>${esc(t)}</span></td></tr>`; }).join('') || '<tr><td colspan="8"><div class="empty">No hay salones con estos filtros.</div></td></tr>'}
        </tbody></table></div><p class="sub" style="margin-top:8px">Pulsa un salón para abrir su ficha. Si no lo llevas tú, ves sus datos generales.</p></div></div>`;

    el.querySelectorAll('[data-mf]').forEach((b) => b.onclick = () => { F[b.dataset.mf] = b.dataset.v; draw(); });
    el.querySelectorAll('[data-ms]').forEach((s) => s.onchange = () => { F[s.dataset.ms] = s.value; draw(); });
    const qi = el.querySelector('#ms-q');
    qi.oninput = () => { F.q = qi.value; clearTimeout(F.t); F.t = setTimeout(() => { draw(); const n = el.querySelector('#ms-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); };
    el.querySelectorAll('tr[data-ml]').forEach((r) => r.onclick = () => {
      const l = locById.get(+r.dataset.ml);
      if (l?.ve) { C.S.lcBack = 'maestro-' + sid; location.hash = 'local-' + l.id; return; }
      const nx = r.nextElementSibling;
      if (nx?.classList.contains('ms-det')) { nx.remove(); return; }
      r.insertAdjacentHTML('afterend', `<tr class="ms-det"><td colspan="8">${[l.titular && (l.propio ? 'Sociedad: ' : 'Franquiciado: ') + l.titular, l.provincia && 'Provincia: ' + l.provincia, l.zona && 'Zona: ' + l.zona, l.m2 && l.m2 + ' m²'].filter(Boolean).map(esc).join(' · ') || 'Sin más datos generales.'} <span class="sub">· La ficha completa la ve quien lleva el salón.</span></td></tr>`);
    });
    const ba = el.querySelector('#ms-alta'); if (ba) ba.onclick = () => pedirModal(C, 'alta', null, marcasTodas, again);
    bindPeticiones(el, C, again);
    C.bindMenu?.(el);
  };
  draw();
}
