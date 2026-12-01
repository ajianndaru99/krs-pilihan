-- ==============================================================================
-- PATCH 48: HARDENING URUTAN ANTRIAN, LOCK KONKURENSI & COOLDOWN KELUAR SESI
-- Sistem Pemilihan KRS Mata Kuliah Pilihan — FAPERTA INSTIPER Yogyakarta
-- ==============================================================================
-- Perbaikan hasil inspeksi akhir sebelum hari-H:
--   1. join_queue(): pindahkan pembacaan active_count & waiting_count KE DALAM
--      pg_advisory_xact_lock(998877) agar 100+ klik serentak pada detik pembukaan
--      tidak meloloskan semuanya menembus batas max_active.
--   2. join_queue(): tandai sesi 'active' yang sudah melewati expires_at menjadi
--      'expired' seketika agar mahasiswa tidak masuk ke pilihan dengan sisa 0 detik.
--   3. join_queue(): samakan perhitungan posisi tunggu berdasarkan nomor <= v_cur_nomor
--      (konsisten dengan FIFO queue_status) dan cegah tiket ganda akibat klik ganda.
--   4. batal_sesi_antrian(): perbarui expires_at = LEAST(COALESCE(expires_at, now()), now())
--      saat mahasiswa keluar agar tidak terkena cooldown palsu ~16 menit.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.join_queue(p_nim TEXT, p_pin TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_student RECORD;
    v_settings RECORD;
    v_cur_token TEXT;
    v_cur_state TEXT;
    v_cur_expires_at TIMESTAMPTZ;
    v_cur_nomor INT;
    v_token TEXT;
    v_nomor INT;
    v_expires_at TIMESTAMPTZ;
    v_active_count INT;
    v_waiting_count INT;
    v_waiting_pos INT;
    v_est_minutes INT;
    v_now TIMESTAMPTZ := now();
    v_sisa_detik INT := 0;
    v_last_expired_at TIMESTAMPTZ;
    v_cooldown_seconds INT := 120;
    v_elapsed_since_exp INT := 0;
    v_sisa_cooldown INT := 0;
    v_allocated_minutes INT := 15;
    v_portal_open BOOLEAN;
BEGIN
    -- 1. Baca settings tanpa lock eksklusif baris
    SELECT * INTO v_settings FROM public.settings WHERE id = 1;
    v_portal_open := public.is_portal_effectively_open(
        v_settings.portal_mode,
        v_settings.portal_open,
        v_settings.scheduled_open_at,
        v_settings.scheduled_close_at,
        v_now
    );

    IF NOT v_portal_open THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Portal pemilihan saat ini sedang DITUTUP.');
    END IF;

    -- 2. Validasi mahasiswa
    SELECT * INTO v_student FROM public.students WHERE nim = trim(COALESCE(p_nim, ''));
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM tidak terdaftar.');
    END IF;

    IF v_student.registered_at IS NOT NULL OR EXISTS (SELECT 1 FROM public.registrations WHERE nim = v_student.nim) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Mahasiswa dengan NIM ini sudah menyelesaikan pendaftaran.');
    END IF;

    -- 3. Kunci serialisasi singkat untuk alokasi & cek sesi NIM secara atomik
    PERFORM pg_advisory_xact_lock(998877);

    -- Bersihkan sesi 'active' milik NIM ini yang sebenarnya sudah lewat expires_at
    UPDATE public.queue
    SET state = 'expired'
    WHERE nim = v_student.nim
      AND state = 'active'
      AND expires_at < v_now;

    -- Periksa apakah NIM ini masih punya antrian aktif atau waiting yang sah
    SELECT token, state, expires_at, nomor
    INTO v_cur_token, v_cur_state, v_cur_expires_at, v_cur_nomor
    FROM public.queue
    WHERE nim = v_student.nim AND state IN ('waiting', 'active', 'menunggu_undian')
    ORDER BY nomor DESC LIMIT 1;

    SELECT count(*) INTO v_waiting_count FROM public.queue WHERE state = 'waiting';

    IF FOUND THEN
        IF v_cur_state = 'active' THEN
            IF v_waiting_count > 0 AND v_cur_expires_at > (v_now + interval '5 minutes') THEN
                UPDATE public.queue
                SET expires_at = v_now + interval '5 minutes'
                WHERE token = v_cur_token;
                v_cur_expires_at := v_now + interval '5 minutes';
            END IF;

            v_sisa_detik := GREATEST(0, EXTRACT(EPOCH FROM (v_cur_expires_at - v_now))::INT);
            RETURN jsonb_build_object(
                'ok', true,
                'state', 'active',
                'token', v_cur_token,
                'sisa_detik', v_sisa_detik,
                'ada_antrian', (v_waiting_count > 0)
            );
        ELSIF v_cur_state = 'waiting' THEN
            SELECT count(*) INTO v_waiting_pos
            FROM public.queue
            WHERE state = 'waiting' AND nomor <= v_cur_nomor;

            v_est_minutes := CEIL(v_waiting_pos::FLOAT / GREATEST(1, v_settings.max_active)::FLOAT * 1.5)::INT;
            RETURN jsonb_build_object(
                'ok', true,
                'state', 'waiting',
                'token', v_cur_token,
                'nomor', v_cur_nomor,
                'posisi', v_waiting_pos,
                'estimasi_menit', v_est_minutes,
                'ada_antrian', true
            );
        END IF;
    END IF;

    -- 4. Hitung slot aktif DI DALAM lock agar kapasitas max_active terjaga mutlak
    SELECT count(*) INTO v_active_count
    FROM public.queue
    WHERE state = 'active' AND expires_at >= v_now;

    -- Periksa cooldown bila baru saja kedaluwarsa saat portal padat
    SELECT expires_at INTO v_last_expired_at
    FROM public.queue
    WHERE nim = v_student.nim AND state = 'expired'
    ORDER BY entered_at DESC LIMIT 1;

    IF (v_active_count >= v_settings.max_active OR v_waiting_count > 0) AND v_last_expired_at IS NOT NULL THEN
        v_elapsed_since_exp := GREATEST(0, EXTRACT(EPOCH FROM (v_now - v_last_expired_at))::INT);
        v_sisa_cooldown := v_cooldown_seconds - v_elapsed_since_exp;
        IF v_sisa_cooldown > 0 THEN
            RETURN jsonb_build_object(
                'ok', false,
                'error', format('Sesi Anda sebelumnya berakhir. Karena antrian saat ini sedang padat, silakan tunggu %s detik lagi sebelum mencoba antri kembali.', v_sisa_cooldown),
                'cooldown', true,
                'sisa_detik', v_sisa_cooldown
            );
        END IF;
    END IF;

    -- 5. Terbitkan tiket baru (active jika slot tersedia & tidak ada antrean, selain itu waiting FIFO)
    v_token := gen_random_uuid()::TEXT;

    IF v_active_count < v_settings.max_active AND v_waiting_count = 0 THEN
        v_allocated_minutes := 15;
        v_expires_at := v_now + (v_allocated_minutes || ' minutes')::INTERVAL;
        v_sisa_detik := v_allocated_minutes * 60;

        INSERT INTO public.queue (token, nim, state, activated_at, expires_at)
        VALUES (v_token, v_student.nim, 'active', v_now, v_expires_at);

        RETURN jsonb_build_object(
            'ok', true,
            'token', v_token,
            'state', 'active',
            'sisa_detik', v_sisa_detik,
            'ada_antrian', false
        );
    ELSE
        INSERT INTO public.queue (token, nim, state)
        VALUES (v_token, v_student.nim, 'waiting')
        RETURNING nomor INTO v_nomor;

        SELECT count(*) INTO v_waiting_pos
        FROM public.queue
        WHERE state = 'waiting' AND nomor <= v_nomor;

        v_est_minutes := CEIL(v_waiting_pos::FLOAT / GREATEST(1, v_settings.max_active)::FLOAT * 1.5)::INT;

        RETURN jsonb_build_object(
            'ok', true,
            'token', v_token,
            'state', 'waiting',
            'nomor', v_nomor,
            'posisi', v_waiting_pos,
            'estimasi_menit', v_est_minutes,
            'ada_antrian', true
        );
    END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.join_queue(TEXT, TEXT) TO anon, authenticated;

-- Perbarui batal_sesi_antrian agar expires_at ikut dinormalkan ke v_now saat keluar
CREATE OR REPLACE FUNCTION public.batal_sesi_antrian(p_nim TEXT, p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_next_token TEXT;
    v_max_active INT := 30;
    v_session_min INT := 5;
    v_now TIMESTAMPTZ := now();
    v_cur_state TEXT;
BEGIN
    SELECT state INTO v_cur_state
    FROM public.queue
    WHERE token = p_token AND nim = trim(COALESCE(p_nim, ''));

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', true, 'message', 'Sesi tidak ditemukan.');
    END IF;

    -- Set state = 'expired' dan normalkan expires_at ke waktu sekarang agar cooldown akurat
    UPDATE public.queue
    SET state = 'expired',
        expires_at = LEAST(COALESCE(expires_at, v_now), v_now)
    WHERE token = p_token
      AND nim = trim(COALESCE(p_nim, ''))
      AND state IN ('active', 'waiting', 'menunggu_undian');

    -- Jika yang keluar berstatus active, promosikan 1 mahasiswa waiting teratas
    IF v_cur_state = 'active' THEN
        SELECT COALESCE(max_active, 30), COALESCE(session_duration_minutes, 5)
        INTO v_max_active, v_session_min
        FROM public.settings WHERE id = 1;

        IF (SELECT count(*) FROM public.queue WHERE state = 'active' AND expires_at >= v_now) < v_max_active THEN
            SELECT token INTO v_next_token
            FROM public.queue
            WHERE state = 'waiting'
            ORDER BY nomor ASC
            LIMIT 1
            FOR UPDATE SKIP LOCKED;

            IF v_next_token IS NOT NULL THEN
                UPDATE public.queue
                SET state = 'active',
                    activated_at = v_now,
                    expires_at = v_now + (v_session_min || ' minutes')::interval
                WHERE token = v_next_token;
            END IF;
        END IF;
    END IF;

    RETURN jsonb_build_object('ok', true, 'message', 'Sesi pemilihan berhasil dilepaskan.');
END;
$$;

GRANT EXECUTE ON FUNCTION public.batal_sesi_antrian(TEXT, TEXT) TO anon, authenticated;

COMMIT;
