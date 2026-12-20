/* Synqalia · comisión del mes en curso: lo generado hasta hoy y la previsión a fin de mes.
   Código propio y portable (sin dependencias). Lo usan la ficha del trabajador y el Dashboard de salones.
   - Generado: su sistema aplicado a lo que lleva vendido (sin impuestos) como si el mes acabara hoy.
   - Previsión: sigue a su ritmo por día laborable (lunes a sábado, sin festivos) durante los días laborables
     que quedan, quitando las vacaciones anotadas como incidencia; con 1 o 2 semanas de vacaciones en el mes
     se usa la hoja de vacaciones de su sistema.
   No sabemos qué días libra cada uno: el ritmo es por día laborable del salón, no por día trabajado. */
import { calcularSistema, tramosDelMes } from './comisiones.js?v=4';

// Festivos nacionales y de Canarias (los locales no están). Ampliar cada año.
const FESTIVOS = new Set([
  '2026-01-01', '2026-01-06', '2026-04-02', '2026-04-03', '2026-05-01', '2026-05-30', '2026-08-15', '2026-10-12', '2026-11-01', '2026-12-08', '2026-12-25',
  '2027-01-01', '2027-01-06', '2027-03-25', '2027-03-26', '2027-05-01', '2027-08-15', '2027-10-12', '2027-11-01', '2027-12-06', '2027-12-08', '2027-12-25',
]);
const iso = (d) => d.toISOString().slice(0, 10);
const r2 = (n) => Math.round(n * 100) / 100;

// Días laborables (L–S sin festivos) del mes, como 'AAAA-MM-DD'.
export function diasLaborables(mes) {
  const [y, m] = mes.slice(0, 7).split('-').map(Number);
  const out = [];
  for (let d = new Date(Date.UTC(y, m - 1, 1)); d.getUTCMonth() === m - 1; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() !== 0 && !FESTIVOS.has(iso(d))) out.push(iso(d));
  }
  return out;
}

// Días laborables de vacaciones que caen después de «hasta» (los anteriores ya están en la venta).
// Si la incidencia no trae fechas, sus días (naturales) se pasan a laborables × 6/7 y se dan por futuros.
function vacacionesDelMes(inci, mes, hasta) {
  const lab = new Set(diasLaborables(mes));
  let total = 0, futuras = 0;
  for (const i of inci || []) {
    if (i.tipo !== 'vacaciones' || i.mes?.slice(0, 7) !== mes.slice(0, 7)) continue;
    if (i.desde) {
      const h = i.hasta || i.desde;
      for (let d = new Date(i.desde + 'T00:00:00Z'); iso(d) <= h; d.setUTCDate(d.getUTCDate() + 1)) {
        if (!lab.has(iso(d))) continue;
        total++; if (iso(d) > hasta) futuras++;
      }
    } else if (i.dias) { const n = Math.round(+i.dias * 6 / 7); total += n; futuras += n; }
  }
  return { total, futuras };
}

/* p = params del sistema; serv/prod = venta del mes hasta «hasta» (sin impuestos); inci = incidencias del trabajador.
   Devuelve { generado, prevision, diasHechos, diasQuedan, vacaciones, variante, ritmo, siguiente } */
export function prevision(p, serv, prod, { mes, hasta, inci = [] }) {
  const mk = mes.slice(0, 7);
  const lab = diasLaborables(mk);
  const hechos = lab.filter((d) => d <= hasta).length;
  const vac = vacacionesDelMes(inci, mk, hasta);
  const quedan = Math.max(0, lab.length - hechos - vac.futuras);
  const variante = vac.total >= 9 ? 'vac2' : vac.total >= 3 ? 'vac1' : null;
  const rs = hechos ? serv / hechos : 0, rp = hechos ? prod / hechos : 0;
  const sEst = serv + rs * quedan, pEst = prod + rp * quedan;
  const generado = calcularSistema(p, serv, prod, { mes: mk });
  const prev = calcularSistema(p, sEst, pEst, { mes: mk, variante: variante && p?.vacaciones ? variante : null });
  // Siguiente tramo de la tabla (sin vacaciones): cuánto le falta de servicios para subir de %.
  const fac = (p?.factor == null ? 1 : +p.factor) * (p?.factor_tramos == null ? 1 : +p.factor_tramos);
  const tr = tramosDelMes(p || {}, mk);
  const sig = tr.find((t) => t.desde > sEst * fac && (t.pct > 0 || t.bono > 0));
  return {
    generado, prevision: prev, diasHechos: hechos, diasQuedan: quedan, diasMes: lab.length, vacaciones: vac, variante,
    ritmo: { servicios: r2(rs), productos: r2(rp) }, servEst: r2(sEst), prodEst: r2(pEst),
    siguiente: sig ? { pct: sig.pct, bono: sig.bono, faltan: r2(sig.desde / (fac || 1) - sEst), faltanHoy: r2(sig.desde / (fac || 1) - serv) } : null,
  };
}

// Comisión de servicios (sin producto) > 0: «está en comisión».
export const cobraServicios = (r) => r && (r.servicios + r.bono) > 0.005;

// Fecha hasta la que hay datos en una carga: su «hasta», sin pasar del día anterior a cuando se cargó.
export function hastaDeCarga(c) {
  if (!c) return null;
  const antes = iso(new Date(new Date(c.created_at).getTime() - 864e5));
  return c.hasta && c.hasta < antes ? c.hasta : antes;
}
