// Generación de los PDF de acuerdos con pdf-lib (sin dependencias de la plataforma: vale en Deno y en Node).
// - documento(): rellena la plantilla y la maqueta en A4; deja al final un hueco de firma por parte y,
//   si se le pasa un sobre, imprime su ID en cada página.
// - conEvidencias(): estampa en esos huecos el sello «Firmado con Synqalia por» (firma adoptada, ID y fecha)
//   y añade la hoja de evidencias. La huella que firmaron es la del documento sin sellos.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'npm:pdf-lib@1.17.1';
import { LOGO_PNG } from './logo.ts';

const A4: [number, number] = [595.28, 841.89];
const M = 62; // margen
const ANCHO = A4[0] - 2 * M;
const tinta = rgb(0.08, 0.13, 0.18), gris = rgb(0.36, 0.4, 0.46), verde = rgb(0.06, 0.46, 0.43);

// Las fuentes estándar solo llevan WinAnsi (acentos, ñ, «», €, • sí; emojis no).
const ansi = (s: unknown) => String(s ?? '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-')
  .replace(/[^\x20-\x7E\u00A0-\u00FF€•…·]/g, '');

export const eur = (n: unknown) => n == null || n === '' ? '' :
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, useGrouping: 'always' } as any).format(+n);
export const fecha = (d: unknown) => {
  if (!d) return '';
  const x = new Date(String(d).length === 10 ? d + 'T12:00:00Z' : String(d));
  return x.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric' });
};
export const fechaHora = (d: unknown) => d ? new Date(String(d)).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';

export interface Acuerdo {
  id: number; tipo: 'plan_pago' | 'bonificacion' | 'gestion_google' | 'renovacion' | 'conjunto' | 'cambio_sociedad'; numero?: string | null; local_nombre?: string | null;
  franquiciado: Record<string, string>; datos: Record<string, any>; importe?: number | null; desde?: string | null; hasta?: string | null;
}
export interface Plantilla { titulo: string; cuerpo: string; version: number }
export interface CajaFirma { parte: 'compania' | 'franquiciado'; pag: number; x: number; y: number; w: number; h: number }
export interface Sobre { id: string; cajas: CajaFirma[] }
export interface Compania { nombre?: string; cif?: string; domicilio?: string; ciudad?: string; firmante?: string; firmante_cargo?: string }

// Importe en letras, como en los documentos firmados: «dos mil doscientos cuarenta euros con cincuenta y seis céntimos»
const U = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco',
  'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const D = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const C = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
function menosDeMil(n: number): string {
  if (n === 100) return 'cien';
  const c = Math.floor(n / 100), r = n % 100;
  const dec = r < 30 ? U[r] : D[Math.floor(r / 10)] + (r % 10 ? ' y ' + U[r % 10] : '');
  return [C[c], dec].filter(Boolean).join(' ');
}
export function enLetras(n: number): string {
  if (!n) return 'cero';
  const millones = Math.floor(n / 1e6), miles = Math.floor((n % 1e6) / 1000), resto = n % 1000;
  const out: string[] = [];
  if (millones) out.push(millones === 1 ? 'un millón' : menosDeMil(millones).replace(/uno$/, 'un') + ' millones');
  if (miles) out.push(miles === 1 ? 'mil' : menosDeMil(miles).replace(/uno$/, 'un') + ' mil');
  if (resto) out.push(menosDeMil(resto));
  return out.join(' ');
}
export const eurosEnLetras = (x: unknown) => {
  const v = Math.round((+(x as number) || 0) * 100), e = Math.floor(v / 100), c = v % 100;
  const ap = (t: string) => t.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');
  return `${ap(enLetras(e))} euro${e === 1 ? '' : 's'}${c ? ` con ${ap(enLetras(c))} céntimo${c === 1 ? '' : 's'}` : ''}`;
};

// «DNI», «NIE» o, si es extranjero (pasaporte, cédula…), «documento de identidad»
export const docDe = (n?: string) => { const k = String(n || '').toUpperCase().replace(/[\s./-]/g, ''); return !k || /^[\dKLM]\d{7}[A-Z]$/.test(k) ? 'DNI' : /^[XYZ]\d{7}[A-Z]$/.test(k) ? 'NIE' : 'documento de identidad'; };

