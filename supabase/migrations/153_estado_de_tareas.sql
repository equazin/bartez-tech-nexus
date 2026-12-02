-- =============================================================================
-- 153 · Estado de las tareas automáticas
-- La última corrida del seguimiento de Andreani se guardaba en tienda_configuracion (migración 152), pero cada
-- escritura en esa tabla dispara el recálculo de precios de todo el catálogo (trigger de la migración 108). Una tarea
-- que corre cuatro veces por día no puede recalcular precios cada vez: su estado va a una tabla aparte.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.tienda_tareas (
  clave          text PRIMARY KEY,
  valor          jsonb NOT NULL DEFAULT '{}'::jsonb,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.tienda_tareas IS 'Resultado de la última corrida de cada tarea automática (por ejemplo, andreani_seguimiento). La escribe el servidor; la lee el equipo desde el panel.';

ALTER TABLE public.tienda_tareas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.tienda_tareas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.tienda_tareas TO authenticated;
GRANT ALL ON public.tienda_tareas TO service_role;

DROP POLICY IF EXISTS tienda_tareas_leer ON public.tienda_tareas;
CREATE POLICY tienda_tareas_leer ON public.tienda_tareas
  FOR SELECT TO authenticated
  USING (lower(COALESCE(get_my_role(), '')) = ANY (ARRAY['admin', 'vendedor', 'sales']));

-- La fila que dejó la migración 152 ya no se usa.
DELETE FROM public.tienda_configuracion WHERE clave = 'andreani_seguimiento';
