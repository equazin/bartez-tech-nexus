import { MigasDePan } from "@/components/tienda/MigasDePan";
import { Tienda } from "@/components/tienda/Tienda";
import { TrustBox } from "@/components/tienda/opiniones/TrustBox";
import { OPINAR_EN_TRUSTPILOT } from "@/lib/tienda/trustpilot";
import { usarNoIndexar, usarSeo } from "@/lib/tienda/seo";

const TITULO = "Opiniones de la tienda";

/**
 * Opiniones de la tienda: las de Trustpilot, un sitio independiente donde Teqo no elige qué se publica. El widget se
 * carga recién con permiso de cookies; sin permiso, o mientras falte configurarlo, queda el enlace. La página es solo el
 * widget de otro sitio: no se indexa.
 */
export default function Opiniones() {
  usarSeo(TITULO, "Opiniones sobre Teqo en Trustpilot, un sitio independiente.");
  usarNoIndexar(true);

  return (
    <Tienda>
      <div className="container mx-auto flex flex-col gap-8 px-4 pb-16 pt-7">
        <div className="flex flex-col gap-4">
          <MigasDePan migas={[{ nombre: TITULO }]} />
          <h1 className="text-[40px] font-bold leading-[44px] tracking-[-1px]">{TITULO}</h1>
        </div>
        <div className="flex max-w-4xl flex-col gap-5">
          <TrustBox />
          <p className="text-sm text-muted-foreground">
            ¿Compraste en Teqo?{" "}
            <a href={OPINAR_EN_TRUSTPILOT} target="_blank" rel="noopener noreferrer" className="font-bold text-foreground underline">
              Contá cómo te fue en Trustpilot
            </a>
            . Es voluntario y no damos nada a cambio.
          </p>
        </div>
      </div>
    </Tienda>
  );
}
