// Generación de los PDF de acuerdos con pdf-lib (sin dependencias de la plataforma: vale en Deno y en Node).
// - documento(): rellena la plantilla y la maqueta en A4; deja al final un hueco de firma por parte y,
//   si se le pasa un sobre, imprime su ID en cada página.
// - conFirmas(): estampa en esos huecos el sello «Firmado con Synqalia por» (firma adoptada, ID y fecha).
// - certificado(): archivo aparte con las evidencias de la firma y los avisos aceptados. La huella que firmaron es la del documento sin sellos.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'npm:pdf-lib@1.17.1';
import type { Avisos } from './avisos.ts';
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
export interface Compania { firmante_doc?: string; nombre?: string; cif?: string; domicilio?: string; ciudad?: string; firmante?: string; firmante_cargo?: string }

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
  v['compania.intro'] = `${c.nombre || '[COMPAÑÍA]'}, con CIF ${c.cif || '[CIF]'} y domicilio social en ${c.domicilio || '[DOMICILIO]'}, representada por ${v['compania.firmante']}${c.firmante_doc ? `, con ${docDe(c.firmante_doc)} ${c.firmante_doc}` : ''}${c.firmante_cargo ? ', en calidad de ' + c.firmante_cargo : ''}`;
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
    { parte: 'compania', titulo: 'Por la Compañía', lineas: [v['compania.firmante'], c.firmante_doc ? `${docDe(c.firmante_doc)} ${c.firmante_doc}` : '', c.firmante_cargo || '', c.nombre || ''] },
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

export interface FirmanteEv { nombre: string; email: string; parte: string; enviado_at?: string | null; abierto_at?: string | null; firmado_at: string; ip?: string | null; sms?: boolean; firma?: string; movil?: boolean; codigo_at?: string | null; avisos?: { at: string; id: string } | null }
// Quién lo envió a firmar y cuándo se creó, se envió y se cerró
export interface EnvioEv { autor?: string; email?: string; creado_at?: string | null; enviado_at?: string | null; completado_at: string; paginas: number; sha256?: string; sha256_firmado?: string; copias?: { nombre?: string; email: string }[] }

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

export const paginasDe = async (b: Uint8Array): Promise<number> => (await PDFDocument.load(b)).getPageCount();

