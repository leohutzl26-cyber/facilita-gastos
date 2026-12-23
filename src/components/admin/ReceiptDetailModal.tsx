'use client';
import { useState, useEffect, useRef } from 'react';
import {
    X, RotateCw, ZoomIn, ZoomOut, Edit, Save, RotateCcw,
    Send, CheckCircle, XCircle, CreditCard, Trash2, Loader2,
    Calendar, MapPin, User, Tag, FolderOpen, AlertCircle,
    MessageSquare, History, Check, Eye, Printer, Download,
    Landmark, Share2, Mail, Upload, ExternalLink, FileText
} from 'lucide-react';
import { getReceiptBalance } from '@/utils/payments';
import ReimburseModal, { applyReimbursement, submitReimbursement, type ReimburseResult } from './ReimburseModal';
import { CLEARED_REIMBURSEMENT, UNSET_METHOD, methodKey, methodLabel } from '@/utils/reimbursement';
import DateHint, { dateBounds } from '@/components/DateHint';
import { formatShortDate, todayISO } from '@/utils/expenseDate';
import { useImageViewer } from '@/utils/useImageViewer';

const PAYMENT_SOURCE_LABELS: Record<string, { label: string; icon: typeof Share2 }> = {
    share_target: { label: 'Compartido desde el celular', icon: Share2 },
    email: { label: 'Recibido por correo', icon: Mail },
    manual: { label: 'Subido manualmente', icon: Upload },
    whatsapp: { label: 'Recibido por WhatsApp', icon: Share2 },
};

type ReceiptDetailModalProps = {
    receipt: any;
    readOnly?: boolean;
    canApprove?: boolean;
    canManagePayments?: boolean;
    onClose: () => void;
    onUpdate: (updatedReceipt: any) => void;
    onDelete: (id: string) => void;
    onRequestRefresh?: () => void | Promise<void>;
    categories: any[];
    projects: any[];
    workers: any[];
};

