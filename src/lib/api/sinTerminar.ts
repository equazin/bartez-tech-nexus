import { supabase } from "@/lib/supabase";
import { enlaceDeWhatsApp } from "./compradores";

/**
 * Lo que quedó sin terminar en la tienda: compras sin pagar de los últimos 30 días y carritos de quienes pidieron un
 * recordatorio en el checkout. Lo arma la base (panel_sin_terminar, migración 156).
 */

export interface RecordatorioDeLaCompra {
  tipo: string;
  enviado_en: string;
  /** Cuándo lo aceptó el servidor de correo. Nulo: no quedó confirmado. */
  confirmado_en: string | null;
}

export interface CompraSinPagar {
  id: number;
  numero: string;
  estado: "pendiente_pago" | "vencido";
  creada_en: string;
  vence_en: string | null;
  medio: string | null;
  total: number;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  token: string | null;
  productos: string[];
  pago: "rechazado" | "en_proceso" | "sin_intento";
  /** Por qué no conviene escribirle ahora. Nulo: se puede. El servidor lo vuelve a mirar al mandar. */
  freno: "pago_en_curso" | "compro_otra" | "por_vencer" | "sin_stock" | null;
  recordatorios: RecordatorioDeLaCompra[];
}

export interface CarritoSinTerminar {
  id: string;
  email: string;
  nombre: string | null;
  actualizado_en: string;
  recordado_en: string | null;
  productos: string[];
}

/** Desde cuándo está encendido cada recordatorio automático. Nulo: apagado. */
export interface RecordatoriosEncendidos {
  compras_desde?: string | null;
  carritos_desde?: string | null;
}

export interface SinTerminar {
  encendido: RecordatoriosEncendidos;
  compras: CompraSinPagar[];
  carritos: CarritoSinTerminar[];
}

export async function leerSinTerminar(): Promise<SinTerminar> {
  const { data, error } = await supabase.rpc("panel_sin_terminar");
  if (error) throw new Error(`No se pudo cargar lo que quedó sin terminar: ${error.message}`);
  const { encendido, compras, carritos } = (data ?? {}) as Partial<SinTerminar>;
  return { encendido: encendido ?? {}, compras: (compras ?? []).map((c) => ({ ...c, total: Number(c.total) })), carritos: carritos ?? [] };
}

export async function encenderRecordatorios(compras: boolean, carritos: boolean): Promise<RecordatoriosEncendidos> {
  const { data, error } = await supabase.rpc("panel_encender_recordatorios", { p_compras: compras, p_carritos: carritos });
  if (error) throw new Error(`No se pudo guardar: ${error.message}`);
  return (data ?? {}) as RecordatoriosEncendidos;
}

/** Manda ahora el recordatorio que corresponde al estado de la compra. Espera a que el servidor de correo lo acepte. */
export async function mandarRecordatorio(orderId: number, reenviar: boolean): Promise<void> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const respuesta = await fetch("/api/tienda?modulo=recordatorios&recurso=mandar", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
    body: JSON.stringify({ order_id: orderId, reenviar }),
  });
  const json = (await respuesta.json().catch(() => ({}))) as { error?: string };
  if (!respuesta.ok) throw new Error(json.error ?? `Error ${respuesta.status}`);
}

/** WhatsApp con el mensaje escrito y el enlace de la compra; se revisa y se manda desde ahí. Nulo si el teléfono no sirve. */
export function whatsappDeLaCompra(compra: CompraSinPagar): string | null {
  const base = enlaceDeWhatsApp(compra.telefono);
  if (!base) return null;
  const saludo = `Hola${compra.nombre ? ` ${compra.nombre.trim().split(/\s+/)[0]}` : ""}, te escribo de Teqo por tu compra ${compra.numero}.`;
  const motivo =
    compra.estado === "vencido"
      ? "Venció el plazo para pagarla. ¿Tuviste algún problema con el pago? Si la seguís queriendo, la podés armar de nuevo desde acá:"
      : "Quedó sin pagar. ¿Tuviste algún problema con el pago? La podés retomar desde acá:";
  const enlace = compra.token ? ` ${window.location.origin}/compra/${compra.id}?t=${compra.token}` : "";
  return `${base}?text=${encodeURIComponent(`${saludo} ${motivo}${enlace}`)}`;
}
