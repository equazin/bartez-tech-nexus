-- =============================================================================
-- 154 · Costos reales de una compra
-- Cada línea guarda el costo del momento de la venta y el pedido guarda el envío cotizado. A veces se termina pagando
-- otra cosa: se despacha por otro transporte, el mayorista cobra distinto el envío directo o baja el costo del producto.
-- Lo que se pagó de verdad va en esta tabla aparte: el costo original no se toca y siempre se puede volver a él.
-- Solo la ve y la escribe un administrador.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.pedido_costos (
  order_id        bigint PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  envio_con_iva   numeric(14,2) CHECK (envio_con_iva >= 0),
  productos       jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(productos) = 'object'),
  nota            text CHECK (char_length(nota) <= 300),
  actualizado_por uuid,
  actualizado_en  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.pedido_costos IS 'Lo que se pagó de verdad por el envío y los productos de una compra, con IVA. Sin fila valen los costos guardados al vender.';
COMMENT ON COLUMN public.pedido_costos.envio_con_iva IS 'Nulo: vale el costo cotizado (orders.envio_detalle).';
COMMENT ON COLUMN public.pedido_costos.productos IS 'Costo unitario con IVA por línea: {"p<product_id>": monto, "s<servicio_id>": monto}. La línea que no está usa el costo guardado al vender.';

CREATE OR REPLACE FUNCTION public.pedido_costos_firmar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.actualizado_por := auth.uid();
  NEW.actualizado_en := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.pedido_costos_firmar() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS pedido_costos_firmar ON public.pedido_costos;
CREATE TRIGGER pedido_costos_firmar
  BEFORE INSERT OR UPDATE ON public.pedido_costos
  FOR EACH ROW EXECUTE FUNCTION public.pedido_costos_firmar();

ALTER TABLE public.pedido_costos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.pedido_costos FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pedido_costos TO authenticated;
GRANT ALL ON public.pedido_costos TO service_role;

DROP POLICY IF EXISTS pedido_costos_admin ON public.pedido_costos;
CREATE POLICY pedido_costos_admin ON public.pedido_costos
  FOR ALL TO authenticated
  USING (lower(COALESCE(get_my_role(), '')) = 'admin')
  WITH CHECK (lower(COALESCE(get_my_role(), '')) = 'admin');
