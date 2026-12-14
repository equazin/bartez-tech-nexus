import { Link } from "react-router-dom";
import { rutaDelProducto, type ProductoPublico } from "@/lib/tienda/catalogo";
import { formatearPesos } from "@/lib/tienda/dinero";
import { compararFichas, paresDeFicha, valorCorto } from "@/lib/tienda/ficha";
import { medioEnFrase, precioConMedio, preciosDe } from "@/lib/tienda/precios";
import { cn } from "@/lib/utils";

interface Props {
  productos: ProductoPublico[];
  /** Solo estas claves, en este orden. Sin claves, toda la ficha. */
  claves?: string[];
  /**
   * Muestra los valores cortos (27", QHD) en lugar del texto completo de la ficha. Con ellos la tabla entra angosta: en
   * el celular no desliza y se ven todos los productos (el comparador del inicio).
   */
  cortos?: boolean;
  className?: string;
}

/** La comparación lado a lado: una columna por producto y la mejor celda resaltada cuando se puede medir. */
export function TablaComparativa({ productos, claves, cortos = false, className }: Props) {
  const fichas = productos.map((p) => paresDeFicha(p));
  const todas = compararFichas(fichas);
  const filas = claves
    ? claves.map((clave) => todas.find((f) => f.clave.toLowerCase() === clave.toLowerCase())).filter((f): f is (typeof todas)[number] => Boolean(f))
    : todas;
  // Una fila de precio por medio de pago (transferencia, Mercado Pago), con el más barato resaltado.
  const medios = productos.length > 0 ? preciosDe(productos[0]) : [];
  const filasDePrecio = medios.map((medio) => {
    const precios = productos.map((p) => precioConMedio(p, medio.id));
    const conPrecio = precios.filter((p): p is number => p !== null);
    const masBarato = conPrecio.length >= 2 && new Set(conPrecio).size > 1 ? Math.min(...conPrecio) : null;
    return { id: medio.id, etiqueta: medios.length > 1 ? `Precio con ${medioEnFrase(medio)}` : "Precio final", precios, masBarato };
  });
  const celda = cortos ? "px-2 py-2 sm:px-3 sm:py-2.5" : "px-3 py-2.5";

  return (
    <div className={cn("overflow-x-auto", className)}>
      <table className={cn("w-full border-collapse", cortos ? "text-xs sm:min-w-[520px] sm:text-sm" : "min-w-[520px] text-sm")}>
        <thead>
          <tr>
            <th scope="col" className={cn("border-b border-border text-left font-medium text-muted-foreground", celda)}>
              Modelo
            </th>
            {productos.map((p) => (
              <th key={p.id} scope="col" className={cn("border-b border-border text-left font-bold", celda)}>
                <Link to={rutaDelProducto(p)} className="line-clamp-2 hover:underline">
                  {[p.marca, p.sku].filter(Boolean).join(" ") || p.nombre}
                </Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((fila) => (
            <tr key={fila.clave}>
              <th scope="row" className={cn("border-b border-border text-left font-medium text-muted-foreground", celda)}>
                {fila.clave}
              </th>
              {fila.valores.map((valor, i) => (
                <td key={i} className={cn("border-b border-border", celda, fila.mejores[i] && "bg-accent font-bold")}>
                  {valor ? (cortos ? valorCorto(fila.clave, valor) : valor) : <span className="text-muted-foreground">Sin dato</span>}
                </td>
              ))}
            </tr>
          ))}
          {filasDePrecio.map((fila, n) => (
            <tr key={fila.id}>
              <th scope="row" className={cn(celda, "text-left font-medium text-muted-foreground", n < filasDePrecio.length - 1 && "border-b border-border")}>
                {fila.etiqueta}
              </th>
              {fila.precios.map((precio, i) => (
                <td
                  key={i}
                  className={cn(celda, "font-bold tabular-nums", n < filasDePrecio.length - 1 && "border-b border-border", precio !== null && precio === fila.masBarato && "bg-accent")}
                >
                  {precio !== null ? formatearPesos(precio) : "A confirmar"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
