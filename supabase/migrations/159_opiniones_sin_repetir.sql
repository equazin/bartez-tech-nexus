-- =============================================================================
-- 159 · El mail para opinar no le llega a quien ya opinó
-- Decisión de Nico del 14/12/2026: a las compras entregadas se les puede pasar el enlace para opinar antes del mail
-- (por WhatsApp, desde el panel o a mano). Si con ese enlace ya dejaron su opinión, el mail de los 10 días no sale; si
-- no opinaron, el mail sale igual y les sirve de recordatorio. Solo cambia a quién se le manda: opiniones_pendientes y
-- la cuenta "por pedir" del panel. Lo demás queda como en la 158.
-- =============================================================================

-- ── Las compras a las que toca pedirles la opinión ahora ────────────────────
-- Entregadas hace 10 a 40 días: a los 10 ya la usaron un tiempo; pasados los 40, un mail que llega tarde molesta más de
-- lo que ayuda. Al encenderlo salen también las entregadas antes, dentro de esa ventana. Sale de 9 a 21, hora de
-- Argentina, y de a 50 por corrida.
CREATE OR REPLACE FUNCTION public.opiniones_pendientes()
RETURNS TABLE (order_id bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT o.id
  FROM orders o
  CROSS JOIN (
    SELECT (t.valor->>'desde')::timestamptz AS desde
    FROM tienda_tareas t
    WHERE t.clave = 'opiniones'
  ) e
  WHERE e.desde IS NOT NULL
    AND extract(hour FROM now() AT TIME ZONE 'America/Argentina/Buenos_Aires') BETWEEN 9 AND 20
    AND o.origen = 'tienda'
    AND o.status = 'entregado'
    AND o.entregado_en <= now() - interval '10 days'
    AND o.entregado_en >= now() - interval '40 days'
    AND NOT EXISTS (SELECT 1 FROM avisos_al_comprador a WHERE a.order_id = o.id AND a.tipo = 'opinion')
    -- Quien ya opinó (por ejemplo, desde un enlace que le pasaron por WhatsApp) no recibe el mail.
    AND NOT EXISTS (SELECT 1 FROM opiniones ya WHERE ya.order_id = o.id)
    AND opinion_freno(o.id) IS NULL
  ORDER BY o.entregado_en
  LIMIT 50;
$$;

REVOKE ALL ON FUNCTION public.opiniones_pendientes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.opiniones_pendientes() TO service_role;

-- ── El panel ────────────────────────────────────────────────────────────────
-- Las de para revisar primero; después, las más nuevas. Trae el número de compra (el panel lo ve), nunca el email.
CREATE OR REPLACE FUNCTION public.panel_opiniones()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_desde timestamptz;
BEGIN
  IF lower(COALESCE(get_my_role(), '')) NOT IN ('admin', 'vendedor', 'sales') THEN
    RAISE EXCEPTION 'Solo para el panel' USING ERRCODE = '42501';
  END IF;
  SELECT (t.valor->>'desde')::timestamptz INTO v_desde FROM tienda_tareas t WHERE t.clave = 'opiniones';
  RETURN jsonb_build_object(
    'encendido', jsonb_build_object('desde', v_desde),
    -- Lo que saldría al encenderlo: no mira si está encendido ni la hora.
    'por_pedir', (
      SELECT count(*)
      FROM orders o
      WHERE o.origen = 'tienda'
        AND o.status = 'entregado'
        AND o.entregado_en <= now() - interval '10 days'
        AND o.entregado_en >= now() - interval '40 days'
        AND NOT EXISTS (SELECT 1 FROM avisos_al_comprador a WHERE a.order_id = o.id AND a.tipo = 'opinion')
        AND NOT EXISTS (SELECT 1 FROM opiniones ya WHERE ya.order_id = o.id)
        AND opinion_freno(o.id) IS NULL
    ),
    'resumen', (
      SELECT jsonb_build_object(
        'para_revisar', count(*) FILTER (WHERE op.estado = 'para_revisar'),
        'publicadas', count(*) FILTER (WHERE op.estado = 'publicada'),
        'ocultas', count(*) FILTER (WHERE op.estado = 'oculta'),
        'tienda', jsonb_build_object(
          'promedio', round((avg(op.estrellas) FILTER (WHERE op.estado = 'publicada' AND op.product_id IS NULL))::numeric, 1),
          'cantidad', count(*) FILTER (WHERE op.estado = 'publicada' AND op.product_id IS NULL)
        )
      )
      FROM opiniones op
    ),
    'opiniones', COALESCE((
      SELECT jsonb_agg(f.fila ORDER BY f.para_revisar DESC, f.creada_en DESC, f.id DESC)
      FROM (
        SELECT
          op.id,
          op.creada_en,
          op.estado = 'para_revisar' AS para_revisar,
          jsonb_build_object(
            'id', op.id,
            'order_id', op.order_id,
            -- Siempre texto, como la fila que devuelve el servidor al revisar (api/_tienda/opiniones.ts).
            'numero', COALESCE(o.order_number, ''),
            'sobre', CASE WHEN op.product_id IS NULL THEN 'tienda' ELSE 'producto' END,
            'producto_id', op.product_id,
            'producto_nombre', op.producto_nombre,
            'producto_ruta', CASE
              WHEN NULLIF(p.slug, '') IS NOT NULL THEN '/' || COALESCE(NULLIF(c.slug, ''), 'productos') || '/' || p.slug
            END,
            'estrellas', op.estrellas,
            'titulo', op.titulo,
            'texto', op.texto,
            'firma', op.firma,
            'con_nombre', op.con_nombre,
            'estado', op.estado,
            'motivo', op.motivo,
            'respuesta', op.respuesta,
            'respondida_en', op.respondida_en,
            'editada_en', op.editada_en,
            'revisada_en', op.revisada_en,
            'creada_en', op.creada_en
          ) AS fila
        FROM opiniones op
        JOIN orders o ON o.id = op.order_id
        LEFT JOIN products p ON p.id = op.product_id
        LEFT JOIN categories c ON c.id = p.category_id
        ORDER BY (op.estado = 'para_revisar') DESC, op.creada_en DESC, op.id DESC
        LIMIT 500
      ) f
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.panel_opiniones() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.panel_opiniones() TO authenticated;