// Valores que la plantilla puede usar: {{franquiciado.sociedad}}, {{importe}}, {{tabla_cuotas}}…
export function valores(a: Acuerdo, c: Compania): Record<string, string> {
  const d = a.datos || {};
  const f = a.franquiciado || {};
  const v: Record<string, string> = {
    ciudad: c.ciudad || '[CIUDAD]', fecha: fecha(new Date().toISOString()), numero: a.numero || 'BORRADOR',
    'compania.nombre': c.nombre || '[COMPAÑÍA]', 'compania.cif': c.cif || '[CIF]', 'compania.domicilio': c.domicilio || '[DOMICILIO]', 'compania.firmante': d.firmante_compania || c.firmante || '[FIRMANTE DE LA COMPAÑÍA]',
    local: a.local_nombre || '[SALÓN]', importe: eur(a.importe), entrada: eur(d.entrada || 0),
    detalle_deuda: d.detalle_deuda || (d.facturas?.length ? '' : 'las facturas pendientes según el extracto de cuenta del Franquiciado'),
    forma_pago: d.forma_pago || 'domiciliación bancaria en la cuenta del Franquiciado',
    intereses: d.intereses || 'El aplazamiento no devenga intereses, salvo los de demora en caso de impago.',
    condiciones: d.condiciones || 'ninguna adicional',
    motivo: d.motivo || '', desde: fecha(a.desde), hasta: fecha(a.hasta),
    // Lo que figura en el documento (el «motivo» del formulario es la justificación interna del área manager)
    motivo_doc: motivoDoc(d.motivo_doc) || 'apoyar la actividad del Salón durante este periodo',
    bonificacion: d.porcentaje ? `un ${String(d.porcentaje).replace('.', ',')} %` : d.importe_mes ? `${eur(d.importe_mes)} al mes` : '',
    objetivos_texto: objetivosTexto(d),
  };
  for (const k of ['sociedad', 'cif', 'domicilio', 'representante', 'dni']) v['franquiciado.' + k] = f[k] || `[${k.toUpperCase()}]`;
  v['franquiciado.rep_domicilio'] = f.rep_domicilio || '[DOMICILIO DEL REPRESENTANTE]';
  // Partes, contrato y calendario con la redacción de los planes de pago ya firmados
  const fis = f.tipo === 'fisica';
  v['franquiciado.corto'] = fis ? (f.sociedad || f.representante || 'el Franquiciado') : 'el Franquiciado';
  v['franquiciado.intro'] = fis
    ? `${f.sociedad || f.representante || '[NOMBRE]'}, mayor de edad, con domicilio en ${f.domicilio || '[DOMICILIO]'}, provisto de NIF ${f.dni || f.cif || '[NIF]'}, actuando en su propio nombre y derecho`
    : `${f.sociedad || '[SOCIEDAD]'}, con CIF ${f.cif || '[CIF]'} y domicilio social en ${f.domicilio || '[DOMICILIO]'}, representada por ${f.representante || '[REPRESENTANTE]'}, con ${docDe(f.dni)} ${f.dni || '[DNI]'}${f.rep_domicilio ? ' y domicilio en ' + f.rep_domicilio : ''}`;
  v['compania.intro'] = `${c.nombre || '[COMPAÑÍA]'}, con CIF ${c.cif || '[CIF]'} y domicilio social en ${c.domicilio || '[DOMICILIO]'}, representada por ${v['compania.firmante']}${c.firmante_cargo ? ', en calidad de ' + c.firmante_cargo : ''}`;
  v['contrato.fecha'] = d.contrato_fecha ? fecha(d.contrato_fecha) : '[FECHA DEL CONTRATO]';
  v['contrato.situacion'] = d.contrato_fin
    ? `Que, con fecha ${fecha(d.contrato_fin)}, el Contrato de Franquicia quedó resuelto, quedando revocados, en consecuencia, todos los derechos de uso concedidos.`
    : 'Que el Contrato de Franquicia se encuentra vigente a la fecha de este Acuerdo.';
  v['salon.direccion'] = d.salon_direccion || a.local_nombre || '[DIRECCIÓN DEL SALÓN]';
  v.importe_letras = eurosEnLetras(a.importe);
  const cal: any[] = d.calendario || [];
  const n = cal.length;
  v.num_cuotas = n ? `${enLetras(n)} (${n})` : '[N]';
  v.primera_cuota = fecha(cal[0]?.vence); v.ultima_cuota = fecha(cal[n - 1]?.vence);
  v.dia_pago = cal[0]?.vence ? String(+String(cal[0].vence).slice(8, 10)) : '[DÍA]';
  const imp = cal.map((x) => Math.round(+x.importe * 100));
  const ult = imp[n - 1], resto = imp.slice(0, -1);
  v.cuotas_texto = !n ? '' : imp.every((x) => x === imp[0])
    ? `Cada uno de los pagos ascenderá a ${eurosEnLetras(imp[0] / 100)} (${eur(imp[0] / 100)}), de acuerdo con el siguiente detalle:`
    : resto.every((x) => x === resto[0])
      ? `Cada uno de los pagos ascenderá a ${eurosEnLetras(resto[0] / 100)} (${eur(resto[0] / 100)}), excepto el último, que será por importe de ${eurosEnLetras(ult / 100)} (${eur(ult / 100)}), de acuerdo con el siguiente detalle:`
      : 'Los pagos serán por los importes que se detallan a continuación:';
  v.entrada_texto = +d.entrada ? `un primer pago de ${eurosEnLetras(d.entrada)} (${eur(d.entrada)}) a la firma de este Acuerdo y el resto ` : '';
  v['franquiciado.iban'] = d.iban || '[IBAN]';
  v.jurisdiccion = d.jurisdiccion || c.ciudad || '[CIUDAD]';
  if (a.tipo === 'conjunto') {
    // Acuerdo conjunto: deuda reconocida (importe), quita, plan de lo que queda, bonificación de royalty y vinculación
    const total = +a.importe || 0, quita = Math.min(+d.quita || 0, total), pagar = Math.round((total - quita) * 100) / 100;
    const pq = total ? Math.round(quita / total * 10000) / 100 : 0;
    v.importe_pagar = eur(pagar); v.importe_pagar_letras = eurosEnLetras(pagar);
    v.quita_texto = quita > 0
      ? `La Compañía condona al Franquiciado ${eurosEnLetras(quita)} (${eur(quita)}), equivalente al ${String(pq).replace('.', ',')} % de la deuda reconocida, de forma que el importe a abonar queda en ${eurosEnLetras(pagar)} (${eur(pagar)}).${d.vinc_quita === false ? '' : ' Esta condonación queda condicionada al cumplimiento íntegro del Pacto Segundo.'}`
      : `No se aplica condonación alguna sobre la deuda reconocida, que se abonará íntegramente en los términos del Pacto Segundo.`;
    const hayB = +d.porcentaje > 0 || +d.importe_mes > 0;
    v.bonif_texto = hayB
      ? `La Compañía bonifica al Franquiciado ${v.bonificacion} del royalty del Salón durante el periodo del ${fecha(a.desde)} al ${fecha(a.hasta)}, ambos incluidos${motivoDoc(d.motivo_doc) ? ', con el fin de ' + motivoDoc(d.motivo_doc) : ''}. Esta bonificación es excepcional y temporal, no modifica el royalty pactado en el Contrato de Franquicia, que se aplicará en su integridad al terminar el periodo, ni crea derecho a bonificaciones futuras.`
      : 'No se aplica bonificación sobre el royalty.';
    const pierde: string[] = [];
    if (quita > 0 && d.vinc_quita !== false) pierde.push('quedará sin efecto la condonación del Pacto Primero, siendo exigible la totalidad de la deuda reconocida en el Manifiesto Segundo, minorada en lo ya pagado');
    if (hayB && d.vinc_royalty !== false) pierde.push('quedará sin efecto la bonificación del Pacto Cuarto desde el mes en que se produzca el incumplimiento');
    v.vinculacion_texto = pierde.length
      ? `Las PARTES acuerdan que las condiciones de este Acuerdo forman un todo. En caso de que el Franquiciado incumpla el pago de cualquiera de las cuotas del Pacto Segundo en su vencimiento, ${pierde.join(', y ')}, sin perjuicio de lo previsto en el Pacto Sexto.`
      : 'El incumplimiento del Pacto Segundo se regirá por lo previsto en el Pacto Sexto.';
  }
  if (a.tipo === 'cambio_sociedad') {
    // Cesión del contrato de franquicia a otra sociedad del grupo: la anterior cede, la nueva (compania) firma y factura
    const an = d.anterior || {};
    v['anterior.nombre'] = an.nombre || '[SOCIEDAD QUE CEDE]';
    v['anterior.intro'] = `${an.nombre || '[SOCIEDAD QUE CEDE]'}, con CIF ${an.cif || '[CIF]'} y domicilio social en ${an.domicilio || '[DOMICILIO]'}, representada por ${v['compania.firmante']}${c.firmante_cargo ? ', en calidad de ' + c.firmante_cargo : ''}`;
    v.fecha_efecto = d.fecha_efecto ? fecha(d.fecha_efecto) : '[FECHA DE EFECTO]';
  }
  if (a.tipo === 'renovacion') {
    // Anexo de renovación del contrato de franquicia
    const n = Math.max(1, Math.round(+d.duracion || 0));
    const ini = d.inicio ? new Date(d.inicio + 'T12:00:00Z') : null;
    const fin = d.fin || (ini ? new Date(Date.UTC(ini.getUTCFullYear() + n, ini.getUTCMonth(), ini.getUTCDate() - 1)).toISOString().slice(0, 10) : '');
    const pct = (x: any) => `${String(x).replace('.', ',')} %`;
    v.duracion = `${enLetras(n)} (${n}) ${n === 1 ? 'año' : 'años'}`;
    v.inicio = d.inicio ? fecha(d.inicio) : '[FECHA DE INICIO]';
    v.fin = fin ? fecha(fin) : '[FECHA DE FIN]';
    v.royalty = d.royalty != null && d.royalty !== '' ? pct(d.royalty) : '[ROYALTY] %';
    v.publicidad_texto = d.publicidad != null && d.publicidad !== '' ? `, y un canon de publicidad del ${pct(d.publicidad)}` : '';
    const cuota = +d.cuota_renovacion || 0;
    v.cuota_texto = cuota > 0
      ? `El Franquiciado abonará al Franquiciador, en concepto de cuota de renovación, ${eurosEnLetras(cuota)} (${eur(cuota)}) más el IVA correspondiente, que se facturará a la firma de este Anexo.`
      : 'La renovación no devenga cuota de renovación.';
    v.bonificacion_texto = d.bonif_pct
      ? `El Franquiciador concede al Franquiciado una bonificación del ${pct(d.bonif_pct)} sobre el canon de explotación${d.bonif_hasta ? ` hasta el ${fecha(d.bonif_hasta)}` : ''}. Finalizado ese periodo, se aplicará el canon del Pacto Segundo sin necesidad de aviso.`
      : 'No se aplica ninguna bonificación sobre el canon de explotación.';
  }
  if (a.tipo === 'gestion_google') {
    // Autorización de gestión de la ficha de Google
    const cuota = +d.cuota_mes || 0;
    v.cuota = eur(cuota); v.cuota_letras = eurosEnLetras(cuota);
    v.inicio = d.inicio ? fecha(d.inicio) : '[FECHA DE INICIO]';
    v.dia_pago = String(d.dia_pago || 15);
    v['ficha.nombre'] = d.ficha_nombre || a.local_nombre || '[NOMBRE DE LA FICHA]';
    v['ficha.enlace'] = d.ficha_enlace || 'enlace pendiente';
    v.email_alta = d.email_alta || 'la dirección que te indique tu área manager';
    v.cuenta_gestion = d.cuenta_gestion || d.email_alta || '[CUENTA DE GESTIÓN]';
    v.respuestas_auto = d.respuestas_auto === false
      ? 'La Compañía responderá las reseñas de forma manual.'
      : 'El Franquiciado autoriza a la Compañía a responder de forma automática, en nombre del Salón, las reseñas de cuatro y cinco estrellas, con textos acordes a la imagen de la marca.';
  }
  return v;
}

