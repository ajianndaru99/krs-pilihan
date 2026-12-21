// ==============================================================================
// ADAPTER & LOGIKA MURNI MODUL SEMESTER PENDEK (SP)
// ==============================================================================

import { isTimeClash } from "./schedule-conflict";
import type {
  SpAdminStatus,
  SpOffering,
  SpPendaftarItem,
  SpUsulanItem,
  SpUsulanRingkasan,
} from "./sp-types";

export const DEFAULT_SP_MIN_SKS = 1;
export const DEFAULT_SP_MAX_SKS = 6;

export function normalizeSpAdminStatus(raw: unknown): SpAdminStatus | null {
  if (!raw || typeof raw !== "object") return null;
  const st = raw as Partial<SpAdminStatus> & { ok?: boolean };
  if (st.ok === false) return null;

  return {
    portal_open: Boolean(st.portal_open),
    portal_mode: st.portal_mode === "scheduled" ? "scheduled" : "manual",
    scheduled_open_at: st.scheduled_open_at ?? null,
    scheduled_close_at: st.scheduled_close_at ?? null,
    portal_note: st.portal_note ?? "",
    min_sks: st.min_sks ?? DEFAULT_SP_MIN_SKS,
    max_sks: st.max_sks ?? DEFAULT_SP_MAX_SKS,
    server_now: st.server_now ?? "",
    total_pendaftar: st.total_pendaftar ?? 0,
    sudah_bayar: st.sudah_bayar ?? 0,
    belum_bayar: st.belum_bayar ?? 0,
    total_offerings: st.total_offerings ?? 0,
    pending_usulan: st.pending_usulan ?? 0,
  };
}

export function parseSpOfferingsData(raw: unknown): SpOffering[] {
  if (!raw || typeof raw !== "object") return [];
  const res = raw as { ok?: boolean; offerings?: SpOffering[] };
  if (res.ok && Array.isArray(res.offerings)) {
    return res.offerings;
  }
  return [];
}

export function parseSpPendaftarData(raw: unknown): SpPendaftarItem[] {
  if (!raw || typeof raw !== "object") return [];
  const res = raw as { ok?: boolean; pendaftar?: SpPendaftarItem[] };
  if (res.ok && Array.isArray(res.pendaftar)) {
    return res.pendaftar;
  }
  return [];
}

export function parseSpUsulanData(raw: unknown): {
  usulan: SpUsulanItem[];
  ringkasan: SpUsulanRingkasan[];
} {
  if (!raw || typeof raw !== "object") {
    return { usulan: [], ringkasan: [] };
  }
  const res = raw as {
    ok?: boolean;
    usulan?: SpUsulanItem[];
    ringkasan?: SpUsulanRingkasan[];
  };
  if (res.ok === false) {
    return { usulan: [], ringkasan: [] };
  }
  return {
    usulan: Array.isArray(res.usulan) ? res.usulan : [],
    ringkasan: Array.isArray(res.ringkasan) ? res.ringkasan : [],
  };
}

/**
 * Cari bentrok jam antar mata kuliah SP yang dipilih.
 * Mengembalikan detail bentrok untuk ditampilkan sebagai peringatan lunak.
 */
export function findSpScheduleClash(
  target: SpOffering,
  selectedOfferings: SpOffering[]
): { hasClash: boolean; conflictWith?: string; detail?: string } {
  for (const sel of selectedOfferings) {
    if (sel.id === target.id) continue;
    for (const jTarget of target.jadwal || []) {
      for (const jSel of sel.jadwal || []) {
        if (isTimeClash(jTarget, jSel)) {
          return {
            hasClash: true,
            conflictWith: `${sel.nama} (Kelas ${sel.kelas})`,
            detail: `${jTarget.hari} (${jTarget.jam_mulai.slice(0, 5)}-${jTarget.jam_selesai.slice(0, 5)}) bersamaan dengan ${sel.nama} (${jSel.jam_mulai.slice(0, 5)}-${jSel.jam_selesai.slice(0, 5)})`,
          };
        }
      }
    }
  }
  return { hasClash: false };
}
