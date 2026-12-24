/* Synqalia · Locations · Informe en PDF de la visibilidad en asistentes de IA (Jaime, 24/12/2026), para enseñarlo fuera.
   Se hace en el navegador con los datos de la pantalla (pdf-lib, copia local). No lleva costes, topes ni facturación.
   Los porcentajes salen de las mismas funciones que la pantalla (K), para que nunca digan cosas distintas. */
const W = 595.28, A = 841.89, MX = 48, AN = W - 2 * MX;

export async function pdfVisibilidad(D, marca, H, K, lib) {
  const { PDFDocument, StandardFonts, rgb } = lib || await import('./vendor/pdf-lib.esm.min.js');
  const pdf = await PDFDocument.create(), tit = 'Visibilidad en asistentes de IA' + (marca ? ' · ' + marca : '');
  pdf.setTitle(tit); pdf.setLanguage('es-ES');
  const R = await pdf.embedFont(StandardFonts.Helvetica), B = await pdf.embedFont(StandardFonts.HelveticaBold);
  const TINTA = rgb(0.06, 0.09, 0.13), GRIS = rgb(0.38, 0.42, 0.48), LINEA = rgb(0.87, 0.89, 0.92), AZUL = rgb(0.06, 0.46, 0.43), OTRO = rgb(0.66, 0.7, 0.76);
  const t = (s) => String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7E\u00A0-\u00FF€]/g, '');
  const corta = (s, f, n, max) => { let x = t(s); if (f.widthOfTextAtSize(x, n) <= max) return x; while (x && f.widthOfTextAtSize(x + '...', n) > max) x = x.slice(0, -1); return x.trimEnd() + '...'; };
  const lineas = (s, f, n, max) => { const o = []; let c = ''; for (const p of t(s).split(/\s+/)) { const q = c ? c + ' ' + p : p; if (c && f.widthOfTextAtSize(q, n) > max) { o.push(c); c = p; } else c = q; } if (c) o.push(c); return o; };
  let pg, y;
  const hoja = () => { pg = pdf.addPage([W, A]); y = A - 54; };
  const cabe = (n) => { if (y - n < 58) hoja(); };
  const pon = (s, x, n, f = R, color = TINTA) => pg.drawText(t(s), { x, y, size: n, font: f, color });
  const dcha = (s, x, n, f = R, color = TINTA) => pon(s, x - f.widthOfTextAtSize(t(s), n), n, f, color);
  const parr = (s, n = 10, color = GRIS, max = AN) => { for (const l of lineas(s, R, n, max)) { cabe(n * 1.5); pon(l, MX, n, R, color); y -= n * 1.45; } };
  const h2 = (s, sub, reserva = 90) => { y -= 16; cabe(reserva); pon(s, MX, 14, B); y -= 17; if (sub) { parr(sub, 9.5); } y -= 5; };

  const AS = D.asistentes.map((a) => ({ ...a, l: K.filtra(D, { a: a.clave, m: marca }) })).filter((a) => a.l.length);
  const fechas = AS.flatMap((a) => a.l.map((x) => x.w)).sort(), total = AS.reduce((s, a) => s + a.l.length, 0);
  const zonas = D.zonas.filter((z) => AS.some((a) => a.l.some((x) => x.z === z.id)));

  // ---- portada con el resumen
  hoja();
  pg.drawRectangle({ x: 0, y: A - 132, width: W, height: 132, color: rgb(0.05, 0.07, 0.09) });
  y = A - 62; pon('Visibilidad en asistentes de IA', MX, 24, B, rgb(1, 1, 1));
  y -= 24; pon(marca || 'Todas nuestras marcas', MX, 13, R, rgb(0.6, 0.93, 0.86));
  y -= 18; const p0 = H.fecha(fechas[0]), p1 = H.fecha(fechas[fechas.length - 1]);
  pon(`${p0 === p1 ? 'Medición del ' + p0 : 'Mediciones del ' + p0 + ' al ' + p1} · ${zonas.length} ciudades · ${H.nf(total)} respuestas`, MX, 10, R, rgb(0.8, 0.84, 0.88));
  y = A - 160;
  parr(`Hemos preguntado a los asistentes como lo haría un cliente que busca peluquería. El porcentaje dice en cuántas de sus respuestas aparece ${marca || 'alguna de nuestras marcas'}.`, 11, TINTA);
  if (D.cola?.faltan) { y -= 3; parr(`Medición en curso: faltan ${H.nf(D.cola.faltan)} preguntas de ${H.nf(D.cola.total)}. Los porcentajes pueden cambiar.`, 10, rgb(0.65, 0.3, 0.02)); }
  y -= 10;
  const an = (AN - 10 * (AS.length - 1)) / AS.length, alto = 74, base = y - alto;
  AS.forEach((a, i) => {
    const x = MX + i * (an + 10);
    pg.drawRectangle({ x, y: base, width: an, height: alto, borderColor: LINEA, borderWidth: 1 });
    y = base + 54; pon(a.nombre, x + 10, 10, B, GRIS);
    y = base + 26; pon(K.pc(K.sale(a.l, marca), a.l.length), x + 10, 24, B, AZUL);
    y = base + 10; pon(`${H.nf(a.l.length)} respuestas`, x + 10, 8.5, R, GRIS);
  });
  y = base - 8;

  // ---- tabla: filas × asistentes
  const tabla = (cab, filas) => {
    const c0 = Math.max(150, AN - AS.length * 82), cx = (i) => MX + c0 + (i + 1) * ((AN - c0) / AS.length);
    const cabecera = () => { pon(cab, MX, 9, B, GRIS); AS.forEach((a, i) => dcha(a.nombre, cx(i), 9, B, GRIS)); y -= 7; pg.drawLine({ start: { x: MX, y }, end: { x: MX + AN, y }, thickness: 1, color: LINEA }); y -= 14; };
    cabecera();
    for (const f of filas) {
      if (y - 18 < 58) { hoja(); cabecera(); }
      pon(corta(f.t, R, 10.5, c0 - 8), MX, 10.5);
      f.v.forEach((v, i) => dcha(v.n ? K.pc(v.k, v.n) : 'No se mide', cx(i), v.n ? 10.5 : 8.5, v.k ? B : R, v.k ? AZUL : GRIS));
      y -= 6; pg.drawLine({ start: { x: MX, y }, end: { x: MX + AN, y }, thickness: 0.5, color: LINEA }); y -= 13;
    }
  };
  const barra = (x) => { cabe(17); pon(corta(x.t, x.us ? B : R, 10, 165), MX, 10, x.us ? B : R); pg.drawRectangle({ x: MX + 175, y: y - 1, width: Math.max(1, (AN - 225) * x.k / x.n), height: 9, color: x.us ? AZUL : OTRO }); dcha(K.pc(x.k, x.n), MX + AN, 10, B); y -= 17; };

  if (!marca) {
    h2('Nuestras marcas', 'Cada marca se mide solo en las ciudades donde tiene salón. The Barber Company, con la pregunta de barberías.');
    tabla('Marca', D.marcas.map((m) => ({ t: m, v: AS.map((a) => { const l = K.filtra(D, { a: a.clave, m }); return { k: K.sale(l, m), n: l.length }; }) })));
  }
  h2('Ciudades', 'Con pocas respuestas por ciudad, el porcentaje es orientativo.');
  tabla('Ciudad', zonas.map((z) => ({ t: z.nombre, v: AS.map((a) => { const l = a.l.filter((x) => x.z === z.id); return { k: K.sale(l, marca), n: l.length }; }) })));

  // ---- evolución, solo de los asistentes con más de una medición
  for (const a of AS) {
    const P = [...new Set(a.l.map((x) => x.w))].sort().map((w) => { const l = a.l.filter((x) => x.w === w); return { t: H.fecha(w), us: 1, k: K.sale(l, marca), n: l.length }; });
    if (P.length > 1) { h2(`Evolución en ${a.nombre}`, 'Porcentaje de respuestas que nos nombran en cada medición.'); P.forEach(barra); }
  }
  // ---- quién sale y qué webs citan
  for (const a of AS) {
    h2(`A quién recomienda ${a.nombre}`, 'En color, nuestras marcas. En gris, los demás salones.', 140);
    const q = K.quien(D, a.l, 10); if (q.length) q.forEach((x) => barra({ ...x, n: a.l.length })); else parr('No ha nombrado ningún salón.');
  }
  for (const a of AS) {
    const c = a.clave === 'gemini' ? [] : K.citas(a.l).slice(0, 8); if (!c.length) continue;
    h2(`Webs que cita ${a.nombre}`, 'Son los sitios donde conviene tener bien los datos de los salones.', 140); c.forEach((x) => barra({ ...x, n: a.l.length }));
  }
  // ---- método
  h2('Cómo se ha medido', '', 120);
  const preg = D.preguntas.filter((q) => (marca ? K.cuentaPregunta(D, q, marca) : true));
  parr('Preguntas, repetidas varias veces en cada ciudad porque los asistentes no contestan siempre lo mismo:', 10, TINTA); y -= 2;
  preg.forEach((q) => parr('·  ' + q.texto.replace('{zona}', '(ciudad)') + (q.marca ? ` Solo para ${q.marca}.` : ''), 10, TINTA)); y -= 4;
  parr('Las preguntas se hacen de forma automática, sin cuenta ni historial de cliente. Lo que ve una persona en su móvil puede variar según su ubicación y sus conversaciones anteriores.');
  if (AS.some((a) => a.clave === 'gemini')) { y -= 4; parr('Gemini se mide sin búsqueda en internet: enseña lo que sabe de memoria, no lo que ve un cliente en la aplicación. No es comparable con los demás.'); }

  const P = pdf.getPages();
  P.forEach((p, i) => { pg = p; y = 30; pon(tit, MX, 8, R, GRIS); dcha(`Synqalia · ${H.fecha(new Date().toISOString().slice(0, 10))} · ${i + 1} de ${P.length}`, MX + AN, 8, R, GRIS); });
  return pdf.save();
}

export async function bajarInforme(D, marca, H, K) {
  const b = await pdfVisibilidad(D, marca, H, K), a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([b], { type: 'application/pdf' }));
  a.download = `visibilidad-ia${marca ? '-' + marca.normalize('NFD').replace(/[^\w ]/g, '').trim().replace(/\s+/g, '-').toLowerCase() : ''}-${new Date().toISOString().slice(0, 10)}.pdf`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