interface Linea { t: string; f: 'r' | 'b'; s: number; centro?: boolean; antes?: number; tabla?: [string, string, string][] }

function partir(texto: string, fuente: PDFFont, tam: number, ancho: number): string[] {
  const out: string[] = [];
  for (const parrafo of texto.split('\n')) {
    let linea = '';
    for (const pal of parrafo.split(/\s+/).filter(Boolean)) {
      const prueba = linea ? linea + ' ' + pal : pal;
      if (fuente.widthOfTextAtSize(prueba, tam) <= ancho) linea = prueba;
      else { if (linea) out.push(linea); linea = pal; }
    }
    out.push(linea);
  }
  return out;
}

class Maqueta {
  pdf: PDFDocument; reg!: PDFFont; neg!: PDFFont; pag!: PDFPage; y = 0; pie: string;
  constructor(pdf: PDFDocument, pie: string) { this.pdf = pdf; this.pie = pie; }
  async init() { this.reg = await this.pdf.embedFont(StandardFonts.Helvetica); this.neg = await this.pdf.embedFont(StandardFonts.HelveticaBold); this.nueva(); }
  nueva() { this.pag = this.pdf.addPage(A4); this.y = A4[1] - M; }
  sitio(h: number) { if (this.y - h < M + 20) this.nueva(); }
  texto(t: string, o: { negrita?: boolean; tam?: number; centro?: boolean; color?: any; antes?: number; interlinea?: number } = {}) {
    const f = o.negrita ? this.neg : this.reg, s = o.tam || 10, il = o.interlinea || s * 1.45;
    this.y -= o.antes || 0;
    for (const l of partir(ansi(t), f, s, ANCHO)) {
      this.sitio(il);
      const w = f.widthOfTextAtSize(l, s);
      this.pag.drawText(l, { x: o.centro ? (A4[0] - w) / 2 : M, y: this.y - s, size: s, font: f, color: o.color || tinta });
      this.y -= il;
    }
  }
  tabla(cab: string[], filas: string[][], anchos: number[], alinDer: boolean[] = []) {
    const s = 9, h = 16;
    this.y -= 6;
    const fila = (cells: string[], f: PDFFont, fondo?: any) => {
      this.sitio(h);
      if (fondo) this.pag.drawRectangle({ x: M, y: this.y - h + 3, width: ANCHO, height: h, color: fondo });
      let x = M;
      cells.forEach((c, i) => {
        const t = ansi(c); const w = f.widthOfTextAtSize(t, s);
        this.pag.drawText(t, { x: alinDer[i] ? x + anchos[i] - 6 - w : x + 6, y: this.y - 9, size: s, font: f, color: tinta });
        x += anchos[i];
      });
      this.y -= h;
    };
    fila(cab, this.neg, rgb(0.93, 0.95, 0.96));
    for (const r of filas) fila(r, this.reg);
    this.y -= 6;
  }
  pies() {
    const ps = this.pdf.getPages();
    ps.forEach((p, i) => p.drawText(ansi(`${this.pie} · Página ${i + 1} de ${ps.length}`), { x: M, y: 30, size: 8, font: this.reg, color: gris }));
  }
}

