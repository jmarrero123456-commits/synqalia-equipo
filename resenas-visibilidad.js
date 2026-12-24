/* Synqalia · Locations · Visibilidad en asistentes de IA (Jaime, 23/12/2026). Piloto: 14 ciudades, 4 semanas.
   Enseña en qué porcentaje de respuestas de ChatGPT, Gemini, Claude y Grok salen nuestras marcas, quién más sale y qué webs citan.
   Datos: rpc vis_panel y vis_textos (administrador y marketing). Activar, tope, gasto y facturación: función «visibilidad», solo el
   propietario de Synqalia. Las preguntas las hace un trabajo en segundo plano.
   · Cada marca cuenta solo en las ciudades donde tiene salón, y una pregunta de una marca (barberías) solo cuenta para ella. */
let H, C, DAT; // DAT: últimos datos pintados, para el informe
const esc = (s) => H.esc(s);
const pc = (n, d) => (d ? H.nf((100 * n) / d) + ' %' : '—');
const llano = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(peluqueri?as?|perruqueria|salon(es)?|barberias?|barber ?shop|estilistas?|hair|beauty)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const eur = (n) => H.nf(n, 2) + ' €';

function css() {
  if (document.getElementById('vis-css')) return;
  const s = document.createElement('style'); s.id = 'vis-css';
  s.textContent = `
  .vis-top { display:grid; grid-template-columns:230px minmax(0,1fr); gap:18px; align-items:center; } .vis-top strong { display:block; font-size:50px; line-height:1; font-weight:800; }
  .vis-two { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr)); gap:8px; margin-top:8px; } .vis-two > *, .vis-top > * { min-width:0; }
  .vis-top .sub, .vis-txt .sub { color:var(--muted); font-size:12.5px; }
  .vis-b { display:grid; grid-template-columns:minmax(0,180px) minmax(0,1fr) 48px; gap:10px; align-items:center; padding:3px 0; font-size:13.5px; } .vis-b span { overflow-wrap:anywhere; }
  .vis-b i { display:block; height:11px; border-radius:0 4px 4px 0; background:#98a3b8; } .vis-b.us i { background:var(--accent); } .vis-b.us span { font-weight:700; } .vis-b b { text-align:right; }
  .vis-pas { display:flex; gap:3px; flex-wrap:wrap; margin:3px 0 10px; } .vis-pas i { width:14px; height:14px; border-radius:4px; background:var(--line); } .vis-pas i.y { background:var(--accent); }
  .vis-txt { border-top:1px solid var(--line); padding:10px 0; } .vis-txt p { white-space:pre-wrap; overflow-wrap:anywhere; margin:6px 0; } .vis-txt summary { cursor:pointer; font-weight:700; }
  .vis-svg { display:block; width:100%; height:170px; } .vis-svg text { fill:var(--muted); font-size:12px; }
  @media (max-width:760px) { .vis-top { grid-template-columns:minmax(0,1fr); } .vis-b { grid-template-columns:minmax(0,130px) minmax(0,1fr) 44px; } }`;
  document.head.appendChild(s);
}

// The Barber Company se mide con la pregunta de barberías; las demás, con las de peluquerías
const cuentaPregunta = (D, q, marca) => (D.propia.has(marca) ? q?.marca === marca : !q?.marca);
const cuenta = (D, x, marca) => { // ¿esta respuesta cuenta para esta marca (o para todas)?
  if (!marca) return true;
  return !!D.z.get(x.z)?.marcas.includes(marca) && cuentaPregunta(D, D.q.get(x.q), marca);
};
const filtra = (D, f) => D.r.filter((x) => x.a === f.a && (!f.z || x.z === f.z) && (!f.w || x.w === f.w) && cuenta(D, x, f.m));
const sale = (l, m) => l.filter((x) => (m ? x.m.includes(m) : x.m.length)).length;

