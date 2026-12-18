-- ==============================================================================
-- PATCH 54: MODUL SEMESTER PENDEK (SP) TERINTEGRASI (BATAS 1-6 SKS & STATUS BAYAR)
-- Sistem Pemilihan KRS — FAPERTA INSTIPER Yogyakarta
-- ==============================================================================
-- Ringkasan:
--   1. Tabel terpisah (sp_settings, sp_offerings, sp_schedules, sp_enrollments,
--      sp_registrations) agar arsip Mata Kuliah Pilihan tetap utuh 100%.
--   2. Sumber data mahasiswa memakai tabel public.students yang sudah ada (NIM saja).
--   3. Pembatasan SKS dikunci di server (min 1 SKS, maks 6 SKS secara default).
--   4. Status pembayaran (sudah_bayar, paid_at) tersimpan per mahasiswa SP untuk
--      keperluan verifikasi admin dan filter ekspor Excel hanya yang sudah bayar.
--   5. RLS aktif di seluruh tabel sp_* tanpa policy (akses hanya lewat RPC aman).
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. STRUKTUR TABEL SEMESTER PENDEK + RLS TANPA POLICY
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.sp_settings (
    id INT PRIMARY KEY DEFAULT 1,
    portal_open BOOLEAN NOT NULL DEFAULT false,
    portal_mode TEXT NOT NULL DEFAULT 'manual' CHECK (portal_mode IN ('manual', 'scheduled')),
    scheduled_open_at TIMESTAMPTZ NULL,
    scheduled_close_at TIMESTAMPTZ NULL,
    portal_note TEXT NULL,
    min_sks INT NOT NULL DEFAULT 1 CHECK (min_sks >= 1),
    max_sks INT NOT NULL DEFAULT 6 CHECK (max_sks >= min_sks AND max_sks <= 24),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT sp_settings_single_row CHECK (id = 1)
);

