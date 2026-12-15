import { Link } from "react-router-dom";
import { CUOTAS_SIN_INTERES } from "@/lib/tienda/precios";

const PREGUNTAS = [
  {
    pregunta: "¿Cuánto sale el envío?",
    respuesta:
      "Depende del producto. Si tiene una tarifa fija, es la misma para todos los destinos y figura en su ficha. Si no, se calcula según el destino cuando cargás tu dirección, antes de pagar. Por ahora no enviamos a Tierra del Fuego.",
  },
  {
    pregunta: "¿Puedo pagar en cuotas?",
    respuesta: `Sí, en ${CUOTAS_SIN_INTERES} cuotas sin interés con tarjeta de crédito por Mercado Pago, salvo American Express: cada producto muestra el valor de la cuota. También podés pagar con Mercado Pago en 1 pago o por transferencia bancaria, a un precio más bajo.`,
  },
  {
    pregunta: "¿Y si me arrepiento de la compra?",
    respuesta: "Tenés 10 días corridos desde que lo recibís para revocar la compra, sin registrarte, desde el botón de arrepentimiento.",
  },
];

/** Tres preguntas al pie de los listados, con el detalle en la página de ayuda. */
export function PreguntasFrecuentes() {
  return (
    <section aria-label="Preguntas frecuentes" className="container mx-auto flex flex-wrap gap-6 px-4 pt-6">
      <div className="flex flex-[1_1_300px] flex-col gap-2.5">
        <h2 className="font-display text-[26px] font-bold uppercase">Antes de comprar</h2>
        <p className="text-[15px] leading-relaxed text-muted-foreground">
          Lo que más nos preguntan. El detalle de envíos, pagos y garantías está en{" "}
          <Link to="/ayuda" className="text-foreground underline">
            la ayuda
          </Link>
          .
        </p>
      </div>
      <div className="flex flex-[2_1_560px] flex-col gap-2">
        {PREGUNTAS.map((p) => (
          <details key={p.pregunta} className="rounded-xl border border-border bg-card px-[18px]">
            <summary className="flex min-h-[52px] cursor-pointer items-center text-[15px] font-bold">{p.pregunta}</summary>
            <p className="pb-4 text-sm leading-relaxed text-muted-foreground">{p.respuesta}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
