/* Synqalia · Red · buscar salones por su franquiciado (Jaime 23/12/2026)
   La ficha del local solo guarda la sociedad («titular»). La persona, sus socios y la empresa son fichas de los tableros
   Personas y Empresas enlazadas a la etapa abierta. Este módulo da, por local, esos nombres para los buscadores.
   Permisos: la base de datos solo devuelve las etapas de los locales que ve cada uno, y C.S.items solo trae las fichas que puede ver. */

/* Sin acentos, mayúsculas ni espacios repetidos */
export const plano = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/* ¿Está todo lo que se busca? Cada palabra cuenta por separado: «Peñafiel Mónica» y «monica penafiel» encuentran lo mismo. */
export function casa(q, campos) {
  const ps = plano(q).split(' ').filter(Boolean); if (!ps.length) return true;
  const t = plano(campos.filter(Boolean).join(' '));
  return ps.every((p) => t.includes(p));
}

/* id de local → su franquiciado: nombre (la persona; si falta, la empresa), codigo (cliente de contabilidad, uno por sociedad)
   y nombres (persona, otros contactos de la empresa y empresa). Si falla, se busca como antes. */
export async function franquiciados(C, empresa) {
  const m = new Map();
  const { data, error } = await C.sb.from('local_etapas').select('local_id,franq_persona_id,franq_empresa_id,tercero_x3').eq('company_id', empresa)
    .is('hasta', null).eq('modelo', 'franquicia').order('id').limit(5000);
  if (error) { console.warn('Franquiciados para buscar:', error.message); return m; }
  const items = C.S.items || [], porId = new Map(items.map((i) => [i.id, i]));
  const personas = (C.S.boards || []).find((b) => b.space_id === 'agenda' && b.name === 'Personas')?.id;
  const socios = new Map();
  for (const i of items) if (personas != null && i.board_id === personas && !i.parent_id && i.data?.empresa) { const k = String(i.data.empresa); socios.set(k, [...(socios.get(k) || []), i.name]); }
  for (const e of data || []) {
    const p = porId.get(e.franq_persona_id)?.name, em = porId.get(e.franq_empresa_id)?.name, a = m.get(e.local_id);
    const n = [p, em, ...(socios.get(String(e.franq_empresa_id)) || [])].filter(Boolean);
    m.set(e.local_id, { nombre: p || em || a?.nombre || '', codigo: e.tercero_x3 || a?.codigo || '', nombres: [...new Set([...(a?.nombres || []), ...n])] });
  }
  return m;
}

/* Lo mismo, solo con los nombres seguidos: es lo que necesita un buscador */
export async function nombres(C, empresa) {
  return new Map([...await franquiciados(C, empresa)].map(([k, v]) => [k, v.nombres.join(' ')]));
}
