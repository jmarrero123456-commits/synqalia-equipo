/* Synqalia · Peticiones de franquiciados y portal (22/12/2026). La usa peticiones.html.
   Peticiones: lo que toca a cada departamento, con su plazo. Publicar: newsletters, consejos, noticias y enlaces de marca.
   Accesos y Ajustes: solo el administrador. Los permisos los decide la base de datos (tk_*, pf_*). */
import { instalar as ordenarTablas } from './ordenar.js?v=3';
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { portalStorage } from './storage.js?v=20261224sil';
ordenarTablas();
const sb = createClient('https://bijxbyoahhbvvegvwrlu.supabase.co', 'sb_publishable_u7Zerof3GH6oB9XaNb-3lA_TmsJcYY6', window.__sqSbOpts || {});
// «Ver como»: la página se ve con la identidad de esa persona, solo en lectura (igual que en Equipo)
if (window.__sqVc && window.__sqVcUser) { const g0 = sb.auth.getSession.bind(sb.auth); sb.auth.getSession = async () => { const r = await g0(); if (r?.data?.session) r.data.session = { ...r.data.session, user: window.__sqVcUser(r.data.session.user) }; return r; }; }
window.__sb = sb; window.__sqReady = Promise.resolve();
const Ses = window.__sqSesion, st = portalStorage(sb);
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fd = (d) => (d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('es-ES') : '');
const fh = (d) => (d ? new Date(d).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : '');
const main = $('#main');
const EST = { nueva: ['Nueva', '#1D4ED8', '#E7EEFE'], en_curso: ['En curso', '#1D4ED8', '#E7EEFE'], espera_autor: ['Respondida', '#0F5F58', '#E6F4F1'], espera_tercero: ['Con un tercero', '#8A4B08', '#FFF1DC'], resuelta: ['Resuelta', '#5B6675', '#EEF1F5'] };
const pill = ([t, c, b]) => `<span class="pill" style="color:${c};background:${b}">${esc(t)}</span>`;
let YO, CFG, VISTA = '', DEP = '', CERR = false, EMPRESA = '';

async function rpc(fn, args = {}) { const { data, error } = await sb.rpc(fn, args); if (error) throw new Error(error.message); return data; }
// Manda ya lo que haya en cola; si falla, lo recoge la tarea programada
async function enviarYa() {
  if (window.__sqVc) return null; // esta función va con la cuenta real: nunca en nombre de otro
  try { const r = await fetch(Ses.urlFuncion('portal-franquiciado'), { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: Ses.clave(), Authorization: 'Bearer ' + await Ses.token() }, body: '{"action":"enviar"}' }); return r.ok ? await r.json() : null; } catch { return null; }
}
const falla = (e, z = main) => { z.querySelector('.err')?.remove(); z.insertAdjacentHTML('afterbegin', `<div class="err" role="alert">${esc(e.message)}</div>`); };
// Botón que hace algo: un solo clic a la vez y el error, en su bloque
const hacer = (b, z, f) => { b.disabled = true; z.querySelector('.err')?.remove(); return f().catch((e) => falla(e, z)).finally(() => { b.disabled = false; }); };
const cargando = () => { main.innerHTML = '<div class="card"><p class="msg" role="status">Cargando…</p></div>'; };
const dep = (id) => CFG.departamentos.find((d) => d.id === id)?.nombre || id;
const gente = (e) => CFG.gente.find((g) => g.email === e)?.nombre || e;

