import { cn } from "@/lib/utils";
import { OPINAR_EN_TRUSTPILOT } from "@/lib/tienda/trustpilot";

const BOTON =
  "mt-1 inline-flex h-11 w-fit items-center rounded-xl border border-foreground px-5 text-[15px] font-bold hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** La invitación a opinar en Trustpilot, igual para todos: Trustpilot no permite pedírsela solo a quien está conforme. */
export function EnTrustpilot({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2 rounded-2xl border border-border px-5 py-[18px] text-sm", className)}>
      <p className="text-[15px] font-bold">Contalo en Trustpilot</p>
      <p className="text-muted-foreground">
        Es un sitio de opiniones independiente: ahí no elegimos qué se publica. Te lleva un minuto y ayuda a quien está por comprar. Es voluntario y no te damos nada a
        cambio.
      </p>
      <a href={OPINAR_EN_TRUSTPILOT} target="_blank" rel="noopener noreferrer" className={BOTON}>
        Opinar en Trustpilot
      </a>
    </div>
  );
}
