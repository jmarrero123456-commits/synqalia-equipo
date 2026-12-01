/* Synqalia · Equipo: actualizaciones estilo Monday
   - Burbuja en cada elemento y subelemento (nº de actualizaciones; azul si hay algo sin leer).
   - Pestaña «Actualizaciones» de la ficha: publicar, responder en hilo, me gusta, editar/borrar lo propio,
     «visto por» y menciones con @persona o @tablero (avisa a todo el grupo de trabajo).
   - Los avisos los crea el servidor (disparador comments_avisos) y se ven en Inicio.
   Todo pasa por la API de datos (tablas comments, comment_likes, item_reads, avisos y las funciones
   mis_burbujas y marcar_leido), sin funciones exclusivas del proveedor. */

let C = null;
const BUB = new Map();     // item_id → { n, last_at, last_author, read_at }
const LIKES = new Map();   // comment_id → [emails]
const READS = new Map();   // item_id → [{ email, read_at }]
const st = { target: null, reply: null, edit: null };

const me = () => C.S.me.email.toLowerCase();
const nameOf = (e) => C.member(e)?.name || e || 'Monday';

export function init(ctx) { C = ctx; }

export async function loadBubbles(ctx) {
  C = ctx || C;
  const { data, error } = await C.sb.rpc('mis_burbujas');
  if (error) { console.warn('burbujas', error.message); return; }
  BUB.clear();
  for (const r of data || []) BUB.set(Number(r.item_id), r);
}

function unread(id) {
  const r = BUB.get(id); if (!r || !r.n) return false;
  if (r.last_author === me()) return false;
  return !r.read_at || r.read_at < r.last_at;
}

/* Burbuja para la celda de nombre (elemento o subelemento) */
export function bubble(id) {
  const r = BUB.get(id); const n = r?.n || 0; const u = unread(id);
  const tip = n ? `${n} actualizaci${n === 1 ? 'ón' : 'ones'}${u ? ' · hay novedades sin leer' : ''}` : 'Escribir una actualización';
  return `<button class="bub${n ? ' has' : ''}${u ? ' new' : ''}" data-bub="${id}" title="${tip}" aria-label="${tip}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 3.5h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z"/></svg>${n ? `<span>${n > 99 ? '99+' : n}</span>` : '<span class="pl">+</span>'}</button>`;
}

/* Abre la ficha en Actualizaciones apuntando a un elemento o subelemento */
export function openUpdates(id) {
  C.openItem(id, { tab: 'com' });
}
export function setTarget(id) { st.target = id; st.reply = null; st.edit = null; }
export function targetFor(it) {
  if (st.target && (st.target === it.id || C.S.items.find((x) => x.id === st.target)?.parent_id === it.id)) return st.target;
  st.target = it.id; return it.id;
}
export function count(it) {
  return [it.id, ...C.S.items.filter((x) => x.parent_id === it.id).map((x) => x.id)].reduce((a, id) => a + (BUB.get(id)?.n || 0), 0);
}

/* Carga comentarios de la ficha y sus subelementos, me gusta y lecturas */
export async function loadFor(it) {
  const ids = [it.id, ...C.S.items.filter((x) => x.parent_id === it.id).map((x) => x.id)];
  const { data } = await C.sb.from('comments').select('*').in('item_id', ids).order('created_at');
  for (const id of ids) C.S.comments[id] = [];
  for (const c of data || []) (C.S.comments[c.item_id] ||= []).push(c);
  const cids = (data || []).map((c) => c.id);
  LIKES.clear();
  if (cids.length) {
    const { data: lk } = await C.sb.from('comment_likes').select('comment_id,email').in('comment_id', cids);
    for (const l of lk || []) (LIKES.get(l.comment_id) || LIKES.set(l.comment_id, []).get(l.comment_id)).push(l.email.toLowerCase());
  }
  const { data: rd } = await C.sb.from('item_reads').select('email,item_id,read_at').in('item_id', ids);
  READS.clear();
  for (const r of rd || []) (READS.get(r.item_id) || READS.set(r.item_id, []).get(r.item_id)).push(r);
}

