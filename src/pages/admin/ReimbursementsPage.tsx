import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  executeDepositReimbursement,
  getReimbursementOverview,
  getUserInvestmentBreakdown,
  ReimbursementOverviewItem,
} from "@/services/reimbursementService";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { exportToPdf, formatCurrency } from "@/lib/utils";
import { format } from "date-fns";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  DollarSign,
  Download,
  Eye,
  FileText,
  HandCoins,
  Search,
  Wallet,
} from "lucide-react";

type StatusFilter = "all" | "to_reimburse" | "pending" | "excess" | "settled";

const PAYMENT_METHODS = [
  { value: "ecobank", label: "Ecobank" },
  { value: "equity_bank", label: "Equity Bank" },
  { value: "mpesa_rdc", label: "M-Pesa RDC" },
  { value: "orange_money_rdc", label: "Orange Money RDC" },
  { value: "usdt_trc20", label: "USDT TRC20" },
  { value: "binance_id", label: "Binance ID" },
  { value: "western_union", label: "Western Union" },
  { value: "moneygram", label: "MoneyGram" },
];

const ReimbursementsPage = () => {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedForDetails, setSelectedForDetails] = useState<ReimbursementOverviewItem | null>(null);
  const [selectedForPayout, setSelectedForPayout] = useState<ReimbursementOverviewItem | null>(null);

  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutMethod, setPayoutMethod] = useState("ecobank");
  const [payoutRef, setPayoutRef] = useState("");
  const [payoutNotes, setPayoutNotes] = useState("");

  const { data: items = [], isLoading } = useQuery({
    queryKey: ["reimbursementOverview"],
    queryFn: getReimbursementOverview,
  });

  const { data: breakdown = [], isLoading: isBreakdownLoading } = useQuery({
    queryKey: ["userInvestmentBreakdown", selectedForDetails?.user_id],
    queryFn: () => getUserInvestmentBreakdown(selectedForDetails!.user_id),
    enabled: !!selectedForDetails?.user_id,
  });

  const payoutMutation = useMutation({
    mutationFn: executeDepositReimbursement,
    onSuccess: (res) => {
      toast({
        title: "Remboursement enregistré",
        description: `${formatCurrency(res.amount || 0)} enregistré. Reste dû : ${formatCurrency(res.remaining_due || 0)}.`,
      });
      queryClient.invalidateQueries({ queryKey: ["reimbursementOverview"] });
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      setSelectedForPayout(null);
      setPayoutAmount("");
      setPayoutRef("");
      setPayoutNotes("");
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "Erreur", description: err.message });
    },
  });

  const totals = useMemo(() => {
    return items.reduce(
      (acc, r) => {
        acc.capital += r.capital_remboursable;
        acc.repaid += r.deja_rembourse;
        acc.due += r.montant_du;
        acc.pending += r.retraits_en_attente;
        if (r.retraits_en_attente > r.montant_du) acc.excessCount += 1;
        return acc;
      },
      { capital: 0, repaid: 0, due: 0, pending: 0, excessCount: 0 }
    );
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((r) => {
      const matchesSearch =
        !q ||
        r.nom_complet.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        (r.phone || "").toLowerCase().includes(q);

      if (!matchesSearch) return false;

      if (statusFilter === "settled") return r.capital_rembourse;
      if (statusFilter === "excess") return !r.capital_rembourse && r.retraits_en_attente > r.montant_du;
      if (statusFilter === "pending") return !r.capital_rembourse && r.retraits_en_attente > 0;
      if (statusFilter === "to_reimburse") return !r.capital_rembourse;
      return true;
    });
  }, [items, search, statusFilter]);

  const openPayoutModal = (item: ReimbursementOverviewItem) => {
    setSelectedForPayout(item);
    setPayoutAmount(item.montant_du.toFixed(2));
    setPayoutMethod("ecobank");
    setPayoutRef("");
    setPayoutNotes("");
  };

  const handleConfirmPayout = () => {
    if (!selectedForPayout) return;
    const amountNum = Number(payoutAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      toast({ variant: "destructive", title: "Montant invalide", description: "Entrez un montant supérieur à 0." });
      return;
    }
    if (amountNum > selectedForPayout.montant_du) {
      toast({
        variant: "destructive",
        title: "Plafond dépassé",
        description: `Le montant maximal remboursable est de ${formatCurrency(selectedForPayout.montant_du)}.`,
      });
      return;
    }
    payoutMutation.mutate({
      userId: selectedForPayout.user_id,
      amount: amountNum,
      method: payoutMethod,
      paymentReference: payoutRef,
      notes: payoutNotes,
    });
  };

  const handleExportCsv = () => {
    const headers = [
      "Nom",
      "Email",
      "Telephone",
      "Depots Reels (USD)",
      "Investi depuis Depots (USD)",
      "Reinvesti depuis Profits (USD)",
      "Deja Rembourse (USD)",
      "Reste Du (USD)",
      "Retraits en Attente (USD)",
      "Solde Apres Attente (USD)",
    ];
    const csvRows = [
      headers.join(";"),
      ...filteredItems.map((r) =>
        [
          `"${r.nom_complet}"`,
          r.email,
          r.phone || "",
          r.capital_remboursable.toFixed(2),
          r.investi_depuis_depots.toFixed(2),
          r.reinvesti_depuis_profits.toFixed(2),
          r.deja_rembourse.toFixed(2),
          r.montant_du.toFixed(2),
          r.retraits_en_attente.toFixed(2),
          r.solde_apres_traitement.toFixed(2),
        ].join(";")
      ),
    ];
    const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `remboursements_nguma_${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const getStatusText = (item: ReimbursementOverviewItem) => {
    if (item.capital_rembourse) return "Soldé";
    if (item.retraits_en_attente > item.montant_du) {
      return `Dépôt couvert (+${formatCurrency(item.retraits_en_attente - item.montant_du)} profits)`;
    }
    if (item.retraits_en_attente > 0) return "En attente";
    return "À rembourser";
  };

  const handleExportPdf = () => {
    const filteredTotals = filteredItems.reduce(
      (acc, r) => {
        acc.capital += r.capital_remboursable;
        acc.repaid += r.deja_rembourse;
        acc.due += r.montant_du;
        acc.pending += r.retraits_en_attente;
        return acc;
      },
      { capital: 0, repaid: 0, due: 0, pending: 0 }
    );

    const rows = filteredItems.map((r) => ({
      nom: r.nom_complet,
      email: r.email,
      depots: formatCurrency(r.capital_remboursable),
      investi_depots: formatCurrency(r.investi_depuis_depots),
      reinvesti_profits: formatCurrency(r.reinvesti_depuis_profits),
      rembourse: formatCurrency(r.deja_rembourse),
      reste_du: formatCurrency(r.montant_du),
      en_attente: formatCurrency(r.retraits_en_attente),
      statut: getStatusText(r),
    }));

    const filterLabel =
      statusFilter === "all" && !search
        ? "Tous les investisseurs"
        : `Filtre: ${statusFilter}${search ? ` | Recherche: "${search}"` : ""}`;

    exportToPdf(
      rows,
      {
        nom: "Investisseur",
        email: "Email",
        depots: "Dépôts Réels",
        investi_depots: "Investi (Dépôts)",
        reinvesti_profits: "Réinv. (Profits)",
        rembourse: "Déjà Remb.",
        reste_du: "Reste Dû",
        en_attente: "En Attente",
        statut: "Statut",
      },
      `remboursements_nguma_${format(new Date(), "yyyy-MM-dd")}`,
      "État des Remboursements (Capital Déposé)",
      {
        depots: { halign: "right" },
        investi_depots: { halign: "right" },
        reinvesti_profits: { halign: "right" },
        rembourse: { halign: "right" },
        reste_du: { halign: "right" },
        en_attente: { halign: "right" },
      },
      [
        { label: "Dépôts Réels", value: formatCurrency(filteredTotals.capital) },
        { label: "Déjà Remboursé", value: formatCurrency(filteredTotals.repaid) },
        { label: "Reste Dû Total", value: formatCurrency(filteredTotals.due) },
        { label: "Retraits en Attente", value: formatCurrency(filteredTotals.pending) },
      ],
      filterLabel
    );
  };

  const handleExportUserDetailsPdf = () => {
    if (!selectedForDetails || breakdown.length === 0) return;

    const categoryLabel: Record<string, string> = {
      investissement_depot: "100% Dépôt",
      mixte_depot_et_profit: "Mixte (Dépôt + Profit)",
      reinvestissement_profit: "100% Réinvestissement Profit",
      frais_assurance_mal_classe: "Frais d'assurance",
    };

    const rows = breakdown.map((b) => ({
      date: format(new Date(b.created_at), "dd/MM/yyyy HH:mm"),
      categorie: categoryLabel[b.categorie_reelle] || b.categorie_reelle,
      montant: formatCurrency(b.montant),
      part_depot: formatCurrency(b.part_depot),
      part_profit: formatCurrency(b.part_profit),
    }));

    exportToPdf(
      rows,
      {
        date: "Date",
        categorie: "Classification Réelle",
        montant: "Montant Total",
        part_depot: "Part Dépôt",
        part_profit: "Part Profit",
      },
      `ventilation_${selectedForDetails.nom_complet.replace(/\s+/g, "_").toLowerCase()}_${format(new Date(), "yyyy-MM-dd")}`,
      `Ventilation Contrats — ${selectedForDetails.nom_complet}`,
      {
        montant: { halign: "right" },
        part_depot: { halign: "right" },
        part_profit: { halign: "right" },
      },
      [
        { label: "Dépôts Réels", value: formatCurrency(selectedForDetails.capital_remboursable) },
        { label: "Déjà Remboursé", value: formatCurrency(selectedForDetails.deja_rembourse) },
        { label: "Reste Dû", value: formatCurrency(selectedForDetails.montant_du) },
        { label: "En Attente", value: formatCurrency(selectedForDetails.retraits_en_attente) },
      ],
      selectedForDetails.email
    );
  };

  const renderStatusBadge = (item: ReimbursementOverviewItem) => {
    if (item.capital_rembourse) {
      return (
        <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
          <CheckCircle2 className="w-3 h-3 mr-1" /> Soldé
        </Badge>
      );
    }
    if (item.retraits_en_attente > item.montant_du) {
      const partProfits = item.retraits_en_attente - item.montant_du;
      return (
        <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">
          Dépôt couvert (+{formatCurrency(partProfits)} profits)
        </Badge>
      );
    }
    if (item.retraits_en_attente > 0) {
      return (
        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
          <Clock className="w-3 h-3 mr-1" /> En attente
        </Badge>
      );
    }
    return <Badge variant="outline">À rembourser</Badge>;
  };

  return (
    <div className="p-6 md:p-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold mb-1">Gestion des Remboursements</h1>
          <p className="text-muted-foreground">
            Calcul basé uniquement sur le capital déposé (hors réinvestissements issus des profits générés)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={handleExportCsv} disabled={isLoading || filteredItems.length === 0}>
            <Download className="w-4 h-4 mr-2" />
            Exporter CSV
          </Button>
          <Button onClick={handleExportPdf} disabled={isLoading || filteredItems.length === 0}>
            <FileText className="w-4 h-4 mr-2" />
            Exporter PDF
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-[110px] rounded-lg" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-4">
          <Card>
            <CardContent className="p-6">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-muted-foreground">Dépôts Réels Remboursables</span>
                <Wallet className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="text-2xl font-bold">{formatCurrency(totals.capital)}</div>
              <p className="text-xs text-muted-foreground mt-1">{items.length} investisseurs avec dépôt</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-6">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-muted-foreground">Déjà Remboursé</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-bold text-emerald-600">{formatCurrency(totals.repaid)}</div>
              <p className="text-xs text-muted-foreground mt-1">Retraits & remboursements validés</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-6">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-muted-foreground">Reste Total à Rembourser</span>
                <DollarSign className="h-4 w-4 text-primary" />
              </div>
              <div className="text-2xl font-bold text-primary">{formatCurrency(totals.due)}</div>
              <p className="text-xs text-muted-foreground mt-1">Plafond maximal cumulé</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-6">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-muted-foreground">Retraits en Attente</span>
                <AlertTriangle className="h-4 w-4 text-amber-600" />
              </div>
              <div className="text-2xl font-bold text-amber-600">{formatCurrency(totals.pending)}</div>
              <p className="text-xs text-muted-foreground mt-1">
                {totals.excessCount > 0
                  ? `${totals.excessCount} compte(s) incluant une part de profits`
                  : "Uniquement sur capital déposé"}
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Suivi par Investisseur</CardTitle>
          <CardDescription>
            Les montants réinvestis à partir des profits sont séparés et exclus du capital remboursable.
          </CardDescription>
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Rechercher par nom, email ou téléphone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
              <SelectTrigger className="w-full sm:w-[220px]">
                <SelectValue placeholder="Filtrer par statut" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous ({items.length})</SelectItem>
                <SelectItem value="to_reimburse">À rembourser</SelectItem>
                <SelectItem value="pending">Avec retraits en attente</SelectItem>
                <SelectItem value="excess">Dépôts + profits en attente</SelectItem>
                <SelectItem value="settled">Soldés (✅)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          <div className="border rounded-lg overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Investisseur</TableHead>
                  <TableHead className="text-right">Dépôts Réels</TableHead>
                  <TableHead className="text-right">Investi (Dépôts)</TableHead>
                  <TableHead className="text-right">Réinvesti (Profits)</TableHead>
                  <TableHead className="text-right">Déjà Retiré</TableHead>
                  <TableHead className="text-right">Reste Dû</TableHead>
                  <TableHead className="text-right">En Attente</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center py-8">
                      Chargement des données...
                    </TableCell>
                  </TableRow>
                ) : filteredItems.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                      Aucun investisseur trouvé.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredItems.map((item) => (
                    <TableRow key={item.user_id}>
                      <TableCell>
                        <div className="font-medium">{item.nom_complet || "Sans nom"}</div>
                        <div className="text-xs text-muted-foreground">{item.email}</div>
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(item.capital_remboursable)}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">
                        {formatCurrency(item.investi_depuis_depots)}
                      </TableCell>
                      <TableCell className="text-right text-amber-600">
                        {formatCurrency(item.reinvesti_depuis_profits)}
                      </TableCell>
                      <TableCell className="text-right text-emerald-600">
                        {formatCurrency(item.deja_rembourse)}
                      </TableCell>
                      <TableCell className="text-right font-bold text-primary">
                        {formatCurrency(item.montant_du)}
                      </TableCell>
                      <TableCell className="text-right">
                        {formatCurrency(item.retraits_en_attente)}
                      </TableCell>
                      <TableCell>{renderStatusBadge(item)}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedForDetails(item)}
                            title="Voir la ventilation dépôts vs profits"
                          >
                            <Eye className="w-3.5 h-3.5 mr-1" />
                            Détails
                          </Button>
                          <Button
                            size="sm"
                            disabled={item.capital_rembourse || item.montant_du <= 0}
                            onClick={() => openPayoutModal(item)}
                          >
                            <HandCoins className="w-3.5 h-3.5 mr-1" />
                            Rembourser
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Modal Détails Dépôts vs Réinvestissements */}
      <Dialog open={!!selectedForDetails} onOpenChange={(open) => !open && setSelectedForDetails(null)}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Ventilation Contrats — {selectedForDetails?.nom_complet}</DialogTitle>
            <DialogDescription>
              Origine réelle de chaque contrat créé (dépôts réels vs profits réinvestis)
            </DialogDescription>
          </DialogHeader>

          {isBreakdownLoading ? (
            <div className="py-6 text-center text-muted-foreground">Analyse chronologique en cours...</div>
          ) : (
            <div className="border rounded-lg overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Classification Réelle</TableHead>
                    <TableHead className="text-right">Montant Total</TableHead>
                    <TableHead className="text-right">Part Dépôt</TableHead>
                    <TableHead className="text-right">Part Profit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {breakdown.map((b) => (
                    <TableRow key={b.transaction_id}>
                      <TableCell className="text-xs whitespace-nowrap">
                        {format(new Date(b.created_at), "dd/MM/yyyy HH:mm")}
                      </TableCell>
                      <TableCell>
                        {b.categorie_reelle === "investissement_depot" && (
                          <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                            100% Dépôt
                          </Badge>
                        )}
                        {b.categorie_reelle === "mixte_depot_et_profit" && (
                          <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">
                            Mixte (Dépôt + Profit)
                          </Badge>
                        )}
                        {b.categorie_reelle === "reinvestissement_profit" && (
                          <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                            100% Réinvestissement Profit
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-medium">{formatCurrency(b.montant)}</TableCell>
                      <TableCell className="text-right text-emerald-700 font-medium">
                        {formatCurrency(b.part_depot)}
                      </TableCell>
                      <TableCell className="text-right text-amber-700">
                        {formatCurrency(b.part_profit)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={handleExportUserDetailsPdf}
              disabled={isBreakdownLoading || breakdown.length === 0}
            >
              <FileText className="w-4 h-4 mr-2" />
              Exporter PDF
            </Button>
            <Button variant="secondary" onClick={() => setSelectedForDetails(null)}>
              Fermer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Enregistrer un Remboursement */}
      <Dialog open={!!selectedForPayout} onOpenChange={(open) => !open && setSelectedForPayout(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enregistrer un Remboursement</DialogTitle>
            <DialogDescription>
              {selectedForPayout?.nom_complet} ({selectedForPayout?.email})
            </DialogDescription>
          </DialogHeader>

          {selectedForPayout && (
            <div className="space-y-4">
              <div className="rounded-lg bg-muted p-3 text-sm space-y-1">
                <div className="flex justify-between">
                  <span>Capital déposé remboursable :</span>
                  <span className="font-medium">{formatCurrency(selectedForPayout.capital_remboursable)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Déjà retiré / remboursé :</span>
                  <span className="font-medium">{formatCurrency(selectedForPayout.deja_rembourse)}</span>
                </div>
                <div className="flex justify-between border-t pt-1 font-bold text-primary">
                  <span>Plafond maximal encore dû :</span>
                  <span>{formatCurrency(selectedForPayout.montant_du)}</span>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="payout-amount">Montant à rembourser (USD)</Label>
                <Input
                  id="payout-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={selectedForPayout.montant_du}
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label>Méthode de paiement</Label>
                <Select value={payoutMethod} onValueChange={setPayoutMethod}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHODS.map((m) => (
                      <SelectItem key={m.value} value={m.value}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="payout-ref">Référence de paiement (optionnel)</Label>
                <Input
                  id="payout-ref"
                  placeholder="Ex: ID transaction banque ou Mobile Money"
                  value={payoutRef}
                  onChange={(e) => setPayoutRef(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="payout-notes">Note interne (optionnel)</Label>
                <Input
                  id="payout-notes"
                  placeholder="Ex: Remboursement tranche 1"
                  value={payoutNotes}
                  onChange={(e) => setPayoutNotes(e.target.value)}
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedForPayout(null)}>
              Annuler
            </Button>
            <Button onClick={handleConfirmPayout} disabled={payoutMutation.isPending}>
              {payoutMutation.isPending ? "Enregistrement..." : "Confirmer le remboursement"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ReimbursementsPage;
