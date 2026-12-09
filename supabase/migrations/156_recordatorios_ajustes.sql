-- =============================================================================
-- 156 · Ajustes de los recordatorios de la 155
--   · Una sola regla (recordatorio_freno) para la tarea automática, el envío a mano y el panel: no se le reclama a
--     quien tiene un pago en curso, ya pagó otra compra o no podría comprar ninguno de los productos.
--   · El plazo corto (1 hora) deja lugar para que la tarea, que corre cada 15 minutos, llegue a mandar el mail.
--   · Carritos: el token del email es distinto del que tiene el navegador, y el tope de uno cada 7 días por persona
--     queda aparte del carrito, para que borrarlo no lo reinicie.
--   · La compra pública trae el id de los servicios, para poder armarla de nuevo completa.
-- =============================================================================

-- ── Por qué no mandar el recordatorio de una compra. Nulo: se puede ─────────
CREATE OR REPLACE FUNCTION public.recordatorio_freno(p_order_id bigint)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
    -- Con número del proveedor y sin resolver: el pago está en revisión (la compra pudo vencer mientras tanto).
    WHEN EXISTS (
      SELECT 1 FROM pagos p
      WHERE p.order_id = o.id AND (p.estado = 'aprobado' OR (p.estado IN ('pendiente', 'vencido') AND p.id_externo IS NOT NULL))
    ) THEN 'pago_en_curso'
    -- Quien cambia de medio hace otra compra: si pagó cualquiera de las dos, la que quedó no se reclama.
    WHEN EXISTS (
      SELECT 1 FROM orders otra
      WHERE otra.origen = 'tienda' AND otra.id <> o.id AND lower(otra.comprador_email) = lower(o.comprador_email) AND otra.pagado_en >= o.created_at
    ) THEN 'compro_otra'
    WHEN o.status = 'pendiente_pago' AND tienda_vence_en(o.payment_method, o.created_at) <= now() + interval '5 minutes' THEN 'por_vencer'
    WHEN o.status = 'vencido' AND NOT EXISTS (
      SELECT 1 FROM order_items i JOIN tienda_productos t ON t.id = i.product_id WHERE i.order_id = o.id AND t.hay_stock
    ) THEN 'sin_stock'
  END
  FROM orders o
  WHERE o.id = p_order_id;
$$;

REVOKE ALL ON FUNCTION public.recordatorio_freno(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recordatorio_freno(bigint) TO service_role;

-- ── Carritos: dos tokens y el tope por persona ──────────────────────────────
-- token: el de los enlaces del email, lo genera la base y no sale por ningún otro lado.
-- token_navegador: el del navegador que lo guardó, para desmarcar la casilla.
ALTER TABLE public.carritos_para_recordar
  ALTER COLUMN token SET DEFAULT left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 48),
  ADD COLUMN IF NOT EXISTS token_navegador text NOT NULL UNIQUE CHECK (token_navegador ~ '^[0-9a-f]{48}$');

CREATE TABLE IF NOT EXISTS public.carritos_frenados (
  email_hash   text PRIMARY KEY,
  hasta        timestamptz NOT NULL,
  recordado_en timestamptz
);

COMMENT ON TABLE public.carritos_frenados IS 'Hasta cuándo no se le manda otro recordatorio de carrito a un email: 7 días después de mandarle uno, 90 si lo borró desde el email. Guarda el hash, no el email.';

ALTER TABLE public.carritos_frenados ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.carritos_frenados FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.carritos_frenados TO service_role;

