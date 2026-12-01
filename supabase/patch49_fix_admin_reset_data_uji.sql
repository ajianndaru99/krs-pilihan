-- ==============================================================================
-- PATCH 49: PERBAIKI admin_reset_data_uji() (SAFEUPDATE, STATUS TERJADWAL & RESET PENUH)
-- Sistem Pemilihan KRS Mata Kuliah Pilihan — FAPERTA INSTIPER Yogyakarta
-- ==============================================================================
-- Penyebab reset data gagal sebelumnya:
--   1. Ekstensi pg-safeupdate di Supabase memblokir perintah DELETE tanpa klausa
--      WHERE ('DELETE requires a WHERE clause') pada tabel registrations, queue,
--      dan access_requests di dalam admin_reset_data_uji().
--   2. Pengecekan portal di admin_reset_data_uji() hanya membaca kolom mentah
--      settings.portal_open, bukan status efektif is_portal_effectively_open(),
--      sehingga menolak saat mode Terjadwal tampil TUTUP namun kolom portal_open
--      masih bernilai true.
--   3. Overload fungsi admin_reset_data_uji() tanpa parameter dari Patch 9 masih
--      bisa tertinggal bersama versi 1 parameter dari Patch 10.
--   4. Kolom email, email_terkirim, student_complaints, dan system_logs hasil
--      simulasi juga perlu dibersihkan tuntas sebelum hari-H.
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.admin_reset_data_uji();
DROP FUNCTION IF EXISTS public.admin_reset_data_uji(TEXT);

CREATE OR REPLACE FUNCTION public.admin_reset_data_uji(p_confirm_code TEXT DEFAULT '')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_settings RECORD;
    v_now TIMESTAMPTZ := now();
    v_effective_open BOOLEAN := false;
    v_deleted_reg INT := 0;
    v_deleted_queue INT := 0;
    v_deleted_req INT := 0;
    v_deleted_complaints INT := 0;
    v_deleted_students INT := 0;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    SELECT * INTO v_settings FROM public.settings WHERE id = 1;
    v_effective_open := public.is_portal_effectively_open(
        v_settings.portal_mode,
        v_settings.portal_open,
        v_settings.scheduled_open_at,
        v_settings.scheduled_close_at,
        v_now
    );

    IF v_effective_open THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Gagal: Portal harus dalam status TUTUP sebelum melakukan reset data uji.');
    END IF;

    IF trim(COALESCE(p_confirm_code, '')) <> 'RESET-DATA-UJI-SEKARANG' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Kode konfirmasi salah. Masukkan "RESET-DATA-UJI-SEKARANG" untuk melanjutkan.');
    END IF;

    -- 1. Hapus seluruh pendaftaran simulasi (memakai WHERE eksplisit agar lolos pg-safeupdate)
    WITH del_reg AS (
        DELETE FROM public.registrations WHERE id IS NOT NULL RETURNING 1
    )
    SELECT count(*)::INT INTO v_deleted_reg FROM del_reg;

    -- 2. Hapus seluruh antrian dan token sesi simulasi
    WITH del_q AS (
        DELETE FROM public.queue WHERE token IS NOT NULL RETURNING 1
    )
    SELECT count(*)::INT INTO v_deleted_queue FROM del_q;

    -- 3. Hapus seluruh pengajuan akses simulasi
    WITH del_req AS (
        DELETE FROM public.access_requests WHERE id IS NOT NULL RETURNING 1
    )
    SELECT count(*)::INT INTO v_deleted_req FROM del_req;

    -- 4. Hapus seluruh laporan kendala simulasi
    WITH del_comp AS (
        DELETE FROM public.student_complaints WHERE id IS NOT NULL RETURNING 1
    )
    SELECT count(*)::INT INTO v_deleted_complaints FROM del_comp;

    -- 5. Hapus seluruh log aktivitas uji coba
    DELETE FROM public.system_logs WHERE id IS NOT NULL;

    -- 6. Hapus mahasiswa dummy pola uji coba saja; pertahankan data master mahasiswa asli
    WITH del_stud AS (
        DELETE FROM public.students
        WHERE nim ~ '^21102110[0-9]{2}$'
           OR nim LIKE 'DUMMY%'
        RETURNING 1
    )
    SELECT count(*)::INT INTO v_deleted_students FROM del_stud;

    -- 7. Reset status pendaftaran & email arsip simulasi pada mahasiswa master yang tersisa
    UPDATE public.students
    SET registered_at = NULL,
        email = NULL,
        email_terkirim = FALSE
    WHERE registered_at IS NOT NULL
       OR email IS NOT NULL
       OR email_terkirim = TRUE;

    -- 8. Pastikan portal_open dikunci false (jadwal terencana masa depan tetap aman bila mode scheduled)
    UPDATE public.settings
    SET portal_open = false,
        updated_at = v_now
    WHERE id = 1;

    INSERT INTO public.system_logs (level, event_type, nim, nama, pesan, detail)
    VALUES (
        'warning',
        'ADMIN_RESET_DATA_UJI',
        '-',
        'Administrator',
        format('Reset bersih data uji selesai (%s pendaftaran, %s antrian, %s dummy dihapus).', v_deleted_reg, v_deleted_queue, v_deleted_students),
        jsonb_build_object(
            'pendaftaran_dihapus', v_deleted_reg,
            'antrian_dihapus', v_deleted_queue,
            'pengajuan_dihapus', v_deleted_req,
            'kendala_dihapus', v_deleted_complaints,
            'mahasiswa_dummy_dihapus', v_deleted_students
        )
    );

    RETURN jsonb_build_object(
        'ok', true,
        'message', 'Data uji coba berhasil dibersihkan dengan sukses.',
        'pendaftaran_dihapus', v_deleted_reg,
        'antrian_dihapus', v_deleted_queue,
        'pengajuan_dihapus', v_deleted_req,
        'kendala_dihapus', v_deleted_complaints,
        'mahasiswa_dummy_dihapus', v_deleted_students
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_reset_data_uji(TEXT) TO authenticated;

-- Perbarui admin_clear_logs agar juga lolos pg-safeupdate (memiliki klausa WHERE)
CREATE OR REPLACE FUNCTION public.admin_clear_logs()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    DELETE FROM public.system_logs WHERE id IS NOT NULL;
    RETURN jsonb_build_object('ok', true, 'message', 'Seluruh riwayat log berhasil dibersihkan.');
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_clear_logs() TO authenticated;

COMMIT;