/* Marca como leído lo que se está viendo */
async function markRead(id) {
  const r = BUB.get(id);
  if (r && !unread(id)) return;
  const now = new Date().toISOString();
  if (r) r.read_at = now;
  const list = READS.get(id) || READS.set(id, []).get(id);
  const mine = list.find((x) => x.email.toLowerCase() === me()); if (mine) mine.read_at = now; else list.push({ email: me(), item_id: id, read_at: now });
  await C.sb.rpc('marcar_leido', { p_item: id });
  document.querySelectorAll(`[data-bub="${id}"]`).forEach((b) => b.classList.remove('new'));
}
function afterShow() { if (st.target) setTimeout(() => markRead(st.target), 400); }

/* Quién puede ser mencionado en este tablero */
function mentionables(b) {
  const sp = b.space_id;
  const inSpace = new Set((C.S.spaceMembers || []).filter((m) => m.space_id === sp).map((m) => m.email.toLowerCase()));
  return C.S.members.filter((m) => m.role === 'admin' || inSpace.has(m.email.toLowerCase()));
}

function renderBody(c) {
  let h = C.esc(c.body);
  const ms = c.mentions || [];
  for (const e of ms) {
    if (e === '@tablero') { h = h.replace(/@tablero\b/gi, '<span class="mnt">@tablero</span>'); continue; }
    const n = C.member(e)?.name; if (!n) continue;
    const re = new RegExp('@' + C.esc(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    h = h.replace(re, `<span class="mnt">@${C.esc(n)}</span>`);
  }
  return h;
}

function seenBy(c) {
  const list = (READS.get(c.item_id) || []).filter((r) => r.read_at >= c.created_at && r.email.toLowerCase() !== (c.author_email || '').toLowerCase());
  if (!list.length) return '';
  return `<span class="seen" title="Visto por ${C.esc(list.map((r) => nameOf(r.email)).join(', '))}">👁 ${list.length}</span>`;
}

function oneHtml(c, isReply) {
  const lk = LIKES.get(c.id) || []; const mine = (c.author_email || '').toLowerCase() === me();
  const editing = st.edit === c.id;
  return `<div class="upd${isReply ? ' rep' : ''}" data-cid="${c.id}">
    ${C.avatar(c.author_email || '?')}
    <div class="ub">
      <div class="um"><b>${C.esc(nameOf(c.author_email))}</b> · ${C.ago(c.created_at)}${c.edited_at ? ' · <i>editado</i>' : ''}${seenBy(c)}</div>
      ${editing ? `<div class="ucomp"><textarea class="input" data-edtx="${c.id}">${C.esc(c.body)}</textarea><div class="ua"><button class="btn sm" data-edcancel>Cancelar</button><button class="btn sm primary" data-edsave="${c.id}">Guardar</button></div></div>`
        : `<div class="ut">${renderBody(c)}</div>`}
      <div class="ua">
        <button class="lnk${lk.includes(me()) ? ' on' : ''}" data-like="${c.id}" title="${C.esc(lk.map(nameOf).join(', '))}">👍 Me gusta${lk.length ? ' · ' + lk.length : ''}</button>
        ${isReply ? '' : `<button class="lnk" data-reply="${c.id}">↩ Responder</button>`}
        ${mine && !editing ? `<button class="lnk" data-edit="${c.id}">Editar</button><button class="lnk danger" data-cdel="${c.id}">Borrar</button>` : ''}
      </div>
    </div></div>`;
}

function composer(id, ph) {
  return `<div class="ucomp" data-comp="${id}"><div class="mwrap"><textarea class="input" placeholder="${ph}" data-ctx="${id}"></textarea><div class="mlist" hidden></div></div>
    <div class="ua"><span class="hint">Escribe @ para mencionar a alguien o @tablero para avisar a todos</span><button class="btn sm primary" data-pub="${id}">${id === 'main' ? 'Publicar' : 'Responder'}</button></div></div>`;
}

/* HTML de la pestaña */
export function tabHtml(it, b, canWrite) {
  const target = targetFor(it);
  const subs = C.S.items.filter((x) => x.parent_id === it.id).sort((a, z) => a.position - z.position);
  const chips = subs.length ? `<div class="uchips"><button data-utgt="${it.id}" class="${target === it.id ? 'on' : ''}">${C.esc(it.name)}${BUB.get(it.id)?.n ? ` <span>${BUB.get(it.id).n}</span>` : ''}</button>${subs.map((s) => `<button data-utgt="${s.id}" class="${target === s.id ? 'on' : ''}${unread(s.id) ? ' new' : ''}">↳ ${C.esc(s.name)}${BUB.get(s.id)?.n ? ` <span>${BUB.get(s.id).n}</span>` : ''}</button>`).join('')}</div>` : '';
  const coms = C.S.comments[target];
  if (!coms) return chips + '<div class="empty">Cargando…</div>';
  const tops = coms.filter((c) => !c.parent_id).sort((a, z) => z.created_at.localeCompare(a.created_at));
  const reps = (pid) => coms.filter((c) => c.parent_id === pid).sort((a, z) => a.created_at.localeCompare(z.created_at));
  return `${chips}${canWrite ? composer('main', 'Escribe una actualización…') : ''}
    <div class="ulist">${tops.map((c) => `<div class="uthread">${oneHtml(c, false)}<div class="ureps">${reps(c.id).map((r) => oneHtml(r, true)).join('')}${st.reply === c.id && canWrite ? composer(String(c.id), 'Escribe una respuesta…') : ''}</div></div>`).join('') || '<div class="empty">Sin actualizaciones todavía. Escribe la primera.</div>'}</div>`;
}

/* Eventos de la pestaña */
export function bindTab(root, it, b) {
  const target = targetFor(it);
  afterShow();
  root.querySelectorAll('[data-utgt]').forEach((x) => x.onclick = () => { setTarget(+x.dataset.utgt); C.renderDrawer(); afterShow(); });
  root.querySelectorAll('[data-reply]').forEach((x) => x.onclick = () => { st.reply = +x.dataset.reply; C.renderDrawer(); setTimeout(() => root.querySelector(`[data-ctx="${st.reply}"]`)?.focus(), 30); });
  root.querySelectorAll('[data-edit]').forEach((x) => x.onclick = () => { st.edit = +x.dataset.edit; C.renderDrawer(); });
  root.querySelectorAll('[data-edcancel]').forEach((x) => x.onclick = () => { st.edit = null; C.renderDrawer(); });
  root.querySelectorAll('[data-edsave]').forEach((x) => x.onclick = async () => {
    const id = +x.dataset.edsave; const body = root.querySelector(`[data-edtx="${id}"]`).value.trim(); if (!body) return;
    const { error } = await C.sb.from('comments').update({ body, edited_at: new Date().toISOString() }).eq('id', id);
    if (error) return C.err(error);
    const c = C.S.comments[target].find((z) => z.id === id); if (c) { c.body = body; c.edited_at = new Date().toISOString(); }
    st.edit = null; C.renderDrawer();
  });
  root.querySelectorAll('[data-cdel]').forEach((x) => x.onclick = async () => {
    const id = +x.dataset.cdel;
    if (!(await C.confirmBox('¿Borrar esta actualización? Se borran también sus respuestas.'))) return;
    const { error } = await C.sb.from('comments').delete().eq('id', id);
    if (error) return C.err(error);
    const n = C.S.comments[target].filter((z) => z.id === id || z.parent_id === id).length;
    C.S.comments[target] = C.S.comments[target].filter((z) => z.id !== id && z.parent_id !== id);
    const r = BUB.get(target); if (r) r.n = Math.max(0, r.n - n);
    C.renderDrawer(); C.renderMain();
  });
  root.querySelectorAll('[data-like]').forEach((x) => x.onclick = async () => {
    const id = +x.dataset.like; const lk = LIKES.get(id) || LIKES.set(id, []).get(id);
    if (lk.includes(me())) { lk.splice(lk.indexOf(me()), 1); await C.sb.from('comment_likes').delete().eq('comment_id', id).eq('email', me()); }
    else { lk.push(me()); await C.sb.from('comment_likes').insert({ comment_id: id, email: me() }); }
    C.renderDrawer();
  });
  root.querySelectorAll('[data-ctx]').forEach((ta) => mentionBox(ta, b));
  root.querySelectorAll('[data-pub]').forEach((x) => x.onclick = () => publish(x.dataset.pub, root, target, b));
}

/* Autocompletar de menciones */
function mentionBox(ta, b) {
  const list = ta.parentNode.querySelector('.mlist');
  const people = mentionables(b);
  let sel = 0, opts = [];
  const close = () => { list.hidden = true; opts = []; };
  const q = () => { const v = ta.value.slice(0, ta.selectionStart); const m = /(^|\s)@([\wÁÉÍÓÚÜÑáéíóúüñ.\- ]{0,30})$/.exec(v); return m ? m[2] : null; };
  const paint = () => {
    const s = q(); if (s == null) return close();
    const n = s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const all = [{ email: '@tablero', name: 'tablero', sub: 'Avisa a todo el grupo de trabajo' }, ...people.map((m) => ({ email: m.email.toLowerCase(), name: m.name, color: m.color }))];
    opts = all.filter((o) => o.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).some((w) => w.startsWith(n)) || o.name.toLowerCase().startsWith(n)).slice(0, 8);
    if (!opts.length) return close();
    sel = Math.min(sel, opts.length - 1);
    list.innerHTML = opts.map((o, i) => `<button type="button" data-mi="${i}" class="${i === sel ? 'on' : ''}">${o.email === '@tablero' ? '<span class="av" style="background:#0f766e">@</span>' : C.avatar(o.email)}<span><b>${C.esc(o.name)}</b>${o.sub ? `<small>${o.sub}</small>` : ''}</span></button>`).join('');
    list.hidden = false;
    list.querySelectorAll('[data-mi]').forEach((x) => x.onmousedown = (e) => { e.preventDefault(); pick(+x.dataset.mi); });
  };
  const pick = (i) => {
    const o = opts[i]; if (!o) return;
    const pos = ta.selectionStart; const before = ta.value.slice(0, pos); const after = ta.value.slice(pos);
    const start = before.lastIndexOf('@');
    const ins = '@' + o.name + ' ';
    ta.value = before.slice(0, start) + ins + after;
    const p = start + ins.length; ta.setSelectionRange(p, p);
    const set = new Set((ta.dataset.ms || '').split(',').filter(Boolean)); set.add(o.email); ta.dataset.ms = [...set].join(',');
    close(); ta.focus();
  };
  ta.addEventListener('input', () => { sel = 0; paint(); });
  ta.addEventListener('keydown', (e) => {
    if (list.hidden) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); ta.closest('.ucomp').querySelector('[data-pub]').click(); } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % opts.length; paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + opts.length) % opts.length; paint(); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(sel); }
    else if (e.key === 'Escape') { close(); }
  });
  ta.addEventListener('blur', () => setTimeout(close, 150));
}

