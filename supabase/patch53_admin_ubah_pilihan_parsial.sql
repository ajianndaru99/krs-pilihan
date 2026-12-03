-- ==============================================================================
-- PATCH 53: UBAH / HAPUS PILIHAN MATA KULIAH SECARA PARSIAL OLEH ADMIN
-- Sistem Pemilihan KRS Mata Kuliah Pilihan — FAPERTA INSTIPER Yogyakarta
-- ==============================================================================
-- Kegunaan:
--   Menambah RPC admin_ubah_pilihan_mahasiswa() agar admin dapat menghapus atau
--   mengganti mata kuliah tertentu milik mahasiswa yang sudah terdaftar tanpa
--   membatalkan pilihan lainnya dan tanpa mengganggu sesi mahasiswa yang sedang berjalan.
-- Catatan:
--   - Tidak mengubah tanda tangan atau isi RPC mahasiswa (daftar, join_queue,
--     queue_status, list_offerings, cek_nim) maupun admin_batal_daftar().
--   - Mengunci baris offerings secara deterministik (ORDER BY id ASC FOR UPDATE)
--     sehingga bebas deadlock bila dijalankan bersamaan dengan pendaftaran mahasiswa.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.admin_ubah_pilihan_mahasiswa(
    p_nim TEXT,
    p_offering_ids INT[],
    p_izinkan_lebih_kuota BOOLEAN DEFAULT FALSE,
    p_reset_email_status BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_nim TEXT := trim(COALESCE(p_nim, ''));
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
    v_base_name TEXT;
    v_nama_arr TEXT[] := ARRAY[]::TEXT[];
    v_base_arr TEXT[] := ARRAY[]::TEXT[];
BEGIN
    -- 1. Validasi otorisasi administrator
    IF NOT public.is_admin() THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Akses ditolak: Hanya untuk akun administrator.');
    END IF;

    IF v_clean_nim = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'NIM mahasiswa wajib diisi.');
    END IF;

    -- 2. Validasi jumlah pilihan akhir (minimal 1, maksimal 4) & anti-duplikasi ID
    v_count := array_length(p_offering_ids, 1);
    IF p_offering_ids IS NULL OR v_count IS NULL OR v_count < 1 OR v_count > 4 THEN
        RETURN jsonb_build_object(
            'ok', false,
            'error', 'Pilihan akhir harus berjumlah minimal 1 dan maksimal 4 mata kuliah. Gunakan "Batalkan Semua" bila ingin mengosongkan seluruh pilihan.'
        );
    END IF;

    SELECT count(DISTINCT x)::INT INTO v_unique_count
    FROM unnest(p_offering_ids) AS x
    WHERE x IS NOT NULL;

    IF v_unique_count <> v_count THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Terdapat duplikasi atau ID mata kuliah tidak valid.');
    END IF;

    -- 3. Kunci baris mahasiswa secara eksklusif
    SELECT * INTO v_student
    FROM public.students
    WHERE nim = v_clean_nim
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Data mahasiswa tidak ditemukan.');
    END IF;

    SELECT COALESCE(array_agg(offering_id ORDER BY offering_id ASC), ARRAY[]::INT[])
    INTO v_old_ids
    FROM public.registrations
    WHERE nim = v_student.nim;

    IF array_length(v_old_ids, 1) IS NULL THEN
        RETURN jsonb_build_object(
            'ok', false,
            'error', 'Mahasiswa ini belum memiliki pendaftaran aktif yang dapat diubah.'
        );
    END IF;

    -- 4. Hitung selisih penghapusan dan penambahan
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
        RETURN jsonb_build_object('ok', true, 'message', 'Tidak ada perubahan pilihan.', 'changed', false);
    END IF;

    -- 5. Kunci seluruh baris offerings terdampak secara deterministik (ORDER BY id ASC)
    SELECT COALESCE(array_agg(DISTINCT x ORDER BY x ASC), ARRAY[]::INT[])
    INTO v_lock_ids
    FROM unnest(v_old_ids || p_offering_ids) AS x;

    PERFORM 1
    FROM public.offerings
    WHERE id = ANY(v_lock_ids)
    ORDER BY id ASC
    FOR UPDATE;

    SELECT count(*)::INT INTO v_found_offerings
    FROM public.offerings
    WHERE id = ANY(p_offering_ids);

    IF v_found_offerings <> v_count THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Salah satu mata kuliah pilihan tidak ditemukan di database.');
    END IF;

    -- 6. Validasi integritas akademik & kuota sebelum melakukan mutasi apa pun
    FOR v_off IN
        SELECT o.*
        FROM public.offerings o
        WHERE o.id = ANY(p_offering_ids)
        ORDER BY o.id ASC
    LOOP
        v_base_name := public.normalize_course_name(v_off.nama);

        IF v_off.nama = ANY(v_nama_arr) OR (v_base_name <> '' AND v_base_name = ANY(v_base_arr)) THEN
            RETURN jsonb_build_object(
                'ok', false,
                'error', format('Mata kuliah "%s" tidak boleh dipilih lebih dari satu kali pada kelas berbeda.', v_off.nama)
            );
        END IF;

        v_nama_arr := array_append(v_nama_arr, v_off.nama);
        IF v_base_name <> '' THEN
            v_base_arr := array_append(v_base_arr, v_base_name);
        END IF;

        -- Validasi tambahan khusus untuk mata kuliah baru yang ditambahkan
        IF v_off.id = ANY(v_added_ids) THEN
            IF v_student.kelas IS NOT NULL AND trim(v_student.kelas) <> '' THEN
                IF EXISTS (
                    SELECT 1
                    FROM public.class_schedules cs
                    WHERE cs.kelas = v_student.kelas
                      AND COALESCE(NULLIF(trim(cs.nama_matkul), ''), trim(cs.matkul)) IS NOT NULL
                      AND (
                        public.normalize_course_name(v_off.nama) = public.normalize_course_name(COALESCE(NULLIF(trim(cs.nama_matkul), ''), cs.matkul))
                        OR lower(trim(v_off.nama)) = lower(trim(COALESCE(NULLIF(trim(cs.nama_matkul), ''), cs.matkul)))
                      )
                ) THEN
                    RETURN jsonb_build_object(
                        'ok', false,
                        'error', format('Mata kuliah "%s" merupakan mata kuliah wajib kelas %s dan tidak dapat ditambahkan.', v_off.nama, v_student.kelas)
                    );
                END IF;
            END IF;

            IF NOT COALESCE(p_izinkan_lebih_kuota, FALSE) THEN
                SELECT count(*)::INT INTO v_current_terisi
                FROM public.registrations
                WHERE offering_id = v_off.id;

                IF v_current_terisi >= v_off.kuota THEN
                    RETURN jsonb_build_object(
                        'ok', false,
                        'error', format('Kuota "%s" (Kelas %s) sudah penuh (%s/%s). Centang opsi lampaui kuota hanya bila disetujui prodi.', v_off.nama, COALESCE(v_off.kelas, 'A'), v_current_terisi, v_off.kuota)
                    );
                END IF;
            END IF;
        END IF;
    END LOOP;

    -- 7. Terapkan perubahan secara atomik (tetap pertahankan registered_at mahasiswa)
    IF COALESCE(array_length(v_removed_ids, 1), 0) > 0 THEN
        DELETE FROM public.registrations
        WHERE nim = v_student.nim
          AND offering_id = ANY(v_removed_ids);
    END IF;

    IF COALESCE(array_length(v_added_ids, 1), 0) > 0 THEN
        INSERT INTO public.registrations (nim, offering_id)
        SELECT v_student.nim, unnest(v_added_ids)
        ON CONFLICT (nim, offering_id) DO NOTHING;
    END IF;

    IF COALESCE(p_reset_email_status, TRUE)
       AND v_student.email IS NOT NULL
       AND trim(v_student.email) <> '' THEN
        UPDATE public.students
        SET email_terkirim = FALSE
        WHERE nim = v_student.nim;
    END IF;

    INSERT INTO public.system_logs (level, event_type, nim, nama, pesan, detail)
    VALUES (
        'info',
        'ADMIN_UBAH_PILIHAN',
        v_student.nim,
        v_student.nama,
        format(
            'Admin memperbarui sebagian pilihan KRS %s (%s): hapus %s matkul, tambah %s matkul.',
            v_student.nama,
            v_student.nim,
            COALESCE(array_length(v_removed_ids, 1), 0),
            COALESCE(array_length(v_added_ids, 1), 0)
        ),
        jsonb_build_object(
            'old_offering_ids', v_old_ids,
            'new_offering_ids', p_offering_ids,
            'removed_offering_ids', v_removed_ids,
            'added_offering_ids', v_added_ids,
            'izinkan_lebih_kuota', COALESCE(p_izinkan_lebih_kuota, FALSE),
            'reset_email_status', COALESCE(p_reset_email_status, TRUE)
        )
    );

    RETURN jsonb_build_object(
        'ok', true,
        'changed', true,
        'removed_count', COALESCE(array_length(v_removed_ids, 1), 0),
        'added_count', COALESCE(array_length(v_added_ids, 1), 0),
        'message', format('Pilihan mata kuliah untuk %s (%s) berhasil diperbarui.', v_student.nama, v_student.nim)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_ubah_pilihan_mahasiswa(TEXT, INT[], BOOLEAN, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_ubah_pilihan_mahasiswa(TEXT, INT[], BOOLEAN, BOOLEAN) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_ubah_pilihan_mahasiswa(TEXT, INT[], BOOLEAN, BOOLEAN) TO authenticated;

COMMIT;
