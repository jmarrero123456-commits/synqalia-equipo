/* Synqalia · Red · Franquiciado de un local: persona, empresa, socios y sus otros locales.
   Los datos son las fichas de Personas y Empresas enlazadas a la etapa abierta del local (local_etapas.franq_*).
   Quién los ve lo decide el servidor (local_franquiciado → local_ve): un área manager, solo los de sus locales. */

import { limpiaNif, tipoNif } from './nif.js?v=20261223nif';

const limpia = (t) => { const s = String(t || '').trim(); const d = s.replace(/[^\d+]/g, ''); return d.replace(/\D/g, '').length >= 6 ? d : ''; };
const telHtml = (t, esc) => (limpia(t) ? `<a href="tel:${esc(limpia(t))}">${esc(t)}</a>` : esc(t || ''));
const mailHtml = (m, esc) => (/^[^@\s]+@[^@\s]+$/.test(m || '') ? `<a href="mailto:${encodeURIComponent(m).replace('%40', '@')}">${esc(m)}</a>` : esc(m || ''));

/* DNI o NIE con la letra mal. Un pasaporte u otro documento extranjero no tiene esa forma y se acepta (igual que en la base) */
export const dniMal = (t) => { const k = limpiaNif(t), n = tipoNif(k); return n === 'cif' || (/^(\d{7,8}|[XYZ]\d{7})[A-Z]?$/.test(k) && !n); };

export async function datosFranquiciado(id, C) {
  const { data, error } = await C.sb.rpc('local_franquiciado', { p_local: id });
  if (error) throw error;
  return data;
}

/* Línea de la cabecera: se ve en todas las pestañas del local. Si la persona no tiene teléfono o correo propio, sale el de la empresa o el del salón */
export function cabHtml(f, l, C) {
  const p = f?.persona, e = f?.empresa; if (!p && !e) return '';
  const esc = C.esc;
  const tel = p?.telefono || e?.telefono, mail = p?.email || e?.email;
  const telS = !tel && l.telefono, mailS = !mail && l.email;
  return `<span class="fq-cab">Franquiciado: <b>${esc((p || e).nombre)}</b>${tel || telS ? ` · ${telHtml(tel || telS, esc)}${telS ? ' (salón)' : ''}` : ''}${mail || mailS ? ` · ${mailHtml(mail || mailS, esc)}${mailS ? ' (salón)' : ''}` : ''}</span>`;
}

/* Los demás salones del mismo franquiciado, para pasar de uno a otro sin volver a la lista (se queda en la misma pestaña).
   Los cerrados no salen aquí: están en «Sus otros locales» de la pestaña Franquiciado. */
export function salonesHtml(f, l, C) {
  const est = new Map((C.S.salones || []).map((s) => [s.id, s.estado]));
  const otros = (f?.locales || []).filter((x) => ['explotacion', 'apertura'].includes(est.get(x.id)));
  if (!otros.length) return '';
  const esc = C.esc, todos = [...otros, l].sort((a, z) => String(a.nombre).localeCompare(String(z.nombre), 'es', { numeric: true }));
  return `<nav class="fq-sal" aria-label="Salones del mismo franquiciado"><b>Sus salones (${todos.length})</b>${todos.map((x) => (x.id === l.id ? `<span aria-current="page">${esc(x.nombre)}</span>` : `<a href="#local-${+x.id}">${esc(x.nombre)}</a>`)).join('')}</nav>`;
}

/* Qué le falta por completar a la ficha de un salón abierto (Jaime 22/12). Cada aviso lleva a la pestaña donde se rellena.
   A un autónomo no se le reclama el NIF, ni código postal a un local de fuera de España. */
export function faltan(f, l, franquicia) {
  if (l.estado !== 'explotacion') return [];
  const p = f?.persona, e = f?.empresa, x = [], es = !l.pais || l.pais === 'España';
  // [qué falta, pestaña, opción de la segunda fila]
  const fq = (t, sub = 'persona') => x.push([t, 'franquiciado', sub]), sal = (t) => x.push([t, 'resumen', 'datos']);
  if (franquicia && f) { // sin respuesta del servidor no se avisa de nada
    if (!p) fq('la persona franquiciada');
    else if (/[()]/.test(p.nombre) || !/\S\s+\S/.test(String(p.nombre).trim())) fq('el nombre completo de la persona');
    if (p || e) {
      if (!limpia(p?.telefono) && !limpia(e?.telefono)) fq('el teléfono del franquiciado');
      if (!p?.email && !e?.email) fq('el correo del franquiciado');
      if (p && 'dni' in p && !p.dni) fq('el DNI o NIE de la persona'); // solo le llega a quien puede cambiarlo
      if (p && 'domicilio' in p && !p.domicilio) fq('el domicilio de la persona');
    }
    if (!e) fq('la empresa', 'empresa');
    else if (es && !e.cif && !e.autonomo) fq('el CIF, NIF o NIE', 'empresa');
  }
  if (!l.direccion) sal('la dirección del salón');
  if (es && !l.cp) sal('el código postal');
  return x;
}