function quien(D, l, tope) { // salones nombrados, los nuestros (us) y los demás
  const v = D.marcas.map((m) => ({ t: m, us: 1, k: l.filter((x) => x.m.includes(m)).length })), o = new Map();
  for (const x of l) for (const [k, t] of new Map(x.c.map((t) => [llano(t) || t, t]))) { const y = o.get(k) || { t, k: 0 }; y.k++; o.set(k, y); }
  return [...v, ...o.values()].filter((x) => x.k).sort((a, b) => b.k - a.k).slice(0, tope);
}
function barras(D, l, tope) {
  const n = l.length;
  return quien(D, l, tope).map((x) => `<div class="vis-b ${x.us ? 'us' : ''}"><span>${esc(x.t)}</span><i style="width:${(100 * x.k) / n}%"></i><b>${pc(x.k, n)}</b></div>`).join('') || '<div class="empty">No ha salido ningún salón.</div>';
}
function citas(l) { // webs citadas, de más a menos
  const m = new Map(); l.forEach((x) => x.f.forEach((d) => m.set(d, (m.get(d) || 0) + 1)));
  return [...m].sort((a, b) => b[1] - a[1]).map(([t, k]) => ({ t, k }));
}
function webs(l) {
  return citas(l).slice(0, 10).map(({ t, k }) => `<div class="vis-b"><span>${esc(t)}</span><i style="width:${(100 * k) / l.length}%"></i><b>${pc(k, l.length)}</b></div>`).join('') || '<div class="empty">Sin webs citadas.</div>';
}
function grafica(D, f) {
  const P = D.rondas.map((w) => { const l = filtra(D, { ...f, w }); return { w, n: l.length, k: sale(l, f.m) }; }).filter((p) => p.n);
  if (P.length < 2) return '<p class="sub">La evolución aparece a partir de la segunda medición.</p>';
  const an = 640, al = 170, v = (p) => p.k / p.n, mx = Math.min(1, Math.ceil((Math.max(...P.map(v)) + 0.05) * 5) / 5), X = (i) => 72 + (i * (an - 114)) / (P.length - 1), Y = (y) => al - 26 - (y / mx) * (al - 50);
  return `<svg class="vis-svg" viewBox="0 0 ${an} ${al}" role="img" aria-label="${esc(P.map((p) => H.fecha(p.w) + ': ' + pc(p.k, p.n)).join('; '))}">
    ${[0, mx / 2, mx].map((y) => `<line x1="48" x2="${an - 10}" y1="${Y(y)}" y2="${Y(y)}" stroke="var(--line)"/><text x="42" y="${Y(y) + 4}" text-anchor="end">${Math.round(y * 100)} %</text>`).join('')}
    <polyline fill="none" stroke="var(--accent)" stroke-width="2.5" points="${P.map((p, i) => X(i) + ',' + Y(v(p))).join(' ')}"/>
    ${P.map((p, i) => `<circle cx="${X(i)}" cy="${Y(v(p))}" r="4.5" fill="var(--accent)"><title>${esc(H.fecha(p.w))}: ${pc(p.k, p.n)} (${p.n} respuestas)</title></circle><text x="${X(i)}" y="${Y(v(p)) - 10}" text-anchor="middle">${pc(p.k, p.n)}</text><text x="${X(i)}" y="${al - 6}" text-anchor="middle">${H.fecha(p.w).slice(0, 5)}</text>`).join('')}</svg>`;
}

// Estado del piloto y, para el propietario, activación, gasto y facturación
function gestion(D, E) {
  const c = D.config || {}, fin = c.arranque && new Date(Date.parse(c.arranque + 'T12:00:00Z') + c.semanas * 7 * 864e5).toISOString().slice(0, 10);
  const mal = D.asistentes.filter((a) => a.fallo).map((a) => a.nombre), CL = { chatgpt: 'ChatGPT', gemini: 'Gemini', claude: 'Claude', grok: 'Grok' };
  const estado = !c.arranque ? 'El piloto aún no ha empezado.' : c.fin ? `El piloto terminó el ${H.fecha(c.fin)}.` : c.parada ? 'Parado: ha llegado al tope de gasto.' : c.activa ? `En marcha desde el ${H.fecha(c.arranque)}. Termina el ${H.fecha(fin)}.` : 'En pausa.';
  const cola = D.cola?.faltan ? ` Quedan ${H.nf(D.cola.faltan)} preguntas de ${H.nf(D.cola.total)}.` : '';
  let h = `<div class="gr-row" style="justify-content:space-between"><span><b>${estado}</b>${cola}${D.cola?.error ? ` ${H.nf(D.cola.error)} sin respuesta.` : ''}${mal.length ? ` <span class="pg-bad">${esc(mal.join(', '))} no responde: revisa su clave o su saldo.</span>` : ''}</span>`;
  h += '<span class="gr-row">';
  if (D.r.length) h += '<button class="btn sm" data-visinf>Informe en PDF</button>';
  if (E?.propietario && !c.fin) {
    if (mal.length || D.cola?.error) h += '<button class="btn sm" data-vis="reintentar">Reintentar</button>';
    h += c.activa ? '<button class="btn sm" data-vis="pausar">Pausar</button>' : `<button class="btn sm primary" data-vis="activar" ${E.faltan.length ? 'disabled' : ''}>${c.arranque ? 'Reanudar' : 'Activar el piloto'}</button>`;
  }
  h += '</span></div>';
  if (E?.faltan?.length) h += `<p class="sub" style="margin:6px 0 0">Falta la clave de ${esc(E.faltan.map((k) => CL[k]).join(', '))}.</p>`;
  const g = E?.coste;
  if (g) {
    const pend = Math.round((g.gasto_eur - g.facturado_eur) * 100) / 100;
    h += `<div class="gr-k" style="margin:10px 0 0"><div><div class="t">Coste real</div><div class="v">${eur(g.gasto_eur)}</div><div class="s">${H.nf(g.gasto_usd, 2)} $ de un tope de ${H.nf(g.tope_usd, 0)} $ · <a href="#" data-vis="tope">Cambiar tope</a></div></div>
      <div><div class="t">Por facturar a Provalliance</div><div class="v">${eur(pend)}</div><div class="s">A coste, sin IVA${pend > 0 ? ' · <a href="#" data-vis="facturar">Marcar como facturado</a>' : ''}</div></div>
      ${g.asistentes.map((a) => `<div><div class="t">${esc(a.nombre)}</div><div class="v">${eur(a.eur)}</div><div class="s">${H.nf(a.n)} respuestas</div></div>`).join('')}</div>
      ${g.facturas.length ? `<p class="sub" style="margin:8px 0 0">Facturado: ${g.facturas.map((f) => `${H.fecha(f.fecha)}, ${esc(f.referencia)}, ${eur(f.coste_eur)}`).join(' · ')}</p>` : ''}`;
  }
  return `<div class="card">${h}</div>`;
}