async function publish(which, root, target, b) {
  const ta = root.querySelector(`[data-ctx="${which}"]`); const body = ta.value.trim(); if (!body) return;
  // solo cuentan las menciones que siguen escritas en el texto
  const ms = (ta.dataset.ms || '').split(',').filter(Boolean).filter((e) => e === '@tablero' ? /@tablero\b/i.test(body) : body.includes('@' + (C.member(e)?.name || '§')));
  const row = { item_id: target, author_email: me(), body, mentions: ms };
  if (which !== 'main') row.parent_id = +which;
  const btn = root.querySelector(`[data-pub="${which}"]`); btn.disabled = true;
  const { data, error } = await C.sb.from('comments').insert(row).select().single();
  btn.disabled = false;
  if (error) return C.err(error);
  const list = (C.S.comments[target] ||= []); if (!list.find((x) => x.id === data.id)) list.push(data);
  const r = BUB.get(target) || BUB.set(target, { item_id: target, n: 0 }).get(target);
  r.n += 1; r.last_at = data.created_at; r.last_author = me(); r.read_at = data.created_at;
  st.reply = null;
  const top = C.S.items.find((x) => x.id === target); const parent = top?.parent_id ? C.S.items.find((x) => x.id === top.parent_id) : top;
  const uc = b.settings?.ultimo_contacto; if (uc && parent) await C.setField(parent.id, uc, new Date().toISOString().slice(0, 10));
  if (ms.length) C.toast(ms.includes('@tablero') ? 'Publicado y avisado a todo el tablero' : `Publicado · aviso a ${ms.map((e) => (C.member(e)?.name || e).split(' ')[0]).join(', ')}`);
  C.renderDrawer(); C.renderMain();
}