/* Repinta el aviso y los puntos de las pestañas sin tocar el formulario que se está rellenando */
export function repintaAviso(el, x, tab, sub, edita, C, ir) {
  const h = el.querySelector('#fq-av'); if (!h) return;
  h.innerHTML = avisoHtml(x, tab, sub, edita, C);
  const b = h.querySelector('[data-fqir]'); if (b) b.onclick = () => ir(b.dataset.fqir, b.dataset.fqsub);
  el.querySelectorAll('[data-tab]').forEach((t) => { t.querySelector('.fq-punto')?.remove(); if (x.some(([, k]) => k === t.dataset.tab)) t.insertAdjacentHTML('beforeend', PUNTO); });
}
const PUNTO = '<i class="fq-punto" role="img" aria-label="Faltan datos" title="Faltan datos"></i>';

const lista = (a) => (a.length > 1 ? a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1] : a[0]);
function avisoHtml(x, tab, sub, edita, C) {
  if (!x.length) return '';
  // si algo se rellena en lo que está abierto, no hace falta el botón; si no, lleva a lo primero que falte (antes, en esta misma pestaña)
  const ir = x.some(([, t, s]) => t === tab && s === sub) ? null : x.find(([, t]) => t === tab) || x[0];
  return `<div class="lc-note fq-falta" role="status"><span><b>Faltan datos por completar:</b> ${C.esc(lista(x.map(([t]) => t)))}.</span>${edita && ir ? `<button class="btn sm" data-fqir="${ir[1]}" data-fqsub="${ir[2]}">Completar</button>` : ''}</div>`;
}

