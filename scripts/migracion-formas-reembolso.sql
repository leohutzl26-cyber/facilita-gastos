-- Formas de reembolso: ejecutar UNA vez en el SQL Editor de Supabase, ANTES de
-- desplegar el código que las usa.
-- https://supabase.com/dashboard/project/qdanwwehttjymevbvluc/sql/new

-- 1. Columnas nuevas (no modifican ningún dato existente)
ALTER TABLE public.receipts
    ADD COLUMN IF NOT EXISTS reimbursement_method TEXT,
    ADD COLUMN IF NOT EXISTS reimbursed_at DATE,
    ADD COLUMN IF NOT EXISTS reimbursed_by TEXT,
    ADD COLUMN IF NOT EXISTS reimbursement_note TEXT;

-- 2. Los gastos reembolsados que ya tienen comprobante fueron transferencias
UPDATE public.receipts r
SET reimbursement_method = 'transferencia',
    reimbursed_at = (
        SELECT max(COALESCE(p.paid_at, p.created_at::date))
        FROM public.payment_receipts pr
        JOIN public.payments p ON p.id = pr.payment_id
        WHERE pr.receipt_id = r.id
    )
WHERE r.status = 'Reembolsado'
  AND r.reimbursement_method IS NULL
  AND EXISTS (SELECT 1 FROM public.payment_receipts pr WHERE pr.receipt_id = r.id);

-- 3. Que la API vea las columnas nuevas de inmediato
NOTIFY pgrst, 'reload schema';