// Hueco de firma de cada parte al final del documento (donde luego va el sello). Guarda sus coordenadas en sobre.cajas.
const ALTO_CAJA = 74;
function bloqueFirmas(m: Maqueta, a: Acuerdo, c: Compania, v: Record<string, string>, sobre?: Sobre) {
  const f = a.franquiciado || {};
  const fis = f.tipo === 'fisica';
  const partes: { parte: CajaFirma['parte']; titulo: string; lineas: string[] }[] = [
    { parte: 'compania', titulo: 'Por la Compañía', lineas: [v['compania.firmante'], c.firmante_cargo || '', c.nombre || ''] },
    { parte: 'franquiciado', titulo: 'Por el Franquiciado', lineas: [fis ? f.sociedad || f.representante || '' : f.representante || '', f.dni ? `${docDe(f.dni)} ${f.dni}` : '', (fis ? f.domicilio : f.rep_domicilio) || '', fis ? '' : f.sociedad || ''] },
  ];
  m.y -= 14;
  m.sitio(ALTO_CAJA + 100);
  const col = (ANCHO - 30) / 2, y0 = m.y;
  let fondo = y0 - 16 - ALTO_CAJA - 50;
  partes.forEach((p, i) => {
    const x = M + i * (col + 30);
    m.pag.drawText(ansi(p.titulo), { x, y: y0 - 9, size: 9, font: m.neg, color: tinta });
    const base = y0 - 16 - ALTO_CAJA;
    m.pag.drawLine({ start: { x, y: base }, end: { x: x + col, y: base }, thickness: 0.6, color: rgb(0.75, 0.78, 0.82) });
    let y = base - 13;
    p.lineas.filter(Boolean).forEach((l, k) => {
      for (const t of partir(ansi(l), k ? m.reg : m.neg, 8.5, col).slice(0, 2)) {
        m.pag.drawText(t, { x, y, size: 8.5, font: k ? m.reg : m.neg, color: k ? gris : tinta }); y -= 11;
      }
    });
    fondo = Math.min(fondo, y - 6);
    sobre?.cajas.push({ parte: p.parte, pag: m.pdf.getPageCount() - 1, x, y: base + 2, w: col, h: ALTO_CAJA });
  });
  m.y = fondo;
}

