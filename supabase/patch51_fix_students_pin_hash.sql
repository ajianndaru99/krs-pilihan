-- ==============================================================================
-- PATCH 51: PERBAIKAN KOLOM pin_hash TABEL students & RPC admin_import_students()
-- Sistem Pemilihan KRS Mata Kuliah Pilihan — FAPERTA INSTIPER Yogyakarta
-- ==============================================================================
-- Penyebab galat:
--   Database awal yang memakai skema dasar sebelum full_schema.sql belum memiliki
--   kolom students.pin_hash, sehingga impor Excel / tambah manual mahasiswa
--   gagal dengan pesan: 'column "pin_hash" of relation "students" does not exist'.
--
-- Solusi:
--   1. Pastikan ekstensi pgcrypto & seluruh kolom opsional tabel students tersedia.
--   2. Perbarui RPC admin_import_students() agar aman untuk impor massal & manual.
-- ==============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

ALTER TABLE public.students ADD COLUMN IF NOT EXISTS pin TEXT;
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS pin_hash TEXT;
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS email_terkirim BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION public.admin_import_students(p_students JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_item JSONB;
    v_inserted INT := 0;
    v_updated INT := 0;
    v_nim TEXT;
    v_nama TEXT;
    v_kelas TEXT;
    v_pin TEXT;
    v_pin_hash TEXT;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF p_students IS NULL OR jsonb_typeof(p_students) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Format data impor mahasiswa tidak valid.');
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_students) LOOP
        v_nim := trim(COALESCE(v_item->>'nim', ''));
        v_nama := trim(COALESCE(v_item->>'nama', ''));
        v_kelas := NULLIF(trim(COALESCE(v_item->>'kelas', '')), '');
        v_pin := COALESCE(NULLIF(trim(COALESCE(v_item->>'pin', '')), ''), right(v_nim, 4));

        CONTINUE WHEN v_nim = '' OR v_nama = '';

        v_pin_hash := encode(digest(v_pin, 'sha256'), 'hex');

        IF EXISTS (SELECT 1 FROM public.students WHERE nim = v_nim) THEN
            UPDATE public.students
            SET nama = v_nama,
                kelas = COALESCE(v_kelas, kelas),
                pin_hash = v_pin_hash
            WHERE nim = v_nim;
            v_updated := v_updated + 1;
        ELSE
            INSERT INTO public.students (nim, nama, kelas, pin_hash)
            VALUES (v_nim, v_nama, v_kelas, v_pin_hash);
            v_inserted := v_inserted + 1;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('ok', true, 'inserted', v_inserted, 'updated', v_updated);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_import_students(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_import_students(JSONB) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_import_students(JSONB) TO authenticated;

COMMIT;
