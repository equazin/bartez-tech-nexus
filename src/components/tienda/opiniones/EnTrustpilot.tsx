import { cn } from "@/lib/utils";
import { OPINAR_EN_TRUSTPILOT, PERFIL_EN_TRUSTPILOT } from "@/lib/tienda/trustpilot";

const BOTON =
  "inline-flex h-11 w-fit items-center rounded-xl border border-foreground px-5 text-[15px] font-bold hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Las opiniones sobre Teqo en Trustpilot. `invitar` pone "Opinar en Trustpilot" como botón: al terminar de opinar en la
 * tienda, para todos los que opinaron. Sin `invitar`, solo el enlace para verlas (en /opiniones).
 */
export function EnTrustpilot({ invitar = false, className }: { invitar?: boolean; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2 rounded-2xl border border-border px-5 py-[18px] text-sm", className)}>
      <p className="text-[15px] font-bold">{invitar ? "¿Querés contarlo también en Trustpilot?" : "También en Trustpilot"}</p>
      <p className="text-muted-foreground">
        {invitar
          ? "Es un sitio de opiniones independiente: ahí no elegimos qué se publica. Ayuda a que más gente nos conozca. Es voluntario."
          : "Las opiniones sobre Teqo en un sitio independiente, donde no elegimos qué se publica."}
      </p>
      {invitar ? (
        <a href={OPINAR_EN_TRUSTPILOT} target="_blank" rel="noopener noreferrer" className={cn(BOTON, "mt-1")}>
          Opinar en Trustpilot
        </a>
      ) : (
        <a href={PERFIL_EN_TRUSTPILOT} target="_blank" rel="noopener noreferrer" className="font-bold underline">
          Ver opiniones en Trustpilot
        </a>
      )}
    </div>
  );
}
