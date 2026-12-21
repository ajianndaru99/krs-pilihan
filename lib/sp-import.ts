// ==============================================================================
// PARSER & TEMPLATE IMPOR MATA KULIAH SEMESTER PENDEK (SP)
// ==============================================================================

import * as XLSX from "xlsx";
import { normalizeHari, parseJamRange } from "./excel-parser";

export const SP_IMPORT_TEMPLATE_HEADERS = [
  "Kode MK",
  "Nama Mata Kuliah",
  "Kelas",
  "SKS",
  "Kuota",
  "Hari",
  "Jam",
  "Ruang",
] as const;

export const MAX_SP_IMPORT_ITEMS = 500;

export interface SpImportJadwalItem {
  hari: string;
  jam_mulai: string;
  jam_selesai: string;
  ruang: string;
}

export interface SpImportPayloadItem {
  kode_mk: string;
  nama: string;
  kelas: string;
  sks: number;
  kuota: number;
  jadwal: SpImportJadwalItem[];
}

export interface SpImportParseResult {
  items: SpImportPayloadItem[];
  skipped: number;
}

/**
 * Mengambil nilai kolom dari objek baris secara toleran terhadap variasi header.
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
 * Mengekstrak bilangan bulat pertama dari teks seperti "3 SKS" atau "40 MAHASISWA".
 */
function extractInt(raw: string): number | null {
  if (!raw) return null;
  const match = raw.match(/\d+/);
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

function detectDelimiter(text: string): string {
  const firstLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) return ",";

  const candidates = [";", ",", "\t"];
  let best = ",";
  let bestCount = -1;
  for (const delim of candidates) {
    const count = firstLine.split(delim).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

/**
 * Membaca berkas Excel (.xlsx/.xls/.csv) atau teks tempel CSV/TSV menjadi baris objek.
 */
export function readSpImportSource(input: ArrayBuffer | string): Record<string, unknown>[] {
  let workbook: XLSX.WorkBook;
  if (typeof input === "string") {
    const cleaned = input.replace(/^\uFEFF/, "").trim();
    if (!cleaned) return [];
    const delimiter = detectDelimiter(cleaned);
    workbook = XLSX.read(cleaned, { type: "string", FS: delimiter });
  } else {
    workbook = XLSX.read(input, { type: "array" });
  }

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];
  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet) return [];

  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: "",
    raw: false,
  });
}

/**
 * Mengubah baris mentah hasil pembacaan Excel/CSV menjadi payload impor SP tergabung.
 * Baris dengan nama mata kuliah + kelas yang sama digabungkan jadwal pertemuannya.
 */
export function parseSpOfferingsImportRows(rawRows: Record<string, unknown>[]): SpImportParseResult {
  const map = new Map<string, SpImportPayloadItem>();
  let skipped = 0;

  for (const row of rawRows) {
    const nama = pickCell(row, [
      "nama",
      "namamatkul",
      "namamatakuliah",
      "matakuliah",
      "matkul",
      "namamk",
      "mk",
    ]);
    if (!nama) {
      skipped += 1;
      continue;
    }

    const kodeMk = pickCell(row, ["kodemk", "kode", "kdmk", "kodematakuliah"]);
    const kelas = (pickCell(row, ["kelas", "kls", "rombel"]) || "A").toUpperCase();
    const sksParsed = extractInt(pickCell(row, ["sks", "bobotsks", "jumlahsks", "bobot"]));
    const kuotaParsed = extractInt(pickCell(row, ["kuota", "kouta", "kapasitas", "dayatampung"]));
    const hariRaw = pickCell(row, ["hari", "day"]);
    const jamRaw = pickCell(row, ["jam", "waktu", "jampukul"]);
    const jamMulaiRaw = pickCell(row, ["jammulai", "mulai"]);
    const jamSelesaiRaw = pickCell(row, ["jamselesai", "selesai"]);
    const ruang = pickCell(row, ["ruang", "ruangan", "lokasi"]);

    const sks = sksParsed !== null && sksParsed >= 1 && sksParsed <= 6 ? sksParsed : 2;
    const kuota = kuotaParsed !== null && kuotaParsed >= 1 ? kuotaParsed : 40;

    const { jamMulai, jamSelesai } = parseJamRange(jamRaw, jamMulaiRaw, jamSelesaiRaw);
    const newJadwal: SpImportJadwalItem | null =
      hariRaw && jamMulai && jamSelesai
        ? {
            hari: normalizeHari(hariRaw),
            jam_mulai: jamMulai,
            jam_selesai: jamSelesai,
            ruang,
          }
        : null;

    const key = `${nama.toLowerCase()}__${kelas}`;
    const existing = map.get(key);

    if (!existing) {
      if (map.size >= MAX_SP_IMPORT_ITEMS) {
        skipped += 1;
        continue;
      }
      map.set(key, {
        kode_mk: kodeMk,
        nama,
        kelas,
        sks,
        kuota,
        jadwal: newJadwal ? [newJadwal] : [],
      });
      continue;
    }

    if (!existing.kode_mk && kodeMk) existing.kode_mk = kodeMk;
    if (existing.kuota === 40 && kuotaParsed !== null && kuotaParsed >= 1) {
      existing.kuota = kuotaParsed;
    }
    if (newJadwal) {
      const isDuplicateSlot = existing.jadwal.some(
        (j) =>
          j.hari.toLowerCase() === newJadwal.hari.toLowerCase() &&
          j.jam_mulai === newJadwal.jam_mulai &&
          j.jam_selesai === newJadwal.jam_selesai
      );
      if (!isDuplicateSlot) {
        existing.jadwal.push(newJadwal);
      }
    }
  }

  return {
    items: Array.from(map.values()),
    skipped,
  };
}
