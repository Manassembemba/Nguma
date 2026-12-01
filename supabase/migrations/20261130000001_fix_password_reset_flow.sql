-- ============================================================
-- Migration: Fix password reset OTP flow
-- Date: 2026-11-30
-- ============================================================

-- ============================================================
-- FIX 1: verify_password_reset_otp_internal
-- Problème: email non normalisé (casse) → OTP jamais trouvé si
--           l'utilisateur avait une majuscule dans son email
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
    WHERE LOWER(email) = LOWER(TRIM(p_email))   -- ← normalisé comme à l'insertion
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

-- Revoke public access, grant only to service role / internal use
REVOKE EXECUTE ON FUNCTION public.verify_password_reset_otp_internal(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_password_reset_otp_internal(TEXT, TEXT) TO service_role;

-- ============================================================
-- FIX 2: Vérifier/créer le cron pour process-notification-queue
-- Ce cron déclenche l'Edge Function toutes les 2 minutes
-- Remplacer <CRON_SECRET> et <PROJECT_REF> par vos valeurs réelles
-- depuis le dashboard Supabase → Settings → Edge Functions
-- ============================================================

-- Activer l'extension pg_cron si pas déjà fait (généralement déjà activée)
-- CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Vérifier si le cron existe déjà :
-- SELECT * FROM cron.job WHERE jobname = 'process-notification-queue';

-- Si absent, l'ajouter (via Supabase Dashboard → Database → Cron Jobs) :
-- Nom du job  : process-notification-queue
-- Schedule    : */2 * * * *   (toutes les 2 minutes)
-- Command     : (HTTP call via pg_net — voir ci-dessous)

-- Alternative via pg_net (si disponible) :
/*
SELECT cron.schedule(
  'process-notification-queue',
  '* * * * *',   -- chaque minute
  $$
  SELECT net.http_post(
    url := 'https://kaqxoavnoabcnszzmwye.supabase.co/functions/v1/process-notification-queue',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <CRON_SECRET>'
    ),
    body := '{}'::jsonb
  );
  $$
);
*/

-- NOTE: Le plus simple est de configurer ce cron depuis le Supabase Dashboard :
-- Dashboard → Edge Functions → process-notification-queue → "Add Cron Trigger"
-- Schedule: "Every 1 minute" ou "*/2 * * * *"
-- Authorization header: Bearer <valeur de CRON_SECRET dans vos secrets>
