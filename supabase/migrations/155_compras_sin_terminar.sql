-- =============================================================================
-- 155 · Compras y carritos sin terminar
-- Una compra que nadie paga vencía en silencio. Ahora puede llevar dos recordatorios por email: uno a la mitad del
-- plazo para pagar y otro al día siguiente de vencer, para armarla de nuevo. Quien lo pide en el checkout también
-- recibe uno si no llega a confirmar la compra.
--   · Nacen apagados. Se encienden desde el panel (Ventas › Sin terminar) y valen para lo que pase desde ese momento.
--   · Los crons de Vercel corren una vez por día: cada 15 minutos mira la base (pg_cron) y, solo si hay algo para
--     mandar, llama a la tienda (pg_net) con una clave que sirve una vez.
--   · pg_cron no viaja en la copia de la base: después de restaurar hay que volver a programar tienda-recordatorios.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pg_net;

-- ── El carrito de quien pidió que se lo recuerden ───────────────────────────
CREATE TABLE IF NOT EXISTS public.carritos_para_recordar (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token          text NOT NULL UNIQUE CHECK (token ~ '^[0-9a-f]{48}$'),
  email          text NOT NULL UNIQUE CHECK (email = lower(email) AND char_length(email) <= 320),
  nombre         text CHECK (char_length(nombre) <= 120),
  items          jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array'),
  servicios      jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(servicios) = 'array'),
  creado_en      timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  recordado_en   timestamptz
);

COMMENT ON TABLE public.carritos_para_recordar IS 'El carrito de quien marcó en el checkout que quiere un recordatorio. Uno por email; se borra al comprar, cuando lo pide o a los 30 días.';

ALTER TABLE public.carritos_para_recordar ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.carritos_para_recordar FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.carritos_para_recordar TO service_role;

