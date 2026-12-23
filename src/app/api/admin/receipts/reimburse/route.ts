import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { canManagePayments, isAdmin } from '@/utils/roles';
import { isReimbursementMethod, methodLabel } from '@/utils/reimbursement';
import { formatShortDate, todayISO } from '@/utils/expenseDate';

const getAdminSupabase = () => {
    return createSupabaseClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
};

const MAX_IDS = 1000;
const CHUNK = 100; // los filtros .in() viajan en la URL: listas largas se parten

const chunks = <T,>(list: T[]) =>
    Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));

// Registra el reembolso de uno o varios gastos (o corrige la forma de reembolso
// de gastos que ya estaban Reembolsados).
export async function POST(request: Request) {
    const supabaseSession = await createClient();
    const { data: { user } } = await supabaseSession.auth.getUser();

    if (!user || !(isAdmin(user) || canManagePayments(user))) {
        return NextResponse.json({ error: 'No autorizado: se requiere rol de pagador o administrador.' }, { status: 401 });
    }

    try {
        const { ids, method, paidAt, note } = await request.json();

        if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_IDS) {
            return NextResponse.json({ error: `Selecciona entre 1 y ${MAX_IDS} gastos.` }, { status: 400 });
        }
        if (!isReimbursementMethod(method)) {
            return NextResponse.json({ error: 'Indica la forma de reembolso.' }, { status: 400 });
        }
        if (paidAt && (!/^\d{4}-\d{2}-\d{2}$/.test(paidAt) || Number.isNaN(Date.parse(paidAt)) || paidAt > todayISO())) {
            return NextResponse.json({ error: 'La fecha de reembolso no es válida o es futura.' }, { status: 400 });
        }

        const current: { id: string; status: string }[] = [];
        for (const part of chunks(ids as string[])) {
            const { data, error } = await supabaseSession.from('receipts').select('id, status').in('id', part);
            if (error) throw error;
            current.push(...(data || []));
        }

        // paidAt y note solo se tocan si vienen: al clasificar en bloque gastos
        // antiguos no se debe borrar lo que ya tuvieran.
        const fields: Record<string, string | null> = { reimbursement_method: method };
        if (paidAt !== undefined) fields.reimbursed_at = paidAt || null;
        if (note !== undefined) fields.reimbursement_note = String(note || '').trim().slice(0, 300) || null;

        const toPay = current.filter(r => r.status === 'Aprobado por Supervisor').map(r => r.id);
        const toFix = current.filter(r => r.status === 'Reembolsado').map(r => r.id);

        if (toPay.length === 0 && toFix.length === 0) {
            return NextResponse.json({ error: 'Solo se pueden reembolsar gastos aprobados.' }, { status: 400 });
        }

        const update = async (list: string[], values: Record<string, string | null>) => {
            for (const part of chunks(list)) {
                const { error } = await supabaseSession.from('receipts').update(values).in('id', part);
                if (error) throw error;
            }
        };

        // reimbursed_by es quien marcó el gasto como pagado; una corrección posterior no lo cambia.
        await update(toPay, { ...fields, status: 'Reembolsado', reimbursed_by: user.email ?? null });
        // En una selección mixta la fecha es la del pago de ahora: no se copia a los ya reembolsados.
        const correctedFields = { ...fields };
        if (toPay.length > 0) delete correctedFields.reimbursed_at;
        await update(toFix, correctedFields);

        const extra = [
            paidAt ? `fecha ${formatShortDate(paidAt)}` : '',
            fields.reimbursement_note ? `nota: ${fields.reimbursement_note}` : '',
        ].filter(Boolean).join(', ');
        const suffix = `${methodLabel(method)}${extra ? ` (${extra})` : ''}`;

        // Una línea de auditoría por gasto: el historial del detalle se busca por "ID <recibo>".
        const logs = [
            ...toPay.map(id => ({ user_email: user.email, action: 'Reembolso', details: `Recibo ID ${id} -> Estado: Reembolsado con ${suffix}` })),
            ...toFix.map(id => ({ user_email: user.email, action: 'Forma de Reembolso', details: `Recibo ID ${id} -> Forma de reembolso: ${methodLabel(method)}` })),
        ];
        const adminDbClient = getAdminSupabase();
        await adminDbClient.from('audit_logs').insert(logs);

        return NextResponse.json({
            success: true,
            paid: toPay,
            corrected: toFix,
            skipped: ids.length - toPay.length - toFix.length,
            fields,
            correctedFields,
            reimbursedBy: user.email,
        });
    } catch (error: any) {
        console.error('Error registrando reembolso:', error);
        return NextResponse.json({ error: error.message }, { status: 400 });
    }
}
