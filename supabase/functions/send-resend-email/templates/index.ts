import { EmailTemplate, TemplateHelpers } from './types.ts';

// Import transaction templates
import { depositApprovedTemplate, depositRejectedTemplate, depositPendingTemplate } from './categories/transactions/deposit.ts';
import { withdrawalApprovedTemplate, withdrawalRejectedTemplate, withdrawalPendingTemplate, withdrawalApprovedWithProofTemplate } from './categories/transactions/withdrawal.ts';
import { monthlyProfitTemplate, newInvestmentTemplate, contractEndedTemplate, reinvestmentConfirmedTemplate, contractExpiringSoonTemplate } from './categories/transactions/investments.ts';
import { profitTransferConfirmedTemplate, newProfitTransferAdminTemplate } from './categories/transactions/transfer.ts';

// Import security templates
import { securityAlertTemplate } from './categories/security/securityAlert.ts';
import { withdrawalOtpTemplate, passwordChangedTemplate, emailChangedOldAddressTemplate, emailChangedNewAddressTemplate, twoFactorSetupConfirmedTemplate, twoFactorDisabledConfirmedTemplate, passwordResetOtpTemplate } from './categories/security/auth.ts';
import { profileTemplates } from './categories/security/profiles.ts'; // ✅ Imported profile templates
import { profileUpdatedByUserTemplate } from './categories/security/profile-update.ts';
import { backupCodesGeneratedTemplate } from './categories/security/backup-codes.ts';

// Import admin templates
import {
  adminManualCreditTemplate,
  adminManualDebitTemplate,
  newDepositRequestTemplate,
  newWithdrawalRequestTemplate,
  accountSuspendedTemplate,
  accountReactivatedTemplate
} from './categories/admin/admin.ts';

import { adminActionLogTemplate } from './categories/admin/adminActionLog.ts';
import { adminBroadcastTemplate } from './categories/admin/broadcast.ts';

import { newContractAdminTemplate } from './categories/admin/newContractAdmin.ts';
import { newUserRegisteredAdminTemplate } from './categories/admin/newRegistrationAdmin.ts';
import { profitDistributionSummaryAdminTemplate } from './categories/admin/profitDistributionSummary.ts';
import { dailyPaymentForecastAdminTemplate } from './categories/admin/paymentForecast.ts';

// Import marketing & system templates
import {
  dormantFundsReminderTemplate,
  notificationPreferencesUpdatedTemplate,
  depositAvailabilityReminderTemplate,
  testMailTesterTemplate
} from './categories/marketing/marketing.ts';
import { welcomeNewUserTemplate } from './categories/marketing/welcome.ts';

import {
  supportRequestReceivedUserTemplate,
  newSupportRequestAdminTemplate
} from './categories/support/supportRequest.ts';
import {
  chatEscalationAdminTemplate,
  chatNewMessageAdminTemplate,
  chatNewMessageUserTemplate
} from './categories/support/chatSupport.ts';

// Import refund templates
import { refundTemplates } from './categories/transactions/refunds.ts';

import { kycApprovedTemplate, kycRejectedTemplate } from './categories/security/kyc.ts';

