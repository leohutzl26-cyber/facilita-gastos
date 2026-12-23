import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { canApprove } from '@/utils/roles';
import { CLEARED_REIMBURSEMENT } from '@/utils/reimbursement';

const getAdminSupabase = () => {
    return createSupabaseClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
};

export async function PATCH(request: Request) {
    const supabaseSession = await createClient();
    const { data: { user } } = await supabaseSession.auth.getUser();

    if (!user) {
        return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    try {
        const { id, status, rejection_reason } = await request.json();

        if (!id || !status) {
            return NextResponse.json({ error: 'Datos incompletos' }, { status: 400 });
        }

        // El reembolso tiene su propia ruta (/reimburse) porque exige indicar la forma de pago.
        if (status === 'Reembolsado') {
            return NextResponse.json({ error: 'Para reembolsar un gasto debes indicar la forma de reembolso. Actualiza la página.' }, { status: 400 });
        }

        if (!canApprove(user)) {
            return NextResponse.json({ error: 'No autorizado para realizar este cambio de estado.' }, { status: 401 });
        }

        const updateData: any = { status, ...CLEARED_REIMBURSEMENT };
        if (rejection_reason !== undefined) {
            updateData.rejection_reason = rejection_reason;
        }

        const { data, error } = await supabaseSession
            .from('receipts')
            .update(updateData)
            .eq('id', id)
            .select();

        if (error) throw error;

        // Auditoría
        const adminDbClient = getAdminSupabase();
        await adminDbClient.from('audit_logs').insert([{
            user_email: user.email,
            action: 'Cambio Estado',
            details: `Recibo ID ${id} -> Estado: ${status}`
        }]);

        return NextResponse.json({ success: true, receipt: data[0] });
    } catch (error: any) {
        return NextResponse.json({ error: error.message }, { status: 400 });
    }
}
