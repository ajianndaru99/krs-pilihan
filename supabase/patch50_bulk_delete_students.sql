-- ==============================================================================
-- PATCH 50: HAPUS BANYAK DATA MAHASISWA SEKALIGUS (BULK DELETE ADMIN)
-- Sistem Pemilihan KRS Mata Kuliah Pilihan — FAPERTA INSTIPER Yogyakarta
-- ==============================================================================
-- Kegunaan:
--   Menambahkan RPC admin_delete_students_bulk(p_nims TEXT[]) agar admin dapat
--   menghapus banyak data mahasiswa sekaligus dalam 1 transaksi atomik:
--   - Membatalkan pendaftaran (registrations) terkait sehingga kuota kelas kembali
--   - Membersihkan sesi/antrian (queue) terkait
--   - Menghapus data mahasiswa di tabel students
--   - Mencatat audit log pada system_logs
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.admin_delete_students_bulk(p_nims TEXT[])
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_nims TEXT[];
    v_deleted_reg INT := 0;
    v_deleted_students INT := 0;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    SELECT ARRAY_AGG(DISTINCT trim(n))
    INTO v_clean_nims
    FROM unnest(COALESCE(p_nims, ARRAY[]::TEXT[])) AS n
    WHERE trim(COALESCE(n, '')) <> '';

    IF v_clean_nims IS NULL OR array_length(v_clean_nims, 1) IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Pilih minimal satu mahasiswa untuk dihapus.');
    END IF;

    -- 1. Hapus pendaftaran KRS terkait agar kursi kuota otomatis kembali
    WITH del_reg AS (
        DELETE FROM public.registrations
        WHERE nim = ANY(v_clean_nims)
        RETURNING 1
    )
    SELECT count(*)::INT INTO v_deleted_reg FROM del_reg;

    -- 2. Hapus sesi antrian terkait
    DELETE FROM public.queue
    WHERE nim = ANY(v_clean_nims);

    -- 3. Hapus data mahasiswa master
    WITH del_stud AS (
        DELETE FROM public.students
        WHERE nim = ANY(v_clean_nims)
        RETURNING 1
    )
    SELECT count(*)::INT INTO v_deleted_students FROM del_stud;

    INSERT INTO public.system_logs (level, event_type, nim, nama, pesan, detail)
    VALUES (
        'warning',
        'ADMIN_BULK_DELETE_STUDENTS',
        '-',
        'Administrator',
        format('Admin menghapus %s data mahasiswa sekaligus (%s baris pendaftaran dibatalkan).', v_deleted_students, v_deleted_reg),
        jsonb_build_object(
            'requested_count', array_length(v_clean_nims, 1),
            'deleted_students', v_deleted_students,
            'deleted_registrations', v_deleted_reg
        )
    );

    RETURN jsonb_build_object(
        'ok', true,
        'message', format('%s data mahasiswa berhasil dihapus.', v_deleted_students),
        'deleted_students', v_deleted_students,
        'deleted_registrations', v_deleted_reg
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_students_bulk(TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_delete_students_bulk(TEXT[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_students_bulk(TEXT[]) TO authenticated;

COMMIT;