INSERT INTO public.sp_settings (id, portal_open, portal_mode, min_sks, max_sks)
VALUES (1, false, 'manual', 1, 6)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.sp_offerings (
    id SERIAL PRIMARY KEY,
    kode_mk TEXT NULL,
    nama TEXT NOT NULL,
    kelas VARCHAR(10) NOT NULL DEFAULT 'A',
    sks INT NOT NULL DEFAULT 2 CHECK (sks BETWEEN 1 AND 6),
    kuota INT NOT NULL DEFAULT 40 CHECK (kuota >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sp_schedules (
    id SERIAL PRIMARY KEY,
    offering_id INT NOT NULL REFERENCES public.sp_offerings(id) ON DELETE CASCADE,
    hari TEXT NOT NULL,
    jam_mulai TIME NOT NULL,
    jam_selesai TIME NOT NULL,
    ruang TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_sp_schedules_offering ON public.sp_schedules(offering_id);

CREATE TABLE IF NOT EXISTS public.sp_enrollments (
    nim TEXT PRIMARY KEY REFERENCES public.students(nim) ON DELETE CASCADE,
    sudah_bayar BOOLEAN NOT NULL DEFAULT false,
    paid_at TIMESTAMPTZ NULL,
    payment_note TEXT NULL,
    registered_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sp_registrations (
    id SERIAL PRIMARY KEY,
    nim TEXT NOT NULL REFERENCES public.sp_enrollments(nim) ON DELETE CASCADE,
    offering_id INT NOT NULL REFERENCES public.sp_offerings(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_sp_nim_offering UNIQUE (nim, offering_id)
);
CREATE INDEX IF NOT EXISTS idx_sp_reg_nim ON public.sp_registrations(nim);
CREATE INDEX IF NOT EXISTS idx_sp_reg_offering ON public.sp_registrations(offering_id);

ALTER TABLE public.sp_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sp_offerings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sp_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sp_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sp_registrations ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 2. RPC PUBLIK / MAHASISWA SEMESTER PENDEK (TANPA ANTRIAN, NIM SAJA)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sp_portal_status_publik()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_s RECORD;
    v_now TIMESTAMPTZ := now();
    v_open BOOLEAN;
    v_phase TEXT;
    v_seconds_rem BIGINT := NULL;
BEGIN
    SELECT * INTO v_s FROM public.sp_settings WHERE id = 1;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Pengaturan portal Semester Pendek tidak ditemukan.');
    END IF;

    v_open := public.is_portal_effectively_open(v_s.portal_mode, v_s.portal_open, v_s.scheduled_open_at, v_s.scheduled_close_at, v_now);
    v_phase := public.get_portal_phase(v_s.portal_mode, v_s.portal_open, v_s.scheduled_open_at, v_s.scheduled_close_at, v_now);

    IF v_phase = 'upcoming' AND v_s.scheduled_open_at IS NOT NULL THEN
        v_seconds_rem := GREATEST(0, EXTRACT(EPOCH FROM (v_s.scheduled_open_at - v_now))::BIGINT);
    ELSIF v_phase = 'open' AND v_s.scheduled_close_at IS NOT NULL THEN
        v_seconds_rem := GREATEST(0, EXTRACT(EPOCH FROM (v_s.scheduled_close_at - v_now))::BIGINT);
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'server_now', to_char(v_now AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS"+07:00"'),
        'portal_open', v_open,
        'portal_mode', COALESCE(v_s.portal_mode, 'manual'),
        'portal_phase', v_phase,
        'scheduled_open_at', CASE WHEN v_s.scheduled_open_at IS NOT NULL THEN to_char(v_s.scheduled_open_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS"+07:00"') ELSE NULL END,
        'scheduled_close_at', CASE WHEN v_s.scheduled_close_at IS NOT NULL THEN to_char(v_s.scheduled_close_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS"+07:00"') ELSE NULL END,
        'portal_note', COALESCE(v_s.portal_note, ''),
        'seconds_remaining', v_seconds_rem,
        'min_sks', v_s.min_sks,
        'max_sks', v_s.max_sks
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.sp_portal_status_publik() TO anon, authenticated;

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
            'max_sks', v_settings.max_sks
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
        'max_sks', v_settings.max_sks
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.sp_cek_nim(TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.sp_list_offerings(p_nim TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_nim TEXT := trim(COALESCE(p_nim, ''));
    v_settings RECORD;
    v_now TIMESTAMPTZ := now();
    v_portal_open BOOLEAN;
    v_pilihan JSONB;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.students WHERE nim = v_clean_nim) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM tidak terdaftar dalam data mahasiswa.');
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
        RETURN jsonb_build_object('ok', false, 'error', 'Portal Semester Pendek saat ini sedang ditutup.');
    END IF;

    SELECT jsonb_agg(
        jsonb_build_object(
            'id', o.id,
            'kode_mk', COALESCE(o.kode_mk, ''),
            'nama', o.nama,
            'kelas', COALESCE(o.kelas, 'A'),
            'sks', o.sks,
            'kuota', o.kuota,
            'terisi', COALESCE(r.cnt, 0),
            'sisa', GREATEST(0, o.kuota - COALESCE(r.cnt, 0)),
            'jadwal', COALESCE(sched.arr, '[]'::JSONB)
        ) ORDER BY o.nama ASC, o.kelas ASC, o.id ASC
    ) INTO v_pilihan
    FROM public.sp_offerings o
    LEFT JOIN (
        SELECT offering_id, count(*)::INT AS cnt
        FROM public.sp_registrations
        GROUP BY offering_id
    ) r ON r.offering_id = o.id
    LEFT JOIN (
        SELECT s.offering_id, jsonb_agg(
            jsonb_build_object(
                'id', s.id,
                'hari', s.hari,
                'jam_mulai', to_char(s.jam_mulai, 'HH24:MI:SS'),
                'jam_selesai', to_char(s.jam_selesai, 'HH24:MI:SS'),
                'ruang', COALESCE(s.ruang, '')
            ) ORDER BY s.hari, s.jam_mulai
        ) AS arr
        FROM public.sp_schedules s
        GROUP BY s.offering_id
    ) sched ON sched.offering_id = o.id;

    RETURN jsonb_build_object(
        'ok', true,
        'offerings', COALESCE(v_pilihan, '[]'::JSONB),
        'min_sks', v_settings.min_sks,
        'max_sks', v_settings.max_sks
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.sp_list_offerings(TEXT) TO anon, authenticated;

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

    -- Kunci baris mahasiswa agar pengisian sekali tidak dapat ditembus request paralel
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

    -- Kunci seluruh offering terpilih secara deterministik (ORDER BY id ASC)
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

CREATE OR REPLACE FUNCTION public.sp_hasil_saya(p_nim TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_nim TEXT := trim(COALESCE(p_nim, ''));
    v_student RECORD;
    v_enroll RECORD;
    v_pilihan JSONB;
    v_total_sks INT := 0;
BEGIN
    IF v_clean_nim = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM wajib diisi.');
    END IF;

    SELECT * INTO v_student FROM public.students WHERE nim = v_clean_nim;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Data mahasiswa tidak ditemukan.');
    END IF;

    SELECT * INTO v_enroll FROM public.sp_enrollments WHERE nim = v_student.nim;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Belum ada pendaftaran Semester Pendek yang tersimpan untuk NIM ini.');
    END IF;

    SELECT
        jsonb_agg(
            jsonb_build_object(
                'id', o.id,
                'kode_mk', COALESCE(o.kode_mk, ''),
                'nama', o.nama,
                'kelas', COALESCE(o.kelas, 'A'),
                'sks', o.sks,
                'jadwal', COALESCE(sched.arr, '[]'::JSONB)
            ) ORDER BY o.nama ASC, o.kelas ASC
        ),
        COALESCE(sum(o.sks), 0)::INT
    INTO v_pilihan, v_total_sks
    FROM public.sp_registrations r
    JOIN public.sp_offerings o ON o.id = r.offering_id
    LEFT JOIN (
        SELECT s.offering_id, jsonb_agg(
            jsonb_build_object(
                'id', s.id,
                'hari', s.hari,
                'jam_mulai', to_char(s.jam_mulai, 'HH24:MI:SS'),
                'jam_selesai', to_char(s.jam_selesai, 'HH24:MI:SS'),
                'ruang', COALESCE(s.ruang, '')
            ) ORDER BY s.hari, s.jam_mulai
        ) AS arr
        FROM public.sp_schedules s
        GROUP BY s.offering_id
    ) sched ON sched.offering_id = o.id
    WHERE r.nim = v_student.nim;

    IF v_pilihan IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Belum ada mata kuliah Semester Pendek yang tersimpan untuk NIM ini.');
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'mahasiswa', jsonb_build_object(
            'nim', v_student.nim,
            'nama', v_student.nama,
            'kelas', COALESCE(v_student.kelas, '-')
        ),
        'pendaftaran', jsonb_build_object(
            'waktu_daftar', to_char(v_enroll.registered_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS'),
            'sudah_bayar', v_enroll.sudah_bayar,
            'paid_at', CASE WHEN v_enroll.paid_at IS NOT NULL THEN to_char(v_enroll.paid_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') ELSE NULL END,
            'payment_note', COALESCE(v_enroll.payment_note, ''),
            'total_sks', v_total_sks,
            'pilihan', COALESCE(v_pilihan, '[]'::JSONB)
        )
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.sp_hasil_saya(TEXT) TO anon, authenticated;

-- ------------------------------------------------------------------------------
-- 3. RPC ADMINISTRATOR SEMESTER PENDEK
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_sp_status()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_s RECORD;
    v_now TIMESTAMPTZ := now();
    v_open BOOLEAN;
    v_total_pendaftar INT := 0;
    v_sudah_bayar INT := 0;
    v_belum_bayar INT := 0;
    v_total_offerings INT := 0;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    SELECT * INTO v_s FROM public.sp_settings WHERE id = 1;
    v_open := public.is_portal_effectively_open(v_s.portal_mode, v_s.portal_open, v_s.scheduled_open_at, v_s.scheduled_close_at, v_now);

    SELECT
        count(*)::INT,
        count(*) FILTER (WHERE sudah_bayar = true)::INT,
        count(*) FILTER (WHERE sudah_bayar = false)::INT
    INTO v_total_pendaftar, v_sudah_bayar, v_belum_bayar
    FROM public.sp_enrollments;

    SELECT count(*)::INT INTO v_total_offerings FROM public.sp_offerings;

    RETURN jsonb_build_object(
        'ok', true,
        'portal_open', v_open,
        'portal_mode', COALESCE(v_s.portal_mode, 'manual'),
        'scheduled_open_at', CASE WHEN v_s.scheduled_open_at IS NOT NULL THEN to_char(v_s.scheduled_open_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS"+07:00"') ELSE NULL END,
        'scheduled_close_at', CASE WHEN v_s.scheduled_close_at IS NOT NULL THEN to_char(v_s.scheduled_close_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS"+07:00"') ELSE NULL END,
        'portal_note', COALESCE(v_s.portal_note, ''),
        'min_sks', v_s.min_sks,
        'max_sks', v_s.max_sks,
        'server_now', to_char(v_now AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS"+07:00"'),
        'total_pendaftar', v_total_pendaftar,
        'sudah_bayar', v_sudah_bayar,
        'belum_bayar', v_belum_bayar,
        'total_offerings', v_total_offerings
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_atur_portal(
    p_mode TEXT,
    p_manual_open BOOLEAN DEFAULT NULL,
    p_open_at TIMESTAMPTZ DEFAULT NULL,
    p_close_at TIMESTAMPTZ DEFAULT NULL,
    p_note TEXT DEFAULT NULL,
    p_min_sks INT DEFAULT 1,
    p_max_sks INT DEFAULT 6
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_mode TEXT := lower(trim(COALESCE(p_mode, 'manual')));
    v_clean_note TEXT := NULLIF(trim(COALESCE(p_note, '')), '');
    v_effective_open BOOLEAN;
    v_now TIMESTAMPTZ := now();
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF v_mode NOT IN ('manual', 'scheduled') THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Mode portal SP harus "manual" atau "scheduled".');
    END IF;

    IF p_min_sks IS NULL OR p_max_sks IS NULL OR p_min_sks < 1 OR p_max_sks < p_min_sks OR p_max_sks > 24 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Batas SKS SP tidak valid (minimal 1 SKS dan maksimal >= minimal).');
    END IF;

    IF v_mode = 'scheduled' THEN
        IF p_open_at IS NULL AND p_close_at IS NULL THEN
            RETURN jsonb_build_object('ok', false, 'error', 'Isi minimal satu jadwal buka atau tutup untuk mode terjadwal.');
        END IF;
        IF p_open_at IS NOT NULL AND p_close_at IS NOT NULL AND p_close_at <= p_open_at THEN
            RETURN jsonb_build_object('ok', false, 'error', 'Jadwal tutup harus setelah jadwal buka.');
        END IF;
    END IF;

    v_effective_open := public.is_portal_effectively_open(v_mode, p_manual_open, p_open_at, p_close_at, v_now);

    UPDATE public.sp_settings
    SET portal_mode = v_mode,
        portal_open = CASE WHEN v_mode = 'manual' THEN COALESCE(p_manual_open, false) ELSE v_effective_open END,
        scheduled_open_at = CASE WHEN v_mode = 'scheduled' THEN p_open_at ELSE NULL END,
        scheduled_close_at = CASE WHEN v_mode = 'scheduled' THEN p_close_at ELSE NULL END,
        portal_note = v_clean_note,
        min_sks = p_min_sks,
        max_sks = p_max_sks,
        updated_at = v_now
    WHERE id = 1;

    RETURN jsonb_build_object(
        'ok', true,
        'portal_open', v_effective_open,
        'portal_mode', v_mode,
        'message', 'Pengaturan portal Semester Pendek berhasil disimpan.'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_atur_portal(TEXT, BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_atur_portal(TEXT, BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INT, INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_toggle_portal(p_buka BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    UPDATE public.sp_settings
    SET portal_mode = 'manual',
        portal_open = COALESCE(p_buka, false),
        updated_at = now()
    WHERE id = 1;

    RETURN jsonb_build_object(
        'ok', true,
        'portal_open', COALESCE(p_buka, false),
        'message', format('Portal Semester Pendek berhasil %s.', CASE WHEN COALESCE(p_buka, false) THEN 'dibuka' ELSE 'ditutup' END)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_toggle_portal(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_toggle_portal(BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_list_offerings()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_offerings JSONB;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    SELECT jsonb_agg(
        jsonb_build_object(
            'id', o.id,
            'kode_mk', COALESCE(o.kode_mk, ''),
            'nama', o.nama,
            'kelas', COALESCE(o.kelas, 'A'),
            'sks', o.sks,
            'kuota', o.kuota,
            'terisi', COALESCE(r.cnt, 0),
            'sisa', GREATEST(0, o.kuota - COALESCE(r.cnt, 0)),
            'jadwal', COALESCE(sched.arr, '[]'::JSONB)
        ) ORDER BY o.nama ASC, o.kelas ASC, o.id ASC
    ) INTO v_offerings
    FROM public.sp_offerings o
    LEFT JOIN (
        SELECT offering_id, count(*)::INT AS cnt
        FROM public.sp_registrations
        GROUP BY offering_id
    ) r ON r.offering_id = o.id
    LEFT JOIN (
        SELECT s.offering_id, jsonb_agg(
            jsonb_build_object(
                'id', s.id,
                'hari', s.hari,
                'jam_mulai', to_char(s.jam_mulai, 'HH24:MI:SS'),
                'jam_selesai', to_char(s.jam_selesai, 'HH24:MI:SS'),
                'ruang', COALESCE(s.ruang, '')
            ) ORDER BY s.hari, s.jam_mulai
        ) AS arr
        FROM public.sp_schedules s
        GROUP BY s.offering_id
    ) sched ON sched.offering_id = o.id;

    RETURN jsonb_build_object('ok', true, 'offerings', COALESCE(v_offerings, '[]'::JSONB));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_list_offerings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_list_offerings() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_upsert_offering(
    p_id INT DEFAULT NULL,
    p_kode_mk TEXT DEFAULT NULL,
    p_nama TEXT DEFAULT '',
    p_kelas TEXT DEFAULT 'A',
    p_sks INT DEFAULT 2,
    p_kuota INT DEFAULT 40
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_nama TEXT := trim(COALESCE(p_nama, ''));
    v_kelas TEXT := COALESCE(NULLIF(trim(COALESCE(p_kelas, '')), ''), 'A');
    v_kode TEXT := NULLIF(trim(COALESCE(p_kode_mk, '')), '');
    v_terisi INT := 0;
    v_id INT;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF v_nama = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Nama mata kuliah SP wajib diisi.');
    END IF;

    IF p_sks IS NULL OR p_sks < 1 OR p_sks > 6 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Bobot SKS per mata kuliah harus antara 1 sampai 6.');
    END IF;

    IF p_kuota IS NULL OR p_kuota < 0 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Kuota tidak valid.');
    END IF;

    IF p_id IS NULL THEN
        INSERT INTO public.sp_offerings (kode_mk, nama, kelas, sks, kuota)
        VALUES (v_kode, v_nama, v_kelas, p_sks, p_kuota)
        RETURNING id INTO v_id;

        RETURN jsonb_build_object('ok', true, 'id', v_id, 'message', 'Mata kuliah SP berhasil ditambahkan.');
    ELSE
        SELECT count(*)::INT INTO v_terisi FROM public.sp_registrations WHERE offering_id = p_id;
        IF p_kuota < v_terisi THEN
            RETURN jsonb_build_object('ok', false, 'error', format('Kuota (%s) tidak boleh lebih kecil dari pendaftar saat ini (%s).', p_kuota, v_terisi));
        END IF;

        UPDATE public.sp_offerings
        SET kode_mk = v_kode,
            nama = v_nama,
            kelas = v_kelas,
            sks = p_sks,
            kuota = p_kuota
        WHERE id = p_id;

        IF NOT FOUND THEN
            RETURN jsonb_build_object('ok', false, 'error', 'Mata kuliah SP tidak ditemukan.');
        END IF;

        RETURN jsonb_build_object('ok', true, 'id', p_id, 'message', 'Mata kuliah SP berhasil diperbarui.');
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_upsert_offering(INT, TEXT, TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_upsert_offering(INT, TEXT, TEXT, TEXT, INT, INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_delete_offering(p_id INT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_terisi INT := 0;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    SELECT count(*)::INT INTO v_terisi FROM public.sp_registrations WHERE offering_id = p_id;
    IF v_terisi > 0 THEN
        RETURN jsonb_build_object('ok', false, 'error', format('Tidak dapat menghapus karena sudah dipilih %s mahasiswa. Ubah atau batalkan pendaftarannya terlebih dahulu.', v_terisi));
    END IF;

    DELETE FROM public.sp_offerings WHERE id = p_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Mata kuliah SP tidak ditemukan.');
    END IF;

    RETURN jsonb_build_object('ok', true, 'message', 'Mata kuliah SP berhasil dihapus.');
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_delete_offering(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_delete_offering(INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_add_schedule(
    p_offering_id INT,
    p_hari TEXT,
    p_jam_mulai TIME,
    p_jam_selesai TIME,
    p_ruang TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id INT;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF p_jam_selesai <= p_jam_mulai THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Jam selesai harus lebih lambat dari jam mulai.');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.sp_offerings WHERE id = p_offering_id) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Mata kuliah SP tidak ditemukan.');
    END IF;

    INSERT INTO public.sp_schedules (offering_id, hari, jam_mulai, jam_selesai, ruang)
    VALUES (p_offering_id, trim(p_hari), p_jam_mulai, p_jam_selesai, NULLIF(trim(COALESCE(p_ruang, '')), ''))
    RETURNING id INTO v_id;

    RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_add_schedule(INT, TEXT, TIME, TIME, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_add_schedule(INT, TEXT, TIME, TIME, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_delete_schedule(p_schedule_id INT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    DELETE FROM public.sp_schedules WHERE id = p_schedule_id;
    RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_delete_schedule(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_delete_schedule(INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_import_offerings(p_items JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_item JSONB;
    v_sched JSONB;
    v_nama TEXT;
    v_kelas TEXT;
    v_kode TEXT;
    v_sks INT;
    v_kuota INT;
    v_off_id INT;
    v_inserted INT := 0;
    v_updated INT := 0;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Format data impor matkul SP tidak valid.');
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_nama := trim(COALESCE(v_item->>'nama', ''));
        IF v_nama = '' THEN CONTINUE; END IF;

        v_kelas := COALESCE(NULLIF(trim(COALESCE(v_item->>'kelas', '')), ''), 'A');
        v_kode := NULLIF(trim(COALESCE(v_item->>'kode_mk', '')), '');
        v_sks := GREATEST(1, LEAST(6, COALESCE((v_item->>'sks')::INT, 2)));
        v_kuota := GREATEST(1, COALESCE((v_item->>'kuota')::INT, 40));

        SELECT id INTO v_off_id
        FROM public.sp_offerings
        WHERE lower(trim(nama)) = lower(v_nama)
          AND upper(trim(COALESCE(kelas, 'A'))) = upper(v_kelas)
        LIMIT 1;

        IF v_off_id IS NULL THEN
            INSERT INTO public.sp_offerings (kode_mk, nama, kelas, sks, kuota)
            VALUES (v_kode, v_nama, v_kelas, v_sks, v_kuota)
            RETURNING id INTO v_off_id;
            v_inserted := v_inserted + 1;
        ELSE
            UPDATE public.sp_offerings
            SET kode_mk = COALESCE(v_kode, kode_mk),
                sks = v_sks,
                kuota = GREATEST(v_kuota, (SELECT count(*)::INT FROM public.sp_registrations WHERE offering_id = v_off_id))
            WHERE id = v_off_id;
            v_updated := v_updated + 1;
        END IF;

        IF v_item ? 'jadwal' AND jsonb_typeof(v_item->'jadwal') = 'array' AND jsonb_array_length(v_item->'jadwal') > 0 THEN
            DELETE FROM public.sp_schedules WHERE offering_id = v_off_id;
            FOR v_sched IN SELECT * FROM jsonb_array_elements(v_item->'jadwal')
            LOOP
                INSERT INTO public.sp_schedules (offering_id, hari, jam_mulai, jam_selesai, ruang)
                VALUES (
                    v_off_id,
                    COALESCE(NULLIF(trim(v_sched->>'hari'), ''), 'Senin'),
                    (v_sched->>'jam_mulai')::TIME,
                    (v_sched->>'jam_selesai')::TIME,
                    NULLIF(trim(COALESCE(v_sched->>'ruang', '')), '')
                );
            END LOOP;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('ok', true, 'inserted', v_inserted, 'updated', v_updated);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_import_offerings(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_import_offerings(JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_list_pendaftar()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_pendaftar JSONB;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    SELECT jsonb_agg(
        jsonb_build_object(
            'nim', s.nim,
            'nama', s.nama,
            'kelas', COALESCE(s.kelas, '-'),
            'sudah_bayar', e.sudah_bayar,
            'paid_at', CASE WHEN e.paid_at IS NOT NULL THEN to_char(e.paid_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') ELSE NULL END,
            'payment_note', COALESCE(e.payment_note, ''),
            'registered_at', to_char(e.registered_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS'),
            'total_sks', COALESCE(p.total_sks, 0),
            'pilihan', COALESCE(p.arr, '[]'::JSONB)
        ) ORDER BY e.registered_at DESC, s.nim ASC
    ) INTO v_pendaftar
    FROM public.sp_enrollments e
    JOIN public.students s ON s.nim = e.nim
    JOIN (
        SELECT
            r.nim,
            sum(o.sks)::INT AS total_sks,
            jsonb_agg(
                jsonb_build_object(
                    'id', o.id,
                    'kode_mk', COALESCE(o.kode_mk, ''),
                    'nama', o.nama,
                    'kelas', COALESCE(o.kelas, 'A'),
                    'sks', o.sks
                ) ORDER BY o.nama ASC, o.kelas ASC
            ) AS arr
        FROM public.sp_registrations r
        JOIN public.sp_offerings o ON o.id = r.offering_id
        GROUP BY r.nim
    ) p ON p.nim = e.nim;

    RETURN jsonb_build_object('ok', true, 'pendaftar', COALESCE(v_pendaftar, '[]'::JSONB));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_list_pendaftar() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_list_pendaftar() TO authenticated;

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
    v_note TEXT := NULLIF(trim(COALESCE(p_payment_note, '')), '');
    v_now TIMESTAMPTZ := now();
    v_student_nama TEXT;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF v_clean_nim = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM wajib diisi.');
    END IF;

    UPDATE public.sp_enrollments
    SET sudah_bayar = v_paid,
        paid_at = CASE WHEN v_paid THEN v_now ELSE NULL END,
        payment_note = COALESCE(v_note, payment_note)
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
        format('Admin mengubah status pembayaran SP %s (%s) menjadi %s.', COALESCE(v_student_nama, v_clean_nim), v_clean_nim, CASE WHEN v_paid THEN 'SUDAH BAYAR' ELSE 'BELUM BAYAR' END),
        jsonb_build_object('sudah_bayar', v_paid, 'payment_note', v_note)
    );

    RETURN jsonb_build_object(
        'ok', true,
        'nim', v_clean_nim,
        'sudah_bayar', v_paid,
        'paid_at', CASE WHEN v_paid THEN to_char(v_now AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') ELSE NULL END,
        'message', format('Status pembayaran SP untuk NIM %s diperbarui menjadi %s.', v_clean_nim, CASE WHEN v_paid THEN 'Sudah Bayar' ELSE 'Belum Bayar' END)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_tandai_bayar(TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_tandai_bayar(TEXT, BOOLEAN, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_ubah_pilihan_mahasiswa(
    p_nim TEXT,
    p_offering_ids INT[],
    p_izinkan_lebih_kuota BOOLEAN DEFAULT FALSE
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

    IF v_total_sks < v_settings.min_sks OR v_total_sks > v_settings.max_sks THEN
        RETURN jsonb_build_object(
            'ok', false,
            'error', format('Total SKS akhir (%s SKS) harus berada di rentang %s sampai %s SKS.', v_total_sks, v_settings.min_sks, v_settings.max_sks)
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
        jsonb_build_object('removed', v_removed_ids, 'added', v_added_ids, 'total_sks', v_total_sks)
    );

    RETURN jsonb_build_object(
        'ok', true,
        'changed', true,
        'total_sks', v_total_sks,
        'message', format('Pilihan SP untuk %s (%s) berhasil diperbarui (%s SKS).', v_student.nama, v_student.nim, v_total_sks)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_ubah_pilihan_mahasiswa(TEXT, INT[], BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_ubah_pilihan_mahasiswa(TEXT, INT[], BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_sp_batal_daftar(p_nim TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_nim TEXT := trim(COALESCE(p_nim, ''));
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    DELETE FROM public.sp_enrollments WHERE nim = v_clean_nim;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Data pendaftaran SP mahasiswa tidak ditemukan.');
    END IF;

    RETURN jsonb_build_object('ok', true, 'message', format('Pendaftaran SP untuk NIM %s berhasil dibatalkan.', v_clean_nim));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_batal_daftar(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_batal_daftar(TEXT) TO authenticated;

COMMIT;
