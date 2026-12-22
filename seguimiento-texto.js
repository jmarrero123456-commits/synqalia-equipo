/* Synqalia · Red · Reconocer el local, el tema y el canal en el texto de una conversación (sin IA). */
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const CANALES = ['Llamada', 'Reunión', 'WhatsApp', 'Correo', 'Visita sin cuestionario', 'Nota'];
export const TEMAS = ['Deuda', 'Personal', 'Obra o mantenimiento', 'Producto y compras', 'Ventas', 'Marketing', 'Reseñas de Google', 'Contrato', 'Otro'];
const RE_CANAL = [['WhatsApp', /\b(whatsapp|wasap|guasap|whatsap)\b/], ['Correo', /\b(correo|email|mail)\b/], ['Llamada', /\b(llamada|llamado|llame|llamo|telefono|telefonica)\b/], ['Reunión', /\b(reunion|reunido|reunimos|teams|videollamada)\b/], ['Visita sin cuestionario', /\b(visita|visitado|visite)\b/]];
const RE_TEMA = [['Deuda', /\b(deudas?|debe|deben|impago|pagos?|fraccionar|royalt(y|ies)|facturas?)\b/g], ['Personal', /\b(estilistas?|trabajador(a|es|as)?|personal|contratar|baja|equipo|vacaciones|plantilla)\b/g], ['Obra o mantenimiento', /\b(obras?|reforma|averia|aire|clima|rotulo|fontanero|goteras?|mantenimiento|mobiliario)\b/g], ['Producto y compras', /\b(productos?|pedidos?|stock|compras?|wella|loreal|kerastase|redken|ghd)\b/g], ['Ventas', /\b(ventas|facturacion|ticket|clientes)\b/g], ['Marketing', /\b(marketing|campanas?|promocion(es)?|redes|instagram|escaparate)\b/g], ['Reseñas de Google', /\b(google|resenas?|estrellas)\b/g], ['Contrato', /\b(contratos?|renovar|renovacion|traspaso|vender|licencia)\b/g]];
// Palabras que llevan muchos nombres y no distinguen un salón
const VACIAS = new Set('de del la el los las y en a cc c centro comercial calle avda avenida plaza salon peluqueria jld ll llongueras jean louis david franck provost fp nl nuevo look omc oh my cut loida tbc sl slu'.split(' '));

export const abiertos = (ls) => ls.filter((l) => ['explotacion', 'apertura'].includes(l.estado));

export function reconocer(texto, locales) {
  const t = norm(texto), pal = new Set(t.split(' ')); const canal = RE_CANAL.find(([, re]) => re.test(t))?.[0] || null;
  let tema = null, max = 0; for (const [k, re] of RE_TEMA) { const n = (t.match(re) || []).length; if (n > max) { max = n; tema = k; } }
  const id = String(texto).match(/\bLC-?0*(\d+)\b/i);
  if (id) { const l = locales.find((x) => +String(x.dni || '').replace(/\D/g, '') === +id[1]); if (l) return { canal, tema, locales: [l] }; }
  const pts = [];
  for (const l of locales) {
    const todas = norm(l.nombre).split(' ').filter(Boolean), clave = todas.filter((x) => !VACIAS.has(x) && (x.length > 2 || /^\d+$/.test(x)));
    if (!clave.length) continue;
    const dichas = clave.filter((x) => pal.has(x)); if (!dichas.some((x) => x.length > 3 && !/^\d+$/.test(x))) continue;
    const parte = dichas.length / clave.length; if (parte < 0.5) continue;
    // la marca o las palabras comunes dichas junto al nombre deshacen empates
    const extra = [...todas.filter((x) => VACIAS.has(x) && x.length > 2), ...norm(l.marca).split(' ').filter((x) => x.length > 2)].filter((x) => pal.has(x)).length;
    pts.push([l, parte * 10 + dichas.length * 2 + Math.min(extra, 3) * 0.5]);
  }
  pts.sort((a, z) => z[1] - a[1]);
  return { canal, tema, locales: pts.filter(([, p]) => p > pts[0][1] - 0.4).slice(0, 5).map(([l]) => l) };
}
