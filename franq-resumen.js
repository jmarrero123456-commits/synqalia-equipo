/* Synqalia · Franquicias · Resumen con alarmas
   Lo que hay que mover, no la lista de salones: pendientes, deuda por franquiciado, fichas de Google por debajo
   de 4,5 sin gestionar este mes, salones con atención especial, compras por debajo del objetivo y contratos que vencen.
   Todo llega en una sola lectura (franq_resumen). El servidor decide qué salones ve cada uno; aquí solo se agrupa. */

import * as RL from './red-lista.js?v=20261224fqc';
import { trimTxt, abrirObjetivos } from './compras-objetivos.js?v=20261224fqc';

let C;
const esc = (s) => C.esc(s);
const isAdmin = () => C.S.me?.role === 'admin';
const NF = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' });
const eur = (n) => NF.format(Math.round(+n || 0)) + ' €';
const fd = (d) => (d ? C.fmtD(String(d).slice(0, 10)) : '');
const nota1 = (n) => (+n).toFixed(1).replace('.', ',');
const pl = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const PROV = { central: 'Central de compras', loreal: "L'Oréal", wella: 'Wella', ghd: 'GHD' };
const ACUERDO = { bonificacion: 'Bonificación de royalty', plan_pago: 'Plan de pago', gestion_google: 'Gestión de la ficha de Google', renovacion: 'Renovación de contrato', conjunto: 'Acuerdo conjunto' };
const PETICION = { alta: 'Alta de salón', apertura: 'Apertura', cierre: 'Cierre' };
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/* Reglas de las alarmas */
export const NOTA_MIN = 4.5;                 // por debajo, la ficha de Google pide gestión cada mes
const NOTA_SENAL = 4;                        // por debajo, cuenta como señal de atención especial
const DEUDA_180 = 500, DEUDA_VENCIDA = 3000; // deuda que cuenta como señal
const DIAS_CONTRATO = 180;                   // contrato que vence pronto
const COMPRAS_ROJO = 0.7;                    // compra sobre el objetivo; el servidor solo manda las de menos del 85 %
const TOPE = 6;                              // filas a la vista antes de «Ver todos»

const masDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/* Cuentas del Resumen, sin pantalla: mismos datos y área manager elegido → listas de cada bloque. */
export function calcular(D, am = '') {
  const L = new Map(D.locales.map((l) => [l.id, l]));
  const locales = D.locales.filter((l) => !am || l.am_email === am);
  const mios = new Set(locales.map((l) => l.id)); const claves = new Set(locales.map((l) => l.clave));
  const deuda = D.deuda.filter((d) => !am || d.am_email === am);
  const pendientes = D.pendientes.filter((p) => !am || mios.has(p.local_id));

  const fr = new Map();
  for (const d of deuda) {
    const f = fr.get(d.clave) || { clave: d.clave, nombre: d.franq, vencida: 0, mas180: 0, plan: 0, salones: new Set(), manos: new Set() };
    f.vencida += +d.vencida || 0; f.mas180 += +d.mas180 || 0; f.plan += +d.plan_vencido || 0; f.salones.add(d.local_id || d.salon); if (d.manos) f.manos.add(d.manos);
    fr.set(d.clave, f);
  }
  const franquiciados = [...fr.values()].filter((f) => f.vencida > 0 || f.mas180 > 0 || f.plan > 0).sort((a, z) => z.vencida - a.vencida);

  const compras = D.compras.flatMap((c) => c.filas.filter((f) => !am || claves.has(f.clave)).map((f) => ({ ...f, proveedor: c.proveedor, anio: c.anio, trimestre: c.trimestre, p: f.actual / f.objetivo })))
    .sort((a, z) => a.p - z.p);
  const comprasRojo = new Map(); for (const c of compras) if (c.p < COMPRAS_ROJO && !comprasRojo.has(c.clave)) comprasRojo.set(c.clave, c);

  const bajas = locales.filter((l) => l.nota != null && +l.nota < NOTA_MIN).sort((a, z) => a.nota - z.nota || (z.resenas || 0) - (a.resenas || 0));
  const porGestionar = bajas.filter((l) => !l.gestion?.mes); const gestionadas = locales.filter((l) => l.nota != null && l.gestion?.mes);

  const limite = masDias(D.hoy, DIAS_CONTRATO);
  const enMarcha = new Set(D.pendientes.filter((p) => p.tipo === 'accion' && /renovaci/i.test(p.texto || '')).map((p) => p.local_id));
  const contratos = locales.filter((l) => l.fin && l.fin <= limite).sort((a, z) => a.fin.localeCompare(z.fin)).map((l) => ({ ...l, vencido: l.fin < D.hoy, marcha: enMarcha.has(l.id) }));

  const dl = new Map(); for (const d of deuda) if (d.local_id) { const x = dl.get(d.local_id) || { v: 0, m: 0, p: 0 }; x.v += +d.vencida || 0; x.m += +d.mas180 || 0; x.p += +d.plan_vencido || 0; dl.set(d.local_id, x); }
  const atencion = locales.map((l) => {
    const s = [], d = dl.get(l.id), c = comprasRojo.get(l.clave);
    if (d && d.m > DEUDA_180) s.push(['bad', `Deuda +180 días: ${eur(d.m)}`]); else if (d && d.v > DEUDA_VENCIDA) s.push(['bad', `Deuda vencida: ${eur(d.v)}`]);
    if (d && d.p > 0) s.push(['bad', 'Plan de pagos sin pagar']);
    if (l.fin && l.fin < D.hoy) s.push(['bad', 'Contrato vencido']); else if (l.fin && l.fin <= limite) s.push(['warn', `Contrato hasta el ${fd(l.fin)}`]);
    if (c) s.push(['bad', `Compras: ${Math.round(c.p * 100)} % del objetivo`]);
    if (l.nota != null && +l.nota < NOTA_SENAL) s.push(['warn', `Google ${nota1(l.nota)}`]);
    return { ...l, senales: s, deuda: d?.v || 0 };
  }).filter((l) => l.senales.length > 1).sort((a, z) => z.senales.length - a.senales.length || z.deuda - a.deuda);

  return { L, locales, pendientes, franquiciados, compras, porGestionar, gestionadas, contratos, atencion,
    vencida: deuda.reduce((t, d) => t + (+d.vencida || 0), 0), mas180: deuda.reduce((t, d) => t + (+d.mas180 || 0), 0),
    sinFecha: locales.filter((l) => !l.fin).length, sinNota: locales.filter((l) => l.nota == null).length };
}

