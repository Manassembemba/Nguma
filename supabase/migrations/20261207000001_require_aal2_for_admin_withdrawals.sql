-- ============================================================
-- Migration: Require 2FA (aal2) for admin withdrawal operations
-- Also restores user email notifications on approve/reject
-- and enforces search_path = public + type = 'withdrawal'
-- Date: 2026-12-07
-- ============================================================

BEGIN;

-- 1. Helper: admin role + active 2FA session (aal2)
CREATE OR REPLACE FUNCTION public.is_admin_aal2()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_admin(auth.uid())
    AND COALESCE(auth.jwt()->>'aal', '') = 'aal2';
$$;

REVOKE EXECUTE ON FUNCTION public.is_admin_aal2() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin_aal2() TO authenticated;

-- 2. Protect pending withdrawals listing
CREATE OR REPLACE FUNCTION public.get_pending_withdrawals_with_profiles()
RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.is_admin_aal2() THEN
        RAISE EXCEPTION 'Accès refusé : authentification à deux facteurs (2FA) requise.';
    END IF;

    RETURN QUERY
    SELECT
        jsonb_build_object(
            'id', t.id,
            'user_id', t.user_id,
            'amount', t.amount,
            'currency', t.currency,
            'status', t.status,
            'method', t.method,
            'payment_reference', t.payment_reference,
            'payment_phone_number', t.payment_phone_number,
            'payment_details', t.metadata,
            'description', t.description,
            'created_at', t.created_at,
            'updated_at', t.updated_at,
            'profile', jsonb_build_object(
                'email', p.email,
                'full_name', trim(concat_ws(' ', p.first_name, p.post_nom, p.last_name)),
                'phone', p.phone
            )
        )
    FROM public.transactions t
    JOIN public.profiles p ON t.user_id = p.id
    WHERE t.type = 'withdrawal'
      AND t.status = 'pending'
    ORDER BY t.created_at ASC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_pending_withdrawals_with_profiles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_pending_withdrawals_with_profiles() TO authenticated;

-- 3. Protect approve_withdrawal with aal2 + type='withdrawal' + user email
CREATE OR REPLACE FUNCTION public.approve_withdrawal(
    p_admin_email text,
    p_proof_url text,
    transaction_id_to_approve uuid
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    transaction_data RECORD;
    profile_data RECORD;
    v_support_phone TEXT;
BEGIN
    IF NOT public.is_admin_aal2() THEN
        RETURN json_build_object('success', false, 'error', 'Accès refusé : validation 2FA (Google Authenticator) requise.');
    END IF;

    SELECT * INTO transaction_data
    FROM public.transactions
    WHERE id = transaction_id_to_approve
      AND type = 'withdrawal'
      AND status = 'pending';

    IF transaction_data IS NULL THEN
        RETURN json_build_object('success', false, 'error', 'Transaction introuvable ou déjà traitée.');
    END IF;

    UPDATE public.transactions
    SET status = 'completed',
        proof_url = p_proof_url,
        updated_at = now()
    WHERE id = transaction_id_to_approve;

    UPDATE public.wallets
    SET locked_balance = GREATEST(0, locked_balance - transaction_data.amount),
        updated_at = now()
    WHERE user_id = transaction_data.user_id;

    -- Email utilisateur avec preuve
    SELECT email, first_name, last_name INTO profile_data
    FROM public.profiles
    WHERE id = transaction_data.user_id;

    SELECT value INTO v_support_phone
    FROM public.settings
    WHERE key = 'support_whatsapp_number';

    IF profile_data.email IS NOT NULL THEN
        INSERT INTO public.notifications_queue (template_id, recipient_user_id, recipient_email, notification_params)
        VALUES (
            'withdrawal_approved_with_proof',
            transaction_data.user_id,
            profile_data.email,
            jsonb_build_object(
                'name', COALESCE(NULLIF(TRIM(COALESCE(profile_data.first_name, '') || ' ' || COALESCE(profile_data.last_name, '')), ''), 'Investisseur'),
                'amount', transaction_data.amount,
                'method', COALESCE(transaction_data.method, 'Virement'),
                'proof_url', p_proof_url,
                'date', to_char(now(), 'DD/MM/YYYY'),
                'support_phone', v_support_phone
            )
        );
    END IF;

    PERFORM public.log_admin_action_to_emails(
        'Approbation de Retrait (CRITIQUE)',
        transaction_data.user_id,
        transaction_data.amount,
        'Transfert effectué avec preuve',
        jsonb_build_object('transaction_id', transaction_id_to_approve, 'proof_url', p_proof_url)
    );

    RETURN json_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.approve_withdrawal(text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_withdrawal(text, text, uuid) TO authenticated;

-- 4. Protect reject_withdrawal with aal2 + type='withdrawal' + user email
CREATE OR REPLACE FUNCTION public.reject_withdrawal(
    transaction_id_to_reject uuid,
    reason text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    transaction_record RECORD;
    profile_data RECORD;
BEGIN
    IF NOT public.is_admin_aal2() THEN
        RETURN json_build_object('success', false, 'error', 'Accès refusé : validation 2FA (Google Authenticator) requise.');
    END IF;

    SELECT * INTO transaction_record
    FROM public.transactions
    WHERE id = transaction_id_to_reject
      AND type = 'withdrawal'
      AND status = 'pending';

    IF transaction_record IS NULL THEN
        RETURN json_build_object('success', false, 'error', 'Transaction introuvable ou déjà traitée.');
    END IF;

    UPDATE public.wallets
    SET locked_balance = GREATEST(0, locked_balance - transaction_record.amount),
        profit_balance = profit_balance + transaction_record.amount,
        updated_at = now()
    WHERE user_id = transaction_record.user_id;

    UPDATE public.transactions
    SET status = 'rejected',
        updated_at = now()
    WHERE id = transaction_id_to_reject;

    SELECT email, first_name, last_name INTO profile_data
    FROM public.profiles
    WHERE id = transaction_record.user_id;

    IF profile_data.email IS NOT NULL THEN
        INSERT INTO public.notifications_queue (template_id, recipient_user_id, recipient_email, notification_params)
        VALUES (
            'withdrawal_rejected',
            transaction_record.user_id,
            profile_data.email,
            jsonb_build_object(
                'name', COALESCE(NULLIF(TRIM(COALESCE(profile_data.first_name, '') || ' ' || COALESCE(profile_data.last_name, '')), ''), 'Investisseur'),
                'amount', transaction_record.amount,
                'reason', COALESCE(NULLIF(TRIM(reason), ''), 'Demande rejetée par l''administration')
            )
        );
    END IF;

    PERFORM public.log_admin_action_to_emails(
        'Rejet de Retrait',
        transaction_record.user_id,
        transaction_record.amount,
        reason,
        jsonb_build_object('transaction_id', transaction_id_to_reject)
    );

    RETURN json_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reject_withdrawal(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_withdrawal(uuid, text) TO authenticated;

COMMIT;
