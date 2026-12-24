/* Synqalia · nóminas para la proyección de IRPF de Zottelo (22/12/2026).
   Saca de las líneas de cada nómina final el bruto sujeto a IRPF, la Seguridad Social del trabajador, el IRPF y el variable,
   en el CSV que lee Zottelo (Equipo › Retribución › IRPF): dni;periodo;cif;devengado;ss;irpf;variable.
   Si las líneas de una nómina no cuadran con su líquido o no traen cotizaciones, SS e IRPF van vacíos: vacío es «no se sabe», nunca cero. */
const VARIABLE = /COMIS|INCENTIV|TOTAL 2|VARIABLE|GRATIFIC|PRIMA (MANAGER|PROMOT)/i;
const EXENTO = /EXENT|KILOMET|DIETA/i;
const IRPF = /I\.\s?R\.\s?P\.\s?F/i, COTIZA = /COTIZ/i;
const r2 = (n) => Math.round(n * 100) / 100;

export function importesNomina(n) {
  const L = Array.isArray(n.lineas) ? n.lineas : []; if (!L.length) return null;
  let dev = 0, ded = 0, exento = 0, variable = 0, ss = 0, irpf = 0, cotiza = false;
  for (const l of L) {
    const c = String(l.concepto || ''), d = +l.devengo || 0, r = +l.deduccion || 0;
    dev += d; ded += r;
    if (d && EXENTO.test(c)) exento += d; else if (d && VARIABLE.test(c)) variable += d;
    if (IRPF.test(c)) irpf += r; else if (COTIZA.test(c)) { ss += r; cotiza = true; }
  }
  const completa = cotiza && n.liquido != null && Math.abs(dev - ded - n.liquido) <= 1;
  return { devengado: r2(dev - exento), variable: r2(variable), ss: completa ? r2(ss) : null, irpf: completa ? r2(irpf) : null };
}

// T: trabajadores {id, dni, empresa_cif}; N: nóminas {trabajador_id, mes, estado, liquido, lineas}
export function filasIrpf(T, N) {
  const porT = new Map(); N.filter((n) => n.estado === 'final').forEach((n) => { if (!porT.has(n.trabajador_id)) porT.set(n.trabajador_id, []); porT.get(n.trabajador_id).push(n); });
  const filas = []; let sinDni = 0, sinIrpf = 0;
  for (const t of T) {
    const ns = porT.get(t.id); if (!ns) continue;
    if (!/^([0-9]{8}|[XYZ][0-9]{7})[A-Z]$/i.test(String(t.dni || '').replace(/[^0-9A-Z]/gi, ''))) { sinDni++; continue; }
    const F = ns.map((n) => ({ dni: t.dni, periodo: String(n.mes).slice(0, 7), cif: t.empresa_cif || '', ...importesNomina(n) })).filter((f) => f.devengado != null);
    if (!F.some((f) => f.irpf != null)) { sinIrpf++; continue; }      // p. ej. Canarias: sus nóminas se cargaron sin deducciones
    filas.push(...F);
  }
  return { filas, sinDni, sinIrpf };
}

export function csvIrpf(filas) {
  const C = ['dni', 'periodo', 'cif', 'devengado', 'ss', 'irpf', 'variable'];
  return [C.join(';'), ...filas.map((f) => C.map((c) => (f[c] == null ? '' : typeof f[c] === 'number' ? f[c].toFixed(2).replace('.', ',') : f[c])).join(';'))].join('\r\n');
}

export async function descargar(T, N, C) {
  const { filas, sinDni, sinIrpf } = filasIrpf(T, N);
  if (!filas.length) return C.toast?.('No hay nóminas con IRPF que descargar');
  const A = await import('./archivos.js?v=20261224sil'); if (!(await A.puedeExportar('nominas-irpf', 'Nóminas para IRPF (Zottelo)'))) return;
  const hasta = filas.reduce((m, f) => (f.periodo > m ? f.periodo : m), '');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csvIrpf(filas)], { type: 'text/csv;charset=utf-8' }));
  a.download = `Zottelo - nominas IRPF hasta ${hasta}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  C.toast?.(`${filas.length} nóminas descargadas. Fuera: ${sinIrpf} personas sin IRPF leído y ${sinDni} sin DNI válido`);
}
