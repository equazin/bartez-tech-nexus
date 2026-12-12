-- =============================================================================
-- 158 · Opiniones de compras verificadas
-- Decisión de Nico del 11/12/2026: la tienda muestra opiniones, pero solo de compras verificadas.
--   · Se piden por mail 10 días después de entregada la compra, una sola vez por compra (la anotación en
--     avisos_al_comprador, única por compra y tipo, ya lo garantiza). El enlace del mail lleva un token que solo sirve
--     para opinar sobre esa compra: no muestra la compra ni sirve para nada más.
--   · Nada se publica solo: cada opinión entra para revisar y se publica cuando el panel la aprueba.
--   · Se publican también las negativas. Solo se sacan insultos, datos personales y enlaces (por eso ocultar pide motivo).
--   · Lo público nunca devuelve la compra, el email ni el número: solo la firma que eligió quien opinó y el mes de compra.
--   · Nace apagado. Se enciende desde el panel (Ventas › Opiniones) con la fila opiniones de tienda_tareas.
--   · Igual que los recordatorios (155): pg_cron mira la base cada hora y, solo si hay algo para mandar, llama a la tienda
--     (pg_net) con una clave que sirve una vez. pg_cron no viaja en la copia de la base: después de restaurar hay que
--     volver a programar tienda-opiniones.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pg_net;

-- ── Las opiniones ───────────────────────────────────────────────────────────
-- Una por compra sobre la tienda (product_id nulo) y una por compra y producto. El nombre del producto se copia de la
-- línea de la compra: es lo que la persona compró, aunque después el producto cambie de nombre.
CREATE TABLE IF NOT EXISTS public.opiniones (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id        bigint NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id      integer REFERENCES public.products(id) ON DELETE CASCADE,   -- NULL: opinión sobre la tienda
  producto_nombre text CHECK (char_length(producto_nombre) <= 300),          -- el nombre de la línea de la compra (order_items.name)
  estrellas       smallint NOT NULL CHECK (estrellas BETWEEN 1 AND 5),
  titulo          text CHECK (char_length(titulo) BETWEEN 1 AND 80),
  texto           text CHECK (char_length(texto) BETWEEN 1 AND 2000),
  firma           text NOT NULL CHECK (char_length(firma) BETWEEN 1 AND 60), -- "Martín G." o "Comprador de Teqo"
  con_nombre      boolean NOT NULL DEFAULT false,
  estado          text NOT NULL DEFAULT 'para_revisar' CHECK (estado IN ('para_revisar', 'publicada', 'oculta')),
  motivo          text CHECK (motivo IN ('insultos', 'datos_personales', 'enlaces', 'otro')),
  respuesta       text CHECK (char_length(respuesta) BETWEEN 1 AND 1000),
  respondida_en   timestamptz,
  editada_en      timestamptz,
  revisada_en     timestamptz,
  revisada_por    uuid,
  creada_en       timestamptz NOT NULL DEFAULT now(),
  -- Una opinión que no se publica siempre dice por qué: es lo que se le cuenta a quien la escribió.
  CONSTRAINT opiniones_oculta_con_motivo CHECK (estado <> 'oculta' OR motivo IS NOT NULL),
  -- La de la tienda no lleva título: el formulario no lo pide.
  CONSTRAINT opiniones_tienda_sin_titulo CHECK (product_id IS NOT NULL OR titulo IS NULL)
);

COMMENT ON TABLE public.opiniones IS 'Opiniones de compras verificadas: una por compra sobre la tienda y una por compra y producto. Entran para revisar y se publican cuando el panel las aprueba. La escribe el servidor; lo público las lee por las funciones tienda_opiniones_*.';

CREATE UNIQUE INDEX IF NOT EXISTS opiniones_una_de_la_tienda ON public.opiniones (order_id) WHERE product_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS opiniones_una_por_producto ON public.opiniones (order_id, product_id) WHERE product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS opiniones_publicadas_del_producto ON public.opiniones (product_id, creada_en DESC) WHERE estado = 'publicada';
CREATE INDEX IF NOT EXISTS opiniones_por_estado ON public.opiniones (estado, creada_en DESC);
-- Lo que ya opinó una compra (el formulario) y el borrado en cascada desde orders.
CREATE INDEX IF NOT EXISTS opiniones_por_compra ON public.opiniones (order_id);

ALTER TABLE public.opiniones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opiniones FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.opiniones TO service_role;

