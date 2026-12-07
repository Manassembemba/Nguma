import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton";
import { getSecuritySettings } from "@/services/securitySettingsService";
import { getAdminNavigationResult } from "@/services/navigationService";
import { AlertTriangle, ShieldCheck, LogOut, Loader2 } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { useToast } from "@/components/ui/use-toast";

interface AdminRouteProps {
  children: React.ReactNode;
}

const AdminRoute = ({ children }: AdminRouteProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [mfaCode, setMfaCode] = useState("");
  const [isVerifyingMfa, setIsVerifyingMfa] = useState(false);

  // Get security settings
  const { data: securitySettings, isLoading: isLoadingSettings } = useQuery({
    queryKey: ["securitySettings"],
    queryFn: getSecuritySettings,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });

  // Get user role
  const { data: userRole, isLoading: isLoadingRole } = useQuery({
    queryKey: ["userRole"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;

      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id);

      if (error || !data || data.length === 0) return null;

      const roles = data.map(r => r.role);
      return roles.includes('admin') ? 'admin' : roles[0];
    },
  });

  // Check if admin has 2FA enabled AND whether current session is aal2
  const { data: mfaStatus, isLoading: isLoading2FA, error: mfaError } = useQuery({
    queryKey: ["adminMfaStatus"],
    queryFn: async () => {
      if (userRole !== 'admin') {
        return { has2FA: true, isAal2: true, factorId: null as string | null };
      }

      const [{ data: factorsData, error: factorsErr }, { data: aalData, error: aalErr }] = await Promise.all([
        supabase.auth.mfa.listFactors(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);

      if (factorsErr) throw factorsErr;
      if (aalErr) throw aalErr;

      const verifiedTotp = factorsData?.totp?.find(f => f.status === 'verified');
      return {
        has2FA: Boolean(verifiedTotp),
        isAal2: aalData?.currentLevel === 'aal2',
        factorId: verifiedTotp?.id ?? null,
      };
    },
    enabled: userRole === 'admin',
    retry: 2,
    staleTime: 30 * 1000,
  });

  const handleVerifyAal2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaStatus?.factorId || mfaCode.trim().length !== 6) {
      toast({
        variant: "destructive",
        title: "Code invalide",
        description: "Veuillez saisir le code à 6 chiffres de Google Authenticator.",
      });
      return;
    }

    setIsVerifyingMfa(true);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: mfaStatus.factorId,
        code: mfaCode.trim(),
      });

      if (error) throw error;

      toast({
        title: "Identité vérifiée",
        description: "Session administrateur sécurisée (2FA validée).",
      });
      setMfaCode("");
      await queryClient.invalidateQueries({ queryKey: ["adminMfaStatus"] });
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Échec de vérification 2FA",
        description: error?.message || "Code incorrect ou expiré.",
      });
    } finally {
      setIsVerifyingMfa(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    navigate("/auth", { replace: true });
  };

  const isLoading = isLoadingSettings || isLoadingRole || isLoading2FA;

  // Show loading state
  if (isLoading) {
    return (
      <div className="p-8 space-y-4">
        <Skeleton className="h-10 w-1/3" />
        <Skeleton className="h-8 w-1/2" />
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    );
  }

  // Handle MFA check errors
  if (mfaError && userRole === 'admin') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="max-w-md w-full bg-card rounded-2xl shadow-2xl border-2 border-destructive/50 p-8 text-center space-y-6">
          <div className="mx-auto w-20 h-20 bg-destructive/10 rounded-full flex items-center justify-center">
            <AlertTriangle className="w-12 h-12 text-destructive" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-bold text-destructive">Erreur de sécurité</h1>
            <p className="text-muted-foreground">
              Impossible de vérifier votre authentification à deux facteurs.
            </p>
          </div>
          <div className="pt-4 space-y-2">
            <Button
              variant="default"
              className="w-full"
              onClick={() => window.location.reload()}
            >
              Réessayer
            </Button>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => window.location.href = '/dashboard'}
            >
              Retour au dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Get navigation result from centralized service
  const navigationResult = getAdminNavigationResult(
    userRole,
    mfaStatus?.has2FA ?? null,
    securitySettings?.twoFactorMandatoryForAdmins ?? false,
    location.pathname
  );

  // Redirect if not admin
  if (navigationResult.blocked && navigationResult.blockReason === 'insufficient_role') {
    return <Navigate to="/dashboard" replace />;
  }

  // Redirect to 2FA setup if required
  if (navigationResult.blocked && navigationResult.blockReason === 'mfa_required') {
    return <Navigate to="/setup-2fa" replace />;
  }

  // Enforce aal2 (Google Authenticator) for any admin who has 2FA configured (including Google OAuth logins)
  if (userRole === 'admin' && mfaStatus?.has2FA && !mfaStatus.isAal2) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="max-w-md w-full bg-card rounded-2xl shadow-2xl border p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="mx-auto w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center">
              <ShieldCheck className="w-9 h-9 text-primary" />
            </div>
            <h1 className="text-2xl font-bold">Vérification 2FA requise</h1>
            <p className="text-sm text-muted-foreground">
              Pour protéger les retraits en attente et l'historique, validez votre code Google Authenticator.
            </p>
          </div>

          <form onSubmit={handleVerifyAal2} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="admin-2fa-code">Code à 6 chiffres (Google Authenticator)</Label>
              <Input
                id="admin-2fa-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ""))}
                className="text-center text-2xl tracking-[0.5em] font-mono"
                autoFocus
              />
            </div>

            <Button type="submit" className="w-full" disabled={isVerifyingMfa || mfaCode.length !== 6}>
              {isVerifyingMfa ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Vérification...</>
              ) : (
                "Valider et accéder à l'administration"
              )}
            </Button>
          </form>

          <Button variant="ghost" className="w-full text-muted-foreground" onClick={handleSignOut}>
            <LogOut className="mr-2 h-4 w-4" />
            Se déconnecter
          </Button>
        </div>
      </div>
    );
  }

  // All checks passed - render children
  return children;
};

export default AdminRoute;
