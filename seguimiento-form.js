/* Synqalia · Red · Nuevo seguimiento (mensual, anual o conversación) y edición del cuestionario
   - Ventana propia (fuera de #main): los cambios que llegan de otras personas no la repintan mientras se rellena.
   - Se guarda sola como borrador en cuanto hay local y algo escrito. El borrador solo lo ve quien lo escribe.
   - Las preguntas están en la base de datos (seg_preguntas). Cada respuesta guarda copia de su pregunta.
   - Conversación: al dictar o escribir se reconoce el local, el tema y el canal por sus palabras, sin IA ni coste. */
import { redStorage } from './storage.js?v=20261222t';
import { abiertos, reconocer, TEMAS, CANALES } from './seguimiento-texto.js?v=2';

export const TIPO = { revision: ['Mensual', 'Cifras del mes y cuestionario corto.'], anual: ['Anual', 'Cuestionario completo. Se puede dejar a medias y seguir otro día.'], conversacion: ['Conversación', 'Llamada, reunión o mensaje sobre un tema.'] };
export const nota1 = (n) => (n == null ? '' : (Math.round(+n * 10) / 10).toFixed(1).replace('.', ','));
export const colorNota = (n) => (n < 1.8 ? '#f28b82' : n < 2.6 ? '#fbbc8a' : n < 3.5 ? '#fde293' : n < 4.5 ? '#a8dab5' : '#6fcf97');
export function porBloques(rs) {
  const m = new Map(); for (const r of rs || []) { if (!m.has(r.bloque)) m.set(r.bloque, []); m.get(r.bloque).push(r); }
  return [...m].map(([bloque, filas]) => { const n = filas.filter((r) => r.nota && r.clase !== 'dato').map((r) => +r.nota); return { bloque, filas, media: n.length ? n.reduce((a, b) => a + b, 0) / n.length : null }; });
}
const mediaDe = (rs) => { const b = porBloques(rs).filter((x) => x.media != null); return b.length ? b.reduce((a, x) => a + x.media, 0) / b.length : null; };

const local2 = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hoy = () => local2(new Date());
const mesAnterior = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return local2(d); };
const eur = (n) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' }).format(+n);
const LETRA = [1, 2, 3, 4, 5];

function css() {
  if (document.getElementById('sf-css')) return;
  const s = document.createElement('style'); s.id = 'sf-css';
  s.textContent = `
  .sf { position:fixed; inset:0; z-index:55; background:rgba(10,14,30,.45); display:grid; place-items:center; padding:16px; }
  .sf-b { background:var(--panel); color:var(--ink); border-radius:14px; width:min(820px,100%); max-height:calc(100dvh - 32px); display:grid; grid-template-rows:auto minmax(0,1fr) auto; box-shadow:0 20px 60px rgba(0,0,0,.3); }
  .sf-h, .sf-p { display:flex; gap:10px; align-items:center; flex-wrap:wrap; padding:14px 18px; } .sf-h { border-bottom:1px solid var(--line); } .sf-p { border-top:1px solid var(--line); }
  .sf-h h3 { margin:0; flex:1; } .sf-c { overflow:auto; padding:16px 18px; display:grid; gap:12px; align-content:start; }
  .sf-t { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; } .sf-t button { text-align:left; border:1px solid var(--line); background:var(--panel); color:inherit; border-radius:10px; padding:10px 12px; font:inherit; cursor:pointer; display:grid; gap:2px; align-content:start; } .sf-t span { font-size:12.5px; color:var(--muted); } .sf-t [aria-pressed="true"] { border-color:var(--accent); background:var(--accent-soft); box-shadow:inset 0 0 0 1px var(--accent); }
  .sf-f { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:10px; } .sf .field textarea { min-height:84px; }
  .sf-l { position:relative; } .sf-l ul { position:absolute; z-index:3; inset:100% 0 auto; margin:4px 0 0; padding:4px; list-style:none; background:var(--panel); border:1px solid var(--line); border-radius:10px; box-shadow:0 8px 24px rgba(0,0,0,.18); max-height:260px; overflow:auto; } .sf-l li button { width:100%; text-align:left; border:0; background:none; color:inherit; font:inherit; font-size:14px; padding:9px 10px; border-radius:7px; cursor:pointer; } .sf-l li button:hover, .sf-l li button:focus { background:var(--soft); } .sf-l small { color:var(--muted); }
  .sf-av { background:var(--accent-soft); border-radius:10px; padding:10px 12px; font-size:13.5px; display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
  .sf-cif { display:flex; flex-wrap:wrap; gap:6px 22px; background:var(--soft); border-radius:10px; padding:10px 12px; font-size:13.5px; } .sf-cif span { color:var(--muted); }
  .sf-q { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:6px 10px; align-items:center; padding:9px 0; border-bottom:1px solid var(--line); font-size:14px; } .sf-q > .input { grid-column:1/-1; } .sf-q > .d { grid-column:auto; width:210px; }
  .sf-s { display:flex; gap:4px; } .sf-s button { width:40px; height:40px; border:1px solid var(--line); border-radius:8px; background:var(--panel); color:inherit; font:600 14px inherit; cursor:pointer; padding:0; } .sf-s button[aria-pressed="true"] { color:#111; border-color:transparent; }
  .sf-bh { display:flex; gap:10px; align-items:center; } .sf-bh b { flex:1; } .sf-n { min-width:36px; text-align:center; border-radius:6px; padding:1px 7px; font-weight:700; color:#111; }
  .sf-a { display:grid; grid-template-columns:minmax(0,1fr) 170px 140px 36px; gap:6px; margin-top:6px; }
  .sf-fo { display:flex; gap:6px; flex-wrap:wrap; font-size:13px; margin-top:6px; } .sf-fo span { background:var(--soft); border-radius:8px; padding:4px 8px; }
  .sf-pr { width:100%; border-collapse:collapse; font-size:13.5px; } .sf-pr td, .sf-pr th { padding:4px 6px; text-align:left; } .sf-pr td:first-child { width:100%; }
  @media (max-width:640px) { .sf { padding:0; } .sf-b { height:100dvh; max-height:none; border-radius:0; } .sf-t span { display:none; } .sf-t button { padding:10px 8px; font-size:13.5px; } .sf-q { grid-template-columns:1fr; } .sf-q > .d { width:100%; } .sf-s button { flex:1; height:44px; } .sf-a { grid-template-columns:1fr 1fr 36px; } .sf-a :first-child { grid-column:1/-1; } }
  `;
  document.head.appendChild(s);
}

