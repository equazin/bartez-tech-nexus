-- =============================================================================
-- 163 · Fiestas: las fechas de los envíos y las ideas de regalo
-- Pedido de Nico del 16/12/2026: un diseño que dure las fiestas (16/12/2026 al 6/1/2027) con franja, guía de regalos,
-- aviso de envíos y etiqueta "Idea de regalo".
--   · Las etapas y sus textos van en el código (src/lib/tienda/fiestas.ts) y cambian solas por fecha.
--   · Acá va solo lo que carga el panel (Marketing › Portada del inicio › Fiestas): hasta qué día hay que pagar para
--     que el pedido salga antes de Navidad y antes de Reyes, desde qué día los pedidos salen después de Año Nuevo, y
--     los productos que llevan la etiqueta "Idea de regalo".
--   · Sin fecha cargada, la tienda no muestra el aviso ni nombra ninguna fecha: nunca inventa un plazo.
--   · No va en tienda_configuracion: escribir ahí recalcula los precios de todo el catálogo.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.fiestas (
  id              smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),   -- una sola fila
  limite_navidad  date,       -- los pedidos pagados hasta este día salen antes de Navidad
  despachos_desde date,       -- los pedidos pagados desde este día salen después de Año Nuevo
  limite_reyes    date,       -- los pedidos pagados hasta este día salen antes del 6 de enero
  ideas_de_regalo integer[] NOT NULL DEFAULT '{}' CHECK (cardinality(ideas_de_regalo) <= 60),
  actualizada_en  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.fiestas IS 'Lo que el panel carga para el diseño de fiestas: fechas de los envíos y productos con la etiqueta Idea de regalo. Una sola fila. La tienda lo lee por la vista tienda_fiestas.';

INSERT INTO public.fiestas (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.fiestas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiestas FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.fiestas TO authenticated;
GRANT ALL ON public.fiestas TO service_role;

DROP POLICY IF EXISTS fiestas_admin ON public.fiestas;
CREATE POLICY fiestas_admin ON public.fiestas FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND lower(p.role) = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND lower(p.role) = 'admin'));

-- De la vidriera, como tienda_portadas: no lleva security_invoker porque muestra a propósito solo columnas públicas.
CREATE OR REPLACE VIEW public.tienda_fiestas AS
SELECT f.limite_navidad, f.despachos_desde, f.limite_reyes, f.ideas_de_regalo
FROM public.fiestas f
WHERE f.id = 1;

REVOKE ALL ON public.tienda_fiestas FROM PUBLIC;
GRANT SELECT ON public.tienda_fiestas TO anon, authenticated;

-- Las portadas de fiestas llevan a la guía de regalos (/regalos): un destino más para el panel.
ALTER TABLE public.portadas DROP CONSTRAINT IF EXISTS portadas_destino_tipo_check;
ALTER TABLE public.portadas ADD CONSTRAINT portadas_destino_tipo_check CHECK (destino_tipo IN ('ofertas', 'categoria', 'producto', 'armador', 'busqueda', 'regalos'));