export function fichaHtml(f, l, { edita, enlaza }, C) {
  const esc = C.esc;
  // t: 'p' persona u otro contacto (se puede escribir el nombre completo), 'e' empresa (CIF, NIF o NIE de quien contrata)
  const es = !l.pais || l.pais === 'España';
  const contacto = (x, t) => (edita
    ? `<form class="lc-grid" data-fqc="${x.id}">${t === 'p' ? `<label>Nombre y apellidos<input class="input" name="nombre" autocomplete="off" required value="${esc(x.nombre || '')}"></label>` : ''}${t === 'e' ? `<label>CIF / NIF / NIE<input class="input" name="cif" autocomplete="off" value="${esc(x.cif || '')}" data-antes="${esc(x.cif || '')}" ${es ? 'data-es' : ''} ${x.autonomo ? 'data-auto' : ''} placeholder="Sin CIF, NIF o NIE"></label>` : ''}${t === 'p' && 'dni' in x ? `<label>DNI / NIE<input class="input" name="dni" autocomplete="off" value="${esc(x.dni || '')}" data-antes="${esc(x.dni || '')}" ${es ? 'data-es' : ''} placeholder="Sin DNI o NIE"></label>` : ''}<label>Teléfono<input class="input" name="telefono" type="tel" autocomplete="off" value="${esc(x.telefono || '')}" placeholder="Sin teléfono"></label>
        <label>Correo<input class="input" name="email" type="email" autocomplete="off" value="${esc(x.email || '')}" placeholder="Sin correo"></label>
        ${t === 'p' && 'domicilio' in x ? `<label style="grid-column:1/-1">Domicilio<input class="input" name="domicilio" autocomplete="off" value="${esc(x.domicilio || '')}" placeholder="Calle, número, código postal y ciudad"></label>` : ''}${t === 'e' ? `<label style="grid-column:1/-1">Domicilio social<input class="input" name="direccion" autocomplete="off" value="${esc(x.direccion || '')}" placeholder="Calle, número, código postal y ciudad"></label>` : ''}
        <div style="align-self:end"><button class="btn">Guardar</button></div></form>`
    : `<div class="lc-grid"><label>Teléfono<span class="v">${telHtml(x.telefono, esc)}</span></label><label>Correo<span class="v">${mailHtml(x.email, esc)}</span></label></div>`);
  const accesos = (x) => (limpia(x.telefono) || x.email ? `<p class="fq-acc">${limpia(x.telefono) ? `<a class="btn primary" href="tel:${esc(limpia(x.telefono))}">Llamar</a>` : ''}${x.email ? `<a class="btn" href="mailto:${encodeURIComponent(x.email).replace('%40', '@')}">Escribir</a>` : ''}</p>` : '');
  const crea = (tablero, txt) => (edita ? `<form class="lc-form" data-fqn="${tablero}"><label class="field"><span>${txt}</span><input class="input" name="nombre" autocomplete="off" required></label><div><button class="btn primary">Añadir</button></div></form>` : '');
  const p = f?.persona, e = f?.empresa;
  const abre = (x, t) => ((C.S.items || []).some((i) => i.id === x.id) ? `<button class="btn ghost sm" data-open="${x.id}">${t}</button>` : '');
  return `<div class="card" data-sec="persona"><div class="fq-t"><h3>${p ? esc(p.nombre) : 'Persona franquiciada'}</h3>${p ? abre(p, 'Abrir en Personas') : ''}</div>
      ${p ? `${p.cargo ? `<p class="sub">${esc(p.cargo)}</p>` : ''}${accesos(p)}${contacto(p, 'p')}` : `<p class="sub">Falta indicar quién es la persona franquiciada de este local.</p>${crea('Personas', 'Nombre y apellidos')}`}</div>
    ${(f?.socios || []).map((s) => `<div class="card" data-sec="persona"><div class="fq-t"><h3>${esc(s.nombre)}</h3><span class="sub">Otro contacto de la empresa</span></div>${accesos(s)}${contacto(s, 'p')}</div>`).join('')}
    <div class="card" data-sec="empresa"><div class="fq-t"><h3>${e ? esc(e.nombre) : 'Empresa franquiciada'}</h3>${e ? abre(e, 'Abrir en Empresas') : ''}</div>
      ${e ? `${!edita && (e.cif || e.direccion) ? `<div class="lc-grid">${e.cif ? `<label>CIF / NIF / NIE<span class="v">${esc(e.cif)}</span></label>` : ''}${e.direccion ? `<label>Domicilio social<span class="v">${esc(e.direccion)}</span></label>` : ''}</div>` : ''}${contacto(e, 'e')}` : `<p class="sub">Falta indicar la empresa que tiene este local. Si contrata a su nombre, escribe el nombre de la persona.</p>${crea('Empresas', 'Nombre de la empresa')}`}</div>
    ${l.telefono || l.email ? `<div class="card" data-sec="persona"><h3>El salón</h3><div class="lc-grid"><label>Teléfono<span class="v">${telHtml(l.telefono, esc)}</span></label><label>Correo<span class="v">${mailHtml(l.email, esc)}</span></label></div><p class="sub" style="margin:6px 0 0">Se cambian en Ficha del local.</p></div>` : ''}
    ${(f?.locales || []).length ? `<div class="card" data-sec="otros"><h3>Sus otros locales (${f.locales.length})</h3><div class="fq-ls">${f.locales.map((l) => `<a href="#local-${l.id}">${esc(l.nombre)}</a>`).join('')}</div></div>` : ''}
    ${enlaza ? `<details class="card" data-sec="empresa"><summary style="cursor:pointer;font-weight:700">Cambiar la persona o la empresa de este local</summary>
      <form class="lc-form" id="fq-en" style="margin-top:10px">${selector('Personas', 'persona', 'Persona', p, C)}${selector('Empresas', 'empresa', 'Empresa', e, C)}
      <div><button class="btn primary">Guardar</button></div></form><p class="sub">Si no está en la lista, créala antes en Red, en Personas o en Empresas, con el tipo «Franquiciado».</p></details>` : ''}`;
}

function selector(tablero, name, txt, actual, C) {
  const b = (C.S.boards || []).find((x) => x.space_id === 'agenda' && x.name === tablero);
  const l = (C.S.items || []).filter((i) => b && i.board_id === b.id && !i.parent_id && (i.data?.tipo === 'Franquiciado' || i.id === actual?.id))
    .sort((a, z) => String(a.name).localeCompare(String(z.name), 'es'));
  if (actual && !l.some((i) => i.id === actual.id)) l.unshift({ id: actual.id, name: actual.nombre });
  return `<label class="field"><span>${txt}</span><select class="input" name="${name}"><option value="">Sin indicar</option>${l.map((i) => `<option value="${i.id}" ${i.id === actual?.id ? 'selected' : ''}>${C.esc(i.name)}</option>`).join('')}</select></label>`;
}