function ventana(titulo) {
  css(); document.getElementById('sf')?.remove();
  const w = document.createElement('div'); w.id = 'sf'; w.className = 'sf modal'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true'); w.setAttribute('aria-label', titulo);
  document.body.appendChild(w); return w;
}

export async function abrirSeguimiento(C, o) {
  const sb = C.sb, esc = C.esc, co = C.S.me?.company_id || 'provalliance', yo = String(C.S.me?.email || '').toLowerCase(), admin = C.S.me?.role === 'admin';
  const w = ventana('Seguimiento'); w.innerHTML = '<div class="sf-b"><div class="sf-c">Cargando…</div></div>';
  const { data: preg, error } = await sb.from('seg_preguntas').select('*').eq('company_id', co).order('orden_bloque').order('orden');
  if (error) { w.remove(); throw error; }
  const locales = abiertos(o.locales || C.S.salones || []);
  const st = redStorage(sb);
  const vacio = () => ({ id: null, estado: 'borrador', tipo: o.tipo || 'revision', local: o.local || null, fecha: hoy(), mes: o.mes || mesAnterior(), como: 'Presencial', canal: 'Llamada', tema: o.tema || 'Otro', r: {}, copia: {}, resumen: '', proximos: '', objetivos: '', fotos: [], acs: [], quitadas: [], hechas: [] });
  let s = vacio(), aviso = '', candidatos = [], cif = '', dirty = false, cerrada = false, tm = null, cola = Promise.resolve(), b = 0, rec = null, buscando = 0;

  const conCuest = () => s.tipo === 'anual' || (s.tipo === 'revision' && s.como === 'Presencial');
  const preguntas = () => {
    if (!conCuest()) return [];
    const act = (preg || []).filter((p) => p.activa && (s.tipo === 'anual' || p.mensual)); const ids = new Set(act.map((p) => p.id));
    // lo ya respondido se conserva aunque la pregunta se haya quitado o cambiado después
    const viejas = Object.values(s.copia).filter((c) => !ids.has(c.p)).map((c) => ({ id: c.p, num: c.num, bloque: c.bloque, texto: c.texto, clase: c.clase }));
    return [...act.map((p) => (s.estado === 'cerrada' && s.copia[p.id] ? { ...p, texto: s.copia[p.id].texto, bloque: s.copia[p.id].bloque, clase: s.copia[p.id].clase } : p)), ...viejas];
  };
  const respuestas = () => preguntas().filter((p) => { const x = s.r[p.id]; return x && (x.nota || x.na || x.dato || x.comentario); })
    .map((p) => { const x = s.r[p.id]; return { p: p.id, num: p.num || null, bloque: p.bloque, texto: p.texto, clase: p.clase, nota: x.nota || null, na: !!x.na, dato: x.dato || null, comentario: x.comentario || null }; });
  const hayAlgo = () => !!(s.resumen.trim() || s.proximos.trim() || s.objetivos.trim() || s.fotos.length || s.acs.some((a) => !a.p && a.texto.trim()) || respuestas().length);
  const carga = (v, txt) => {
    s = { ...vacio(), id: v.id, estado: v.estado, tipo: v.tipo === 'visita' ? 'conversacion' : v.tipo, local: s.local || o.local, fecha: v.fecha, mes: v.mes || s.mes, como: v.tipo === 'revision' ? v.como || 'Presencial' : 'Presencial', canal: v.tipo === 'conversacion' ? v.como || 'Llamada' : 'Llamada', tema: v.tema || 'Otro', resumen: v.resumen || '', proximos: v.proximos_pasos || '', objetivos: v.objetivos || '', fotos: v.fotos || [], acs: v.pendiente?.acs || [], quitadas: v.pendiente?.quitadas || [], autor: v.autor_email };
    for (const x of v.respuestas || []) { s.copia[x.p] = x; s.r[x.p] = { nota: x.nota, na: x.na, dato: x.dato, comentario: x.comentario }; }
    aviso = txt || ''; candidatos = []; dirty = false;
  };
  const accionesDe = async () => { if (!s.id) return; const { data } = await sb.from('local_acciones').select('pregunta_id,texto').eq('company_id', co).eq('visita_id', s.id); s.hechas = data || []; propone(); };
  // Al elegir local, tipo o mes: ¿hay ya un borrador mío o un mensual de ese mes?
  async function previo() {
    if (!s.local || s.id) return; const n = ++buscando;
    let q = sb.from('local_visitas').select('*').eq('company_id', co).eq('local_id', s.local.id).eq('tipo', s.tipo);
    q = s.tipo === 'revision' ? q.eq('mes', s.mes) : q.eq('estado', 'borrador').eq('autor_email', yo);
    if (o.tema && s.tipo === 'conversacion') q = q.eq('tema', o.tema);
    const { data } = await q.order('id', { ascending: false }).limit(1); const v = data?.[0];
    if (n !== buscando || cerrada || s.id) return;
    if (!v) { if (aviso.startsWith('Ya hay')) { aviso = ''; draw(); } return; }
    const suyo = admin || v.autor_email === yo;
    if (hayAlgo() || !suyo) aviso = `Ya hay un ${v.estado === 'borrador' ? 'borrador' : 'mensual de ese mes'} en este local${suyo ? '. Ábrelo desde su Historial.' : `, hecho por ${v.autor || v.autor_email}.`}`;
    else { carga(v, v.estado === 'borrador' ? 'Continúas el borrador que dejaste a medias.' : 'El mensual de ese mes ya está hecho: lo que guardes lo cambia.'); await accionesDe(); }
    draw();
  }
  async function cifras() {
    cif = ''; if (!s.local || s.tipo === 'conversacion') return pintaCif();
    const l = s.local, t = s.tipo, m = s.mes, m1 = `${+m.slice(0, 4) - 1}${m.slice(4)}`; const out = [];
    if (t === 'revision') {
      const [ci, cp, de] = await Promise.all([
        sb.from('local_cierres').select('mes,ventas,clientes,ticket_medio').eq('company_id', co).eq('local_id', l.id).in('mes', [m, m1]),
        sb.from('compras_mes').select('importe').eq('company_id', co).eq('local_id', l.id).eq('proveedor', 'central').eq('mes', m),
        l.propio ? { data: [] } : sb.from('deuda_salon').select('deuda_vencida:deuda_neta').eq('company_id', co).eq('local_id', l.id).order('fecha_corte', { ascending: false }).limit(1),
      ]);
      const c = (ci.data || []).find((x) => x.mes === m), a = (ci.data || []).find((x) => x.mes === m1);
      if (c?.ventas != null) out.push(['Ventas', eur(c.ventas) + (a?.ventas ? ` (${c.ventas >= a.ventas ? '+' : '−'}${Math.abs(Math.round((c.ventas / a.ventas - 1) * 100))} % vs año anterior)` : '')]);
      if (c?.ticket_medio != null) out.push(['Ticket', eur(c.ticket_medio)]); if (c?.clientes != null) out.push(['Clientes', Math.round(c.clientes)]);
      if (cp.data?.length) out.push(['Compras central', eur(cp.data.reduce((x, y) => x + +y.importe, 0))]);
      if (de.data?.length) out.push(['Deuda vencida', eur(de.data[0].deuda_vencida)]);
      if (!out.length) out.push(['Cifras', 'aún no hay datos cargados de ese mes']);
    } else {
      const [lo, et] = await Promise.all([sb.from('locales').select('*').eq('company_id', co).eq('id', l.id).maybeSingle(), sb.from('local_etapas').select('titular,desde,fin_contrato').eq('company_id', co).eq('local_id', l.id).is('hasta', null).limit(1)]);
      const x = lo.data || l, e = et.data?.[0] || {};
      for (const [k, v] of [['Marca', x.marca], ['Dirección', [x.direccion, x.ciudad].filter(Boolean).join(', ')], ['Titular', e.titular], ['En la marca desde', e.desde && C.fmtD(e.desde)], ['Fin de contrato', e.fin_contrato && C.fmtD(e.fin_contrato)]]) if (v) out.push([k, v]);
    }
    if (cerrada || s.local !== l || s.tipo !== t || s.mes !== m) return;
    cif = out.map(([k, v]) => `<div><span>${esc(k)}</span> <b>${esc(v)}</b></div>`).join(''); pintaCif();
  }
  const pintaCif = () => { const e = w.querySelector('#sf-cif'); if (e) { e.innerHTML = cif; e.style.display = cif ? '' : 'none'; } };

  // Cada 1 o 2 propone una acción; si la nota sube o se quita la acción, desaparece
  function propone() {
    const ps = new Map(preguntas().map((p) => [p.id, p])); const ya = new Set([...s.hechas.map((x) => x.pregunta_id), ...s.quitadas]);
    s.acs = s.acs.filter((a) => !a.p || (s.r[a.p]?.nota <= 2 && s.r[a.p]?.nota && ps.has(a.p)));
    for (const [id, p] of ps) { const n = s.r[id]?.nota; if (n && n <= 2 && !ya.has(id) && !s.acs.some((a) => a.p === id)) s.acs.push({ p: id, texto: 'Mejorar: ' + p.texto, email: '', fecha: '' }); }
  }

  function fila(estado) {
    const t = s.tipo, rev = t === 'revision';
    return { company_id: co, local_id: s.local.id, tipo: t, fecha: s.fecha || hoy(), mes: rev ? s.mes : null, como: rev ? s.como : t === 'conversacion' ? s.canal : 'Presencial', tema: t === 'conversacion' ? s.tema : null, resumen: s.resumen.trim() || null, proximos_pasos: s.proximos.trim() || null, objetivos: rev ? s.objetivos.trim() || null : null, respuestas: respuestas(), fotos: s.fotos, estado, pendiente: estado === 'borrador' ? { acs: s.acs, quitadas: s.quitadas } : null };
  }
  const guardar = (estado) => (cola = cola.catch(() => {}).then(async () => {
    const row = fila(estado); dirty = false;
    try {
      if (s.id) { const { data, error: e } = await sb.from('local_visitas').update(row).eq('company_id', co).eq('id', s.id).select('id'); if (e) throw e; if (!data?.length) throw new Error('No tienes permiso para cambiar este seguimiento.'); }
      else { const { data, error: e } = await sb.from('local_visitas').insert({ ...row, autor_email: yo, autor: C.S.me?.name || null }).select('id').single(); if (e) throw e; s.id = data.id; }
    } catch (e) { dirty = true; if (e.code === '23505') throw new Error('Ya hay un mensual de ese mes en este local. Ábrelo desde su Historial.'); throw e; }
  }));
  const pie = (t) => { const e = w.querySelector('#sf-e'); if (e) e.textContent = t; };
  function toca() {
    dirty = true; if (s.estado === 'cerrada') return; clearTimeout(tm);
    tm = setTimeout(async () => { if (cerrada || !dirty || !s.local || !hayAlgo()) return; try { await guardar('borrador'); pie('Borrador guardado'); } catch (e) { pie(e.message || 'No se ha podido guardar el borrador'); } }, 4000);
  }
  function quita() { cerrada = true; clearTimeout(tm); if (rec) rec.para(); removeEventListener('hashchange', alSalir); document.removeEventListener('keydown', tecla); w.remove(); }
  async function salir() {
    if (rec) rec.para(); clearTimeout(tm);
    if (s.estado === 'cerrada' ? dirty : !s.local && hayAlgo()) { if (!(await pregunta('Vas a perder lo que has escrito.', 'Salir sin guardar'))) return; }
    else if (dirty && s.local && hayAlgo()) { try { await guardar('borrador'); } catch (e) { C.err(e); return; } }
    const bor = s.id && s.estado !== 'cerrada'; quita(); if (bor) { C.toast('Guardado como borrador en el historial del local'); o.hecho?.(); }
  }
  // confirmación dentro de la ventana (la general queda debajo de esta)
  const pregunta = (txt, si) => new Promise((ok) => {
    const p = w.querySelector('.sf-p'); const antes = p.innerHTML; p.innerHTML = `<span style="flex:1">${esc(txt)}</span><button class="btn" data-no>Volver</button><button class="btn primary" data-si>${esc(si)}</button>`;
    const fin = (v) => { p.innerHTML = antes; bindPie(); ok(v); }; p.querySelector('[data-no]').onclick = () => fin(false); p.querySelector('[data-si]').onclick = () => fin(true); p.querySelector('[data-si]').focus();
  });
  const alSalir = () => { if (dirty && s.local && hayAlgo() && s.estado !== 'cerrada') guardar('borrador').catch((e) => C.err(e)); quita(); };
  const tecla = (e) => { if (e.key === 'Escape' && document.body.contains(w)) { if (w.querySelector('.sf-l ul')) pintaLista(''); else salir(); } };
  addEventListener('hashchange', alSalir); document.addEventListener('keydown', tecla);

  async function terminar() {
    if (rec) rec.para(); clearTimeout(tm);
    if (!s.local) { C.toast('Elige el local'); w.querySelector('#sf-loc')?.focus(); return; }
    if (!hayAlgo()) { C.toast(s.tipo === 'conversacion' ? 'Escribe qué se habló' : 'Escribe un resumen o contesta alguna pregunta'); return; }
    const faltan = preguntas().filter((p) => { const x = s.r[p.id]; return p.clase !== 'dato' && !(x && (x.nota || x.na)); }).length;
    if (faltan && !(await pregunta(`Quedan ${faltan} preguntas sin contestar.`, 'Guardar igualmente'))) return;
    const bt = w.querySelector('#sf-ok'); bt.disabled = true;
    try {
      await guardar('cerrada'); s.estado = 'cerrada';
      const acs = s.acs.filter((a) => a.texto.trim()).map((a) => { const m = (C.S.members || []).find((x) => x.email === a.email); return { company_id: co, local_id: s.local.id, visita_id: s.id, pregunta_id: a.p || null, texto: a.texto.trim(), responsable: m?.name || null, responsable_email: m ? m.email.toLowerCase() : null, fecha_limite: a.fecha || null }; });
      if (acs.length) { const { error: e } = await sb.from('local_acciones').insert(acs); if (e) { dirty = true; throw e; } s.acs = []; }
      quita(); C.toast('Guardado en el historial de ' + s.local.nombre); o.hecho?.();
    } catch (e) { bt.disabled = false; C.err(e); }
  }

  /* ---------- dictado y reconocimiento ---------- */
  function entiende() {
    if (s.tipo !== 'conversacion' || !s.resumen.trim()) return;
    const r = reconocer(s.resumen, locales); const he = [];
    if (r.canal && r.canal !== s.canal) { s.canal = r.canal; he.push(r.canal.toLowerCase()); }
    if (r.tema && s.tema === 'Otro') { s.tema = r.tema; he.push('tema ' + r.tema.toLowerCase()); }
    candidatos = [];
    if (!s.local) { if (r.locales.length === 1) { s.local = r.locales[0]; he.unshift(s.local.nombre); } else candidatos = r.locales; }
    aviso = he.length ? `He entendido: ${he.join(', ')}. Revísalo antes de guardar.` : candidatos.length ? '¿De qué local se trata?' : aviso;
    draw(); if (s.local) toca();
  }
  function dicta() {
    if (rec) return rec.para();
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { C.toast('Este navegador no permite dictar aquí. Usa el micrófono del teclado.'); return; }
    if (window.__sqRecording) { C.toast('Hay otra grabación en marcha: párala primero.'); return; }
    const base0 = s.resumen.trim(); let oido = '', quiere = true, r;
    const pinta = (vivo) => { s.resumen = [base0, oido, vivo].filter(Boolean).join(' '); const t = w.querySelector('#sf-resumen'); if (t) t.value = s.resumen; };
    const fin = () => { if (!rec) return; rec = null; window.__sqRecording = false; pinta(''); if (cerrada) return; dirty = true; if (s.tipo === 'conversacion') entiende(); else { draw(); toca(); } };
    const arranca = () => {
      r = new SR(); r.lang = 'es-ES'; r.continuous = true; r.interimResults = true;
      r.onresult = (ev) => { let v = ''; for (let i = ev.resultIndex; i < ev.results.length; i++) { const t = ev.results[i][0].transcript.trim(); if (ev.results[i].isFinal) oido += (oido ? ' ' : '') + t; else v += t; } pinta(v); };
      r.onerror = (e) => { if (/not-allowed|audio-capture/.test(e.error)) { quiere = false; C.toast('Permite el micrófono para dictar.'); } };
      r.onend = () => { if (quiere) { try { arranca(); } catch { fin(); } } else fin(); };
      r.start();
    };
    rec = { para: () => { quiere = false; try { r.stop(); } catch { fin(); } } }; window.__sqRecording = true;
    try { arranca(); } catch { quiere = false; fin(); return; }
    const bt = w.querySelector('#sf-mic'); if (bt) bt.textContent = 'Parar';
  }

  /* ---------- pantalla ---------- */
  const locTxt = (l) => [l.marca, l.ciudad || l.provincia, l.dni].filter(Boolean).join(' · ');
  function pintaLista(q) {
    const c = w.querySelector('.sf-l'); c?.querySelector('ul')?.remove(); if (!c || !q.trim()) return;
    const nq = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/\s+/).filter(Boolean);
    const hay = locales.filter((l) => { const t = [l.nombre, locTxt(l)].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); return nq.every((x) => t.includes(x)); }).slice(0, 12);
    const ul = document.createElement('ul'); ul.innerHTML = hay.map((l) => `<li><button type="button" data-loc="${l.id}">${esc(l.nombre)} <small>${esc(locTxt(l))}</small></button></li>`).join('') || '<li style="padding:8px 10px" class="muted">Ningún local abierto con ese nombre</li>';
    c.appendChild(ul); ul.querySelectorAll('[data-loc]').forEach((x) => x.onclick = () => elige(+x.dataset.loc));
  }
  function elige(id) { s.local = locales.find((l) => l.id === id) || s.local; candidatos = []; if (aviso.startsWith('¿')) aviso = ''; draw(); cifras(); previo(); if (hayAlgo()) toca(); }
  const opc = (xs, v) => [...new Set([...xs, v].filter(Boolean))].map((x) => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');
  const chip = (n) => (n == null ? '' : `<span class="sf-n" style="background:${colorNota(n)}">${nota1(n)}</span>`);
  const qHtml = (p) => { const x = s.r[p.id] || {};
    return p.clase === 'dato' ? `<div class="sf-q"><span>${esc(p.texto)}</span><input class="input d" data-dato="${p.id}" value="${esc(x.dato || '')}" placeholder="Escribe el dato" aria-label="${esc(p.texto)}"></div>`
      : `<div class="sf-q" data-q="${p.id}"><span>${esc(p.texto)}</span><span class="sf-s" role="group" aria-label="Nota de 1 a 5">${LETRA.map((n) => `<button type="button" data-n="${n}" aria-pressed="${x.nota === n}" ${x.nota === n ? `style="background:${colorNota(n)}"` : ''}>${n}</button>`).join('')}<button type="button" data-n="0" title="No aplica" aria-label="No aplica" aria-pressed="${!!x.na}" ${x.na ? 'style="background:#cfd5e2"' : ''}>N/A</button></span>${x.nota || x.na || x.comentario ? `<input class="input" data-comen="${p.id}" value="${esc(x.comentario || '')}" placeholder="Comentario (opcional)">` : ''}</div>`; };
  const acHtml = () => s.acs.map((a, i) => `<div class="sf-a"><input class="input" data-at="${i}" value="${esc(a.texto)}" placeholder="Qué hay que hacer" aria-label="Acción"><select class="input" data-ae="${i}" aria-label="Responsable"><option value="">Responsable</option>${(C.S.members || []).map((m) => `<option value="${esc(m.email)}" ${m.email === a.email ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select><input class="input" type="date" data-af="${i}" value="${esc(a.fecha)}" aria-label="Fecha límite"><button class="btn sm ghost" type="button" data-ax="${i}" aria-label="Quitar acción">✕</button></div>`).join('');
  const pieHtml = () => `<span class="sub" id="sf-e" style="flex:1">${s.estado === 'cerrada' ? '' : 'Se guarda solo como borrador'}</span><button class="btn" id="sf-no">${s.estado === 'cerrada' ? 'Cancelar' : 'Cerrar y seguir luego'}</button><button class="btn primary" id="sf-ok">Guardar en el historial</button>`;
  const bindPie = () => { w.querySelector('#sf-no').onclick = salir; w.querySelector('#sf-ok').onclick = terminar; };
  function pintaAcs() {
    const e = w.querySelector('#sf-acs'); if (!e) return; e.innerHTML = acHtml();
    e.querySelectorAll('[data-at]').forEach((x) => x.oninput = () => { s.acs[+x.dataset.at].texto = x.value; toca(); });
    e.querySelectorAll('[data-ae]').forEach((x) => x.onchange = () => { s.acs[+x.dataset.ae].email = x.value; toca(); });
    e.querySelectorAll('[data-af]').forEach((x) => x.onchange = () => { s.acs[+x.dataset.af].fecha = x.value; toca(); });
    e.querySelectorAll('[data-ax]').forEach((x) => x.onclick = () => { const [a] = s.acs.splice(+x.dataset.ax, 1); if (a.p) s.quitadas.push(a.p); pintaAcs(); toca(); });
  }
  function pintaBloque() {
    const e = w.querySelector('#sf-cu'); if (!e) return; const ps = preguntas(); const bl = [...new Set(ps.map((p) => p.bloque))]; b = Math.min(b, Math.max(0, bl.length - 1));
    const rs = respuestas(); const med = new Map(porBloques(rs).map((x) => [x.bloque, x.media]));
    const hechas = (n) => ps.filter((p) => p.bloque === n && s.r[p.id] && (s.r[p.id].nota || s.r[p.id].na || s.r[p.id].dato)).length; const tot = (n) => ps.filter((p) => p.bloque === n).length;
    if (!ps.length) { e.innerHTML = '<p class="sub">Aún no hay preguntas cargadas.</p>'; return; }
    const ver = s.tipo === 'anual' ? [bl[b]] : bl;
    e.innerHTML = `${s.tipo === 'anual' ? `<div class="sf-f" style="align-items:end;grid-template-columns:minmax(0,1fr) auto auto"><label class="field"><span>Bloque</span><select class="input" id="sf-bl">${bl.map((n, i) => `<option value="${i}" ${i === b ? 'selected' : ''}>${i + 1}. ${esc(n)} (${hechas(n)} de ${tot(n)})</option>`).join('')}</select></label><button class="btn" type="button" data-bm="-1" ${b ? '' : 'disabled'}>Anterior</button><button class="btn" type="button" data-bm="1" ${b < bl.length - 1 ? '' : 'disabled'}>Siguiente</button></div>` : ''}
      <div class="sf-bh" style="margin-top:10px"><b>Nota ${s.tipo === 'anual' ? 'de la visita' : 'del mensual'}</b><span id="sf-nt">${chip(mediaDe(rs))}</span></div>
      ${ver.map((n) => `<div class="sf-bh" style="margin-top:10px"><b>${esc(n)}</b><span data-nb="${esc(n)}">${chip(med.get(n))}</span></div>${ps.filter((p) => p.bloque === n).map(qHtml).join('')}`).join('')}`;
    const refresca = () => { const r2 = respuestas(); w.querySelector('#sf-nt').innerHTML = chip(mediaDe(r2)); const m2 = new Map(porBloques(r2).map((x) => [x.bloque, x.media])); e.querySelectorAll('[data-nb]').forEach((x) => { x.innerHTML = chip(m2.get(x.dataset.nb)); }); e.querySelectorAll('#sf-bl option').forEach((x, i) => { x.textContent = `${i + 1}. ${bl[i]} (${hechas(bl[i])} de ${tot(bl[i])})`; }); };
    const enlaza = (raiz) => {
      raiz.querySelectorAll('[data-comen]').forEach((x) => x.oninput = () => { (s.r[+x.dataset.comen] ||= {}).comentario = x.value; toca(); });
      raiz.querySelectorAll('[data-q] [data-n]').forEach((x) => x.onclick = () => {
        const d = x.closest('[data-q]'), id = +d.dataset.q, n = +x.dataset.n, r = (s.r[id] ||= {});
        if (n) { r.nota = r.nota === n ? null : n; r.na = false; } else { r.na = !r.na; r.nota = null; }
        const t = document.createElement('div'); t.innerHTML = qHtml(ps.find((p) => p.id === id)); const nuevo = t.firstElementChild; d.replaceWith(nuevo); enlaza(nuevo.parentNode === e ? e : nuevo); nuevo.querySelector(`[data-n="${n}"]`).focus({ preventScroll: true });
        refresca(); propone(); pintaAcs(); toca();
      });
    };
    enlaza(e);
    e.querySelectorAll('[data-dato]').forEach((x) => x.oninput = () => { (s.r[+x.dataset.dato] ||= {}).dato = x.value.trim(); refresca(); toca(); });
    const ir = (i) => { b = i; pintaBloque(); e.scrollIntoView({ block: 'start' }); };
    const sl = e.querySelector('#sf-bl'); if (sl) sl.onchange = () => ir(+sl.value); e.querySelectorAll('[data-bm]').forEach((x) => x.onclick = () => ir(b + +x.dataset.bm));
  }
  function draw() {
    const pos = w.querySelector('.sf-c')?.scrollTop || 0; const t = s.tipo; const fijo = s.estado === 'cerrada';
    w.innerHTML = `<div class="sf-b"><div class="sf-h"><h3>${fijo ? 'Editar seguimiento' : 'Nuevo seguimiento'}</h3><button class="btn sm ghost" id="sf-x" aria-label="Cerrar">✕</button></div><div class="sf-c">
      ${fijo ? '' : `<div class="sf-t">${Object.entries(TIPO).map(([k, [a, d]]) => `<button type="button" data-t="${k}" aria-pressed="${k === t}"><b>${a}</b><span>${d}</span></button>`).join('')}</div>`}
      <div class="sf-f"><div class="field sf-l" style="grid-column:span 2"><span>Local</span><input class="input" id="sf-loc" autocomplete="off" placeholder="Escribe el nombre, la ciudad o el ID de salón" value="${esc(s.local ? s.local.nombre : '')}" ${fijo || s.id ? 'disabled' : ''} aria-label="Local"></div>
        <label class="field"><span>Fecha</span><input class="input" type="date" id="sf-fecha" value="${esc(s.fecha)}"></label>
        ${t === 'revision' ? `<label class="field"><span>Mes revisado</span><input class="input" type="month" id="sf-mes" value="${s.mes.slice(0, 7)}" ${s.id ? 'disabled' : ''}></label><label class="field"><span>Cómo</span><select class="input" id="sf-como">${opc(['Presencial', 'Por teléfono'], s.como)}</select></label>` : ''}
        ${t === 'conversacion' ? `<label class="field"><span>Cómo</span><select class="input" id="sf-canal">${opc(CANALES, s.canal)}</select></label><label class="field"><span>Tema</span><select class="input" id="sf-tema">${opc(TEMAS, s.tema)}</select></label>` : ''}</div>
      ${aviso || candidatos.length ? `<div class="sf-av" role="status"><span>${esc(aviso)}</span>${candidatos.map((l) => `<button class="btn sm" type="button" data-cand="${l.id}">${esc(l.nombre)}</button>`).join('')}</div>` : ''}
      <div class="sf-cif" id="sf-cif"></div>
      ${conCuest() ? '<div id="sf-cu"></div>' : t === 'revision' ? '<p class="sub">Por teléfono no se pasa el cuestionario.</p>' : ''}
      <div class="field"><span style="display:flex;align-items:center;gap:8px"><label for="sf-resumen" style="flex:1">${t === 'conversacion' ? 'Qué se habló' : 'Resumen'}</label><button class="btn sm" type="button" id="sf-mic">${rec ? 'Parar' : 'Dictar'}</button></span><textarea class="input" id="sf-resumen" placeholder="${t === 'conversacion' ? 'Puedes decir el local, el tema y si fue por teléfono: se rellena solo' : 'Qué has visto, qué se habló, qué se acordó'}">${esc(s.resumen)}</textarea></div>
      <div class="sf-f"><label class="field"><span>Próximos pasos</span><textarea class="input" id="sf-proximos">${esc(s.proximos)}</textarea></label>${t === 'revision' ? `<label class="field"><span>Objetivos</span><textarea class="input" id="sf-objetivos">${esc(s.objetivos)}</textarea></label>` : ''}</div>
      <div><div class="sf-bh"><b>Acciones</b><button class="btn sm" type="button" id="sf-ama">Añadir acción</button></div><p class="sub" style="margin:2px 0 0">Quedan abiertas en el local hasta que se marcan como hechas.${conCuest() ? ' Cada nota de 1 o 2 propone una.' : ''}</p><div id="sf-acs"></div></div>
      <div><label class="field"><span>Fotos</span><input type="file" id="sf-fotos" accept="image/*" multiple></label><div class="sf-fo">${s.fotos.map((f, i) => `<span>${esc(f.nombre)} <button type="button" class="btn sm ghost" data-fx="${i}" aria-label="Quitar foto">✕</button></span>`).join('')}</div></div>
    </div><div class="sf-p">${pieHtml()}</div></div>`;
    const $ = (q) => w.querySelector(q);
    $('#sf-x').onclick = salir; bindPie(); pintaCif(); pintaBloque(); pintaAcs();
    w.querySelectorAll('[data-t]').forEach((x) => x.onclick = () => { if (s.tipo === x.dataset.t) return; s.tipo = x.dataset.t; b = 0; aviso = ''; candidatos = []; propone(); draw(); cifras(); previo(); if (s.id) toca(); });
    const lo = $('#sf-loc'); lo.oninput = () => { if (s.local) { s.local = null; cif = ''; pintaCif(); } pintaLista(lo.value); };
    lo.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); w.querySelector('.sf-l [data-loc]')?.click(); } };
    $('#sf-fecha').onchange = (e) => { s.fecha = e.target.value || hoy(); toca(); };
    if ($('#sf-mes')) $('#sf-mes').onchange = (e) => { if (!e.target.value) return; s.mes = e.target.value + '-01'; cifras(); previo(); };
    if ($('#sf-como')) $('#sf-como').onchange = (e) => { s.como = e.target.value; propone(); draw(); toca(); };
    if ($('#sf-canal')) { $('#sf-canal').onchange = (e) => { s.canal = e.target.value; toca(); }; $('#sf-tema').onchange = (e) => { s.tema = e.target.value; toca(); }; }
    for (const k of ['resumen', 'proximos', 'objetivos']) { const x = $('#sf-' + k); if (x) x.oninput = () => { s[k] = x.value; toca(); }; }
    // al terminar de escribir una conversación sin local, se busca en el texto
    $('#sf-resumen').onchange = () => { if (!rec && s.tipo === 'conversacion' && !s.local) setTimeout(() => { if (!cerrada && !s.local && document.activeElement?.id !== 'sf-loc') entiende(); }, 250); };
    $('#sf-mic').onclick = dicta;
    $('#sf-ama').onclick = () => { s.acs.push({ p: null, texto: '', email: '', fecha: '' }); pintaAcs(); w.querySelector(`[data-at="${s.acs.length - 1}"]`).focus(); };
    w.querySelectorAll('[data-cand]').forEach((x) => x.onclick = () => elige(+x.dataset.cand));
    $('#sf-fotos').onchange = async (e) => {
      if (!s.local) { C.toast('Elige antes el local'); e.target.value = ''; return; }
      const fs = [...e.target.files]; e.target.disabled = true;
      for (const f of fs) { if (f.size > 25 * 1024 * 1024) { C.toast(`«${f.name}» pasa de 25 MB`); continue; } try { pie(`Subiendo ${f.name}…`); s.fotos.push({ ref: await st.upload(co, s.local.id, f), nombre: f.name }); } catch (er) { C.err(er); } }
      if (cerrada) return; draw(); toca();
    };
    w.querySelectorAll('[data-fx]').forEach((x) => x.onclick = () => { s.fotos.splice(+x.dataset.fx, 1); draw(); toca(); });
    $('.sf-c').scrollTop = pos;
  }

  if (o.visita) { carga(o.visita); await accionesDe(); }
  draw(); cifras(); if (!o.visita) previo();
  if (!s.local) w.querySelector('#sf-loc').focus();
}

/* ================= cuestionario (solo administrador) ================= */
export async function editarPreguntas(C) {
  const sb = C.sb, esc = C.esc, co = C.S.me?.company_id || 'provalliance';
  const w = ventana('Preguntas del cuestionario'); const cierra = () => w.remove();
  const pinta = async () => {
    const { data, error } = await sb.from('seg_preguntas').select('*').eq('company_id', co).order('orden_bloque').order('orden'); if (error) { cierra(); throw error; }
    const pos = w.querySelector('.sf-c')?.scrollTop || 0; const bl = [...new Set((data || []).map((p) => p.bloque))];
    const act = (data || []).filter((p) => p.activa);
    w.innerHTML = `<div class="sf-b"><div class="sf-h"><h3>Preguntas del cuestionario</h3><button class="btn sm ghost" data-x aria-label="Cerrar">✕</button></div><div class="sf-c">
      <p class="sub">${act.length} preguntas en la anual y ${act.filter((p) => p.mensual).length} en la mensual. Los cambios valen para los seguimientos nuevos: los ya hechos conservan sus preguntas.</p>
      ${bl.map((n) => `<div><b>${esc(n)}</b><div style="overflow-x:auto"><table class="sf-pr" data-nosort><thead><tr><th>Pregunta</th><th>Respuesta</th><th>Mensual</th><th>Activa</th></tr></thead><tbody>${data.filter((p) => p.bloque === n).map((p) => `<tr data-p="${p.id}"><td><input class="input" data-c="texto" value="${esc(p.texto)}" style="min-width:240px" aria-label="Pregunta"></td><td><select class="input" data-c="clase" style="width:110px" aria-label="Respuesta"><option value="nota" ${p.clase === 'nota' ? 'selected' : ''}>Nota 1-5</option><option value="dato" ${p.clase === 'dato' ? 'selected' : ''}>Dato</option></select></td><td><input type="checkbox" data-c="mensual" ${p.mensual ? 'checked' : ''} aria-label="Mensual"></td><td><input type="checkbox" data-c="activa" ${p.activa ? 'checked' : ''} aria-label="Activa"></td></tr>`).join('')}</tbody></table></div></div>`).join('')}
      <form class="sf-f" id="sf-np" style="align-items:end"><label class="field"><span>Nueva pregunta</span><input class="input" name="texto" required></label><label class="field"><span>Bloque</span><input class="input" name="bloque" list="sf-bls" required><datalist id="sf-bls">${bl.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></label><div><button class="btn primary">Añadir</button></div></form>
    </div><div class="sf-p"><span style="flex:1"></span><button class="btn" data-x>Cerrar</button></div></div>`;
    w.querySelector('.sf-c').scrollTop = pos;
    w.querySelectorAll('[data-x]').forEach((x) => x.onclick = cierra);
    w.querySelectorAll('[data-p] [data-c]').forEach((x) => x.onchange = async () => {
      const v = x.type === 'checkbox' ? x.checked : x.value.trim(); if (v === '') { C.toast('La pregunta no puede quedar vacía'); return pinta(); }
      const { error: e } = await sb.from('seg_preguntas').update({ [x.dataset.c]: v, updated_at: new Date().toISOString(), updated_by: C.S.me.email }).eq('company_id', co).eq('id', +x.closest('[data-p]').dataset.p);
      if (e) C.err(e); else C.toast('Guardado');
    });
    w.querySelector('#sf-np').onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target); const n = String(f.get('bloque')).trim(); const del = data.filter((p) => p.bloque === n);
      const { error: er } = await sb.from('seg_preguntas').insert({ company_id: co, bloque: n, texto: String(f.get('texto')).trim(), orden_bloque: del[0]?.orden_bloque ?? Math.max(0, ...data.map((p) => p.orden_bloque)) + 1, orden: Math.max(0, ...del.map((p) => +p.orden)) + 1 });
      if (er) return C.err(er); C.toast('Pregunta añadida'); pinta().catch((x) => C.err(x));
    };
  };
  w.innerHTML = '<div class="sf-b"><div class="sf-c">Cargando…</div></div>'; await pinta();
}