function css() {
  if (document.getElementById('fr-css')) return;
  const s = document.createElement('style'); s.id = 'fr-css';
  s.textContent = `
  .fr-k { display:grid; grid-template-columns:repeat(auto-fit,minmax(165px,1fr)); gap:10px; margin-bottom:10px; }
  .fr-k button { text-align:left; font:inherit; color:inherit; background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:9px 12px; cursor:pointer; display:grid; gap:2px; align-content:start; }
  .fr-k button:hover { border-color:var(--ink); } .fr-k span, .fr-k small { font-size:12.5px; color:var(--muted); } .fr-k b { font-size:22px; font-variant-numeric:tabular-nums; } .fr-k .bad { color:var(--bad); }
  .fr-g { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:10px; align-items:start; } .fr-g > .w { grid-column:1/-1; } .fr-col { display:flex; flex-direction:column; gap:10px; min-width:0; align-self:stretch; } .fr-col > :last-child { flex:1; }
  .fr-2l { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; }
  .fr-c details { margin-top:10px; } .fr-c summary { cursor:pointer; font-weight:600; font-size:13.5px; }
  .fr-c { scroll-margin-top:12px; min-width:0; } .fr-c h3 { margin:0; } .fr-c h4 { margin:14px 0 4px; font-size:14px; }
  .fr-h { display:flex; flex-wrap:wrap; gap:4px 14px; align-items:baseline; justify-content:space-between; } .fr-c .sub { margin:2px 0 6px; }
  .fr-o { overflow-x:auto; }
  table.fr-t { width:100%; border-collapse:collapse; font-size:13.5px; }
  table.fr-t th { text-align:left; font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--muted); padding:6px 8px 6px 0; border-bottom:1px solid var(--line); white-space:nowrap; }
  table.fr-t td { padding:7px 8px 7px 0; border-bottom:1px solid var(--line); vertical-align:middle; } table.fr-t tr:last-child td { border-bottom:0; }
  table.fr-t .n { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; } table.fr-t small { display:block; color:var(--muted); font-size:12px; }
  table.fr-t tr[data-ir] { cursor:pointer; } table.fr-t tr[data-ir]:hover td { background:var(--soft); }
  table.fr-t a { font-weight:600; } table.fr-t td { overflow-wrap:normal; word-break:normal; } table.fr-t td:first-child { min-width:112px; }
  .band .fr-am { color:#fff; } .band .fr-am span { color:inherit; opacity:.85; }
  .fr-p { display:inline-block; margin:1px 4px 1px 0; padding:1px 8px; border-radius:999px; font-size:12.5px; font-weight:600; background:var(--soft); color:var(--muted); white-space:nowrap; }
  .fr-p.bad { background:color-mix(in srgb, var(--bad) 12%, var(--panel)); color:var(--bad); } .fr-p.warn { background:color-mix(in srgb, var(--warn) 14%, var(--panel)); color:color-mix(in srgb, var(--warn) 82%, var(--ink)); } .fr-p.ok { background:color-mix(in srgb, var(--ok) 13%, var(--panel)); color:var(--ok); }
  @media (max-width:640px) { table.fr-t .mo { display:none; } #fr-cerrados .btn { white-space:normal; max-width:96px; padding:4px 8px; } .fr-2l { -webkit-line-clamp:4; } }
  @media (max-width:1000px) { .fr-g { grid-template-columns:minmax(0,1fr); } .fr-col { display:contents; } #fr-pend { order:1; } #fr-deuda { order:2; } #fr-google { order:3; } #fr-atencion { order:4; } #fr-contratos { order:5; } #fr-compras { order:6; } #fr-cerrados { order:7; } }
  @media (max-width:640px) { .fr-k { grid-template-columns:repeat(2,minmax(0,1fr)); } }
  `;
  document.head.appendChild(s);
}

