// Generación de los PDF de acuerdos con pdf-lib (sin dependencias de la plataforma: vale en Deno y en Node).
// - documento(): rellena la plantilla y la maqueta en A4.
// - conEvidencias(): añade al PDF que vieron los firmantes la hoja de evidencias (sin tocar sus páginas).
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'npm:pdf-lib@1.17.1';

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
  id: number; tipo: 'plan_pago' | 'bonificacion'; numero?: string | null; local_nombre?: string | null;
  franquiciado: Record<string, string>; datos: Record<string, any>; importe?: number | null; desde?: string | null; hasta?: string | null;
}
export interface Plantilla { titulo: string; cuerpo: string; version: number }
export interface Compania { nombre?: string; cif?: string; domicilio?: string; ciudad?: string; firmante?: string }

// Valores que la plantilla puede usar: {{franquiciado.sociedad}}, {{importe}}, {{tabla_cuotas}}…
export function valores(a: Acuerdo, c: Compania): Record<string, string> {
  const d = a.datos || {};
  const f = a.franquiciado || {};
  const v: Record<string, string> = {
    ciudad: c.ciudad || '[CIUDAD]', fecha: fecha(new Date().toISOString()), numero: a.numero || 'BORRADOR',
    'compania.nombre': c.nombre || '[COMPAÑÍA]', 'compania.cif': c.cif || '[CIF]', 'compania.domicilio': c.domicilio || '[DOMICILIO]', 'compania.firmante': d.firmante_compania || c.firmante || '[FIRMANTE DE LA COMPAÑÍA]',
    local: a.local_nombre || '[SALÓN]', importe: eur(a.importe), entrada: eur(d.entrada || 0),
    detalle_deuda: d.detalle_deuda || 'las facturas pendientes según el extracto de cuenta del Franquiciado',
    forma_pago: d.forma_pago || 'domiciliación bancaria en la cuenta del Franquiciado',
    intereses: d.intereses || 'El aplazamiento no devenga intereses, salvo los de demora en caso de impago.',
    condiciones: d.condiciones || 'ninguna adicional',
    motivo: d.motivo || '', desde: fecha(a.desde), hasta: fecha(a.hasta),
    bonificacion: d.porcentaje ? `un ${String(d.porcentaje).replace('.', ',')} %` : d.importe_mes ? `${eur(d.importe_mes)} al mes` : '',
  };
  for (const k of ['sociedad', 'cif', 'domicilio', 'representante', 'dni']) v['franquiciado.' + k] = f[k] || `[${k.toUpperCase()}]`;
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

export async function documento(a: Acuerdo, pl: Plantilla, c: Compania): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(ansi(`${a.numero || 'Borrador'} · ${pl.titulo}`)); pdf.setCreator('Synqalia'); pdf.setProducer('Synqalia');
  const m = new Maqueta(pdf, `${a.numero || 'BORRADOR'} · ${pl.titulo} · plantilla v${pl.version}`);
  await m.init();
  const v = valores(a, c);
  const cal: any[] = a.datos?.calendario || [];
  for (const bloque of pl.cuerpo.replace(/\r/g, '').split(/\n{2,}/)) {
    const b = bloque.trim(); if (!b) continue;
    if (b === '{{tabla_cuotas}}') {
      m.tabla(['Cuota', 'Vencimiento', 'Importe'], cal.map((x, i) => [String(i + 1), fecha(x.vence), eur(x.importe)]), [80, 200, ANCHO - 280], [false, false, true]);
      continue;
    }
    const t = b.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => v[k] ?? `[${k}]`);
    if (t.startsWith('# ')) m.texto(t.slice(2), { negrita: true, tam: 13, centro: true, antes: 4, interlinea: 19 });
    else if (t.startsWith('## ')) m.texto(t.slice(3), { negrita: true, tam: 10.5, antes: 8 });
    else m.texto(t, { antes: 5 });
  }
  if (!a.numero) {
    for (const p of pdf.getPages()) p.drawText('BORRADOR', { x: 150, y: 400, size: 90, font: m.neg, color: rgb(0.85, 0.85, 0.85), opacity: 0.35, rotate: { type: 'degrees', angle: 35 } as any });
  }
  m.pies();
  return pdf.save();
}