-- ── Las claves de una sola vez con que la base llama a la tienda ────────────
CREATE TABLE IF NOT EXISTS public.tienda_llamadas (
  clave     text PRIMARY KEY DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  tarea     text NOT NULL,
  creada_en timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.tienda_llamadas IS 'Claves de un solo uso con que una tarea de la base se identifica ante la tienda. Valen cinco minutos.';

ALTER TABLE public.tienda_llamadas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tienda_llamadas FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.tienda_llamadas TO service_role;

CREATE OR REPLACE FUNCTION public.tienda_usar_llamada(p_clave text, p_tarea text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  DELETE FROM tienda_llamadas WHERE clave = p_clave AND tarea = p_tarea AND creada_en > now() - interval '5 minutes';
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.tienda_usar_llamada(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tienda_usar_llamada(text, text) TO service_role;

-- ── Qué recordatorios corresponde mandar ahora ──────────────────────────────
-- El encendido está en tienda_tareas (clave recordatorios) y no en tienda_configuracion, que recalcula los precios de
-- todo el catálogo con cada cambio. compras_desde y carritos_desde: desde cuándo está encendido cada uno; nulo, apagado.
COMMENT ON TABLE public.tienda_tareas IS 'Estado de las tareas automáticas: la última corrida (por ejemplo, andreani_seguimiento) o si están encendidas (recordatorios). La escribe el servidor o una función de la base; la lee el equipo desde el panel.';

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
      -- Si la misma persona hizo otra compra después, esta ya no se le recuerda.
      AND NOT EXISTS (
        SELECT 1 FROM orders otra
        WHERE otra.origen = 'tienda' AND otra.created_at > o.created_at AND lower(otra.comprador_email) = lower(o.comprador_email)
      )
      -- Un pago acreditado, o uno que el proveedor todavía está procesando (ya tiene su número), no se reclama.
      AND NOT EXISTS (
        SELECT 1 FROM pagos p
        WHERE p.order_id = o.id AND (p.estado = 'aprobado' OR (p.estado IN ('pendiente', 'vencido') AND p.id_externo IS NOT NULL))
      )
  )
  SELECT 'falta_pagar', c.id, NULL::uuid
  FROM compras c
  WHERE c.status = 'pendiente_pago'
    AND now() >= c.created_at + (c.vence_en - c.created_at) / 2
    AND c.vence_en > now() + interval '20 minutes'
    AND NOT EXISTS (SELECT 1 FROM avisos_al_comprador a WHERE a.order_id = c.id AND a.tipo = 'falta_pagar')
  UNION ALL
  SELECT 'vencida', c.id, NULL::uuid
  FROM compras c, momento m
  WHERE c.status = 'vencido'
    AND m.de_dia
    AND now() BETWEEN c.vence_en + interval '18 hours' AND c.vence_en + interval '48 hours'
    AND NOT EXISTS (SELECT 1 FROM avisos_al_comprador a WHERE a.order_id = c.id AND a.tipo = 'vencida')
  UNION ALL
  SELECT 'carrito', NULL::bigint, k.id
  FROM carritos_para_recordar k
  CROSS JOIN encendido e
  CROSS JOIN momento m
  WHERE m.de_dia
    AND k.actualizado_en >= e.carritos_desde
    AND now() BETWEEN k.actualizado_en + interval '2 hours' AND k.actualizado_en + interval '48 hours'
    AND (k.recordado_en IS NULL OR k.recordado_en < now() - interval '7 days')
    AND NOT EXISTS (
      SELECT 1 FROM orders o
      WHERE o.origen = 'tienda' AND lower(o.comprador_email) = k.email AND o.created_at > k.actualizado_en - interval '10 minutes'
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
  DELETE FROM carritos_para_recordar WHERE actualizado_en < now() - interval '30 days';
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

SELECT cron.schedule('tienda-recordatorios', '*/15 * * * *', 'SELECT public.recordatorios_correr()');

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
          (
            SELECT CASE
              WHEN p.estado = 'rechazado' THEN 'rechazado'
              WHEN p.estado = 'aprobado' OR p.id_externo IS NOT NULL THEN 'en_proceso'
              ELSE 'sin_intento'
            END
            FROM pagos p WHERE p.order_id = o.id ORDER BY p.id DESC LIMIT 1
          ) AS pago,
          (
            SELECT COALESCE(jsonb_agg(jsonb_build_object('tipo', a.tipo, 'enviado_en', a.enviado_en, 'confirmado_en', a.confirmado_en) ORDER BY a.enviado_en), '[]'::jsonb)
            FROM avisos_al_comprador a WHERE a.order_id = o.id AND a.tipo IN ('falta_pagar', 'vencida')
          ) AS recordatorios,
          EXISTS (
            SELECT 1 FROM orders otra
            WHERE otra.origen = 'tienda' AND otra.created_at > o.created_at AND otra.pagado_en IS NOT NULL
              AND lower(otra.comprador_email) = lower(o.comprador_email)
          ) AS compro_despues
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
            LEFT JOIN tienda_productos t ON t.id = (i->>'product_id')::bigint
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

CREATE OR REPLACE FUNCTION public.panel_encender_recordatorios(p_compras boolean, p_carritos boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_antes jsonb;
  v_ahora jsonb;
BEGIN
  IF lower(COALESCE(get_my_role(), '')) <> 'admin' THEN
    RAISE EXCEPTION 'Solo para administradores' USING ERRCODE = '42501';
  END IF;
  SELECT valor INTO v_antes FROM tienda_tareas WHERE clave = 'recordatorios';
  -- Al encender vale desde ahora: lo que quedó sin terminar antes no recibe un mail de golpe.
  v_ahora := jsonb_build_object(
    'compras_desde', CASE WHEN p_compras THEN COALESCE(v_antes->>'compras_desde', now()::text) END,
    'carritos_desde', CASE WHEN p_carritos THEN COALESCE(v_antes->>'carritos_desde', now()::text) END
  );
  INSERT INTO tienda_tareas (clave, valor, actualizado_en) VALUES ('recordatorios', v_ahora, now())
  ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, actualizado_en = EXCLUDED.actualizado_en;
  RETURN v_ahora;
END;
$$;

REVOKE ALL ON FUNCTION public.panel_encender_recordatorios(boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.panel_encender_recordatorios(boolean, boolean) TO authenticated;
