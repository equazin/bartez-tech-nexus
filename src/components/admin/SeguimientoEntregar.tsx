import { ExternalLink } from "lucide-react";
import { enlaceSeguro, type CompraConSeguimiento } from "@/components/admin/SeguimientoAndreani";

/**
 * Pedidos › detalle de una compra de la tienda › Logística y Envío: el código de Entregar cargado a mano y el link a su
 * página de seguimiento (el mismo que recibe el comprador en los mails). Entregar no tiene consulta automática: el
 * bloque solo lleva el código y el link. Se ve si la compra GUARDADA tiene transporte Entregar y código de seguimiento.
 */
export function SeguimientoEntregar({ pedido }: { pedido: CompraConSeguimiento }) {
  const numero = (pedido.tracking_number ?? "").trim();
  const esDeEntregar = pedido.origen === "tienda" && (pedido.shipping_provider ?? "").trim().toLowerCase() === "entregar";
  if (!esDeEntregar || !numero) return null;

  const enlace = enlaceSeguro(pedido.envio_seguimiento_url);

  return (
    <div className="mb-3 rounded-xl border border-border bg-card p-3 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Seguimiento de Entregar</p>
          <p className="font-mono text-sm font-bold tabular-nums text-foreground">{numero}</p>
        </div>
        {enlace && (
          <a
            href={enlace}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4"
          >
            Ver en Entregar
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        )}
      </div>
      {!enlace && (
        <p className="mt-1 text-muted-foreground">
          Sin link de seguimiento: el código no tiene la forma de los de Entregar (por ejemplo E001406393). Revisalo y guardalo de nuevo.
        </p>
      )}
    </div>
  );
}
