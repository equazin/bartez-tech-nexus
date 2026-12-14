import { useLocation } from "react-router-dom";
import { useBarraDeCompraVisible } from "@/lib/tienda/barrasFijas";
import { useComparador } from "@/lib/tienda/comparador";
import { cn } from "@/lib/utils";
import { enlaceDeWhatsApp, useContenidoLegal } from "@/lib/tienda/legal";

/** El ícono de WhatsApp, de Simple Icons (licencia CC0). */
const TRAZO_DE_WHATSAPP =
  "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z";

/** Donde el botón no va: en el pago no tapa el formulario, y en el comparador ya está la bandeja abajo. */
const SIN_BOTON = ["/checkout", "/compra", "/comparar"];

/**
 * El botón de WhatsApp fijo abajo a la derecha, en todas las páginas de la tienda (maqueta 3, elegida por Nico el
 * 14/12/2026): con el texto desde 768 px y redondo en el celular, en el verde de la tienda. Va debajo del aviso de
 * cookies (lo tapa mientras está abierto), del panel del buscador y del carrito lateral, y no aparece con la bandeja
 * del comparador abierta, que ocupa ese lugar. Sin teléfono cargado en el panel, no aparece. En el celular, con la
 * barra de compra fija de la ficha a la vista, sube para no taparla.
 */
export function BotonDeWhatsApp() {
  const { datos_legales: datos } = useContenidoLegal();
  const enlace = enlaceDeWhatsApp(datos.telefono);
  const comparando = useComparador().length > 0;
  const conBarraDeCompra = useBarraDeCompraVisible();
  const { pathname } = useLocation();
  if (!enlace || comparando || SIN_BOTON.some((ruta) => pathname.startsWith(ruta))) return null;

  return (
    <a
      href={enlace}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Escribinos por WhatsApp"
      className={cn(
        "fixed right-4 z-30 flex h-14 w-14 items-center justify-center gap-2.5 rounded-full bg-success text-success-foreground shadow-lg transition-[background-color,bottom] hover:bg-success/90 md:bottom-5 md:right-5 md:w-auto md:pl-4 md:pr-[22px]",
        conBarraDeCompra ? "bottom-[calc(88px+env(safe-area-inset-bottom))]" : "bottom-4",
      )}
    >
      <svg viewBox="0 0 24 24" className="h-[26px] w-[26px] shrink-0 fill-current" aria-hidden>
        <path d={TRAZO_DE_WHATSAPP} />
      </svg>
      <span className="hidden text-[15px] font-bold md:inline">Escribinos por WhatsApp</span>
    </a>
  );
}