export const TEMPLATES: Record<string, EmailTemplate> = {
  // Transaction Templates
  deposit_approved: depositApprovedTemplate,
  deposit_rejected: depositRejectedTemplate,
  deposit_pending: depositPendingTemplate,
  withdrawal_approved: withdrawalApprovedTemplate,
  withdrawal_rejected: withdrawalRejectedTemplate,
  withdrawal_pending: withdrawalPendingTemplate,
  withdrawal_approved_with_proof: withdrawalApprovedWithProofTemplate,
  monthly_profit: monthlyProfitTemplate,
  new_investment: newInvestmentTemplate,
  reinvestment_confirmed: reinvestmentConfirmedTemplate,
  contract_ended: contractEndedTemplate,
  contract_expiring_soon: contractExpiringSoonTemplate,
  profit_transfer_confirmed: profitTransferConfirmedTemplate,

  // Security Templates
  security_alert: securityAlertTemplate,
  withdrawal_otp: withdrawalOtpTemplate,
  password_changed: passwordChangedTemplate,
  email_changed_old_address: emailChangedOldAddressTemplate,
  email_changed_new_address: emailChangedNewAddressTemplate,
  '2fa_setup_confirmed': twoFactorSetupConfirmedTemplate,
  '2fa_disabled_confirmed': twoFactorDisabledConfirmedTemplate,
  backup_codes_generated: backupCodesGeneratedTemplate,
  password_reset_otp: passwordResetOtpTemplate,
  kyc_approved: kycApprovedTemplate,
  kyc_rejected: kycRejectedTemplate,

  // Profile Templates
  profile_updated_by_admin: profileTemplates[0], // ✅ Added profile template
  profile_updated_by_user: profileUpdatedByUserTemplate,

  // Admin Templates
  // ...
  admin_manual_credit: adminManualCreditTemplate,
  admin_manual_debit: adminManualDebitTemplate,               // ⏳ READY (RPC function pending)
  new_deposit_request: newDepositRequestTemplate,
  new_withdrawal_request: newWithdrawalRequestTemplate,
  account_suspended: accountSuspendedTemplate,
  account_reactivated: accountReactivatedTemplate,
  admin_action_log: adminActionLogTemplate,
  admin_broadcast: adminBroadcastTemplate,

  new_contract_admin: newContractAdminTemplate,
               // ✅ NOUVEAU - Notification admin nouveau contrat
  new_profit_transfer_admin: newProfitTransferAdminTemplate,   // ✅ NOUVEAU - Notification admin capitalisation
  new_user_registered_admin: newUserRegisteredAdminTemplate,   // ✅ RÉACTIVÉ - Notification admin inscription
  profit_distribution_summary_admin: profitDistributionSummaryAdminTemplate, // ✅ NOUVEAU - Rapport admin profits
  daily_payment_forecast_admin: dailyPaymentForecastAdminTemplate, // ✅ NOUVEAU - Prévision quotidienne paiements

  // Marketing & System Templates
  welcome_new_user: welcomeNewUserTemplate,
  welcome: welcomeNewUserTemplate, // Alias
  dormant_funds_reminder: dormantFundsReminderTemplate,
  notification_preferences_updated: notificationPreferencesUpdatedTemplate, // ⏳ READY (not integrated in NotificationSettings.tsx yet)
  deposit_availability_reminder: depositAvailabilityReminderTemplate,
  test_mail_tester: testMailTesterTemplate,

  // Support Templates
  support_request_received_user: supportRequestReceivedUserTemplate,
  support_request_received: supportRequestReceivedUserTemplate, // Alias
  new_support_request_admin: newSupportRequestAdminTemplate,
  new_support_request: newSupportRequestAdminTemplate, // Alias
  chat_escalation_admin: chatEscalationAdminTemplate,
  chat_new_message_admin: chatNewMessageAdminTemplate,
  chat_new_message_user: chatNewMessageUserTemplate,

  // Refund Templates
  refund_requested: refundTemplates[0],
  new_refund_request: refundTemplates[1],
  refund_approved: refundTemplates[2],
  refund_rejected: refundTemplates[3],
  
  // Legacy / Common aliases
  monthly_profit_distributed: monthlyProfitTemplate,
  new_deposit: depositApprovedTemplate,
  deposit_confirmation: depositApprovedTemplate,
  new_withdrawal: withdrawalApprovedTemplate,
  withdrawal_confirmation: withdrawalApprovedTemplate,
};

export const validateTemplateParams = (
  templateId: string,
  params: any,
  helpers: TemplateHelpers // Added for consistency, though not strictly used here for validation logic itself
): string[] => {
  const template = TEMPLATES[templateId];
  if (!template) {
    throw new Error(`Template ${templateId} not found`);
  }

  const errors: string[] = [];
  template.requiredFields.forEach(field => {
    if (params[field] === undefined || params[field] === null) { // Check for undefined or null explicitly
      errors.push(`Missing required field: ${String(field)}`);
    }
  });

  return errors;
};

export const getTemplate = (templateId: string): EmailTemplate => {
  const template = TEMPLATES[templateId];
  if (!template) {
    throw new Error(`Template ${templateId} not found`);
  }
  return template;
};