/* Tiempo real: llega un comentario de otra persona */
export function onComment(c) {
  if ((c.author_email || '').toLowerCase() === me()) return false;
  const r = BUB.get(c.item_id) || BUB.set(c.item_id, { item_id: c.item_id, n: 0 }).get(c.item_id);
  r.n += 1; r.last_at = c.created_at; r.last_author = (c.author_email || '').toLowerCase();
  const list = C.S.comments[c.item_id]; if (list && !list.find((x) => x.id === c.id)) list.push(c);
  if (C.S.open && st.target === c.item_id && C.S.drawerTab === 'com') setTimeout(() => markRead(c.item_id), 400);
  return true;
}

export const CSS = `
  .nm { position:relative; } .nm .bub { margin-left:auto; flex:none; }
  .bub { display:inline-flex; align-items:center; gap:3px; border:0; background:transparent; color:var(--muted); cursor:pointer; padding:2px 4px; border-radius:6px; font:inherit; font-size:11.5px; font-weight:700; line-height:1; opacity:.45; }
  .bub svg { width:17px; height:17px; fill:none; stroke:currentColor; stroke-width:1.5; }
  .bub .pl { font-size:12px; margin-left:-2px; }
  tr:hover .bub, .bub.has { opacity:1; } .bub:hover { background:var(--soft); color:var(--accent); }
  .bub.has { color:#676879; } .bub.has svg { fill:rgba(103,104,121,.12); }
  .bub.new { color:#fff; background:#0073ea; } .bub.new svg { stroke:#fff; fill:rgba(255,255,255,.2); }
  .uchips { display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px; }
  .uchips button { border:1px solid var(--line); background:var(--panel); color:inherit; border-radius:999px; padding:4px 10px; font:inherit; font-size:12.5px; cursor:pointer; max-width:240px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .uchips button.on { border-color:var(--accent); background:var(--accent-soft); color:var(--accent); font-weight:700; }
  .uchips button.new { border-color:#0073ea; } .uchips button span { font-weight:700; opacity:.8; }
  .ucomp { display:grid; gap:6px; margin-bottom:12px; } .ucomp textarea { min-height:70px; resize:vertical; }
  .ucomp .ua { justify-content:flex-end; } .ucomp .hint { font-size:12px; color:var(--muted); margin-right:auto; }
  .mwrap { position:relative; } .mlist[hidden] { display:none !important; }
  .mlist { position:absolute; left:0; top:100%; z-index:30; background:var(--panel); border:1px solid var(--line); border-radius:10px; box-shadow:var(--shadow); min-width:240px; padding:4px; display:grid; }
  .mlist button { display:flex; gap:8px; align-items:center; border:0; background:transparent; color:inherit; text-align:left; padding:6px 8px; border-radius:8px; font:inherit; cursor:pointer; }
  .mlist button.on, .mlist button:hover { background:var(--accent-soft); }
  .mlist small { display:block; color:var(--muted); font-size:11.5px; }
  .uthread { border:1px solid var(--line); border-radius:12px; padding:10px 12px; margin-bottom:10px; background:var(--panel); }
  .upd { display:grid; grid-template-columns:28px 1fr; gap:8px; }
  .upd .um { color:var(--muted); font-size:12px; display:flex; gap:4px; align-items:center; flex-wrap:wrap; }
  .upd .ut { white-space:pre-wrap; font-size:14px; margin:3px 0 4px; overflow-wrap:anywhere; }
  .upd .ua, .ucomp .ua { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  .lnk { border:0; background:transparent; color:var(--muted); cursor:pointer; padding:2px 0; font:inherit; font-size:12.5px; }
  .lnk:hover, .lnk.on { color:var(--accent); } .lnk.on { font-weight:700; } .lnk.danger:hover { color:var(--bad); }
  .ureps { margin:8px 0 0 36px; display:grid; gap:8px; } .ureps:empty { display:none; }
  .upd.rep { border-top:1px solid var(--line); padding-top:8px; }
  .mnt { color:#0073ea; background:rgba(0,115,234,.1); border-radius:4px; padding:0 3px; font-weight:600; }
  .seen { margin-left:6px; font-size:11.5px; cursor:default; }
`;
