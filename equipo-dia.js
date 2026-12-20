/* Synqalia · Dashboard de salones › pestaña «Día a día» (20/12/2026, pedido por Jaime).
   - Cierre del día: lo estimado según reservas frente a lo que de verdad se cobró, por red, área manager, salón y estilista,
     con ranking de quién cierra por encima de lo estimado. Fuente: tabla «Turnos de staff» del correo diario de Maxneo
     (equipo_turno_dia, la carga equipo_cargar_pendientes() en el servidor).
   - Previsión: agenda de mañana y de los próximos 7 días (equipo_reserva_dia, foto del último correo), en reservas,
     horas reservadas y € previstos = minutos reservados × € por minuto reservado que ese salón cobró de verdad los últimos 14 días.
   RLS: admin todo; cada área manager solo sus locales. Importes con IVA, como el resto del Dashboard. */

const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

function css() {
  if (document.getElementById('dia-css')) return;
  const s = document.createElement('style'); s.id = 'dia-css';
  s.textContent = `
  .dia-grid { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:12px 16px; align-items:start; } @media (max-width:1100px) { .dia-grid { grid-template-columns:minmax(0,1fr); } }
  .dia-sel { display:inline-flex; gap:2px; align-items:baseline; font-size:14px; } .dia-sel button { font:inherit; background:none; border:0; border-bottom:2px solid transparent; padding:2px 4px; color:var(--muted); cursor:pointer; } .dia-sel button.on { color:inherit; font-weight:700; border-bottom-color:currentColor; }
  table.eq-t tr.dia-tot td { font-weight:800; border-top:2px solid var(--line); }
  #eq-dia .eq-wrap { width:fit-content; max-width:100%; } #eq-dia .dia-grid .eq-wrap { width:auto; }
  #eq-dia table.eq-t { width:auto; min-width:640px; } #eq-dia .dia-grid table.eq-t { min-width:0; width:100%; }
  .dia-vac { color:var(--muted); padding:18px 4px; }`;
  document.head.appendChild(s);
}

const iso = (d) => d.toLocaleDateString('sv-SE');
const fTxt = (f) => { const d = new Date(f + 'T12:00:00'); return `${DIAS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`; };

async function todo(q) { const out = []; for (let f = 0; ; f += 1000) { const { data, error } = await q().range(f, f + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) break; } return out; }

