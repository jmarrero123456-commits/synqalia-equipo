/* Synqalia · Compras · Objetivos por trimestre y franquiciado (solo administrador)
   Propuesta = lo comprado en el mismo trimestre del año anterior, con el crecimiento que se elija. Hasta que el
   administrador la aprueba no hay objetivo y, por tanto, no hay alarma en el Resumen de Franquicias. */

import * as FB from './franq-buscar.js?v=1';

let C;
const esc = (s) => C.esc(s);
const NF = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' });
const eur = (n) => NF.format(Math.round(+n || 0)) + ' €';
const PROV = { central: 'Central de compras', loreal: "L'Oréal", wella: 'Wella', ghd: 'GHD' };
export const MARCAS = { loreal: { lp: "L'Oréal Professionnel", k: 'Kérastase', rk: 'Redken', su: 'Shu Uemura', cw: 'Color Wow' } };
// Un objetivo solo cuenta (alarmas y extra del Club 100) cuando está aprobado
const PASO = { propuesto: 'Propuesto', enviado: 'Enviado al franquiciado', aceptado: 'Aceptado por el franquiciado', aprobado: 'Aprobado' };
const MIN = 1500;   // compra por trimestre a partir de la que se propone objetivo
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const trimTxt = (a, t) => `${t}.${t === 1 || t === 3 ? 'er' : 'º'} trimestre de ${a}`;
const leeNum = (v) => { const n = +String(v).replace(/[€\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); return isFinite(n) && n >= 0 ? n : null; };
const propuesta = (base, g) => Math.round(base * (1 + g / 100) / 10) * 10;

/* Abre la pantalla dentro de Compras. que = { prov, anio, trim } o null (la última elegida). */
export function abrirObjetivos(ctx, sid, que) {
  Object.assign(ctx.S.cobF ||= {}, que || {}); ctx.S.cobAbre = true;
  if (location.hash === '#compras-' + sid) ctx.renderMain(); else location.hash = 'compras-' + sid;
}

export async function renderObjetivos(el, sid, ctx, volver) {
  if (el.contains(document.activeElement) && document.activeElement.matches('[data-c]')) return;   // no repintar mientras se escribe un importe
  C = ctx;
  const F = (C.S.cobF ||= {}); const hoy = new Date();
  F.prov ||= 'central'; F.g ??= 0; F.anio ||= hoy.getFullYear(); F.trim ||= Math.floor(hoy.getMonth() / 3) + 1; F.q ||= ''; F.como ||= 'aprobado'; if (!MARCAS[F.prov]?.[F.marca]) F.marca = '';
  const cabecera = (sub, der = '') => C.headHtml('Objetivos por trimestre', sub, der);
  el.innerHTML = `<div class="page">${cabecera('Cargando…')}</div>`;
  const clave = F.prov + F.marca + F.anio + F.trim;
  const { data: D, error } = await C.sb.rpc('compras_trimestre', { p_prov: F.prov, p_anio: F.anio, p_trim: F.trim, p_marca: F.marca });
  if (C.S.view?.kind !== 'compras' || C.S.view.id !== sid || clave !== F.prov + F.marca + F.anio + F.trim) return;
  if (error) { el.innerHTML = `<div class="page">${cabecera('')}<div class="card"><h3>No se han podido abrir los objetivos</h3><p class="sub">${esc(error.message)}</p><button class="btn" id="co-v">Volver a Compras</button></div></div>`; el.querySelector('#co-v').onclick = volver; C.bindMenu?.(el); return; }

  const actual = hoy.getFullYear() * 4 + Math.floor(hoy.getMonth() / 3); const elegido = F.anio * 4 + F.trim - 1;
  const trims = [...new Set([...Array.from({ length: 7 }, (_, i) => actual + 2 - i), elegido])].sort((a, z) => z - a).map((i) => [i, trimTxt(Math.floor(i / 4), (i % 4) + 1)]);
  const mesesT = [0, 1, 2].map((i) => (F.trim - 1) * 3 + i);
  const falta = (lista, anio) => mesesT.filter((m) => !lista.some((x) => x.slice(0, 7) === `${anio}-${String(m + 1).padStart(2, '0')}`)).map((m) => `${MES[m]} ${anio}`);
  const faltaBase = falta(D.meses_base, F.anio - 1); const faltaMes = falta(D.meses, F.anio);
  const cerrado = elegido < actual;
  const sel = (id, t, v, ops) => `<label class="rl-f"><span>${t}</span><select class="input" id="${id}">${ops.map(([k, x]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
  const pill = (c, t) => `<span class="fr-p2 ${c}">${t}</span>`;

  const guardar = async (filas) => {
    const { error: e } = await C.sb.rpc('compras_objetivos_guardar', { p_prov: F.prov, p_anio: F.anio, p_trim: F.trim, p_filas: filas, p_marca: F.marca });
    if (e) { C.err(e); return false; }
    for (const f of filas) { const r = D.filas.find((x) => x.clave === f.clave); if (r) { r.objetivo = f.importe > 0 ? f.importe : null; r.estado = r.objetivo ? f.estado : null; } }
    return true;
  };
  // Persona, empresa y titular de los salones de cada franquiciado, para el buscador. Llega por detrás: la pantalla no espera.
  const nomFr = new Map();
  Promise.all([C.sb.rpc('franq_resumen'), FB.nombres(C, C.S.me?.company_id || 'provalliance')]).then(([{ data: R }, fq]) => {
    for (const l of R?.locales || []) nomFr.set(l.clave, [nomFr.get(l.clave), l.nombre, l.franq, fq.get(l.id)].filter(Boolean).join(' '));
    const i = el.querySelector('#co-q'); if (F.q && i && !el.querySelector('[data-c]:focus, [data-e]:focus')) { const f = document.activeElement === i; draw(); if (f) { const q = el.querySelector('#co-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
  }).catch(() => {});
  const draw = () => {
    const lista = D.filas.filter((r) => FB.casa(F.q, [r.nombre, nomFr.get(r.clave)]));
    const pend = faltaBase.length ? [] : D.filas.filter((r) => r.objetivo == null && +r.base >= MIN);
    const aprob = D.filas.filter((r) => r.objetivo != null && r.estado === 'aprobado'); const acep = D.filas.filter((r) => r.objetivo != null && r.estado === 'aceptado' && !r.acuerdo);
    const marca = MARCAS[F.prov]?.[F.marca]; const proponer = F.como === 'propuesto';
    const estado = (r) => {
      if (r.objetivo != null) {
        const e = r.acuerdo ? pill('ok', 'Pactado en un acuerdo') : `<select class="input co-e" aria-label="Estado del objetivo de ${esc(r.nombre)}" data-e="${esc(r.clave)}">${Object.entries(PASO).map(([k, t]) => `<option value="${k}" ${k === r.estado ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
        if (r.estado !== 'aprobado' || F.marca || !cerrado || faltaMes.length) return e;
        const p = r.actual / r.objetivo; return e + ' ' + (p < 0.7 ? pill('bad', 'Alarma roja') : p < 0.85 ? pill('warn', 'Aviso naranja') : '');
      }
      if (faltaBase.length) return pill('', 'Sin propuesta');
      if (+r.base >= MIN) return pill('warn', 'Por aprobar');
      return pill('', 'Sin alarma') + `<small>${+r.base > 0 ? `compró menos de ${eur(MIN)} en el trimestre` : `sin compras en ese trimestre de ${F.anio - 1}`}</small>`;
    };
    el.innerHTML = `<div class="page">${cabecera(`${esc(marca || PROV[F.prov])} · ${trimTxt(F.anio, F.trim)} · ${aprob.length} aprobados`, `<button class="btn" id="co-v">← Volver a Compras</button>${acep.length ? `<button class="btn primary" id="co-ac">${acep.length === 1 ? 'Aprobar el aceptado' : `Aprobar los ${acep.length} aceptados`}</button>` : ''}${pend.length ? `<button class="btn ${acep.length ? '' : 'primary'}" id="co-ok">${proponer ? `Guardar los ${pend.length} como propuestos` : `Aprobar los ${pend.length} por aprobar`}</button>` : ''}`)}
      <style>.fr-p2{display:inline-block;margin:1px 4px 1px 0;padding:1px 8px;border-radius:999px;font-size:12.5px;font-weight:600;background:var(--soft);color:var(--muted);white-space:nowrap}.fr-p2.ok{background:color-mix(in srgb,var(--ok) 13%,var(--panel));color:var(--ok)}.fr-p2.warn{background:color-mix(in srgb,var(--warn) 14%,var(--panel));color:color-mix(in srgb,var(--warn) 82%,var(--ink))}.fr-p2.bad{background:color-mix(in srgb,var(--bad) 12%,var(--panel));color:var(--bad)}.co-t small{display:block;color:var(--muted);font-size:12px}.co-t .input{width:120px;text-align:right}.co-t .co-e{width:230px;text-align:left}</style>
      <div class="rl-bar"><label class="rl-f rl-q"><span>Buscar</span><input class="input" id="co-q" placeholder="Franquiciado, empresa o salón" value="${esc(F.q)}"></label>${sel('co-p', 'Proveedor', F.prov, Object.entries(PROV))}${MARCAS[F.prov] ? sel('co-m', 'Marca', F.marca, [['', 'Todas juntas'], ...Object.entries(MARCAS[F.prov])]) : ''}${sel('co-t', 'Trimestre', elegido, trims)}${sel('co-g', 'Crecimiento', F.g, [[0, 'Igual que el año anterior'], [3, '+3 %'], [5, '+5 %'], [10, '+10 %']])}${sel('co-c', 'Al guardar', F.como, [['aprobado', 'Queda aprobado'], ['propuesto', 'Queda propuesto, para alinearlo']])}</div>
      <p class="sub" style="margin:0 0 8px">Se propone lo comprado en el mismo trimestre de ${F.anio - 1}. Solo cuentan los aprobados. ${marca ? `Los objetivos por marca sirven para el extra del Club 100; las alarmas del Resumen usan el objetivo de ${esc(PROV[F.prov])} con todas las marcas juntas. ` : ''}Si borras un importe, ese franquiciado deja de tener objetivo.</p>
      ${faltaBase.length && D.filas.length ? `<div class="rl-aviso">Falta por cargar ${esc(faltaBase.join(', '))}: la propuesta se quedaría corta, así que no se propone nada. Puedes escribir los objetivos a mano.</div>` : ''}
      ${cerrado && !faltaMes.length && !F.marca ? '<div class="rl-aviso">Este trimestre ya está cerrado y cargado: al aprobar, las alarmas salen en el Resumen si es el último trimestre completo de este proveedor.</div>' : cerrado && faltaMes.length && D.filas.length ? `<div class="rl-aviso">Falta por cargar ${esc(faltaMes.join(', '))}: hasta entonces este trimestre no da alarmas.</div>` : ''}
      <div class="lc-wrap"><table class="lc-t co-t"><thead><tr><th>Franquiciado</th><th class="n">${F.trim}T ${F.anio - 1}</th><th class="n">Objetivo ${F.trim}T ${F.anio}</th><th class="n">Comprado</th><th class="n">Cumple</th><th>Estado</th></tr></thead><tbody>
      ${lista.map((r) => { const prop = !faltaBase.length && +r.base >= MIN ? propuesta(+r.base, F.g) : null;
        return `<tr><td><b>${esc(r.nombre)}</b><small>${r.salones} ${r.salones === 1 ? 'salón' : 'salones'}</small></td><td class="n">${+r.base ? eur(r.base) : '—'}</td><td class="n" data-v="${r.objetivo ?? prop ?? 0}"><input class="input" inputmode="decimal" aria-label="Objetivo de ${esc(r.nombre)}" data-c="${esc(r.clave)}" value="${r.objetivo != null ? NF.format(r.objetivo) : ''}" placeholder="${prop ? NF.format(prop) : '—'}"${r.acuerdo ? ' disabled title="Pactado en un acuerdo"' : ''}></td><td class="n">${+r.actual ? eur(r.actual) : '—'}</td><td class="n">${r.objetivo && D.meses.length ? Math.round(100 * r.actual / r.objetivo) + ' %' : '—'}</td><td>${estado(r)}</td></tr>`; }).join('') || `<tr><td colspan="6"><div class="empty">${D.filas.length ? 'Ningún franquiciado con ese nombre.' : 'No hay compras de este proveedor en ese trimestre ni en el del año anterior.'}</div></td></tr>`}
      </tbody></table></div></div>`;
    const S = (s) => el.querySelector(s); const otra = () => renderObjetivos(el, sid, C, volver);
    C.bindMenu?.(el);
    S('#co-v').onclick = volver;
    S('#co-p').onchange = (e) => { F.prov = e.target.value; otra(); };
    const mk = S('#co-m'); if (mk) mk.onchange = (e) => { F.marca = e.target.value; otra(); };
    S('#co-c').onchange = (e) => { F.como = e.target.value; draw(); };
    S('#co-t').onchange = (e) => { F.anio = Math.floor(e.target.value / 4); F.trim = (e.target.value % 4) + 1; otra(); };
    S('#co-g').onchange = (e) => { F.g = +e.target.value; draw(); };
    S('#co-q').oninput = (e) => { F.q = e.target.value; clearTimeout(F._t); F._t = setTimeout(() => { if (!el.querySelector('#co-q')) return; draw(); const q = S('#co-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 220); };
    const ok = S('#co-ok'); if (ok) ok.onclick = async () => {
      const filas = pend.map((r) => ({ clave: r.clave, nombre: r.nombre, importe: propuesta(+r.base, F.g), estado: F.como }));
      if (!(await C.confirmBox(`¿${proponer ? 'Guardar como propuestos' : 'Aprobar'} ${filas.length} objetivos?`, `${marca || PROV[F.prov]}, ${trimTxt(F.anio, F.trim)}: ${eur(filas.reduce((t, f) => t + f.importe, 0))} en total. Después puedes cambiar cualquiera a mano.`))) return;
      ok.disabled = true; if (await guardar(filas)) C.toast(proponer ? 'Objetivos propuestos' : 'Objetivos aprobados'); draw();
    };
    const ac = S('#co-ac'); if (ac) ac.onclick = async () => { ac.disabled = true; if (await guardar(acep.map((r) => ({ clave: r.clave, nombre: r.nombre, importe: +r.objetivo, estado: 'aprobado' })))) C.toast('Objetivos aprobados'); draw(); };
    el.querySelectorAll('[data-e]').forEach((i) => i.onchange = async () => { const r = D.filas.find((x) => x.clave === i.dataset.e); if (await guardar([{ clave: r.clave, nombre: r.nombre, importe: +r.objetivo, estado: i.value }])) C.toast(PASO[i.value]); draw(); });
    el.querySelectorAll('[data-c]').forEach((i) => i.onchange = async () => {
      i.blur();
      const r = D.filas.find((x) => x.clave === i.dataset.c); const v = i.value.trim() ? leeNum(i.value) : 0;
      if (v == null) { C.toast('Escribe un importe, por ejemplo 12.500'); i.value = r.objetivo != null ? NF.format(r.objetivo) : ''; return; }
      const estado = r.objetivo != null && r.estado !== 'aprobado' ? r.estado : F.como;   // al corregir el importe no se salta pasos
      if (await guardar([{ clave: r.clave, nombre: r.nombre, importe: v, estado }])) C.toast(v ? `${PASO[estado]}: ${eur(v)}` : 'Objetivo quitado');
      draw();
    });
  };
  draw();
}