-- ── El enlace del mail: un token por compra, solo sirve para opinar ─────────
CREATE TABLE IF NOT EXISTS public.opiniones_pedidas (
  order_id  bigint PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  token     text NOT NULL UNIQUE DEFAULT left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 48)
            CHECK (token ~ '^[0-9a-f]{48}$'),
  creado_en timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.opiniones_pedidas IS 'El token del enlace con que se pide la opinión de una compra. Lo genera la base, sale solo en ese mail y no sirve para ver la compra.';

ALTER TABLE public.opiniones_pedidas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opiniones_pedidas FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.opiniones_pedidas TO service_role;

-- ── Quien pidió no recibir más pedidos de opinión ───────────────────────────
-- Se guarda el hash del email (el mismo de los carritos, migración 156), nunca el email.
CREATE TABLE IF NOT EXISTS public.opiniones_frenadas (
  email_hash text PRIMARY KEY CHECK (email_hash ~ '^[0-9a-f]{64}$'),
  creado_en  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.opiniones_frenadas IS 'Emails (su hash, no el email) que pidieron no recibir más pedidos de opinión. Vale para todas sus compras.';

ALTER TABLE public.opiniones_frenadas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opiniones_frenadas FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.opiniones_frenadas TO service_role;

-- ── Por qué no pedirle la opinión a una compra. Nulo: se puede ──────────────
-- Una sola regla para la tarea automática, el envío del mail y el formulario. Se revisa en este orden y devuelve el
-- primer motivo. Una compra que no existe cuenta como no entregada (así nunca da nulo por no encontrarla).
CREATE OR REPLACE FUNCTION public.opinion_freno(p_order_id bigint)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
    -- Una compra reintegrada después de entregada (cuando ya tenía el enlace) no espera ninguna entrega.
    WHEN o.origen = 'tienda' AND o.status = 'reintegrado' AND o.entregado_en IS NOT NULL THEN 'reintegrada'
    WHEN o.id IS NULL OR o.origen <> 'tienda' OR o.status <> 'entregado' OR o.entregado_en IS NULL THEN 'no_entregada'
    WHEN COALESCE(btrim(o.comprador_email), '') = '' THEN 'sin_email'
    -- Una compra entregada y después devuelta conserva el estado entregado: el reintegro se ve en el pago.
    WHEN EXISTS (SELECT 1 FROM pagos p WHERE p.order_id = o.id AND p.estado = 'reintegrado') THEN 'reintegrada'
    WHEN EXISTS (SELECT 1 FROM arrepentimientos a WHERE a.order_id = o.id) THEN 'arrepentimiento'
    WHEN EXISTS (SELECT 1 FROM opiniones_frenadas f WHERE f.email_hash = carrito_hash_del_email(o.comprador_email)) THEN 'frenado'
  END
  FROM (SELECT p_order_id AS id) buscada
  LEFT JOIN orders o ON o.id = buscada.id;
$$;

REVOKE ALL ON FUNCTION public.opinion_freno(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.opinion_freno(bigint) TO service_role;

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
    AND opinion_freno(o.id) IS NULL
  ORDER BY o.entregado_en
  LIMIT 50;
$$;

REVOKE ALL ON FUNCTION public.opiniones_pendientes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.opiniones_pendientes() TO service_role;

-- ── La tarea: mira la base y, si hay algo, llama a la tienda ────────────────
-- La misma forma que recordatorios_correr (156): la tienda solo atiende la llamada si trae una clave de tienda_llamadas.
CREATE OR REPLACE FUNCTION public.opiniones_correr()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_clave text;
BEGIN
  DELETE FROM tienda_llamadas WHERE creada_en < now() - interval '1 hour';
  IF NOT EXISTS (SELECT 1 FROM opiniones_pendientes()) THEN
    RETURN false;
  END IF;
  INSERT INTO tienda_llamadas (tarea) VALUES ('opiniones') RETURNING clave INTO v_clave;
  PERFORM net.http_post(
    url := 'https://teqo.com.ar/api/tienda?modulo=opiniones&recurso=correr',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-teqo-llamada', v_clave),
    timeout_milliseconds := 60000
  );
  RETURN true;
END;
$$;

-- Solo la llama pg_cron (como postgres).
REVOKE ALL ON FUNCTION public.opiniones_correr() FROM PUBLIC, anon, authenticated;

-- Una vez por hora alcanza: el mail sale a los 10 días, unos minutos más no cambian nada.
-- Ojo con las restauraciones: el volcado de la base no trae las tareas de pg_cron, hay que volver a programar esta.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
DO $cron$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'tienda-opiniones';
  PERFORM cron.schedule('tienda-opiniones', '23 * * * *', 'SELECT public.opiniones_correr()');
END;
$cron$;

-- ── Dejar de recibir pedidos de opinión, desde el enlace del mail ───────────
-- Falso si el token no existe o la compra no tiene email; verdadero si quedó frenado (también si ya lo estaba).
CREATE OR REPLACE FUNCTION public.opinion_frenar(p_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_email text;
BEGIN
  SELECT o.comprador_email INTO v_email
  FROM opiniones_pedidas p
  JOIN orders o ON o.id = p.order_id
  WHERE p.token = p_token;
  IF COALESCE(btrim(v_email), '') = '' THEN
    RETURN false;
  END IF;
  -- El mismo hash que mira opinion_freno.
  INSERT INTO opiniones_frenadas (email_hash) VALUES (carrito_hash_del_email(v_email))
  ON CONFLICT (email_hash) DO NOTHING;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.opinion_frenar(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.opinion_frenar(text) TO service_role;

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

-- desde guarda desde cuándo está encendido (lo muestra el panel); nulo, apagado. No filtra compras: al encenderlo salen
-- también las entregadas hace 10 a 40 días (ver opiniones_pendientes). Encender de nuevo conserva la fecha de la primera vez.
CREATE OR REPLACE FUNCTION public.panel_encender_opiniones(p_encender boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_antes timestamptz;
  v_ahora jsonb;
BEGIN
  IF lower(COALESCE(get_my_role(), '')) <> 'admin' THEN
    RAISE EXCEPTION 'Solo para administradores' USING ERRCODE = '42501';
  END IF;
  SELECT (t.valor->>'desde')::timestamptz INTO v_antes FROM tienda_tareas t WHERE t.clave = 'opiniones';
  v_ahora := jsonb_build_object('desde', CASE WHEN p_encender THEN COALESCE(v_antes, now()) END);
  INSERT INTO tienda_tareas (clave, valor, actualizado_en) VALUES ('opiniones', v_ahora, now())
  ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, actualizado_en = EXCLUDED.actualizado_en;
  RETURN v_ahora;
END;
$$;

REVOKE ALL ON FUNCTION public.panel_encender_opiniones(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.panel_encender_opiniones(boolean) TO authenticated;

-- El contador del menú y del tablero. A quien no es del panel le da 0 sin error: lo pide el panel al cargar.
CREATE OR REPLACE FUNCTION public.panel_opiniones_para_revisar()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN lower(COALESCE(get_my_role(), '')) IN ('admin', 'vendedor', 'sales')
      THEN (SELECT count(*)::integer FROM opiniones op WHERE op.estado = 'para_revisar')
    ELSE 0
  END;
$$;

REVOKE ALL ON FUNCTION public.panel_opiniones_para_revisar() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.panel_opiniones_para_revisar() TO authenticated;

-- ── Lo público: se lee sin cuenta ───────────────────────────────────────────
-- Solo opiniones publicadas. Nunca devuelven la compra (ni su id, ni el número, ni el email): de la compra sale solo el
-- mes, para el "Compró en Teqo en noviembre de 2026", y en las de la tienda el nombre del primer producto comprado.
-- por_estrellas trae siempre las cinco claves, con 0 si no hay; promedio es nulo si no hay ninguna.

-- La ficha del producto: su resumen, el de la tienda y sus últimas 100 opiniones.
CREATE OR REPLACE FUNCTION public.tienda_opiniones_del_producto(p_producto integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object(
    'producto', (
      SELECT jsonb_build_object(
        'promedio', round(avg(op.estrellas)::numeric, 1),
        'cantidad', count(*),
        'por_estrellas', jsonb_build_object(
          '1', count(*) FILTER (WHERE op.estrellas = 1),
          '2', count(*) FILTER (WHERE op.estrellas = 2),
          '3', count(*) FILTER (WHERE op.estrellas = 3),
          '4', count(*) FILTER (WHERE op.estrellas = 4),
          '5', count(*) FILTER (WHERE op.estrellas = 5)
        )
      )
      FROM opiniones op
      WHERE op.estado = 'publicada' AND op.product_id = p_producto
    ),
    'tienda', (
      SELECT jsonb_build_object(
        'promedio', round(avg(op.estrellas)::numeric, 1),
        'cantidad', count(*)
      )
      FROM opiniones op
      WHERE op.estado = 'publicada' AND op.product_id IS NULL
    ),
    'opiniones', COALESCE((
      SELECT jsonb_agg(f.fila ORDER BY f.creada_en DESC, f.id DESC)
      FROM (
        SELECT
          op.id,
          op.creada_en,
          jsonb_build_object(
            'id', op.id,
            'estrellas', op.estrellas,
            'titulo', op.titulo,
            'texto', op.texto,
            'firma', op.firma,
            'comprado_en', to_char(o.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires', 'YYYY-MM'),
            'creada_en', op.creada_en,
            'respuesta', op.respuesta,
            'respondida_en', op.respondida_en,
            'editada', op.editada_en IS NOT NULL
          ) AS fila
        FROM opiniones op
        JOIN orders o ON o.id = op.order_id
        WHERE op.estado = 'publicada' AND op.product_id = p_producto
        ORDER BY op.creada_en DESC, op.id DESC
        LIMIT 100
      ) f
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.tienda_opiniones_del_producto(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tienda_opiniones_del_producto(integer) TO anon, authenticated, service_role;

-- Las opiniones sobre la tienda, de a páginas (p_limite de 1 a 50, p_desde desde 0), para el inicio y /opiniones.
CREATE OR REPLACE FUNCTION public.tienda_opiniones_de_la_tienda(p_limite integer DEFAULT 12, p_desde integer DEFAULT 0)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object(
    'tienda', (
      SELECT jsonb_build_object(
        'promedio', round(avg(op.estrellas)::numeric, 1),
        'cantidad', count(*),
        'por_estrellas', jsonb_build_object(
          '1', count(*) FILTER (WHERE op.estrellas = 1),
          '2', count(*) FILTER (WHERE op.estrellas = 2),
          '3', count(*) FILTER (WHERE op.estrellas = 3),
          '4', count(*) FILTER (WHERE op.estrellas = 4),
          '5', count(*) FILTER (WHERE op.estrellas = 5)
        )
      )
      FROM opiniones op
      WHERE op.estado = 'publicada' AND op.product_id IS NULL
    ),
    'opiniones', COALESCE((
      SELECT jsonb_agg(f.fila ORDER BY f.creada_en DESC, f.id DESC)
      FROM (
        SELECT
          op.id,
          op.creada_en,
          jsonb_build_object(
            'id', op.id,
            'estrellas', op.estrellas,
            'titulo', NULL::text,
            'texto', op.texto,
            'firma', op.firma,
            'comprado_en', to_char(o.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires', 'YYYY-MM'),
            'creada_en', op.creada_en,
            'respuesta', op.respuesta,
            'respondida_en', op.respondida_en,
            'editada', op.editada_en IS NOT NULL,
            -- El nombre de la línea de la compra (lo que figuraba al comprar), sin servicios.
            'compro', (
              SELECT i.name
              FROM order_items i
              WHERE i.order_id = op.order_id AND i.product_id IS NOT NULL
              ORDER BY i.id
              LIMIT 1
            )
          ) AS fila
        FROM opiniones op
        JOIN orders o ON o.id = op.order_id
        WHERE op.estado = 'publicada' AND op.product_id IS NULL
        ORDER BY op.creada_en DESC, op.id DESC
        LIMIT least(greatest(COALESCE(p_limite, 12), 1), 50)
        OFFSET greatest(COALESCE(p_desde, 0), 0)
      ) f
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.tienda_opiniones_de_la_tienda(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tienda_opiniones_de_la_tienda(integer, integer) TO anon, authenticated, service_role;

-- El promedio y la cantidad de cada producto con opiniones publicadas, para el JSON-LD que arma el prerender (que lee
-- con la clave pública).
CREATE OR REPLACE FUNCTION public.tienda_calificaciones()
RETURNS TABLE (producto_id integer, promedio numeric, cantidad integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT op.product_id, round(avg(op.estrellas)::numeric, 1), count(*)::integer
  FROM opiniones op
  WHERE op.estado = 'publicada' AND op.product_id IS NOT NULL
  GROUP BY op.product_id;
$$;

REVOKE ALL ON FUNCTION public.tienda_calificaciones() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tienda_calificaciones() TO anon, authenticated, service_role;
