/* Synqalia · Contratos de los salones (alquiler, El Corte Inglés, franquicia)
   Resumen: lo ven quienes llevan el salón y las personas con permiso «resumen» o «documento» (contrato_permisos).
   Los documentos NO se guardan en Synqalia: con permiso «documento» sale la lista, con el enlace para abrirlos en
   DiliTrust con el usuario de cada uno. Quién ve qué lo decide el servidor (RLS); aquí solo se pinta. */
let C;
const esc = (s) => C.esc(s);
const EMPRESA = () => C.S.me?.company_id || 'provalliance';
const fd = (d) => (d ? C.fmtD(String(d).slice(0, 10)) : '');
const DILITRUST = 'https://clm-app-eu.dilitrust.com/document/';
const hoy = () => new Date().toISOString().slice(0, 10);
const CLASE = { arrendamiento: 'Alquiler del local', eci: 'El Corte Inglés', franquicia: 'Franquicia', otro: 'Otro contrato' };
const ESTADO = { vigente: ['Vigente', '#00c875'], vencido: ['Vencido', '#df2f4a'], rescindido: ['Rescindido', '#7f8794'], sin_confirmar: ['Sin confirmar', '#fdab3d'] };
const dias = (d) => Math.round((Date.parse(String(d).slice(0, 10)) - Date.parse(hoy())) / 864e5);
const falta = (d) => { const n = dias(d); if (n < 0) return 'ya ha pasado'; if (n === 0) return 'hoy'; if (n < 60) return `faltan ${n} ${n === 1 ? 'día' : 'días'}`; const m = Math.round(n / 30.4); return m < 24 ? `faltan ${m} meses` : `faltan ${Math.floor(m / 12)} años`; };
const color = (d) => { const n = dias(d); return n < 0 ? '#c0392b' : n <= 365 ? '#b35c00' : 'inherit'; };
const eur = (n) => Number(n).toLocaleString('es-ES', { useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

/* Lo que hace falta para saber si la pestaña existe y pintarla. */
export async function datosFicha(id, ctx) {
  C = ctx || C;
  const [ct, nv] = await Promise.all([
    C.sb.from('contratos').select('*').eq('company_id', EMPRESA()).eq('local_id', id),
    C.sb.rpc('contrato_nivel'),
  ]);
  if (ct.error) throw ct.error;
  const orden = ['vigente', 'sin_confirmar', 'vencido', 'rescindido'];
  return { contratos: (ct.data || []).sort((a, z) => orden.indexOf(a.estado) - orden.indexOf(z.estado) || String(z.vencimiento || '').localeCompare(String(a.vencimiento || ''))), nivel: nv.data || null };
}
const edita = (nivel) => nivel === 'documento' && C.S.me?.role === 'admin';

function planHtml(p) {
  if (!p) return '';
  return `<div class="lc-note" style="display:block;margin-top:12px"><b>Plan de pagos${p.firmado === false ? ' (sin firma en el documento)' : ''}.</b> ${[
    p.importe ? `Deuda reconocida: ${esc(typeof p.importe === 'number' ? eur(p.importe) : p.importe)}` : '', p.cuotas ? esc(p.cuotas) : '', p.fin ? `última cuota el ${esc(fd(p.fin))}` : ''].filter(Boolean).join(' · ')}${p.nota ? `<div class="sub" style="margin-top:4px">${esc(p.nota)}</div>` : ''}</div>`;
}
function contratoHtml(c, docs, nivel) {
  const [et, ec] = ESTADO[c.estado] || [c.estado, '#ccc'];
  const F = (t, v, extra = '') => (v ? `<label>${esc(t)}<span class="v">${v}${extra}</span></label>` : '');
  const fecha = (d) => (d ? `<b style="color:${c.estado === 'rescindido' ? 'inherit' : color(d)}">${esc(fd(d))}</b>${c.estado === 'rescindido' ? '' : ` <span class="sub">(${esc(falta(d))})</span>`}` : '');
  const otros = (Array.isArray(c.condiciones) ? c.condiciones : []).map((x) => F(x.t, esc(x.v))).join('');
  return `<div class="card" data-ct="${c.id}"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h3 style="margin:0;flex:1 1 240px">${esc(CLASE[c.clase] || c.clase)} · ${esc(c.titulo)}</h3><span class="lc-st"><i style="background:${ec}"></i>${esc(et)}</span>${edita(nivel) ? `<button class="btn sm" data-cted="${c.id}">Editar resumen</button>` : ''}</div>
    ${c.revisado ? '' : '<p class="sub" style="margin:6px 0 0">Datos sacados de la ficha de DiliTrust. Falta comprobarlos en el documento.</p>'}
    <div class="lc-grid" style="margin-top:12px">
      <label>Vencimiento<span class="v">${fecha(c.vencimiento) || 'Sin fecha'}</span></label>
      ${F('Próxima fecha clave', fecha(c.prox_vencimiento), c.prox_nota ? `<span class="sub" style="display:block">${esc(c.prox_nota)}</span>` : '')}
      <label>Preaviso para resolver<span class="v">${esc(c.preaviso || 'No consta')}</span></label>
      ${F('Último día para avisar', fecha(c.preaviso_limite))}
      ${F('Renovación', esc(c.renovacion || ''))}${F('Con quién', esc(c.contraparte || ''))}${F('Sociedad nuestra', esc(c.sociedad || ''))}
      ${F('Firma', esc(fd(c.fecha_firma)))}${F('Entrada en vigor', esc(fd(c.inicio)))}${F('Renta o canon', esc(c.renta || ''))}${F('Fianza', esc(c.fianza || ''))}${otros}
    </div>
    ${c.atencion ? `<div style="margin-top:12px"><b>A tener en cuenta</b><div style="white-space:pre-wrap;margin-top:4px">${esc(c.atencion)}</div></div>` : ''}
    ${planHtml(c.plan_pagos)}${docsHtml(docs, nivel)}</div>`;
}
function docsHtml(docs, nivel) {
  if (nivel !== 'documento' || !docs.length) return '';
  return `<div style="overflow-x:auto;margin-top:12px"><table class="lc-t"><thead><tr><th>Documento</th><th>Tipo</th><th>Fecha</th><th>Referencia</th><th></th></tr></thead><tbody>${docs.map((d) => `<tr><td>${esc(d.nombre)}</td><td>${esc(d.tipo || '')}</td><td data-v="${esc(d.fecha || '')}">${esc(fd(d.fecha))}</td><td class="lc-dni">${esc(d.ref_origen)}</td><td style="white-space:nowrap">${/^[0-9a-f-]{36}$/.test(d.origen_id || '') ? `<a class="btn sm" href="${DILITRUST}${d.origen_id}" target="_blank" rel="noopener">Abrir en DiliTrust</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
}

export async function fichaContratos(id, datos, ctx) {
  C = ctx || C;
  const { contratos, nivel } = datos;
  let docs = [];
  if (nivel === 'documento') {
    const { data, error } = await C.sb.from('contrato_docs').select('*').eq('company_id', EMPRESA()).eq('local_id', id).order('fecha', { ascending: false, nullsFirst: false });
    if (error) throw error;
    docs = data || [];
  }
  const sueltos = docs.filter((d) => !contratos.some((c) => c.id === d.contrato_id));
  return `<div style="display:grid;gap:14px">${contratos.map((c) => contratoHtml(c, docs.filter((d) => d.contrato_id === c.id), nivel)).join('')
    || '<div class="card"><div class="empty">Este salón no tiene ningún contrato cargado.</div></div>'}
    ${sueltos.length ? `<div class="card"><h3>Otros documentos</h3>${docsHtml(sueltos, nivel)}</div>` : ''}</div>`;
}

export function bindFicha(el, datos, ctx, again) {
  C = ctx || C;
  el.querySelectorAll('[data-cted]').forEach((b) => b.onclick = () => {
    const c = datos.contratos.find((x) => x.id === +b.dataset.cted); const card = el.querySelector(`[data-ct="${c.id}"]`);
    const I = (k, t, tipo = 'text') => `<label class="field"><span>${esc(t)}</span><input class="input" type="${tipo}" name="${k}" value="${esc(c[k] ?? '')}"></label>`;
    card.innerHTML = `<h3>${esc(c.titulo)}</h3><form class="lc-form">
      <label class="field"><span>Estado</span><select class="input" name="estado">${Object.entries(ESTADO).map(([k, [t]]) => `<option value="${k}" ${k === c.estado ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${I('vencimiento', 'Vencimiento', 'date')}${I('prox_vencimiento', 'Próxima fecha clave', 'date')}${I('prox_nota', 'Qué pasa en esa fecha')}
      ${I('preaviso', 'Preaviso para resolver')}${I('preaviso_limite', 'Último día para avisar', 'date')}${I('renovacion', 'Renovación')}
      ${I('contraparte', 'Con quién')}${I('sociedad', 'Sociedad nuestra')}${I('renta', 'Renta o canon')}${I('fianza', 'Fianza')}
      <label class="field" style="grid-column:1/-1"><span>A tener en cuenta</span><textarea class="input" name="atencion" rows="4">${esc(c.atencion || '')}</textarea></label>
      <label style="grid-column:1/-1;font-size:13px"><input type="checkbox" name="revisado" ${c.revisado ? 'checked' : ''}> Comprobado en el documento</label>
      <div style="grid-column:1/-1;display:flex;gap:8px"><button class="btn primary">Guardar</button><button class="btn" type="button" data-x>Cancelar</button></div></form>`;
    card.querySelector('[data-x]').onclick = again;
    card.querySelector('form').onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target); const p = { revisado: f.has('revisado') };
      for (const k of ['estado', 'vencimiento', 'prox_vencimiento', 'prox_nota', 'preaviso', 'preaviso_limite', 'renovacion', 'contraparte', 'sociedad', 'renta', 'fianza', 'atencion']) p[k] = String(f.get(k) || '').trim() || null;
      const { error } = await C.sb.from('contratos').update(p).eq('company_id', EMPRESA()).eq('id', c.id);
      if (error) return C.err(error);
      C.toast('Guardado'); again();
    };
  });
}

/* ---------- permisos por persona (dentro de «Permisos de la ficha») ---------- */
export async function permisosContratos(el, ctx) {
  C = ctx || C;
  const { data: nivel } = await C.sb.rpc('contrato_nivel');
  if (!edita(nivel)) { el.innerHTML = ''; return; }
  const { data, error: e1 } = await C.sb.from('contrato_permisos').select('email,nivel').eq('company_id', EMPRESA());
  if (e1) return C.err(e1);
  const per = new Map((data || []).map((x) => [x.email, x.nivel]));
  const yo = C.S.me.email.toLowerCase();
  const NIV = [['', 'Solo los salones que lleva'], ['resumen', 'Resumen de todos los que ve en Red'], ['documento', 'Resumen y documentos']];
  const gente = [...(C.S.members || [])].sort((a, z) => String(a.name || a.email).localeCompare(String(z.name || z.email)));
  el.innerHTML = `<div class="card"><h3>Contratos: quién ve el resumen y quién ve los documentos</h3>
    <p class="sub">Quien lleva un salón ve siempre su resumen, sin los documentos. Los documentos se abren en DiliTrust, así que hace falta tener usuario allí. Cada cambio de permiso queda registrado.</p>
    <table class="lc-t"><thead><tr><th>Persona</th><th>Qué ve</th></tr></thead><tbody>${gente.map((m) => { const em = m.email.toLowerCase(); const n = per.get(em) || ''; return `<tr><td>${esc(m.name || m.email)}</td><td>${em === yo ? 'Resumen y documentos (tú)' : `<select class="input" data-ctp="${esc(em)}" aria-label="Contratos: qué ve ${esc(m.name || m.email)}">${NIV.map(([k, t]) => `<option value="${k}" ${k === n ? 'selected' : ''}>${t}</option>`).join('')}</select>`}</td></tr>`; }).join('')}</tbody></table></div>`;
  el.querySelectorAll('[data-ctp]').forEach((s) => s.onchange = async () => {
    const em = s.dataset.ctp; const antes = per.get(em) || '';
    if (s.value === 'documento' && !(await C.confirmBox('Dar acceso a los documentos', 'Esta persona verá la lista de documentos de los salones que ve, con el enlace a DiliTrust.'))) { s.value = antes; return; }
    const { error } = await C.sb.rpc('contrato_permiso_poner', { p_email: em, p_nivel: s.value || null });
    if (error) { C.err(error); s.value = antes; return; }
    per.set(em, s.value); C.toast('Guardado');
  });
}
