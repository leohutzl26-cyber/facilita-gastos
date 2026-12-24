-- Permisos por rol. Ejecutar en el SQL Editor de Supabase DESPUÉS de migrar los
-- roles (scripts/migrar-roles.js) y de desplegar el código que los usa.
-- Para volver atrás: scripts/deshacer-seguridad.sql

BEGIN;

-- Rol de quien consulta, leído del token (app_metadata no lo puede editar el usuario)
CREATE OR REPLACE FUNCTION public.app_role() RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT CASE
        WHEN (auth.jwt() -> 'app_metadata' ->> 'is_suspended') = 'true' THEN 'suspendido'
        ELSE COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', 'colaborador')
    END
$$;

-- Quitar las reglas actuales de las tablas de la app (permitían todo a cualquier sesión)
DO $$
DECLARE p record;
BEGIN
    FOR p IN
        SELECT tablename, policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename IN
            ('receipts','payments','payment_receipts','projects','categories','receipt_comments','audit_logs','deleted_records')
    LOOP
        EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
    END LOOP;

    FOR p IN
        SELECT policyname FROM pg_policies
        WHERE schemaname = 'storage' AND tablename = 'objects'
          AND (COALESCE(qual, '') || COALESCE(with_check, '')) ~ '''(receipts|payment-proofs)'''
    LOOP
        EXECUTE format('DROP POLICY %I ON storage.objects', p.policyname);
    END LOOP;
END $$;

ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipt_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deleted_records ENABLE ROW LEVEL SECURITY;

-- Gastos: cada colaborador ve y crea los suyos; el panel ve todos
CREATE POLICY receipts_select ON public.receipts FOR SELECT TO authenticated
    USING (public.app_role() IN ('admin','aprobador','pagador','visor')
           OR (worker_id = auth.uid() AND public.app_role() <> 'suspendido'));
CREATE POLICY receipts_insert ON public.receipts FOR INSERT TO authenticated
    WITH CHECK (public.app_role() = 'admin'
                OR (worker_id = auth.uid() AND public.app_role() <> 'suspendido'
                    AND COALESCE(status, 'Pendiente') = 'Pendiente' AND reimbursement_method IS NULL));
CREATE POLICY receipts_update ON public.receipts FOR UPDATE TO authenticated
    USING (public.app_role() IN ('admin','aprobador','pagador'))
    WITH CHECK (public.app_role() IN ('admin','aprobador','pagador'));
CREATE POLICY receipts_delete ON public.receipts FOR DELETE TO authenticated
    USING (public.app_role() = 'admin');

-- Comprobantes de pago: los ve el panel, los gestiona admin o pagador
CREATE POLICY payments_select ON public.payments FOR SELECT TO authenticated
    USING (public.app_role() IN ('admin','aprobador','pagador','visor'));
CREATE POLICY payments_write ON public.payments FOR ALL TO authenticated
    USING (public.app_role() IN ('admin','pagador'))
    WITH CHECK (public.app_role() IN ('admin','pagador'));
CREATE POLICY payment_receipts_select ON public.payment_receipts FOR SELECT TO authenticated
    USING (public.app_role() IN ('admin','aprobador','pagador','visor'));
CREATE POLICY payment_receipts_write ON public.payment_receipts FOR ALL TO authenticated
    USING (public.app_role() IN ('admin','pagador'))
    WITH CHECK (public.app_role() IN ('admin','pagador'));

-- Proyectos y categorías: los leen todos, los cambia el admin
CREATE POLICY projects_select ON public.projects FOR SELECT TO authenticated
    USING (public.app_role() <> 'suspendido');
CREATE POLICY projects_admin ON public.projects FOR ALL TO authenticated
    USING (public.app_role() = 'admin') WITH CHECK (public.app_role() = 'admin');
CREATE POLICY categories_select ON public.categories FOR SELECT TO authenticated
    USING (public.app_role() <> 'suspendido');
CREATE POLICY categories_admin ON public.categories FOR ALL TO authenticated
    USING (public.app_role() = 'admin') WITH CHECK (public.app_role() = 'admin');

-- Comentarios y auditoría: los lee el panel; los escribe el servidor
CREATE POLICY receipt_comments_select ON public.receipt_comments FOR SELECT TO authenticated
    USING (public.app_role() IN ('admin','aprobador','pagador','visor'));
CREATE POLICY audit_logs_select ON public.audit_logs FOR SELECT TO authenticated
    USING (public.app_role() IN ('admin','aprobador','pagador','visor'));
CREATE POLICY audit_logs_insert ON public.audit_logs FOR INSERT TO authenticated
    WITH CHECK (public.app_role() = 'admin');
CREATE POLICY deleted_records_admin ON public.deleted_records FOR ALL TO authenticated
    USING (public.app_role() = 'admin') WITH CHECK (public.app_role() = 'admin');

-- Archivos: sin listado anónimo. Los enlaces directos de la app siguen funcionando.
CREATE POLICY receipts_files_insert ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'receipts' AND public.app_role() <> 'suspendido');
CREATE POLICY proofs_files_insert ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'payment-proofs' AND public.app_role() IN ('admin','pagador'));
CREATE POLICY app_files_select ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id IN ('receipts','payment-proofs')
           AND (public.app_role() IN ('admin','pagador') OR owner_id = (SELECT auth.uid())::text));

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Resultado: las reglas que quedaron
SELECT schemaname, tablename, policyname, cmd FROM pg_policies
WHERE schemaname = 'public' OR (schemaname = 'storage' AND tablename = 'objects')
ORDER BY 1, 2, 3;
