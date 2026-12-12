import { cn } from "@/lib/utils";

/** Las reglas de publicación, iguales en la ficha del producto y en la página de opiniones de la tienda. */
const PUNTOS = [
  "Solo opina quien compró en Teqo, desde el enlace que le mandamos por mail cuando recibió la compra.",
  "Publicamos todas, también las negativas.",
  "Solo sacamos insultos, datos personales y enlaces.",
  "No damos descuentos, puntos ni regalos a cambio de opinar.",
];

export function ComoPublicamos({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2 rounded-2xl bg-secondary px-5 py-[18px] text-sm", className)}>
      <p className="text-[15px] font-bold">Cómo publicamos las opiniones</p>
      {PUNTOS.map((punto) => (
        <p key={punto}>{punto}</p>
      ))}
    </div>
  );
}
