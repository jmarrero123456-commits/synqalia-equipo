/* Synqalia · Red · Deuda de franquiciados: Situación, Grupos y planes de pago (23/12/2026)
   - Situación: deuda vencida sin planes de pago, cuánta nació este año y cuánta viene de antes, por área manager y por franquiciado.
   - Grupos: qué deuda cuenta para el equipo de franquicia y cuál no (Legal, Financiero, quien tiene que pagar él…).
   Los números salen de deuda_situacion(): una fila por salón y grupo, ya filtrada por permisos en el servidor.
   Solo administración mueve deuda de grupo; el servidor lo comprueba y lo deja apuntado. */

import * as RL from './red-lista.js?v=20261223am';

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
  .ds-pill.plan { background:var(--accent-soft); color:var(--accent); }
  .ds-mov { display:flex; gap:10px; flex-wrap:wrap; align-items:flex-end; margin-bottom:10px; }
  .ds-mov .rl-f .input { min-width:150px; } .ds-mov .btn[disabled] { opacity:.5; cursor:default; }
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
  const F = (C.S.ddSit ||= { corte: null, que: 'cuenta', am: '', cobro: '', q: '', sel: new Set() });
  if (!cs.some((c) => c.id === F.corte)) F.corte = cs[0]?.id || null;
  const D = await situacion(C, F.corte);
  const AM = nombresAM(all), G = new Map(D.grupos.map((g) => [g.id, g])), hayG = D.anio != null, Y = D.anio;
  const filas = D.filas.map((r) => ({ ...r, am: AM.get(clave(r.am)) || r.am || 'Sin área manager', cob: cobroDe(r.cobro) }));
  const ams = [...new Set(filas.map((r) => r.am))].sort((a, z) => a.localeCompare(z));
  const vivos = D.grupos.filter((g) => g.activo || filas.some((r) => r.grupo === g.id));
  const nada = '<span class="muted" title="El reporte de este corte no trae la hoja «Deuda generada»">Sin dato</span>';
  const gen = (n) => (hayG ? eur(n) : nada);
  const mueve = isAdmin();
  const vale = (r) => (F.que === 'todo' ? true : F.que === 'cuenta' ? !!G.get(r.grupo)?.cuenta : F.que === 'nocuenta' ? !G.get(r.grupo)?.cuenta : String(r.grupo) === F.que);

  const draw = () => {
    const base = filas.filter((r) => (!F.am || r.am === F.am) && (!F.q || norm([r.franq, r.salon, r.codigo, r.marca].join(' ')).includes(norm(F.q))));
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
        ${fr.map((a) => `<tr data-fr="${esc(a.clave)}" style="cursor:pointer">${mueve ? `<td class="ck"><input type="checkbox" data-ck="${esc(a.clave)}" aria-label="Marcar ${esc(a.n)}" ${F.sel.has(a.clave) ? 'checked' : ''}></td>` : ''}<td><a href="#" data-ir><b>${esc(a.n)}</b></a></td><td class="n">${a.salones.size}</td><td>${esc(a.am)}</td><td class="nw">${esc(gn(a))}</td><td class="nw">${esc(a.cob)}</td><td class="n sep ${a.v > 0.5 ? 'bad' : ''}"><b>${eur(a.v)}</b></td>${hayG ? `<td class="n">${eur(a.g)}</td><td class="n">${eur(a.a)}</td>` : ''}<td class="n">${eur(a.o)}</td><td class="n">${eur(a.nv)}</td><td class="n">${a.p > 0.5 ? eur(a.p) : '<span class="muted">—</span>'}</td></tr>`).join('') || `<tr><td colspan="12"><div class="empty">Sin deuda con estos filtros.</div></td></tr>`}
        </tbody>${fr.length ? `<tfoot><tr>${mueve ? '<td></td>' : ''}<td>Total (${fr.length})</td><td colspan="4"></td><td class="n sep">${eur(v)}</td>${hayG ? `<td class="n">${eur(g)}</td><td class="n">${eur(v - g)}</td>` : ''}<td class="n">${eur(T('o'))}</td><td class="n">${eur(T('nv'))}</td><td class="n">${eur(T('p'))}</td></tr></tfoot>` : ''}</table></div></div>
    </div>`;
    const S = (id) => el.querySelector(id);
    RL.bindBarra(el, F, draw); RL.bindOrden(el, F, draw);
    cab.bind?.(el);
    S('#ds-corte').onchange = (e) => { F.corte = +e.target.value; cab.otra(); };
    for (const [id, k] of [['#ds-que', 'que'], ['#ds-am', 'am'], ['#ds-cobro', 'cobro']]) if (S(id)) S(id).onchange = (e) => { F[k] = e.target.value; draw(); };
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

/* ---------- planes de pago en las fichas ---------- */
const VIVO = (a) => a.estado === 'firmado' || (a.estado === 'aprobado' && a.datos?.sin_firma);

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
    .eq('company_id', EMPRESA()).eq('tipo', 'plan_pago').in('estado', ['firmado', 'aprobado']).or(`local_id.eq.${+localId},locales.cs.{${+localId}}`);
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
