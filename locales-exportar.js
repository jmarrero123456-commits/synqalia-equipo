/* Synqalia · Red · Locales · imprimir y exportar a Excel
   Solo para quien tenga permiso en exportar_permisos (por persona). Sale lo mismo que se ve en la lista: mismos
   filtros y mismo orden. Antes de sacar los datos se apunta en audit_log; si no se puede apuntar, no se exporta. */

/* cols: [{ t: cabecera, w: ancho en caracteres, v: (fila) => texto }] · filtros: { etiqueta: valor } */
async function registrar(C, formato, filas, filtros) {
  const { error } = await C.sb.rpc('exportar_registrar', { p_recurso: 'locales', p_formato: formato, p_filas: filas, p_filtros: filtros });
  if (error) throw error;
}
export async function puede(C) {
  if (C.S.lcExporta?.yo !== C.S.me.email) {
    const { data, error } = await C.sb.from('exportar_permisos').select('recurso').eq('recurso', 'locales');
    if (error) return false;
    C.S.lcExporta = { yo: C.S.me.email, si: (data || []).length > 0 };
  }
  return C.S.lcExporta.si;
}
const resumen = (filtros) => Object.entries(filtros).map(([k, v]) => `${k}: ${v}`).join(' · ');

async function xlsxLib() {
  if (window.XLSX) return window.XLSX;
  await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = ok; s.onerror = () => ko(new Error('No se pudo cargar el módulo de Excel')); document.head.appendChild(s); });
  return window.XLSX;
}
export async function excel(C, filas, cols, filtros) {
  const X = await xlsxLib();
  await registrar(C, 'excel', filas.length, filtros);
  const ws = X.utils.aoa_to_sheet([cols.map((c) => c.t), ...filas.map((f) => cols.map((c) => c.v(f) || ''))]);
  ws['!cols'] = cols.map((c) => ({ wch: c.w }));
  ws['!autofilter'] = { ref: ws['!ref'] };
  const wf = X.utils.aoa_to_sheet([['Filtro', 'Valor'], ...Object.entries(filtros), ['Locales', filas.length], ['Fecha', new Date().toLocaleString('es-ES')]]);
  wf['!cols'] = [{ wch: 18 }, { wch: 40 }];
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, 'Locales');
  X.utils.book_append_sheet(wb, wf, 'Filtros');
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  X.writeFile(wb, `Locales ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.xlsx`);
}

export async function imprimir(C, filas, cols, filtros) {
  const esc = C.esc;
  await registrar(C, 'imprimir', filas.length, filtros);
  document.getElementById('lc-print')?.remove();
  const d = document.createElement('div'); d.id = 'lc-print';
  d.innerHTML = `<style>
    @media screen { #lc-print { display:none; } }
    @media print {
      @page { size:A4 landscape; margin:10mm; }
      body > *:not(#lc-print) { display:none !important; }
      html, body { height:auto !important; overflow:visible !important; padding:0 !important; background:#fff !important; }
      #lc-print { color:#000; font-size:9pt; }
      #lc-print h1 { font-size:14pt; margin:0 0 2mm; } #lc-print p { margin:0 0 4mm; color:#444; }
      #lc-print table { width:100%; border-collapse:collapse; } #lc-print thead { display:table-header-group; }
      #lc-print th, #lc-print td { text-align:left; padding:1.2mm 1.5mm; border-bottom:1px solid #ccc; vertical-align:top; }
      #lc-print th { border-bottom:1.5px solid #000; font-size:8pt; } #lc-print tr { break-inside:avoid; }
    }</style>
    <h1>Locales (${filas.length})</h1><p>${esc(resumen(filtros))} · ${esc(new Date().toLocaleDateString('es-ES'))}</p>
    <table data-nosort><thead><tr>${cols.map((c) => `<th>${esc(c.t)}</th>`).join('')}</tr></thead>
    <tbody>${filas.map((f) => `<tr>${cols.map((c) => `<td>${esc(c.v(f) || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  document.body.appendChild(d);
  window.addEventListener('afterprint', () => d.remove(), { once: true });
  window.print();
}
