// lib/sms: envío de códigos por SMS para la firma reforzada. Hoy no hay proveedor contratado (SMS_PROVEEDOR vacío):
// la firma reforzada queda desactivada y la pantalla lo dice. Al contratar uno de la UE (p. ej. Amazon SNS en Irlanda
// o uno español), se añade aquí su adaptador y su clave en variables de entorno; nada más cambia.
// Recordatorio: el remitente «Synqalia» debe estar inscrito en el registro de alias de la CNMC (obligatorio desde 07/06/2026).
import { env } from './env.ts';

export interface ProveedorSms { enviar(movil: string, texto: string): Promise<void> }

export function proveedorSms(): ProveedorSms | null {
  const p = (env('SMS_PROVEEDOR') || '').toLowerCase();
  if (!p) return null;
  throw new Error(`sms: proveedor «${p}» sin adaptador todavía`);
}

export const smsDisponible = () => !!(env('SMS_PROVEEDOR') || '');