export async function vVisibilidad(h, P) {
  H = h; C = h.C; css();
  const [{ data: D, error }, E] = await Promise.all([C.sb.rpc('vis_panel'), H.isAdmin() ? H.fn('estado', {}, 'visibilidad').catch(() => null) : null]);
  if (error) throw error;
  D.z = new Map(D.zonas.map((z) => [z.id, z])); D.q = new Map(D.preguntas.map((q) => [q.id, q])); D.propia = new Set(D.preguntas.map((q) => q.marca).filter(Boolean));
  DAT = D;
  if (!D.asistentes.some((a) => a.clave === P.visA)) P.visA = D.asistentes[0]?.clave;
  const cab = gestion(D, E), f = { a: P.visA, m: P.visM || '' }, asis = D.asistentes.find((a) => a.clave === P.visA);
  D.rondas = [...new Set(D.r.filter((x) => x.a === f.a).map((x) => x.w))].sort();
  const op = (v, t, s) => `<option value="${esc(v)}" ${v === s ? 'selected' : ''}>${esc(t)}</option>`;
  const fil = `<div class="gr-f" style="margin-top:8px"><label>Asistente<select class="input" data-grd="visA">${D.asistentes.map((a) => op(a.clave, a.nombre, f.a)).join('')}</select></label><label>Marca<select class="input" data-grd="visM">${op('', 'Todas las marcas', f.m)}${D.marcas.map((m) => op(m, m, f.m)).join('')}</select></label></div>`;
  const avisoG = f.a === 'gemini' ? '<p class="sub">Gemini se mide sin búsqueda en internet, porque Google no permite analizar esas respuestas. Enseña lo que sabe de memoria, no lo que ve un cliente en la app.</p>' : '';
  const T = filtra(D, f);
  if (!T.length) return `${cab}${fil}${avisoG}<div class="card"><div class="empty">Todavía no hay respuestas de ${esc(asis?.nombre || '')}${f.m ? ' para ' + esc(f.m) : ''}.</div></div>`;
  const z = D.z.get(+P.visZ);
  if (z) {
    const l = filtra(D, { ...f, z: z.id }), { data: X, error: e2 } = await C.sb.rpc('vis_textos', { p_zona: z.id, p_asistente: f.a });
    if (e2) throw e2;
    const preg = (id) => (D.q.get(id)?.texto || '').replace('{zona}', z.nombre);
    return `${cab}<div style="margin-top:8px"><button class="btn sm" data-visz="">← Todas las ciudades</button></div>${fil}${avisoG}
      <div class="card"><h3 style="margin-top:0">${esc(z.nombre)}: ${f.m ? esc(f.m) + ' sale' : 'salimos'} en ${sale(l, f.m)} de ${l.length} respuestas</h3><p class="sub">Tenemos salón de ${esc(z.marcas.join(', '))}. Cada cuadro es una respuesta; en azul, las que nos nombran.</p>
        ${[...new Set(l.map((x) => x.q))].map((q) => `<div>${esc(preg(q))}<div class="vis-pas">${l.filter((x) => x.q === q).map((x) => `<i class="${sale([x], f.m) ? 'y' : ''}" title="${esc(H.fecha(x.w))}"></i>`).join('')}</div></div>`).join('') || '<div class="empty">Esta marca no se mide en esta ciudad.</div>'}</div>
      ${l.length ? `<div class="vis-two"><div class="card"><h3 style="margin-top:0">Quién sale</h3>${barras(D, l, 12)}</div>${f.a === 'gemini' ? '' : `<div class="card"><h3 style="margin-top:0">Webs que cita</h3>${webs(l)}</div>`}</div>` : ''}
      <div class="card" style="margin-top:8px"><h3 style="margin-top:0">Respuestas de la última medición</h3>${(X || []).map((x) => `<details class="vis-txt"><summary>${esc(preg(x.pregunta))} <span class="gr-tag ${x.marcas.length ? 'ok' : ''}">${x.marcas.length ? esc(x.marcas.join(', ')) : 'No salimos'}</span></summary><p>${esc(x.texto || 'El texto se borra a los 90 días.')}</p>
        ${x.fuentes.length ? `<div class="sub">Fuentes: ${x.fuentes.map((u) => `<a href="${/^https?:/.test(u.u) ? esc(u.u) : '#'}" target="_blank" rel="noopener noreferrer">${esc(u.t || u.d)}</a>`).join(' · ')}</div>` : ''}</details>`).join('')}</div>`;
  }
  const ult = D.rondas[D.rondas.length - 1], varias = D.rondas.length > 1;
  const fila = (l, m) => { const u = l.filter((x) => x.w === ult), k = sale(l, m); return `<td data-v="${l.length ? k / l.length : ''}"><b>${pc(k, l.length)}</b></td>${varias ? `<td data-v="${u.length ? sale(u, m) / u.length : ''}">${pc(sale(u, m), u.length)}</td>` : ''}<td data-v="${l.length}">${H.nf(l.length)}</td>`; };
  const th = `<th>Sale en</th>${varias ? '<th>Última medición</th>' : ''}<th>Respuestas</th>`;
  return `${cab}${fil}${avisoG}<div class="card vis-top"><div><strong>${pc(sale(T, f.m), T.length)}</strong>de las respuestas nombran a ${f.m ? esc(f.m) : 'alguna de nuestras marcas'}<div class="sub">${H.nf(T.length)} respuestas${asis?.cada > 1 ? `. Se mide cada ${asis.cada} semanas` : ''}</div></div><div>${grafica(D, f)}</div></div>
    <div class="vis-two"><div class="card"><h3 style="margin-top:0">Nuestras marcas</h3><p class="sub">Cada una, solo en las ciudades donde tiene salón.</p><div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Marca</th>${th}</tr></thead><tbody>${D.marcas.map((m) => `<tr><td class="l">${esc(m)}</td>${fila(filtra(D, { a: f.a, m }), m)}</tr>`).join('')}</tbody></table></div></div>
      <div class="card"><h3 style="margin-top:0">Quién sale</h3><p class="sub">En azul, las nuestras. En gris, los demás.</p>${barras(D, T, 14)}</div></div>
    <div class="vis-two"><div class="card"><h3 style="margin-top:0">Ciudades</h3><p class="sub">Pulsa una para leer las respuestas. Con pocas respuestas, el porcentaje es solo orientativo.</p><div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Ciudad</th>${th}</tr></thead><tbody>${D.zonas.map((y) => ({ y, l: filtra(D, { ...f, z: y.id }) })).filter((x) => x.l.length).map(({ y, l }) => `<tr><td class="l"><button class="btn sm ghost" data-visz="${y.id}">${esc(y.nombre)}</button></td>${fila(l, f.m)}</tr>`).join('')}</tbody></table></div></div>
      ${f.a === 'gemini' ? '' : `<div class="card"><h3 style="margin-top:0">Webs que cita ${esc(asis?.nombre || '')}</h3><p class="sub">Porcentaje de respuestas que las citan. Son los sitios donde conviene tener bien los datos.</p>${webs(T)}</div>`}</div>`;
}

