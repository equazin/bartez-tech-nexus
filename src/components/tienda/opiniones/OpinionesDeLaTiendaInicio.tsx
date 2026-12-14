import { Bloque, EncabezadoDeSeccion } from "@/components/tienda/Seccion";
import { TrustBox } from "@/components/tienda/opiniones/TrustBox";
import { usePermisoDeCookies } from "@/hooks/usePermisoDeCookies";
import { trustBoxListo } from "@/lib/tienda/trustpilot";

/**
 * La franja "Opiniones de la tienda" del inicio: el widget de Trustpilot. No ocupa lugar mientras falte configurar el
 * widget o si la persona no aceptó las cookies (el widget es de Trustpilot); en ese caso las opiniones siguen a un clic,
 * en /opiniones y en el pie.
 */
export function OpinionesDeLaTiendaInicio() {
  const acepta = usePermisoDeCookies();
  if (!trustBoxListo() || !acepta) return null;

  return (
    <Bloque etiqueta="Opiniones de la tienda">
      <EncabezadoDeSeccion titulo="Opiniones de la tienda" enlace={{ texto: "Ver todas", ruta: "/opiniones" }} />
      <TrustBox sinPermiso="nada" />
    </Bloque>
  );
}
