/* Synqalia · Red · Deuda de franquiciados: Situación, Evolución, Grupos y planes de pago (23/12/2026)
   - Situación: deuda vencida sin planes de pago, cuánta nació este año y cuánta viene de antes, por área manager y por franquiciado.
   - Evolución: si la deuda ha subido o bajado en el año, corte a corte, por área manager y por franquiciado.
   - Grupos: qué deuda cuenta para el equipo de franquicia y cuál no (Legal, Financiero, quien tiene que pagar él…).
   Los números salen de deuda_situacion(): una fila por salón y grupo, ya filtrada por permisos en el servidor.
   Solo administración mueve deuda de grupo; el servidor lo comprueba y lo deja apuntado. */

import * as FB from './franq-buscar.js?v=1';
import * as RL from './red-lista.js?v=20261224fqc';

let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const isAdmin = () => C.S.me?.role === 'admin';
const eur = (n) => (n == null || n === '' ? '' : new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' }).format(Math.round(+n) || 0));
const fd = (d) => (d ? C.fmtD(String(d).slice(0, 10)) : '');
const pct = (a, b) => (Math.abs(b) > 0.5 ? Math.round((100 * a) / b) + ' %' : '—');
const pl = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const clave = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').trim(); // igual que franq_clave() en la base de datos
const GIRO = 'Giramos nosotros', PAGA = 'Tiene que pagar él', MIXTO = 'Mixto';
const cobroDe = (c) => (!c ? '' : /^SDD/i.test(c) ? GIRO : PAGA); // SDD = recibo domiciliado; TRF transferencia, ANT prepago

export function css() {
  RL.css();
  if (document.getElementById('ds-css')) return;
  const s = document.createElement('style'); s.id = 'ds-css';
  s.textContent = `
  .ds-2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr)); gap:12px; align-items:start; }
  .ds-2 > .card { min-width:0; overflow-x:auto; } .ds-2 .sub, .ds-c .sub { margin:0 0 8px; }
  .page > .rl-tabs, .page > .ds-2 { margin-bottom:0; }
  .rl-kpis.ds-k { grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); }
  .ds-bar { display:flex; height:10px; min-width:90px; border-radius:3px; overflow:hidden; gap:2px; }
  .ds-bar i { display:block; background:#2340d0; } .ds-bar i + i { background:#9db0f5; }
  .ds-pill { display:inline-block; border-radius:999px; padding:2px 9px; font-size:12px; font-weight:600; background:var(--soft); color:var(--muted); white-space:nowrap; }
  .ds-pill.si { background:color-mix(in srgb,var(--ok) 14%,transparent); color:var(--ok); }
  .ds-pill.mes { padding:1px 6px; font-size:11px; }
  .ds-pill.rev { background:color-mix(in srgb,var(--warn) 16%,transparent); color:var(--warn); }
  .ds-pill.plan { background:var(--accent-soft); color:var(--accent); }
  .ds-mov { display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-bottom:10px; }
  .ds-mov .rl-f .input { min-width:150px; } .ds-mov .btn[disabled] { opacity:.5; cursor:default; }
  .ds-ch { display:flex; align-items:flex-end; gap:10px; height:190px; border-bottom:1px solid var(--line); overflow-x:auto; overflow-y:hidden; }
  .ds-ch > div { flex:1 0 46px; max-width:90px; display:flex; flex-direction:column; justify-content:flex-end; align-items:center; gap:2px; height:100%; font-size:12px; }
  .ds-ch b { font-size:12px; white-space:nowrap; } .ds-ch i { display:block; width:28px; }
  .ds-ch .n1 { background:#2340d0; } .ds-ch .n0 { background:#9db0f5; } .ds-ch .nx { background:#9aa3b2; } .ds-ch i:first-of-type { border-radius:4px 4px 0 0; }
  .ds-pie { display:flex; gap:10px; margin:4px 0 8px; } .ds-pie span { flex:1 0 46px; max-width:90px; text-align:center; font-size:12px; color:var(--muted); }
  .ds-ley { display:flex; gap:14px; flex-wrap:wrap; font-size:12px; color:var(--muted); margin-bottom:8px; } .ds-ley i { display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:5px; }
  table.lc-t td.nw { white-space:nowrap; }
  table.lc-t td.ck, table.lc-t th.ck { width:28px; text-align:center; }
  `;
  document.head.appendChild(s);
}

export async function situacion(ctx, corteId) {
  C = ctx || C;
  const { data, error } = await C.sb.rpc('deuda_situacion', { p_corte: corteId });
  if (error) throw error;
  return data;
}

const suma = (l, k) => l.reduce((t, r) => t + (+r[k] || 0), 0);
/* Agrupa filas salón × grupo por la clave que se pida */
function junta(filas, k, de) {
  const m = new Map();
  for (const r of filas) {
    const id = k(r); let a = m.get(id);
    if (!a) m.set(id, a = { id, ...de(r), salones: new Set(), grupos: new Set(), cobros: new Set(), v: 0, g: 0, a: 0, o: 0, nv: 0, p: 0, pv: 0 });
    a.salones.add(r.codigo); a.grupos.add(r.grupo); if (r.cob) a.cobros.add(r.cob);
    for (const x of ['v', 'g', 'o', 'nv', 'p', 'pv']) a[x] += +r[x] || 0;
  }
  for (const a of m.values()) { a.a = a.v - a.g; a.cob = a.cobros.size > 1 ? MIXTO : [...a.cobros][0] || ''; }
  return [...m.values()];
}
const hayAlgo = (r) => ['v', 'nv', 'p'].some((k) => Math.abs(r[k]) > 0.5);

/* El reporte y las fichas no escriben igual el nombre del área manager (con y sin tilde): manda el de las fichas */
function nombresAM(locales) { return new Map(locales.filter((l) => l.responsable).map((l) => [clave(l.responsable), l.responsable.trim()])); }

/* ---------- pestaña Situación ---------- */
export async function pintaSituacion(el, ctx, { cs, all, cab, tabs, abreFranq }) {
  C = ctx; css();
  const F = (C.S.ddSit ||= { corte: null, que: 'cuenta', am: '', cobro: '', q: '', limpio: 'revisar', sel: new Set() });
  if (!cs.some((c) => c.id === F.corte)) F.corte = cs[0]?.id || null;
  const [D, bon] = await Promise.all([situacion(C, F.corte), bonosDe(C)]);
  const AM = nombresAM(all), G = new Map(D.grupos.map((g) => [g.id, g])), hayG = D.anio != null, Y = D.anio;
  const filas = D.filas.map((r) => ({ ...r, am: AM.get(clave(r.am)) || r.am || 'Sin área manager', cob: cobroDe(r.cobro) }));
  const ams = [...new Set(filas.map((r) => r.am))].sort((a, z) => a.localeCompare(z));
  const bonos = await filasBono(bon, F.corte, all), limpios = await salonesLimpios(F.corte, D.fecha, bon, all);
  const vivos = D.grupos.filter((g) => g.activo || filas.some((r) => r.grupo === g.id));
  const nada = '<span class="muted" title="El reporte de este corte no trae la hoja «Deuda generada»">Sin dato</span>';
  const gen = (n) => (hayG ? eur(n) : nada);
  const mueve = isAdmin();
  const vale = (r) => (F.que === 'todo' ? true : F.que === 'cuenta' ? !!G.get(r.grupo)?.cuenta : F.que === 'nocuenta' ? !G.get(r.grupo)?.cuenta : String(r.grupo) === F.que);

  const LO = new Map(all.map((l) => [l.id, l]));
  const draw = () => {
    const base = filas.filter((r) => { const l = LO.get(r.local_id); return (!F.am || r.am === F.am) && FB.casa(F.q, [r.franq, r.salon, r.codigo, r.marca, l?.nombre, l?.dni, l?.franquiciado, l?.fq]); });
    // la forma de cobro se mira en el franquiciado entero: «Mixto» es quien tiene salones de las dos maneras
    const cob = new Map(junta(filas, (r) => r.clave, () => ({})).map((a) => [a.id, a.cob]));
    const B = base.filter((r) => !F.cobro || cob.get(r.clave) === F.cobro);
    const L = B.filter(vale);
    const T = (k) => suma(L, k), v = T('v'), g = T('g');
    const porAM = junta(L, (r) => r.am, (r) => ({ n: r.am })).filter(hayAlgo).sort((a, z) => z.v - a.v);
    const mx = Math.max(1, ...porAM.map((a) => a.v));
    let fr = junta(L, (r) => r.clave + '|' + r.am, (r) => ({ clave: r.clave, n: r.franq, am: r.am })).filter(hayAlgo);
    const gn = (a) => [...a.grupos].map((x) => G.get(x)?.nombre || '').join(', ');
    fr = RL.ordenar(fr, F, (a, k) => (k === 'grupo' ? gn(a) : k === 'sal' ? a.salones.size : a[k]));
    if (!F.sort) fr.sort((a, z) => z.v - a.v);
    const sel = fr.filter((a) => F.sel.has(a.clave));
    const th = (k, t, cls = 'n') => `<th class="${cls}" data-sort="${k}">${t}${RL.flecha(F, k)}</th>`;
    const nCon = new Set(L.filter((r) => r.v > 0.5).map((r) => r.clave)).size;
    el.innerHTML = `<div class="page">${cab(`Corte ${fd(D.fecha)} · deuda sin planes de pago`)}${tabs}
      <div class="rl-bar">
        <label class="rl-f rl-q"><span>Buscar</span><input class="input" id="rl-q" placeholder="Franquiciado, salón o código" value="${esc(F.q)}"></label>
        ${RL.sel(C, 'ds-corte', 'Corte', F.corte, cs.map((c) => [c.id, fd(c.fecha_corte)]))}
        ${RL.sel(C, 'ds-que', 'Qué deuda', F.que, [['cuenta', 'La que cuenta para el equipo'], ['todo', 'Toda la deuda'], ['nocuenta', 'La que no cuenta'], ...vivos.map((x) => [x.id, 'Solo ' + x.nombre])])}
        ${ams.length > 1 ? RL.sel(C, 'ds-am', 'Área manager', F.am, [['', 'Todos'], ...ams.map((a) => [a, a])]) : ''}
        ${RL.sel(C, 'ds-cobro', 'Forma de cobro', F.cobro, [['', 'Todas'], [GIRO, GIRO], [PAGA, PAGA], [MIXTO, MIXTO]])}
      </div>
      <div class="rl-kpis ds-k">
        <div><span>Deuda vencida</span><b class="${v > 0 ? 'bad' : ''}">${eur(v)}</b><small>${pl(nCon, 'franquiciado', 'franquiciados')}${Math.abs(suma(B, 'v') - v) < 1 ? '' : ` · toda la deuda: ${eur(suma(B, 'v'))}`}</small></div>
        <div><span>Nacida en ${Y || 'el año'}</span><b>${gen(g)}</b><small>${hayG ? pct(g, v) + ' de la vencida' : 'falta en el reporte'}</small></div>
        <div><span>Anterior${Y ? ' a ' + Y : ''}</span><b>${gen(v - g)}</b><small>${hayG ? pct(v - g, v) + ' de la vencida' : ''}</small></div>
        <div><span>Más de 180 días</span><b class="${T('o') > 0 ? 'bad' : ''}">${eur(T('o'))}</b><small>${pct(T('o'), v)} de la vencida</small></div>
        <div><span>En plan de pagos, aparte</span><b>${eur(T('p'))}</b><small>${eur(T('pv'))} en cuotas vencidas</small></div>
      </div>
      <div class="ds-2">
        <div class="card"><h3>Por área manager</h3>${hayG ? `<p class="sub">Azul oscuro, nacida en ${Y}. Azul claro, anterior.</p>` : ''}
          <table class="lc-t"><thead><tr><th>Área manager</th><th class="n">Vencida</th>${hayG ? `<th class="n">De ${Y}</th><th class="n">Anterior</th><th></th>` : ''}<th class="n">En plan</th></tr></thead><tbody>
          ${porAM.map((a) => `<tr><td><b>${esc(a.n)}</b></td><td class="n"><b>${eur(a.v)}</b></td>${hayG ? `<td class="n">${eur(a.g)}</td><td class="n">${eur(a.a)}</td><td><span class="ds-bar" aria-hidden="true"><i style="width:${Math.max(0, (100 * a.g) / mx)}%"></i><i style="width:${Math.max(0, (100 * a.a) / mx)}%"></i></span></td>` : ''}<td class="n">${eur(a.p)}</td></tr>`).join('') || '<tr><td colspan="6"><div class="empty">Sin deuda con estos filtros.</div></td></tr>'}
          </tbody></table></div>
        <div class="card"><h3>Grupos de deuda</h3><p class="sub">Cada grupo dice si cuenta o no al valorar al equipo. La deuda no se esconde: aquí están todos.</p>
          <table class="lc-t"><thead><tr><th>Grupo</th><th class="n">Vencida</th>${hayG ? `<th class="n">De ${Y}</th>` : ''}<th class="n">En plan</th><th>Cuenta</th></tr></thead><tbody>
          ${vivos.map((x) => { const l = B.filter((r) => r.grupo === x.id); return `<tr><td><b>${esc(x.nombre)}</b></td><td class="n">${eur(suma(l, 'v'))}</td>${hayG ? `<td class="n">${eur(suma(l, 'g'))}</td>` : ''}<td class="n">${eur(suma(l, 'p'))}</td><td>${cuentaHtml(x)}</td></tr>`; }).join('')}
          </tbody><tfoot><tr><td>Total</td><td class="n">${eur(suma(B, 'v'))}</td>${hayG ? `<td class="n">${eur(suma(B, 'g'))}</td>` : ''}<td class="n">${eur(suma(B, 'p'))}</td><td></td></tr></tfoot></table></div>
      </div>
      <div class="card ds-c"><h3>Por franquiciado</h3><p class="sub">Pulsa uno para ver sus salones.${mueve ? ' Marca varios para moverlos juntos a otro grupo.' : ''}</p>
        ${mueve ? `<div class="ds-mov">${RL.sel(C, 'ds-gr', `Mover los marcados (${sel.length}) a`, '', [['', 'Elige grupo…'], ...D.grupos.filter((x) => x.activo).map((x) => [x.id, x.nombre])], sel.length ? '' : 'disabled')}</div>` : ''}
        <div class="lc-wrap"><table class="lc-t"><thead><tr>${mueve ? '<th class="ck" aria-label="Marcar"></th>' : ''}${th('n', 'Franquiciado', '')}${th('sal', 'Salones')}${th('am', 'Área manager', '')}${th('grupo', 'Grupo', '')}${th('cob', 'Cobro', '')}${th('v', 'Vencida', 'n sep')}${hayG ? th('g', 'De ' + Y) + th('a', 'Anterior') : ''}${th('o', '+180 días')}${th('nv', 'No vencida')}${th('p', 'En plan')}</tr></thead><tbody>
        ${fr.map((a) => `<tr data-fr="${esc(a.clave)}" style="cursor:pointer">${mueve ? `<td class="ck"><input type="checkbox" data-ck="${esc(a.clave)}" aria-label="Marcar ${esc(a.n)}" ${F.sel.has(a.clave) ? 'checked' : ''}></td>` : ''}<td><a href="#" data-ir><b>${esc(a.n)}</b></a>${marcaBono(bonos, a.clave)}</td><td class="n">${a.salones.size}</td><td>${esc(a.am)}</td><td class="nw">${esc(gn(a))}</td><td class="nw">${esc(a.cob)}</td><td class="n sep ${a.v > 0.5 ? 'bad' : ''}"><b>${eur(a.v)}</b></td>${hayG ? `<td class="n">${eur(a.g)}</td><td class="n">${eur(a.a)}</td>` : ''}<td class="n">${eur(a.o)}</td><td class="n">${eur(a.nv)}</td><td class="n">${a.p > 0.5 ? eur(a.p) : '<span class="muted">—</span>'}</td></tr>`).join('') || `<tr><td colspan="12"><div class="empty">Sin deuda con estos filtros.</div></td></tr>`}
        </tbody>${fr.length ? `<tfoot><tr>${mueve ? '<td></td>' : ''}<td>Total (${fr.length})</td><td colspan="4"></td><td class="n sep">${eur(v)}</td>${hayG ? `<td class="n">${eur(g)}</td><td class="n">${eur(v - g)}</td>` : ''}<td class="n">${eur(T('o'))}</td><td class="n">${eur(T('nv'))}</td><td class="n">${eur(T('p'))}</td></tr></tfoot>` : ''}</table></div></div>
      ${tablaLimpios(F, limpios)}
      ${tablaBonos(F, bonos)}
    </div>`;
    const S = (id) => el.querySelector(id);
    RL.bindBarra(el, F, draw); RL.bindOrden(el, F, draw);
    cab.bind?.(el);
    S('#ds-corte').onchange = (e) => { F.corte = +e.target.value; cab.otra(); };
    for (const [id, k] of [['#ds-que', 'que'], ['#ds-am', 'am'], ['#ds-cobro', 'cobro'], ['#ds-limpio', 'limpio']]) if (S(id)) S(id).onchange = (e) => { F[k] = e.target.value; draw(); };
    el.querySelectorAll('tr[data-fr]').forEach((tr) => tr.onclick = (e) => { if (e.target.closest('.ck')) return; e.preventDefault(); abreFranq(tr.dataset.fr, F.corte); });
    el.querySelectorAll('[data-ck]').forEach((x) => x.onchange = () => { x.checked ? F.sel.add(x.dataset.ck) : F.sel.delete(x.dataset.ck); const y = S('.ds-c .lc-wrap').scrollTop; draw(); S('.ds-c .lc-wrap').scrollTop = y; });
    if (S('#ds-gr')) S('#ds-gr').onchange = async (e) => {
      const grupo = G.get(+e.target.value); if (!grupo) return;
      const items = [...new Map(sel.map((a) => [a.clave, { clave: a.clave, etiqueta: a.n }])).values()];
      if (await mover(grupo, 'franquiciado', items, D.fecha)) { F.sel.clear(); cab.otra(); } else e.target.value = '';
    };
  };
  draw();
}
const cuentaHtml = (g) => (g.cuenta ? '<span class="ds-pill si">Sí cuenta</span>' : '<span class="ds-pill">No cuenta</span>');

/* Pregunta desde cuándo y por qué, y mueve. Devuelve true si se ha movido. */
function mover(grupo, ambito, items, fecha) {
  return formulario(`Mover a «${grupo.nombre}»`,
    `<p class="sub" style="margin:0">${esc(items.slice(0, 6).map((x) => x.etiqueta).join(', '))}${items.length > 6 ? ` y ${items.length - 6} más` : ''}. ${grupo.cuenta ? 'Contará' : 'Dejará de contar'} para el equipo de franquicia.</p>
     ${campoFecha(fecha)}<label class="field"><span>Motivo (opcional)</span><input name="motivo" maxlength="300" autocomplete="off"></label>`, 'Mover',
    (f) => C.sb.rpc('deuda_grupo_mover', { p_grupo: grupo.id, p_ambito: ambito, p_items: items, p_desde: f.desde.value, p_motivo: f.motivo.value || null }), 'Deuda movida de grupo');
}
const campoFecha = (fecha) => `<label class="field"><span>Desde el corte del</span><input type="date" name="desde" required value="${esc(fecha)}"><small class="sub">Los cortes anteriores a esta fecha no cambian.</small></label>`;

function formulario(titulo, campos, boton, guardar, hecho) {
  return new Promise((res) => {
    const r = document.getElementById('modal-root');
    r.innerHTML = `<div class="modal"><form class="box"><h3>${esc(titulo)}</h3>${campos}<div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" data-x>Cancelar</button><button class="btn primary">${esc(boton)}</button></div></form></div>`;
    const f = r.querySelector('form'), fin = (v) => { r.innerHTML = ''; res(v); };
    f.querySelector('input:not([type=date]),select')?.focus();
    r.querySelector('[data-x]').onclick = () => fin(false);
    f.onsubmit = async (e) => {
      e.preventDefault(); const b = f.querySelector('.primary'); b.disabled = true;
      const { error } = await guardar(f);
      if (error) { b.disabled = false; C.err(error); return; }
      C.toast(hecho); fin(true);
    };
  });
}

/* Lo que sigue sin pagar en un corte, por mes de vencimiento: la suma de los mayores de todos los salones.
   deuda_lineas() ya descuenta los planes de pago y dice el grupo de cada factura; el vencimiento es la fecha de corte menos los días vencidos. */
async function sinPagar(corteId, fecha) {
  const base = Date.parse(fecha + 'T00:00:00Z'), out = [];
  const { data: sal, error } = await C.sb.from('deuda_salon').select('id,codigo').eq('company_id', EMPRESA()).eq('corte_id', corteId);
  if (error) throw error;
  const cod = new Map(sal.map((s) => [s.id, s.codigo]));
  for (let i = 0; ; i += 1000) {
    const { data, error: e } = await C.sb.rpc('deuda_lineas', { p_corte: corteId }).eq('es_plan', false).neq('vencida', 0).order('fila').order('doc').order('dias').order('vencida').range(i, i + 999);
    if (e) throw e;
    for (const l of data) out.push({ codigo: cod.get(l.fila), grupo: l.grupo_id, v: +l.vencida, vto: l.dias == null ? null : new Date(base - l.dias * 864e5).toISOString().slice(0, 7) });
    if (data.length < 1000) return out;
  }
}

/* ---------- pestaña Evolución ----------
   Compara el último corte del año anterior (o, si falta, el primero del año) con el último del año elegido.
   Los salones se cuentan con el área manager y el grupo de hoy en todos los cortes: cambiar un salón de manos
   o de grupo no es cobrar, y si no, parecería una bajada. */
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const mesDe = (d) => `${MES[+String(d).slice(5, 7) - 1]} ${String(d).slice(2, 4)}`;
const signo = (n) => (Math.abs(n) < 0.5 ? '0 €' : (n > 0 ? '+' : '') + eur(n));
const sube = (n) => (n > 0.5 ? 'bad' : n < -0.5 ? 'ok' : 'muted');
const varia = (a, b) => (a > 0.5 ? (b - a > 0 ? '+' : '') + Math.round((100 * (b - a)) / a) + ' %' : '—');

export async function pintaEvolucion(el, ctx, { cs, all, cab, tabs, abreFranq, cargar }) {
  C = ctx; css();
  const F = (C.S.ddEvo ||= { anio: null, que: 'cuenta', am: '', q: '', ver: 'am' });
  const anios = [...new Set(cs.map((c) => +c.fecha_corte.slice(0, 4)))].sort((a, z) => z - a);
  if (!anios.includes(F.anio)) F.anio = anios[0];
  const Y = F.anio, asc = [...cs].sort((a, z) => a.fecha_corte.localeCompare(z.fecha_corte));
  const antes = asc.filter((c) => +c.fecha_corte.slice(0, 4) < Y).pop();
  const usa = [...(antes ? [antes] : []), ...asc.filter((c) => +c.fecha_corte.slice(0, 4) === Y)];
  const ult = usa[usa.length - 1];
  const [D, lineas, bon] = await Promise.all([Promise.all(usa.map((c) => situacion(C, c.id))), sinPagar(ult.id, ult.fecha_corte), bonosDe(C)]);
  const fin = D[D.length - 1], uno = D.length < 2, bonos = await filasBono(bon, ult.id, all);
  const cierre = antes?.fecha_corte.slice(5) === '12-31' && +antes.fecha_corte.slice(0, 4) === Y - 1;
  const G = new Map(fin.grupos.map((g) => [g.id, g])), AM = nombresAM(all);
  const amHoy = new Map(), grHoy = new Map();
  for (const r of fin.filas) { amHoy.set(r.codigo, r.am); grHoy.set(r.codigo, grHoy.has(r.codigo) && grHoy.get(r.codigo) !== r.grupo ? null : r.grupo); }
  const nomAM = (r) => { const a = amHoy.get(r.codigo) || r.am; return AM.get(clave(a)) || a || 'Sin área manager'; };
  // g: nacida en el año elegido. En un corte de años anteriores todo es deuda anterior; sin la hoja de Financiero no se sabe
  const cortes = D.map((d) => { const previo = +d.fecha.slice(0, 4) < Y, sabe = previo || d.anio === Y;
    return { fecha: d.fecha, sabe, filas: d.filas.map((r) => ({ ...r, am: nomAM(r), grupo: grHoy.get(r.codigo) ?? r.grupo, g: previo ? 0 : d.anio === Y ? +r.g || 0 : 0 })) }; });
  const ams = [...new Set(cortes.flatMap((c) => c.filas.map((r) => r.am)))].sort((a, z) => a.localeCompare(z));
  const salon = new Map(fin.filas.map((r) => [r.codigo, { clave: r.clave, n: r.franq, am: nomAM(r) }]));
  const L = lineas.map((l) => ({ ...l, ...(salon.get(l.codigo) || { clave: l.codigo, n: l.codigo, am: 'Sin área manager' }) }));
  const vale = (r) => (F.que === 'todo' ? true : F.que === 'cuenta' ? !!G.get(r.grupo)?.cuenta : F.que === 'nocuenta' ? !G.get(r.grupo)?.cuenta : String(r.grupo) === F.que);
  const nMes = +ult.fecha_corte.slice(5, 7);
  const porMes = () => {
    const m = new Map(), tot = Array(nMes + 1).fill(0), fr = F.ver === 'franq';
    for (const l of L) {
      if (!vale(l) || (F.am && l.am !== F.am)) continue;
      const id = fr ? l.clave : l.am, i = !l.vto || +l.vto.slice(0, 4) < Y ? 0 : Math.min(nMes, +l.vto.slice(5, 7));
      let x = m.get(id); if (!x) m.set(id, x = { n: fr ? l.n : l.am, clave: l.clave, c: Array(nMes + 1).fill(0), t: 0 });
      x.c[i] += l.v; x.t += l.v; tot[i] += l.v;
    }
    const filas = [...m.values()].filter((x) => x.c.some((v) => Math.abs(v) > 0.5)).sort((a, z) => z.t - a.t);
    const n = (v) => (Math.abs(v) > 0.5 ? Math.round(v).toLocaleString('es-ES', { useGrouping: 'always' }) : '');
    return `<div class="card"><h3>Qué sigue sin pagar, según el mes en que vencía</h3>
      <p class="sub">Suma de los mayores al ${fd(ult.fecha_corte)}, en euros y sin planes de pago. Lo que se pagó tarde ya no sale, así que no dice cuánto se debía cada mes.</p>
      <div class="ds-mov">${RL.sel(C, 'de-ver', 'Ver por', F.ver, [['am', 'Área manager'], ['franq', 'Franquiciado']])}</div>
      <div class="lc-wrap"><table class="lc-t"><thead><tr><th>${fr ? 'Franquiciado' : 'Área manager'}</th><th class="n">Antes de ${Y}</th>${MES.slice(0, nMes).map((x) => `<th class="n">${x}</th>`).join('')}<th class="n sep">Total</th></tr></thead><tbody>
      ${filas.map((x) => `<tr${fr ? ` data-fr="${esc(x.clave)}" style="cursor:pointer"` : ''}><td>${fr ? `<a href="#" data-ir><b>${esc(x.n)}</b></a>` : `<b>${esc(x.n)}</b>`}</td>${x.c.map((v) => `<td class="n" data-v="${Math.round(v)}">${n(v)}</td>`).join('')}<td class="n sep" data-v="${Math.round(x.t)}"><b>${n(x.t)}</b></td></tr>`).join('') || `<tr><td colspan="${nMes + 3}"><div class="empty">Nada sin pagar con estos filtros.</div></td></tr>`}
      </tbody><tfoot><tr><td>Total</td>${tot.map((v) => `<td class="n">${n(v)}</td>`).join('')}<td class="n sep">${n(tot.reduce((a, b) => a + b, 0))}</td></tr></tfoot></table></div></div>`;
  };

  // nombres de cada franquiciado (persona, empresa y titular de sus salones), para el buscador
  const LO = new Map(all.map((l) => [l.id, l])), nomFr = new Map();
  for (const c of cortes) for (const r of c.filas) { const l = LO.get(r.local_id); if (!nomFr.has(r.clave)) nomFr.set(r.clave, new Set()); if (l) nomFr.get(r.clave).add(l.franquiciado).add(l.fq); }
  const draw = () => {
    const S1 = cortes.map((c) => { const l = c.filas.filter((r) => vale(r) && (!F.am || r.am === F.am)); const v = suma(l, 'v'), g = suma(l, 'g'); return { ...c, l, v, g, a: v - g, o: suma(l, 'o'), p: suma(l, 'p') }; });
    const A = S1[0], Z = S1[S1.length - 1], d = Z.v - A.v;
    const compara = (k, de) => { const m = new Map();
      for (const [lado, s] of [['ini', A], ['fin', Z]]) for (const r of s.l) { const id = k(r); let x = m.get(id); if (!x) m.set(id, x = { ...de(r), ini: 0, fin: 0, g: 0, p: 0 }); x[lado] += +r.v || 0; if (lado === 'fin') { x.g += +r.g || 0; x.p += +r.p || 0; } }
      return [...m.values()].map((x) => ({ ...x, d: x.fin - x.ini, a: x.fin - x.g })).filter((x) => Math.abs(x.ini) > 0.5 || Math.abs(x.fin) > 0.5 || x.p > 0.5); };
    const porAM = compara((r) => r.am, (r) => ({ n: r.am })).sort((a, z) => z.fin - a.fin);
    let fr = compara((r) => r.clave, (r) => ({ clave: r.clave, n: r.franq, am: r.am })).filter((x) => FB.casa(F.q, [x.n, ...(nomFr.get(x.clave) || [])]));
    fr = RL.ordenar(fr, F, (a, k) => a[k]); if (!F.sort) fr.sort((a, z) => z.d - a.d);
    const mx = Math.max(1, ...S1.map((s) => s.v)), alto = (n) => Math.max(0, Math.round((150 * n) / mx));
    const th = (k, t, cls = 'n') => `<th class="${cls}" data-sort="${k}">${t}${RL.flecha(F, k)}</th>`;
    const barra = (s) => { const t = `${fd(s.fecha)}: ${eur(s.v)}` + (s.sabe ? ` · de ${Y}: ${eur(s.g)} · anterior: ${eur(s.a)}` : '');
      const a = Math.max(0, Math.min(s.a, s.v)), g = Math.max(0, s.v - a);
      return `<div title="${esc(t)}"><b>${eur(s.v)}</b>${s.sabe ? `${g > 0.5 ? `<i class="n1" style="height:${alto(g)}px"></i>` : ''}${a > 0.5 ? `<i class="n0" style="height:${alto(a)}px"></i>` : ''}` : `<i class="nx" style="height:${alto(s.v)}px"></i>`}</div>`; };
    const grupos = fin.grupos.filter((g) => g.activo);
    el.innerHTML = `<div class="page">${cab(uno ? `Solo hay un corte: ${fd(Z.fecha)}` : `Del ${fd(A.fecha)} al ${fd(Z.fecha)} · deuda sin planes de pago`)}${tabs}
      <div class="rl-bar">
        ${RL.sel(C, 'de-anio', 'Año', Y, anios.map((a) => [a, a]))}
        ${RL.sel(C, 'de-que', 'Qué deuda', F.que, [['cuenta', 'La que cuenta para el equipo'], ['todo', 'Toda la deuda'], ['nocuenta', 'La que no cuenta'], ...grupos.map((x) => [x.id, 'Solo ' + x.nombre])])}
        ${ams.length > 1 ? RL.sel(C, 'de-am', 'Área manager', F.am, [['', 'Todos'], ...ams.map((a) => [a, a])]) : ''}
      </div>
      ${uno ? `<div class="card"><h3>Falta otro corte para comparar</h3><p class="sub">Con el corte del ${fd(Z.fecha)} se ve la deuda de ese día, no si ha subido o bajado. Hace falta el reporte de Financiero a 31/12/${Y - 1} y, para verlo mes a mes, los demás de ${Y}.</p>${isAdmin() ? '<div><button class="btn primary" id="de-carga">Ir a cargar reportes</button></div>' : ''}</div>`
      : `${cierre ? '' : `<div class="lc-note"><span>Falta el corte del 31/12/${Y - 1}: se compara desde el ${fd(A.fecha)}, no desde el principio del año.</span></div>`}
      <div class="rl-kpis ds-k">
        <div><span>${signoTxt(d)}</span><b class="${sube(d)}">${signo(d)}</b><small>${varia(A.v, Z.v)} desde el ${fd(A.fecha)}</small></div>
        <div><span>Al empezar</span><b>${eur(A.v)}</b><small>${fd(A.fecha)}</small></div>
        <div><span>Ahora</span><b>${eur(Z.v)}</b><small>${fd(Z.fecha)}</small></div>
        <div><span>Nacida en ${Y}</span><b>${Z.sabe ? eur(Z.g) : 'Sin dato'}</b><small>${Z.sabe ? 'sigue sin pagar' : 'falta en el reporte'}</small></div>
        <div><span>En plan de pagos, aparte</span><b>${eur(Z.p)}</b><small>antes ${eur(A.p)}</small></div>
      </div>`}
      <div class="ds-2">
        <div class="card"><h3>Deuda vencida en cada corte</h3>
          <div class="ds-ley">${S1.some((s) => s.sabe) ? `<span><i style="background:#2340d0"></i>Nacida en ${Y}</span><span><i style="background:#9db0f5"></i>Anterior</span>` : ''}${S1.some((s) => !s.sabe) ? '<span><i style="background:#9aa3b2"></i>Sin separar en el reporte</span>' : ''}</div>
          <div style="overflow-x:auto"><div class="ds-ch" style="overflow:visible;min-width:${S1.length * 56}px">${S1.map(barra).join('')}</div><div class="ds-pie" style="min-width:${S1.length * 56}px">${S1.map((s) => `<span>${mesDe(s.fecha)}</span>`).join('')}</div></div>
          <table class="lc-t"><thead><tr><th>Corte</th><th class="n">Vencida</th><th class="n">Cambio</th><th class="n">De ${Y}</th><th class="n">Anterior</th><th class="n">+180 días</th><th class="n">En plan</th></tr></thead><tbody>
          ${S1.map((s, i) => { const c = i ? s.v - S1[i - 1].v : null; return `<tr><td data-v="${s.fecha}">${fd(s.fecha)}</td><td class="n"><b>${eur(s.v)}</b></td><td class="n ${c == null ? 'muted' : sube(c)}">${c == null ? '—' : signo(c)}</td><td class="n">${s.sabe ? eur(s.g) : 'Sin dato'}</td><td class="n">${s.sabe ? eur(s.a) : 'Sin dato'}</td><td class="n">${eur(s.o)}</td><td class="n">${eur(s.p)}</td></tr>`; }).join('')}
          </tbody></table></div>
        ${uno ? '' : `<div class="card"><h3>Por área manager</h3><p class="sub">Cada salón cuenta con quien lo lleva ahora y en el grupo en que está ahora.</p>
          <table class="lc-t"><thead><tr><th>Área manager</th><th class="n">Al empezar</th><th class="n">Ahora</th><th class="n">Cambio</th><th class="n">%</th><th class="n">En plan</th></tr></thead><tbody>
          ${porAM.map((a) => `<tr><td><b>${esc(a.n)}</b></td><td class="n">${eur(a.ini)}</td><td class="n">${eur(a.fin)}</td><td class="n ${sube(a.d)}"><b>${signo(a.d)}</b></td><td class="n">${varia(a.ini, a.fin)}</td><td class="n">${eur(a.p)}</td></tr>`).join('') || '<tr><td colspan="6"><div class="empty">Sin deuda con estos filtros.</div></td></tr>'}
          </tbody><tfoot><tr><td>Total</td><td class="n">${eur(A.v)}</td><td class="n">${eur(Z.v)}</td><td class="n">${signo(d)}</td><td class="n">${varia(A.v, Z.v)}</td><td class="n">${eur(Z.p)}</td></tr></tfoot></table>
          <p class="sub" style="margin:8px 0 0">Una bajada puede ser cobro o paso a plan de pagos: mira también la columna «En plan».</p></div>`}
      </div>
      ${porMes()}
      ${uno ? '' : `<div class="card ds-c"><h3>Por franquiciado</h3>
        <div class="ds-mov"><label class="rl-f rl-q"><span>Buscar</span><input class="input" id="rl-q" placeholder="Franquiciado" value="${esc(F.q)}"></label></div>
        <div class="lc-wrap"><table class="lc-t"><thead><tr>${th('n', 'Franquiciado', '')}${th('am', 'Área manager', '')}${th('ini', 'Al empezar')}${th('fin', 'Ahora')}${th('d', 'Cambio')}${Z.sabe ? th('g', 'De ' + Y) + th('a', 'Anterior') : ''}${th('p', 'En plan')}</tr></thead><tbody>
        ${fr.map((a) => `<tr data-fr="${esc(a.clave)}" style="cursor:pointer"><td><a href="#" data-ir><b>${esc(a.n)}</b></a>${marcaBono(bonos, a.clave)}</td><td>${esc(a.am)}</td><td class="n">${eur(a.ini)}</td><td class="n">${eur(a.fin)}</td><td class="n ${sube(a.d)}"><b>${signo(a.d)}</b></td>${Z.sabe ? `<td class="n">${eur(a.g)}</td><td class="n">${eur(a.a)}</td>` : ''}<td class="n">${a.p > 0.5 ? eur(a.p) : '<span class="muted">—</span>'}</td></tr>`).join('') || '<tr><td colspan="8"><div class="empty">Sin deuda con estos filtros.</div></td></tr>'}
        </tbody></table></div></div>`}
    </div>`;
    const S = (id) => el.querySelector(id);
    RL.bindBarra(el, F, draw); RL.bindOrden(el, F, draw); cab.bind?.(el);
    S('#de-anio').onchange = (e) => { F.anio = +e.target.value; cab.otra(); };
    for (const [id, k] of [['#de-que', 'que'], ['#de-am', 'am'], ['#de-ver', 'ver']]) if (S(id)) S(id).onchange = (e) => { F[k] = e.target.value; draw(); };
    if (S('#de-carga')) S('#de-carga').onclick = cargar;
    el.querySelectorAll('tr[data-fr]').forEach((tr) => tr.onclick = (e) => { e.preventDefault(); abreFranq(tr.dataset.fr, fin.corte); });
  };
  draw();
}
const signoTxt = (n) => (n > 0.5 ? 'La deuda ha subido' : n < -0.5 ? 'La deuda ha bajado' : 'La deuda no ha cambiado');

/* ---------- pestaña Grupos ---------- */
const AMBITO = { marca: 'Marca', franquiciado: 'Franquiciado', salon: 'Salón', factura: 'Factura' };
export async function pintaGrupos(el, ctx, { cs, cab, tabs }) {
  C = ctx; css();
  const F = (C.S.ddGru ||= { ambito: 'franquiciado', salon: '' });
  const c = cs[0]; const D = await situacion(C, c.id);
  const adm = isAdmin(), G = new Map(D.grupos.map((g) => [g.id, g]));
  const vivos = D.grupos.filter((g) => g.activo);
  const reglas = (D.reglas || []).filter((r) => !r.hasta);
  const cuantas = (g) => reglas.filter((r) => r.grupo_id === g.id).length;
  const orden = (m) => [...m.entries()].sort((a, z) => a[1].localeCompare(z[1]));
  const opciones = {
    marca: orden(new Map(D.filas.filter((r) => r.marca).map((r) => [r.marca.trim().toUpperCase(), r.marca.trim().toUpperCase()]))),
    franquiciado: orden(new Map(D.filas.map((r) => [r.clave, r.franq]))),
    salon: orden(new Map(D.filas.map((r) => [r.codigo, `${r.salon} · ${r.codigo}`]))),
  };
  const draw = async () => {
    let facturas = [];
    if (adm && F.ambito === 'factura' && F.salon) {
      const { data, error } = await C.sb.from('deuda_salon').select('salon,facturas').eq('company_id', EMPRESA()).eq('corte_id', c.id).eq('codigo', F.salon).maybeSingle();
      if (error) C.err(error);
      facturas = (data?.facturas || []).filter((f) => f.doc && !/plan/i.test(f.clase || '') && (f.vencida || f.no_vencido))
        .map((f) => [`${F.salon}|${f.doc}`, `${f.doc} · ${f.clase || ''} · ${eur((+f.vencida || 0) + (+f.no_vencido || 0))}`, `${f.doc} · ${data.salon}`]);
    }
    const lista = F.ambito === 'factura' ? facturas : opciones[F.ambito];
    el.innerHTML = `<div class="page">${cab(`${vivos.length} grupos · importes del corte ${fd(D.fecha)}`)}${tabs}
      <div class="card"><h3>Qué deuda cuenta para el equipo</h3><p class="sub">La deuda sin mover está en «${esc(vivos.find((g) => g.por_defecto)?.nombre || '')}». ${adm ? 'Solo tú, como administrador, puedes cambiar los grupos.' : 'Los grupos los cambia la dirección de franquicias.'}</p>
        <table class="lc-t"><thead><tr><th>Grupo</th><th>Qué lleva</th><th class="n">Vencida</th><th class="n">En plan</th><th>Cuenta</th>${adm ? '<th></th>' : ''}</tr></thead><tbody>
        ${vivos.map((g) => { const l = D.filas.filter((r) => r.grupo === g.id); return `<tr><td><b>${esc(g.nombre)}</b></td><td>${esc(g.descripcion || '')}</td><td class="n">${eur(suma(l, 'v'))}</td><td class="n">${eur(suma(l, 'p'))}</td><td>${cuentaHtml(g)}</td>${adm ? `<td><button class="btn sm" data-ed="${g.id}">Cambiar</button>${g.por_defecto || cuantas(g) ? '' : ` <button class="btn ghost sm" data-del="${g.id}">Quitar</button>`}</td>` : ''}</tr>`; }).join('')}
        </tbody></table>${adm ? '<div style="margin-top:10px"><button class="btn" id="dg-new">Crear grupo</button></div>' : ''}</div>
      ${adm ? `<div class="card"><h3>Mover deuda a un grupo</h3><p class="sub">Si algo entra por dos sitios, gana lo más concreto: factura, después salón, franquiciado y marca.</p>
        <div class="ds-mov" style="margin:0">${RL.sel(C, 'dg-am', 'Mover por', F.ambito, Object.entries(AMBITO))}
          ${F.ambito === 'factura' ? RL.sel(C, 'dg-sal', 'Salón', F.salon, [['', 'Elige salón…'], ...opciones.salon], 'style="max-width:260px"') : ''}
          ${RL.sel(C, 'dg-que', AMBITO[F.ambito], '', [['', F.ambito === 'factura' && !F.salon ? 'Elige antes el salón' : 'Elige…'], ...lista], 'style="max-width:320px"')}
          ${RL.sel(C, 'dg-gr', 'Al grupo', '', [['', 'Elige grupo…'], ...vivos.map((g) => [g.id, g.nombre])])}
          <button class="btn primary" id="dg-ok">Mover</button></div></div>
      <div class="card"><h3>Deuda movida (${reglas.length})</h3>${reglas.length ? `<table class="lc-t"><thead><tr><th>Qué</th><th>Por</th><th>Grupo</th><th>Desde</th><th>Motivo</th><th></th></tr></thead><tbody>
        ${reglas.map((r) => `<tr><td><b>${esc(r.etiqueta)}</b></td><td>${esc(AMBITO[r.ambito])}</td><td>${esc(G.get(r.grupo_id)?.nombre || '')}</td><td>${fd(r.desde)}</td><td>${esc(r.motivo || '')}</td><td><button class="btn ghost sm" data-q="${r.id}">Sacar del grupo</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Todavía no has movido nada: toda la deuda cuenta para el equipo.</div>'}</div>` : ''}
    </div>`;
    const S = (id) => el.querySelector(id);
    cab.bind?.(el);
    if (!adm) return;
    const editar = (g) => formulario(g ? 'Cambiar grupo' : 'Crear grupo',
      `<label class="field"><span>Nombre</span><input name="nombre" required maxlength="60" autocomplete="off" value="${esc(g?.nombre || '')}"></label>
       <label class="field"><span>Qué lleva</span><input name="descripcion" maxlength="200" autocomplete="off" value="${esc(g?.descripcion || '')}"></label>
       <label class="field"><span>¿Cuenta para el equipo?</span><select name="cuenta"><option value="1" ${g?.cuenta ? 'selected' : ''}>Sí cuenta</option><option value="" ${g?.cuenta ? '' : 'selected'}>No cuenta</option></select>${g ? '<small class="sub">Cambia también cómo se ven los cortes anteriores.</small>' : ''}</label>`, 'Guardar',
      (f) => C.sb.rpc('deuda_grupo_guardar', { p_id: g?.id ?? null, p_nombre: f.nombre.value, p_descripcion: f.descripcion.value || null, p_cuenta: !!f.cuenta.value, p_activo: true }), 'Grupo guardado').then((ok) => ok && cab.otra());
    S('#dg-new').onclick = () => editar(null);
    el.querySelectorAll('[data-ed]').forEach((b) => b.onclick = () => editar(G.get(+b.dataset.ed)));
    el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { const g = G.get(+b.dataset.del);
      if (!(await C.confirmBox('Quitar grupo', `«${g.nombre}» dejará de salir en la lista.`))) return;
      const { error } = await C.sb.rpc('deuda_grupo_guardar', { p_id: g.id, p_nombre: g.nombre, p_descripcion: g.descripcion, p_cuenta: g.cuenta, p_activo: false });
      if (error) return C.err(error); C.toast('Grupo quitado'); cab.otra(); });
    S('#dg-am').onchange = (e) => { F.ambito = e.target.value; draw(); };
    if (S('#dg-sal')) S('#dg-sal').onchange = (e) => { F.salon = e.target.value; draw(); };
    S('#dg-ok').onclick = async () => {
      const it = lista.find(([k]) => k === S('#dg-que').value), g = G.get(+S('#dg-gr').value);
      if (!it || !g) return C.toast('Elige qué mover y a qué grupo');
      if (await mover(g, F.ambito, [{ clave: it[0], etiqueta: it[2] || it[1] }], D.fecha)) cab.otra();
    };
    el.querySelectorAll('[data-q]').forEach((b) => b.onclick = async () => { const r = reglas.find((x) => x.id === +b.dataset.q);
      if (await formulario(`Sacar «${r.etiqueta}» del grupo`, `<p class="sub" style="margin:0">Vuelve al grupo que le toque por su marca o al principal.</p>${campoFecha(D.fecha)}`, 'Sacar',
        (f) => C.sb.rpc('deuda_regla_quitar', { p_id: r.id, p_desde: f.desde.value }), 'Hecho')) cab.otra(); });
  };
  await draw();
}

/* ---------- bonificaciones de royalty: no son deuda y las puede tener quien no debe nada (Jaime 23/12/2026) ---------- */
const VIVO = (a) => a.estado === 'firmado' || (a.estado === 'aprobado' && a.datos?.sin_firma);
const EN_TRAMITE = { pendiente: 'Pendiente de aprobar', devuelto: 'Devuelta para cambios', aprobado: 'Aprobada, falta la firma', en_firma: 'En firma' };
const cuantoBono = (a) => (+a.datos?.porcentaje ? String(a.datos.porcentaje).replace('.', ',') + ' %' : +a.datos?.importe_mes ? eur(a.datos.importe_mes) + ' al mes' : '');
function faseBono(a) {
  const hoy = new Date().toLocaleDateString('sv-SE'); // fecha local AAAA-MM-DD
  if (!VIVO(a)) return EN_TRAMITE[a.estado];
  return a.desde && a.desde > hoy ? `Acordada, empieza el ${fd(a.desde)}` : 'En vigor';
}
const localesBono = (a) => [...new Set([a.local_id, ...(a.locales || [])].filter(Boolean).map(Number))];

/* Bonificaciones en vigor, por empezar o en trámite; las terminadas no salen. El servidor (RLS) decide cuáles ve cada uno. */
export async function bonosDe(ctx, localId) {
  C = ctx || C;
  let q = C.sb.from('acuerdos').select('id,tipo,numero,estado,desde,hasta,datos,local_id,locales')
    .eq('company_id', EMPRESA()).in('tipo', ['bonificacion', 'conjunto']).in('estado', ['firmado', ...Object.keys(EN_TRAMITE)]);
  if (localId) q = q.or(`local_id.eq.${+localId},locales.cs.{${+localId}}`);
  const { data } = await q; // si falla, la deuda se sigue viendo
  const hoy = new Date().toLocaleDateString('sv-SE');
  return (data || []).filter((a) => !a.hasta || a.hasta >= hoy).map((a) => ({ ...a, viva: VIVO(a), fase: faseBono(a), cuanto: cuantoBono(a) }))
    .filter((a) => a.tipo === 'bonificacion' || a.cuanto); // un acuerdo conjunto puede no llevar bonificación de royalty
}
const pillBono = (a) => `<span class="ds-pill ${a.fase === 'En vigor' ? 'si' : a.viva ? 'plan' : ''}">${esc(a.fase)}</span>`;

/* Tarjeta de la ficha del local: sale haya o no haya deuda */
export function bonoHtml(ctx, bonos) {
  C = ctx || C; css();
  if (!bonos.length) return '';
  return `<div class="card"><h3>Bonificación de royalty</h3><p class="sub">Es un acuerdo aparte de la deuda: se mantiene aunque no deba nada.</p>
    <div class="lc-wrap"><table class="lc-t" data-nosort><thead><tr><th>Acuerdo</th><th class="n">Bonificación</th><th>Desde</th><th>Hasta</th><th>Estado</th></tr></thead><tbody>
    ${bonos.map((a) => `<tr><td><a href="acuerdos.html?id=${a.id}">${esc(a.numero || 'Ver')}</a></td><td class="n"><b>${esc(a.cuanto)}</b></td><td class="nw">${fd(a.desde)}</td><td class="nw">${fd(a.hasta)}</td><td>${pillBono(a)}</td></tr>`).join('')}
    </tbody></table></div></div>`;
}

/* Una fila por salón con bonificación, con su deuda al lado. deuda_situacion() solo trae salones con facturas pendientes:
   quién es el franquiciado de los que no deben nada, y si están en el corte, sale de deuda_salon. */
async function filasBono(bonos, corteId, all) {
  if (!bonos.length) return [];
  const { data } = await C.sb.from('deuda_salon').select('local_id,salon,franquiciado,razon_social,area_manager,deuda_neta')
    .eq('company_id', EMPRESA()).eq('corte_id', corteId).in('local_id', [...new Set(bonos.flatMap(localesBono))]);
  const filas = data || [];
  const L = new Map(all.map((l) => [+l.id, l])), AM = nombresAM(all);
  return bonos.flatMap((a) => localesBono(a).map((id) => {
    const l = L.get(id), rs = filas.filter((r) => +r.local_id === id), r = rs[0];
    const am = l?.responsable || r?.area_manager || '', fr = r ? r.franquiciado || r.razon_social || r.salon : l?.franquiciado || '';
    return { ...a, local: id, clave: r ? clave(fr) : '', salon: l?.nombre || r?.salon || '', dni: l?.dni || '', franq: fr, am: AM.get(clave(am)) || am || 'Sin área manager', v: suma(rs, 'deuda_neta'), enCorte: !!r };
  }));
}
function tablaBonos(F, lista) {
  const l = lista.filter((b) => (!F.am || b.am === F.am) && (!F.q || norm([b.franq, b.salon, b.dni].join(' ')).includes(norm(F.q))));
  if (!l.length) return '';
  return `<div class="card"><h3>Bonificaciones de royalty (${l.length})</h3><p class="sub">Salones con una bonificación acordada o en trámite, tengan deuda o no. No se resta de la deuda.</p>
    <div class="lc-wrap"><table class="lc-t"><thead><tr><th>Salón</th><th>Franquiciado</th><th>Área manager</th><th class="n">Bonificación</th><th>Desde</th><th>Hasta</th><th>Estado</th><th class="n">Deuda vencida</th></tr></thead><tbody>
    ${l.map((b) => `<tr><td><a href="#local-${b.local}-t-acuerdos"><b>${esc(b.salon || b.dni)}</b></a></td><td>${esc(b.franq)}</td><td>${esc(b.am)}</td><td class="n"><a href="acuerdos.html?id=${b.id}">${esc(b.cuanto || 'Ver')}</a></td><td class="nw" data-v="${esc(b.desde || '')}">${fd(b.desde)}</td><td class="nw" data-v="${esc(b.hasta || '')}">${fd(b.hasta)}</td><td>${pillBono(b)}</td><td class="n ${b.v > 0.5 ? 'bad' : ''}" data-v="${Math.round(b.v)}">${b.v > 0.5 ? eur(b.v) : b.enCorte ? 'Sin deuda' : 'No está en el corte'}</td></tr>`).join('')}
    </tbody></table></div></div>`;
}
/* Marca junto al nombre del franquiciado en las tablas de deuda */
const marcaBono = (lista, k) => { const b = k && lista.find((x) => x.clave === k && x.viva); return b ? ` <span class="ds-pill plan" title="${esc(`Bonificación de royalty: ${b.cuanto}, ${b.fase.toLowerCase()}`)}">Bonificación</span>` : ''; };

/* ---------- «no debe» no es «está pagando» (Jaime 23/12/2026) ----------
   El reporte solo trae lo pendiente, no los cobros. Que un mes no tenga nada pendiente puede ser porque pagó, porque está en un
   plan, porque se le bonificó o porque no se le factura. Aquí se dice qué lo explica y, si nada lo explica, se marca para revisar. */
const MES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS_ANTIGUA = 90, MESES_LIMPIOS = 2;
const aamm = (d) => String(d || '').slice(0, 7);
const conPlan = (u) => enPlan(u) > 0.5 || (!!u.plan_pagos && !/^\s*(sin|no)\b/i.test(u.plan_pagos));
/* u: fila de deuda_salon; royalty: [{mes, importe}] del año del corte; bonos: los de este salón; gestion: en manos de quién está */
export function explica(u, royalty, bonos, gestion) {
  const Y = String(u.fecha_corte).slice(0, 4), corte = aamm(u.fecha_corte);
  const fact = royalty.filter((x) => +x.importe > 0 && aamm(x.mes) <= corte).map((x) => aamm(x.mes)).sort();
  const roy = (u.facturas || []).filter((f) => /royalty/i.test(f.clase || '') && +f.vencida > 0.5 && f.vto);
  const ultima = roy.map((f) => aamm(f.vto)).sort().pop() || '';
  const antigua = roy.some((f) => +f.dias > DIAS_ANTIGUA);
  const limpios = fact.filter((m) => m > ultima); // meses facturados después de lo último que debe
  const salto = antigua && limpios.length >= MESES_LIMPIOS; // debe lo antiguo y lo nuevo sale limpio
  const debe = +u.deuda_neta > 0.5;
  if (debe && !salto) return null;
  const vivo = bonos.find((b) => b.viva && b.desde && aamm(b.desde) <= corte && (!b.hasta || aamm(b.hasta) >= (limpios[0] || corte)));
  const desde = salto ? limpios[0] : '';
  if (gestion?.en_manos_de === 'Legal') return { tipo: 'legal', txt: gestion.nota || 'La lleva Legal', desde };
  if (vivo) return { tipo: 'bono', txt: `Bonificación del royalty: ${vivo.cuanto}`, desde };
  if (conPlan(u)) return { tipo: 'plan', txt: u.plan_pagos || `Quedan ${eur(enPlan(u))} en cuotas`, desde };
  if (salto) return { tipo: 'revisar', txt: `Debe royalty antiguo, pero desde ${MES_LARGO[+desde.slice(5) - 1]} no sale nada pendiente`, desde };
  if (!fact.length) return { tipo: 'revisar', txt: `No debe, pero no consta royalty facturado en ${Y}`, desde };
  return { tipo: 'nada', txt: 'Se le factura y no tiene nada pendiente', desde };
}
const TIPOS = { revisar: 'Por revisar', plan: 'Plan de pagos', bono: 'Bonificación', legal: 'En manos de Legal', nada: 'Sin nada pendiente', fuera: 'No está en el reporte' };
const pillTipo = (t) => `<span class="ds-pill ${t === 'revisar' ? 'rev' : t === 'nada' || t === 'fuera' ? '' : 'plan'}">${TIPOS[t]}</span>`;

/* Salones franquiciados del corte que no deben, o que dejan de deber de golpe, con lo que lo explica */
async function salonesLimpios(corteId, fecha, bon, all) {
  const Y = fecha.slice(0, 4), roy = [];
  const pide = C.sb.from('deuda_salon').select('local_id,salon,franquiciado,razon_social,area_manager,forma_cobro,fecha_corte,deuda_neta,plan_vencido,plan_no_vencido,plan_firmado,plan_pagos,facturas')
    .eq('company_id', EMPRESA()).eq('corte_id', corteId);
  for (let i = 0; ; i += 1000) {
    const { data, error } = await C.sb.from('local_royalty').select('local_id,mes,importe').eq('company_id', EMPRESA()).gte('mes', `${Y}-01-01`).lte('mes', `${Y}-12-31`).order('local_id').order('mes').range(i, i + 999);
    if (error) throw error;
    roy.push(...(data || [])); if (!data || data.length < 1000) break;
  }
  const { data, error } = await pide; if (error) throw error;
  const { data: ges } = await C.sb.from('deuda_gestion_local').select('local_id,en_manos_de,nota').eq('company_id', EMPRESA());
  const G = new Map((ges || []).map((g) => [+g.local_id, g]));
  const L = new Map(all.map((l) => [+l.id, l])), AM = nombresAM(all);
  const enCorte = new Set((data || []).map((u) => +u.local_id));
  const fuera = all.filter((l) => !l.propio && l.estado === 'explotacion' && !enCorte.has(+l.id)).map((l) => {
    const n = roy.filter((x) => +x.local_id === +l.id && +x.importe > 0).length;
    return { tipo: 'fuera', txt: n ? `Se le factura royalty (${pl(n, 'mes', 'meses')} en ${Y}), pero el reporte no lo trae` : `Sin royalty facturado en ${Y}`, local: l.id, dni: l.dni, salon: l.nombre, franq: l.franquiciado || '', am: AM.get(clave(l.responsable)) || 'Sin área manager', cob: '', v: null };
  });
  return (data || []).flatMap((u) => {
    const id = +u.local_id, l = L.get(id); if (!l || l.propio || l.estado === 'cerrado') return [];
    const e = explica({ ...u, facturas: sinPlanFirmado(u) }, roy.filter((x) => +x.local_id === id), bon.filter((b) => localesBono(b).includes(id)), G.get(id));
    const am = l.responsable || u.area_manager || '';
    return e ? [{ ...e, local: id, dni: l.dni, salon: l.nombre || u.salon, franq: u.franquiciado || u.razon_social || '', am: AM.get(clave(am)) || am || 'Sin área manager', cob: cobroDe(u.forma_cobro), v: +u.deuda_neta || 0 }] : [];
  }).concat(fuera).sort((a, z) => z.v - a.v || String(a.salon).localeCompare(z.salon));
}
function tablaLimpios(F, lista) {
  const base = lista.filter((b) => (!F.am || b.am === F.am) && (!F.q || norm([b.franq, b.salon, b.dni].join(' ')).includes(norm(F.q))));
  const n = (t) => base.filter((b) => b.tipo === t).length, l = base.filter((b) => !F.limpio || b.tipo === F.limpio);
  return `<div class="card"><h3>Parece que pagan: qué lo explica</h3><p class="sub">Salones sin deuda vencida, o que deben lo antiguo y no lo reciente. El reporte no trae los cobros: no tener nada pendiente no demuestra que hayan pagado.</p>
    <div class="ds-mov">${RL.sel(C, 'ds-limpio', 'Ver', F.limpio, [...Object.entries(TIPOS).map(([k, t]) => [k, `${t} (${n(k)})`]), ['', `Todos (${base.length})`]])}</div>
    <div class="lc-wrap"><table class="lc-t"><thead><tr><th>Salón</th><th>Franquiciado</th><th>Área manager</th><th>Motivo</th><th>Detalle</th><th>Cobro</th><th class="n">Deuda vencida</th></tr></thead><tbody>
    ${l.map((b) => `<tr><td><a href="#local-${b.local}-t-deuda"><b>${esc(b.salon)}</b></a></td><td>${esc(b.franq)}</td><td>${esc(b.am)}</td><td>${pillTipo(b.tipo)}</td><td>${esc(b.txt)}</td><td class="nw">${esc(b.cob)}</td><td class="n ${b.v > 0.5 ? 'bad' : ''}" data-v="${Math.round(b.v || 0)}">${b.v == null ? 'Sin dato' : eur(b.v)}</td></tr>`).join('') || '<tr><td colspan="7"><div class="empty">Ninguno con estos filtros.</div></td></tr>'}
    </tbody></table></div></div>`;
}

/* ---------- planes de pago en las fichas ---------- */

/* Un plan firmado en Synqalia después del corte descuenta primero las facturas más antiguas (igual que deuda_lineas en el servidor) */
export function sinPlanFirmado(u) {
  let resto = +u.plan_firmado || 0;
  const f = (u.facturas || []).map((x) => ({ ...x }));
  if (resto > 0) for (const x of f.filter((y) => !/plan/i.test(y.clase || '') && +y.vencida > 0).sort((a, z) => (z.dias ?? -1e9) - (a.dias ?? -1e9))) {
    const q = Math.min(resto, +x.vencida); x.vencida = Math.round((x.vencida - q) * 100) / 100; resto -= q; if (resto <= 0) break;
  }
  return f;
}

/* Planes de Synqalia de un local que siguen vivos, con sus cuotas */
export async function planesDe(ctx, localId) {
  C = ctx || C;
  const { data } = await C.sb.from('acuerdos').select('id,numero,estado,importe,datos,firmado_at,decidido_at,local_id,locales,acuerdo_cuotas(n,vence,importe,pagada)')
    .eq('company_id', EMPRESA()).in('tipo', ['plan_pago', 'conjunto']).in('estado', ['firmado', 'aprobado']).or(`local_id.eq.${+localId},locales.cs.{${+localId}}`);
  return (data || []).filter(VIVO).map((a) => ({ ...a, cuotas: (a.acuerdo_cuotas || []).sort((x, y) => x.n - y.n) })).filter((a) => !a.cuotas.length || a.cuotas.some((q) => !q.pagada));
}
export const enPlan = (u) => (+u.plan_vencido || 0) + (+u.plan_no_vencido || 0) + (+u.plan_firmado || 0);

export function planHtml(ctx, u, planes) {
  C = ctx || C; css();
  const p = enPlan(u); if (p <= 0.5 && !planes.length) return '';
  const hoy = new Date().toISOString().slice(0, 10);
  const venc = [...(u.facturas || []).filter((f) => /plan/i.test(f.clase || '') && +f.no_vencido > 0 && f.vto).map((f) => ({ vence: f.vto, importe: +f.no_vencido })),
    ...planes.flatMap((a) => a.cuotas.filter((q) => !q.pagada).map((q) => ({ vence: q.vence, importe: +q.importe })))].filter((x) => x.vence >= hoy).sort((a, z) => a.vence.localeCompare(z.vence))[0];
  return `<div class="card"><h3>Plan de pagos <span class="ds-pill plan">Activo</span></h3>
    <p class="sub">Esta deuda ya no está en la deuda vencida: se paga por cuotas y se sigue aparte.</p>
    <div class="dd-kpis" style="margin-bottom:0"><div><span>Queda por pagar</span><b>${eur(p > 0.5 ? p : planes.reduce((t, a) => t + a.cuotas.filter((q) => !q.pagada).reduce((s, q) => s + +q.importe, 0), 0))}</b></div>
      <div><span>Cuotas vencidas</span><b class="${+u.plan_vencido > 0 ? 'bad' : ''}">${eur(u.plan_vencido || 0)}</b></div>
      ${venc ? `<div><span>Próxima cuota</span><b>${eur(venc.importe)}</b><small class="muted">${fd(venc.vence)}</small></div>` : ''}
      ${planes.map((a) => `<div><span>Acuerdo</span><b><a href="acuerdos.html?id=${a.id}">${esc(a.numero || 'Ver')}</a></b><small class="muted">${eur(a.importe)} en ${pl(a.cuotas.length, 'cuota', 'cuotas')}</small></div>`).join('')}</div>
    ${u.plan_pagos ? `<p class="sub" style="margin:8px 0 0">${esc(u.plan_pagos)}</p>` : ''}</div>`;
}

/* Pestaña Franquiciado: plan de pagos de la persona, sumando todos sus salones que puede ver quien mira */
export async function planFranquiciado(ctx, localId) {
  C = ctx || C;
  try {
    const { data: c } = await C.sb.from('deuda_cortes').select('id,fecha_corte').eq('company_id', EMPRESA()).order('fecha_corte', { ascending: false }).limit(1);
    if (!c?.length) return '';
    const D = await situacion(C, c[0].id);
    const k = D?.filas.find((r) => r.local_id === +localId)?.clave; if (!k) return '';
    const l = D.filas.filter((r) => r.clave === k), p = suma(l, 'p'); if (p <= 0.5) return '';
    css();
    const sal = new Map(l.filter((r) => +r.p > 0.5).map((r) => [r.codigo, r]));
    return `<div class="card"><h3>Plan de pagos <span class="ds-pill plan">Activo</span></h3><p class="sub">Quedan ${eur(p)} por pagar en cuotas${suma(l, 'pv') > 0.5 ? `, con ${eur(suma(l, 'pv'))} ya vencidos` : ', sin cuotas vencidas'}. Aparte, deuda vencida: ${eur(suma(l, 'v'))}. Corte del ${fd(D.fecha)}.</p>
      ${[...sal.values()].map((r) => (r.local_id ? `<a href="#local-${r.local_id}-t-deuda">${esc(r.salon)}</a>` : esc(r.salon))).join(' · ')}</div>`;
  } catch { return ''; } // sin permiso para ver la deuda, la ficha sigue igual
}