async function init() {
  YO = await Ses.usuario();
  if (!YO) { main.innerHTML = '<div class="card"><p class="msg">Entra en Silaquia y vuelve a abrir esta página. <a href="./">Entrar</a></p></div>'; return; }
  await window.__sqAcceso(sb);
  const [c, pub, emp] = await Promise.all([rpc('tk_config'), rpc('pf_publica'), rpc('app_empresa_actual')]);
  if (!c) { main.innerHTML = '<div class="card"><p class="msg">Tu cuenta no tiene acceso.</p></div>'; return; }
  CFG = c; EMPRESA = emp;
  $('[data-v=publicar]').hidden = !pub; $('[data-v=ver]').hidden = $('[data-v=accesos]').hidden = $('[data-v=ajustes]').hidden = !c.admin;
  $$('#nav button').forEach((b) => b.onclick = () => ir(b.dataset.v));
  $('#volver').onclick = () => { if (VISTA === 'ficha') return ir('bandeja'); if (VISTA === 'ver') { location.href = './'; return; } if (history.length > 1 && document.referrer && new URL(document.referrer).origin === location.origin) history.back(); else location.href = './'; };
  const q = new URLSearchParams(location.search), id = +q.get('id'); if (q.has('ver') && c.admin) ir('ver', +q.get('ver')); else ir(id ? 'ficha' : 'bandeja', id);
}
function ir(v, id) {
  VISTA = v; $$('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.v === (v === 'ficha' ? 'bandeja' : v)));
  history.replaceState(null, '', location.pathname + (v === 'ficha' ? '?id=' + id : v === 'ver' ? '?ver=' + (id || '') : '')); main.classList.toggle('ancho', v === 'ver'); cargando();
  ({ bandeja, publicar, accesos, ajustes, ficha: () => ficha(id), ver: () => ver(id) })[v]().catch((e) => { main.innerHTML = `<div class="card"><div class="err" role="alert">${esc(e.message)}</div></div>`; });
}

/* ---------- bandeja ---------- */
const plazo = (p) => (!p.vence ? '<span class="msg">—</span>' : new Date(p.vence) < new Date() ? `<span class="tarde">Fuera de plazo</span><div class="msg">${fh(p.vence)}</div>` : esc(fh(p.vence)));
async function bandeja() {
  const l = await rpc('tk_bandeja', { p_cerradas: CERR }); if (VISTA !== 'bandeja') return;
  const deps = [...new Set(l.map((p) => p.departamento))]; if (DEP && DEP !== 'mias' && !deps.includes(DEP)) DEP = '';
  const v = l.filter((p) => !DEP || (DEP === 'mias' ? p.mia : p.departamento === DEP));
  const ch = (k, n) => `<button data-d="${esc(k)}" aria-pressed="${DEP === k}">${esc(n)}</button>`;
  main.innerHTML = `<div class="card"><h1>Peticiones de franquiciados</h1><p class="sub">Lo que piden desde su portal. Primero, lo que vence antes.</p></div>
    <div class="fil"><button data-c="" aria-pressed="${!CERR}">Abiertas</button><button data-c="1" aria-pressed="${CERR}">Resueltas</button><span style="width:10px"></span>${ch('', 'Todas')}${ch('mias', 'Me tocan')}${deps.length > 1 ? deps.map((d) => ch(d, dep(d))).join('') : ''}</div>
    <div class="card tw">${v.length ? `<table><thead><tr><th>Petición</th><th>Salón</th><th>Departamento</th><th>Estado</th><th>${CERR ? 'Resuelta' : 'Responder antes de'}</th></tr></thead><tbody>${v.map((p) => `<tr class="click" data-id="${p.id}"><td><a href="?id=${p.id}"><b>${esc(p.asunto)}</b></a><div class="msg">${esc(p.codigo)} · ${esc(p.autor || '')} · ${fd(p.creada)}</div></td><td>${esc(p.local || '—')}<div class="msg">${esc(p.marca || '')}</div></td><td>${esc(p.dep_nombre)}<div class="msg">${esc(p.asignado_nombre || '')}</div></td><td>${pill(EST[p.estado])}${p.nivel === 1 ? ' ' + pill(['Urgente', '#B4233A', '#FCE8EC']) : ''}</td><td data-v="${+new Date(p.vence || p.resuelta || 8.64e15)}">${CERR ? fd(p.resuelta) + (p.valoracion ? `<div class="msg">Valoración ${p.valoracion} de 5</div>` : '') : plazo(p)}</td></tr>`).join('')}</tbody></table>` : `<p class="msg">${CERR ? 'Aún no hay peticiones resueltas.' : 'No hay peticiones abiertas.'}</p>`}</div>`;
  $$('[data-c]').forEach((b) => b.onclick = () => { CERR = !!b.dataset.c; bandeja().catch(falla); });
  $$('[data-d]').forEach((b) => b.onclick = () => { DEP = b.dataset.d; bandeja().catch(falla); });
  $$('tr[data-id]').forEach((r) => r.onclick = (e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); ir('ficha', +r.dataset.id); });
}

