-- ==============================================================================
-- PATCH 55: USULAN MATA KULIAH SEMESTER PENDEK (SP) DARI MAHASISWA KE ADMIN
-- Sistem Pemilihan KRS — FAPERTA INSTIPER Yogyakarta
-- ==============================================================================
-- Ringkasan:
--   1. Membuat tabel public.sp_course_requests dengan RLS aktif tanpa policy.
--   2. Menambah RPC sp_ajukan_matkul() bagi mahasiswa untuk mengusulkan matkul SP
--      yang belum tersedia di daftar (idempoten, batas maksimal 3 usulan pending per NIM).
--   3. Menambah RPC admin_sp_list_usulan() dan admin_sp_tindaklanjuti_usulan()
--      khusus akun administrator (termasuk opsi otomatis menambah ke sp_offerings).
--   4. Memperbarui admin_sp_status() untuk menyertakan jumlah pending_usulan.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. TABEL USULAN MATA KULIAH SP + RLS TANPA POLICY
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.sp_course_requests (
    id SERIAL PRIMARY KEY,
    nim TEXT NOT NULL REFERENCES public.students(nim) ON DELETE CASCADE,
    nama_matkul TEXT NOT NULL CHECK (char_length(trim(nama_matkul)) BETWEEN 3 AND 150),
    sks_usulan INT NOT NULL DEFAULT 2 CHECK (sks_usulan BETWEEN 1 AND 6),
    catatan TEXT NULL CHECK (catatan IS NULL OR char_length(catatan) <= 500),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    catatan_admin TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_sp_course_requests_status ON public.sp_course_requests(status);
CREATE INDEX IF NOT EXISTS idx_sp_course_requests_nim ON public.sp_course_requests(nim);

ALTER TABLE public.sp_course_requests ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 2. RPC MAHASISWA: AJUKAN USULAN MATA KULIAH SP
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

    -- Idempoten: aman saat retry jaringan apabila usulan yang sama masih pending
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
            'message', 'Usulan ini sudah pernah Anda kirim dan sedang ditinjau admin.'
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
        'message', 'Usulan mata kuliah berhasil dikirim ke admin.'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.sp_ajukan_matkul(TEXT, TEXT, INT, TEXT) TO anon, authenticated;

-- ------------------------------------------------------------------------------
-- 3. RPC ADMIN: DAFTAR USULAN & RINGKASAN PEMINAT
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_sp_list_usulan()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_usulan JSONB;
    v_ringkasan JSONB;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    SELECT jsonb_agg(
        jsonb_build_object(
            'id', r.id,
            'nim', r.nim,
            'nama', COALESCE(s.nama, '-'),
            'kelas', COALESCE(s.kelas, '-'),
            'nama_matkul', r.nama_matkul,
            'sks_usulan', r.sks_usulan,
            'catatan', COALESCE(r.catatan, ''),
            'status', r.status,
            'catatan_admin', COALESCE(r.catatan_admin, ''),
            'created_at', to_char(r.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS'),
            'resolved_at', CASE WHEN r.resolved_at IS NOT NULL THEN to_char(r.resolved_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') ELSE NULL END
        ) ORDER BY r.created_at DESC, r.id DESC
    ) INTO v_usulan
    FROM public.sp_course_requests r
    JOIN public.students s ON s.nim = r.nim;

    SELECT jsonb_agg(
        jsonb_build_object(
            'nama_matkul', g.nama_tampil,
            'jumlah_pengusul', g.jumlah_pengusul,
            'jumlah_pending', g.jumlah_pending
        ) ORDER BY g.jumlah_pengusul DESC, g.nama_tampil ASC
    ) INTO v_ringkasan
    FROM (
        SELECT
            min(trim(nama_matkul)) AS nama_tampil,
            count(*)::INT AS jumlah_pengusul,
            count(*) FILTER (WHERE status = 'pending')::INT AS jumlah_pending
        FROM public.sp_course_requests
        GROUP BY lower(trim(nama_matkul))
    ) g;

    RETURN jsonb_build_object(
        'ok', true,
        'usulan', COALESCE(v_usulan, '[]'::JSONB),
        'ringkasan', COALESCE(v_ringkasan, '[]'::JSONB)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_list_usulan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_list_usulan() TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. RPC ADMIN: TINDAK LANJUTI USULAN (SETUJUI / TOLAK + OPSIONAL TAMBAH OFFERING)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_sp_tindaklanjuti_usulan(
    p_id INT,
    p_status TEXT,
    p_catatan_admin TEXT DEFAULT NULL,
    p_tambah_ke_offerings BOOLEAN DEFAULT FALSE,
    p_kelas TEXT DEFAULT 'A',
    p_kuota INT DEFAULT 40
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
    v_req RECORD;
    v_offering_id INT := NULL;
    v_affected INT := 0;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF v_status NOT IN ('approved', 'rejected') THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Status harus "approved" atau "rejected".');
    END IF;

    SELECT * INTO v_req
    FROM public.sp_course_requests
    WHERE id = p_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Usulan mata kuliah tidak ditemukan.');
    END IF;

    IF v_status = 'approved' THEN
        -- Tandai seluruh usulan pending dengan nama mata kuliah yang sama sekaligus
        UPDATE public.sp_course_requests
        SET status = 'approved',
            catatan_admin = v_note,
            resolved_at = now()
        WHERE id = v_req.id
           OR (status = 'pending' AND lower(trim(nama_matkul)) = lower(trim(v_req.nama_matkul)));
        GET DIAGNOSTICS v_affected = ROW_COUNT;

        IF COALESCE(p_tambah_ke_offerings, FALSE) THEN
            SELECT id INTO v_offering_id
            FROM public.sp_offerings
            WHERE lower(trim(nama)) = lower(trim(v_req.nama_matkul))
              AND upper(trim(COALESCE(kelas, 'A'))) = v_kelas
            LIMIT 1;

            IF v_offering_id IS NULL THEN
                INSERT INTO public.sp_offerings (nama, kelas, sks, kuota)
                VALUES (trim(v_req.nama_matkul), v_kelas, v_req.sks_usulan, v_kuota)
                RETURNING id INTO v_offering_id;
            END IF;
        END IF;
    ELSE
        UPDATE public.sp_course_requests
        SET status = 'rejected',
            catatan_admin = v_note,
            resolved_at = now()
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
            'Admin menindaklanjuti usulan SP "%s" menjadi %s (%s baris diperbarui).',
            v_req.nama_matkul,
            v_status,
            v_affected
        ),
        jsonb_build_object(
            'request_id', v_req.id,
            'status', v_status,
            'offering_id', v_offering_id,
            'tambah_ke_offerings', COALESCE(p_tambah_ke_offerings, FALSE),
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
                format('Usulan "%s" disetujui (%s pengusul) dan tersedia di daftar Matkul SP (Kelas %s).', v_req.nama_matkul, v_affected, v_kelas)
            WHEN v_status = 'approved' THEN
                format('Usulan "%s" disetujui (%s pengusul).', v_req.nama_matkul, v_affected)
            ELSE
                format('Usulan "%s" ditolak.', v_req.nama_matkul)
        END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_tindaklanjuti_usulan(INT, TEXT, TEXT, BOOLEAN, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_tindaklanjuti_usulan(INT, TEXT, TEXT, BOOLEAN, TEXT, INT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 5. PERBARUI admin_sp_status() AGAR MENYERTAKAN pending_usulan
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
    v_pending_usulan INT := 0;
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
    SELECT count(*)::INT INTO v_pending_usulan FROM public.sp_course_requests WHERE status = 'pending';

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
        'total_offerings', v_total_offerings,
        'pending_usulan', v_pending_usulan
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_sp_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sp_status() TO authenticated;

COMMIT;
