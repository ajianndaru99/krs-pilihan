-- ==============================================================================
-- PATCH 47: PERBAIKI KOLOM updated_at PADA TABEL settings
-- Sistem Pemilihan KRS Mata Kuliah Pilihan — FAPERTA INSTIPER Yogyakarta
-- ==============================================================================
-- Penyebab galat sebelumnya:
--   Fungsi admin_atur_portal() dan admin_toggle_portal() di Patch 46 mengisi
--   kolom settings.updated_at, sedangkan tabel public.settings sejak skema awal
--   belum memiliki kolom updated_at, sehingga memunculkan galat:
--   'column "updated_at" of relation "settings" does not exist'.
--
-- Solusi:
--   Tambahkan kolom updated_at ke tabel public.settings secara idempoten.
-- ==============================================================================

BEGIN;

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

COMMIT;
