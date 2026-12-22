-- ==============================================================================
-- PATCH 56: ALUR USULAN PRA-PENGISIAN SP & KONTROL EDIT PENUH ADMINISTRATOR
-- Sistem Pemilihan KRS — FAPERTA INSTIPER Yogyakarta
-- ==============================================================================
-- Ringkasan:
--   1. sp_cek_nim(): mengembalikan daftar usulan_saya & flag has_pending_usulan
--      agar setiap cek NIM menampilkan status pending atau pop-up hasil ACC/tolak.
--   2. sp_ajukan_matkul() & sp_daftar(): menolak usulan baru bila mahasiswa sudah
--      terdaftar SP, dan menahan submit sp_daftar() selama masih ada usulan pending.
--   3. admin_sp_tindaklanjuti_usulan() (9 parameter) & admin_sp_hapus_usulan():
--      kontrol penuh admin untuk ACC + buka/perbarui matkul SP (kode MK, nama resmi,
--      SKS resmi, kelas, kuota), tolak dengan catatan, edit ulang status/nama/SKS,
--      serta hapus usulan.
--   4. admin_sp_upsert_schedule(): tambah sekaligus edit jadwal pertemuan SP.
--   5. admin_sp_tandai_bayar(), admin_sp_ubah_pilihan_mahasiswa() (+ dispensasi SKS),
--      dan admin_sp_daftarkan_manual(): kekuasaan penuh admin atas data pendaftar SP.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. PERBARUI sp_cek_nim(): SERTAKAN RIWAYAT USULAN & STATUS PENDING NIM TERSEBUT
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sp_cek_nim(p_nim TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_nim TEXT := trim(COALESCE(p_nim, ''));
    v_student RECORD;
    v_settings RECORD;
    v_enroll RECORD;
    v_total_sks INT := 0;
    v_now TIMESTAMPTZ := now();
    v_portal_open BOOLEAN;
    v_usulan_saya JSONB;
    v_has_pending BOOLEAN := FALSE;
BEGIN
    IF v_clean_nim = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Silakan masukkan NIM Anda.');
    END IF;

    SELECT * INTO v_student FROM public.students WHERE nim = v_clean_nim;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM tidak ditemukan pada data mahasiswa. Hubungi admin apabila NIM Anda belum masuk sistem.');
    END IF;

    SELECT * INTO v_settings FROM public.sp_settings WHERE id = 1;
    v_portal_open := public.is_portal_effectively_open(
        v_settings.portal_mode,
        v_settings.portal_open,
        v_settings.scheduled_open_at,
        v_settings.scheduled_close_at,
        v_now
    );

    SELECT jsonb_agg(
        jsonb_build_object(
            'id', r.id,
            'nama_matkul', r.nama_matkul,
            'sks_usulan', r.sks_usulan,
            'catatan', COALESCE(r.catatan, ''),
            'status', r.status,
            'catatan_admin', COALESCE(r.catatan_admin, ''),
            'created_at', to_char(r.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS'),
            'resolved_at', CASE WHEN r.resolved_at IS NOT NULL THEN to_char(r.resolved_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') ELSE NULL END
        ) ORDER BY r.created_at DESC, r.id DESC
    ) INTO v_usulan_saya
    FROM public.sp_course_requests r
    WHERE r.nim = v_student.nim;

    SELECT EXISTS (
        SELECT 1
        FROM public.sp_course_requests r
        WHERE r.nim = v_student.nim
          AND r.status = 'pending'
    ) INTO v_has_pending;

    SELECT * INTO v_enroll FROM public.sp_enrollments WHERE nim = v_student.nim;
    IF FOUND AND EXISTS (SELECT 1 FROM public.sp_registrations WHERE nim = v_student.nim) THEN
        SELECT COALESCE(sum(o.sks), 0)::INT INTO v_total_sks
        FROM public.sp_registrations r
        JOIN public.sp_offerings o ON o.id = r.offering_id
        WHERE r.nim = v_student.nim;

        RETURN jsonb_build_object(
            'ok', true,
            'sudah_daftar', true,
            'nim', v_student.nim,
            'nama', v_student.nama,
            'kelas', COALESCE(v_student.kelas, '-'),
            'sudah_bayar', v_enroll.sudah_bayar,
            'paid_at', CASE WHEN v_enroll.paid_at IS NOT NULL THEN to_char(v_enroll.paid_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') ELSE NULL END,
            'registered_at', to_char(v_enroll.registered_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS'),
            'total_sks', v_total_sks,
            'portal_open', v_portal_open,
            'min_sks', v_settings.min_sks,
            'max_sks', v_settings.max_sks,
            'has_pending_usulan', false,
            'usulan_saya', COALESCE(v_usulan_saya, '[]'::JSONB)
        );
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'sudah_daftar', false,
        'nim', v_student.nim,
        'nama', v_student.nama,
        'kelas', COALESCE(v_student.kelas, '-'),
        'portal_open', v_portal_open,
        'min_sks', v_settings.min_sks,
        'max_sks', v_settings.max_sks,
        'has_pending_usulan', v_has_pending,
        'usulan_saya', COALESCE(v_usulan_saya, '[]'::JSONB)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.sp_cek_nim(TEXT) TO anon, authenticated;

-- ------------------------------------------------------------------------------
-- 2. PERBARUI sp_ajukan_matkul(): TOLAK BILA SUDAH TERDAFTAR SP
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sp_ajukan_matkul(
    p_nim TEXT,
    p_nama_matkul TEXT,
    p_sks INT DEFAULT 2,
    p_catatan TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_nim TEXT := trim(COALESCE(p_nim, ''));
    v_nama TEXT := trim(COALESCE(p_nama_matkul, ''));
    v_sks INT := COALESCE(p_sks, 2);
    v_catatan TEXT := NULLIF(left(trim(COALESCE(p_catatan, '')), 500), '');
    v_student RECORD;
    v_settings RECORD;
    v_portal_open BOOLEAN;
    v_pending_count INT := 0;
    v_id INT;
BEGIN
    IF v_clean_nim = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM wajib diisi.');
    END IF;

    SELECT * INTO v_student FROM public.students WHERE nim = v_clean_nim;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM tidak ditemukan pada data mahasiswa.');
    END IF;

    IF EXISTS (SELECT 1 FROM public.sp_enrollments WHERE nim = v_student.nim)
       OR EXISTS (SELECT 1 FROM public.sp_registrations WHERE nim = v_student.nim) THEN
        RETURN jsonb_build_object(
            'ok', false,
            'error', 'Anda sudah menyelesaikan pengisian KRS Semester Pendek. Hubungi admin apabila memerlukan perubahan.'
        );
    END IF;

    SELECT * INTO v_settings FROM public.sp_settings WHERE id = 1;
    v_portal_open := public.is_portal_effectively_open(
        v_settings.portal_mode,
        v_settings.portal_open,
        v_settings.scheduled_open_at,
        v_settings.scheduled_close_at,
        now()
    );
    IF NOT v_portal_open THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Portal Semester Pendek saat ini sedang ditutup.');
    END IF;

    IF char_length(v_nama) < 3 OR char_length(v_nama) > 150 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Nama mata kuliah harus antara 3 sampai 150 karakter.');
    END IF;

    IF v_sks < 1 OR v_sks > 6 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Bobot SKS usulan harus antara 1 sampai 6.');
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.sp_offerings
        WHERE lower(trim(nama)) = lower(v_nama)
    ) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Mata kuliah tersebut sudah tersedia di daftar SP. Silakan cari kembali di kolom pencarian.');
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.sp_course_requests
        WHERE nim = v_student.nim
          AND status = 'pending'
          AND lower(trim(nama_matkul)) = lower(v_nama)
    ) THEN
        RETURN jsonb_build_object(
            'ok', true,
            'duplicate', true,
            'message', 'Usulan ini sudah pernah Anda kirim dan sedang menunggu keputusan admin.'
        );
    END IF;

    SELECT count(*)::INT INTO v_pending_count
    FROM public.sp_course_requests
    WHERE nim = v_student.nim
      AND status = 'pending';

    IF v_pending_count >= 3 THEN
        RETURN jsonb_build_object(
            'ok', false,
            'error', 'Anda masih memiliki 3 usulan mata kuliah yang menunggu tinjauan admin. Mohon tunggu hingga diproses.'
        );
    END IF;

    INSERT INTO public.sp_course_requests (nim, nama_matkul, sks_usulan, catatan, status)
    VALUES (v_student.nim, v_nama, v_sks, v_catatan, 'pending')
    RETURNING id INTO v_id;

    INSERT INTO public.system_logs (level, event_type, nim, nama, pesan, detail)
    VALUES (
        'info',
        'SP_USULAN_MATKUL',
        v_student.nim,
        v_student.nama,
        format('Usulan matkul SP "%s" (%s SKS) dari %s (%s).', v_nama, v_sks, v_student.nama, v_student.nim),
        jsonb_build_object('request_id', v_id, 'nama_matkul', v_nama, 'sks_usulan', v_sks, 'catatan', v_catatan)
    );

    RETURN jsonb_build_object(
        'ok', true,
        'id', v_id,
        'message', 'Usulan mata kuliah berhasil dikirim ke admin. Silakan tunggu keputusan ACC atau penolakan admin sebelum mengisi KRS SP.'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.sp_ajukan_matkul(TEXT, TEXT, INT, TEXT) TO anon, authenticated;

-- ------------------------------------------------------------------------------
-- 3. PERBARUI sp_daftar(): TAHAN SUBMIT SELAMA MASIH ADA USULAN PENDING
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sp_daftar(p_nim TEXT, p_offering_ids INT[])
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_nim TEXT := trim(COALESCE(p_nim, ''));
    v_settings RECORD;
    v_student RECORD;
    v_off RECORD;
    v_count INT;
    v_unique_count INT;
    v_found_count INT;
    v_current_terisi INT;
    v_total_sks INT := 0;
    v_base_name TEXT;
    v_nama_arr TEXT[] := ARRAY[]::TEXT[];
    v_base_arr TEXT[] := ARRAY[]::TEXT[];
    v_now TIMESTAMPTZ := now();
    v_portal_open BOOLEAN;
BEGIN
    IF v_clean_nim = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM wajib diisi.');
    END IF;

    SELECT * INTO v_settings FROM public.sp_settings WHERE id = 1;
    v_portal_open := public.is_portal_effectively_open(
        v_settings.portal_mode,
        v_settings.portal_open,
        v_settings.scheduled_open_at,
        v_settings.scheduled_close_at,
        v_now
    );

    IF NOT v_portal_open THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Portal pemilihan Semester Pendek saat ini sedang ditutup.');
    END IF;

    SELECT * INTO v_student FROM public.students WHERE nim = v_clean_nim FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM tidak ditemukan pada data mahasiswa.');
    END IF;

    IF EXISTS (SELECT 1 FROM public.sp_enrollments WHERE nim = v_student.nim)
       OR EXISTS (SELECT 1 FROM public.sp_registrations WHERE nim = v_student.nim) THEN
        RETURN jsonb_build_object(
            'ok', false,
            'error', 'Anda sudah pernah mengisi KRS Semester Pendek (hanya diperbolehkan 1 kali). Hubungi admin bila perlu perubahan.'
        );
    END IF;

    -- Pengaman pra-pembayaran: tahan penguncian KRS SP selama masih ada usulan pending
    IF EXISTS (
        SELECT 1
        FROM public.sp_course_requests
        WHERE nim = v_student.nim
          AND status = 'pending'
    ) THEN
        RETURN jsonb_build_object(
            'ok', false,
            'error', 'Anda masih memiliki usulan mata kuliah yang menunggu keputusan admin. Mohon tunggu ACC atau penolakan admin agar seluruh mata kuliah dapat disimpan sekaligus.'
        );
    END IF;

    v_count := array_length(p_offering_ids, 1);
    IF p_offering_ids IS NULL OR v_count IS NULL OR v_count < 1 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Pilih minimal 1 mata kuliah Semester Pendek.');
    END IF;

    SELECT count(DISTINCT x)::INT INTO v_unique_count
    FROM unnest(p_offering_ids) AS x
    WHERE x IS NOT NULL;

    IF v_unique_count <> v_count THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Terdapat duplikasi pilihan mata kuliah yang tidak valid.');
    END IF;

    PERFORM 1
    FROM public.sp_offerings
    WHERE id = ANY(p_offering_ids)
    ORDER BY id ASC
    FOR UPDATE;

    GET DIAGNOSTICS v_found_count = ROW_COUNT;
    IF v_found_count <> v_count THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Salah satu mata kuliah Semester Pendek sudah tidak tersedia. Muat ulang halaman.');
    END IF;

    FOR v_off IN
        SELECT o.*
        FROM public.sp_offerings o
        WHERE o.id = ANY(p_offering_ids)
        ORDER BY o.id ASC
    LOOP
        SELECT count(*)::INT INTO v_current_terisi
        FROM public.sp_registrations
        WHERE offering_id = v_off.id;

        IF v_current_terisi >= v_off.kuota THEN
            RETURN jsonb_build_object(
                'ok', false,
                'error', format('Kuota "%s" (Kelas %s) sudah penuh (%s/%s). Silakan pilih kelas atau mata kuliah lain.', v_off.nama, COALESCE(v_off.kelas, 'A'), v_current_terisi, v_off.kuota)
            );
        END IF;

        v_base_name := public.normalize_course_name(v_off.nama);
        IF v_off.nama = ANY(v_nama_arr) OR (v_base_name <> '' AND v_base_name = ANY(v_base_arr)) THEN
            RETURN jsonb_build_object(
                'ok', false,
                'error', format('Mata kuliah "%s" tidak boleh dipilih lebih dari satu kelas.', v_off.nama)
            );
        END IF;

        v_nama_arr := array_append(v_nama_arr, v_off.nama);
        IF v_base_name <> '' THEN
            v_base_arr := array_append(v_base_arr, v_base_name);
        END IF;

        v_total_sks := v_total_sks + v_off.sks;
    END LOOP;

    IF v_total_sks < v_settings.min_sks OR v_total_sks > v_settings.max_sks THEN
        RETURN jsonb_build_object(
            'ok', false,
            'error', format('Total SKS yang dipilih (%s SKS) harus antara %s sampai %s SKS.', v_total_sks, v_settings.min_sks, v_settings.max_sks)
        );
    END IF;

    INSERT INTO public.sp_enrollments (nim, sudah_bayar, registered_at)
    VALUES (v_student.nim, FALSE, v_now);

    INSERT INTO public.sp_registrations (nim, offering_id)
    SELECT v_student.nim, unnest(p_offering_ids);

    INSERT INTO public.system_logs (level, event_type, nim, nama, pesan, detail)
    VALUES (
        'success',
        'SP_PENDAFTARAN_BERHASIL',
        v_student.nim,
        v_student.nama,
        format('Mahasiswa %s (%s) mendaftar Semester Pendek (%s matkul, total %s SKS).', v_student.nama, v_student.nim, v_count, v_total_sks),
        jsonb_build_object('offering_ids', p_offering_ids, 'total_sks', v_total_sks)
    );

    RETURN jsonb_build_object(
        'ok', true,
        'total_sks', v_total_sks,
        'message', format('Pendaftaran Semester Pendek (%s SKS) berhasil disimpan.', v_total_sks)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.sp_daftar(TEXT, INT[]) TO anon, authenticated;

-- ------------------------------------------------------------------------------
-- 4. KONTROL PENUH ADMIN ATAS JADWAL MATKUL SP (TAMBAH & EDIT JADWAL)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_sp_upsert_schedule(
    p_schedule_id INT DEFAULT NULL,
    p_offering_id INT DEFAULT NULL,
    p_hari TEXT DEFAULT 'Senin',
    p_jam_mulai TIME DEFAULT '08:00:00',
    p_jam_selesai TIME DEFAULT '09:40:00',
    p_ruang TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id INT;
    v_hari TEXT := COALESCE(NULLIF(trim(COALESCE(p_hari, '')), ''), 'Senin');
    v_ruang TEXT := NULLIF(trim(COALESCE(p_ruang, '')), '');
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF p_jam_selesai <= p_jam_mulai THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Jam selesai harus lebih lambat dari jam mulai.');
    END IF;

    IF p_schedule_id IS NULL THEN
        IF p_offering_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.sp_offerings WHERE id = p_offering_id) THEN
            RETURN jsonb_build_object('ok', false, 'error', 'Mata kuliah SP tidak ditemukan.');
        END IF;

        INSERT INTO public.sp_schedules (offering_id, hari, jam_mulai, jam_selesai, ruang)
        VALUES (p_offering_id, v_hari, p_jam_mulai, p_jam_selesai, v_ruang)
        RETURNING id INTO v_id;

        RETURN jsonb_build_object('ok', true, 'id', v_id, 'message', 'Jadwal SP berhasil ditambahkan.');
    ELSE
        UPDATE public.sp_schedules
        SET hari = v_hari,
            jam_mulai = p_jam_mulai,
            jam_selesai = p_jam_selesai,
            ruang = v_ruang
        WHERE id = p_schedule_id
        RETURNING id INTO v_id;

        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'error', 'Data jadwal SP tidak ditemukan.');
        END IF;

        RETURN jsonb_build_object('ok', true, 'id', v_id, 'message', 'Jadwal SP berhasil diperbarui.');
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_upsert_schedule(INT, INT, TEXT, TIME, TIME, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_upsert_schedule(INT, INT, TEXT, TIME, TIME, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 5. KONTROL PENUH ADMIN ATAS USULAN MATKUL SP (ACC, TOLAK, EDIT, & HAPUS)
-- ------------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.admin_sp_tindaklanjuti_usulan(INT, TEXT, TEXT, BOOLEAN, TEXT, INT);

CREATE OR REPLACE FUNCTION public.admin_sp_tindaklanjuti_usulan(
    p_id INT,
    p_status TEXT,
    p_catatan_admin TEXT DEFAULT NULL,
    p_tambah_ke_offerings BOOLEAN DEFAULT TRUE,
    p_kelas TEXT DEFAULT 'A',
    p_kuota INT DEFAULT 40,
    p_kode_mk TEXT DEFAULT NULL,
    p_nama_resmi TEXT DEFAULT NULL,
    p_sks_resmi INT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_status TEXT := lower(trim(COALESCE(p_status, '')));
    v_note TEXT := NULLIF(trim(COALESCE(p_catatan_admin, '')), '');
    v_kelas TEXT := upper(COALESCE(NULLIF(trim(COALESCE(p_kelas, '')), ''), 'A'));
    v_kuota INT := GREATEST(1, COALESCE(p_kuota, 40));
    v_kode TEXT := NULLIF(trim(COALESCE(p_kode_mk, '')), '');
    v_req RECORD;
    v_final_nama TEXT;
    v_final_sks INT;
    v_offering_id INT := NULL;
    v_affected INT := 0;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF v_status NOT IN ('pending', 'approved', 'rejected') THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Status harus "pending", "approved", atau "rejected".');
    END IF;

    SELECT * INTO v_req
    FROM public.sp_course_requests
    WHERE id = p_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Usulan mata kuliah tidak ditemukan.');
    END IF;

    v_final_nama := COALESCE(NULLIF(trim(COALESCE(p_nama_resmi, '')), ''), trim(v_req.nama_matkul));
    IF char_length(v_final_nama) < 3 OR char_length(v_final_nama) > 150 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Nama mata kuliah harus antara 3 sampai 150 karakter.');
    END IF;

    v_final_sks := COALESCE(p_sks_resmi, v_req.sks_usulan);
    IF v_final_sks < 1 OR v_final_sks > 6 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Bobot SKS harus antara 1 sampai 6.');
    END IF;

    IF v_status = 'approved' THEN
        UPDATE public.sp_course_requests
        SET nama_matkul = v_final_nama,
            sks_usulan = v_final_sks,
            status = 'approved',
            catatan_admin = v_note,
            resolved_at = now()
        WHERE id = v_req.id
           OR (
               status = 'pending'
               AND (
                   lower(trim(nama_matkul)) = lower(trim(v_req.nama_matkul))
                   OR lower(trim(nama_matkul)) = lower(v_final_nama)
               )
           );
        GET DIAGNOSTICS v_affected = ROW_COUNT;

        IF COALESCE(p_tambah_ke_offerings, TRUE) THEN
            SELECT id INTO v_offering_id
            FROM public.sp_offerings
            WHERE lower(trim(nama)) = lower(v_final_nama)
              AND upper(trim(COALESCE(kelas, 'A'))) = v_kelas
            LIMIT 1;

            IF v_offering_id IS NULL THEN
                INSERT INTO public.sp_offerings (kode_mk, nama, kelas, sks, kuota)
                VALUES (v_kode, v_final_nama, v_kelas, v_final_sks, v_kuota)
                RETURNING id INTO v_offering_id;
            ELSE
                UPDATE public.sp_offerings
                SET kode_mk = COALESCE(v_kode, kode_mk),
                    nama = v_final_nama,
                    sks = v_final_sks,
                    kuota = GREATEST(v_kuota, (SELECT count(*)::INT FROM public.sp_registrations WHERE offering_id = v_offering_id))
                WHERE id = v_offering_id;
            END IF;
        END IF;
    ELSIF v_status = 'rejected' THEN
        UPDATE public.sp_course_requests
        SET nama_matkul = v_final_nama,
            sks_usulan = v_final_sks,
            status = 'rejected',
            catatan_admin = v_note,
            resolved_at = now()
        WHERE id = v_req.id;
        v_affected := 1;
    ELSE
        UPDATE public.sp_course_requests
        SET nama_matkul = v_final_nama,
            sks_usulan = v_final_sks,
            status = 'pending',
            catatan_admin = v_note,
            resolved_at = NULL
        WHERE id = v_req.id;
        v_affected := 1;
    END IF;

    INSERT INTO public.system_logs (level, event_type, nim, nama, pesan, detail)
    VALUES (
        'info',
        'ADMIN_SP_USULAN',
        v_req.nim,
        '-',
        format(
            'Admin memproses usulan SP "%s" (%s SKS) menjadi %s (%s baris).',
            v_final_nama,
            v_final_sks,
            v_status,
            v_affected
        ),
        jsonb_build_object(
            'request_id', v_req.id,
            'status', v_status,
            'nama_matkul', v_final_nama,
            'sks_resmi', v_final_sks,
            'kode_mk', v_kode,
            'offering_id', v_offering_id,
            'affected', v_affected,
            'catatan_admin', v_note
        )
    );

    RETURN jsonb_build_object(
        'ok', true,
        'offering_id', v_offering_id,
        'affected', v_affected,
        'message', CASE
            WHEN v_status = 'approved' AND v_offering_id IS NOT NULL THEN
                format('Usulan "%s" (%s SKS) disetujui dan dibuka di Matkul SP Kelas %s.', v_final_nama, v_final_sks, v_kelas)
            WHEN v_status = 'approved' THEN
                format('Usulan "%s" disetujui.', v_final_nama)
            WHEN v_status = 'rejected' THEN
                format('Usulan "%s" ditolak.', v_final_nama)
            ELSE
                format('Usulan "%s" diperbarui dan dikembalikan ke status menunggu.', v_final_nama)
        END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_tindaklanjuti_usulan(INT, TEXT, TEXT, BOOLEAN, TEXT, INT, TEXT, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_tindaklanjuti_usulan(INT, TEXT, TEXT, BOOLEAN, TEXT, INT, TEXT, TEXT, INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_hapus_usulan(p_id INT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    DELETE FROM public.sp_course_requests WHERE id = p_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Data usulan mata kuliah tidak ditemukan.');
    END IF;

    RETURN jsonb_build_object('ok', true, 'message', 'Usulan mata kuliah berhasil dihapus.');
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_hapus_usulan(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_hapus_usulan(INT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. KONTROL PENUH ADMIN ATAS PENDAFTAR & PEMBAYARAN SP
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_sp_tandai_bayar(
    p_nim TEXT,
    p_sudah_bayar BOOLEAN,
    p_payment_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_nim TEXT := trim(COALESCE(p_nim, ''));
    v_paid BOOLEAN := COALESCE(p_sudah_bayar, false);
    v_now TIMESTAMPTZ := now();
    v_student_nama TEXT;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF v_clean_nim = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM wajib diisi.');
    END IF;

    -- Bila p_payment_note dikirim (termasuk string kosong ''), perbarui catatan; bila NULL, pertahankan catatan lama
    UPDATE public.sp_enrollments
    SET sudah_bayar = v_paid,
        paid_at = CASE WHEN v_paid THEN COALESCE(paid_at, v_now) ELSE NULL END,
        payment_note = CASE
            WHEN p_payment_note IS NULL THEN payment_note
            ELSE NULLIF(trim(p_payment_note), '')
        END
    WHERE nim = v_clean_nim;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Pendaftaran Semester Pendek untuk NIM tersebut tidak ditemukan.');
    END IF;

    SELECT nama INTO v_student_nama FROM public.students WHERE nim = v_clean_nim;

    INSERT INTO public.system_logs (level, event_type, nim, nama, pesan, detail)
    VALUES (
        'info',
        'ADMIN_SP_STATUS_BAYAR',
        v_clean_nim,
        COALESCE(v_student_nama, '-'),
        format('Admin memperbarui pembayaran SP %s (%s) menjadi %s.', COALESCE(v_student_nama, v_clean_nim), v_clean_nim, CASE WHEN v_paid THEN 'SUDAH BAYAR' ELSE 'BELUM BAYAR' END),
        jsonb_build_object('sudah_bayar', v_paid, 'payment_note', p_payment_note)
    );

    RETURN jsonb_build_object(
        'ok', true,
        'nim', v_clean_nim,
        'sudah_bayar', v_paid,
        'paid_at', CASE WHEN v_paid THEN to_char(v_now AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') ELSE NULL END,
        'message', format('Data pembayaran SP untuk NIM %s berhasil disimpan.', v_clean_nim)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_tandai_bayar(TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_tandai_bayar(TEXT, BOOLEAN, TEXT) TO authenticated;

DROP FUNCTION IF EXISTS public.admin_sp_ubah_pilihan_mahasiswa(TEXT, INT[], BOOLEAN);

CREATE OR REPLACE FUNCTION public.admin_sp_ubah_pilihan_mahasiswa(
    p_nim TEXT,
    p_offering_ids INT[],
    p_izinkan_lebih_kuota BOOLEAN DEFAULT FALSE,
    p_izinkan_lebih_sks BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_nim TEXT := trim(COALESCE(p_nim, ''));
    v_settings RECORD;
    v_student RECORD;
    v_count INT;
    v_unique_count INT;
    v_old_ids INT[] := ARRAY[]::INT[];
    v_removed_ids INT[] := ARRAY[]::INT[];
    v_added_ids INT[] := ARRAY[]::INT[];
    v_lock_ids INT[] := ARRAY[]::INT[];
    v_found_offerings INT;
    v_off RECORD;
    v_current_terisi INT;
    v_total_sks INT := 0;
    v_base_name TEXT;
    v_nama_arr TEXT[] := ARRAY[]::TEXT[];
    v_base_arr TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF v_clean_nim = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM mahasiswa wajib diisi.');
    END IF;

    v_count := array_length(p_offering_ids, 1);
    IF p_offering_ids IS NULL OR v_count IS NULL OR v_count < 1 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Pilih minimal 1 mata kuliah SP. Gunakan "Batalkan Semua" bila ingin menghapus seluruh pendaftaran SP.');
    END IF;

    SELECT count(DISTINCT x)::INT INTO v_unique_count
    FROM unnest(p_offering_ids) AS x
    WHERE x IS NOT NULL;

    IF v_unique_count <> v_count THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Terdapat duplikasi atau ID mata kuliah SP tidak valid.');
    END IF;

    SELECT * INTO v_settings FROM public.sp_settings WHERE id = 1;

    SELECT * INTO v_student FROM public.students WHERE nim = v_clean_nim FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Data mahasiswa tidak ditemukan.');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.sp_enrollments WHERE nim = v_student.nim) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Mahasiswa ini belum memiliki pendaftaran Semester Pendek.');
    END IF;

    SELECT COALESCE(array_agg(offering_id ORDER BY offering_id ASC), ARRAY[]::INT[])
    INTO v_old_ids
    FROM public.sp_registrations
    WHERE nim = v_student.nim;

    SELECT COALESCE(array_agg(x ORDER BY x ASC), ARRAY[]::INT[])
    INTO v_removed_ids
    FROM unnest(v_old_ids) AS x
    WHERE NOT (x = ANY(p_offering_ids));

    SELECT COALESCE(array_agg(x ORDER BY x ASC), ARRAY[]::INT[])
    INTO v_added_ids
    FROM unnest(p_offering_ids) AS x
    WHERE NOT (x = ANY(v_old_ids));

    IF COALESCE(array_length(v_removed_ids, 1), 0) = 0
       AND COALESCE(array_length(v_added_ids, 1), 0) = 0 THEN
        RETURN jsonb_build_object('ok', true, 'changed', false, 'message', 'Tidak ada perubahan pilihan SP.');
    END IF;

    SELECT COALESCE(array_agg(DISTINCT x ORDER BY x ASC), ARRAY[]::INT[])
    INTO v_lock_ids
    FROM unnest(v_old_ids || p_offering_ids) AS x;

    PERFORM 1
    FROM public.sp_offerings
    WHERE id = ANY(v_lock_ids)
    ORDER BY id ASC
    FOR UPDATE;

    SELECT count(*)::INT INTO v_found_offerings
    FROM public.sp_offerings
    WHERE id = ANY(p_offering_ids);

    IF v_found_offerings <> v_count THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Salah satu mata kuliah SP tidak ditemukan di database.');
    END IF;

    FOR v_off IN
        SELECT o.*
        FROM public.sp_offerings o
        WHERE o.id = ANY(p_offering_ids)
        ORDER BY o.id ASC
    LOOP
        v_base_name := public.normalize_course_name(v_off.nama);
        IF v_off.nama = ANY(v_nama_arr) OR (v_base_name <> '' AND v_base_name = ANY(v_base_arr)) THEN
            RETURN jsonb_build_object(
                'ok', false,
                'error', format('Mata kuliah "%s" tidak boleh dipilih lebih dari satu kelas.', v_off.nama)
            );
        END IF;

        v_nama_arr := array_append(v_nama_arr, v_off.nama);
        IF v_base_name <> '' THEN
            v_base_arr := array_append(v_base_arr, v_base_name);
        END IF;

        IF v_off.id = ANY(v_added_ids) AND NOT COALESCE(p_izinkan_lebih_kuota, FALSE) THEN
            SELECT count(*)::INT INTO v_current_terisi
            FROM public.sp_registrations
            WHERE offering_id = v_off.id;

            IF v_current_terisi >= v_off.kuota THEN
                RETURN jsonb_build_object(
                    'ok', false,
                    'error', format('Kuota "%s" (Kelas %s) sudah penuh (%s/%s). Centang lampaui kuota bila disetujui prodi.', v_off.nama, COALESCE(v_off.kelas, 'A'), v_current_terisi, v_off.kuota)
                );
            END IF;
        END IF;

        v_total_sks := v_total_sks + v_off.sks;
    END LOOP;

    IF NOT COALESCE(p_izinkan_lebih_sks, FALSE)
       AND (v_total_sks < v_settings.min_sks OR v_total_sks > v_settings.max_sks) THEN
        RETURN jsonb_build_object(
            'ok', false,
            'error', format('Total SKS akhir (%s SKS) di luar rentang %s sampai %s SKS. Centang dispensasi batas SKS bila disetujui admin.', v_total_sks, v_settings.min_sks, v_settings.max_sks)
        );
    END IF;

    IF COALESCE(array_length(v_removed_ids, 1), 0) > 0 THEN
        DELETE FROM public.sp_registrations
        WHERE nim = v_student.nim
          AND offering_id = ANY(v_removed_ids);
    END IF;

    IF COALESCE(array_length(v_added_ids, 1), 0) > 0 THEN
        INSERT INTO public.sp_registrations (nim, offering_id)
        SELECT v_student.nim, unnest(v_added_ids)
        ON CONFLICT (nim, offering_id) DO NOTHING;
    END IF;

    INSERT INTO public.system_logs (level, event_type, nim, nama, pesan, detail)
    VALUES (
        'info',
        'ADMIN_SP_UBAH_PILIHAN',
        v_student.nim,
        v_student.nama,
        format('Admin memperbarui pilihan SP %s (%s): total akhir %s SKS.', v_student.nama, v_student.nim, v_total_sks),
        jsonb_build_object('removed', v_removed_ids, 'added', v_added_ids, 'total_sks', v_total_sks, 'dispensasi_sks', COALESCE(p_izinkan_lebih_sks, FALSE))
    );

    RETURN jsonb_build_object(
        'ok', true,
        'changed', true,
        'total_sks', v_total_sks,
        'message', format('Pilihan SP untuk %s (%s) berhasil diperbarui (%s SKS).', v_student.nama, v_student.nim, v_total_sks)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_ubah_pilihan_mahasiswa(TEXT, INT[], BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_ubah_pilihan_mahasiswa(TEXT, INT[], BOOLEAN, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_daftarkan_manual(
    p_nim TEXT,
    p_offering_ids INT[],
    p_sudah_bayar BOOLEAN DEFAULT FALSE,
    p_payment_note TEXT DEFAULT NULL,
    p_izinkan_lebih_kuota BOOLEAN DEFAULT TRUE,
    p_izinkan_lebih_sks BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_nim TEXT := trim(COALESCE(p_nim, ''));
    v_settings RECORD;
    v_student RECORD;
    v_count INT;
    v_unique_count INT;
    v_found_count INT;
    v_off RECORD;
    v_current_terisi INT;
    v_total_sks INT := 0;
    v_base_name TEXT;
    v_nama_arr TEXT[] := ARRAY[]::TEXT[];
    v_base_arr TEXT[] := ARRAY[]::TEXT[];
    v_now TIMESTAMPTZ := now();
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF v_clean_nim = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM wajib diisi.');
    END IF;

    v_count := array_length(p_offering_ids, 1);
    IF p_offering_ids IS NULL OR v_count IS NULL OR v_count < 1 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Pilih minimal 1 mata kuliah SP.');
    END IF;

    SELECT count(DISTINCT x)::INT INTO v_unique_count
    FROM unnest(p_offering_ids) AS x
    WHERE x IS NOT NULL;
    IF v_unique_count <> v_count THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Terdapat duplikasi pilihan mata kuliah.');
    END IF;

    SELECT * INTO v_settings FROM public.sp_settings WHERE id = 1;
    SELECT * INTO v_student FROM public.students WHERE nim = v_clean_nim FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM tidak ditemukan di data master mahasiswa. Tambahkan mahasiswa terlebih dahulu di menu Data & Impor Mahasiswa.');
    END IF;

    IF EXISTS (SELECT 1 FROM public.sp_enrollments WHERE nim = v_student.nim) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Mahasiswa ini sudah terdaftar SP. Gunakan tombol Edit / Ubah Matkul pada baris mahasiswa tersebut.');
    END IF;

    PERFORM 1
    FROM public.sp_offerings
    WHERE id = ANY(p_offering_ids)
    ORDER BY id ASC
    FOR UPDATE;

    GET DIAGNOSTICS v_found_count = ROW_COUNT;
    IF v_found_count <> v_count THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Salah satu mata kuliah SP tidak ditemukan.');
    END IF;

    FOR v_off IN
        SELECT o.*
        FROM public.sp_offerings o
        WHERE o.id = ANY(p_offering_ids)
        ORDER BY o.id ASC
    LOOP
        v_base_name := public.normalize_course_name(v_off.nama);
        IF v_off.nama = ANY(v_nama_arr) OR (v_base_name <> '' AND v_base_name = ANY(v_base_arr)) THEN
            RETURN jsonb_build_object('ok', false, 'error', format('Mata kuliah "%s" dipilih lebih dari satu kelas.', v_off.nama));
        END IF;
        v_nama_arr := array_append(v_nama_arr, v_off.nama);
        IF v_base_name <> '' THEN
            v_base_arr := array_append(v_base_arr, v_base_name);
        END IF;

        IF NOT COALESCE(p_izinkan_lebih_kuota, TRUE) THEN
            SELECT count(*)::INT INTO v_current_terisi FROM public.sp_registrations WHERE offering_id = v_off.id;
            IF v_current_terisi >= v_off.kuota THEN
                RETURN jsonb_build_object('ok', false, 'error', format('Kuota "%s" (Kelas %s) sudah penuh.', v_off.nama, COALESCE(v_off.kelas, 'A')));
            END IF;
        END IF;

        v_total_sks := v_total_sks + v_off.sks;
    END LOOP;

    IF NOT COALESCE(p_izinkan_lebih_sks, TRUE)
       AND (v_total_sks < v_settings.min_sks OR v_total_sks > v_settings.max_sks) THEN
        RETURN jsonb_build_object('ok', false, 'error', format('Total SKS (%s) di luar rentang %s-%s SKS.', v_total_sks, v_settings.min_sks, v_settings.max_sks));
    END IF;

    INSERT INTO public.sp_enrollments (nim, sudah_bayar, paid_at, payment_note, registered_at)
    VALUES (
        v_student.nim,
        COALESCE(p_sudah_bayar, FALSE),
        CASE WHEN COALESCE(p_sudah_bayar, FALSE) THEN v_now ELSE NULL END,
        NULLIF(trim(COALESCE(p_payment_note, '')), ''),
        v_now
    );

    INSERT INTO public.sp_registrations (nim, offering_id)
    SELECT v_student.nim, unnest(p_offering_ids);

    INSERT INTO public.system_logs (level, event_type, nim, nama, pesan, detail)
    VALUES (
        'info',
        'ADMIN_SP_DAFTAR_MANUAL',
        v_student.nim,
        v_student.nama,
        format('Admin mendaftarkan SP manual untuk %s (%s) sebesar %s SKS.', v_student.nama, v_student.nim, v_total_sks),
        jsonb_build_object('offering_ids', p_offering_ids, 'total_sks', v_total_sks, 'sudah_bayar', COALESCE(p_sudah_bayar, FALSE))
    );

    RETURN jsonb_build_object(
        'ok', true,
        'total_sks', v_total_sks,
        'message', format('Mahasiswa %s (%s) berhasil didaftarkan ke SP (%s SKS).', v_student.nama, v_student.nim, v_total_sks)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_daftarkan_manual(TEXT, INT[], BOOLEAN, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_daftarkan_manual(TEXT, INT[], BOOLEAN, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

COMMIT;
