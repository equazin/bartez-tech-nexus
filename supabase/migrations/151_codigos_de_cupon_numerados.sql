-- =============================================================================
-- 151 · Códigos de cupón numerados
-- Los cupones de compra dejan de tener un código al azar (TQ-XXXXXXXX) y pasan a ir numerados:
-- TQ-A0001, TQ-A0002 … TQ-A9999, después TQ-B0001, y así (sin I ni O, para no confundirlas con 1 y 0).
-- El número sale de una secuencia, así nunca se repite. Si un código ya existe (por ejemplo, uno cargado a mano
-- desde el panel), se saltea. Los cupones personales igual se activan solo con el email de la compra, así que
-- adivinar un número no sirve de nada.
-- Decisión de Nico del 2/12/2026: «TQ- algo alfanumérico, pero que sea siempre enumerado para futuros códigos».
-- =============================================================================

CREATE SEQUENCE IF NOT EXISTS public.cupones_numero START 1 MINVALUE 1;
REVOKE ALL ON SEQUENCE public.cupones_numero FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.cupones_numero TO service_role;

-- El siguiente código libre: serie de una letra y cuatro cifras.
CREATE OR REPLACE FUNCTION public.tienda_siguiente_codigo_de_cupon()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_letras text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_n      bigint;
  v_serie  int;
  v_codigo text;
BEGIN
  LOOP
    v_n := nextval('public.cupones_numero');
    v_serie := ((v_n - 1) / 9999)::int;
    IF v_serie >= length(v_letras) THEN
      RAISE EXCEPTION 'Se terminaron los códigos numerados de cupón (TQ-Z9999).';
    END IF;
    v_codigo := 'TQ-' || substr(v_letras, v_serie + 1, 1) || lpad((((v_n - 1) % 9999) + 1)::text, 4, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.coupons WHERE code = v_codigo);
  END LOOP;
  RETURN v_codigo;
END;
$function$;

REVOKE ALL ON FUNCTION public.tienda_siguiente_codigo_de_cupon() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tienda_siguiente_codigo_de_cupon() TO service_role;

-- El cupón para la próxima compra usa el código numerado. El resto queda igual que en la 137.
CREATE OR REPLACE FUNCTION public.tienda_emitir_cupon_de_compra(p_order_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $function$
DECLARE
  v_cfg      jsonb;
  v_email    text;
  v_origen   text;
  v_codigo   text;
  v_existe   public.coupons;
  v_valor    numeric;
  v_tipo     text;
  v_dias     int;
BEGIN
  SELECT valor INTO v_cfg FROM public.tienda_configuracion WHERE clave = 'cupon_segunda_compra';
  IF v_cfg IS NULL OR COALESCE((v_cfg->>'activo')::boolean, false) IS NOT TRUE THEN
    RETURN NULL;
  END IF;
  v_valor := COALESCE(NULLIF(v_cfg->>'valor', '')::numeric, 0);
  v_tipo  := COALESCE(v_cfg->>'tipo', 'percentage');
  IF v_valor <= 0 OR v_tipo NOT IN ('percentage', 'fixed') OR (v_tipo = 'percentage' AND v_valor > 90) THEN
    RETURN NULL;
  END IF;

  SELECT lower(comprador_email), origen INTO v_email, v_origen FROM public.orders WHERE id = p_order_id;
  IF v_email IS NULL OR v_origen IS DISTINCT FROM 'tienda' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_existe FROM public.coupons WHERE origen_order_id = p_order_id;
  IF FOUND THEN
    RETURN jsonb_build_object('codigo', v_existe.code, 'nuevo', false);
  END IF;

  -- Con "solo la primera compra", cada email recibe un único cupón de este tipo.
  IF COALESCE((v_cfg->>'solo_primera')::boolean, true)
     AND EXISTS (SELECT 1 FROM public.coupons WHERE email_destino = v_email AND origen_order_id IS NOT NULL) THEN
    RETURN NULL;
  END IF;

  v_codigo := public.tienda_siguiente_codigo_de_cupon();
  v_dias := GREATEST(LEAST(COALESCE(NULLIF(v_cfg->>'dias', '')::int, 60), 365), 1);

  INSERT INTO public.coupons (
    code, discount_type, discount_value, min_purchase, max_discount, max_uses, used_count, expires_at,
    client_id, is_active, origen_order_id, email_destino, categorias
  ) VALUES (
    v_codigo, v_tipo, v_valor,
    NULLIF(COALESCE(NULLIF(v_cfg->>'minimo', '')::numeric, 0), 0),
    NULLIF(v_cfg->>'tope', '')::numeric,
    1, 0, now() + make_interval(days => v_dias),
    NULL, true, p_order_id, v_email,
    NULLIF(ARRAY(SELECT x::bigint FROM jsonb_array_elements_text(COALESCE(v_cfg->'categorias', '[]'::jsonb)) AS x), '{}'::bigint[])
  );

  RETURN jsonb_build_object('codigo', v_codigo, 'nuevo', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.tienda_emitir_cupon_de_compra(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tienda_emitir_cupon_de_compra(bigint) TO service_role;
