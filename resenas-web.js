/* Synqalia · Locations · Web (Jaime, 24/12/2026): visitas de las webs de marca, leídas de Google Analytics y Search Console.
   Todo sale de la función «web-metricas» (administrador y marketing). Aquí solo se pinta. */
let H, C;
const esc = (s) => H.esc(s);
const PER = [[7, 'Últimos 7 días'], [28, 'Últimos 28 días'], [90, 'Últimos 3 meses'], [365, 'Último año']];
const CANAL = { 'Organic Search': 'Buscadores (Google)', Direct: 'Directo', 'Organic Social': 'Redes sociales', Referral: 'Enlaces de otras webs', 'Paid Search': 'Anuncios en buscadores', 'Paid Social': 'Anuncios en redes', Email: 'Correo', Unassigned: 'Sin clasificar', 'Organic Maps': 'Google Maps', 'Cross-network': 'Campañas de Google', Display: 'Anuncios gráficos', 'Organic Video': 'Vídeo', 'AI Assistant': 'Asistentes de IA' };
const DISP = { mobile: 'Móvil', desktop: 'Ordenador', tablet: 'Tableta', 'smart tv': 'Televisión' };
const min = (s0) => { const s = Math.round(s0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`; };
const cuando = (t) => new Date(t).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const nombre = (r) => (r === '/' ? 'Portada' : r);

function css() {
  if (document.getElementById('gw-css')) return;
  const s = document.createElement('style'); s.id = 'gw-css';
  s.textContent = `
  .gw-two { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr)); gap:8px; margin-top:8px; } .gw-two > * { min-width:0; margin:0; }
  .gw h3 { margin-top:0; } .gw .sub { color:var(--muted); font-size:12.5px; }
  .gw-b { display:grid; grid-template-columns:minmax(0,190px) minmax(0,1fr) 104px; gap:10px; align-items:center; padding:3px 0; font-size:13.5px; } .gw-b span { overflow-wrap:anywhere; }
  .gw-b i { display:block; height:11px; min-width:2px; border-radius:0 4px 4px 0; background:var(--accent); } .gw-b b { text-align:right; white-space:nowrap; }
  .gw-svg { display:block; width:100%; height:auto; } .gw-svg text { fill:var(--muted); font-size:12px; }
  .gw td.l { white-space:normal; overflow-wrap:anywhere; min-width:130px; }
  @media (max-width:760px) { .gw-b { grid-template-columns:minmax(0,130px) minmax(0,1fr) 98px; } }`;
  document.head.appendChild(s);
}

function cambio(a, b) {
  if (!b) return 'sin datos del periodo anterior';
  const p = Math.round((100 * (a - b)) / b);
  return p ? `<span class="${p > 0 ? 'pg-ok' : 'pg-bad'}">${p > 0 ? '+' : '−'}${H.nf(Math.abs(p))} %</span> frente al periodo anterior` : 'igual que el periodo anterior';
}
function barras(l, nom = {}) {
  const t = l.reduce((s, x) => s + x[1], 0), mx = Math.max(...l.map((x) => x[1]), 1);
  return l.map(([k, n]) => `<div class="gw-b"><span>${esc(nom[k] || (k === '(not set)' || !k ? 'Sin dato' : k))}</span><i style="width:${(100 * n) / mx}%"></i><b>${H.nf(n)} · ${H.nf((100 * n) / (t || 1))} %</b></div>`).join('') || '<div class="empty">Sin datos en este periodo.</div>';
}
function grafica(D) {
  if (D.length < 2) return '<div class="empty">Sin datos en este periodo.</div>';
  const an = innerWidth < 760 ? 380 : 900, al = 200, mx = Math.max(...D.map((d) => d[1]), 4), tope = Math.ceil(mx / 4) * 4, X = (i) => 48 + (i * (an - 62)) / (D.length - 1), Y = (v) => al - 26 - (v / tope) * (al - 42);
  const cada = Math.ceil(D.length / (an < 500 ? 4 : 7)), f = (d) => H.fecha(d).slice(0, 5);
  return `<svg class="gw-svg" viewBox="0 0 ${an} ${al}" role="img" aria-label="Personas por día. Máximo ${H.nf(mx)}.">
    ${[0, tope / 2, tope].map((v) => `<line x1="48" x2="${an - 14}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="42" y="${Y(v) + 4}" text-anchor="end">${H.nf(v)}</text>`).join('')}
    <polyline fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" points="${D.map((d, i) => X(i) + ',' + Y(d[1])).join(' ')}"/>
    ${D.map((d, i) => `<circle cx="${X(i)}" cy="${Y(d[1])}" r="${D.length > 60 ? 5 : 8}" fill="transparent"><title>${esc(H.fecha(d[0]))}: ${H.nf(d[1])} personas, ${H.nf(d[2])} páginas vistas</title></circle>${i % cada === 0 ? `<text x="${X(i)}" y="${al - 6}" text-anchor="middle">${f(d[0])}</text>` : ''}`).join('')}</svg>`;
}
const tabla = (cab, filas) => `<div class="gr-wrap"><table class="gr-t"><thead><tr>${cab.map((t, i) => `<th${i ? '' : ' class="l"'}>${t}</th>`).join('')}</tr></thead><tbody>${filas.join('')}</tbody></table></div>`;

export async function vWeb(h, P) {
  H = h; C = h.C; css();
  const refrescar = !!P.webYa; P.webYa = false;
  const R = await H.fn('panel', { sitio: P.webSitio || null, dias: +P.webDias || 28, refrescar }, 'web-metricas');
  const s = R.sitios.find((x) => x.id === R.sitio), adm = H.isAdmin();
  if (!s) return '<div class="card"><div class="empty">Todavía no hay ninguna web dada de alta.</div></div>';
  if (!R.conexion) return `<div class="card gw"><h3>Conecta Google Analytics</h3><p>Falta dar permiso para leer las visitas de ${esc(s.dominio)}. Silaquia solo podrá leer Analytics y Search Console, sin cambiar nada.</p>
    ${adm ? '<button class="btn primary" data-gw="conectar">Conectar cuenta de Google</button><p class="sub">Usa la cuenta con la que entras en Google Analytics y deja marcadas las dos casillas de permiso.</p>' : '<p class="sub">Lo tiene que conectar un administrador.</p>'}</div>`;
  const op = (l, v) => l.map(([k, t]) => `<option value="${k}" ${+k === +v ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const cab = `<div class="gr-f">${R.sitios.length > 1 ? `<label>Web<select class="input" data-grd="webSitio">${op(R.sitios.map((x) => [x.id, x.nombre]), R.sitio)}</select></label>` : ''}
      <label>Periodo<select class="input" data-grd="webDias">${op(PER, R.dias)}</select></label><button class="btn sm" data-gw="ya">Actualizar</button>
      <span style="flex:1"></span><a href="https://${esc(s.dominio)}" target="_blank" rel="noopener">Ver la web ↗</a><a href="https://analytics.google.com/analytics/web/#/p${esc(s.propiedad)}/reports/reportinghub" target="_blank" rel="noopener">Abrir Google Analytics ↗</a></div>
    ${R.aviso ? `<div class="gr-note">${esc(R.aviso)}${R.datos ? ` Estos datos son del ${esc(cuando(R.leido_at))}.` : ''}${adm && R.conexion.error ? ' <button class="btn sm" data-gw="conectar">Volver a conectar</button>' : ''}</div>` : ''}`;
  const pie = `<p class="sub">${R.leido_at ? `Leído de Google el ${esc(cuando(R.leido_at))}. ` : ''}Desde el 23/12/2026 solo cuentan las personas que aceptan las cookies.${adm ? ` Cuenta conectada: ${esc(R.conexion.email)}. <a href="#" data-gw="desconectar">Desconectar</a>` : ''}</p>`;
  const D = R.datos;
  if (!D) return `<div class="gw">${cab}${pie}</div>`;
  const T = D.total, A = D.antes, k = (t, v, x) => `<div><div class="t">${t}</div><div class="v">${v}</div><div class="s">${x}</div></div>`, B = D.busquedas;
  return `<div class="gw">${cab}
    <div class="gr-k">${k('Personas', H.nf(T.personas), cambio(T.personas, A?.personas))}${k('Visitas', H.nf(T.visitas), cambio(T.visitas, A?.visitas))}${k('Páginas vistas', H.nf(T.paginas), cambio(T.paginas, A?.paginas))}
      ${k('Entran en cita previa', H.nf(D.cita.personas), T.personas ? H.nf((100 * D.cita.personas) / T.personas) + ' % de las personas' : '—')}${k('Tiempo por visita', min(T.segundos), A ? 'antes ' + min(A.segundos) : '')}</div>
    <div class="card" style="margin:0"><h3>Personas por día</h3>${grafica(D.dias)}</div>
    <div class="card" style="margin:8px 0 0"><h3>Por salón</h3><p class="sub">${D.mide_clics ? '«Van a reservar» son las veces que alguien pulsa el enlace a la página de citas de ese salón.' : 'Analytics no ha registrado clics hacia las páginas de citas en este periodo.'}</p>
      ${tabla(['Salón', 'Van a reservar', 'Personas', 'Páginas vistas'], D.salones.slice().sort((a, b) => b.vistas - a.vistas).map((x) => `<tr><td class="l"><a href="https://${esc(s.dominio + x.ruta)}" target="_blank" rel="noopener">${esc(x.nombre)}</a></td><td data-v="${x.reservas ?? ''}">${D.mide_clics && x.reservas != null ? H.nf(x.reservas) : '—'}</td><td data-v="${x.personas}">${H.nf(x.personas)}</td><td data-v="${x.vistas}">${H.nf(x.vistas)}</td></tr>`))}</div>
    <div class="gw-two"><div class="card"><h3>Desde dónde llegan</h3>${barras(D.canales, CANAL)}</div><div class="card"><h3>Con qué entran</h3>${barras(D.dispositivos, DISP)}</div></div>
    <div class="gw-two"><div class="card"><h3>Páginas más vistas</h3>${tabla(['Página', 'Vistas', 'Personas'], D.paginas.map(([r, v, p]) => `<tr><td class="l">${esc(nombre(r))}</td><td data-v="${v}">${H.nf(v)}</td><td data-v="${p}">${H.nf(p)}</td></tr>`))}</div>
      <div class="card"><h3>Qué buscan en Google</h3>${B ? (B.consultas.length ? `<p class="sub">La web ha salido ${H.nf(B.total.veces)} veces en Google y ha recibido ${H.nf(B.total.clics)} clics. El puesto 1 es el primer resultado.</p>${tabla(['Búsqueda', 'Clics', 'Veces que sale', 'Puesto'], B.consultas.map((x) => `<tr><td class="l">${esc(x.texto)}</td><td data-v="${x.clics}">${H.nf(x.clics)}</td><td data-v="${x.veces}">${H.nf(x.veces)}</td><td data-v="${x.puesto}">${H.nf(x.puesto, 1)}</td></tr>`))}` : '<div class="empty">Google aún no tiene datos de búsquedas de esta web.</div>') : `<div class="empty">${D.busquedas_error ? 'No se han podido leer las búsquedas de Google.' : 'La cuenta conectada no tiene esta web en Search Console.'}</div>`}</div></div>
    <div class="gw-two"><div class="card"><h3>Ciudades</h3>${barras(D.ciudades)}</div><div class="card"><h3>Webs y campañas de origen</h3>${barras(D.origenes)}</div></div>
    ${pie}</div>`;
}

export function bindWeb(el, again, P) {
  el.querySelectorAll('[data-gw]').forEach((b) => b.onclick = async (e) => {
    e.preventDefault();
    const op = b.dataset.gw;
    if (op === 'ya') { P.webYa = true; b.disabled = true; return again(); }
    if (op === 'desconectar' && !(await C.confirmBox('Desconectar Google Analytics', 'Silaquia deja de leer las visitas de la web. Puedes volver a conectarla cuando quieras.'))) return;
    b.disabled = true;
    try { const r = await H.fn(op, {}, 'web-metricas'); if (op === 'conectar') location.href = r.url; else { C.toast('Cuenta desconectada'); again(); } } catch (er) { C.err(er); b.disabled = false; }
  });
}
