/* Synqalia · Reseñas de Google: análisis (22/12/2026, Jaime «adelante con todo el desarrollo»).
   · Temas: de qué hablan las reseñas (la IA de Synqalia etiqueta tono y temas de cada reseña al leerla).
   · Competencia: las 5 peluquerías más cercanas de cada salón (Places API, función google-places, una vez al mes).
   Normas de Google Maps Platform: nombre, nota y reseñas de la competencia se borran a los 30 días; por mes solo
   guardamos nuestro cálculo (puesto y medias de la zona). Solo se leen tablas con RLS: cada AM ve sus salones. */
let C, H;
const esc = (s) => C.esc(s);
const TEMA = { color: 'Color', corte: 'Corte', peinado: 'Peinado', tratamiento: 'Tratamientos', 'barbería': 'Barbería', 'estética': 'Estética', trato: 'Trato', 'atención': 'Atención',
  espera: 'Espera', limpieza: 'Limpieza', precio: 'Precio', producto: 'Producto', cita: 'Cita' };
const pct = (a, b) => (b ? Math.round(a / b * 100) : null);
const mesTxt = (m) => new Date(m + 'T12:00:00Z').toLocaleDateString('es-ES', { month: 'short', year: '2-digit' });

/* ===================== Temas ===================== */
export async function vTemas(h, P) {
  H = h; C = h.C;
  const desde = H.haceDias(365), corte = H.haceDias(90), corte0 = H.haceDias(180);
  const R = (await H.todas(() => C.sb.from('google_resenas').select('id,local_id,estrellas,tono,temas,resumen,creada').eq('company_id', H.empresa())
    .is('borrada_at', null).not('analizada_at', 'is', null).gte('creada', desde))).filter((r) => H.enAmbito(r.local_id));
  const { count: pend } = await C.sb.from('google_resenas').select('id', { count: 'exact', head: true }).eq('company_id', H.empresa()).is('analizada_at', null).is('borrada_at', null).not('local_id', 'is', null);
  const aviso = pend ? `<div class="gr-note">La IA aún está leyendo ${H.nf(pend)} reseñas de las fichas conectadas (lee unas 700 cada noche); los números irán creciendo.</div>` : '';
  if (!R.length) return `${aviso}<div class="card"><div class="empty">Todavía no hay reseñas analizadas en estos salones. Solo se analizan las de las fichas conectadas.</div></div>`;
  const uno = P.v === 'salon';
  const T = new Map();
  for (const r of R) for (const t of r.temas || []) {
    const x = T.get(t) || { t, n: 0, pos: 0, neg: 0, rec: 0, recNeg: 0, ant: 0, antNeg: 0, ej: [], loc: new Map() };
    x.n++; if (r.tono === 'positivo') x.pos++; if (r.tono === 'negativo') x.neg++;
    if (r.creada >= corte) { x.rec++; if (r.tono === 'negativo') x.recNeg++; } else if (r.creada >= corte0) { x.ant++; if (r.tono === 'negativo') x.antNeg++; }
    if (r.tono === 'negativo' && r.resumen) x.ej.push(r);
    const l = x.loc.get(r.local_id) || { n: 0, neg: 0 }; l.n++; if (r.tono === 'negativo') l.neg++; x.loc.set(r.local_id, l);
    T.set(t, x);
  }
  const filas = [...T.values()].sort((a, b) => b.n - a.n);
  const tot = R.length, neg = R.filter((r) => r.tono === 'negativo').length;
  const fuerte = filas.filter((x) => x.n >= 3).sort((a, b) => pct(b.pos, b.n) - pct(a.pos, a.n))[0];
  const debil = filas.filter((x) => x.neg >= 2).sort((a, b) => b.neg - a.neg)[0];
  const tend = (x) => { const a = pct(x.recNeg, x.rec), b = pct(x.antNeg, x.ant); if (a == null || b == null) return '—'; const d = a - b; return `<span class="${d > 0 ? 'pg-bad' : d < 0 ? 'pg-ok' : ''}">${d > 0 ? '+' : ''}${d} pts</span>`; };
  const k = (t, v, s = '') => `<div><div class="t">${t}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  const tabla = `<div class="card"><div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Tema</th><th>Reseñas</th><th>% positivas</th><th>% negativas</th><th>Negativas, últimos 90 días frente a los 90 anteriores</th>${uno ? '' : '<th class="l">Dónde más se queja la gente</th>'}</tr></thead><tbody>
    ${filas.map((x) => { const peor = [...x.loc.entries()].filter(([, l]) => l.neg).sort((a, b) => b[1].neg - a[1].neg).slice(0, 3);
      return `<tr><td class="l"><b>${esc(TEMA[x.t] || x.t)}</b></td><td>${H.nf(x.n)}</td><td class="pg-ok">${H.nf(pct(x.pos, x.n))} %</td><td class="${x.neg ? 'pg-bad' : ''}">${H.nf(pct(x.neg, x.n))} %</td><td>${tend(x)}</td>
      ${uno ? '' : `<td class="l">${peor.map(([id, l]) => `<span data-l="${id}" style="cursor:pointer;text-decoration:underline">${esc(H.locs.get(id) || '')}</span> (${l.neg})`).join(', ') || '—'}</td>`}</tr>`; }).join('')}</tbody></table></div></div>`;
  const quejas = filas.filter((x) => x.ej.length).slice(0, 6).map((x) => `<div style="margin-bottom:10px"><b>${esc(TEMA[x.t] || x.t)}</b>${x.ej.sort((a, b) => b.creada.localeCompare(a.creada)).slice(0, 3)
    .map((r) => `<div style="font-size:13px;margin-top:3px">${H.estrellas(r.estrellas)} ${esc(r.resumen)} <span class="muted">· ${H.fecha(r.creada)}${uno ? '' : ' · ' + esc(H.locs.get(r.local_id) || '')}</span></div>`).join('')}</div>`).join('');
  return `${aviso}<div class="gr-k">${k('Reseñas analizadas (12 meses)', H.nf(tot))}${k('Tono negativo', H.nf(pct(neg, tot)) + ' %', H.nf(neg) + ' reseñas')}
      ${k('Lo mejor valorado', fuerte ? esc(TEMA[fuerte.t] || fuerte.t) : '—', fuerte ? H.nf(pct(fuerte.pos, fuerte.n)) + ' % positivas' : '')}${k('Lo que más se critica', debil ? esc(TEMA[debil.t] || debil.t) : '—', debil ? H.nf(debil.neg) + ' negativas' : '')}</div>
    ${tabla}${quejas ? `<div class="card" style="margin-top:8px"><h3 style="margin-top:0">Qué dicen las negativas</h3>${quejas}</div>` : ''}`;
}

/* ===================== Competencia ===================== */
let ORD = 'nota';
export async function vComp(h, P) {
  H = h; C = h.C;
  const uno = P.v === 'salon';
  const [{ data: CM, error }, { data: CP, error: e2 }] = await Promise.all([
    C.sb.from('google_competencia_mes').select('*').eq('company_id', H.empresa()).gte('mes', H.haceDias(400)).order('mes'),
    C.sb.from('google_competencia').select('*').eq('company_id', H.empresa()).order('distancia_m'),
  ]);
  if (error || e2) throw error || e2;
  const meses = (CM || []).filter((x) => H.enAmbito(x.local_id));
  const ult = new Map(); for (const m of meses) ult.set(m.local_id, m);
  const leer = H.isAdmin() ? `<button class="btn sm" data-cmpleer>${uno ? 'Leer ahora' : 'Leer 20 salones ahora'}</button>` : '';
  const nota = `<p class="muted" style="font-size:12.5px">Peluquerías y barberías a menos de 1,5 km, las 5 más cercanas que no son nuestras. Se lee de Google una vez al mes. Puesto por nota: a igual nota, va delante quien tiene más reseñas. En rojo, lo que está por encima de nosotros.</p>`;
  if (uno) {
    const id = +P.loc, m = ult.get(id), comp = (CP || []).filter((c) => c.local_id === id), hist = meses.filter((x) => x.local_id === id);
    if (!m) return `<div class="card"><div class="gr-row" style="justify-content:space-between"><div class="empty" style="flex:1">Aún no se ha leído la competencia de este salón. Se lee sola en las próximas noches.</div>${leer}</div></div>`;
    const dif = m.nota != null && m.nota_zona != null ? (Math.round((m.nota - m.nota_zona) * 10) / 10 || 0) : null;
    const k = (t, v, s = '') => `<div><div class="t">${t}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
    /* Ranking: nosotros + cercanos, por nota (empate: más reseñas) y por número de reseñas */
    const todos = [{ yo: true, nombre: H.locs.get(id) || '', nota: m.nota, total: m.total }, ...comp];
    const porNota = todos.slice().sort((a, b) => (b.nota ?? -1) - (a.nota ?? -1) || (b.total || 0) - (a.total || 0));
    const porRes = todos.slice().sort((a, b) => (b.total || 0) - (a.total || 0) || (b.nota ?? -1) - (a.nota ?? -1));
    porNota.forEach((x, i) => { x.pN = i + 1; }); porRes.forEach((x, i) => { x.pR = i + 1; });
    const yo = todos[0], nT = todos.length;
    const arriba = porNota.filter((x) => !x.yo && x.pN < yo.pN);
    const lista = ORD === 'resenas' ? porRes : porNota;
    const bOrd = (v, t) => `<button class="btn sm${ORD === v ? ' primary' : ' ghost'}" data-cmpord="${v}">${t}</button>`;
    return `<div class="gr-k">${k('Puesto por nota', `${yo.pN}.º de ${nT}`, arriba.length ? `${H.nf(arriba.length)} por encima` : 'la mejor nota de la zona')}${k('Puesto por reseñas', `${yo.pR}.º de ${nT}`, H.nf(m.total) + ' reseñas nuestras')}
        ${k('Nuestra nota', H.nf(m.nota, 1), 'media de los cercanos ' + H.nf(m.nota_zona, 1))}${k('Diferencia', dif == null ? '—' : `<span class="${dif >= 0 ? 'pg-ok' : 'pg-bad'}">${dif > 0 ? '+' : ''}${H.nf(dif, 1)}</span>`)}</div>
      <div class="card"><div class="gr-row" style="justify-content:space-between"><h3 style="margin:0">Ranking de la zona</h3><div class="gr-row" style="gap:6px"><span class="muted" style="font-size:13px">Ordenar por</span>${bOrd('nota', 'Nota')}${bOrd('resenas', 'Reseñas')}${leer}</div></div>
        ${arriba.length ? `<p style="font-size:13px;margin:6px 0">Por encima de nosotros en nota: ${arriba.map((x) => `<b>${esc(x.nombre)}</b> (${H.nf(x.nota, 1)}, ${H.nf(x.total)} reseñas)`).join(' · ')}</p>` : ''}
        <div class="gr-wrap"><table class="gr-t"><thead><tr><th>Puesto por nota</th><th class="l">Peluquería</th><th>Nota</th><th>Reseñas</th><th>Puesto por reseñas</th><th>Distancia</th><th class="l"></th></tr></thead><tbody>
        ${lista.map((c) => c.yo
          ? `<tr style="background:var(--soft)"><td><b>${c.pN}.º</b></td><td class="l"><b>${esc(c.nombre)} (nosotros)</b></td><td><b>${H.nf(c.nota, 1)}</b></td><td><b>${H.nf(c.total)}</b></td><td><b>${c.pR}.º</b></td><td data-v="0">—</td><td></td></tr>`
          : `<tr><td data-v="${c.pN}">${c.pN}.º</td><td class="l">${esc(c.nombre)}</td><td class="${c.pN < yo.pN ? 'pg-bad' : ''}">${H.nf(c.nota, 1)}</td><td class="${c.pR < yo.pR ? 'pg-bad' : ''}">${H.nf(c.total)}</td><td data-v="${c.pR}">${c.pR}.º</td><td data-v="${c.distancia_m}">${H.nf(c.distancia_m)} m</td>
          <td class="l">${c.maps_uri ? `<a href="${esc(c.maps_uri)}" target="_blank" rel="noopener">Ver en Maps ↗</a>` : ''}</td></tr>`).join('')}
        ${comp.length ? '' : '<tr><td colspan="7"><div class="empty">No hay otras peluquerías con reseñas a menos de 1,5 km.</div></td></tr>'}
        </tbody></table></div>${nota}</div>
      ${hist.length > 1 ? `<div class="card" style="margin-top:8px"><h3 style="margin-top:0">Evolución</h3><div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Mes</th><th>Puesto</th><th>Nuestra nota</th><th>Media cercanos</th><th>Nuestras reseñas</th></tr></thead><tbody>
        ${hist.slice().reverse().map((x) => `<tr><td class="l" data-v="${x.mes}">${mesTxt(x.mes)}</td><td>${x.puesto ?? '—'}</td><td>${H.nf(x.nota, 1)}</td><td>${H.nf(x.nota_zona, 1)}</td><td>${H.nf(x.total)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
  }
  const filas = [...ult.values()].map((m) => ({ ...m, dif: m.nota != null && m.nota_zona != null ? (Math.round((m.nota - m.nota_zona) * 10) / 10 || 0) : null,
    mejor: (CP || []).filter((c) => c.local_id === m.local_id).sort((a, b) => (b.nota || 0) - (a.nota || 0))[0],
    pR: 1 + (CP || []).filter((c) => c.local_id === m.local_id && (c.total || 0) > (m.total || 0)).length }));
  if (!filas.length) return `<div class="card"><div class="gr-row" style="justify-content:space-between"><div class="empty" style="flex:1">Aún no se ha leído la competencia. Se leen unos 20 salones cada noche.</div>${leer}</div></div>`;
  const prim = filas.filter((f) => f.puesto === 1).length, bajo = filas.filter((f) => f.dif != null && f.dif < 0).length;
  const k = (t, v, s = '') => `<div><div class="t">${t}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  return `<div class="gr-k">${k('Salones leídos', H.nf(filas.length))}${k('Primeros de su zona', H.nf(prim), H.nf(pct(prim, filas.length)) + ' %')}${k('Por debajo de la media de su zona', H.nf(bajo))}</div>
    <div class="card"><div class="gr-row" style="justify-content:space-between"><span class="muted" style="font-size:13px">Pulsa un salón para ver sus competidores.</span>${leer}</div>
      <div class="gr-wrap"><table class="gr-t"><thead><tr><th class="l">Salón</th><th>Puesto por nota</th><th>Puesto por reseñas</th><th>Nuestra nota</th><th>Media cercanos</th><th>Diferencia</th><th>Nuestras reseñas</th><th>Media de reseñas</th><th class="l">El mejor de la zona</th></tr></thead><tbody>
      ${filas.sort((a, b) => (a.dif ?? 9) - (b.dif ?? 9)).map((f) => `<tr data-l="${f.local_id}" data-tab="com"><td class="l"><b>${esc(H.locs.get(f.local_id) || '')}</b></td><td data-v="${f.puesto || 99}">${f.puesto ? `${f.puesto}.º de ${f.n + 1}` : '—'}</td><td data-v="${f.pR}">${f.pR}.º de ${f.n + 1}</td><td>${H.nf(f.nota, 1)}</td><td>${H.nf(f.nota_zona, 1)}</td>
        <td class="${f.dif == null ? '' : f.dif >= 0 ? 'pg-ok' : 'pg-bad'}">${f.dif == null ? '—' : (f.dif > 0 ? '+' : '') + H.nf(f.dif, 1)}</td><td>${H.nf(f.total)}</td><td>${H.nf(f.total_zona)}</td><td class="l">${f.mejor ? `${esc(f.mejor.nombre)} (${H.nf(f.mejor.nota, 1)})` : '—'}</td></tr>`).join('')}
      </tbody></table></div>${nota}</div>`;
}
export function bindComp(el, again, P) {
  el.querySelectorAll('[data-cmpord]').forEach((b) => b.addEventListener('click', () => { ORD = b.dataset.cmpord; again(); }));
  el.querySelector('[data-cmpleer]')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = 'Leyendo…';
    try { const r = await H.fn('competencia', P.v === 'salon' ? { local_id: +P.loc, lote: 1 } : { lote: 20 }, 'google-places');
      C.toast(r.errores?.length ? `Leídos ${r.leidos}; errores: ${r.errores.slice(0, 2).join(' · ')}` : `Leídos ${r.leidos}`); again(); }
    catch (er) { C.err(er); b.disabled = false; b.textContent = 'Leer ahora'; }
  });
}