export interface Evento { at: string; tipo: string; actor?: string | null; ip?: string | null; user_agent?: string | null; detalle?: any; hash: string; firmante?: string }
export interface FirmanteEv { nombre: string; email: string; parte: string; firmado_at: string; ip?: string | null; movil?: string | null; sms?: boolean }

const TXT: Record<string, string> = {
  propuesto: 'Propuesto', aprobado: 'Aprobado', documento_generado: 'Documento generado', enviado_firma: 'Enviado a firmar',
  enviado: 'Enlace de firma enviado', abierto: 'Documento abierto', codigo_enviado: 'Código enviado por correo',
  codigo_ok: 'Código por correo correcto', codigo_mal: 'Código por correo incorrecto', sms_enviado: 'Código enviado por SMS',
  sms_ok: 'Código por SMS correcto', firmado: 'Firma', recordatorio: 'Recordatorio enviado',
};

export async function conEvidencias(original: Uint8Array, a: { numero: string; titulo: string; sha256: string },
  firmantes: FirmanteEv[], eventos: Evento[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(original);
  const m = new Maqueta(pdf, `${a.numero} · Hoja de evidencias de firma`);
  m.reg = await pdf.embedFont(StandardFonts.Helvetica); m.neg = await pdf.embedFont(StandardFonts.HelveticaBold);
  m.nueva();
  m.texto('HOJA DE EVIDENCIAS DE FIRMA ELECTRÓNICA', { negrita: true, tam: 13, interlinea: 19 });
  m.texto(`${a.numero} · ${a.titulo}`, { color: gris });
  m.texto('Huella SHA-256 del archivo que leyeron y firmaron los firmantes (se conserva en Synqalia):', { antes: 8, tam: 9 });
  m.texto(a.sha256, { negrita: true, tam: 8.5 });
  m.texto('Firmantes', { negrita: true, tam: 10.5, antes: 10 });
  m.tabla(['Firmante', 'Parte', 'Firmó (hora de Madrid)', 'Verificación'],
    firmantes.map((f) => [`${f.nombre} <${f.email}>`, f.parte === 'compania' ? 'Compañía' : 'Franquiciado', fechaHora(f.firmado_at), f.sms ? 'Correo + SMS' : 'Código por correo']),
    [205, 70, 115, ANCHO - 390]);
  m.texto('Registro de pasos', { negrita: true, tam: 10.5, antes: 6 });
  m.tabla(['Fecha y hora', 'Paso', 'Quién / desde dónde'],
    eventos.map((e) => [fechaHora(e.at), TXT[e.tipo] || e.tipo, [e.firmante || e.actor || '', e.ip ? 'IP ' + e.ip : ''].filter(Boolean).join(' · ').slice(0, 60)]),
    [120, 140, ANCHO - 260]);
  m.texto('Cómo se ha firmado', { negrita: true, tam: 10.5, antes: 6 });
  m.texto('Cada firmante recibió un enlace personal por correo, leyó el documento completo, aceptó su contenido y confirmó la firma con un código de un solo uso enviado a su dirección de correo. Synqalia guarda cada paso con su fecha, hora, dirección IP y navegador en un registro encadenado: cada paso incluye la huella del anterior, de forma que no se puede alterar sin que se note. La huella de arriba identifica el archivo exacto que se firmó: cualquier cambio en él daría otra huella.', { tam: 9 });
  m.texto(`Último eslabón del registro: ${eventos.at(-1)?.hash || ''}`, { tam: 7.5, color: gris, antes: 6 });
  // El pie solo en la hoja nueva (las páginas firmadas no se tocan)
  const ps = pdf.getPages(); const ult = ps[ps.length - 1];
  ult.drawText(ansi(`${a.numero} · Hoja de evidencias · generada por Synqalia (servidores en la UE)`), { x: M, y: 30, size: 8, font: m.reg, color: verde });
  return pdf.save();
}
