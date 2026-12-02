-- ==============================================================================
-- PATCH 52: DUKUNGAN KOLOM KELAS PANJANG (MIS. LEGUMKULTURA A) & IMPOR MULTI-KELAS
-- Sistem Pemilihan KRS Mata Kuliah Pilihan — FAPERTA INSTIPER Yogyakarta
-- ==============================================================================
-- Perbaikan:
--   1. Perlebar kolom offerings.kelas dari VARCHAR(10) ke TEXT agar nama kelas
--      seperti 'BBN A', 'CENGKEH E', 'LEGUMKULTURA A' tersimpan tanpa galat.
--   2. Perbarui admin_import_offerings(JSONB) agar menyimpan kolom kelas dan
--      membedakan kelas paralel per mata kuliah (nama + kelas), bukan hanya nama.
--   3. Sertakan kolom kelas pilihan pada admin_list_pendaftar() dan
--      admin_export_pendaftaran() agar rekap & ekspor Excel admin akurat.
-- ==============================================================================

BEGIN;

-- 1. Perlebar tipe kolom offerings.kelas agar menampung >10 karakter
ALTER TABLE public.offerings
  ALTER COLUMN kelas TYPE TEXT;

-- 2. Perbarui admin_import_offerings(): simpan & bedakan kelas paralel per matkul
CREATE OR REPLACE FUNCTION public.admin_import_offerings(p_offerings JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_item JSONB;
    v_inserted INT := 0;
    v_updated INT := 0;
    v_off_id INT;
    v_nama TEXT;
    v_kelas TEXT;
    v_kuota INT;
    v_jenis TEXT;
    v_sched JSONB;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF p_offerings IS NULL OR jsonb_typeof(p_offerings) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Format data penawaran mata kuliah tidak valid.');
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_offerings) LOOP
        v_nama := trim(COALESCE(v_item->>'nama', ''));
        CONTINUE WHEN v_nama = '';

        v_jenis := lower(trim(COALESCE(v_item->>'jenis', 'matkul')));
        IF v_jenis NOT IN ('matkul', 'proyek') THEN
            v_jenis := 'matkul';
        END IF;

        v_kelas := COALESCE(
            NULLIF(trim(COALESCE(v_item->>'kelas', '')), ''),
            CASE WHEN v_jenis = 'proyek' THEN 'Semua' ELSE 'A' END
        );
        v_kuota := GREATEST(1, COALESCE((v_item->>'kuota')::INT, 30));

        SELECT id INTO v_off_id
        FROM public.offerings
        WHERE lower(trim(nama)) = lower(v_nama)
          AND lower(trim(COALESCE(kelas, 'A'))) = lower(v_kelas)
        LIMIT 1;

        IF FOUND THEN
            UPDATE public.offerings
            SET nama = v_nama,
                kelas = v_kelas,
                topik = NULLIF(trim(COALESCE(v_item->>'topik', '')), ''),
                jenis = v_jenis,
                kuota = v_kuota
            WHERE id = v_off_id;
            v_updated := v_updated + 1;
        ELSE
            INSERT INTO public.offerings (nama, kelas, topik, jenis, kuota)
            VALUES (
                v_nama,
                v_kelas,
                NULLIF(trim(COALESCE(v_item->>'topik', '')), ''),
                v_jenis,
                v_kuota
            )
            RETURNING id INTO v_off_id;
            v_inserted := v_inserted + 1;
        END IF;

        -- Hanya perbarui jadwal bila payload membawa slot jadwal tidak kosong
        IF v_item ? 'jadwal'
           AND jsonb_typeof(v_item->'jadwal') = 'array'
           AND jsonb_array_length(v_item->'jadwal') > 0 THEN
            DELETE FROM public.schedules WHERE offering_id = v_off_id;
            FOR v_sched IN SELECT * FROM jsonb_array_elements(v_item->'jadwal') LOOP
                INSERT INTO public.schedules (offering_id, hari, jam_mulai, jam_selesai, ruang)
                VALUES (
                    v_off_id,
                    v_sched->>'hari',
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

REVOKE ALL ON FUNCTION public.admin_import_offerings(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_import_offerings(JSONB) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_import_offerings(JSONB) TO authenticated;

-- 3. Perbarui admin_list_pendaftar() agar menyertakan kelas pilihan mahasiswa
CREATE OR REPLACE FUNCTION public.admin_list_pendaftar()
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
            'email', COALESCE(s.email, '-'),
            'email_terkirim', COALESCE(s.email_terkirim, FALSE),
            'registered_at', to_char(COALESCE(s.registered_at, now()) AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS'),
            'pilihan', COALESCE(p.arr, '[]'::jsonb)
        ) ORDER BY s.registered_at DESC NULLS LAST, s.nim DESC
    ) INTO v_pendaftar
    FROM public.students s
    JOIN (
        SELECT r.nim, jsonb_agg(
            jsonb_build_object(
                'id', o.id,
                'nama', o.nama,
                'kelas', COALESCE(o.kelas, 'A'),
                'jenis', o.jenis,
                'topik', COALESCE(o.topik, '-')
            ) ORDER BY o.jenis, o.nama, o.kelas
        ) AS arr
        FROM public.registrations r
        JOIN public.offerings o ON o.id = r.offering_id
        GROUP BY r.nim
    ) p ON p.nim = s.nim;

    RETURN jsonb_build_object('ok', true, 'pendaftar', COALESCE(v_pendaftar, '[]'::jsonb));
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_pendaftar() TO authenticated;

-- 4. Perbarui admin_export_pendaftaran() agar menyertakan kelas pilihan
CREATE OR REPLACE FUNCTION public.admin_export_pendaftaran()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_data JSONB;
BEGIN
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    SELECT jsonb_agg(
        jsonb_build_object(
            'nim', s.nim,
            'nama', s.nama,
            'kelas', COALESCE(s.kelas, '-'),
            'email', COALESCE(s.email, '-'),
            'offering_id', o.id,
            'nama_pilihan', o.nama,
            'kelas_pilihan', COALESCE(o.kelas, 'A'),
            'jenis', o.jenis,
            'topik', COALESCE(o.topik, '-'),
            'waktu_daftar', to_char(r.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS')
        ) ORDER BY r.created_at ASC, s.nim ASC
    ) INTO v_data
    FROM public.registrations r
    JOIN public.students s ON s.nim = r.nim
    JOIN public.offerings o ON o.id = r.offering_id;

    RETURN jsonb_build_object('ok', true, 'data', COALESCE(v_data, '[]'::JSONB));
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_export_pendaftaran() TO authenticated;

COMMIT;
