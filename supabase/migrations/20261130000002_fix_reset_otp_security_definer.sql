-- ============================================================
-- Migration: Fix request_password_reset_otp SECURITY DEFINER
-- Problème: RPC appelé par anon → RLS bloque SELECT sur profiles → HTTP 400
-- Fix: SECURITY DEFINER + search_path explicite
-- Date: 2026-11-30
-- ============================================================

-- Supprimer l'ancienne version si elle existe avec une mauvaise signature
DROP FUNCTION IF EXISTS public.request_password_reset_otp(TEXT);

CREATE OR REPLACE FUNCTION public.request_password_reset_otp(p_email TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER                   -- ← s'exécute en tant que propriétaire (postgres), bypass RLS
SET search_path = public           -- ← évite les injections de schema
AS $$
DECLARE
    v_otp_code        TEXT;
    v_user_uuid       UUID;
    v_first_name      TEXT;
    v_last_name       TEXT;
    v_recent_requests INTEGER;
BEGIN
    -- Vérifier si l'utilisateur existe (insensible à la casse)
    SELECT id, first_name, last_name
    INTO v_user_uuid, v_first_name, v_last_name
    FROM public.profiles
    WHERE LOWER(email) = LOWER(TRIM(p_email))
    LIMIT 1;

    -- Si l'email n'existe pas, répondre quand même "succès" (anti-énumération)
    IF v_user_uuid IS NULL THEN
        RETURN jsonb_build_object(
            'success', true,
            'message', 'Si cet email correspond à un compte, un code a été envoyé.'
        );
    END IF;

    -- Rate limiting : max 3 demandes par 15 minutes
    SELECT COUNT(*)
    INTO v_recent_requests
    FROM public.password_reset_otps
    WHERE LOWER(email) = LOWER(TRIM(p_email))
      AND created_at > now() - INTERVAL '15 minutes';

    IF v_recent_requests >= 3 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Trop de demandes. Veuillez patienter 15 minutes avant de réessayer.'
        );
    END IF;

    -- Générer un code OTP à 6 chiffres
    v_otp_code := LPAD(FLOOR(RANDOM() * 1000000)::TEXT, 6, '0');

    -- Stocker l'OTP (email normalisé en minuscules)
    INSERT INTO public.password_reset_otps (email, otp_code, expires_at)
    VALUES (LOWER(TRIM(p_email)), v_otp_code, now() + INTERVAL '15 minutes');

    -- Ajouter à la queue de notifications pour envoi email via Resend
    INSERT INTO public.notifications_queue (
        template_id,
        recipient_user_id,
        recipient_email,
        notification_params
    )
    VALUES (
        'password_reset_otp',
        v_user_uuid,
        LOWER(TRIM(p_email)),
        jsonb_build_object(
            'name', TRIM(COALESCE(v_first_name, '') || ' ' || COALESCE(v_last_name, '')),
            'otp_code', v_otp_code
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'message', 'Code de vérification envoyé par email.'
    );
END;
$$;

-- Autoriser les utilisateurs anonymes à appeler cette fonction (nécessaire pour "mot de passe oublié")
GRANT EXECUTE ON FUNCTION public.request_password_reset_otp(TEXT) TO anon;
GRANT EXECUTE ON FUNCTION public.request_password_reset_otp(TEXT) TO authenticated;

-- ============================================================
-- Fix 2: verify_password_reset_otp_internal — email insensible à la casse
-- ============================================================
CREATE OR REPLACE FUNCTION public.verify_password_reset_otp_internal(
    p_email TEXT,
    p_code  TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_record_id UUID;
BEGIN
    SELECT id INTO v_record_id
    FROM public.password_reset_otps
    WHERE LOWER(email) = LOWER(TRIM(p_email))   -- insensible à la casse
      AND otp_code = p_code
      AND used = FALSE
      AND expires_at > now()
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_record_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Code invalide ou expiré.');
    END IF;

    -- Marquer comme utilisé
    UPDATE public.password_reset_otps
    SET used = TRUE
    WHERE id = v_record_id;

    RETURN jsonb_build_object('success', true);
END;
$$;

-- Cette fonction n'est appelée que par l'Edge Function (service_role) — pas par anon
REVOKE EXECUTE ON FUNCTION public.verify_password_reset_otp_internal(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_password_reset_otp_internal(TEXT, TEXT) TO service_role;