// anexo: plantilla que va en página aparte después de las firmas (p. ej. la guía de alta en Google)
export async function documento(a: Acuerdo, pl: Plantilla, c: Compania, sobre?: Sobre, anexo?: Plantilla | null): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(ansi(`${a.numero || 'Borrador'} · ${pl.titulo}`)); pdf.setCreator('Synqalia'); pdf.setProducer('Synqalia');
  const m = new Maqueta(pdf, `${a.numero || 'BORRADOR'} · ${pl.titulo} · plantilla v${pl.version}`);
  await m.init();
  const v = valores(a, c);
  const cal: any[] = a.datos?.calendario || [];
  const pintar = (cuerpo: string) => { for (const bloque of cuerpo.replace(/\r/g, '').split(/\n{2,}/)) {
    const b = bloque.trim(); if (!b) continue;
    if (b === '{{tabla_cuotas}}') {
      const tot = cal.reduce((t, x) => t + (+x.importe || 0), 0);
      m.tabla(['Cuota', 'Vencimiento', 'Importe'], [...cal.map((x, i) => [String(i + 1), fecha(x.vence), eur(x.importe)]), ['', 'TOTAL', eur(tot)]], [80, 200, ANCHO - 280], [false, false, true]);
      continue;
    }
    if (b === '{{tabla_facturas}}') {
      const fs: any[] = a.datos?.facturas || [];
      if (fs.length) {
        const tot = fs.reduce((t, x) => t + (+x.importe || 0), 0);
        m.tabla(['Vencimiento', 'Fecha factura', 'Ejercicio', 'Serie', 'Factura', 'Importe pendiente'],
          [...fs.map((x) => [fecha(x.vence), fecha(x.fecha), String(x.ejercicio ?? ''), String(x.serie ?? ''), String(x.numero ?? ''), eur(x.importe)]), ['', '', '', '', 'TOTAL', eur(tot)]],
          [78, 78, 62, 50, 70, ANCHO - 338], [false, false, false, false, false, true]);
      }
      continue;
    }
    const t = b.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => v[k] ?? `[${k}]`);
    if (!t.trim()) continue; // un párrafo que solo tenía un hueco vacío no se imprime
    if (t.startsWith('# ')) m.texto(t.slice(2), { negrita: true, tam: 13, centro: true, antes: 4, interlinea: 19 });
    else if (t.startsWith('## ')) m.texto(t.slice(3), { negrita: true, tam: 10.5, antes: 8 });
    else m.texto(t, { antes: 5 });
  } };
  // Texto ajustado a mano para este acuerdo (Jaime 23/12): sustituye al de la plantilla
  pintar(String(a.datos?.texto || '').trim() ? a.datos.texto : pl.cuerpo);
  bloqueFirmas(m, a, c, v, sobre);
  if (anexo?.cuerpo?.trim()) { m.nueva(); pintar(anexo.cuerpo); }
  if (sobre?.id) for (const p of pdf.getPages()) p.drawText(ansi(`Synqalia · ID del documento: ${sobre.id}`), { x: M, y: A4[1] - 34, size: 7.5, font: m.reg, color: gris });
  // Envío de prueba (Jaime 23/12): copia oculta del acuerdo, marcada en cada página
  if (a.datos?.prueba) for (const p of pdf.getPages()) p.drawText('PRUEBA - SIN VALIDEZ', { x: 70, y: 330, size: 60, font: m.neg, color: rgb(0.85, 0.2, 0.2), opacity: 0.25, rotate: { type: 'degrees', angle: 35 } as any });
  if (!a.numero) {
    for (const p of pdf.getPages()) p.drawText('BORRADOR', { x: 150, y: 400, size: 90, font: m.neg, color: rgb(0.85, 0.85, 0.85), opacity: 0.35, rotate: { type: 'degrees', angle: 35 } as any });
  }
  m.pies();
  return pdf.save();
}

