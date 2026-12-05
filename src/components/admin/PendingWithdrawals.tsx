import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getPendingWithdrawals, approveWithdrawal, rejectWithdrawal, getTransactionMetadata } from "@/services/adminService";
import { uploadWithdrawalProof } from "@/services/withdrawalProofService";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { format } from "date-fns";
import { exportToPdf, formatCurrency } from "@/lib/utils";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Copy, MoreHorizontal, Eye, Upload, CheckCircle, Search, Download, FileText } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CreditUserDialog } from "./CreditUserDialog";
import { usePendingWithdrawalsRealtime } from "@/hooks/useRealtimeSync";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";

type ActionType = "approve" | "reject";
interface DialogState { isOpen: boolean; action?: ActionType; transactionId?: string; userName?: string; }
type SelectedUser = { id: string; email: string; };

export const PendingWithdrawals = () => {
    usePendingWithdrawalsRealtime();
    const { toast } = useToast();
    const queryClient = useQueryClient();

    const [dialogState, setDialogState] = useState<DialogState>({ isOpen: false });
    const [rejectionReason, setRejectionReason] = useState("");
    const [isCreditUserOpen, setIsCreditUserOpen] = useState(false);
    const [selectedUser, setSelectedUser] = useState<SelectedUser | null>(null);

    // Metadata state
    const [metadataCache, setMetadataCache] = useState<Record<string, any[]>>({});
    const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);
    const [selectedMetadata, setSelectedMetadata] = useState<any[]>([]);

    // Upload proof state
    const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
    const [selectedWithdrawal, setSelectedWithdrawal] = useState<any>(null);
    const [proofFile, setProofFile] = useState<File | null>(null);
    const [proofPreview, setProofPreview] = useState<string | null>(null);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [isUploading, setIsUploading] = useState(false);

    // Filter state
    const [search, setSearch] = useState("");
    const [methodFilter, setMethodFilter] = useState("all");

    const { data: withdrawals, isLoading } = useQuery({
        queryKey: ["pendingWithdrawals"],
        queryFn: getPendingWithdrawals,
    });

    const availableMethods = useMemo(() => {
        if (!withdrawals) return [];
        const set = new Set<string>();
        withdrawals.forEach((w: any) => {
            if (w.method) set.add(w.method);
        });
        return Array.from(set).sort();
    }, [withdrawals]);

    const filteredWithdrawals = useMemo(() => {
        if (!withdrawals) return [];
        const q = search.trim().toLowerCase();
        return withdrawals.filter((w: any) => {
            if (methodFilter !== "all" && w.method !== methodFilter) return false;
            if (!q) return true;
            const fullName = (w.profile?.full_name || "").toLowerCase();
            const email = (w.profile?.email || "").toLowerCase();
            const phone = (w.profile?.phone || "").toLowerCase();
            return fullName.includes(q) || email.includes(q) || phone.includes(q);
        });
    }, [withdrawals, search, methodFilter]);

    // Fetch metadata only for withdrawals that don't already have payment_details
    useEffect(() => {
        if (!withdrawals) return;
        withdrawals.forEach(async (w: any) => {
            const hasInlineDetails = w.payment_details && Object.keys(w.payment_details).length > 0;
            if (!hasInlineDetails && !metadataCache[w.id]) {
                const metadata = await getTransactionMetadata(w.id);
                setMetadataCache(prev => ({ ...prev, [w.id]: metadata }));
            }
        });
    }, [withdrawals]);

    const formatPaymentDetails = (metadata: any[]) => {
        if (!metadata || metadata.length === 0) return "Aucun détail";

        const findValue = (keyStart: string) => metadata.find(m => m.field_key.startsWith(keyStart))?.field_value;

        const recipientNumber = findValue('recipient_number');
        if (recipientNumber) return `📱 ${recipientNumber}`;

        const wallet = findValue('recipient_wallet');
        if (wallet) return `💰 ${wallet.substring(0, 8)}...`;

        const binanceId = findValue('recipient_binance_id');
        if (binanceId) return `🔶 ID: ${binanceId}`;

        const account = findValue('recipient_account');
        const name = findValue('recipient_account_name');
        if (account) return `🏦 ${account} (${name || '?'})`;

        const fullName = findValue('recipient_full_name');
        const country = findValue('recipient_country');
        if (fullName) return `✈️ ${fullName} (${country})`;

        return "Détails disponibles";
    };

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        if (!file.type.startsWith('image/')) {
            toast({ variant: "destructive", title: "Erreur", description: "Seules les images sont acceptées." });
            return;
        }

        if (file.size > 5 * 1024 * 1024) {
            toast({ variant: "destructive", title: "Erreur", description: "Fichier trop volumineux (max 5MB)." });
            return;
        }

        setProofFile(file);

        const reader = new FileReader();
        reader.onloadend = () => setProofPreview(reader.result as string);
        reader.readAsDataURL(file);
    };

    const approveMutation = useMutation({
        mutationFn: async ({ transactionId, proofUrl }: { transactionId: string; proofUrl: string }) => {
            return approveWithdrawal(transactionId, proofUrl);
        },
        onSuccess: () => {
            toast({ title: "Succès", description: "Retrait approuvé et preuve envoyée à l'utilisateur." });
            queryClient.invalidateQueries({ queryKey: ['pendingWithdrawals'] });
            queryClient.invalidateQueries({ queryKey: ['reimbursementOverview'] });
            queryClient.invalidateQueries({ queryKey: ['adminTransactions'] });
            queryClient.invalidateQueries({ queryKey: ['adminStats'] });
            setUploadDialogOpen(false);
            setProofFile(null);
            setProofPreview(null);
        },
        onError: (error: Error) => {
            toast({ variant: "destructive", title: "Erreur", description: error.message });
        },
    });

    const rejectMutation = useMutation({
        mutationFn: ({ transactionId, reason }: { transactionId: string; reason: string }) => rejectWithdrawal(transactionId, reason),
        onSuccess: () => {
            toast({ title: "Succès", description: "Retrait rejeté." });
            queryClient.invalidateQueries({ queryKey: ['pendingWithdrawals'] });
            queryClient.invalidateQueries({ queryKey: ['reimbursementOverview'] });
            queryClient.invalidateQueries({ queryKey: ['adminTransactions'] });
            queryClient.invalidateQueries({ queryKey: ['adminStats'] });
            closeDialog();
        },
        onError: (error: Error) => toast({ variant: "destructive", title: "Erreur", description: error.message }),
    });

    const openDialog = (action: ActionType, withdrawal: any) => {
        if (action === "approve") {
            setSelectedWithdrawal(withdrawal);
            setUploadDialogOpen(true);
        } else {
            setDialogState({ isOpen: true, action, transactionId: withdrawal.id, userName: withdrawal.profile?.full_name });
        }
    };

    const openDetailsDialog = (metadata: any[]) => {
        setSelectedMetadata(metadata);
        setDetailsDialogOpen(true);
    };

    const closeDialog = () => {
        setDialogState({ isOpen: false });
        setRejectionReason("");
    };

    const handleReject = () => {
        if (!dialogState.transactionId) return;
        if (!rejectionReason.trim()) {
            toast({ variant: "destructive", title: "Erreur", description: "La raison du rejet est obligatoire." });
            return;
        }
        rejectMutation.mutate({ transactionId: dialogState.transactionId, reason: rejectionReason });
    };

    const handleApproveWithProof = async () => {
        if (!selectedWithdrawal || !proofFile) {
            toast({ variant: "destructive", title: "Erreur", description: "La preuve de transfert est obligatoire." });
            return;
        }

        setIsUploading(true);
        setUploadProgress(0);

        try {
            const progressInterval = setInterval(() => {
                setUploadProgress(prev => Math.min(prev + 10, 90));
            }, 200);

            const proofUrl = await uploadWithdrawalProof(proofFile, selectedWithdrawal.id);

            clearInterval(progressInterval);
            setUploadProgress(100);

            await approveMutation.mutateAsync({ transactionId: selectedWithdrawal.id, proofUrl });
        } catch (error: any) {
            toast({ variant: "destructive", title: "Erreur d'upload", description: error.message });
        } finally {
            setIsUploading(false);
            setUploadProgress(0);
        }
    };

    const handleCopyToClipboard = (text: string, label: string = "Texte") => {
        navigator.clipboard.writeText(text).then(() => {
            toast({ title: "Copié!", description: `${label} copié dans le presse-papiers.` });
        });
    };

    const getDisplayMetadata = (w: any) => {
        const metadata = metadataCache[w.id] || [];
        if (metadata.length > 0) return metadata;
        if (w.payment_details) {
            return Object.entries(w.payment_details).map(([key, value]) => ({
                field_key: key,
                field_value: String(value),
            }));
        }
        return [];
    };

    const handleExportCsv = () => {
        const headers = ["#", "Date", "Utilisateur", "Email", "Methode", "Details", "Montant (USD)"];
        const rows = [
            headers.join(";"),
            ...filteredWithdrawals.map((w: any, index: number) => [
                index + 1,
                format(new Date(w.created_at), "dd/MM/yyyy HH:mm"),
                `"${w.profile?.full_name || "Nom non défini"}"`,
                w.profile?.email || "",
                w.method || "",
                `"${formatPaymentDetails(getDisplayMetadata(w)).replace(/"/g, '""')}"`,
                Number(w.amount).toFixed(2),
            ].join(";")),
        ];
        const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `retraits_en_attente_${format(new Date(), "yyyy-MM-dd")}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const handleExportPdf = () => {
        const total = filteredWithdrawals.reduce((sum: number, w: any) => sum + Number(w.amount), 0);
        const rows = filteredWithdrawals.map((w: any, index: number) => ({
            num: index + 1,
            date: format(new Date(w.created_at), "dd/MM/yyyy HH:mm"),
            nom: w.profile?.full_name || "Nom non défini",
            email: w.profile?.email || "",
            methode: w.method?.replace(/_/g, " ") || "N/A",
            details: formatPaymentDetails(getDisplayMetadata(w)),
            montant: formatCurrency(Number(w.amount), w.currency),
        }));

        const filterLabel =
            methodFilter === "all" && !search
                ? "Tous les retraits en attente"
                : `Méthode: ${methodFilter}${search ? ` | Recherche: "${search}"` : ""}`;

        exportToPdf(
            rows,
            {
                num: "#",
                date: "Date",
                nom: "Utilisateur",
                email: "Email",
                methode: "Méthode",
                details: "Détails de Paiement",
                montant: "Montant",
            },
            `retraits_en_attente_${format(new Date(), "yyyy-MM-dd")}`,
            "Demandes de Retrait en Attente",
            { num: { halign: "center", cellWidth: 12 }, montant: { halign: "right" } },
            [
                { label: "Nombre de demandes", value: String(filteredWithdrawals.length) },
                { label: "Total à approuver", value: formatCurrency(total) },
            ],
            filterLabel
        );
    };

    const isActionPending = approveMutation.isPending || rejectMutation.isPending;

    return (
        <>
            <Card>
                <CardHeader>
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                        <div>
                            <CardTitle>Retraits en Attente ({filteredWithdrawals.length})</CardTitle>
                            <CardDescription>Approuvez ou rejetez les demandes de retrait. <strong>La preuve de transfert est OBLIGATOIRE.</strong></CardDescription>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={isLoading || filteredWithdrawals.length === 0}>
                                <Download className="w-4 h-4 mr-2" />
                                Exporter CSV
                            </Button>
                            <Button size="sm" onClick={handleExportPdf} disabled={isLoading || filteredWithdrawals.length === 0}>
                                <FileText className="w-4 h-4 mr-2" />
                                Exporter PDF
                            </Button>
                        </div>
                    </div>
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
                        <Select value={methodFilter} onValueChange={setMethodFilter}>
                            <SelectTrigger className="w-full sm:w-[220px]">
                                <SelectValue placeholder="Filtrer par méthode" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Toutes les méthodes</SelectItem>
                                {availableMethods.map((m) => (
                                    <SelectItem key={m} value={m} className="capitalize">
                                        {m.replace(/_/g, " ")}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="border rounded-lg">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-12 text-center">#</TableHead>
                                    <TableHead>Date</TableHead>
                                    <TableHead>Utilisateur</TableHead>
                                    <TableHead>Méthode</TableHead>
                                    <TableHead>Détails de Paiement</TableHead>
                                    <TableHead className="text-right">Montant</TableHead>
                                    <TableHead className="text-center">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {isLoading ? (
                                    <TableRow><TableCell colSpan={7} className="text-center">Chargement...</TableCell></TableRow>
                                ) : filteredWithdrawals.length > 0 ? (
                                    filteredWithdrawals.map((w: any, index: number) => {
                                        const displayMetadata = getDisplayMetadata(w);
                                        const formattedDetails = formatPaymentDetails(displayMetadata);

                                        return (
                                            <TableRow key={w.id}>
                                                <TableCell className="text-center text-muted-foreground font-medium">{index + 1}</TableCell>
                                                <TableCell>{format(new Date(w.created_at), "dd/MM/yyyy HH:mm")}</TableCell>
                                                <TableCell>
                                                    <div className="font-medium">{w.profile?.full_name || "Nom non défini"}</div>
                                                    <div className="text-sm text-muted-foreground">{w.profile?.email}</div>
                                                </TableCell>
                                                <TableCell>
                                                    <Badge variant="outline" className="capitalize">
                                                        {w.method?.replace(/_/g, ' ') || 'N/A'}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell>
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-mono text-sm">{formattedDetails}</span>
                                                        {displayMetadata.length > 0 && (
                                                            <>
                                                                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => handleCopyToClipboard(formattedDetails, "Détails")}>
                                                                    <Copy className="h-3 w-3" />
                                                                </Button>
                                                                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => openDetailsDialog(displayMetadata)}>
                                                                    <Eye className="h-3 w-3" />
                                                                </Button>
                                                            </>
                                                        )}
                                                    </div>
                                                </TableCell>
                                                <TableCell className="text-right">{formatCurrency(Number(w.amount), w.currency)}</TableCell>
                                                <TableCell className="text-center">
                                                    <DropdownMenu>
                                                        <DropdownMenuTrigger asChild>
                                                            <Button variant="ghost" className="h-8 w-8 p-0"><MoreHorizontal className="h-4 w-4" /></Button>
                                                        </DropdownMenuTrigger>
                                                        <DropdownMenuContent align="end">
                                                            <DropdownMenuLabel>Actions</DropdownMenuLabel>
                                                            <DropdownMenuItem onClick={() => openDialog("approve", w)}>
                                                                <Upload className="mr-2 h-4 w-4" />
                                                                Approuver (+ Preuve)
                                                            </DropdownMenuItem>
                                                            <DropdownMenuItem onClick={() => openDialog("reject", w)}>Rejeter</DropdownMenuItem>
                                                            <DropdownMenuSeparator />
                                                            <DropdownMenuItem onClick={() => { setSelectedUser({ id: w.user_id, email: w.profile?.email || 'N/A' }); setIsCreditUserOpen(true); }}>
                                                                Créditer l'utilisateur
                                                            </DropdownMenuItem>
                                                        </DropdownMenuContent>
                                                    </DropdownMenu>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })
                                ) : (
                                    <TableRow>
                                        <TableCell colSpan={7} className="p-0">
                                            <div className="text-center py-16 bg-gradient-to-br from-red-50 to-rose-50 rounded-lg m-4">
                                                <div className="text-6xl mb-4">✅</div>
                                                <h3 className="text-2xl font-semibold mb-2 text-red-900">Tous les retraits traités !</h3>
                                                <p className="text-muted-foreground">Aucun retrait en attente de validation</p>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </div>
                </CardContent>
            </Card>

            {/* Dialog Upload Preuve (OBLIGATOIRE) */}
            <Dialog open={uploadDialogOpen} onOpenChange={setUploadDialogOpen}>
                <DialogContent className="sm:max-w-[500px]">
                    <DialogHeader>
                        <DialogTitle>📑 Approuver le Retrait</DialogTitle>
                        <DialogDescription>
                            Upload de la preuve de transfert <strong className="text-red-600">OBLIGATOIRE</strong>
                        </DialogDescription>
                    </DialogHeader>

                    {selectedWithdrawal && (
                        <div className="space-y-4">
                            <div className="bg-muted p-4 rounded-lg">
                                <div className="grid grid-cols-2 gap-2 text-sm">
                                    <div className="text-muted-foreground">Utilisateur :</div>
                                    <div className="font-medium">{selectedWithdrawal.profile?.full_name}</div>
                                    <div className="text-muted-foreground">Montant :</div>
                                    <div className="font-bold text-green-600">{formatCurrency(Number(selectedWithdrawal.amount))}</div>
                                    <div className="text-muted-foreground">Méthode :</div>
                                    <div>{selectedWithdrawal.method?.replace(/_/g, ' ')}</div>
                                    {/* Afficher les détails de paiement ici aussi */}
                                    <div className="text-muted-foreground">Destination :</div>
                                    <div className="font-mono text-xs break-all">
                                        {(() => {
                                            const metadata = metadataCache[selectedWithdrawal.id] || [];
                                            let displayMetadata = metadata;
                                            if (displayMetadata.length === 0 && selectedWithdrawal.payment_details) {
                                                displayMetadata = Object.entries(selectedWithdrawal.payment_details).map(([key, value]) => ({
                                                    field_key: key,
                                                    field_value: String(value)
                                                }));
                                            }
                                            return formatPaymentDetails(displayMetadata);
                                        })()}
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="proof">Preuve de Transfert <span className="text-red-600">*</span></Label>
                                <Input
                                    id="proof"
                                    type="file"
                                    accept="image/*"
                                    onChange={handleFileSelect}
                                    disabled={isUploading}
                                />
                                <p className="text-xs text-muted-foreground">Formats acceptés : JPEG, PNG, WebP (max 5MB)</p>
                            </div>

                            {proofPreview && (
                                <div className="border rounded-lg p-2">
                                    <img src={proofPreview} alt="Aperçu" className="w-full h-auto rounded" />
                                </div>
                            )}

                            {isUploading && (
                                <div className="space-y-2">
                                    <Progress value={uploadProgress} />
                                    <p className="text-xs text-center text-muted-foreground">Upload en cours... {uploadProgress}%</p>
                                </div>
                            )}
                        </div>
                    )}

                    <DialogFooter>
                        <Button variant="outline" onClick={() => setUploadDialogOpen(false)} disabled={isUploading}>
                            Annuler
                        </Button>
                        <Button
                            onClick={handleApproveWithProof}
                            disabled={!proofFile || isUploading}
                            className="bg-green-600 hover:bg-green-700"
                        >
                            {isUploading ? "Upload..." : <><CheckCircle className="mr-2 h-4 w-4" /> Approuver</>}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Dialog Détails Paiement */}
            <Dialog open={detailsDialogOpen} onOpenChange={setDetailsDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Détails Complets du Paiement</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4">
                        {selectedMetadata.map((meta, index) => (
                            <div key={index} className="flex justify-between items-center border-b pb-2">
                                <span className="font-medium text-sm text-muted-foreground">{meta.field_key}</span>
                                <div className="flex items-center gap-2">
                                    <span className="font-mono text-sm">{meta.field_value}</span>
                                    <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => handleCopyToClipboard(meta.field_value, meta.field_key)}>
                                        <Copy className="h-3 w-3" />
                                    </Button>
                                </div>
                            </div>
                        ))}
                    </div>
                </DialogContent>
            </Dialog>

            {/* Dialog Rejet */}
            <AlertDialog open={dialogState.isOpen && dialogState.action === "reject"} onOpenChange={closeDialog}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Rejeter le Retrait</AlertDialogTitle>
                        <AlertDialogDescription>
                            Êtes-vous sûr de vouloir rejeter la demande de retrait de <strong>{dialogState.userName}</strong> ?
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <div className="grid gap-2 py-4">
                        <Label htmlFor="reason">Raison du rejet</Label>
                        <Input id="reason" value={rejectionReason} onChange={(e) => setRejectionReason(e.target.value)} placeholder="Ex: Informations de paiement invalides" />
                    </div>
                    <AlertDialogFooter>
                        <AlertDialogCancel onClick={closeDialog} disabled={isActionPending}>Annuler</AlertDialogCancel>
                        <AlertDialogAction onClick={handleReject} disabled={isActionPending}>
                            {isActionPending ? "En cours..." : "Confirmer"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {selectedUser && (
                <CreditUserDialog userId={selectedUser.id} userEmail={selectedUser.email} open={isCreditUserOpen} onOpenChange={setIsCreditUserOpen} />
            )}
        </>
    );
};
