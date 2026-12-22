/* Informe de la ficha de Google y guía de alta para el franquiciado (22/12/2026, validado por Jaime).
   «Preparar informe»: la función google-places (op informe) junta nota, evolución, competencia cercana y reseñas
   destacadas; aquí se maqueta en HTML con estilos en línea (vale para Outlook y para imprimir) y se deja como borrador
   en el Outlook de quien lo prepara (función correo-borrador). Sin Microsoft 365 conectado se descarga un .eml.
   «Guía para darnos de alta»: el paso a paso para que el franquiciado nos invite como Administrador. La dirección sale
   de google_reglas.email_alta (Locations › Ajustes), nunca del código. La misma guía va al final del PDF del acuerdo. */
let C, fn, empresa;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nf = (n, d = 0) => (n == null || !isFinite(n) ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' }));
const fecha = (d) => (d ? String(d).slice(8, 10) + '/' + String(d).slice(5, 7) + '/' + String(d).slice(0, 4) : '');
const star = (n) => '★'.repeat(Math.max(0, Math.min(5, Math.round(n || 0)))) + '☆'.repeat(5 - Math.max(0, Math.min(5, Math.round(n || 0))));
const F = 'font-family:Aptos,Calibri,Arial,sans-serif;color:#1f2937';
const H2 = 'font-size:16px;margin:22px 0 8px;color:#111827';
const TD = 'padding:6px 10px;border-bottom:1px solid #e5e7eb;font-size:13px';

export function init(h) { C = h.C; fn = h.fn; empresa = h.empresa; }

export const botones = (l) => `<button class="btn sm" data-grinf="${l.id}">Preparar informe para el franquiciado</button><button class="btn sm ghost" data-grguia="${l.id}">Guía para darnos de alta</button>`;

export function guiaHtml(email) {
  const dir = email ? `<b>${esc(email)}</b>` : 'la dirección que te indique tu área manager';
  const pasos = ['Entra en Google con la cuenta que administra la ficha de tu salón.',
    'Busca el nombre de tu salón en Google o en Google Maps. Arriba te aparecerá tu Perfil de Empresa.',
    'Pulsa los tres puntos (⋮) o «Más» y elige <b>Configuración del Perfil de Empresa</b>.',
    'Entra en <b>Personas y acceso</b>.',
    'Pulsa <b>Añadir</b> (el icono de una persona con +).',
    `Escribe nuestra dirección: ${dir}.`,
    'En «Acceso», elige <b>Administrador</b> (no Propietario).',
    'Pulsa <b>Invitar</b>.',
    'Avisa a tu área manager. Aceptamos la invitación y en un día la ficha aparece como gestionada.'];
  return `<div style="${F}"><h2 style="${H2}">Cómo darnos acceso a la ficha de Google de tu salón</h2>
    <p style="font-size:13.5px;margin:0 0 8px">Tú sigues siendo el propietario de la ficha. Nosotros entramos como administradores para responder reseñas, mantener el horario y publicar novedades. Puedes quitarnos el acceso cuando quieras.</p>
    <ol style="font-size:13.5px;margin:0 0 8px;padding-left:22px;line-height:1.55">${pasos.map((p) => `<li>${p}</li>`).join('')}</ol>
    <p style="font-size:13px;margin:0;color:#4b5563">Si no ves la opción, seguramente tu cuenta no es la propietaria. Pídeselo a quien lo sea, o llama a tu área manager y lo hacemos contigo por teléfono.</p></div>`;
}

export function informeHtml(d, conGuia) {
  const f = d.ficha || {}, s = d.salon || {}, z = d.zona, ev = d.evolucion || {};
  const nombre = f.titulo || s.nombre || 'tu salón';
  const dif = (x) => (x && f.nota != null ? `${f.nota - x.nota >= 0 ? '+' : ''}${nf(f.nota - x.nota, 1)} desde el ${fecha(x.dia)} (${nf(x.nota, 1)})` : '');
  const evo = [dif(ev.hace365), dif(ev.hace90)].filter(Boolean);
  const cuota = d.cuota != null ? nf(d.cuota, 2).replace(/,00$/, '') : '10';
  const comp = d.competencia || [];
  const filas = [{ nombre: `${nombre} (tu salón)`, nota: f.nota, total: f.total, distancia_m: null, yo: true }, ...comp].sort((a, b) => (b.nota || 0) - (a.nota || 0) || (b.total || 0) - (a.total || 0));
  const revs = f.resenas || [];
  const neg = revs.filter((r) => (r.estrellas || 0) <= 3).length;
  const hola = d.contacto ? `Hola, ${esc(String(d.contacto).split(' ')[0])}:` : 'Hola:';
  return `<div style="${F};max-width:680px">
    <p style="font-size:14px;margin:0 0 10px">${hola}</p>
    <p style="font-size:14px;margin:0 0 10px">Te paso un resumen de cómo está hoy la ficha de Google de <b>${esc(nombre)}</b>, que es lo primero que ve un cliente cuando busca una peluquería cerca. Al final te cuento cómo podemos ayudarte a cuidarla.</p>
    <h2 style="${H2}">1. Tu ficha hoy</h2>
    <table cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>
      <td style="padding:10px 16px;background:#f3f4f6;border-radius:8px;text-align:center"><div style="font-size:12px;color:#6b7280">Nota en Google</div><div style="font-size:28px;font-weight:700">${nf(f.nota, 1)}</div><div style="color:#f59e0b;font-size:15px">${star(f.nota)}</div></td>
      <td style="width:12px"></td>
      <td style="padding:10px 16px;background:#f3f4f6;border-radius:8px;text-align:center"><div style="font-size:12px;color:#6b7280">Reseñas</div><div style="font-size:28px;font-weight:700">${nf(f.total)}</div><div style="font-size:12px;color:#6b7280">${f.leida_at ? 'a ' + fecha(f.leida_at) : ''}</div></td>
      ${z && z.puesto ? `<td style="width:12px"></td><td style="padding:10px 16px;background:#f3f4f6;border-radius:8px;text-align:center"><div style="font-size:12px;color:#6b7280">Puesto en tu zona</div><div style="font-size:28px;font-weight:700">${z.puesto}º</div><div style="font-size:12px;color:#6b7280">de ${nf((z.n || 0) + 1)} peluquerías</div></td>` : ''}
    </tr></table>
    ${evo.length ? `<p style="font-size:13px;margin:8px 0 0;color:#4b5563">Evolución de la nota: ${evo.join(' · ')}.</p>` : ''}
    ${comp.length ? `<h2 style="${H2}">2. Tu zona</h2>
    <p style="font-size:13.5px;margin:0 0 6px">Las peluquerías más cercanas a tu salón (a menos de 1,5 km), ordenadas por nota.${z?.nota_zona != null ? ` Su nota media es ${nf(z.nota_zona, 1)}${f.nota != null ? `; la tuya, ${nf(f.nota, 1)}` : ''}.` : ''}</p>
    <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%"><tr><th style="${TD};text-align:left;color:#6b7280">Peluquería</th><th style="${TD};text-align:right;color:#6b7280">Distancia</th><th style="${TD};text-align:right;color:#6b7280">Nota</th><th style="${TD};text-align:right;color:#6b7280">Reseñas</th></tr>
    ${filas.map((c) => `<tr${c.yo ? ' style="background:#eef6ff;font-weight:600"' : ''}><td style="${TD}">${esc(c.nombre)}</td><td style="${TD};text-align:right">${c.distancia_m != null ? nf(c.distancia_m) + ' m' : ''}</td><td style="${TD};text-align:right">${nf(c.nota, 1)}</td><td style="${TD};text-align:right">${nf(c.total)}</td></tr>`).join('')}</table>` : ''}
    ${revs.length ? `<h2 style="${H2}">${comp.length ? 3 : 2}. Lo que leen tus clientes</h2>
    <p style="font-size:13.5px;margin:0 0 6px">Estas son las reseñas que Google enseña destacadas en tu ficha${neg ? `; ${neg === 1 ? 'una es' : neg + ' son'} de 3 estrellas o menos` : ''}.</p>
    ${revs.map((r) => { const mala = (r.estrellas || 0) <= 3; return `<div style="border-left:3px solid ${mala ? '#dc2626' : '#d1d5db'};padding:4px 10px;margin:0 0 8px;${mala ? 'background:#fef2f2' : ''}"><div style="font-size:12.5px;color:#6b7280"><span style="color:#f59e0b">${star(r.estrellas)}</span> ${esc(r.autor || 'Anónimo')}${r.hace ? ' · ' + esc(r.hace) : ''}</div>${r.texto ? `<div style="font-size:13px;margin-top:2px">${esc(String(r.texto).slice(0, 400))}${String(r.texto).length > 400 ? '…' : ''}</div>` : ''}</div>`; }).join('')}
    <p style="font-size:11px;color:#9ca3af;margin:0">Datos de Google Maps.</p>` : ''}
    <div style="border:1px solid #fcd34d;background:#fffbeb;border-radius:8px;padding:10px 12px;margin:16px 0 0;font-size:13.5px">Mira en Google Maps cuántas reseñas tienes <b>sin responder</b>${f.maps_uri ? ` (<a href="${esc(f.maps_uri)}">abre tu ficha</a>)` : ''}. Google valora que el salón conteste, y el cliente que lee una crítica sin respuesta se queda solo con esa versión.</div>
    <h2 style="${H2}">${(comp.length ? 3 : 2) + (revs.length ? 1 : 0)}. Si la gestionamos nosotros</h2>
    <ul style="font-size:13.5px;margin:0;padding-left:20px;line-height:1.6">
      <li>Respondemos las reseñas de 4 y 5 estrellas, con el tono de la marca.</li>
      <li>Te avisamos al momento de cada reseña de 1 a 3 estrellas para hablarlo con el equipo y contestar bien.</li>
      <li>Horario de festivos y cierres siempre al día.</li>
      <li>Publicaciones de la marca (campañas, novedades) en tu ficha.</li>
      <li>El cartel con código QR para pedir reseñas en el salón.</li>
    </ul>
    <p style="font-size:13.5px;margin:8px 0 0">Coste: <b>${cuota} € al mes + IVA</b>. <b>Tú sigues siendo el propietario de la ficha</b> y puedes quitarnos el acceso cuando quieras.</p>
    <h2 style="${H2}">${(comp.length ? 4 : 3) + (revs.length ? 1 : 0)}. Cómo empezar</h2>
    <p style="font-size:13.5px;margin:0">Contéstame a este correo y te envío el acuerdo para firmarlo en línea. Una vez firmado, solo tienes que darnos acceso a la ficha${conGuia ? ' siguiendo la guía de abajo' : ''}; son dos minutos.</p>
    ${conGuia ? `<hr style="border:none;border-top:1px solid #e5e7eb;margin:22px 0 4px">${guiaHtml(d.email_alta)}` : ''}
  </div>`;
}

const imprimir = (titulo, cuerpo) => {
  const w = window.open('', '_blank'); if (!w) return C.toast('El navegador ha bloqueado la ventana: permite las ventanas emergentes');
  w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>body{margin:28px}@media print{body{margin:0}}</style></head><body>${cuerpo}</body></html>`);
  w.document.close(); setTimeout(() => w.print(), 300);
};

function modal(html) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal"><div class="box" style="max-width:820px;width:96vw;max-height:92vh;overflow:auto">${html}</div></div>`;
  const cerrar = () => { root.innerHTML = ''; };
  root.querySelector('.modal').addEventListener('click', (e) => { if (e.target.classList.contains('modal')) cerrar(); });
  root.querySelectorAll('[data-cerrar]').forEach((b) => b.onclick = cerrar);
  return { root, cerrar };
}

async function abrirInforme(localId, btn) {
  btn.disabled = true; const t = btn.textContent; btn.textContent = 'Preparando…';
  let d;
  try { d = await fn('informe', { local_id: localId }, 'google-places'); }
  catch (e) { C.err(e); btn.disabled = false; btn.textContent = t; return; }
  btn.disabled = false; btn.textContent = t;
  const nombre = d.ficha?.titulo || d.salon?.nombre || '';
  const { root, cerrar } = modal(`<h3 style="margin-top:0">Informe de la ficha de Google · ${esc(nombre)}</h3>
    <p class="sub" style="margin-top:0">Se crea como <b>borrador en tu Outlook</b>: lo revisas, lo cambias si quieres y lo envías tú.${d.aviso_competencia ? ' No se ha podido leer la competencia ahora; el informe sale sin ese bloque.' : ''}</p>
    <div style="display:grid;gap:8px;grid-template-columns:1fr 1fr">
      <label class="field" style="margin:0"><span>Para (correo del franquiciado)</span><input class="input" id="gri-para" type="email" value="${esc(d.para)}" placeholder="correo@franquiciado.com"></label>
      <label class="field" style="margin:0"><span>Asunto</span><input class="input" id="gri-asunto" value="${esc(`Tu ficha de Google: ${nombre}`)}"></label>
    </div>
    <label class="gr-row" style="font-size:13px;margin:8px 0"><input type="checkbox" id="gri-guia" checked> Añadir al final la guía para darnos acceso a la ficha</label>
    ${d.email_alta ? '' : '<div class="gr-note" style="margin:0 0 8px">Falta la dirección a la que nos invitan: un administrador la pone en Locations › Ajustes. Mientras, la guía dice «la dirección que te indique tu área manager».</div>'}
    <iframe id="gri-prev" style="width:100%;height:52vh;border:1px solid var(--line,#e5e7eb);border-radius:10px;background:#fff"></iframe>
    <div class="gr-row" style="justify-content:flex-end;margin-top:10px;flex-wrap:wrap">
      <button class="btn ghost" data-cerrar>Cerrar</button><button class="btn" id="gri-pdf">Imprimir o guardar PDF</button><button class="btn primary" id="gri-ok">Crear borrador en Outlook</button></div>`);
  const cuerpo = () => informeHtml(d, root.querySelector('#gri-guia').checked);
  const pinta = () => { root.querySelector('#gri-prev').srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:16px">${cuerpo()}</body></html>`; };
  pinta(); root.querySelector('#gri-guia').onchange = pinta;
  root.querySelector('#gri-pdf').onclick = () => imprimir(`Ficha de Google · ${nombre}`, cuerpo());
  root.querySelector('#gri-ok').onclick = async (e) => {
    const b = e.currentTarget, para = root.querySelector('#gri-para').value.trim(), asunto = root.querySelector('#gri-asunto').value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(para)) return C.toast('Escribe el correo del franquiciado');
    b.disabled = true; b.textContent = 'Creando…';
    const html = cuerpo();
    let via = 'outlook';
    const w = window.open('about:blank', '_blank');
    try {
      const { data, error } = await C.sb.functions.invoke('correo-borrador', { body: { action: 'draftNew', para, cc: '', asunto, html } });
      if (error || data?.error) { let m = data?.error || error.message; try { const j = await error.context.json(); m = j.error || j.message || m; } catch {} throw new Error(m); }
      if (w && data.webLink) w.location = data.webLink; else if (w) w.close();
      C.toast('Borrador listo en tu Outlook: revísalo y pulsa Enviar');
    } catch (er) {
      if (w) w.close();
      via = 'eml';
      const E = await import('./correo-eml.js?v=2');
      E.descargarEml({ para, cc: '', asunto, texto: '', html });
      await C.confirmBox('Correo preparado', `No se ha podido crear el borrador en Outlook (${er.message || er}). Se ha descargado el correo: ábrelo desde las descargas y se abre en Outlook listo para revisar y enviar.\n\nPara que la próxima vez quede directamente en tu Outlook, conecta Microsoft 365 en Mi trabajo.`);
    }
    try { await fn('informe_anotar', { local_id: localId, para, via }, 'google-places'); } catch (er) { console.warn('informe_anotar', er); }
    cerrar();
  };
}

async function abrirGuia(btn) {
  btn.disabled = true;
  const { data } = await C.sb.from('google_reglas').select('email_alta').eq('company_id', empresa()).maybeSingle().then((r) => r, () => ({ data: null }));
  btn.disabled = false;
  const g = guiaHtml(data?.email_alta || '');
  const { root } = modal(`${g}${data?.email_alta ? '' : '<div class="gr-note" style="margin-top:10px">Falta la dirección a la que nos invitan: un administrador la pone en Locations › Ajustes.</div>'}
    <p class="muted" style="font-size:12px;margin:12px 0 0">Esta guía sale también como última página del PDF del acuerdo de gestión de la ficha.</p>
    <div class="gr-row" style="justify-content:flex-end;margin-top:10px"><button class="btn ghost" data-cerrar>Cerrar</button><button class="btn" id="grg-copiar">Copiar texto</button><button class="btn primary" id="grg-pdf">Imprimir o guardar PDF</button></div>`);
  root.querySelector('#grg-pdf').onclick = () => imprimir('Guía para darnos acceso a la ficha de Google', g);
  root.querySelector('#grg-copiar').onclick = async () => {
    const tmp = document.createElement('div'); tmp.innerHTML = g;
    try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([g], { type: 'text/html' }), 'text/plain': new Blob([tmp.innerText], { type: 'text/plain' }) })]); }
    catch { await navigator.clipboard.writeText(tmp.innerText); }
    C.toast('Guía copiada: pégala en un correo o un WhatsApp');
  };
}

export function bind(el) {
  el.querySelectorAll('[data-grinf]').forEach((b) => b.onclick = () => abrirInforme(+b.dataset.grinf, b));
  el.querySelectorAll('[data-grguia]').forEach((b) => b.onclick = () => abrirGuia(b));
}