// Texto del documento con los datos ya puestos, para ajustarlo a mano. Las tablas se dejan como marcas.
export function textoResuelto(a: Acuerdo, pl: Plantilla, c: Compania): string {
  const v = valores(a, c);
  return String(pl.cuerpo || '').replace(/\r/g, '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (x, k) => k.startsWith('tabla_') ? x : (v[k] ?? `[${k}]`));
}

export interface FirmanteEv { nombre: string; email: string; parte: string; enviado_at?: string | null; abierto_at?: string | null; firmado_at: string; ip?: string | null; sms?: boolean; firma?: string; movil?: boolean }
// Quién lo envió a firmar y cuándo se creó, se envió y se cerró
export interface EnvioEv { autor?: string; email?: string; creado_at?: string | null; enviado_at?: string | null; completado_at: string }

export interface Sello { parte: string; nombre: string; firmado_at: string; png: Uint8Array | null; id: string }

// Sello de cada firmante en el hueco de su parte: corchete, «Firmado con Synqalia por:», la firma adoptada,
// y debajo su identificador de firma y la fecha. Si una parte tiene varios firmantes, el hueco se reparte.
async function sellar(pdf: PDFDocument, cajas: CajaFirma[], sellos: Sello[]) {
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const azul = rgb(0.06, 0.46, 0.43);
  for (const caja of cajas) {
    const suyos = sellos.filter((s) => s.parte === caja.parte);
    const pag = pdf.getPages()[caja.pag]; if (!pag || !suyos.length) continue;
    const w = caja.w / suyos.length, h = caja.h;
    for (const [i, s] of suyos.entries()) {
      const x = caja.x + i * w, y = caja.y;
      const L = { thickness: 1.2, color: azul };
      pag.drawLine({ start: { x: x + 1, y: y + 6 }, end: { x: x + 1, y: y + h - 4 }, ...L });
      pag.drawLine({ start: { x: x + 1, y: y + h - 4 }, end: { x: x + 9, y: y + h - 4 }, ...L });
      pag.drawLine({ start: { x: x + 1, y: y + 6 }, end: { x: x + 9, y: y + 6 }, ...L });
      pag.drawText('Firmado con Synqalia por:', { x: x + 13, y: y + h - 7, size: 7, font: reg, color: gris });
      const pie = ansi(`${s.id} · ${fechaHora(s.firmado_at)}`);
      pag.drawText(pie, { x: x + 13, y: y + 3.5, size: 6.5, font: reg, color: gris });
      try {
        if (!s.png) throw new Error('sin imagen');
        const img = await pdf.embedPng(s.png);
        const maxW = w - 22, maxH = h - 26;
        const k = Math.min(maxW / img.width, maxH / img.height);
        pag.drawImage(img, { x: x + 13, y: y + 13 + (maxH - img.height * k) / 2, width: img.width * k, height: img.height * k });
      } catch {
        pag.drawText(ansi(s.nombre), { x: x + 13, y: y + h / 2 - 4, size: 14, font: reg, color: tinta });
      }
    }
  }
}

// Copia para leer mientras faltan firmas: el original con los sellos de quienes ya han firmado (sin hoja de evidencias).
// No se guarda ni sustituye al original: lo que se firma es siempre la huella del original.
export async function conFirmas(original: Uint8Array, cajas: CajaFirma[], sellos: Sello[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(original);
  await sellar(pdf, cajas, sellos);
  return pdf.save();
}

// Hoja de evidencias compacta, como el certificado de DocuSign (Jaime 24/12): los datos del documento y una ficha por firmante
// con su firma y sus tres horas (enviado, visto, firmado). La reciben todas las partes, así que no lleva pasos internos ni
// las huellas: el registro completo y encadenado sigue en el acuerdo, dentro de Synqalia, y se localiza con el ID del documento.
// firmantes y sellos van en el mismo orden.
export async function conEvidencias(original: Uint8Array, a: { numero: string; titulo: string; sobre?: Sobre | null; envio: EnvioEv },
  firmantes: FirmanteEv[], sellos: Sello[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(original);
  const paginas = pdf.getPageCount();
  if (a.sobre?.cajas?.length && sellos.length) await sellar(pdf, a.sobre.cajas, sellos);
  const m = new Maqueta(pdf, '');
  await m.init();
  const linea = () => m.pag.drawLine({ start: { x: M, y: m.y }, end: { x: M + ANCHO, y: m.y }, thickness: 0.6, color: rgb(0.85, 0.87, 0.9) });
  // Dato con su rótulo en gris; si no cabe a lo ancho, se parte
  const dato = (x: number, y: number, ancho: number, rotulo: string, valor: string): number => {
    const r = ansi(rotulo + ' '), wr = m.reg.widthOfTextAtSize(r, 8);
    m.pag.drawText(r, { x, y, size: 8, font: m.reg, color: gris });
    partir(ansi(valor), m.reg, 8, ancho - wr).forEach((l, k) => { if (k) y -= 11; m.pag.drawText(l, { x: x + wr, y, size: 8, font: m.reg, color: tinta }); });
    return y - 12;
  };
  const logo = await pdf.embedPng(LOGO_PNG);
  m.pag.drawImage(logo, { x: M + ANCHO - 98, y: m.y - 24, width: 98, height: 98 * logo.height / logo.width });
  m.texto('Certificado de firma electrónica', { negrita: true, tam: 14, interlinea: 34 });
  // Apartado: título sobre una franja clara
  const apartado = (cols: [string, number][]) => {
    m.sitio(40);
    m.pag.drawRectangle({ x: M - 6, y: m.y - 17, width: ANCHO + 12, height: 17, color: rgb(0.9, 0.95, 0.94) });
    for (const [c, x] of cols) m.pag.drawText(ansi(c), { x, y: m.y - 12, size: 8.5, font: m.neg, color: tinta });
    m.y -= 17;
  };
  const e = a.envio, der = M + 290, wd = ANCHO - 290;
  apartado([['Documento', M]]);
  let yi = m.y - 14, yd = yi;
  yi = dato(M, yi, 270, 'Asunto:', `${a.numero} · ${a.titulo}`);
  yi = dato(M, yi, 270, 'ID del documento:', a.sobre?.id || a.numero);
  yi = dato(M, yi, 270, 'Creado:', e.creado_at ? fechaHora(e.creado_at) : '-');
  yi = dato(M, yi, 270, 'Zona horaria:', 'Madrid (España)');
  yd = dato(der, yd, wd, 'Estado:', 'Completado');
  yd = dato(der, yd, wd, 'Páginas:', `${paginas} del documento y 1 de certificado`);
  yd = dato(der, yd, wd, 'Firmas:', String(firmantes.length));
  yd = dato(der, yd, wd, 'Enviado por:', e.autor || e.email || '-');
  if (e.autor && e.email) { m.pag.drawText(ansi(e.email), { x: der, y: yd, size: 8, font: m.reg, color: gris }); yd -= 12; }
  yi = Math.min(yi, yd);
  m.y = yi - 2;
  const c1 = M, c2 = M + 178, c3 = M + 350, wf = ANCHO - 350;
  apartado([['Firmante', c1], ['Firma', c2], ['Fecha y hora', c3]]);
  for (const [i, f] of firmantes.entries()) {
    const s = sellos[i], alto = 96;
    m.sitio(alto); if (i) linea();
    const y = m.y - 14;
    let yy = y;
    for (const l of partir(ansi(f.nombre), m.neg, 9.5, 168).slice(0, 2)) { m.pag.drawText(l, { x: c1, y: yy, size: 9.5, font: m.neg, color: tinta }); yy -= 12; }
    for (const t of [f.email, f.parte === 'compania' ? 'Por la Compañía' : 'Por el Franquiciado']) { m.pag.drawText(ansi(t), { x: c1, y: yy, size: 8, font: m.reg, color: gris }); yy -= 11; }
    yy = dato(c1, yy, 168, 'Seguridad:', f.sms ? 'códigos por correo y SMS' : 'código por correo');
    dato(c1, yy, 168, 'Contenido del documento:', 'aceptado');
    try {
      if (!s?.png) throw new Error('sin imagen');
      const img = await pdf.embedPng(s.png), k = Math.min(140 / img.width, 28 / img.height);
      m.pag.drawImage(img, { x: c2, y: y - 22 + (28 - img.height * k) / 2, width: img.width * k, height: img.height * k });
    } catch { const n = ansi(f.nombre); m.pag.drawText(n, { x: c2, y: y - 10, size: Math.min(12, 164 / m.reg.widthOfTextAtSize(n, 1)), font: m.reg, color: tinta }); }
    yy = dato(c2, y - 33, 164, 'ID de firma:', s?.id || '-');
    if (f.firma) yy = dato(c2, yy, 164, 'Firma adoptada:', f.firma);
    if (f.ip) yy = dato(c2, yy, 164, 'Dirección IP:', f.ip);
    if (f.movil) dato(c2, yy, 164, 'Dispositivo:', 'móvil');
    yy = y;
    for (const [r, v] of [['Enviado:', f.enviado_at], ['Visto:', f.abierto_at], ['Firmado:', f.firmado_at]] as [string, string][]) yy = dato(c3, yy, wf, r, v ? fechaHora(v) : '-');
    m.y -= alto;
  }
  // Lo que comprueba el sistema en cada momento: la huella SHA-256 se guarda al crear el documento, se exige igual al firmar y al cerrar
  const vistos = firmantes.map((f) => f.abierto_at).filter(Boolean).sort(), firmas = firmantes.map((f) => f.firmado_at).sort();
  apartado([['Resumen de eventos', c1], ['Estado', c2], ['Fecha y hora', c3]]);
  m.y -= 13;
  for (const [ev, est, at] of [['Documento enviado', 'Huella digital guardada', e.enviado_at], ['Documento visto', 'Registrado', vistos.at(-1)],
    ['Última firma', 'Registrado', firmas.at(-1)], ['Completado', 'Huella digital comprobada', e.completado_at]] as [string, string, string | null | undefined][]) {
    for (const [v, x] of [[ev, c1], [est, c2], [at ? fechaHora(at) : '-', c3]] as [string, number][]) m.pag.drawText(ansi(v), { x, y: m.y, size: 8, font: m.reg, color: tinta });
    m.y -= 12;
  }
  m.pag.drawText(ansi('Para saber si este archivo es el original, súbelo en app.synqalia.com/comprobar.html'), { x: M, y: m.y - 8, size: 8, font: m.reg, color: gris });
  m.pag.drawText(ansi(`${a.numero} · Emitido por Synqalia Firma, un servicio de NEUPAREDIS, S.L.`), { x: M, y: 30, size: 8, font: m.reg, color: gris });
  return pdf.save();
}

// El motivo sale tal cual lo escribe quien pide el acuerdo; solo se quita el punto final (va en mitad de la frase)
function motivoDoc(m: unknown): string {
  return String(m || '').trim().replace(/\s+/g, ' ').replace(/[.\s]+$/, '');
}

// Objetivos de compra de una bonificación (Jaime 23/12): si no se cumplen, lo bonificado pasa a deuda.
// Por defecto se devuelve la parte proporcional a lo no alcanzado; en cada acuerdo se puede pedir la devolución total.
function objetivosTexto(d: any): string {
  const obj = String(d.objetivos || '').trim().replace(/\s+/g, ' ').replace(/[.\s]+$/, '');
  if (!obj) return 'Esta bonificación no está sujeta a objetivos de compra.';
  const total = d.devolucion === 'total';
  return `Como contrapartida de la bonificación, el Franquiciado se compromete a alcanzar durante el periodo bonificado los siguientes objetivos de compra: ${obj}. `
    + 'Al terminar el periodo, la Compañía comprobará su cumplimiento con los datos de compra facilitados por los proveedores y comunicará el resultado al Franquiciado. '
    + `Si no se alcanzan, el Franquiciado deberá abonar a la Compañía ${total ? 'la totalidad del importe bonificado'
      : 'la parte del importe bonificado proporcional al objetivo no alcanzado (por ejemplo, si alcanza el 80 % del objetivo, abonará el 20 % de lo bonificado)'}, `
    + 'cantidad que tendrá la consideración de deuda líquida, vencida y exigible y se facturará dentro de los treinta (30) días siguientes a dicha comunicación.';
}
