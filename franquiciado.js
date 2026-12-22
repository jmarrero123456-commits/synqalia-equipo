/* Synqalia · Red · Franquiciado de un local: persona, empresa, socios y sus otros locales.
   Los datos son las fichas de Personas y Empresas enlazadas a la etapa abierta del local (local_etapas.franq_*).
   Quién los ve lo decide el servidor (local_franquiciado → local_ve): un área manager, solo los de sus locales. */

const limpia = (t) => { const s = String(t || '').trim(); const d = s.replace(/[^\d+]/g, ''); return d.replace(/\D/g, '').length >= 6 ? d : ''; };
const telHtml = (t, esc) => (limpia(t) ? `<a href="tel:${esc(limpia(t))}">${esc(t)}</a>` : esc(t || ''));
const mailHtml = (m, esc) => (/^[^@\s]+@[^@\s]+$/.test(m || '') ? `<a href="mailto:${encodeURIComponent(m).replace('%40', '@')}">${esc(m)}</a>` : esc(m || ''));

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

export function fichaHtml(f, l, { edita, enlaza }, C) {
  const esc = C.esc;
  const contacto = (x) => (edita
    ? `<form class="lc-grid" data-fqc="${x.id}"><label>Teléfono<input class="input" name="telefono" type="tel" autocomplete="off" value="${esc(x.telefono || '')}" placeholder="Sin teléfono"></label>
        <label>Correo<input class="input" name="email" type="email" autocomplete="off" value="${esc(x.email || '')}" placeholder="Sin correo"></label>
        <div style="align-self:end"><button class="btn">Guardar</button></div></form>`
    : `<div class="lc-grid"><label>Teléfono<span class="v">${telHtml(x.telefono, esc)}</span></label><label>Correo<span class="v">${mailHtml(x.email, esc)}</span></label></div>`);
  const accesos = (x) => (limpia(x.telefono) || x.email ? `<p class="fq-acc">${limpia(x.telefono) ? `<a class="btn primary" href="tel:${esc(limpia(x.telefono))}">Llamar</a>` : ''}${x.email ? `<a class="btn" href="mailto:${encodeURIComponent(x.email).replace('%40', '@')}">Escribir</a>` : ''}</p>` : '');
  const p = f?.persona, e = f?.empresa;
  const abre = (x, t) => ((C.S.items || []).some((i) => i.id === x.id) ? `<button class="btn ghost sm" data-open="${x.id}">${t}</button>` : '');
  return `<div class="card"><div class="fq-t"><h3>${p ? esc(p.nombre) : 'Persona franquiciada'}</h3>${p ? abre(p, 'Abrir en Personas') : ''}</div>
      ${p ? `${p.cargo ? `<p class="sub">${esc(p.cargo)}</p>` : ''}${accesos(p)}${contacto(p)}` : '<p class="sub">Falta indicar quién es la persona franquiciada de este local.</p>'}</div>
    ${(f?.socios || []).map((s) => `<div class="card"><div class="fq-t"><h3>${esc(s.nombre)}</h3><span class="sub">Socio de la empresa</span></div>${accesos(s)}${contacto(s)}</div>`).join('')}
    <div class="card"><div class="fq-t"><h3>${e ? esc(e.nombre) : 'Empresa franquiciada'}</h3>${e ? abre(e, 'Abrir en Empresas') : ''}</div>
      ${e ? `${e.cif || e.direccion ? `<div class="lc-grid">${e.cif ? `<label>CIF<span class="v">${esc(e.cif)}</span></label>` : ''}${e.direccion ? `<label>Dirección<span class="v">${esc(e.direccion)}</span></label>` : ''}</div>` : ''}${contacto(e)}` : '<p class="sub">Falta indicar la empresa que tiene este local.</p>'}</div>
    ${l.telefono || l.email ? `<div class="card"><h3>El salón</h3><div class="lc-grid"><label>Teléfono<span class="v">${telHtml(l.telefono, esc)}</span></label><label>Correo<span class="v">${mailHtml(l.email, esc)}</span></label></div><p class="sub" style="margin:6px 0 0">Se cambian en Ficha del local.</p></div>` : ''}
    ${(f?.locales || []).length ? `<div class="card"><h3>Sus otros locales (${f.locales.length})</h3><div class="fq-ls">${f.locales.map((l) => `<a href="#local-${l.id}">${esc(l.nombre)}</a>`).join('')}</div></div>` : ''}
    ${enlaza ? `<details class="card"><summary style="cursor:pointer;font-weight:700">Cambiar la persona o la empresa de este local</summary>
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
  s.textContent = `.fq-cab a { color:inherit; text-decoration:underline; } .fq-t { display:flex; gap:8px; align-items:center; justify-content:space-between; flex-wrap:wrap; }
  .fq-acc a { text-decoration:none; } .fq-acc { display:flex; gap:8px; flex-wrap:wrap; margin:6px 0; } .fq-ls { display:flex; gap:4px 16px; flex-wrap:wrap; }`;
  document.head.appendChild(s);
}

export function bind(el, id, C, again) {
  el.querySelectorAll('[data-fqc]').forEach((f) => f.onsubmit = async (ev) => {
    ev.preventDefault();
    const d = new FormData(f), item = +f.dataset.fqc, tel = String(d.get('telefono')).trim(), mail = String(d.get('email')).trim().toLowerCase();
    const { error } = await C.sb.rpc('local_franquiciado_contacto', { p_local: id, p_item: item, p_telefono: tel, p_email: mail });
    if (error) return C.err(error);
    const it = (C.S.items || []).find((i) => i.id === item); if (it) it.data = { ...it.data, telefono: tel, email: mail };
    C.toast('Guardado'); again();
  });
  const en = el.querySelector('#fq-en');
  if (en) en.onsubmit = async (ev) => {
    ev.preventDefault(); const d = new FormData(en);
    const { error } = await C.sb.rpc('local_franquiciado_enlazar', { p_local: id, p_persona: +d.get('persona') || null, p_empresa: +d.get('empresa') || null });
    if (error) return C.err(error);
    C.toast('Guardado'); again();
  };
}