/* ---------- ficha ---------- */
const EV = { creada: 'Creada', movida: 'Pasada de departamento', asignada: 'Asignada', compartida: 'Compartida', sin_compartir: 'Deja de compartirse', reenviada: 'Reenviada a un tercero', externo: 'Novedad del tercero', resuelta: 'Resuelta', resuelta_autor: 'Resuelta por el franquiciado', reabierta: 'Reabierta', aviso_responsable: 'Fuera de plazo: aviso al responsable', aviso_administrador: 'Sin respuesta: aviso al administrador' };
const nomAr = (r) => r.split('/').pop().replace(/^\d+-/, '').replace(/_/g, ' ');
function subidor(z, max = 6) { // archivos que se suben al elegirlos
  const l = [], inp = z.querySelector('input[type=file]'), o = z.querySelector('[data-l]'); let sub = 0;
  const p = () => { o.innerHTML = l.map((r, i) => `<button type="button" data-q="${i}" aria-label="Quitar ${esc(nomAr(r))}">${esc(nomAr(r))} ✕</button>`).join('') + (sub ? '<span class="msg">Subiendo…</span>' : ''); $$('[data-q]', o).forEach((b) => b.onclick = () => { l.splice(+b.dataset.q, 1); p(); }); };
  inp.onchange = async () => { const fs = [...inp.files]; inp.value = ''; for (const f of fs) { if (l.length >= max) l.shift(); sub++; p(); try { if (f.size > 25 * 1024 * 1024) throw new Error('El archivo pasa de 25 MB'); l.push(await st.upload(EMPRESA, YO.id, f)); } catch (e) { falla(e, z); } sub--; p(); } };
  return { refs: () => { if (sub) throw new Error('Espera a que termine de subir el archivo'); return l; }, pon: (r) => { if (r) l.push(r); p(); } };
}
async function ficha(id) {
  const p = await rpc('tk_ficha', { p_id: id }); if (VISTA !== 'ficha') return;
  const otros = CFG.departamentos.filter((d) => d.id !== p.departamento), dd = CFG.departamentos.find((d) => d.id === p.departamento), ab = p.estado !== 'resuelta';
  const op = (l) => l.map((d) => `<option value="${esc(d.id)}">${esc(d.nombre)}</option>`).join('');
  main.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h1>${esc(p.asunto)}</h1>${pill(EST[p.estado])}</div>
    <p class="sub">${[p.codigo, p.tema, p.autor, 'creada el ' + fh(p.creada)].filter(Boolean).map(esc).join(' · ')}${p.local ? ` · ${p.ve_local ? `<a href="index.html?z=equipo#local-${p.local_id}">${esc(p.local)}</a>` : esc(p.local)}` : ''}</p>
    ${p.dato ? `<p style="margin:8px 0 0">${esc(p.campo || 'Dato')}: <b>${esc(p.dato)}</b></p>` : ''}${p.vence ? `<p style="margin:8px 0 0">Responder antes de: ${plazo(p)}</p>` : ''}${p.valoracion ? `<p style="margin:8px 0 0">Valoración: <b>${p.valoracion} de 5</b></p>` : ''}</div>
    <div class="dos"><div class="card col" id="conv">${p.mensajes.map((m) => `<div class="m ${m.interno ? 'int' : m.de === 'equipo' ? 'eq' : m.de === 'sistema' ? 'sis' : ''}"><small><b>${esc(m.interno ? 'Nota interna · ' + m.nombre : m.de === 'sistema' ? 'Respuesta automática' : m.nombre)}</b> · ${fh(m.at)}</small><p>${esc(m.texto)}</p>${m.adjuntos.length ? `<div class="adj">${m.adjuntos.map((r) => `<a target="_blank" href="${esc(st.ver(r, nomAr(r)))}">${esc(nomAr(r))}</a>`).join('')}</div>` : ''}</div>`).join('')}
      <div class="col" id="resp"><label class="f">Tu respuesta<textarea id="tx" rows="4" maxlength="8000"></textarea></label><label class="k"><input type="checkbox" id="int">Nota interna: solo la ve el equipo</label>
      <label class="f">Adjuntar<input type="file" multiple></label><div class="adj" data-l></div><div class="row"><button class="b ok" data-r="0">Enviar respuesta</button><button class="b" data-r="1">Responder y dar por resuelta</button></div></div></div>
    <div class="col"><div class="card col"><h2>La atiende</h2><div><b>${esc(p.dep_nombre)}</b><div class="msg">${p.atienden.map(esc).join(', ')}</div></div>
      ${dd?.tipo === 'equipo' && dd.personas.length ? `<label class="f">Asignar a<select id="asig"><option value="">Todo el departamento</option>${dd.personas.map((e) => `<option value="${esc(e)}" ${e === p.asignado ? 'selected' : ''}>${esc(gente(e))}</option>`).join('')}</select></label>` : ''}
      <details><summary>Pasar a otro departamento</summary><div class="col"><label class="f">Departamento<select id="mvD">${op(otros)}</select></label><label class="f">Motivo (solo lo ve el equipo)<input id="mvM"></label><button class="b" id="mv">Pasar</button></div></details>
      <details ${p.compartida.length ? 'open' : ''}><summary>Compartir</summary><div>${otros.map((d) => `<label class="k"><input type="checkbox" data-co="${esc(d.id)}" ${p.compartida.includes(d.id) ? 'checked' : ''}>${esc(d.nombre)}</label>`).join('')}</div></details>
      ${ab && CFG.terceros.length ? `<details ${p.externos.length ? 'open' : ''}><summary>Reenviar a un tercero</summary><div class="col">${p.externos.map((x) => `<div class="aviso" data-x="${x.id}"><b>${esc(x.tercero)}</b> · ${fd(x.at)}<div class="row" style="margin-top:6px"><label class="f" style="flex:1">Su número<input data-n value="${esc(x.numero || '')}"></label><label class="f" style="flex:1">Estado<input data-e value="${esc(x.estado)}"></label></div><button class="b" data-xg style="margin-top:8px">Guardar</button></div>`).join('')}
        <label class="f">A quién<select id="teT">${CFG.terceros.map((t) => `<option value="${t.id}">${esc(t.nombre)}</option>`).join('')}</select></label><label class="f">Lo que va a recibir (nada más)<textarea id="teX" rows="4"></textarea></label><p class="msg" id="teA" style="margin:0"></p><button class="b" id="te">Reenviar</button></div></details>` : ''}</div>
      <div class="card"><h2>Historial</h2>${p.eventos.map((e) => `<div class="ev"><time>${fh(e.at)}</time><div>${esc(EV[e.tipo] || e.tipo)}${e.a && e.de ? `: de ${esc(dep(e.de))} a ${esc(dep(e.a))}` : e.a && e.tipo !== 'creada' ? ': ' + esc(dep(e.a)) : ''}${e.motivo ? ` · ${esc(e.motivo)}` : ''}<div class="msg">${esc(e.quien || '')}</div></div></div>`).join('')}</div></div></div>`;
  const z = $('#resp'), a = subidor(z), lado = main.querySelector('.dos > .col'), otra = () => ficha(id);
  $$('[data-r]').forEach((b) => b.onclick = () => hacer(b, z, async () => { const i = $('#int').checked; await rpc('tk_responder', { p_id: id, p_texto: $('#tx').value, p_interno: i, p_resuelta: !i && b.dataset.r === '1', p_adjuntos: a.refs() }); if (!i) enviarYa(); await otra(); }));
  $('#int').onchange = (e) => { $('[data-r="1"]').hidden = e.target.checked; $('[data-r="0"]').textContent = e.target.checked ? 'Guardar nota' : 'Enviar respuesta'; };
  // tras pasarla puede que ya no se vea: se vuelve a la lista
  $('#mv').onclick = (e) => hacer(e.target, lado, async () => { await rpc('tk_mover', { p_id: id, p_departamento: $('#mvD').value, p_motivo: $('#mvM').value }); await otra().catch(() => ir('bandeja')); });
  const as = $('#asig'); if (as) as.onchange = () => hacer(as, lado, async () => { await rpc('tk_asignar', { p_id: id, p_email: as.value }); await otra(); });
  $$('[data-co]').forEach((c) => c.onchange = () => hacer(c, lado, async () => { await rpc('tk_compartir', { p_id: id, p_departamento: c.dataset.co, p_si: c.checked }); await otra(); }));
  const te = $('#te'); if (te) {
    const av = () => { const t = CFG.terceros.find((x) => x.id === +$('#teT').value); $('#teA').textContent = t.email ? `Le llegará un correo a ${t.email}. El franquiciado sabrá que está en marcha.` : `${t.nombre} no tiene correo puesto en Ajustes: quedará anotado, pero tendrás que avisarle tú.`; };
    av(); $('#teT').onchange = av;
    te.onclick = () => hacer(te, lado, async () => { await rpc('tk_reenviar', { p_id: id, p_tercero: +$('#teT').value, p_texto: $('#teX').value }); enviarYa(); await otra(); });
    $$('[data-xg]').forEach((b) => b.onclick = () => { const x = b.closest('[data-x]'); hacer(b, lado, async () => { await rpc('tk_externo_guardar', { p_ext: +x.dataset.x, p_numero: $('[data-n]', x).value, p_estado: $('[data-e]', x).value }); await otra(); }); });
  }
}

/* ---------- publicar ---------- */
const TIPO = { newsletter: 'Newsletter', consejo: 'Consejo', noticia: 'Última hora' }, CAT = { financiero: 'Financiero', laboral: 'Laboral', negocio: 'Negocio' };
const EC = { borrador: ['Borrador', '#5B6675', '#EEF1F5'], publicado: ['Publicado', '#0F5F58', '#D5EFEA'], retirado: ['Retirado', '#B4233A', '#FCE8EC'] };
async function publicar(aviso) {
  const d = await rpc('pf_equipo_contenidos'); if (VISTA !== 'publicar') return;
  main.innerHTML = `${aviso ? `<div class="aviso" role="status">${esc(aviso)}</div>` : ''}<div class="card"><div class="row" style="justify-content:space-between"><div><h1>Publicar en el portal</h1><p class="sub">Newsletters de cada marca, consejos y noticias. Ahora mismo hay ${d.usuarios} ${d.usuarios === 1 ? 'usuario' : 'usuarios'} en el portal.</p></div><button class="b ok" id="nv">Nuevo</button></div></div>
    <div class="card tw">${d.contenidos.length ? `<table><thead><tr><th>Título</th><th>Tipo</th><th>Para</th><th>Estado</th><th class="n">Leído por</th></tr></thead><tbody>${d.contenidos.map((c) => `<tr class="click" data-id="${c.id}"><td><b>${esc(c.titulo)}</b><div class="msg">${c.publicado_at ? 'Publicado el ' + fd(c.publicado_at) : 'Creado el ' + fd(c.created_at)}</div></td><td>${TIPO[c.tipo]}<div class="msg">${esc(CAT[c.categoria] || (c.mes ? new Date(c.mes + 'T12:00:00').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }) : ''))}</div></td><td>${esc(c.marca || 'Todas las marcas')}</td><td>${pill(EC[c.estado])}</td><td class="n">${c.leidos}</td></tr>`).join('')}</tbody></table>` : '<p class="msg">Aún no hay nada. Pulsa «Nuevo» para preparar la primera newsletter.</p>'}</div>
    <div class="card tw" id="mk"><h2>Enlaces de cada marca</h2><table><thead><tr><th>Marca</th><th>Web</th><th>Instagram</th><th>Material de marca</th><th></th></tr></thead><tbody>${d.marcas.map((m) => `<tr data-m="${esc(m.marca)}"><td><b>${esc(m.marca)}</b></td>${['web', 'instagram', 'material'].map((k) => `<td><input type="url" data-${k} aria-label="${k} de ${esc(m.marca)}" placeholder="https://" value="${esc(m[k] || '')}"></td>`).join('')}<td><button class="b">Guardar</button></td></tr>`).join('')}</tbody></table></div>`;
  $('#nv').onclick = () => editor(null, d.marcas);
  $$('tr[data-id]').forEach((r) => r.onclick = () => editor(d.contenidos.find((c) => c.id === +r.dataset.id), d.marcas));
  $$('tr[data-m]').forEach((r) => { const b = $('button', r); b.onclick = () => hacer(b, $('#mk'), async () => { await rpc('pf_marca_guardar', { p_marca: r.dataset.m, p_web: $('[data-web]', r).value, p_instagram: $('[data-instagram]', r).value, p_material: $('[data-material]', r).value }); b.textContent = 'Guardado'; setTimeout(() => { b.textContent = 'Guardar'; }, 2000); }); });
}
function editor(c, marcas) {
  const x = c || { tipo: 'newsletter', mes: new Date().toISOString().slice(0, 7) + '-01', estado: 'borrador' }; let id = c?.id || null;
  main.innerHTML = `<form class="card col" id="ed"><div class="row" style="justify-content:space-between"><h1>${c ? 'Editar' : 'Nuevo'}</h1>${pill(EC[x.estado])}</div><div class="grid"><label class="f">Tipo<select name="tipo">${Object.entries(TIPO).map(([k, n]) => `<option value="${k}" ${k === x.tipo ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="f" data-s="newsletter">Mes<input type="month" name="mes" value="${esc((x.mes || '').slice(0, 7))}"></label><label class="f" data-s="consejo">Tema<select name="categoria">${Object.entries(CAT).map(([k, n]) => `<option value="${k}" ${k === x.categoria ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="f">Para<select name="marca"><option value="">Todas las marcas</option>${marcas.map((m) => `<option ${m.marca === x.marca ? 'selected' : ''}>${esc(m.marca)}</option>`).join('')}</select></label></div>
    <label class="f">Título<input name="titulo" maxlength="160" value="${esc(x.titulo || '')}"></label><label class="f">Texto (empieza una línea con ## para poner un título)<textarea name="cuerpo" rows="12">${esc(x.cuerpo || '')}</textarea></label>
    <div id="pdf"><label class="f">PDF (opcional)<input type="file" accept="application/pdf"></label><div class="adj" data-l></div></div>
    <div class="grid"><label class="f">Revisado por (obligatorio en financiero y laboral)<input name="revisado_por" value="${esc(x.revisado_por || '')}"></label><label class="f">Fuente<input name="fuente" value="${esc(x.fuente || '')}"></label></div>
    ${x.estado === 'publicado' ? '' : '<label class="k"><input type="checkbox" name="avisar">Avisar por correo a quien le toca, al publicar</label>'}
    <div class="row"><button type="button" class="b" data-g="">${x.estado === 'publicado' ? 'Guardar cambios' : 'Guardar borrador'}</button>${x.estado === 'publicado' ? '<button type="button" class="b bad" data-g="retirado">Retirar del portal</button>' : '<button type="button" class="b ok" data-g="publicado">Publicar</button>'}<button type="button" class="b" id="cx">Cancelar</button></div></form>`;
  const f = $('#ed'), a = subidor($('#pdf'), 1); a.pon(x.archivo);
  const ver = () => $$('[data-s]', f).forEach((l) => { l.hidden = l.dataset.s !== f.tipo.value; l.style.display = l.hidden ? 'none' : ''; }); ver(); f.tipo.onchange = ver;
  f.onsubmit = (e) => e.preventDefault(); $('#cx').onclick = () => ir('publicar');
  $$('[data-g]', f).forEach((b) => b.onclick = () => hacer(b, f, async () => {
    const v = Object.fromEntries(['tipo', 'categoria', 'marca', 'titulo', 'cuerpo', 'revisado_por', 'fuente'].map((k) => [k, f[k].value]));
    if (v.tipo === 'newsletter' && !f.mes.value) throw new Error('Elige el mes');
    if (b.dataset.g !== 'retirado') id = await rpc('pf_contenido_guardar', { p: { ...v, id: id || '', mes: f.mes.value ? f.mes.value + '-01' : '', archivo: a.refs()[0] || '' } });
    let t = 'Guardado.';
    if (b.dataset.g) { const n = await rpc('pf_contenido_estado', { p_id: id, p_estado: b.dataset.g, p_avisar: !!f.avisar?.checked }); if (n) enviarYa(); t = b.dataset.g === 'retirado' ? 'Retirado del portal.' : 'Publicado.' + (n ? ` Se avisa por correo a ${n}.` : ''); }
    await publicar(t);
  }));
}

/* ---------- ver como franquiciado ---------- */
// El portal de verdad dentro de un marco, con los datos de esa persona leídos con la sesión del administrador. No escribe nada.
async function ver(id) {
  const l = await rpc('pf_accesos'); if (VISTA !== 'ver') return;
  main.innerHTML = `<div class="card vc"><label class="f">Ver el portal como<select id="vp"><option value="">Elige un franquiciado</option>${l.map((p) => `<option value="${p.persona_id}" ${p.persona_id === id ? 'selected' : ''}>${esc(p.nombre)} · ${p.salones.length === 1 ? esc(p.salones[0].nombre) : p.salones.length + ' salones'}</option>`).join('')}</select></label>
    <div class="fil" role="group" aria-label="Tamaño"><button type="button" data-t="" aria-pressed="true">Ordenador</button><button type="button" data-t="movil" aria-pressed="false">Móvil</button></div><a class="enl" href="portal-franquiciado-provalliance.html" target="_blank" rel="noopener">Página de entrada</a>
    <p class="msg">Solo lectura: no se envía nada y el franquiciado no se entera.</p></div><div id="vm"></div>`;
  const pon = (p) => {
    history.replaceState(null, '', location.pathname + '?ver=' + (p || ''));
    if (!p) { $('#vm').innerHTML = '<div class="card"><p class="msg">Elige un franquiciado para recorrer su portal tal como él lo ve.</p></div>'; return; }
    window.__pfVer = async (accion, d) => {
      if (accion === 'inicio') return rpc('pf_ver', { p_persona: p });
      if (accion === 'peticion' || accion === 'leer') { const x = await rpc('pf_ver', { p_persona: p, p_que: accion, p_id: d.id }); if (!x) throw new Error('No encontrado'); return x; }
      if (accion === 'archivo') { const r = await rpc('pf_ver', { p_persona: p, p_que: d.contenido ? 'archivo_contenido' : 'archivo_mensaje', p_id: d.contenido || d.mensaje, p_i: d.i ?? null }); if (!r) throw new Error('Archivo no encontrado'); return st.ver(r); }
      if (accion === 'salir') return null;
      throw new Error('Estás viendo el portal como franquiciado: es solo lectura y no se envía nada.');
    };
    $('#vm').innerHTML = '<iframe title="Portal del franquiciado" src="portal-franquiciado-provalliance.html?ver"></iframe>';
  };
  $('#vp').onchange = (e) => pon(+e.target.value);
  $$('.vc [data-t]').forEach((b) => b.onclick = () => { $$('.vc [data-t]').forEach((x) => x.setAttribute('aria-pressed', x === b)); $('#vm').className = b.dataset.t; });
  pon(l.some((p) => p.persona_id === id) ? id : 0);
}

/* ---------- accesos ---------- */
const ROL = { propietario: 'Propietario · todos sus salones', administrador: 'Administrador de salones · todos' };
let Q = '';
async function accesos(aviso) {
  const l = await rpc('pf_accesos'); if (VISTA !== 'accesos') return;
  main.innerHTML = `${aviso ? `<div class="aviso" role="status">${esc(aviso)}</div>` : ''}<div class="card"><h1>Accesos al portal</h1><p class="sub">El propietario ve todos sus salones con un solo usuario. Si lo desea, puede haber además un usuario por salón. Al crear uno le llega un correo para poner su contraseña.</p></div>
    <label class="f">Buscar franquiciado o salón<input id="q" type="search" value="${esc(Q)}"></label><div class="card tw"><table><thead><tr><th>Franquiciado</th><th>Salones</th><th>Usuarios</th><th></th></tr></thead><tbody>${l.map((p) => `<tr data-p="${p.persona_id}"><td><b>${esc(p.nombre)}</b><div class="msg">${esc(p.email || 'Sin correo')}</div></td><td>${p.salones.map((s) => esc(s.nombre)).join('<br>')}</td>
    <td>${p.usuarios.map((u) => `<div style="margin-bottom:8px"><b>${esc(u.nombre)}</b> ${u.activo ? (u.con_clave ? pill(['Activo', '#0F5F58', '#D5EFEA']) : u.pendiente ? pill(['Invitación por salir', '#8A4B08', '#FFF1DC']) : pill(['Invitado', '#1D4ED8', '#E7EEFE'])) : pill(['Sin acceso', '#B4233A', '#FCE8EC'])}<div class="msg">${esc(u.email)} · ${esc(ROL[u.rol] || 'Solo ' + (p.salones.find((s) => s.id === u.local_id)?.nombre || 'un salón que ya no es suyo'))}${u.ultimo ? ' · entró el ' + fd(u.ultimo) : ''}</div><div class="adj">${u.activo ? `<button data-u="${u.id}" data-a="invitar">Reenviar invitación</button><button data-u="${u.id}" data-a="quitar">Quitar acceso</button>` : `<button data-u="${u.id}" data-a="devolver">Devolver acceso</button>`}</div></div>`).join('') || '<span class="msg">Ninguno</span>'}</td><td><button class="b" data-n>Crear usuario</button><button class="b" data-vc style="margin-top:6px">Ver como</button></td></tr>`).join('')}</tbody></table></div>`;
  const fil = () => { Q = $('#q').value; const t = Q.toLowerCase(); $$('tr[data-p]').forEach((r) => { const p = l.find((x) => x.persona_id === +r.dataset.p); r.hidden = t && ![p.nombre, p.email, ...p.salones.map((s) => s.nombre)].join(' ').toLowerCase().includes(t); }); };
  $('#q').oninput = fil; fil();
  $$('[data-vc]').forEach((b) => b.onclick = () => ir('ver', +b.closest('tr').dataset.p));
  $$('[data-u]').forEach((b) => b.onclick = () => { if (b.dataset.a === 'quitar' && !confirm('Deja de poder entrar al momento. ¿Quitar el acceso?')) return; hacer(b, main, async () => { await rpc('pf_usuario_accion', { p_id: +b.dataset.u, p_accion: b.dataset.a }); const r = b.dataset.a === 'invitar' ? await enviarYa() : null; await accesos(b.dataset.a === 'invitar' ? textoEnvio(r) : 'Hecho.'); }); });
  $$('[data-n]').forEach((b) => b.onclick = () => crear(l.find((x) => x.persona_id === +b.closest('tr').dataset.p)));
}
const textoEnvio = (r) => (r?.invitaciones ? 'Invitación enviada.' : r && !r.buzon ? 'Usuario guardado. La invitación saldrá cuando haya un buzón de envío (Ajustes).' : 'La invitación está en cola y saldrá en unos minutos.');
function crear(p) {
  main.innerHTML = `<form class="card col" id="cr"><h1>Crear usuario</h1><p class="sub">${esc(p.nombre)} · ${p.salones.map((s) => esc(s.nombre)).join(', ')}</p><label class="f">Qué ve<select name="rol"><option value="propietario">Propietario: todos sus salones</option><option value="administrador">Administrador de salones: todos</option>${p.salones.map((s) => `<option value="s${s.id}">Solo ${esc(s.nombre)}</option>`).join('')}</select></label>
    <label class="f">Nombre<input name="nombre" required></label><label class="f">Correo (será su usuario)<input name="email" type="email" required></label><div class="row"><button class="b ok">Crear e invitar</button><button type="button" class="b" id="cx">Cancelar</button></div></form>`;
  const f = $('#cr'), po = () => { const s = p.salones.find((x) => 's' + x.id === f.rol.value), pr = f.rol.value === 'propietario'; f.nombre.value = pr ? p.nombre : s ? s.nombre : ''; f.email.value = pr ? p.email || '' : s?.email || ''; }; po(); f.rol.onchange = po;
  $('#cx').onclick = () => ir('accesos');
  f.onsubmit = (e) => { e.preventDefault(); hacer($('.b.ok', f), f, async () => { const s = f.rol.value.startsWith('s') ? +f.rol.value.slice(1) : null; await rpc('pf_usuario_crear', { p_persona: p.persona_id, p_email: f.email.value, p_nombre: f.nombre.value, p_rol: s ? 'salon' : f.rol.value, p_local: s }); await accesos(textoEnvio(await enviarYa())); }); };
}

/* ---------- ajustes ---------- */
async function ajustes(aviso) {
  CFG = await rpc('tk_config'); const rem = await rpc('pf_remitente'); if (VISTA !== 'ajustes') return;
  const opG = (v) => `<option value="">Nadie</option>${CFG.gente.map((g) => `<option value="${esc(g.email)}" ${g.email === v ? 'selected' : ''}>${esc(g.nombre)}</option>`).join('')}`;
  const horas = (m) => String(Math.round((m || 0) / 6) / 10).replace('.', ',');
  main.innerHTML = `${aviso ? `<div class="aviso" role="status">${esc(aviso)}</div>` : ''}<div class="card"><h1>Ajustes</h1><p class="sub">No hace falta tocar nada para empezar: lo que no tenga a nadie puesto le llega al administrador. Aquí eliges quién contesta cada cosa y en cuánto tiempo.</p></div>
    <div class="card col" id="rem"><h2>Correo de salida</h2><p class="msg" style="margin:0">Desde qué correo reciben los franquiciados sus invitaciones y avisos. Solo hace falta al invitar al primero; hasta entonces no sale ninguno.</p><div class="row"><select style="flex:1" aria-label="Quién envía">${opG(rem)}</select><button class="b">Guardar</button></div></div>
    ${CFG.departamentos.map((d) => `<div class="card col" data-d="${esc(d.id)}"><h2 style="margin:0">${esc(d.nombre)}</h2>${d.tipo === 'area_manager' ? '<p class="msg" style="margin:0">La atiende el área manager de cada salón.</p>' : `<div class="chips">${d.personas.map((e) => `<span class="chip">${esc(gente(e))}<button data-x="${esc(e)}" aria-label="Quitar a ${esc(gente(e))}">×</button></span>`).join('') || '<span class="msg">Sin nadie todavía.</span>'}</div><label class="f">Añadir persona<select data-add>${opG('').replace('Nadie', 'Elige…')}</select></label>`}${d.id === 'comunicacion' ? '<p class="msg" style="margin:0">Quien esté aquí puede publicar en el portal.</p>' : `<label class="f">Si se pasa el plazo, avisar también a<select data-resp>${opG(d.responsable)}</select></label>`}</div>`).join('')}
    <div class="card tw" id="te"><h2>Temas y plazos, en horas laborables</h2><table><thead><tr><th>Tema</th><th>Departamento</th><th>Respuesta automática</th><th>Plazo</th><th>Si es urgente</th><th>Activo</th><th></th></tr></thead><tbody>${CFG.temas.map((t) => `<tr data-t="${t.id}"><td><b>${esc(t.nombre)}</b></td><td><select data-dep aria-label="Departamento">${CFG.departamentos.filter((d) => d.id !== 'comunicacion').map((d) => `<option value="${esc(d.id)}" ${d.id === t.departamento ? 'selected' : ''}>${esc(d.nombre)}</option>`).join('')}</select></td><td><textarea data-ra rows="2" aria-label="Respuesta automática" placeholder="Además del aviso de recibido">${esc(t.respuesta_auto || '')}</textarea></td><td><input data-p2 inputmode="decimal" aria-label="Plazo" value="${horas(t.plazos[2])}" style="min-width:64px"></td><td>${t.urgencia ? `<input data-p1 inputmode="decimal" aria-label="Plazo urgente" value="${horas(t.plazos[1])}" style="min-width:64px">` : '—'}</td><td><input type="checkbox" data-ac aria-label="Activo" ${t.activo ? 'checked' : ''} style="width:20px;height:20px"></td><td><button class="b">Guardar</button></td></tr>`).join('')}</tbody></table></div>
    <div class="card col" id="tr"><h2>Terceros</h2>${[...CFG.terceros, { id: '', nombre: '', email: '' }].map((t) => `<div class="row" data-te="${t.id}"><label class="f" style="flex:1">${t.id ? 'Nombre' : 'Añadir otro'}<input data-n value="${esc(t.nombre)}"></label><label class="f" style="flex:1">Correo de soporte<input data-c type="email" value="${esc(t.email || '')}"></label><button class="b" style="align-self:flex-end">Guardar</button></div>`).join('')}</div>`;
  const rb = $('#rem button'); rb.onclick = () => hacer(rb, $('#rem'), async () => { await rpc('pf_remitente_guardar', { p_email: $('#rem select').value }); await ajustes('Guardado.'); });
  $$('[data-d]').forEach((z) => {
    const d = CFG.departamentos.find((x) => x.id === z.dataset.d), g = (c, ps, r) => hacer(c, z, async () => { await rpc('tk_dep_guardar', { p_id: d.id, p_personas: ps, p_responsable: r }); await ajustes('Guardado.'); });
    $$('[data-x]', z).forEach((b) => b.onclick = () => g(b, d.personas.filter((e) => e !== b.dataset.x), d.responsable));
    const a = $('[data-add]', z), r = $('[data-resp]', z); if (a) a.onchange = () => a.value && g(a, [...d.personas, a.value], d.responsable); if (r) r.onchange = () => g(r, d.personas, r.value);
  });
  const min = (i) => { const n = Math.round(parseFloat(String(i.value).replace(',', '.')) * 60); if (!(n > 0 && n <= 6000)) throw new Error('Revisa el plazo: horas laborables, por ejemplo 4 o 0,5'); return n; };
  $$('[data-t]').forEach((r) => { const b = $('button', r); b.onclick = () => hacer(b, $('#te'), async () => { const p1 = $('[data-p1]', r); await rpc('tk_tema_guardar', { p_id: +r.dataset.t, p_departamento: $('[data-dep]', r).value, p_respuesta: $('[data-ra]', r).value, p_activo: $('[data-ac]', r).checked, p_plazos: { 2: min($('[data-p2]', r)), ...(p1 ? { 1: min(p1) } : {}) } }); await ajustes('Guardado.'); }); });
  $$('[data-te]').forEach((r) => { const b = $('button', r); b.onclick = () => hacer(b, $('#tr'), async () => { await rpc('tk_tercero_guardar', { p_id: +r.dataset.te || null, p_nombre: $('[data-n]', r).value, p_email: $('[data-c]', r).value }); await ajustes('Guardado.'); }); });
}
init().catch((e) => { main.innerHTML = `<div class="card"><div class="err" role="alert">${esc(e.message)}</div></div>`; });