export async function render(box, x) {
  const { C, D, F, S, nf, eur, esc, cls } = x; css();
  F.dia ||= { fecha: '', nivel: 'salon', salon: '' };
  const ids = S.map((s) => s.id); const byId = new Map(S.map((s) => [s.id, s]));
  box.innerHTML = '<p class="dia-vac">Cargando…</p>';
  const hoy = new Date(); const desde = new Date(hoy); desde.setDate(desde.getDate() - 45);
  let T = [], R = [];
  try {
    [T, R] = await Promise.all([
      todo(() => C.sb.from('equipo_turno_dia').select('fecha,salon,staff,mx_shop,min_turno,min_reservados,estimado,final').gte('fecha', iso(desde)).in('mx_shop', ids).order('fecha')),
      todo(() => C.sb.from('equipo_reserva_dia').select('foto,fecha,salon,staff,mx_shop,reservas,minutos,online,canceladas').gte('foto', iso(new Date(hoy.getTime() - 3 * 864e5))).in('mx_shop', ids).order('foto')),
    ]);
  } catch (e) { box.innerHTML = `<p class="dia-vac">No se pudo leer el día a día: ${esc(e.message || String(e))}</p>`; return; }
  const fechas = [...new Set(T.map((r) => r.fecha))].sort();
  if (!fechas.includes(F.dia.fecha)) F.dia.fecha = fechas[fechas.length - 1] || '';
  const fecha = F.dia.fecha;

  // ---------- cierre del día ----------
  const suma = (rows) => rows.reduce((a, r) => { a.e += +r.estimado || 0; a.f += +r.final || 0; a.mt += +r.min_turno || 0; a.mr += +r.min_reservados || 0; return a; }, { e: 0, f: 0, mt: 0, mr: 0 });
  const delDia = T.filter((r) => r.fecha === fecha && (!F.dia.salon || r.mx_shop === F.dia.salon));
  const pct = (a, b) => (b ? (a / b - 1) * 100 : null);
  const dTxt = (a, b) => { const p = pct(a, b); return p == null ? '—' : `<span class="${cls(a, b)}">${p >= 0 ? '↑' : '↓'} ${nf(Math.abs(p), 1)} %</span>`; };
  const occ = (a) => (a.mt ? nf(a.mr / a.mt * 100, 1) + ' %' : '—');
  const fila = (l, c, a, attr = '') => `<tr ${attr}><td class="l"><b>${esc(l)}</b>${c ? `<span class="c">${esc(c)}</span>` : ''}</td><td>${eur(a.e)}</td><td>${eur(a.f)}</td><td class="${a.f >= a.e ? 'eq-ok' : 'eq-bad'}">${a.f - a.e >= 0 ? '+' : '−'}${eur(Math.abs(a.f - a.e))}</td><td>${dTxt(a.f, a.e)}</td><td>${occ(a)}</td></tr>`;
  const head = (h) => `<thead><tr><th class="l">${h}</th><th>Estimado</th><th>Cierre real</th><th>Diferencia</th><th>Real vs estimado</th><th>Ocupación</th></tr></thead>`;
  const red = suma(delDia);
  const grupos = (key) => { const m = new Map(); for (const r of delDia) { const s = byId.get(r.mx_shop); const k2 = key(r, s); if (!m.has(k2)) m.set(k2, []); m.get(k2).push(r); } return [...m].map(([k2, rows]) => ({ k: k2, a: suma(rows) })).filter((g) => g.a.e || g.a.f); };
  const orden = (list) => list.sort((p, q) => (pct(q.a.f, q.a.e) ?? -1e9) - (pct(p.a.f, p.a.e) ?? -1e9));
  let cierre;
  if (!fecha) cierre = '<p class="dia-vac">Todavía no ha llegado ningún correo diario de Maxneo con turnos. El primero se carga en cuanto el servidor lo procese.</p>';
  else {
    const selF = `<span class="dia-sel">${fechas.slice(-7).map((f) => `<button data-f="${f}" class="${f === fecha ? 'on' : ''}">${fTxt(f)}</button>`).join('')}</span>`;
    const kp = `<div class="eq-k"><div><div class="t">Estimado según reservas</div><div class="v">${eur(red.e)}</div><div class="s">${fTxt(fecha)}</div></div><div><div class="t">Cierre real</div><div class="v">${eur(red.f)}</div><div class="s">${dTxt(red.f, red.e)} vs estimado</div></div><div><div class="t">Diferencia</div><div class="v ${red.f >= red.e ? 'eq-ok' : 'eq-bad'}">${red.f - red.e >= 0 ? '+' : '−'}${eur(Math.abs(red.f - red.e))}</div><div class="s">lo cobrado de más o de menos</div></div><div><div class="t">Ocupación</div><div class="v">${occ(red)}</div><div class="s">${nf(red.mr / 60, 0)} h reservadas de ${nf(red.mt / 60, 0)} h</div></div></div>`;
    let tablas = '';
    if (F.dia.salon) {
      const s0 = byId.get(F.dia.salon);
      const st = orden([...new Map(delDia.filter((r) => r.mx_shop === F.dia.salon).map((r) => [r.staff || 'Sin estilista', suma(delDia.filter((z) => z.mx_shop === F.dia.salon && (z.staff || 'Sin estilista') === (r.staff || 'Sin estilista')))]))].map(([k2, a]) => ({ k: k2, a })));
      tablas = `<p><button class="btn" id="dia-volver">‹ Volver</button></p><h3>${esc(s0?.n || F.dia.salon)} · por estilista</h3><div class="eq-wrap"><table class="eq-t">${head('Estilista')}<tbody>${st.map((g) => fila(g.k, '', g.a)).join('')}</tbody></table></div>`;
    } else {
      const porAm = !F.am && S.some((s) => s.am) ? orden(grupos((r, s) => s?.am || 'Sin área manager')) : [];
      const porSalon = orden(grupos((r) => r.mx_shop));
      tablas = (porAm.length > 1 ? `<h3>Por área manager <span class="sub">· de más a menos por encima de lo estimado</span></h3><div class="eq-wrap"><table class="eq-t">${head('Área manager')}<tbody>${porAm.map((g) => fila(g.k, '', g.a, `data-am="${esc(g.k)}" tabindex="0"`)).join('')}${fila('Total', '', red, 'class="dia-tot"')}</tbody></table></div>` : '')
        + `<h3>Ranking de salones <span class="sub">· pulsa uno para ver a sus estilistas</span></h3><div class="eq-wrap"><table class="eq-t">${head('Salón')}<tbody>${porSalon.map((g, i) => { const s = byId.get(g.k); return fila(`${i + 1}. ${s?.n || g.k}`, [s?.marca, s?.am].filter(Boolean).join(' · '), g.a, `data-s="${esc(g.k)}" tabindex="0"`); }).join('')}${fila('Total', '', red, 'class="dia-tot"')}</tbody></table></div>`;
    }
    cierre = `<div class="card"><h3>Cierre del día ${selF}</h3>${kp}${tablas}<p class="sub">«Estimado» es lo que valían las reservas de cada estilista según Maxneo; «Cierre real», lo cobrado tras descuentos. Ordenado de quien más supera lo estimado a quien menos.</p></div>`;
  }

  // ---------- previsión ----------
  const foto = R.reduce((m, r) => (r.foto > m ? r.foto : m), '');
  const Rf = R.filter((r) => r.foto === foto && r.fecha > foto && (!F.dia.salon || r.mx_shop === F.dia.salon));
  // € por minuto reservado de cada salón (últimos 14 días con cierre); si no hay, el de la red.
  const ult = fechas.slice(-14); const em = new Map(); let rf = 0, rm = 0;
  for (const r of T) if (ult.includes(r.fecha)) { const z = em.get(r.mx_shop) || { f: 0, m: 0 }; z.f += +r.final || 0; z.m += +r.min_reservados || 0; em.set(r.mx_shop, z); rf += +r.final || 0; rm += +r.min_reservados || 0; }
  const emRed = rm ? rf / rm : null; const eMin = (id) => { const z = em.get(id); return z && z.m > 600 ? z.f / z.m : emRed; };
  const prev = (rows) => rows.reduce((a, r) => { a.n += +r.reservas || 0; a.m += +r.minutos || 0; a.on += +r.online || 0; a.c += +r.canceladas || 0; const e = eMin(r.mx_shop); if (e != null) a.e += (+r.minutos || 0) * e; return a; }, { n: 0, m: 0, on: 0, c: 0, e: 0 });
  let prevH;
  if (!foto || !Rf.length) prevH = '<p class="dia-vac">Sin agenda de los próximos días todavía: llega con el correo diario de Maxneo.</p>';
  else {
    const dias = [...new Set(Rf.map((r) => r.fecha))].sort();
    const manana = dias[0];
    const porDia = dias.map((f) => ({ f, a: prev(Rf.filter((r) => r.fecha === f)) }));
    const tot = prev(Rf);
    const tDia = `<div class="eq-wrap"><table class="eq-t"><thead><tr><th class="l">Día</th><th>Reservas</th><th>Horas reservadas</th><th>Online</th><th>Canceladas</th><th>€ previstos</th></tr></thead><tbody>${porDia.map(({ f, a }) => `<tr><td class="l"><b>${fTxt(f)}</b></td><td>${nf(a.n)}</td><td>${nf(a.m / 60, 0)} h</td><td>${a.n ? nf(a.on / a.n * 100, 0) + ' %' : '—'}</td><td>${nf(a.c)}</td><td>${emRed ? eur(a.e) : '—'}</td></tr>`).join('')}<tr class="dia-tot"><td class="l">7 días</td><td>${nf(tot.n)}</td><td>${nf(tot.m / 60, 0)} h</td><td>${tot.n ? nf(tot.on / tot.n * 100, 0) + ' %' : '—'}</td><td>${nf(tot.c)}</td><td>${emRed ? eur(tot.e) : '—'}</td></tr></tbody></table></div>`;
    const sal = [...new Set(Rf.map((r) => r.mx_shop))].map((id) => ({ id, m: prev(Rf.filter((r) => r.mx_shop === id && r.fecha === manana)), s: prev(Rf.filter((r) => r.mx_shop === id)) })).sort((p, q) => q.m.e - p.m.e);
    const tSal = `<div class="eq-wrap"><table class="eq-t"><thead><tr><th class="l">Salón</th><th>Reservas mañana</th><th>Horas mañana</th><th>€ mañana</th><th>€ 7 días</th></tr></thead><tbody>${sal.map((z) => { const s = byId.get(z.id); return `<tr><td class="l"><b>${esc(s?.n || z.id)}</b><span class="c">${esc(s?.am || '')}</span></td><td>${nf(z.m.n)}</td><td>${nf(z.m.m / 60, 1)} h</td><td>${emRed ? eur(z.m.e) : '—'}</td><td>${emRed ? eur(z.s.e) : '—'}</td></tr>`; }).join('')}</tbody></table></div>`;
    prevH = `<div class="dia-grid"><div><h3>Próximos 7 días</h3>${tDia}</div><div><h3>Mañana, ${fTxt(manana)}, por salón</h3>${tSal}</div></div><p class="sub">Agenda vista el ${fTxt(foto)} al cierre. € previstos = horas reservadas × lo que cada salón cobró de verdad por hora reservada en los últimos 14 días${emRed ? ` (red: ${eur(emRed * 60)} por hora)` : ''}. Las reservas que entren después subirán la cifra.</p>`;
  }

  box.innerHTML = `${cierre}<div class="card"><h3>Previsión</h3>${prevH}</div>`;
  box.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { F.dia.fecha = b.dataset.f; render(box, x); }));
  box.querySelectorAll('tr[data-s]').forEach((tr) => tr.addEventListener('click', () => { F.dia.salon = tr.dataset.s; x.ponTag?.(tr.dataset.s); render(box, x); }));
  box.querySelectorAll('tr[data-am]').forEach((tr) => tr.addEventListener('click', () => { x.setAm?.(tr.dataset.am); }));
  box.querySelector('#dia-volver')?.addEventListener('click', () => { F.dia.salon = ''; x.ponTag?.(''); render(box, x); });
}