CREATE OR REPLACE FUNCTION public.carrito_hash_del_email(p_email text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT encode(sha256(convert_to(lower(p_email), 'UTF8')), 'hex');
$$;

REVOKE ALL ON FUNCTION public.carrito_hash_del_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.carrito_hash_del_email(text) TO service_role;

-- Se llama justo antes de mandar. Falso: ya se le mandó uno hace poco (u otra corrida se adelantó) y no hay que mandar.
CREATE OR REPLACE FUNCTION public.carrito_anotar_recordatorio(p_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_email text;
BEGIN
  SELECT email INTO v_email FROM carritos_para_recordar WHERE id = p_id FOR UPDATE;
  IF v_email IS NULL THEN
    RETURN false;
  END IF;
  INSERT INTO carritos_frenados AS f (email_hash, hasta, recordado_en)
  VALUES (carrito_hash_del_email(v_email), now() + interval '7 days', now())
  ON CONFLICT (email_hash) DO UPDATE SET hasta = EXCLUDED.hasta, recordado_en = EXCLUDED.recordado_en WHERE f.hasta <= now();
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE carritos_para_recordar SET recordado_en = now() WHERE id = p_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.carrito_anotar_recordatorio(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.carrito_anotar_recordatorio(uuid) TO service_role;

-- Borra el carrito con cualquiera de los dos tokens y devuelve si había algo. Desde el email, además, frena 90 días.
CREATE OR REPLACE FUNCTION public.carrito_olvidar(p_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_email text;
  v_desde_el_email boolean;
BEGIN
  SELECT k.email, k.token = p_token INTO v_email, v_desde_el_email
  FROM carritos_para_recordar k
  WHERE k.token = p_token OR k.token_navegador = p_token
  ORDER BY (k.token = p_token) DESC
  LIMIT 1
  FOR UPDATE;
  IF v_email IS NULL THEN
    RETURN false;
  END IF;
  DELETE FROM carritos_para_recordar k WHERE k.email = v_email;
  IF v_desde_el_email THEN
    INSERT INTO carritos_frenados AS f (email_hash, hasta) VALUES (carrito_hash_del_email(v_email), now() + interval '90 days')
    ON CONFLICT (email_hash) DO UPDATE SET hasta = greatest(f.hasta, EXCLUDED.hasta);
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.carrito_olvidar(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.carrito_olvidar(text) TO service_role;

-- ── Qué corresponde mandar ahora ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.recordatorios_pendientes()
RETURNS TABLE (tipo text, order_id bigint, carrito_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH encendido AS (
    SELECT (valor->>'compras_desde')::timestamptz AS compras_desde, (valor->>'carritos_desde')::timestamptz AS carritos_desde
    FROM tienda_tareas
    WHERE clave = 'recordatorios'
  ),
  -- Lo que puede esperar sale de 9 a 21, hora de Argentina.
  momento AS (
    SELECT extract(hour FROM now() AT TIME ZONE 'America/Argentina/Buenos_Aires') BETWEEN 9 AND 20 AS de_dia
  ),
  compras AS (
    SELECT o.id, o.status, o.created_at, tienda_vence_en(o.payment_method, o.created_at) AS vence_en
    FROM orders o
    CROSS JOIN encendido e
    WHERE o.origen = 'tienda'
      AND o.status IN ('pendiente_pago', 'vencido')
      AND o.created_at >= e.compras_desde
      AND o.comprador_email IS NOT NULL
      -- Si la misma persona hizo otra compra después, se le recuerda solo la última.
      AND NOT EXISTS (
        SELECT 1 FROM orders otra
        WHERE otra.origen = 'tienda' AND otra.created_at > o.created_at AND lower(otra.comprador_email) = lower(o.comprador_email)
      )
  )
  SELECT 'falta_pagar', c.id, NULL::uuid
  FROM compras c
  WHERE c.status = 'pendiente_pago'
    AND now() >= c.created_at + (c.vence_en - c.created_at) / 2
    AND c.vence_en > now() + least(interval '20 minutes', (c.vence_en - c.created_at) / 6)
    AND NOT EXISTS (SELECT 1 FROM avisos_al_comprador a WHERE a.order_id = c.id AND a.tipo = 'falta_pagar')
    AND recordatorio_freno(c.id) IS NULL
  UNION ALL
  SELECT 'vencida', c.id, NULL::uuid
  FROM compras c, momento m
  WHERE c.status = 'vencido'
    AND m.de_dia
    AND now() BETWEEN c.vence_en + interval '18 hours' AND c.vence_en + interval '48 hours'
    AND NOT EXISTS (SELECT 1 FROM avisos_al_comprador a WHERE a.order_id = c.id AND a.tipo = 'vencida')
    AND recordatorio_freno(c.id) IS NULL
  UNION ALL
  SELECT 'carrito', NULL::bigint, k.id
  FROM carritos_para_recordar k
  CROSS JOIN encendido e
  CROSS JOIN momento m
  WHERE m.de_dia
    AND k.actualizado_en >= e.carritos_desde
    AND now() BETWEEN k.actualizado_en + interval '2 hours' AND k.actualizado_en + interval '48 hours'
    AND NOT EXISTS (SELECT 1 FROM carritos_frenados f WHERE f.email_hash = carrito_hash_del_email(k.email) AND f.hasta > now())
    -- Guardar un carrito no exige cuenta: este tope evita que alguien use la tienda para escribirle a mucha gente.
    AND (SELECT count(*) FROM carritos_frenados f WHERE f.recordado_en > now() - interval '1 day') < 50
    AND NOT EXISTS (
      SELECT 1 FROM orders o
      WHERE o.origen = 'tienda' AND lower(o.comprador_email) = k.email AND o.created_at > k.actualizado_en - interval '10 minutes'
    )
    AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(k.items) i JOIN tienda_productos t ON t.id::text = i->>'product_id' WHERE t.hay_stock
    );
$$;

REVOKE ALL ON FUNCTION public.recordatorios_pendientes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recordatorios_pendientes() TO service_role;

CREATE OR REPLACE FUNCTION public.recordatorios_correr()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_clave text;
BEGIN
  -- Los de 30 días y los de quien terminó comprando (el checkout los borra; esto cubre uno que se guardó a la vez).
  DELETE FROM carritos_para_recordar k
  WHERE k.actualizado_en < now() - interval '30 days'
     OR EXISTS (
       SELECT 1 FROM orders o
       WHERE o.origen = 'tienda' AND lower(o.comprador_email) = k.email AND o.created_at > k.actualizado_en - interval '10 minutes'
     );
  DELETE FROM carritos_frenados WHERE hasta < now();
  DELETE FROM tienda_llamadas WHERE creada_en < now() - interval '1 hour';
  IF NOT EXISTS (SELECT 1 FROM recordatorios_pendientes()) THEN
    RETURN false;
  END IF;
  INSERT INTO tienda_llamadas (tarea) VALUES ('recordatorios') RETURNING clave INTO v_clave;
  PERFORM net.http_post(
    url := 'https://teqo.com.ar/api/tienda?modulo=recordatorios&recurso=correr',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-teqo-llamada', v_clave),
    timeout_milliseconds := 60000
  );
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.recordatorios_correr() FROM PUBLIC, anon, authenticated;

-- ── El panel ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.panel_sin_terminar()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF lower(COALESCE(get_my_role(), '')) NOT IN ('admin', 'vendedor', 'sales') THEN
    RAISE EXCEPTION 'Solo para el panel' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'encendido', COALESCE((SELECT valor FROM tienda_tareas WHERE clave = 'recordatorios'), '{}'::jsonb),
    'compras', COALESCE((
      SELECT jsonb_agg(to_jsonb(c) ORDER BY c.creada_en DESC)
      FROM (
        SELECT
          o.id,
          o.order_number AS numero,
          o.status AS estado,
          o.created_at AS creada_en,
          tienda_vence_en(o.payment_method, o.created_at) AS vence_en,
          o.payment_method AS medio,
          o.total,
          o.comprador_nombre AS nombre,
          o.comprador_email AS email,
          o.comprador_telefono AS telefono,
          o.token_acceso AS token,
          (SELECT COALESCE(jsonb_agg(concat(l->>'quantity', ' × ', l->>'name')), '[]'::jsonb) FROM jsonb_array_elements(o.products) l) AS productos,
          -- Sobre todos los intentos: después de un rechazo, volver a abrir el pago deja una fila nueva sin intento.
          (
            SELECT CASE
              WHEN bool_or(p.estado = 'aprobado' OR (p.estado IN ('pendiente', 'vencido') AND p.id_externo IS NOT NULL)) THEN 'en_proceso'
              WHEN bool_or(p.id_externo IS NOT NULL) THEN 'rechazado'
              ELSE 'sin_intento'
            END
            FROM pagos p WHERE p.order_id = o.id
          ) AS pago,
          recordatorio_freno(o.id) AS freno,
          (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('tipo', a.tipo, 'enviado_en', a.enviado_en, 'confirmado_en', a.confirmado_en) ORDER BY a.enviado_en), '[]'::jsonb)
            FROM avisos_al_comprador a WHERE a.order_id = o.id AND a.tipo IN ('falta_pagar', 'vencida')
          ) AS recordatorios
        FROM orders o
        WHERE o.origen = 'tienda' AND o.status IN ('pendiente_pago', 'vencido') AND o.created_at > now() - interval '30 days'
        ORDER BY o.created_at DESC
        LIMIT 200
      ) c
    ), '[]'::jsonb),
    'carritos', COALESCE((
      SELECT jsonb_agg(to_jsonb(k) ORDER BY k.actualizado_en DESC)
      FROM (
        SELECT
          r.id, r.email, r.nombre, r.actualizado_en, r.recordado_en,
          (
            SELECT COALESCE(jsonb_agg(concat(i->>'quantity', ' × ', COALESCE(t.nombre, 'un producto que ya no está en la tienda'))), '[]'::jsonb)
            FROM jsonb_array_elements(r.items) i
            LEFT JOIN tienda_productos t ON t.id::text = i->>'product_id'
          ) AS productos
        FROM carritos_para_recordar r
        ORDER BY r.actualizado_en DESC
        LIMIT 200
      ) k
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.panel_sin_terminar() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.panel_sin_terminar() TO authenticated;

-- ── La compra pública: suma servicio_id a cada línea (lo demás, igual que en la 146) ──
CREATE OR REPLACE FUNCTION public.tienda_pedido(p_id bigint, p_token text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT jsonb_build_object(
    'id', o.id,
    'numero', o.order_number,
    'estado', o.status,
    'creado_en', o.created_at,
    'pagado_en', o.pagado_en,
    'entregado_en', o.entregado_en,
    'vence_en', CASE WHEN o.status = 'pendiente_pago' THEN public.tienda_vence_en(o.payment_method, o.created_at) END,
    'total', o.total,
    'subtotal', o.subtotal,
    'envio_costo', o.shipping_cost,
    'envio_demora_dias_min', o.envio_demora_dias_min,
    'envio_demora_dias_max', o.envio_demora_dias_max,
    'descuento', o.discount_amount,
    'medio_pago', o.payment_method,
    'seguimiento', o.tracking_number,
    'seguimiento_url', o.envio_seguimiento_url,
    'transporte', COALESCE(o.shipping_transport, CASE WHEN o.shipping_provider = 'zipnova' THEN NULL ELSE o.shipping_provider END),
    'envio_opcion', COALESCE(o.envio_detalle->>'opcion', 'domicilio'),
    'sucursal', o.envio_detalle->>'sucursal',
    'factura', o.factura_path IS NOT NULL,
    'comprador', jsonb_build_object('nombre', o.comprador_nombre, 'email', o.comprador_email),
    'direccion', o.direccion_envio,
    'cupon', (
      SELECT jsonb_build_object(
        'codigo', c.code,
        'tipo', c.discount_type,
        'valor', c.discount_value,
        'minimo', c.min_purchase,
        'tope', c.max_discount,
        'vence_en', c.expires_at,
        'activado', c.client_id IS NOT NULL
      )
      FROM public.coupons c
      WHERE c.origen_order_id = o.id
    ),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'producto_id', i.product_id,
        'servicio_id', i.servicio_id,
        'nombre', i.name,
        'sku', i.sku,
        'cantidad', i.quantity,
        'precio_final', i.precio_final,
        'slug', p.slug,
        'categoria_slug', c.slug,
        'imagen', p.image
      ) ORDER BY i.id)
      FROM public.order_items i
      LEFT JOIN public.products p ON p.id = i.product_id
      LEFT JOIN public.categories c ON c.id = p.category_id
      WHERE i.order_id = o.id
    ), '[]'::jsonb)
  )
  FROM public.orders o
  WHERE o.id = p_id AND o.token_acceso IS NOT NULL AND o.token_acceso = p_token;
$function$;

-- La usa la página de la compra, sin cuenta: la protege el token.
REVOKE ALL ON FUNCTION public.tienda_pedido(bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tienda_pedido(bigint, text) TO anon, authenticated, service_role;
