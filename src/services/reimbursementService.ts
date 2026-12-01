import { supabase } from "@/integrations/supabase/client";

export interface ReimbursementOverviewItem {
  user_id: string;
  nom_complet: string;
  email: string;
  phone: string | null;
  capital_remboursable: number;
  deja_rembourse: number;
  montant_du: number;
  retraits_en_attente: number;
  solde_apres_traitement: number;
  capital_rembourse: boolean;
  couvert_par_attente: boolean;
  investi_depuis_depots: number;
  reinvesti_depuis_profits: number;
}

export interface UserInvestmentBreakdownItem {
  transaction_id: string;
  created_at: string;
  type_original: string;
  description: string | null;
  montant: number;
  categorie_reelle: "investissement_depot" | "reinvestissement_profit" | "mixte_depot_et_profit";
  part_depot: number;
  part_profit: number;
}

export interface ExecuteReimbursementParams {
  userId: string;
  amount: number;
  method: string;
  paymentReference?: string;
  notes?: string;
}

export interface ExecuteReimbursementResult {
  success: boolean;
  error?: string;
  transaction_id?: string;
  amount?: number;
  remaining_due?: number;
}

export const getReimbursementOverview = async (): Promise<ReimbursementOverviewItem[]> => {
  const { data, error } = await (supabase.rpc as any)("get_reimbursement_overview");
  if (error) throw new Error(error.message);

  return (data || []).map((row: any) => ({
    ...row,
    capital_remboursable: Number(row.capital_remboursable || 0),
    deja_rembourse: Number(row.deja_rembourse || 0),
    montant_du: Number(row.montant_du || 0),
    retraits_en_attente: Number(row.retraits_en_attente || 0),
    solde_apres_traitement: Number(row.solde_apres_traitement || 0),
    investi_depuis_depots: Number(row.investi_depuis_depots || 0),
    reinvesti_depuis_profits: Number(row.reinvesti_depuis_profits || 0),
  }));
};

export const getUserInvestmentBreakdown = async (
  userId: string
): Promise<UserInvestmentBreakdownItem[]> => {
  const { data, error } = await (supabase.rpc as any)("get_user_investment_breakdown", {
    _user_id: userId,
  });
  if (error) throw new Error(error.message);

  return (data || []).map((row: any) => ({
    ...row,
    montant: Number(row.montant || 0),
    part_depot: Number(row.part_depot || 0),
    part_profit: Number(row.part_profit || 0),
  }));
};

export const executeDepositReimbursement = async (
  params: ExecuteReimbursementParams
): Promise<ExecuteReimbursementResult> => {
  const { data, error } = await (supabase.rpc as any)("execute_deposit_reimbursement", {
    _user_id: params.userId,
    _amount: params.amount,
    _method: params.method,
    _payment_reference: params.paymentReference || null,
    _notes: params.notes || null,
  });
  if (error) throw new Error(error.message);

  const result = data as ExecuteReimbursementResult;
  if (!result?.success) {
    throw new Error(result?.error || "Erreur lors de l'enregistrement du remboursement.");
  }
  return result;
};