// Certificado de firma, en archivo aparte del documento firmado (Jaime 24/12). Misma organización que los certificados que ya conoce
// el cliente: franjas grises, tres columnas (quién, firma, fecha), seguimiento, copias, resumen de eventos y huellas. Detrás van los
// avisos que aceptó cada firmante, con el texto exacto que vio. Lo reciben todas las partes: solo datos que constan en el registro
// del acuerdo, sin pasos internos. firmantes y sellos van en el mismo orden.
export async function certificado(a: { numero: string; titulo: string; sobre?: Sobre | null; envio: EnvioEv }, firmantes: FirmanteEv[], sellos: Sello[],
  avisos: { avisos: Avisos; quienes: string[]; at: string }[] = []): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Certificado de firma ${a.numero}`); pdf.setProducer('Synqalia Firma'); pdf.setCreator('Synqalia Firma');
  const m = new Maqueta(pdf, '');
  await m.init();
  // Márgenes más estrechos que los del contrato, para que la hoja se aproveche entera
  const T = 9, IL = 13.6, c1 = 32, AN = A4[0] - 64, c2 = c1 + 178, c3 = c1 + 364, w1 = 170, w2 = 178, w3 = AN - 364;
  // Texto que se parte si no cabe; devuelve la altura siguiente
  const pon = (x: number, y: number, ancho: number, v: string, o: { f?: PDFFont; color?: any; il?: number } = {}): number => {
    for (let l of partir(ansi(v), o.f || m.reg, T, ancho)) {
      // Una palabra sola más ancha que la columna (correo, IPv6) se corta
      while ((o.f || m.reg).widthOfTextAtSize(l, T) > ancho) {
        let n = l.length; while (n > 1 && (o.f || m.reg).widthOfTextAtSize(l.slice(0, n), T) > ancho) n--;
        m.pag.drawText(l.slice(0, n), { x, y, size: T, font: o.f || m.reg, color: o.color || tinta }); y -= o.il || IL; l = l.slice(n);
      }
      m.pag.drawText(l, { x, y, size: T, font: o.f || m.reg, color: o.color || tinta }); y -= o.il || IL;
    }
    return y;
  };
  // Franja de apartado; `alto` es lo que ocupa su primer bloque, para no dejar un título solo al pie
  const franja = (cols: [string, number][], alto = 30) => {
    m.sitio(18 + alto);
    m.pag.drawRectangle({ x: c1 - 4, y: m.y - 16, width: AN + 8, height: 16, color: rgb(0.86, 0.87, 0.88) });
    for (const [c, x] of cols) m.pag.drawText(ansi(c), { x, y: m.y - 11.5, size: 9.5, font: m.neg, color: tinta });
    m.y -= 28;
  };
  const e = a.envio, id = a.sobre?.id || a.numero, hora = (x?: string | null) => x ? fechaHora(x) : '-';
  const logo = await pdf.embedPng(LOGO_PNG);
  m.y += 14;
  m.pag.drawImage(logo, { x: c1 + AN + 4 - 92, y: m.y - 25, width: 92, height: 92 * logo.height / logo.width });
  m.y -= 34;

  franja([['Certificado de firma electrónica', c1]]);
  const primera = m.pag, y0 = m.y;
  let y = pon(c1, y0, 350, `Identificador del documento: ${id}`);
  y = pon(c1, y, 350, `Asunto: ${a.numero} · ${a.titulo}`);
  const yPag = y;
  y = pon(c1, y, w1, `Páginas del documento: ${e.paginas}`);
  const yCert = y; y -= IL; // las páginas del certificado se escriben al final, cuando ya se saben
  y = pon(c1, y, 350, `Identificador en cada página: ${a.sobre?.id ? 'Activado' : 'No'}`);
  y = pon(c1, y, 350, 'Zona horaria: Madrid (España)');
  pon(c2, yPag, w2, `Firmas: ${firmantes.length}`);
  let yd = pon(c3, y0, w3, 'Estado: Completado');
  yd = Math.min(yd, yPag);
  yd = pon(c3, yd, w3, 'Enviado por:');
  if (e.autor) yd = pon(c3, yd, w3, e.autor);
  yd = pon(c3, yd, w3, e.email || '-');
  m.y = Math.min(y, yd) + 1;

  franja([['Seguimiento del registro', c1]]);
  y = pon(c1, m.y, w1, 'Estado: Original'); y = pon(c1 + 26, y, w1 - 26, hora(e.creado_at));
  yd = pon(c2, m.y, w2, `Titular: ${e.autor || e.email || '-'}`);
  if (e.autor && e.email) yd = pon(c2 + 26, yd, w2 - 26, e.email);
  pon(c3, m.y, w3, 'Ubicación: Synqalia Firma');
  m.y = Math.min(y, yd) + 1;

  franja([['Firmantes', c1], ['Firma', c2], ['Fecha y hora', c3]], 118);
  const azul = rgb(0.06, 0.46, 0.43);
  for (const [i, f] of firmantes.entries()) {
    const s = sellos[i]; m.sitio(118);
    const top = m.y;
    y = pon(c1, top, w1, f.nombre);
    y = pon(c1, y, w1, f.email);
    y = pon(c1, y, w1, f.parte === 'compania' ? 'Por la Compañía' : 'Por el Franquiciado');
    y = pon(c1, y, w1, `Nivel de seguridad: Correo electrónico, código de un solo uso${f.sms ? ' y SMS' : ''}`, { il: 10.5 });
    y -= 5;
    y = pon(c1, y, w1, 'Aceptación del documento:', { f: m.neg, il: 10.5 });
    y = pon(c1 + 12, y, w1, `Aceptado: ${hora(f.firmado_at)}`, { il: 10.5 });
    if (f.avisos) {
      y = pon(c1, y - 3, w1, 'Avisos sobre la firma electrónica:', { f: m.neg, il: 10.5 });
      y = pon(c1 + 12, y, w1, `Aceptados: ${hora(f.avisos.at)}`, { il: 10.5 });
      y = pon(c1 + 12, y, w1, `ID: ${f.avisos.id}`, { il: 10.5 });
    }
    // Recuadro de la firma, igual que el que va en el documento
    const bx = c2 + 1, by = top - 33, bh = 38, L = { thickness: 1.1, color: azul };
    m.pag.drawLine({ start: { x: bx, y: by }, end: { x: bx, y: by + bh }, ...L });
    for (const q of [by, by + bh]) m.pag.drawLine({ start: { x: bx, y: q }, end: { x: bx + 9, y: q }, ...L });
    m.pag.drawText('Firmado con Synqalia por:', { x: bx + 12, y: by + bh - 2, size: 5.5, font: m.neg, color: tinta });
    m.pag.drawText(ansi(s?.id || '-'), { x: bx + 12, y: by - 2, size: 5.5, font: m.reg, color: tinta });
    try {
      if (!s?.png) throw new Error('sin imagen');
      const img = await pdf.embedPng(s.png), k = Math.min(138 / img.width, 27 / img.height);
      m.pag.drawImage(img, { x: bx + 10, y: by + 5 + (27 - img.height * k) / 2, width: img.width * k, height: img.height * k });
    } catch { const n = ansi(f.nombre); m.pag.drawText(n, { x: bx + 12, y: by + 14, size: Math.min(12, 146 / m.reg.widthOfTextAtSize(n, 1)), font: m.reg, color: tinta }); }
    yd = top - 52;
    if (f.firma) yd = pon(c2, yd, w2, `Adopción de firma: ${f.firma[0].toUpperCase()}${f.firma.slice(1)}`);
    if (f.ip) yd = pon(c2, yd, w2, `Dirección IP: ${f.ip}`);
    if (f.movil) yd = pon(c2, yd, w2, 'Firmado con un dispositivo móvil');
    let yh = pon(c3, top, w3, `Enviado: ${hora(f.enviado_at)}`);
    yh = pon(c3, yh, w3, `Visto: ${hora(f.abierto_at)}`);
    if (f.codigo_at) yh = pon(c3, yh, w3, `Código: ${hora(f.codigo_at)}`);
    yh = pon(c3, yh, w3, `Firmado: ${hora(f.firmado_at)}`);
    m.y = Math.min(y, yd, yh) - 9;
  }
  m.y += 6;

  if (e.copias?.length) {
    franja([['Copia del documento firmado', c1], ['Estado', c2], ['Fecha y hora', c3]]);
    for (const k of e.copias) {
      m.sitio(30); const top = m.y;
      y = k.nombre ? pon(c1, top, w1, k.nombre) : top;
      y = pon(c1, y, w1, k.email);
      pon(c2, top, w2, 'En copia'); pon(c3, top, w3, 'Al completarse');
      m.y = y - 3;
    }
    m.y += 4;
  }

  // Lo que comprueba el sistema: la huella SHA-256 se guarda al crear el documento y se exige igual al firmar y al cerrar
  const vistos = firmantes.map((f) => f.abierto_at).filter(Boolean).sort(), firmas = firmantes.map((f) => f.firmado_at).sort();
  franja([['Resumen de eventos', c1], ['Estado', c2], ['Fecha y hora', c3]], 60);
  for (const [ev, est, at] of [['Documento creado', 'Huella digital guardada', e.creado_at], ['Documento enviado', 'Registrado', e.enviado_at],
    ['Documento visto', 'Registrado', vistos.at(-1)], ['Firma completada', 'Huella digital comprobada', firmas.at(-1)],
    ['Completado', 'Huella digital comprobada', e.completado_at]] as [string, string, string | null | undefined][]) {
    m.sitio(14); pon(c1, m.y, w1, ev); pon(c2, m.y, w2, est); m.y = pon(c3, m.y, w3, hora(at));
  }
  m.y += 1;

  if (e.sha256) {
    franja([['Huellas digitales (SHA-256)', c1]], 40);
    m.y = pon(c1, m.y, AN, `Documento original: ${e.sha256}`);
    if (e.sha256_firmado) m.y = pon(c1, m.y, AN, `Documento firmado: ${e.sha256_firmado}`);
    m.y += 1;
  }
  // Con avisos, los textos legales van juntos en la hoja siguiente
  if (avisos.length) { m.nueva(); m.y += 14; }
  franja([['Firma y registro electrónicos', c1]], 60);
  m.y = pon(c1, m.y, AN, 'Cada firmante ha leído el documento, ha aceptado su contenido y ha confirmado su firma con un código de un solo uso enviado a su correo. '
    + 'La firma electrónica tiene efectos jurídicos y es admisible como prueba según el artículo 25.1 del Reglamento (UE) 910/2014 (eIDAS). '
    + 'Para comprobar que el documento firmado o este certificado son los originales, súbelos en app.synqalia.com/comprobar.html', { il: 11 });

  for (const v of avisos) {
    m.y -= 4;
    franja([['Avisos sobre la firma electrónica', c1]]);
    m.y = pon(c1, m.y, AN, `Empresa: ${v.avisos.empresa}`);
    m.y = pon(c1, m.y, AN, `Aceptados por: ${v.quienes.join(', ')}`) - 6;
    for (const s of v.avisos.apartados) {
      m.sitio(44);
      m.y = pon(c1, m.y, AN, s.t, { f: m.neg });
      for (const p of s.p) { m.sitio(partir(ansi(p), m.reg, T, AN).length * 12); m.y = pon(c1, m.y, AN, p, { il: 12 }) - 3; }
      m.y -= 6;
    }
  }

  const total = pdf.getPageCount();
  primera.drawText(ansi(`Páginas del certificado: ${total}`), { x: c1, y: yCert, size: T, font: m.reg, color: tinta });
  pdf.getPages().forEach((p, i) => p.drawText(ansi(`${a.numero} · ID ${id} · Emitido por Synqalia Firma${total > 1 ? ` · Página ${i + 1} de ${total}` : ''}`),
    { x: c1, y: 30, size: 8, font: m.reg, color: gris }));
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
