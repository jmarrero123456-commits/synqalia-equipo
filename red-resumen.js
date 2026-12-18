/* Synqalia · Red · Resumen del grupo (Locales, Franquicias, Salones propios)
   El trabajo de un área manager gira en torno a sus locales: el resumen enseña sus salones y lo que tiene
   pendiente con ellos (deuda, revisiones del mes, acciones y tareas de retroplanning). Un administrador ve toda
   la red del grupo. Lo que cada uno ve lo decide el servidor (local_ve y las reglas de cada tabla). */

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const yo = () => String(C.S.me?.email || '').toLowerCase();
const fd = (d) => (d ? C.fmtD(String(d).slice(0, 10)) : '');
const hoy = () => new Date().toISOString().slice(0, 10);
const eur = (n) => (n == null || n === '' ? '' : new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(+n));
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesAnterior = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };

function css() {
  if (document.getElementById('rr-css')) return;
  const s = document.createElement('style'); s.id = 'rr-css';
  s.textContent = `
  .rr-kpis { display:grid; grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); gap:12px; margin-bottom:14px; }
  .rr-k { background:var(--panel); border:1px solid var(--line); border-radius:14px; padding:12px 14px; cursor:pointer; }
  .rr-k:hover { border-color:var(--ink); }
  .rr-k span { display:block; font-size:12px; color:var(--muted); text-transform:uppercase; letter-spacing:.04em; }
  .rr-k b { display:block; font-size:24px; margin-top:4px; } .rr-k small { color:var(--muted); font-size:12.5px; }
  .rr-k.bad b { color:var(--bad); }
  .rr-two { display:grid; grid-template-columns:minmax(0,1.4fr) minmax(0,1fr); gap:14px; align-items:start; }
  @media (max-width:900px) { .rr-two { grid-template-columns:1fr; } }
  table.rr-t { width:100%; border-collapse:collapse; font-size:13px; }
  table.rr-t th { text-align:left; font-size:11px; letter-spacing:.05em; text-transform:uppercase; color:var(--muted); padding:6px; border-bottom:1px solid var(--line); position:sticky; top:0; background:var(--panel); }
  table.rr-t td { padding:6px; border-bottom:1px solid var(--line); } table.rr-t tr[data-l] { cursor:pointer; } table.rr-t tr[data-l]:hover td { background:var(--soft); }
  table.rr-t .n { text-align:right; white-space:nowrap; } table.rr-t .bad { color:var(--bad); }
  `;
  document.head.appendChild(s);
}