export function css() {
  if (document.getElementById('fq-css')) return;
  const s = document.createElement('style'); s.id = 'fq-css';
  s.textContent = `.fq-sal { display:flex; gap:6px; align-items:center; flex-wrap:wrap; font-size:13px; } .fq-sal b { margin-right:4px; } .fq-sal a, .fq-sal span { border:1px solid var(--line); border-radius:999px; padding:5px 12px; background:var(--panel); color:var(--ink); text-decoration:none; } .fq-sal a:hover { border-color:var(--accent); } .fq-sal span { background:var(--accent); border-color:var(--accent); color:var(--panel); font-weight:700; }
  @media (max-width:860px) { .fq-sal { flex-wrap:nowrap; overflow-x:auto; scrollbar-width:none; } .fq-sal > * { flex:none; } .fq-sal a, .fq-sal span { padding:9px 13px; } }
  .fq-cab a { color:inherit; text-decoration:underline; } .fq-punto { display:inline-block; width:8px; height:8px; border-radius:50%; background:#e08a00; margin-left:6px; vertical-align:middle; } .fq-t { display:flex; gap:8px; align-items:center; justify-content:space-between; flex-wrap:wrap; }
  .fq-acc a { text-decoration:none; } .fq-acc { display:flex; gap:8px; flex-wrap:wrap; margin:6px 0; } .fq-ls { display:flex; gap:4px 16px; flex-wrap:wrap; }`;
  document.head.appendChild(s);
}

export function bind(el, id, C, again) {
  el.querySelectorAll('[data-fqc] [name=cif], [data-fqc] [name=dni]').forEach((i) => i.oninput = () => i.setCustomValidity(''));
  el.querySelectorAll('[data-fqc]').forEach((f) => f.onsubmit = async (ev) => {
    ev.preventDefault();
    // Letra de control solo en España y si se ha cambiado: lo ya cargado no bloquea guardar el teléfono o el correo
    const ci = f.elements.cif, cif = limpiaNif(ci?.value);
    const cambia = !!ci && cif !== limpiaNif(ci.dataset.antes), tipo = tipoNif(cif);
    const persona = tipo ? tipo !== 'cif' : !!ci && 'auto' in ci.dataset; // su NIF no se guarda en Empresas
    if (cambia && cif && 'es' in ci.dataset && !tipo) {
      ci.setCustomValidity('Revisa el CIF, NIF o NIE: la letra o algún número no cuadra'); ci.reportValidity(); return;
    }
    const di = f.elements.dni;
    if (di && 'es' in di.dataset && limpiaNif(di.value) !== limpiaNif(di.dataset.antes) && dniMal(di.value)) {
      di.setCustomValidity('Revisa el DNI o NIE: la letra o algún número no cuadra'); di.reportValidity(); return;
    }
    const d = new FormData(f), item = +f.dataset.fqc, tel = String(d.get('telefono')).trim(), mail = String(d.get('email')).trim().toLowerCase();
    const { error } = await C.sb.rpc('local_franquiciado_contacto', { p_local: id, p_item: item, p_telefono: tel, p_email: mail, ...(d.has('nombre') ? { p_nombre: String(d.get('nombre')) } : {}), ...(d.has('cif') ? { p_cif: String(d.get('cif')) } : {}),
      ...Object.fromEntries(['dni', 'domicilio', 'direccion'].filter((k) => d.has(k)).map((k) => ['p_' + k, String(d.get(k))])) });
    if (error) return C.err(error);
    const it = (C.S.items || []).find((i) => i.id === item);
    if (it) { it.data = { ...it.data, telefono: tel, email: mail, ...(cambia ? { cif: persona ? '' : cif } : {}), ...(d.has('dni') ? { dni: limpiaNif(d.get('dni')) } : {}),
      ...Object.fromEntries(['domicilio', 'direccion'].filter((k) => d.has(k)).map((k) => [k, String(d.get(k)).trim().replace(/\s+/g, ' ')])) }; if (d.has('nombre')) it.name = String(d.get('nombre')).trim(); }
    C.toast('Guardado'); again();
  });
  el.querySelectorAll('[data-fqn]').forEach((f) => f.onsubmit = async (ev) => {
    ev.preventDefault(); const bt = f.querySelector('button'); bt.disabled = true;
    const { error } = await C.sb.rpc('local_franquiciado_crear', { p_local: id, p_tablero: f.dataset.fqn, p_nombre: String(new FormData(f).get('nombre')) });
    if (error) { bt.disabled = false; return C.err(error); }
    C.toast('Añadido'); again();
  });
  const en = el.querySelector('#fq-en');
  if (en) en.onsubmit = async (ev) => {
    ev.preventDefault(); const d = new FormData(en);
    const { error } = await C.sb.rpc('local_franquiciado_enlazar', { p_local: id, p_persona: +d.get('persona') || null, p_empresa: +d.get('empresa') || null });
    if (error) return C.err(error);
    C.toast('Guardado'); again();
  };
}
