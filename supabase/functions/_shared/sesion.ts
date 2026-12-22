// lib/auth: una cuenta con doble verificación solo vale si ESTA sesión la ha pasado (nivel aal2).
// El token ya lo ha validado el proveedor (getUser); aquí solo se lee su nivel.
// deno-lint-ignore no-explicit-any
export function sesionCompleta(user: any, token: string): boolean {
  if (!user?.factors?.some((f: { status?: string }) => f.status === 'verified')) return true;
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal === 'aal2'; } catch { return false; }
}