export function bindVisibilidad(el, again, P) {
  el.querySelectorAll('[data-visz]').forEach((b) => b.onclick = () => { P.visZ = b.dataset.visz; again(); });
  el.querySelector('[data-visinf]')?.addEventListener('click', async (e) => { // de la marca elegida en el filtro, con todos los asistentes
    const b = e.currentTarget; b.disabled = true;
    try { await (await import('./visibilidad-informe.js?v=20261224sil')).bajarInforme(DAT, P.visM || '', H, { filtra, sale, pc, quien, citas, cuentaPregunta }); } catch (er) { C.err(er); }
    b.disabled = false;
  });
  el.querySelectorAll('[data-vis]').forEach((b) => b.onclick = async (e) => {
    e.preventDefault();
    const op = b.dataset.vis, x = {};
    if (op === 'tope') { const v = prompt('Tope de gasto total, en dólares'); if (!v) return; x.tope_usd = v; }
    if (op === 'facturar') { const v = prompt('Número de la factura'); if (!v) return; x.referencia = v; }
    if (op === 'activar' && !confirm('Empieza a preguntar ahora y a gastar, hasta el tope. ¿Activar?')) return;
    b.disabled = true;
    try { await H.fn(op, x, 'visibilidad'); C.toast('Hecho'); again(); } catch (er) { C.err(er); b.disabled = false; }
  });
}
