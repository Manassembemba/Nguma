-- ============================================================
-- Migration: Security Hardening for Reimbursements & OTP Reset
-- Date: 2026-12-01
-- ============================================================

BEGIN;

-- 1. Bloquer l'accès direct à la vue sensible v_remboursements
REVOKE ALL ON public.v_remboursements FROM PUBLIC, anon, authenticated;

-- 2. Restreindre verify_password_reset_otp_internal uniquement à service_role
REVOKE EXECUTE ON FUNCTION public.verify_password_reset_otp_internal(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_password_reset_otp_internal(TEXT, TEXT) TO service_role;

-- 3. Restreindre les RPC admin (en plus du contrôle is_admin() interne)
REVOKE EXECUTE ON FUNCTION public.get_reimbursement_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_reimbursement_overview() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.get_user_investment_breakdown(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_investment_breakdown(UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.execute_deposit_reimbursement(UUID, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.execute_deposit_reimbursement(UUID, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;

-- 4. Durcir fn_classifier_investissements (search_path + accès restreint)
ALTER FUNCTION public.fn_classifier_investissements() SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.fn_classifier_investissements() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_classifier_investissements() TO service_role;

COMMIT;
