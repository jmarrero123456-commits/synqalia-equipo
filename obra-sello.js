/* Sello «Visto bueno» en facturas y certificaciones de obra (Xima · fase 2, parte 4 · 16/12/2026).
   Se hace en el navegador con pdf-lib (copia local en vendor/, sin CDN): el original no se toca y se genera
   un PDF nuevo «<nombre>_validado.pdf» con el sello en la primera página. Si llega una foto (JPG/PNG),
   se convierte antes en PDF. Módulo sin dependencias de Supabase: recibe y devuelve bytes. */
const LIB = './vendor/pdf-lib.esm.min.js';

export const nombreValidado = (nombre) => {
  const base = String(nombre || 'documento').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_validado$/i, '');
  return base + '_validado.pdf';
};

// Las fuentes estándar de PDF solo llevan el juego WinAnsi (acentos y ñ sí; emojis y otros, no).
const ansi = (s) => String(s ?? '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-')
  .replace(/[^\x20-\x7E -ÿ€·]/g, '');

export async function sellar(bytes, tipo, info, lib) {
  const { PDFDocument, StandardFonts, rgb, degrees } = lib || await import(LIB);
  let pdf;
  if (/^image\/(jpe?g|png)$/i.test(tipo || '')) {
    pdf = await PDFDocument.create();
    const img = /png/i.test(tipo) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    const A4 = [595.28, 841.89];
    const k = Math.min((A4[0] - 40) / img.width, (A4[1] - 40) / img.height, 1);
    const pg = pdf.addPage(A4);
    pg.drawImage(img, { x: (A4[0] - img.width * k) / 2, y: (A4[1] - img.height * k) / 2, width: img.width * k, height: img.height * k });
  } else {
    pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
  }
  const page = pdf.getPages()[0];
  if (!page) throw new Error('El PDF no tiene páginas');
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const verde = rgb(0.075, 0.5, 0.435);
  const lineas = [
    [ansi(info.nombre), reg, 9],
    [ansi(info.fecha), reg, 9],
    ...(info.detalle ? [[ansi(info.detalle).slice(0, 48), reg, 8]] : []),
    ...(info.obra ? [[ansi('Obra: ' + info.obra).slice(0, 48), reg, 8]] : []),
  ];
  const w = Math.max(170, ...lineas.map(([t, f, s]) => f.widthOfTextAtSize(t, s) + 20));
  const h = 30 + lineas.length * 12;
  // Medidas de la página como se ve (si está girada, se giran también las coordenadas del sello)
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const { width: W, height: H } = page.getSize();
  const vistaW = rot % 180 ? H : W, vistaH = rot % 180 ? W : H;
  // Sitio en blanco (Jaime, 18/12/2026): primero abajo en el centro, luego el resto de la mitad baja y, si no hay,
  // cualquier hueco de la página; nunca encima del importe ni del número. Si no se puede mirar, abajo en el centro.
  let pos = null;
  try { pos = await hueco(await pdf.save(), vistaW, vistaH, w, h); } catch (e) { pos = null; }
  const vx = pos ? pos.x : (vistaW - w) / 2, vy = pos ? pos.y : 24;
  const P = (x, y) => rot === 90 ? { x: W - y, y: x } : rot === 180 ? { x: W - x, y: H - y } : rot === 270 ? { x: y, y: H - x } : { x, y };
  const giro = degrees(rot);
  const o = P(vx, vy);
  page.drawRectangle({ x: o.x, y: o.y, width: w, height: h, rotate: giro, color: rgb(1, 1, 1), opacity: 0.88, borderColor: verde, borderWidth: 2 });
  let y = vy + h - 20;
  const t0 = P(vx + 10, y);
  page.drawText('VISTO BUENO', { x: t0.x, y: t0.y, size: 13, font: bold, color: verde, rotate: giro });
  for (const [t, f, s] of lineas) {
    y -= 12;
    const p = P(vx + 10, y);
    page.drawText(t, { x: p.x, y: p.y, size: s, font: f, color: rgb(0.1, 0.12, 0.15), rotate: giro });
  }
  pdf.setModificationDate(new Date());
  return await pdf.save();
}

/* Busca en la primera página (como se ve) un rectángulo blanco de w×h puntos. Pinta la página en pequeño con pdf.js
   (copia local en vendor/) y mira los píxeles, así sirve también para facturas escaneadas. Devuelve {x, y} en puntos
   desde abajo a la izquierda, o null si no hay sitio. */
export async function hueco(bytes, vistaW, vistaH, w, h) {
  if (typeof document === 'undefined') return null;
  const pdfjs = await import(new URL('vendor/pdfjs/pdf.min.mjs', location.href).href);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  try {
    const pg = await doc.getPage(1);
    const k = 300 / vistaW; // unos 300 px de ancho
    const vp = pg.getViewport({ scale: k });
    const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
    await pg.render({ canvasContext: cx, viewport: vp }).promise;
    const W = cv.width, H = cv.height, px = cx.getImageData(0, 0, W, H).data;
    // tabla acumulada de píxeles «con tinta» (no casi blancos)
    const S = new Int32Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) {
      let fila = 0;
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4; const g = (px[i] + px[i + 1] + px[i + 2]) / 3;
        fila += g < 235 ? 1 : 0;
        S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + fila;
      }
    }
    const tinta = (x, y, a, b) => S[(y + b) * (W + 1) + x + a] - S[y * (W + 1) + x + a] - S[(y + b) * (W + 1) + x] + S[y * (W + 1) + x];
    const m = Math.round(6 * k); // margen alrededor del sello
    const bw = Math.ceil(w * k) + 2 * m, bh = Math.ceil(h * k) + 2 * m, borde = Math.round(14 * k);
    if (bw > W - 2 * borde || bh > H - 2 * borde) return null;
    const cands = [];
    for (let y = borde; y + bh <= H - borde; y += 3) for (let x = borde; x + bw <= W - borde; x += 3) cands.push([x, y]);
    const cxm = (W - bw) / 2;
    // preferencia: mitad baja, cerca del centro y lo más abajo posible
    const coste = ([x, y]) => (y + bh / 2 < H / 2 ? 1e6 : 0) + Math.abs(x - cxm) * 2 + (H - borde - bh - y) * 1.5;
    cands.sort((a, b) => coste(a) - coste(b));
    for (const [x, y] of cands) {
      if (tinta(x, y, bw, bh) === 0) return { x: x / k + m / k, y: vistaH - (y + bh) / k + m / k };
    }
    return null;
  } finally { doc.destroy(); }
}
