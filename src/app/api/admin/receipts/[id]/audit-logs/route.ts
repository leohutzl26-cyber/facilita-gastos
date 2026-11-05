import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { canViewAdminPanel } from '@/utils/roles';

// Sin caché en ningún nivel: el historial debe reflejar lo último que ocurrió con el gasto.
const getAdminSupabase = () => {
    return createSupabaseClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) } }
    );
};

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    const supabaseSession = await createClient();
    const { data: { user } } = await supabaseSession.auth.getUser();

    if (!user || !canViewAdminPanel(user)) {
        return NextResponse.json({ error: 'Unauthorized: Admin access required.' }, { status: 401 });
    }

    try {
        const resolvedParams = await context.params;
        const receiptId = resolvedParams.id;

        const adminSupabase = getAdminSupabase();

        // Buscamos todas las entradas de auditoría relacionadas con este recibo
        // Las entradas en audit_logs tienen "ID <receiptId>" en el campo details
        const { data: logs, error } = await adminSupabase
            .from('audit_logs')
            .select('*')
            .like('details', `%ID ${receiptId}%`)
            .order('created_at', { ascending: true });

        if (error) throw error;

        return NextResponse.json({ success: true, logs: logs || [] }, { headers: NO_STORE });
    } catch (error: any) {
        console.error("Error fetching audit logs for receipt:", error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
