// ==============================================================================
// TIPE DATA MODUL SEMESTER PENDEK (SP)
// ==============================================================================

import type { OfferingSchedule } from "./types";

export interface SpPortalStatus {
  ok: boolean;
  server_now: string;
  portal_open: boolean;
  portal_mode: "manual" | "scheduled";
  portal_phase: "upcoming" | "open" | "closed";
  scheduled_open_at: string | null;
  scheduled_close_at: string | null;
  portal_note: string;
  seconds_remaining: number | null;
  min_sks: number;
  max_sks: number;
  error?: string;
}

export interface SpOffering {
  id: number;
  kode_mk: string;
  nama: string;
  kelas: string;
  sks: number;
  kuota: number;
  terisi: number;
  sisa: number;
  jadwal: OfferingSchedule[];
}

export interface SpStudentUsulanItem {
  id: number;
  nama_matkul: string;
  sks_usulan: number;
  catatan: string;
  status: "pending" | "approved" | "rejected";
  catatan_admin: string;
  created_at: string;
  resolved_at: string | null;
}

export interface SpStudentCheckResponse {
  ok: boolean;
  error?: string;
  sudah_daftar?: boolean;
  nim?: string;
  nama?: string;
  kelas?: string;
  sudah_bayar?: boolean;
  paid_at?: string | null;
  registered_at?: string;
  total_sks?: number;
  portal_open?: boolean;
  min_sks?: number;
  max_sks?: number;
  has_pending_usulan?: boolean;
  usulan_saya?: SpStudentUsulanItem[];
}

export interface SpPendaftarPilihanItem {
  id: number;
  kode_mk: string;
  nama: string;
  kelas: string;
  sks: number;
}

export interface SpPendaftarItem {
  nim: string;
  nama: string;
  kelas: string;
  sudah_bayar: boolean;
  paid_at: string | null;
  payment_note: string;
  registered_at: string;
  total_sks: number;
  pilihan: SpPendaftarPilihanItem[];
}

export interface SpAdminStatus {
  portal_open: boolean;
  portal_mode: "manual" | "scheduled";
  scheduled_open_at: string | null;
  scheduled_close_at: string | null;
  portal_note: string;
  min_sks: number;
  max_sks: number;
  server_now: string;
  total_pendaftar: number;
  sudah_bayar: number;
  belum_bayar: number;
  total_offerings: number;
  pending_usulan: number;
}

export interface SpUsulanItem {
  id: number;
  nim: string;
  nama: string;
  kelas: string;
  nama_matkul: string;
  sks_usulan: number;
  catatan: string;
  status: "pending" | "approved" | "rejected";
  catatan_admin: string;
  created_at: string;
  resolved_at: string | null;
}

export interface SpUsulanRingkasan {
  nama_matkul: string;
  jumlah_pengusul: number;
  jumlah_pending: number;
}

export interface SpBuktiResponse {
  ok: boolean;
  error?: string;
  mahasiswa?: {
    nim: string;
    nama: string;
    kelas: string;
  };
  pendaftaran?: {
    waktu_daftar: string | null;
    sudah_bayar: boolean;
    paid_at: string | null;
    payment_note: string;
    total_sks: number;
    pilihan: Array<{
      id: number;
      kode_mk: string;
      nama: string;
      kelas: string;
      sks: number;
      jadwal: OfferingSchedule[];
    }>;
  };
}
