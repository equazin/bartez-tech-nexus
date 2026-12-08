import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { guardarCostosDelPedido } from "@/lib/api/costosDelPedido";
import { claveDeLinea, costoDeLaLinea, costoDelEnvio, cuentasDelPedido, type CostosReales, type PedidoParaCuentas } from "@/lib/panel/cuentasDelPedido";
import { pesos } from "@/lib/panel/formatos";

/**
 * Cargar lo que se pagó de verdad por una compra: el envío (por ejemplo, despachado por Andreani o lo que cobró New
 * Bytes por mandarlo directo) y cada producto. Un campo vacío usa el costo guardado al vender, que no se toca.
 */

const LARGO_DE_LA_NOTA = 300;

interface Borrador {
  envio: string;
  productos: Record<string, string>;
  nota: string;
}

/** "12.500,50", "12500.50" y "$ 12.500" son el mismo tipo de dato. Vacío: nulo. Algo que no es un monto: NaN. */
function leerMonto(texto: string): number | null {
  const limpio = texto.replace(/[$\s]/g, "");
  if (!limpio) return null;
  const normal = limpio.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(limpio) ? limpio.replace(/\./g, "").replace(",", ".") : limpio;
  return /^\d+(\.\d+)?$/.test(normal) ? Math.round(Number(normal) * 100) / 100 : Number.NaN;
}

const formatoDelCampo = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

const aBorrador = (costos: CostosReales | null): Borrador => ({
  envio: costos?.envioConIva === null || costos?.envioConIva === undefined ? "" : formatoDelCampo.format(costos.envioConIva),
  productos: Object.fromEntries(Object.entries(costos?.productos ?? {}).map(([clave, monto]) => [clave, formatoDelCampo.format(monto)])),
  nota: costos?.nota ?? "",
});

/** Nulo si algún monto no se entiende. */
function aCostos(borrador: Borrador): CostosReales | null {
  const envioConIva = leerMonto(borrador.envio);
  const productos = Object.entries(borrador.productos)
    .map(([clave, texto]): [string, number | null] => [clave, leerMonto(texto)])
    .filter((par): par is [string, number] => par[1] !== null);
  if (Number.isNaN(envioConIva) || productos.some(([, monto]) => Number.isNaN(monto))) return null;
  return { envioConIva, productos: Object.fromEntries(productos), nota: borrador.nota.trim() || null };
}

export function EditarCostosDelPedido({
  orderId,
  pedido,
  comision,
  costos,
  onGuardado,
  onCerrar,
}: {
  orderId: number;
  pedido: PedidoParaCuentas;
  comision: number | null | undefined;
  costos: CostosReales | null;
  onGuardado: (costos: CostosReales | null) => void;
  onCerrar: () => void;
}) {
  const [borrador, setBorrador] = useState<Borrador>(() => aBorrador(costos));
  const [guardando, setGuardando] = useState(false);

  const nuevos = useMemo(() => aCostos(borrador), [borrador]);
  const ganancia = useMemo(() => (nuevos ? cuentasDelPedido(pedido, comision, nuevos).gananciaNeta : null), [nuevos, pedido, comision]);
  const gananciaAlVender = useMemo(() => cuentasDelPedido(pedido, comision).gananciaNeta, [pedido, comision]);
  const envioAlVender = costoDelEnvio(pedido);

  async function guardar(aGuardar: CostosReales) {
    setGuardando(true);
    try {
      onGuardado(await guardarCostosDelPedido(orderId, aGuardar));
      toast.success("Costos guardados");
      onCerrar();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "No se pudieron guardar los costos.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form
      className="space-y-4 rounded-xl border border-border bg-secondary/40 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (nuevos) void guardar(nuevos);
      }}
    >
      <div>
        <h4 className="text-sm font-bold text-foreground">Lo que pagaste de verdad</h4>
        <p className="mt-0.5 text-xs text-muted-foreground">Montos en pesos, con IVA. El campo que dejes vacío usa el costo guardado al vender.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {pedido.products.map((linea) => {
          const clave = claveDeLinea(linea);
          const original = costoDeLaLinea(linea).originalConIva;
          const texto = borrador.productos[clave] ?? "";
          return (
            <label key={clave} className="flex flex-col gap-1.5 text-xs">
              <span className="line-clamp-2 font-medium text-foreground">{linea.name}</span>
              <Input
                inputMode="decimal"
                value={texto}
                aria-invalid={Number.isNaN(leerMonto(texto))}
                placeholder={original === null ? "Sin costo cargado" : formatoDelCampo.format(Math.round(original))}
                onChange={(e) => setBorrador((b) => ({ ...b, productos: { ...b.productos, [clave]: e.target.value } }))}
              />
              <span className="text-muted-foreground">
                Costo {linea.quantity > 1 ? `de cada una de las ${linea.quantity} unidades` : "del producto"}. Al vender: {original === null ? "sin dato" : pesos(original)}.
              </span>
            </label>
          );
        })}
        <label className="flex flex-col gap-1.5 text-xs">
          <span className="font-medium text-foreground">Envío</span>
          <Input
            inputMode="decimal"
            value={borrador.envio}
            aria-invalid={Number.isNaN(leerMonto(borrador.envio))}
            placeholder={envioAlVender.monto === null ? "Sin dato" : formatoDelCampo.format(Math.round(envioAlVender.monto))}
            onChange={(e) => setBorrador((b) => ({ ...b, envio: e.target.value }))}
          />
          <span className="text-muted-foreground">
            El total del envío. Al vender: {envioAlVender.monto === null ? "sin dato" : `${pesos(envioAlVender.monto)} (${envioAlVender.origen})`}.
          </span>
        </label>
        <label className="flex flex-col gap-1.5 text-xs">
          <span className="font-medium text-foreground">Nota (opcional)</span>
          <Input
            value={borrador.nota}
            maxLength={LARGO_DE_LA_NOTA}
            list="notas-de-costos"
            placeholder="Por ejemplo, Andreani directo"
            onChange={(e) => setBorrador((b) => ({ ...b, nota: e.target.value }))}
          />
          <datalist id="notas-de-costos">
            <option value="Andreani directo" />
            <option value="Envío directo de New Bytes" />
            <option value="El mayorista bajó el costo" />
          </datalist>
        </label>
      </div>

      <p aria-live="polite" className="text-xs text-foreground">
        {ganancia === null ? (
          <span className="text-danger">Hay un monto que no se entiende. Escribilo solo con números, por ejemplo 12.500 o 12.500,50.</span>
        ) : (
          <>
            Ganancia sin IVA con estos costos: <strong className={ganancia < 0 ? "text-danger" : undefined}>{pesos(ganancia)}</strong>. Con los costos al vender: {pesos(gananciaAlVender)}.
          </>
        )}
      </p>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={guardando || !nuevos}>
          {guardando ? "Guardando" : "Guardar costos"}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={guardando} onClick={onCerrar}>
          Cancelar
        </Button>
        {costos && (
          <Button type="button" size="sm" variant="ghost" disabled={guardando} onClick={() => void guardar({ envioConIva: null, productos: {}, nota: null })}>
            Volver a los costos al vender
          </Button>
        )}
      </div>
    </form>
  );
}
