-- Emergencia: si algo de la app deja de funcionar tras migracion-seguridad.sql,
-- esto vuelve a permitir las operaciones a cualquier sesión iniciada.
-- NO restablece el listado anónimo de archivos.
BEGIN;

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['receipts','payments','payment_receipts','projects','categories','receipt_comments','audit_logs','deleted_records']
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS temporal_abierta ON public.%I', t);
        EXECUTE format('CREATE POLICY temporal_abierta ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)', t);
    END LOOP;
END $$;

DROP POLICY IF EXISTS temporal_archivos ON storage.objects;
CREATE POLICY temporal_archivos ON storage.objects FOR ALL TO authenticated
    USING (bucket_id IN ('receipts','payment-proofs'))
    WITH CHECK (bucket_id IN ('receipts','payment-proofs'));

COMMIT;