export async function renderResumenRed(el, sid, ctx) {
  C = ctx || C; css();
  const sp = C.space(sid);
  const titulo = sid === 'agenda' ? 'Red' : sp?.name || 'Resumen';
  el.innerHTML = `<div class="page">${C.headHtml(titulo, 'Cargando…')}</div>`;
  const sb = C.sb; const co = EMPRESA();
  const modelo = sid === 'propios' ? 'propio' : sid === 'franquicias' ? 'franquicia' : '';
  const { data: ls, error } = await sb.from('locales').select('id,dni,nombre,marca,propio,estado,ciudad,provincia,responsable,responsable_email').eq('company_id', co).limit(5000);
  if (error) return C.err(error);
  // Mis salones: los que llevo (un administrador, todos los del grupo)
  const todos = (ls || []).filter((l) => !modelo || (modelo === 'propio') === !!l.propio);
  const mios = isAdmin() ? todos : todos.filter((l) => String(l.responsable_email || '').toLowerCase() === yo());
  const abiertos = mios.filter((l) => ['explotacion', 'apertura'].includes(l.estado)).sort((a, z) => String(a.nombre).localeCompare(String(z.nombre)));
  const ids = abiertos.map((l) => l.id);
  const sel = async (t, cols, f) => { const out = []; for (let i = 0; i < ids.length; i += 150) { let q = sb.from(t).select(cols).eq('company_id', co).in('local_id', ids.slice(i, i + 150)); q = f ? f(q) : q; const { data } = await q; out.push(...(data || [])); } return out; };
  const mes = mesAnterior();
  const verDeuda = modelo !== 'propio' && abiertos.some((l) => !l.propio);
  const { data: corte } = verDeuda ? await sb.from('deuda_cortes').select('id,fecha_corte').eq('company_id', co).order('fecha_corte', { ascending: false }).limit(1).maybeSingle() : { data: null };
  const [de, rev, ac, rt] = ids.length ? await Promise.all([
    corte ? sel('deuda_salon', 'local_id,razon_social,franquiciado,deuda_vencida,total_pendiente', (q) => q.eq('corte_id', corte.id)) : [],
    sel('local_visitas', 'local_id,fecha', (q) => q.eq('tipo', 'revision').eq('mes', mes)),
    sel('local_acciones', 'local_id,fecha_limite', (q) => q.eq('estado', 'pendiente')),
    sb.from('retro_tareas').select('id,local_id,tarea,fecha_limite,estado').eq('company_id', co).eq('responsable_email', yo()).in('estado', ['pendiente', 'en_curso']).order('fecha_limite').then((r) => r.data || []),
  ]) : [[], [], [], []];
  const deudaDe = (id) => de.filter((d) => d.local_id === id).reduce((s, d) => s + (+d.deuda_vencida || 0), 0);
  const totDeuda = de.reduce((s, d) => s + (+d.deuda_vencida || 0), 0);
  const conDeuda = new Set(de.filter((d) => +d.deuda_vencida > 0).map((d) => d.local_id)).size;
  const revisados = new Set(rev.map((r) => r.local_id));
  const vencidas = ac.filter((a) => a.fecha_limite && a.fecha_limite < hoy()).length;
  const rtTarde = rt.filter((t) => t.fecha_limite && t.fecha_limite < hoy()).length;
  // Deuda por franquiciado (los 6 mayores)
  const porTit = new Map(); de.forEach((d) => { const k = d.razon_social || d.franquiciado || '—'; porTit.set(k, (porTit.get(k) || 0) + (+d.deuda_vencida || 0)); });
  const top = [...porTit.entries()].filter(([, v]) => v > 0).sort((a, z) => z[1] - a[1]).slice(0, 6);
  const mesTxt = MESES[+mes.slice(5, 7) - 1];
  const k = (cls, t, v, s, go) => `<div class="rr-k ${cls}" data-go="${go}"><span>${esc(t)}</span><b>${v}</b><small>${s}</small></div>`;
  el.innerHTML = `<div class="page">${C.headHtml(titulo, isAdmin() ? 'Toda la red de este grupo' : 'Tus salones y lo que tienes pendiente con ellos')}
    <div class="rr-kpis">
      ${k('', isAdmin() ? 'Salones abiertos' : 'Mis salones', abiertos.length, `${abiertos.filter((l) => l.propio).length} propios · ${abiertos.filter((l) => !l.propio).length} franquicias`, 'locales')}
      ${verDeuda ? k(totDeuda > 0 ? 'bad' : '', 'Deuda vencida', eur(totDeuda), corte ? `${conDeuda} salones con deuda · corte ${fd(corte.fecha_corte)}` : 'Aún no hay ningún corte cargado', 'deuda') : ''}
      ${k(revisados.size < abiertos.length ? '' : '', `Revisión de ${mesTxt}`, `${revisados.size}/${abiertos.length}`, `${abiertos.length - revisados.size} por hacer`, 'seguimiento')}
      ${k(vencidas ? 'bad' : '', 'Acciones abiertas', ac.length, vencidas ? `${vencidas} vencidas` : 'ninguna vencida', 'seguimiento')}
      ${k(rtTarde ? 'bad' : '', 'Tareas de retroplanning', rt.length, rtTarde ? `${rtTarde} tarde` : 'tuyas, pendientes', 'retro')}
    </div>
    <div class="rr-two">
      <div class="card"><h3>${isAdmin() ? 'Salones' : 'Mis salones'}</h3>
        <div style="max-height:calc(100vh - 330px);overflow:auto"><table class="rr-t"><thead><tr><th>Salón</th><th>Marca</th><th>Ciudad</th>${isAdmin() ? '<th>Lo lleva</th>' : ''}${verDeuda ? '<th class="n">Deuda vencida</th>' : ''}<th>Revisión ${esc(mesTxt.slice(0, 3))}</th><th class="n">Acciones</th></tr></thead><tbody>
        ${abiertos.map((l) => { const dv = deudaDe(l.id); const na = ac.filter((a) => a.local_id === l.id).length; return `<tr data-l="${l.id}"><td><b>${esc(l.nombre)}</b></td><td>${esc(l.marca || '')}</td><td>${esc(l.ciudad || l.provincia || '')}</td>${isAdmin() ? `<td>${esc(l.responsable || '')}</td>` : ''}${verDeuda ? `<td class="n ${dv > 0 ? 'bad' : ''}">${l.propio ? '' : dv ? eur(dv) : '—'}</td>` : ''}<td>${revisados.has(l.id) ? '✓' : '<span class="muted">pendiente</span>'}</td><td class="n">${na || ''}</td></tr>`; }).join('') || `<tr><td colspan="7"><div class="empty">${isAdmin() ? 'No hay salones abiertos en este grupo.' : 'No tienes salones asignados. Jaime los asigna en la ficha de cada local («Lo lleva»).'}</div></td></tr>`}
        </tbody></table></div></div>
      <div style="display:grid;gap:14px">
        ${verDeuda ? `<div class="card"><h3>Deuda por franquiciado</h3>${top.length ? `<table class="rr-t"><tbody>${top.map(([t, v]) => `<tr><td>${esc(t)}</td><td class="n bad">${eur(v)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Sin deuda vencida.</div>'}<div style="margin-top:8px"><button class="btn sm" data-go="deuda">Abrir el tablero de deuda</button></div></div>` : ''}
        <div class="card"><h3>Mis tareas de retroplanning</h3>${rt.length ? `<table class="rr-t"><tbody>${rt.slice(0, 8).map((t) => `<tr data-l="${t.local_id}" data-tab="retro"><td>${esc(t.tarea)}<div class="sub" style="font-size:12px">${esc((ls || []).find((l) => l.id === t.local_id)?.nombre || '')}</div></td><td class="n ${t.fecha_limite && t.fecha_limite < hoy() ? 'bad' : ''}">${esc(fd(t.fecha_limite))}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No tienes tareas pendientes.</div>'}</div>
      </div>
    </div></div>`;
  C.bindMenu?.(el);
  el.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => { C.S.view = { kind: b.dataset.go, id: sid }; location.hash = b.dataset.go + '-' + sid; });
  el.querySelectorAll('tr[data-l]').forEach((r) => r.onclick = () => { C.S.lcTab = r.dataset.tab || 'resumen'; location.hash = 'local-' + r.dataset.l; });
}
