'use client';
import { useState, useEffect } from 'react';
import { X, Loader2, Landmark, Share2, Mail, Upload, CheckCircle2, Banknote, CreditCard } from 'lucide-react';
import { getReceiptBalance } from '@/utils/payments';
import { REIMBURSEMENT_METHODS, isReimbursementMethod, type ReimbursementMethod } from '@/utils/reimbursement';
import { todayISO } from '@/utils/expenseDate';

const SOURCE_LABELS: Record<string, { label: string; icon: typeof Share2 }> = {
    share_target: { label: 'Compartido', icon: Share2 },
    email: { label: 'Correo', icon: Mail },
    manual: { label: 'Manual', icon: Upload },
    whatsapp: { label: 'WhatsApp', icon: Share2 },
};

const METHOD_ICONS: Record<ReimbursementMethod, typeof Landmark> = {
    transferencia: Landmark,
    tc_itau: CreditCard,
    tc_security: CreditCard,
    efectivo: Banknote,
};

export type ReimburseResult = {
    ids: string[];
    paid: string[];
    changes: Record<string, any>;
    correctedChanges: Record<string, any>;
    reimbursedBy: string;
    skipped: number;
};

// Aplica el resultado a un gasto de la lista local, sin volver a pedirlos todos.
export function applyReimbursement(receipt: any, result: ReimburseResult) {
    if (!result.ids.includes(receipt.id)) return receipt;
    return result.paid.includes(receipt.id)
        ? { ...receipt, ...result.changes, status: 'Reembolsado', reimbursed_by: result.reimbursedBy }
        : { ...receipt, ...result.correctedChanges };
}

export async function submitReimbursement(body: { ids: string[]; method: string; paidAt?: string | null; note?: string }): Promise<ReimburseResult> {
    const res = await fetch('/api/admin/receipts/reimburse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Error al registrar el reembolso');
    return {
        ids: [...data.paid, ...data.corrected],
        paid: data.paid,
        changes: data.fields,
        correctedChanges: data.correctedFields,
        reimbursedBy: data.reimbursedBy,
        skipped: data.skipped,
    };
}

type Props = {
    receipts: any[];
    onClose: () => void;
    onSaved: (result: ReimburseResult) => void | Promise<void>;
    // Solo al reembolsar un gasto: permite respaldar la transferencia con un comprobante ya cargado.
    onAssociated?: () => void | Promise<void>;
};

