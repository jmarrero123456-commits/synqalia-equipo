// Peticiones a Google Analytics (Data API) y Search Console, y su paso al formato de la pantalla. Sin red ni base de datos: se
// puede probar suelto (tools/web-metricas.test.mjs).
export const PERIODOS = [7, 28, 90, 365];
export const RUTA_CITA = '/cita-previa/';

const m = (...n: string[]) => n.map((name) => ({ name }));
const orden = (metricName: string) => [{ metric: { metricName }, desc: true }];

// Analytics admite 5 informes por petición: van en dos tandas. «Hoy» no entra porque Google aún lo está contando.
export function tandas(dias: number) {
  const actual = { startDate: `${dias}daysAgo`, endDate: 'yesterday', name: 'actual' };
  const antes = { startDate: `${dias * 2}daysAgo`, endDate: `${dias + 1}daysAgo`, name: 'antes' };
  const dateRanges = [actual];
  return [
    [
      { dateRanges: [actual, antes], metrics: m('activeUsers', 'newUsers', 'sessions', 'screenPageViews', 'averageSessionDuration', 'engagementRate') },
      { dateRanges, dimensions: m('date'), metrics: m('activeUsers', 'screenPageViews'), orderBys: [{ dimension: { dimensionName: 'date' } }], limit: 400 },
      { dateRanges, dimensions: m('pagePath'), metrics: m('screenPageViews', 'activeUsers'), orderBys: orden('screenPageViews'), limit: 250 },
      { dateRanges, dimensions: m('sessionDefaultChannelGroup'), metrics: m('sessions'), orderBys: orden('sessions'), limit: 12 },
      { dateRanges, dimensions: m('deviceCategory'), metrics: m('sessions'), orderBys: orden('sessions'), limit: 6 },
    ],
    [
      { dateRanges, dimensions: m('city'), metrics: m('activeUsers'), orderBys: orden('activeUsers'), limit: 10 },
      { dateRanges, dimensions: m('sessionSourceMedium'), metrics: m('sessions'), orderBys: orden('sessions'), limit: 10 },
      { dateRanges, dimensions: m('linkDomain'), metrics: m('eventCount'), orderBys: orden('eventCount'), limit: 50,
        dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { value: 'click' } } } },
    ],
  ].map((requests) => ({ requests }));
}

type Fila = { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] };
const filas = (r: any): Fila[] => r?.rows || [];
const num = (f: Fila | undefined, i: number) => Number(f?.metricValues?.[i]?.value || 0);
const dim = (f: Fila, i = 0) => f.dimensionValues?.[i]?.value ?? '';
const pares = (r: any) => filas(r).map((f) => [dim(f), num(f, 0)]);
const totales = (f?: Fila) => ({ personas: num(f, 0), nuevas: num(f, 1), visitas: num(f, 2), paginas: num(f, 3), segundos: num(f, 4), interes: num(f, 5) });
const ruta = (p: string) => { const s = p.split(/[?#]/)[0].toLowerCase(); return s.endsWith('/') ? s : s + '/'; };
const sinWww = (d: string) => d.toLowerCase().replace(/^www\./, '');

export type Pagina = { ruta: string; local_id: number | null; nombre: string; reserva: string | null };

export function ordenar(informes: any[], paginas: Pagina[]) {
  const [tot, dia, pag, canal, disp, ciudad, origen, clics] = informes;
  const T = new Map(filas(tot).map((f) => [dim(f), f]));
  // la misma página puede venir con y sin barra final o con parámetros: las vistas se suman; las personas no se pueden sumar
  // sin contar dos veces a alguna, así que se queda la cifra de la variante más vista
  const P = new Map<string, { vistas: number; personas: number }>();
  for (const f of filas(pag)) {
    const k = ruta(dim(f)), x = P.get(k);
    if (x) x.vistas += num(f, 0); else P.set(k, { vistas: num(f, 0), personas: num(f, 1) });
  }
  const C = new Map<string, number>();
  for (const [d, n] of pares(clics) as [string, number][]) C.set(sinWww(d), (C.get(sinWww(d)) || 0) + n);
  const cita = P.get(RUTA_CITA);
  return {
    total: totales(T.get('actual')),
    antes: T.has('antes') ? totales(T.get('antes')) : null,
    dias: filas(dia).map((f) => [dim(f).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'), num(f, 0), num(f, 1)]),
    cita: { vistas: cita?.vistas || 0, personas: cita?.personas || 0 },
    mide_clics: filas(clics).length > 0,
    salones: paginas.map((p) => ({ nombre: p.nombre, local_id: p.local_id, ruta: p.ruta, vistas: P.get(ruta(p.ruta))?.vistas || 0,
      personas: P.get(ruta(p.ruta))?.personas || 0, reservas: p.reserva ? C.get(sinWww(p.reserva)) || 0 : null })),
    paginas: [...P].map(([r, x]) => [r, x.vistas, x.personas]).sort((a: any, b: any) => b[1] - a[1]).slice(0, 15),
    canales: pares(canal), dispositivos: pares(disp), ciudades: pares(ciudad), origenes: pares(origen),
  };
}

// Search Console publica con unos dos días de retraso
export function fechasBusqueda(dias: number, hoy = new Date()) {
  const d = (n: number) => new Date(hoy.getTime() - n * 864e5).toISOString().slice(0, 10);
  return { startDate: d(dias + 2), endDate: d(3) };
}
// De los sitios que ve la cuenta, el del dominio: mejor el de dominio completo que el de una sola dirección
export function elegirSitio(sitios: any[], dominio: string): string | null {
  const v = (sitios || []).filter((s) => s.permissionLevel !== 'siteUnverifiedUser').map((s) => String(s.siteUrl));
  const host = (u: string) => { try { return sinWww(new URL(u).hostname); } catch { return ''; } };
  return v.find((u) => u === 'sc-domain:' + dominio) || v.find((u) => u.startsWith('https://') && host(u) === dominio) || v.find((u) => host(u) === dominio) || null;
}
export function ordenarBusquedas(total: any, consultas: any) {
  const f = (r: any) => ({ clics: Number(r?.clicks || 0), veces: Number(r?.impressions || 0), puesto: Number(r?.position || 0) });
  return { total: f(total?.rows?.[0]), consultas: (consultas?.rows || []).map((r: any) => ({ texto: String(r.keys?.[0] || ''), ...f(r) })) };
}