export default function ReceiptDetailModal({
    receipt,
    readOnly = false,
    canApprove = false,
    canManagePayments = false,
    onClose,
    onUpdate,
    onDelete,
    onRequestRefresh,
    categories,
    projects,
    workers
}: ReceiptDetailModalProps) {
    // Admin: puede editar/eliminar el recibo. readOnly=false solo ocurre
    // para admin (aprobador, pagador y visor son todos readOnly=true).
    const isAdminUser = canApprove && !readOnly;
    // UI States
    const [isEditing, setIsEditing] = useState(false);
    const [isLoadingLogs, setIsLoadingLogs] = useState(true);
    const [isLoadingComments, setIsLoadingComments] = useState(true);
    const [commentsLoadFailed, setCommentsLoadFailed] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [isCommenting, setIsCommenting] = useState(false);
    const [isActionLoading, setIsActionLoading] = useState<string | null>(null);
    const [showReimburseModal, setShowReimburseModal] = useState(false);

    // Visor de la imagen: zoom, giro y desplazamiento
    const viewer = useImageViewer();

    // Data States
    const [comments, setComments] = useState<any[]>([]);
    const [auditLogs, setAuditLogs] = useState<any[]>([]);
    const [newComment, setNewComment] = useState('');
    const [error, setError] = useState('');
    const [successMsg, setSuccessMsg] = useState('');

    // Rejection sub-modal state within detail modal
    const [isRejecting, setIsRejecting] = useState(false);
    const [rejectionReason, setRejectionReason] = useState('');

    // Form States for Edit
    const [formData, setFormData] = useState({
        merchant: receipt.merchant || '',
        merchant_rut: receipt.merchant_rut || '',
        document_type: receipt.document_type || 'boleta',
        document_number: receipt.document_number || '',
        amount: receipt.amount || '',
        date: receipt.date || '',
        category: receipt.category || '',
        project_id: receipt.project_id || '',
        location: receipt.location || ''
    });

    const commentsEndRef = useRef<HTMLDivElement>(null);

    const isPdf = receipt.image_url?.toLowerCase().split('?')[0].endsWith('.pdf');

    // Comprobantes de pago asociados a esta boleta. Una transferencia puede cubrir
    // varias boletas, y una boleta puede pagarse con varias transferencias, por eso
    // se arrastra amount_applied (lo que cada comprobante aportó a ESTA boleta).
    const linkedPayments = (receipt.payment_receipts || [])
        .filter((link: any) => link.payments)
        .map((link: any) => ({ ...link.payments, amount_applied: link.amount_applied }));

    const balance = getReceiptBalance(receipt);

    // Load comments and audit logs
    useEffect(() => {
        fetchComments();
        fetchAuditLogs();
    }, [receipt.id]);

    useEffect(() => {
        if (commentsEndRef.current) {
            commentsEndRef.current.scrollIntoView({ behavior: 'smooth' });
        }
    }, [comments]);

    const fetchComments = async () => {
        setIsLoadingComments(true);
        setCommentsLoadFailed(false);
        try {
            // Sin caché: el teléfono no debe mostrar una lista guardada de antes.
            const res = await fetch(`/api/admin/receipts/${receipt.id}/comments`, { cache: 'no-store' });
            const data = await res.json();
            if (!res.ok || !data.comments) throw new Error(data.error || `Error ${res.status}`);
            setComments(data.comments);
        } catch (err) {
            console.error("Error fetching comments:", err);
            setCommentsLoadFailed(true);
        } finally {
            setIsLoadingComments(false);
        }
    };

    const fetchAuditLogs = async () => {
        setIsLoadingLogs(true);
        try {
            const res = await fetch(`/api/admin/receipts/${receipt.id}/audit-logs`, { cache: 'no-store' });
            const data = await res.json();
            if (res.ok && data.logs) {
                setAuditLogs(data.logs);
            }
        } catch (err) {
            console.error("Error fetching audit logs:", err);
        } finally {
            setIsLoadingLogs(false);
        }
    };

    // Helper: Map email to worker name
    const getWorkerName = (email: string) => {
        if (!email) return 'Desconocido';
        const worker = workers.find(w => w.email === email);
        return worker && worker.name ? worker.name : email.split('@')[0];
    };

    const handleDownload = async () => {
        if (!receipt.image_url) return;
        try {
            const response = await fetch(receipt.image_url);
            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            const extension = receipt.image_url.split('?')[0].split('.').pop() || 'jpg';
            a.download = `boleta_${receipt.merchant || 'gasto'}_${receipt.id}.${extension}`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.URL.revokeObjectURL(url);
        } catch (error) {
            console.error("Error downloading file:", error);
            window.open(receipt.image_url, '_blank');
        }
    };

    const handlePrint = () => {
        if (!receipt.image_url) return;
        
        const printWindow = window.open('', '_blank');
        if (!printWindow) {
            alert("Por favor habilita las ventanas emergentes para imprimir.");
            return;
        }
        
        if (isPdf) {
            printWindow.location.href = receipt.image_url;
        } else {
            printWindow.document.write(`
                <html>
                    <head>
                        <title>Imprimir Comprobante - ${receipt.merchant || 'Gasto'}</title>
                        <style>
                            body {
                                margin: 0;
                                display: flex;
                                align-items: center;
                                justify-content: center;
                                min-height: 100vh;
                                background-color: white;
                            }
                            img {
                                max-width: 100%;
                                max-height: 100vh;
                                object-fit: contain;
                            }
                            @media print {
                                body {
                                    margin: 0;
                                }
                                img {
                                    max-width: 100%;
                                    max-height: 100%;
                                    page-break-inside: avoid;
                                }
                            }
                        </style>
                    </head>
                    <body>
                        <img src="${receipt.image_url}" onload="window.print(); window.close();" onerror="window.close(); alert('No se pudo cargar la imagen para imprimir.');" />
                    </body>
                </html>
            `);
            printWindow.document.close();
        }
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSaveEdit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSaving(true);
        setError('');
        setSuccessMsg('');

        try {
            const res = await fetch(`/api/admin/receipts/${receipt.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(formData)
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Error al guardar los cambios');

            setSuccessMsg('¡Gastos actualizados con éxito!');
            onUpdate(data.receipt);
            setIsEditing(false);
            fetchAuditLogs(); // Recargar historial de cambios
            setTimeout(() => setSuccessMsg(''), 3000);
        } catch (err: any) {
            setError(err.message);
        } finally {
            setIsSaving(false);
        }
    };

    const handleStatusChange = async (newStatus: string, reason?: string) => {
        setIsActionLoading(newStatus);
        setError('');
        setSuccessMsg('');

        try {
            const resolvedReason = newStatus === 'Pendiente' ? null : (reason !== undefined ? reason : receipt.rejection_reason);
            const res = await fetch('/api/admin/receipts/status', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: receipt.id,
                    status: newStatus,
                    rejection_reason: resolvedReason
                })
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Error al cambiar el estado');

            setSuccessMsg(`Estado cambiado a: ${newStatus}`);
            // Actualizamos localmente el recibo que tiene el modal
            const updatedReceipt = { 
                ...receipt, 
                ...CLEARED_REIMBURSEMENT,
                status: newStatus,
                rejection_reason: resolvedReason
            };
            onUpdate(updatedReceipt);
            fetchAuditLogs(); // Recargar historial
            setIsRejecting(false);
            setRejectionReason('');
            setTimeout(() => setSuccessMsg(''), 3000);
        } catch (err: any) {
            setError(err.message);
        } finally {
            setIsActionLoading(null);
        }
    };

    const handleReimbursed = (result: ReimburseResult) => {
        onUpdate(applyReimbursement(receipt, result));
        setShowReimburseModal(false);
        setSuccessMsg('Reembolso registrado');
        fetchAuditLogs();
        setTimeout(() => setSuccessMsg(''), 3000);
    };

    // Con comprobantes que cubren el total la forma es transferencia; si no, se pregunta.
    const handleReimburseClick = async () => {
        if (!balance.isFullyPaid) {
            setShowReimburseModal(true);
            return;
        }
        setIsActionLoading('Reembolsado');
        setError('');
        try {
            handleReimbursed(await submitReimbursement({ ids: [receipt.id], method: 'transferencia', paidAt: todayISO() }));
        } catch (err: any) {
            setError(err.message);
        } finally {
            setIsActionLoading(null);
        }
    };

    const handleCommentSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newComment.trim()) return;

        setIsCommenting(true);
        try {
            const res = await fetch(`/api/admin/receipts/${receipt.id}/comments`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ comment: newComment })
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Error al agregar el comentario');

            setComments(prev => [...prev, data.comment]);
            setNewComment('');
            fetchAuditLogs(); // Agregar comentario genera una entrada de auditoría
        } catch (err: any) {
            alert(err.message);
        } finally {
            setIsCommenting(false);
        }
    };

    const handleDeleteClick = async () => {
        if (!confirm('¿Estás seguro de ELIMINAR este recibo? Se enviará a la papelera de reciclaje.')) return;

        try {
            const res = await fetch(`/api/admin/receipts/${receipt.id}`, {
                method: 'DELETE'
            });

            if (!res.ok) {
                const data = await res.json();
                throw new Error(data.error || 'Error al eliminar el recibo');
            }

            onDelete(receipt.id);
            onClose();
            alert('Recibo enviado a la papelera correctamente.');
        } catch (err: any) {
            console.error(err);
            alert('Falló la eliminación: ' + err.message);
        }
    };

    const isLimitExceeded = () => {
        const cat = categories.find(c => c.name === receipt.category);
        return cat && cat.max_amount_alert && Number(receipt.amount) > Number(cat.max_amount_alert);
    };

    const limitAmount = () => {
        const cat = categories.find(c => c.name === receipt.category);
        return cat ? cat.max_amount_alert : null;
    };

    return (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-200">
            {/* Modal Container */}
            <div className="bg-app border border-white/10 rounded-[2.5rem] w-full max-w-6xl h-[90vh] md:h-[80vh] flex flex-col md:flex-row overflow-hidden shadow-2xl relative">
                
                {/* Close Button */}
                <button 
                    onClick={onClose}
                    className="force-dark absolute top-4 right-4 z-50 p-2 bg-black/60 hover:bg-black/80 rounded-full border border-white/10 text-zinc-400 hover:text-white transition-all hover:scale-105"
                >
                    <X className="w-5 h-5" />
                </button>

                {/* Left Side: Receipt Image & Viewer */}
                <div className="w-full md:w-1/2 bg-inset-40 border-r border-white/5 flex flex-col relative h-[40vh] md:h-full">
                    {/* Toolbar */}
                    {!isPdf && receipt.image_url && (
                        <div className="force-dark absolute top-4 left-4 z-10 flex gap-1.5 bg-black/70 backdrop-blur-md border border-white/10 p-1.5 rounded-full shadow-lg">
                            <button 
                                onClick={viewer.zoomIn}
                                type="button"
                                title="Acercar"
                                className="p-2 text-zinc-300 hover:text-white hover:bg-white/10 rounded-full transition"
                            >
                                <ZoomIn className="w-4 h-4" />
                            </button>
                            <button 
                                onClick={viewer.zoomOut}
                                type="button"
                                title="Alejar"
                                className="p-2 text-zinc-300 hover:text-white hover:bg-white/10 rounded-full transition"
                            >
                                <ZoomOut className="w-4 h-4" />
                            </button>
                            <button 
                                onClick={viewer.rotateImage}
                                type="button"
                                title="Rotar 90°"
                                className="p-2 text-zinc-300 hover:text-white hover:bg-white/10 rounded-full transition"
                            >
                                <RotateCw className="w-4 h-4" />
                            </button>
                            {viewer.isModified && (
                                <button
                                    onClick={viewer.reset}
                                    type="button"
                                    title="Restablecer"
                                    className="p-2 text-zinc-300 hover:text-white hover:bg-white/10 rounded-full transition text-brand"
                                >
                                    <RotateCcw className="w-4 h-4" />
                                </button>
                            )}
                            <div className="w-px h-5 bg-white/10 align-middle self-center mx-1"></div>
                            <button 
                                onClick={handlePrint}
                                type="button"
                                title="Imprimir Comprobante"
                                className="p-2 text-zinc-300 hover:text-white hover:bg-white/10 rounded-full transition"
                            >
                                <Printer className="w-4 h-4" />
                            </button>
                            <button 
                                onClick={handleDownload}
                                type="button"
                                title="Descargar Comprobante"
                                className="p-2 text-zinc-300 hover:text-white hover:bg-white/10 rounded-full transition"
                            >
                                <Download className="w-4 h-4" />
                            </button>
                        </div>
                    )}

                    {/* Image or PDF Area */}
                    <div className="flex-1 flex items-center justify-center overflow-hidden p-6 relative w-full h-full">
                        {receipt.image_url ? (
                            receipt.image_url.startsWith('http') ? (
                                isPdf ? (
                                    <div className="w-full h-full p-2 bg-zinc-950/40 rounded-xl border border-white/5 overflow-hidden">
                                        <iframe 
                                            src={`${receipt.image_url}#toolbar=1&navpanes=0`}
                                            className="w-full h-full rounded-lg border-none"
                                            title={`PDF ${receipt.merchant}`}
                                        />
                                    </div>
                                ) : (
                                    <div
                                        ref={viewer.viewportRef}
                                        {...viewer.viewportProps}
                                        className="w-full h-full flex items-center justify-center"
                                    >
                                        <img
                                            ref={viewer.imageRef}
                                            src={receipt.image_url}
                                            alt={`Boleta ${receipt.merchant}`}
                                            className="max-h-full max-w-full object-contain rounded-xl select-none shadow-md"
                                            style={viewer.imageStyle}
                                            draggable="false"
                                        />
                                    </div>
                                )
                            ) : (
                                <div className="text-center text-red-400 p-4 border border-red-500/20 bg-red-500/5 rounded-2xl max-w-xs">
                                    <AlertCircle className="w-10 h-10 mx-auto mb-2 text-red-400" />
                                    <p className="font-semibold text-sm">Error en URL de imagen/PDF</p>
                                    <span className="text-[10px] text-zinc-500 break-all">{receipt.image_url}</span>
                                </div>
                            )
                        ) : (
                            <div className="text-center text-zinc-500">
                                <AlertCircle className="w-12 h-12 mx-auto mb-3 text-zinc-600 animate-pulse" />
                                <p className="font-medium text-sm">Sin comprobante digital disponible</p>
                            </div>
                        )}
                    </div>

                    {/* Footer Image Indicator */}
                    <div className="force-dark absolute bottom-4 left-4 bg-black/75 backdrop-blur-sm border border-white/5 px-3 py-1 rounded-full text-xs text-zinc-400">
                        {receipt.image_url
                            ? (isPdf ? 'Documento PDF' : `Comprobante de Imagen${viewer.zoom !== 1 ? ` · ${Math.round(viewer.zoom * 100)}%` : ''}${viewer.zoom > 1 ? ' · arrastra para mover' : ''}`)
                            : 'Sin Imagen'}
                    </div>
                </div>

                {/* Right Side: Data, Timeline, Comments */}
                <div className="w-full md:w-1/2 flex flex-col h-[50vh] md:h-full overflow-y-auto">
                    {/* Header Info */}
                    <div className="p-6 border-b border-white/5 space-y-4">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <span className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                                    receipt.status === 'Pendiente' ? 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20' :
                                    receipt.status === 'Aprobado por Supervisor' ? 'bg-blue-500/10 text-blue-400 border-blue-500/20' :
                                    receipt.status === 'Rechazado' ? 'bg-red-500/10 text-red-400 border-red-500/20' :
                                    'bg-green-500/10 text-brand border-green-500/20'
                                }`}>
                                    {receipt.status || 'Pendiente'}
                                </span>
                                {isEditing ? (
                                    <input 
                                        name="merchant"
                                        value={formData.merchant}
                                        onChange={handleInputChange}
                                        className="text-2xl font-bold text-white mt-3 bg-inset-40 border border-white/10 rounded-xl px-3 py-1 w-full focus:outline-none focus:ring-1 focus:ring-[#8CC63F]"
                                        placeholder="Ej: Gasolinera Copec"
                                    />
                                ) : (
                                    <h1 className="text-2xl font-bold text-white mt-2 leading-tight">{receipt.merchant}</h1>
                                )}
                            </div>

                            {/* Sum / Amount Block */}
                            <div className="text-right flex-shrink-0">
                                {isEditing ? (
                                    <div className="flex flex-col items-end">
                                        <label className="text-[10px] text-zinc-500">Monto ($)</label>
                                        <input 
                                            name="amount"
                                            type="number"
                                            value={formData.amount}
                                            onChange={handleInputChange}
                                            className="text-2xl font-bold text-brand bg-inset-40 border border-white/10 rounded-xl px-3 py-1 w-32 text-right focus:outline-none focus:ring-1 focus:ring-[#8CC63F]"
                                        />
                                    </div>
                                ) : (
                                    <>
                                        {isLimitExceeded() ? (
                                            <div className="bg-orange-500/10 text-orange-400 border border-orange-500/20 px-3 py-1.5 rounded-2xl inline-block text-right">
                                                <span className="text-2xl font-bold">${Number(receipt.amount).toLocaleString('es-CL')}</span>
                                                <div className="text-[10px] flex items-center justify-end gap-1 font-medium mt-0.5">
                                                    <AlertCircle className="w-3 h-3" /> Excede límite (${limitAmount()})
                                                </div>
                                            </div>
                                        ) : (
                                            <span className="text-3xl font-extrabold text-brand">${Number(receipt.amount).toLocaleString('es-CL')}</span>
                                        )}
                                    </>
                                )}
                            </div>
                        </div>

                        {/* Notifications */}
                        {error && (
                            <div className="p-3 bg-red-500/15 border border-red-500/30 rounded-2xl text-red-400 text-xs flex items-center gap-2">
                                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                                <span>{error}</span>
                            </div>
                        )}
                        {successMsg && (
                            <div className="p-3 bg-green-500/15 border border-green-500/30 rounded-2xl text-brand text-xs flex items-center gap-2">
                                <Check className="w-4 h-4 flex-shrink-0" />
                                <span>{successMsg}</span>
                            </div>
                        )}
                    </div>

                    {/* Metadata Section / Edit Form */}
                    <form onSubmit={handleSaveEdit} className="p-6 border-b border-white/5 space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {/* Fecha */}
                            <div className="flex items-center gap-3 p-3 bg-inset-20 rounded-xl border border-white/5">
                                <Calendar className="w-5 h-5 text-zinc-500 flex-shrink-0" />
                                <div className="flex-1 min-w-0">
                                    <span className="text-[10px] text-zinc-500 uppercase tracking-wider block">Fecha del Gasto</span>
                                    {isEditing ? (
                                        <>
                                            <input
                                                type="date"
                                                name="date"
                                                max={dateBounds().max}
                                                value={formData.date}
                                                onChange={handleInputChange}
                                                className="bg-inset-30 border border-white/10 rounded-lg text-xs text-white px-2 py-0.5 mt-0.5 focus:outline-none w-full"
                                            />
                                            <DateHint value={formData.date} />
                                        </>
                                    ) : (
                                        <p className="text-sm font-medium text-zinc-200">{formatShortDate(receipt.date)}</p>
                                    )}
                                </div>
                            </div>

                            {/* Creador */}
                            <div className="flex items-center gap-3 p-3 bg-inset-20 rounded-xl border border-white/5">
                                <User className="w-5 h-5 text-zinc-500 flex-shrink-0" />
                                <div className="flex-1 min-w-0">
                                    <span className="text-[10px] text-zinc-500 uppercase tracking-wider block">Colaborador</span>
                                    <p className="text-sm font-medium text-zinc-200 truncate" title={receipt.worker_email}>
                                        {getWorkerName(receipt.worker_email)}
                                    </p>
                                </div>
                            </div>

                            {/* RUT Comercio */}
                            <div className="flex items-center gap-3 p-3 bg-inset-20 rounded-xl border border-white/5">
                                <Tag className="w-5 h-5 text-zinc-500 flex-shrink-0" />
                                <div className="flex-1 min-w-0">
                                    <span className="text-[10px] text-zinc-500 uppercase tracking-wider block">RUT Proveedor</span>
                                    {isEditing ? (
                                        <input 
                                            name="merchant_rut"
                                            value={formData.merchant_rut}
                                            onChange={handleInputChange}
                                            className="bg-inset-30 border border-white/10 rounded-lg text-xs text-white px-2 py-0.5 mt-0.5 focus:outline-none w-full"
                                            placeholder="12.345.678-9"
                                        />
                                    ) : (
                                        <p className="text-sm font-medium text-zinc-200">{receipt.merchant_rut || 'Sin RUT'}</p>
                                    )}
                                </div>
                            </div>

                            {/* Tipo Documento */}
                            <div className="flex items-center gap-3 p-3 bg-inset-20 rounded-xl border border-white/5">
                                <Tag className="w-5 h-5 text-zinc-500 flex-shrink-0" />
                                <div className="flex-1 min-w-0">
                                    <span className="text-[10px] text-zinc-500 uppercase tracking-wider block">Documento</span>
                                    {isEditing ? (
                                        <div className="flex gap-1 mt-0.5">
                                            <select 
                                                name="document_type"
                                                value={formData.document_type}
                                                onChange={handleInputChange}
                                                className="bg-inset-30 border border-white/10 rounded-lg text-[10px] text-white p-1 focus:outline-none"
                                            >
                                                <option value="boleta">Boleta</option>
                                                <option value="factura">Factura</option>
                                                <option value="boleta de honorarios">Boleta de Honorarios</option>
                                                <option value="comprobante de pago">Comprobante de Pago</option>
                                                <option value="otro">Otro</option>
                                            </select>
                                            <input 
                                                name="document_number"
                                                value={formData.document_number}
                                                onChange={handleInputChange}
                                                className="bg-inset-30 border border-white/10 rounded-lg text-xs text-white px-2 py-0.5 focus:outline-none w-full"
                                                placeholder="N° Folio"
                                            />
                                        </div>
                                    ) : (
                                        <p className="text-sm font-medium text-zinc-200 capitalize">
                                            {receipt.document_type || 'Boleta'} {receipt.document_number ? `Nº ${receipt.document_number}` : ''}
                                        </p>
                                    )}
                                </div>
                            </div>

                            {/* Categoría */}
                            <div className="flex items-center gap-3 p-3 bg-inset-20 rounded-xl border border-white/5">
                                <FolderOpen className="w-5 h-5 text-zinc-500 flex-shrink-0" />
                                <div className="flex-1 min-w-0">
                                    <span className="text-[10px] text-zinc-500 uppercase tracking-wider block">Categoría</span>
                                    {isEditing ? (
                                        <select 
                                            name="category"
                                            value={formData.category}
                                            onChange={handleInputChange}
                                            className="bg-inset-30 border border-white/10 rounded-lg text-xs text-white px-2 py-0.5 mt-0.5 focus:outline-none w-full"
                                        >
                                            {categories.map(cat => (
                                                <option key={cat.id} value={cat.name}>{cat.name}</option>
                                            ))}
                                        </select>
                                    ) : (
                                        <p className="text-sm font-medium text-zinc-200">{receipt.category}</p>
                                    )}
                                </div>
                            </div>

                            {/* Proyecto Carpeta */}
                            <div className="flex items-center gap-3 p-3 bg-inset-20 rounded-xl border border-white/5">
                                <FolderOpen className="w-5 h-5 text-zinc-500 flex-shrink-0" />
                                <div className="flex-1 min-w-0">
                                    <span className="text-[10px] text-zinc-500 uppercase tracking-wider block">Proyecto</span>
                                    {isEditing ? (
                                        <select 
                                            name="project_id"
                                            value={formData.project_id}
                                            onChange={handleInputChange}
                                            className="bg-inset-30 border border-white/10 rounded-lg text-xs text-white px-2 py-0.5 mt-0.5 focus:outline-none w-full"
                                        >
                                            <option value="">Gasto Genérico</option>
                                            {projects.map(proj => (
                                                <option key={proj.id} value={proj.id}>{proj.name}</option>
                                            ))}
                                        </select>
                                    ) : (
                                        <p className="text-sm font-medium text-zinc-200">
                                            {receipt.projects?.name || 'Gasto Genérico'}
                                        </p>
                                    )}
                                </div>
                            </div>

                            {/* Ubicación Geolocalizada */}
                            <div className="flex items-center gap-3 p-3 bg-inset-20 rounded-xl border border-white/5 sm:col-span-2">
                                <MapPin className="w-5 h-5 text-zinc-500 flex-shrink-0" />
                                <div className="flex-1 min-w-0">
                                    <span className="text-[10px] text-zinc-500 uppercase tracking-wider block">Ubicación Registrada</span>
                                    {isEditing ? (
                                        <input 
                                            name="location"
                                            value={formData.location}
                                            onChange={handleInputChange}
                                            className="bg-inset-30 border border-white/10 rounded-lg text-xs text-white px-2 py-0.5 mt-0.5 focus:outline-none w-full"
                                            placeholder="Dirección o Coordenadas Lat, Lng"
                                        />
                                    ) : (
                                        receipt.location ? (
                                            <a 
                                                href={receipt.location.trim().startsWith('http') ? receipt.location.trim() : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(receipt.location.trim())}`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-brand hover:text-brand-strong text-sm font-medium flex items-center gap-1 mt-0.5 truncate"
                                            >
                                                {receipt.location} <Eye className="w-3.5 h-3.5 flex-shrink-0" />
                                            </a>
                                        ) : (
                                            <p className="text-sm font-medium text-zinc-500">Sin geolocalización registrada</p>
                                        )
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Edit Action Buttons */}
                        {isEditing && (
                            <div className="flex justify-end gap-3 pt-2">
                                <button 
                                    type="button" 
                                    onClick={() => {
                                        setIsEditing(false);
                                        setFormData({
                                            merchant: receipt.merchant || '',
                                            merchant_rut: receipt.merchant_rut || '',
                                            document_type: receipt.document_type || 'boleta',
                                            document_number: receipt.document_number || '',
                                            amount: receipt.amount || '',
                                            date: receipt.date || '',
                                            category: receipt.category || '',
                                            project_id: receipt.project_id || '',
                                            location: receipt.location || ''
                                        });
                                    }} 
                                    className="px-4 py-2 border border-white/10 rounded-xl text-zinc-400 hover:text-white transition text-xs font-semibold"
                                >
                                    Cancelar
                                </button>
                                <button 
                                    type="submit" 
                                    disabled={isSaving}
                                    className="px-4 py-2 bg-[#8CC63F] hover:bg-[#3EAE49] text-[#121D38] rounded-xl text-xs font-bold transition flex items-center gap-1.5 disabled:opacity-50"
                                >
                                    {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                    Guardar Cambios
                                </button>
                            </div>
                        )}
                    </form>

                    {/* Forma de reembolso */}
                    {receipt.status === 'Reembolsado' && (
                        <div className="px-6 py-5 border-b border-white/5 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <h4 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                                    <CreditCard className="w-4 h-4 text-brand" />
                                    Reembolso
                                </h4>
                                {(isAdminUser || canManagePayments) && (
                                    <button
                                        type="button"
                                        onClick={() => setShowReimburseModal(true)}
                                        className="text-[11px] font-semibold text-brand hover:underline"
                                    >
                                        {methodKey(receipt) === UNSET_METHOD ? 'Registrar forma' : 'Cambiar'}
                                    </button>
                                )}
                            </div>
                            <div className="text-xs bg-card-30 border border-white/5 rounded-xl px-3 py-2.5 space-y-1">
                                {methodKey(receipt) === UNSET_METHOD ? (
                                    <p className="text-amber-400">Forma de reembolso sin registrar.</p>
                                ) : (
                                    <p className="text-sm font-semibold text-white">{methodLabel(receipt.reimbursement_method)}</p>
                                )}
                                {receipt.reimbursed_at && <p className="text-zinc-400">Fecha: {formatShortDate(receipt.reimbursed_at)}</p>}
                                {receipt.reimbursed_by && <p className="text-zinc-500">Registrado por {receipt.reimbursed_by}</p>}
                                {receipt.reimbursement_note && <p className="text-zinc-400 break-words">Nota: {receipt.reimbursement_note}</p>}
                            </div>
                        </div>
                    )}

                    {/* Comprobante(s) de Pago Asociado(s) */}
                    <div className="px-6 py-5 border-b border-white/5 space-y-3">
                        <h4 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                            <Landmark className="w-4 h-4 text-brand" />
                            {linkedPayments.length > 1
                                ? `Comprobantes de Pago (${linkedPayments.length})`
                                : 'Comprobante de Pago'}
                        </h4>

                        {linkedPayments.length > 0 && (
                            <div className={`rounded-xl px-3 py-2.5 border text-xs ${balance.isPartial
                                ? 'bg-amber-500/10 border-amber-500/30'
                                : 'bg-emerald-500/10 border-emerald-500/25'
                                }`}>
                                <div className="flex items-center justify-between gap-3">
                                    <span className={balance.isPartial ? 'text-amber-300' : 'text-emerald-300'}>
                                        {balance.isPartial ? 'Pagado parcialmente' : 'Pagado por completo'}
                                    </span>
                                    <span className="text-white font-medium">
                                        ${balance.paid.toLocaleString('es-CL')} de ${balance.total.toLocaleString('es-CL')}
                                    </span>
                                </div>
                                {balance.isPartial && (
                                    <p className="text-amber-400/90 text-[11px] mt-1">
                                        Saldo pendiente: ${balance.remaining.toLocaleString('es-CL')}
                                    </p>
                                )}
                            </div>
                        )}

                        {linkedPayments.length === 0 ? (
                            <div className="text-xs text-zinc-500 bg-card-30 border border-white/5 rounded-xl px-3 py-2.5">
                                {receipt.status !== 'Reembolsado'
                                    ? 'Sin comprobante de pago asociado todavía.'
                                    : methodKey(receipt) === 'transferencia' || methodKey(receipt) === UNSET_METHOD
                                        ? 'Marcado como reembolsado, pero aún no tiene un comprobante de pago asociado.'
                                        : 'No requiere comprobante de transferencia.'}
                            </div>
                        ) : (
                            linkedPayments.map((payment: any) => {
                                const source = PAYMENT_SOURCE_LABELS[payment.source] || PAYMENT_SOURCE_LABELS.manual;
                                const SourceIcon = source.icon;
                                const isProofPdf = payment.file_type === 'pdf';
                                return (
                                    <div key={payment.id} className="bg-card-30 border border-emerald-500/20 rounded-xl p-3 flex gap-3">
                                        <a
                                            href={payment.file_url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="w-20 h-20 shrink-0 rounded-lg overflow-hidden border border-white/5 bg-zinc-950/40 flex items-center justify-center hover:border-[#8CC63F]/40 transition"
                                            title="Abrir comprobante en una pestaña nueva"
                                        >
                                            {isProofPdf ? (
                                                <FileText className="w-7 h-7 text-zinc-500" />
                                            ) : (
                                                <img
                                                    src={payment.file_url}
                                                    alt="Comprobante de pago"
                                                    className="w-full h-full object-cover"
                                                />
                                            )}
                                        </a>
                                        <div className="min-w-0 flex-1 space-y-1">
                                            <p className="text-sm font-semibold text-white">
                                                {payment.amount_applied != null
                                                    ? `$${Number(payment.amount_applied).toLocaleString('es-CL')}`
                                                    : payment.amount
                                                        ? `$${Number(payment.amount).toLocaleString('es-CL')}`
                                                        : 'Monto no informado'}
                                                {payment.amount_applied != null
                                                    && payment.amount != null
                                                    && Number(payment.amount_applied) !== Number(payment.amount) && (
                                                        <span className="text-[11px] font-normal text-zinc-500">
                                                            {' '}(de una transferencia de ${Number(payment.amount).toLocaleString('es-CL')})
                                                        </span>
                                                    )}
                                            </p>
                                            <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                                                <SourceIcon className="w-3 h-3" />
                                                {source.label}
                                            </p>
                                            <p className="text-[11px] text-zinc-500">
                                                {payment.paid_at
                                                    ? `Pagado el ${payment.paid_at}`
                                                    : `Recibido el ${new Date(payment.created_at).toLocaleDateString('es-CL')}`}
                                            </p>
                                            <a
                                                href={payment.file_url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-[11px] text-brand hover:underline inline-flex items-center gap-1"
                                            >
                                                <ExternalLink className="w-3 h-3" />
                                                Ver comprobante completo
                                            </a>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {/* Timeline (Reimbursement Logs) & Comments Tabs */}
                    <div className="flex-1 flex flex-col bg-card-20">
                        {/* Headers */}
                        <div className="grid grid-cols-2 border-b border-white/5 text-center text-xs">
                            <div className="py-3 font-semibold text-zinc-200 border-r border-white/5 flex items-center justify-center gap-1.5">
                                <History className="w-4 h-4 text-brand" /> Historial de Reembolso
                            </div>
                            <div className="py-3 font-semibold text-zinc-200 flex items-center justify-center gap-1.5">
                                <MessageSquare className="w-4 h-4 text-brand" /> Comentarios ({comments.length})
                            </div>
                        </div>

                        {/* Panes side-by-side or scrollable */}
                        <div className="grid grid-cols-1 md:grid-cols-2 flex-1 min-h-[300px]">
                            {/* 1. History Pane */}
                            <div className="p-4 border-b md:border-b-0 md:border-r border-white/5 overflow-y-auto max-h-[320px] space-y-4">
                                {isLoadingLogs ? (
                                    <div className="text-center py-12 text-zinc-500 text-xs">
                                        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-brand" />
                                        Cargando logs...
                                    </div>
                                ) : (
                                    <div className="relative border-l border-white/10 ml-2.5 pl-5 space-y-5 py-2">
                                        {/* Evento inicial virtual: Creación */}
                                        <div className="relative">
                                            <div className="absolute -left-[26px] top-1.5 w-3 h-3 rounded-full bg-blue-500 border border-app"></div>
                                            <span className="text-[10px] text-zinc-500 block">
                                                {new Date(receipt.created_at || new Date()).toLocaleString('es-CL')}
                                            </span>
                                            <p className="text-xs font-semibold text-zinc-200 mt-0.5">Creación del gasto</p>
                                            <span className="text-[10px] text-zinc-400">
                                                Registrado por {getWorkerName(receipt.worker_email)}
                                            </span>
                                        </div>

                                        {/* Logs de auditoría reales en la base de datos */}
                                        {auditLogs.map((log) => {
                                            let dotColor = 'bg-[#8CC63F]';
                                            if (log.action.includes('Rechazo') || log.action.includes('Eliminar')) dotColor = 'bg-red-500';
                                            if (log.action.includes('Editar')) dotColor = 'bg-yellow-500';
                                            if (log.action.includes('Comentario')) dotColor = 'bg-zinc-500';

                                            return (
                                                <div key={log.id} className="relative">
                                                    <div className={`absolute -left-[26px] top-1.5 w-3 h-3 rounded-full ${dotColor} border border-app`}></div>
                                                    <span className="text-[10px] text-zinc-500 block">
                                                        {new Date(log.created_at).toLocaleString('es-CL')}
                                                    </span>
                                                    <p className="text-xs font-semibold text-zinc-200 mt-0.5">{log.action}</p>
                                                    <span className="text-[10px] text-zinc-400 block whitespace-pre-wrap leading-tight mt-0.5">
                                                        {log.details}
                                                    </span>
                                                    <span className="text-[9px] text-zinc-500 uppercase tracking-wider block mt-1">
                                                        Por: {getWorkerName(log.user_email)}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* 2. Comments Pane */}
                            <div className="p-4 flex flex-col max-h-[320px]">
                                <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                                    {isLoadingComments ? (
                                        <div className="text-center py-12 text-zinc-500 text-xs">
                                            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-brand" />
                                            Cargando comentarios...
                                        </div>
                                    ) : commentsLoadFailed ? (
                                        <div className="text-center py-12 text-xs space-y-2">
                                            <p className="text-red-400 font-medium">No se pudieron cargar los comentarios.</p>
                                            <button type="button" onClick={fetchComments} className="font-semibold text-brand hover:text-brand-strong transition-colors">
                                                Reintentar
                                            </button>
                                        </div>
                                    ) : comments.length === 0 ? (
                                        <div className="text-center py-12 text-zinc-500 text-xs">
                                            No hay comentarios de auditoría aún. Escribe el primero abajo.
                                        </div>
                                    ) : (
                                        comments.map((comment) => (
                                            <div key={comment.id} className="bg-inset-30 p-3 rounded-2xl border border-white/5 space-y-1.5">
                                                <div className="flex justify-between items-center text-[10px]">
                                                    <span className="font-semibold text-zinc-300">
                                                        {getWorkerName(comment.user_email)}
                                                    </span>
                                                    <span className="text-zinc-500">
                                                        {new Date(comment.created_at).toLocaleString('es-CL', {
                                                            day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
                                                        })}
                                                    </span>
                                                </div>
                                                <p className="text-xs text-zinc-300 leading-normal whitespace-pre-wrap">{comment.comment}</p>
                                            </div>
                                        ))
                                    )}
                                    <div ref={commentsEndRef} />
                                </div>

                                {/* Form Add Comment (requiere poder aprobar: admin o aprobador) */}
                                {canApprove && (
                                    <form onSubmit={handleCommentSubmit} className="mt-3 flex gap-2">
                                        <input
                                            type="text"
                                            value={newComment}
                                            onChange={(e) => setNewComment(e.target.value)}
                                            placeholder="Escribe un comentario..."
                                            disabled={isCommenting}
                                            className="flex-1 bg-inset-40 border border-white/10 rounded-xl px-3 py-2 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-[#8CC63F] outline-none"
                                        />
                                        <button
                                            type="submit"
                                            disabled={isCommenting || !newComment.trim()}
                                            className="p-2 bg-[#8CC63F] hover:bg-[#3EAE49] text-[#121D38] rounded-xl transition disabled:opacity-50"
                                        >
                                            {isCommenting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                                        </button>
                                    </form>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Bottom Sticky Action Buttons (no disponibles en modo visor) */}
                    {(canApprove || (canManagePayments && receipt.status === 'Aprobado por Supervisor')) && (
                    <div className="p-6 bg-inset-20 border-t border-white/5 flex flex-wrap gap-2 items-center justify-between mt-auto">
                        <div className="flex gap-2">
                            {/* Editar / Eliminar: solo admin */}
                            {isAdminUser && !isEditing && (
                                <button
                                    onClick={() => setIsEditing(true)}
                                    className="flex items-center gap-1.5 border border-white/10 hover:bg-white/5 text-zinc-300 hover:text-white px-4 py-2.5 rounded-xl text-xs font-semibold transition"
                                >
                                    <Edit className="w-4 h-4" /> Editar
                                </button>
                            )}

                            {isAdminUser && (
                                <button
                                    onClick={handleDeleteClick}
                                    className="flex items-center gap-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/25 px-4 py-2.5 rounded-xl text-xs font-semibold transition"
                                >
                                    <Trash2 className="w-4 h-4" /> Eliminar
                                </button>
                            )}
                        </div>

                        {/* Status Transitions */}
                        <div className="flex gap-2">
                            {/* Aprobación / Rechazo: admin o aprobador */}
                            {canApprove && (receipt.status === 'Pendiente' || !receipt.status) && (
                                <>
                                    <button
                                        onClick={() => handleStatusChange('Aprobado por Supervisor')}
                                        disabled={isActionLoading !== null}
                                        className="flex items-center gap-1.5 bg-blue-500 hover:bg-blue-600 text-on-accent px-4 py-2.5 rounded-xl text-xs font-bold transition disabled:opacity-50"
                                    >
                                        {isActionLoading === 'Aprobado por Supervisor' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                                        Aprobar
                                    </button>

                                    <button
                                        onClick={() => setIsRejecting(true)}
                                        disabled={isActionLoading !== null}
                                        className="flex items-center gap-1.5 bg-red-500 hover:bg-red-600 text-on-accent px-4 py-2.5 rounded-xl text-xs font-bold transition disabled:opacity-50"
                                    >
                                        <XCircle className="w-4 h-4" />
                                        Rechazar
                                    </button>
                                </>
                            )}

                            {/* Reembolso: acción financiera, admin o pagador */}
                            {(isAdminUser || canManagePayments) && receipt.status === 'Aprobado por Supervisor' && (
                                <button
                                    onClick={handleReimburseClick}
                                    disabled={isActionLoading !== null}
                                    className="flex items-center gap-1.5 bg-[#8CC63F] hover:bg-[#3EAE49] text-[#121D38] px-4 py-2.5 rounded-xl text-xs font-bold transition disabled:opacity-50 animate-pulse"
                                >
                                    {isActionLoading === 'Reembolsado' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
                                    Reembolsar
                                </button>
                            )}

                            {/* Revertir: admin o aprobador */}
                            {canApprove && receipt.status && receipt.status !== 'Pendiente' && (
                                <button
                                    onClick={() => {
                                        if (window.confirm('¿Estás seguro de revertir el estado de este recibo a Pendiente?')) {
                                            handleStatusChange('Pendiente');
                                        }
                                    }}
                                    disabled={isActionLoading !== null}
                                    className="flex items-center gap-1.5 bg-zinc-600 hover:bg-zinc-700 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition disabled:opacity-50"
                                >
                                    {isActionLoading === 'Pendiente' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                                    Revertir a Pendiente
                                </button>
                            )}
                        </div>
                    </div>
                    )}
                </div>
            </div>

            {/* Local Rejection dialog overlay */}
            {isRejecting && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-surface border border-white/10 rounded-3xl w-full max-w-md p-6 shadow-2xl animate-in scale-in duration-200">
                        <h3 className="text-lg font-bold text-white mb-2 flex items-center gap-2">
                            <XCircle className="w-5 h-5 text-red-400" /> Rechazar Reembolso
                        </h3>
                        <p className="text-xs text-zinc-400 mb-4">
                            Por favor, describe con detalle el motivo del rechazo del recibo para que el colaborador esté al tanto.
                        </p>
                        <textarea
                            value={rejectionReason}
                            onChange={(e) => setRejectionReason(e.target.value)}
                            className="w-full bg-inset-40 border border-white/10 text-white rounded-xl p-3 focus:outline-none focus:ring-1 focus:ring-red-500/50 min-h-[100px] mb-6 text-xs outline-none"
                            placeholder="Ej: La foto no es legible o el monto ingresado no concuerda con el comprobante adjunto."
                        />
                        <div className="flex gap-3 justify-end text-xs font-semibold">
                            <button
                                onClick={() => { setIsRejecting(false); setRejectionReason(''); }}
                                className="px-4 py-2 text-zinc-400 hover:text-white transition"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={() => handleStatusChange('Rechazado', rejectionReason)}
                                disabled={!rejectionReason.trim() || isActionLoading !== null}
                                className="px-4 py-2 bg-red-500 hover:bg-red-600 text-on-accent rounded-xl transition disabled:opacity-50 flex items-center gap-1.5"
                            >
                                {isActionLoading === 'Rechazado' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                Confirmar Rechazo
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showReimburseModal && (
                <ReimburseModal
                    receipts={[receipt]}
                    onClose={() => setShowReimburseModal(false)}
                    onSaved={handleReimbursed}
                    onAssociated={async () => {
                        await onRequestRefresh?.();
                        setShowReimburseModal(false);
                    }}
                />
            )}
        </div>
    );
}