export default function ReimburseModal({ receipts, onClose, onSaved, onAssociated }: Props) {
    const single = receipts.length === 1 ? receipts[0] : null;
    const newCount = receipts.filter(r => r.status !== 'Reembolsado').length;
    const isCorrection = newCount === 0;
    const total = receipts.reduce((sum, r) => sum + Number(r.amount || 0), 0);
    const balance = single ? getReceiptBalance(single) : null;

    const [method, setMethod] = useState<string>(
        single && isReimbursementMethod(single.reimbursement_method) ? single.reimbursement_method : ''
    );
    // Al corregir gastos antiguos no se inventa la fecha: queda la que tengan.
    const [paidAt, setPaidAt] = useState<string>(isCorrection ? (single?.reimbursed_at || '') : todayISO());
    const [note, setNote] = useState<string>(single?.reimbursement_note || '');
    const [pendingPayments, setPendingPayments] = useState<any[]>([]);
    const [isLoadingPayments, setIsLoadingPayments] = useState(true);
    const [associatingId, setAssociatingId] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState('');

    const offerProofs = Boolean(single && onAssociated && !isCorrection && method === 'transferencia');
    const busy = isSaving || associatingId !== null;
    // Aviso para no sobrescribir sin querer lo ya registrado al trabajar en bloque.
    const replaced = !single && method
        ? receipts.filter(r => isReimbursementMethod(r.reimbursement_method) && r.reimbursement_method !== method).length
        : 0;

    useEffect(() => {
        if (!offerProofs) return;
        fetch('/api/admin/payments?status=pendiente')
            .then(res => res.json())
            .then(data => setPendingPayments(data.payments || []))
            .catch(() => setPendingPayments([]))
            .finally(() => setIsLoadingPayments(false));
    }, [offerProofs]);

    const handleAssociate = async (paymentId: string) => {
        setAssociatingId(paymentId);
        setError('');
        try {
            const res = await fetch(`/api/admin/payments/${paymentId}/associate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ receiptIds: [single.id] })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Error al asociar el comprobante');

            await onAssociated?.();
        } catch (err: any) {
            setError(err.message);
            setAssociatingId(null);
        }
    };

    const handleSave = async () => {
        setIsSaving(true);
        setError('');
        try {
            const result = await submitReimbursement({
                ids: receipts.map(r => r.id),
                method,
                // Con un solo gasto el formulario muestra sus datos actuales, así que se guarda tal cual.
                paidAt: single ? (paidAt || null) : (paidAt || undefined),
                note: single ? note : (note.trim() || undefined),
            });
            await onSaved(result);
        } catch (err: any) {
            setError(err.message);
            setIsSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[70] flex items-center justify-center p-4" onClick={busy ? undefined : onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="reimburse-title"
                className="bg-app border border-white/10 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col shadow-2xl"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex items-center justify-between px-6 py-4 border-b border-white/5 shrink-0">
                    <h3 id="reimburse-title" className="text-sm font-semibold text-white">
                        {isCorrection ? 'Forma de reembolso' : 'Registrar reembolso'}
                    </h3>
                    <button onClick={onClose} disabled={busy} aria-label="Cerrar" className="text-zinc-500 hover:text-white transition disabled:opacity-50">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <div className="overflow-y-auto p-6 space-y-4">
                    <div className="bg-card-50 border border-white/5 rounded-xl px-4 py-3 text-xs text-zinc-400">
                        <span className="font-semibold text-white">{single ? single.merchant : `${receipts.length} gastos seleccionados`}</span>
                        {' · '}<span className="font-semibold text-brand">${total.toLocaleString('es-CL')}</span>
                        {balance?.isPartial && (
                            <p className="mt-1 text-amber-400">
                                Ya tiene un abono de ${balance.paid.toLocaleString('es-CL')}; faltan ${balance.remaining.toLocaleString('es-CL')}.
                            </p>
                        )}
                        {!single && !isCorrection && newCount < receipts.length && (
                            <p className="mt-1">
                                {newCount} quedarán como Reembolsado con esta fecha; a los otros {receipts.length - newCount}, ya reembolsados, solo se les asigna la forma.
                            </p>
                        )}
                    </div>

                    <fieldset>
                        <legend className="text-xs font-semibold text-zinc-300 mb-2">¿Cómo se reembolsó?</legend>
                        <div className="grid grid-cols-2 gap-2">
                            {REIMBURSEMENT_METHODS.map(option => {
                                const Icon = METHOD_ICONS[option.value];
                                const active = method === option.value;
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => setMethod(option.value)}
                                        disabled={busy}
                                        className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold text-left transition disabled:opacity-50 ${active
                                            ? 'bg-[#8CC63F]/15 border-[#8CC63F]/60 text-white'
                                            : 'bg-card-50 border-white/10 text-zinc-300 hover:bg-surface'
                                            }`}
                                    >
                                        <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-brand' : 'text-zinc-500'}`} />
                                        {option.label}
                                    </button>
                                );
                            })}
                        </div>
                    </fieldset>

                    {replaced > 0 && (
                        <p role="alert" className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2.5">
                            {replaced} {replaced === 1 ? 'gasto ya tiene otra forma registrada y se reemplazará.' : 'gastos ya tienen otra forma registrada y se reemplazará.'}
                        </p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="flex flex-col text-[10px] text-zinc-400 uppercase tracking-wider">
                            Fecha de reembolso{!single && isCorrection && ' (opcional)'}
                            <input
                                type="date"
                                value={paidAt}
                                max={todayISO()}
                                onChange={e => setPaidAt(e.target.value)}
                                className="mt-1 bg-surface border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-200 outline-none focus:ring-1 focus:ring-[#8CC63F]"
                            />
                        </label>
                        <label className="flex flex-col text-[10px] text-zinc-400 uppercase tracking-wider">
                            Nota (opcional)
                            <input
                                type="text"
                                value={note}
                                maxLength={300}
                                placeholder="N° de operación, cuotas…"
                                onChange={e => setNote(e.target.value)}
                                className="mt-1 bg-surface border border-white/10 rounded-lg px-3 py-2 text-xs normal-case tracking-normal text-zinc-200 outline-none focus:ring-1 focus:ring-[#8CC63F]"
                            />
                        </label>
                    </div>

                    {offerProofs && (
                        <div>
                            <p className="text-xs font-semibold text-zinc-300 mb-2">¿Tienes el comprobante? Selecciónalo y queda reembolsado</p>
                            {isLoadingPayments ? (
                                <div className="flex items-center justify-center py-6">
                                    <Loader2 className="w-5 h-5 animate-spin text-brand" />
                                </div>
                            ) : pendingPayments.length === 0 ? (
                                <p className="text-xs text-zinc-500 py-3 px-3 text-center bg-card-30 rounded-xl">
                                    No hay comprobantes pendientes. Puedes subirlo después desde la pestaña Comprobantes.
                                </p>
                            ) : (
                                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                                    {pendingPayments.map(payment => {
                                        const source = SOURCE_LABELS[payment.source] || SOURCE_LABELS.manual;
                                        const SourceIcon = source.icon;
                                        const isMatch = payment.amount && Number(payment.amount) === balance!.remaining;
                                        return (
                                            <button
                                                key={payment.id}
                                                onClick={() => handleAssociate(payment.id)}
                                                disabled={busy}
                                                className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition disabled:opacity-50 ${isMatch
                                                    ? 'bg-[#8CC63F]/10 border border-[#8CC63F]/30 hover:bg-[#8CC63F]/15'
                                                    : 'bg-card-50 border border-white/5 hover:bg-surface'
                                                    }`}
                                            >
                                                <div className="w-9 h-9 shrink-0 rounded-lg overflow-hidden bg-zinc-950/40 flex items-center justify-center">
                                                    {payment.file_type === 'pdf' ? (
                                                        <SourceIcon className="w-4 h-4 text-zinc-500" />
                                                    ) : (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={payment.file_url} alt="" className="w-full h-full object-cover" />
                                                    )}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                                                        {payment.amount ? `$${Number(payment.amount).toLocaleString('es-CL')}` : 'Monto no informado'}
                                                        {isMatch && <CheckCircle2 className="w-3.5 h-3.5 text-brand" />}
                                                    </p>
                                                    <p className="text-[10px] text-zinc-500 flex items-center gap-1">
                                                        <SourceIcon className="w-3 h-3" />
                                                        {source.label} · {new Date(payment.created_at).toLocaleDateString('es-CL')}
                                                    </p>
                                                </div>
                                                {associatingId === payment.id && <Loader2 className="w-4 h-4 animate-spin text-brand shrink-0" />}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
                </div>

                <div className="p-4 bg-inset-20 border-t border-white/5 shrink-0 flex gap-2">
                    <button
                        onClick={onClose}
                        disabled={busy}
                        className="flex-1 border border-white/10 hover:bg-white/5 text-zinc-300 hover:text-white px-4 py-2.5 rounded-xl text-xs font-semibold transition disabled:opacity-50"
                    >
                        Cancelar
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={busy || !method || (!isCorrection && !paidAt)}
                        className="flex-1 flex items-center justify-center gap-1.5 bg-[#8CC63F] hover:bg-[#3EAE49] text-[#121D38] px-4 py-2.5 rounded-xl text-xs font-bold transition disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {isCorrection ? 'Guardar' : offerProofs ? 'Marcar sin comprobante' : 'Marcar como Reembolsado'}
                    </button>
                </div>
            </div>
        </div>
    );
}