export async function renderResumenFranquicias(el, sid, ctx) {
  C = ctx || C; css(); RL.css();   // el desplegable de área manager usa los estilos comunes de las listas
  C.S.cobAbre = false;   // Compras vuelve a abrirse por su lista, no por los objetivos
  const titulo = C.space(sid)?.name || 'Franquicias';
  if (!el.querySelector('#fr-pend')) el.innerHTML = `<div class="page">${C.headHtml(titulo, 'Cargando…')}</div>`;   // si ya se ve, se refresca sin parpadeo
  const [{ data: D, error }, GC] = await Promise.all([C.sb.rpc('franq_resumen'), C.sb.rpc('google_cerrados_lista').then((r) => r, () => ({ data: [] }))]);
  const CERR = Array.isArray(GC?.data) ? GC.data : [];   // salones cerrados con la ficha de Google abierta (Jaime 22/12)
  if (C.S.view?.kind !== 'space' || C.S.view.id !== sid) return;   // se ha cambiado de pantalla mientras cargaba
  if (error || !D) { el.innerHTML = `<div class="page">${C.headHtml(titulo, '')}<div class="card"><h3>No se ha podido cargar el Resumen</h3><p class="sub">${esc(error?.message || 'Vuelve a abrir la pestaña.')}</p></div></div>`; C.bindMenu?.(el); return; }
  const F = (C.S.frF ||= { am: '', ver: {} });
  const ams = [...new Map(D.locales.filter((l) => l.am_email).map((l) => [l.am_email, l.am || l.am_email])).entries()].sort((a, z) => String(a[1]).localeCompare(String(z[1])));
  if (F.am && !ams.some(([e]) => e === F.am)) F.am = '';
  const mes = MESES[+D.hoy.slice(5, 7) - 1]; const mesQueViene = MESES[+D.hoy.slice(5, 7) % 12];

  const draw = () => {
    const R = calcular(D, F.am); const nomL = (id) => R.L.get(id)?.nombre || '';
    const varios = ams.length > 1 && !F.am;                         // «Lo lleva» solo si hay más de un área manager a la vista
    const corta = (k, l, n = TOPE) => (F.ver[k] ? l : l.slice(0, n));
    const mas = (k, l, n = TOPE) => (l.length > n ? `<a href="#" data-ver="${k}">${F.ver[k] ? 'Ver menos' : `Ver los ${l.length}`}</a>` : '');
    const card = (k, t, sub, cuerpo, enlace = '', cls = '') => `<section class="card fr-c ${cls}" id="fr-${k}"><div class="fr-h"><h3>${t}</h3><span>${enlace}</span></div>${sub ? `<p class="sub">${sub}</p>` : ''}${cuerpo}</section>`;
    const tabla = (head, filas, vacio) => (filas.length ? `<div class="fr-o"><table class="fr-t"><thead><tr>${head}</tr></thead><tbody>${filas.join('')}</tbody></table></div>` : `<div class="empty">${vacio}</div>`);
    const p = (cls, t) => `<span class="fr-p ${cls}">${esc(t)}</span>`;
    const fila = (id, tab, celdas) => `<tr ${id ? `data-ir="${id}" data-t="${tab}"` : ''}>${celdas}</tr>`;
    const salon = (l) => `<td><a href="#local-${l.id}" data-salon>${esc(l.nombre)}</a><small>${esc(l.franq || '')}</small></td>`;
    const cab = (...x) => x.map((t) => (Array.isArray(t) ? `<th class="${t[1] ?? 'n'}">${t[0]}</th>` : `<th>${t}</th>`)).join('');

    const deciden = R.pendientes.filter((x) => x.decide).length; const tarde = R.pendientes.filter((x) => x.fecha && x.fecha < D.hoy).length;
    const pend = corta('pend', R.pendientes).map((x) => {
      const t = x.tipo === 'acuerdo' ? `${ACUERDO[x.clase] || 'Acuerdo'} por aprobar` : x.tipo === 'peticion' ? `${PETICION[x.clase] || 'Petición'}: petición por aprobar` : x.texto;
      const cuando = x.decide ? p('bad', 'Espera tu decisión') : x.fecha ? (x.fecha < D.hoy ? p('bad', `Venció el ${fd(x.fecha)}`) : x.fecha <= masDias(D.hoy, 7) ? p('warn', fd(x.fecha)) : esc(fd(x.fecha))) : x.tipo === 'acuerdo' || x.tipo === 'peticion' ? 'Espera aprobación' : 'Sin fecha';
      const cel = `<td>${x.tipo === 'acuerdo' ? `<a href="acuerdos.html?id=${encodeURIComponent(x.id)}">${esc(t)}</a>` : `<b class="fr-2l" title="${esc(t)}">${esc(t)}</b>`}<small>${esc(x.local || nomL(x.local_id))}</small></td><td>${esc(x.mio ? 'Tú' : x.quien || 'Sin asignar')}</td><td data-v="${x.decide ? '0000' : x.fecha || '9999'}">${cuando}</td>`;
      if (x.tipo === 'acuerdo') return `<tr>${cel}</tr>`;
      if (x.tipo === 'peticion') return `<tr data-ira="locales-${sid}" data-ir>${cel}</tr>`;
      return fila(x.local_id, x.tipo === 'retro' ? 'retro' : 'historial', cel);
    });
    const deu = corta('deuda', R.franquiciados).map((f) => `<tr data-ir data-fr="${esc(f.clave)}" data-nom="${esc(f.nombre)}"><td><a href="#deuda-${sid}" data-fra>${esc(f.nombre)}</a><small>${pl(f.salones.size, 'salón', 'salones')}</small></td><td class="n"><b>${eur(f.vencida)}</b></td><td class="n">${f.mas180 > 0 ? eur(f.mas180) : '—'}</td><td class="mo">${f.manos.size ? [...f.manos].map((m) => p('', m)).join('') : p('warn', 'Sin asignar')}</td></tr>`);
    const goo = corta('google', R.porGestionar).map((l) => fila(l.id, 'google', `${salon(l)}<td class="n"><b>${nota1(l.nota)}</b></td><td class="n mo">${NF.format(l.resenas || 0)}</td><td class="mo" data-v="${l.gestion?.fecha || '0'}">${l.gestion ? `${esc(fd(l.gestion.fecha))} · ${esc((l.gestion.como || '').toLowerCase())}` : 'Nunca'}</td>${varios ? `<td class="mo">${esc(l.am || 'Nadie')}</td>` : ''}<td class="n"><button class="btn sm" data-gest>Gestionar</button></td>`));
    const hechas = corta('hechas', R.gestionadas).map((l) => fila(l.id, 'google', `${salon(l)}<td class="n"><b>${nota1(l.nota)}</b></td><td style="white-space:normal">${esc(l.gestion.como || 'Conversación')}: ${esc(l.gestion.texto || 'sin texto')}<small>${esc(l.gestion.autor || '')} · ${esc(fd(l.gestion.fecha))}</small></td><td>${+l.nota < NOTA_MIN ? `El 1 de ${mesQueViene}` : 'Ya está en ' + nota1(NOTA_MIN)}</td>`));
    const ate = corta('atencion', R.atencion).map((l) => fila(l.id, 'resumen', `${salon(l)}<td data-v="${l.senales.length}" style="white-space:normal">${l.senales.map(([c, t]) => p(c, t)).join('')}</td><td class="mo" data-v="${l.contacto || '0'}">${l.contacto ? esc(fd(l.contacto)) : 'Sin anotar'}</td>${varios ? `<td class="mo">${esc(l.am || 'Nadie')}</td>` : ''}`));
    const com = corta('compras', R.compras).map((c) => `<tr><td><b>${esc(c.nombre)}</b></td><td>${esc(PROV[c.proveedor] || c.proveedor)}<small>${esc(trimTxt(c.anio, c.trimestre))}</small></td><td class="n">${eur(c.actual)}</td><td class="n">${eur(c.objetivo)}</td><td class="n" data-v="${c.p}">${p(c.p < COMPRAS_ROJO ? 'bad' : 'warn', Math.round(c.p * 100) + ' %')}</td></tr>`);
    const sinObj = D.compras.filter((c) => !c.aprobados); const conObj = D.compras.filter((c) => c.aprobados);
    const porAprobar = sinObj.length ? `<p class="sub" style="margin:8px 0 0">Sin objetivos aprobados todavía, así que no dan alarma: ${sinObj.map((c) => (isAdmin() ? `<a href="#compras-${sid}" data-obj="${c.proveedor}|${c.anio}|${c.trimestre}">${esc(PROV[c.proveedor])}, ${esc(trimTxt(c.anio, c.trimestre))}</a>` : esc(PROV[c.proveedor]))).join(' · ')}.</p>` : '';
    const con = corta('contratos', R.contratos, 4).map((l) => fila(l.id, 'resumen', `${salon(l)}<td data-v="${l.fin}">${p(l.vencido ? 'bad' : 'warn', (l.vencido ? 'Venció el ' : '') + fd(l.fin))}</td><td>${l.marcha ? 'En marcha' : 'Sin empezar'}</td>`));

    /* Franquicias cerradas con la ficha de Google abierta: incumple el acuerdo, hay que pedir al ex franquiciado que la cierre */
    const mapa = (pid) => `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(pid)}`;
    const cerr = CERR.filter((g) => !F.am || g.am_email === F.am);
    const EST = { OPERATIONAL: ['bad', 'Abierta en Google'], CLOSED_TEMPORARILY: ['warn', 'Cerrada «temporalmente» en Google'] };
    const filaCerr = (g) => {
      const e = EST[g.estado_google];
      const google = g.busqueda === 'dudosa'
        ? `${p('warn', '¿Cuál es la suya?')}${(g.candidatos || []).filter((c) => c.estado === 'OPERATIONAL' || c.estado === 'CLOSED_TEMPORARILY').map((c) => `<small><a href="${esc(mapa(c.place_id))}" target="_blank" rel="noopener">${esc(c.nombre)}</a> · ${esc(c.direccion || '')} <button class="btn sm ghost" data-gc="es_esta" data-l="${g.local_id}" data-p="${esc(c.place_id)}">Es esta</button></small>`).join('')}`
        : `${e ? p(e[0], e[1]) : ''}<small>${g.place_id ? `<a href="${esc(mapa(g.place_id))}" target="_blank" rel="noopener">${esc(g.titulo || 'Ver la ficha en Google Maps')}</a>` : ''}${g.comprobado_at ? ' · comprobado el ' + esc(fd(g.comprobado_at)) : ''}</small>`;
      return `<tr><td><a href="#local-${g.local_id}" data-salon-c="${g.local_id}">${esc(g.nombre)}</a><small>${esc([g.dni, g.ciudad].filter(Boolean).join(' · '))}</small></td><td style="white-space:normal">${google}</td><td class="mo">${esc(g.franq || '—')}</td>${varios ? `<td class="mo">${esc(g.am || 'Nadie')}</td>` : ''}
        <td class="n" style="white-space:normal">${g.busqueda === 'dudosa' ? '' : '<button class="btn sm" data-gc="cerrada" data-l="' + g.local_id + '">Ya la ha cerrado</button> '}<button class="btn sm ghost" data-gc="no_es" data-l="${g.local_id}">No es la suya</button></td></tr>`;
    };
    const abiertas = cerr.filter((g) => g.busqueda !== 'dudosa'); const dudosas = cerr.filter((g) => g.busqueda === 'dudosa');
    const cabCerr = cab('Salón', 'En Google', ['Ex franquiciado', 'mo'], ...(varios ? [['Lo lleva', 'mo']] : []), '');
    const cardCerr = cerr.length ? card('cerrados', 'Salones cerrados con la ficha de Google abierta', 'Pide al ex franquiciado que la cierre (Perfil de Empresa › Editar perfil › Cerrar o quitar esta empresa). Se vuelve a comprobar cada mes.',
      tabla(cabCerr, corta('cerrados', abiertas).map(filaCerr), 'Ninguna confirmada.')
      + (dudosas.length ? `<details ${F.dudosas ? 'open' : ''} id="fr-dud"><summary>${pl(dudosas.length, 'salón cerrado', 'salones cerrados')} sin saber cuál es su ficha</summary><div class="fr-h"><p class="sub">Elige la suya entre las que propone Google, o descártala.</p>${mas('dudosas', dudosas)}</div>${tabla(cabCerr, corta('dudosas', dudosas).map(filaCerr), '')}</details>` : ''), mas('cerrados', abiertas), 'w') : '';
    const k = (id, t, v, s, bad) => `<button type="button" data-k="${id}"><span>${t}</span><b class="${bad ? 'bad' : ''}">${v}</b><small>${s}</small></button>`;
    const rojo = R.compras.filter((c) => c.p < COMPRAS_ROJO).length; const vencidos = R.contratos.filter((c) => c.vencido).length;
    el.innerHTML = `<div class="page">${C.headHtml(titulo, isAdmin() ? 'Lo que hay que mover en toda la red de franquicias' : 'Lo que tienes que mover con tus franquiciados', ams.length > 1 ? `<label class="rl-f fr-am"><span>Área manager</span><select class="input" id="fr-am"><option value="">Todos</option>${ams.map(([e, n]) => `<option value="${esc(e)}" ${e === F.am ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : '')}
      <div class="fr-k">
        ${k('deuda', 'Deuda vencida', eur(R.vencida), `${eur(R.mas180)} de más de 180 días`, R.vencida > 0)}
        ${k('atencion', 'Atención especial', R.atencion.length, R.atencion.length === 1 ? 'salón con dos señales o más' : 'salones con dos señales o más', R.atencion.length)}
        ${k('google', `Google por debajo de ${nota1(NOTA_MIN)}`, R.porGestionar.length, `${pl(R.gestionadas.length, 'gestionada', 'gestionadas')} en ${mes}`, R.porGestionar.length)}
        ${k('compras', 'Compras muy por debajo', conObj.length ? rojo : '—', conObj.length ? `menos del ${COMPRAS_ROJO * 100} % del objetivo` : 'sin objetivos aprobados', rojo)}
        ${k('contratos', 'Contratos que vencen', R.contratos.length, vencidos ? `${pl(vencidos, 'ya vencido', 'ya vencidos')}` : 'en los próximos 6 meses', vencidos)}
        ${abiertas.length ? k('cerrados', 'Cerrados con ficha', abiertas.length, 'aún abiertos en Google', true) : ''}
      </div>
      <div class="fr-g">
        <div class="fr-col">
        ${card('pend', 'Pendientes', deciden || tarde ? [deciden ? pl(deciden, 'espera tu decisión', 'esperan tu decisión') : '', tarde ? pl(tarde, 'pasado de fecha', 'pasados de fecha') : ''].filter(Boolean).join(' · ') : '', tabla(cab('Asunto', 'Quién', 'Para cuándo'), pend, 'Nada pendiente.'), mas('pend', R.pendientes))}
        ${card('compras', 'Compras por debajo del objetivo', conObj.length ? 'Último trimestre cerrado con sus tres meses cargados.' : '', (conObj.length ? tabla(cab('Franquiciado', 'Proveedor', ['Comprado'], ['Objetivo'], ['Cumple']), com, 'Nadie por debajo del 85 % de su objetivo.') : '') + porAprobar, mas('compras', R.compras) || (isAdmin() ? `<a href="#compras-${sid}" data-obj="">Ver objetivos</a>` : ''))}
        </div>
        <div class="fr-col">
        ${card('deuda', 'Deuda por franquiciado', D.corte ? `Pulsa un franquiciado para abrir su deuda. Corte del ${fd(D.corte)}.` : '', tabla(cab('Franquiciado', ['Vencida'], ['Más de 180 días'], ['En manos de', 'mo']), deu, D.corte ? 'Sin deuda vencida.' : 'Aún no hay ningún corte de deuda cargado.'), mas('deuda', R.franquiciados))}
        ${card('contratos', 'Contratos que vencen', 'Vencidos o a menos de 6 meses.' + (R.sinFecha ? ` ${pl(R.sinFecha, 'salón no tiene', 'salones no tienen')} anotado el fin de contrato.` : ''), tabla(cab('Salón', 'Fin de contrato', 'Renovación'), con, 'Ninguno con fecha en los próximos 6 meses.'), mas('contratos', R.contratos, 4))}
        </div>
        ${card('google', `Fichas de Google por debajo de ${nota1(NOTA_MIN)}`, 'Primero la nota más baja. Al registrar la gestión, la ficha sale de esta lista hasta el mes siguiente.', tabla(cab('Salón', ['Nota'], ['Reseñas', 'n mo'], ['Última gestión', 'mo'], ...(varios ? [['Lo lleva', 'mo']] : []), ''), goo, R.gestionadas.length ? `Todas gestionadas en ${mes}.` : 'Ninguna ficha por debajo.') + (hechas.length ? `<div class="fr-h"><h4>Gestionadas en ${mes}</h4>${mas('hechas', R.gestionadas)}</div>${tabla(cab('Salón', ['Nota'], 'Qué se hizo', 'Vuelve a salir'), hechas, '')}` : '') + (R.sinNota ? `<p class="sub" style="margin:8px 0 0">${pl(R.sinNota, 'salón no tiene', 'salones no tienen')} todavía nota de Google leída y no ${R.sinNota === 1 ? 'sale' : 'salen'} aquí.</p>` : ''), mas('google', R.porGestionar), 'w')}
        ${card('atencion', 'Salones con atención especial', 'Un salón entra cuando coinciden dos señales o más: deuda, plan de pagos, contrato, compras o Google.', tabla(cab('Salón', 'Por qué está aquí', ['Último contacto', 'mo'], ...(varios ? [['Lo lleva', 'mo']] : [])), ate, 'Ningún salón con dos señales.'), mas('atencion', R.atencion), 'w')}
        ${cardCerr}
      </div></div>`;

    C.bindMenu?.(el);
    const sel = el.querySelector('#fr-am'); if (sel) sel.onchange = () => { F.am = sel.value; draw(); };
    el.querySelectorAll('[data-gc]').forEach((b) => b.onclick = async () => {
      const acc = b.dataset.gc; let nota = null;
      if (acc === 'cerrada') { nota = prompt('¿Cómo ha quedado? (por ejemplo: «hablado con el ex franquiciado, la cierra esta semana»)', ''); if (nota === null) return; }
      if (acc === 'no_es' && !(await C.confirmBox('No es la suya', 'Esta ficha deja de vigilarse para este salón.'))) return;
      b.disabled = true;
      const { error: e2 } = await C.sb.rpc('google_cerrado_resolver', { p_local: +b.dataset.l, p_accion: acc, p_nota: nota, p_place: b.dataset.p || null });
      if (e2) { b.disabled = false; return C.err(e2); }
      C.toast(acc === 'cerrada' ? 'Anotado: se vuelve a comprobar en Google el mes que viene' : acc === 'es_esta' ? 'Ficha elegida: se comprueba en la próxima pasada' : 'Quitada de la lista');
      const i = CERR.findIndex((g) => g.local_id === +b.dataset.l); if (i >= 0) CERR.splice(i, 1); draw();
    });
    const dud = el.querySelector('#fr-dud'); if (dud) dud.ontoggle = () => { F.dudosas = dud.open; };
    el.querySelectorAll('[data-ver]').forEach((a) => a.onclick = (e) => { e.preventDefault(); const q = a.dataset.ver; F.ver[q] = !F.ver[q]; draw(); });
    el.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => el.querySelector('#fr-' + b.dataset.k)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    el.querySelectorAll('[data-obj]').forEach((a) => a.onclick = (e) => { e.preventDefault(); const [prov, anio, trim] = a.dataset.obj.split('|'); abrirObjetivos(C, sid, prov ? { prov, anio: +anio, trim: +trim } : null); });
    el.querySelectorAll('tr[data-ir]').forEach((tr) => tr.onclick = (e) => {
      if (e.target.closest('a')) e.preventDefault();
      if (tr.dataset.ira) location.hash = tr.dataset.ira;
      else if (tr.dataset.fr) { C.S.ddFranq = { clave: tr.dataset.fr, nombre: tr.dataset.nom }; location.hash = 'deuda-' + sid; }
      else { C.S.lcTab = tr.dataset.t; location.hash = 'local-' + tr.dataset.ir; }
    });
  };
  draw();
}
