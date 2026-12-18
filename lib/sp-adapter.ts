// ==============================================================================
// ADAPTER & LOGIKA MURNI MODUL SEMESTER PENDEK (SP)
// ==============================================================================

import { normalizeHari, parseJamRange } from "./excel-parser";
import { isTimeClash } from "./schedule-conflict";
import type { SpAdminStatus, SpOffering, SpPendaftarItem } from "./sp-types";

export const DEFAULT_SP_MIN_SKS = 1;
export const DEFAULT_SP_MAX_SKS = 6;

export interface SpImportPayloadItem {
  kode_mk: string;
  nama: string;
  kelas: string;
  sks: number;
  kuota: number;
  jadwal: Array<{
    hari: string;
    jam_mulai: string;
    jam_selesai: string;
    ruang: string;
  }>;
}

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

/**
 * Mengambil nilai kolom dari objek baris Excel secara toleran terhadap variasi header.
 */
function pickCell(row: Record<string, unknown>, keys: string[]): string {
  for (const [k, v] of Object.entries(row)) {
    const cleanKey = k.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (keys.includes(cleanKey) && v !== null && v !== undefined) {
      const str = String(v).trim();
      if (str !== "") return str;
    }
  }
  return "";
}

/**
 * Parser baris Excel/CSV untuk impor massal mata kuliah SP.
 */
export function parseSpOfferingsImportRows(rawRows: Record<string, unknown>[]): SpImportPayloadItem[] {
  const result: SpImportPayloadItem[] = [];

  for (const row of rawRows) {
    const nama = pickCell(row, ["nama", "namamatkul", "matakuliah", "matkul", "mk"]);
    if (!nama) continue;

    const kodeMk = pickCell(row, ["kodemk", "kode", "kodematakuliah"]);
    const kelas = pickCell(row, ["kelas", "kls"]) || "A";
    const sksRaw = Number(pickCell(row, ["sks", "bobotsks", "jumlahsks"]));
    const kuotaRaw = Number(pickCell(row, ["kuota", "kapasitas", "kouta"]));
    const hariRaw = pickCell(row, ["hari", "day"]);
    const jamRaw = pickCell(row, ["jam", "waktu", "jampukul"]);
    const jamMulaiRaw = pickCell(row, ["jammulai", "mulai"]);
    const jamSelesaiRaw = pickCell(row, ["jamselesai", "selesai"]);
    const ruang = pickCell(row, ["ruang", "ruangan", "lokasi"]);

    const sks = Number.isFinite(sksRaw) && sksRaw >= 1 && sksRaw <= 6 ? Math.trunc(sksRaw) : 2;
    const kuota = Number.isFinite(kuotaRaw) && kuotaRaw >= 1 ? Math.trunc(kuotaRaw) : 40;

    const { jamMulai, jamSelesai } = parseJamRange(jamRaw, jamMulaiRaw, jamSelesaiRaw);
    const jadwal =
      hariRaw && jamMulai && jamSelesai
        ? [
            {
              hari: normalizeHari(hariRaw),
              jam_mulai: jamMulai,
              jam_selesai: jamSelesai,
              ruang,
            },
          ]
        : [];

    result.push({
      kode_mk: kodeMk,
      nama,
      kelas: kelas.toUpperCase(),
      sks,
      kuota,
      jadwal,
    });
  }

  return result;
}
