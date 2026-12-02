import * as XLSX from "xlsx";
import { normalizeHari, parseJamRange } from "@/lib/excel-parser";

export interface OfferingImportPayload {
  nama: string;
  kelas: string;
  topik: string;
  jenis: "matkul" | "proyek";
  kuota: number;
  jadwal: Array<{
    hari: string;
    jam_mulai: string;
    jam_selesai: string;
    ruang: string;
  }>;
}

export interface ClassScheduleImportPayload {
  kelas: string;
  nama_matkul: string;
  hari: string;
  jam_mulai: string;
  jam_selesai: string;
  ruang: string;
}

const KNOWN_HEADER_KEYS = new Set([
  "hari",
  "jam",
  "waktu",
  "matkul",
  "namamatkul",
  "matakuliah",
  "kelas",
  "rombel",
  "kuota",
  "kouta",
  "kapasitas",
  "jenis",
  "tipe",
  "ruang",
  "ruangan",
]);

function normalizeHeaderKey(raw: unknown): string {
  return String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Ekstrak baris sheet meski baris atas berisi judul/kolom kosong.
 */
export function parseSheetWithSmartHeader(sheet: XLSX.WorkSheet): Record<string, unknown>[] {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
  if (matrix.length === 0) return [];

  let headerRowIdx = -1;
  const maxScan = Math.min(matrix.length, 25);

  for (let i = 0; i < maxScan; i++) {
    const cells = Array.isArray(matrix[i]) ? matrix[i] : [];
    const normalizedCells = cells.map(normalizeHeaderKey).filter(Boolean);
    const hasMatkul = normalizedCells.some(
      (k) => k === "matkul" || k === "namamatkul" || k === "matakuliah"
    );
    const matchedKnown = normalizedCells.filter((k) => KNOWN_HEADER_KEYS.has(k)).length;
    if (hasMatkul && matchedKnown >= 2) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx === -1) {
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
  }

  const headerCells = (matrix[headerRowIdx] || []).map((cell) => String(cell ?? "").trim());
  const rows: Record<string, unknown>[] = [];

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rowCells = matrix[r];
    if (!Array.isArray(rowCells)) continue;
    const obj: Record<string, unknown> = {};
    let hasValue = false;

    for (let c = 0; c < headerCells.length; c++) {
      const headerName = headerCells[c];
      if (!headerName) continue;
      const val = rowCells[c] ?? "";
      if (String(val).trim() !== "") hasValue = true;
      obj[headerName] = val;
    }

    if (hasValue) rows.push(obj);
  }

  return rows;
}

/**
 * Parse berkas Excel/CSV (ArrayBuffer) atau teks CSV langsung menjadi payload impor.
 */
export function parseScheduleSource(
  source: { type: "buffer"; data: ArrayBuffer } | { type: "csv"; text: string }
): {
  offerings: OfferingImportPayload[];
  classSchedules: ClassScheduleImportPayload[];
} {
  const wb =
    source.type === "buffer"
      ? XLSX.read(source.data, { type: "array" })
      : XLSX.read(source.text, { type: "string" });
  const sheetName = wb.SheetNames[0];
  const sheet = sheetName ? wb.Sheets[sheetName] : undefined;
  if (!sheet) return { offerings: [], classSchedules: [] };

  const rawRows = parseSheetWithSmartHeader(sheet);
  return buildScheduleImportPayloads(rawRows);
}

/**
 * Petakan baris tabel impor ke daftar penawaran mata kuliah pilihan & jadwal kelas tetap.
 */
export function buildScheduleImportPayloads(rawRows: Record<string, unknown>[]): {
  offerings: OfferingImportPayload[];
  classSchedules: ClassScheduleImportPayload[];
} {
  const offeringMap = new Map<string, OfferingImportPayload>();
  const classSchedules: ClassScheduleImportPayload[] = [];

  for (const row of rawRows) {
    let rawHari = "";
    let rawJam = "";
    let rawMatkul = "";
    let rawKelas = "";
    let rawRuang = "";
    let rawKuota: number | undefined = undefined;
    let rawJenis: "matkul" | "proyek" = "matkul";

    for (const [k, v] of Object.entries(row)) {
      const keyLower = normalizeHeaderKey(k);
      const valStr = String(v ?? "").trim();

      if (keyLower === "hari") rawHari = valStr;
      else if (keyLower === "jam" || keyLower === "waktu") rawJam = valStr;
      else if (keyLower === "matkul" || keyLower === "namamatkul" || keyLower === "matakuliah") {
        rawMatkul = valStr;
      } else if (keyLower === "kelas" || keyLower === "rombel") rawKelas = valStr;
      else if (keyLower === "ruang" || keyLower === "ruangan") rawRuang = valStr;
      else if (keyLower === "kuota" || keyLower === "kouta" || keyLower === "kapasitas") {
        const match = valStr.match(/\d+/);
        const num = match ? parseInt(match[0], 10) : NaN;
        if (!isNaN(num) && num > 0) rawKuota = num;
      } else if (keyLower === "jenis" || keyLower === "tipe") {
        if (valStr.toLowerCase().includes("proyek")) rawJenis = "proyek";
      }
    }

    if (!rawMatkul) continue;

    const parsedTime = parseJamRange(rawJam);
    const hasValidTime = Boolean(rawHari && parsedTime.jamMulai && parsedTime.jamSelesai);
    const hariNormalized = normalizeHari(rawHari);
    const jamMulai = parsedTime.jamMulai || "08:00:00";
    const jamSelesai = parsedTime.jamSelesai || "09:40:00";

    const isPilihan =
      rawKuota !== undefined ||
      rawKelas.toLowerCase().includes("pilihan") ||
      rawJenis === "proyek" ||
      !hasValidTime;

    if (isPilihan) {
      const cleanKelas = rawKelas || (rawJenis === "proyek" ? "Semua" : "A");
      const key = `${rawMatkul.toLowerCase()}__${cleanKelas.toLowerCase()}`;
      if (!offeringMap.has(key)) {
        offeringMap.set(key, {
          nama: rawMatkul,
          kelas: cleanKelas,
          topik: "",
          jenis: rawJenis,
          kuota: rawKuota || (rawJenis === "proyek" ? 150 : 30),
          jadwal: [],
        });
      }
      if (hasValidTime) {
        offeringMap.get(key)!.jadwal.push({
          hari: hariNormalized,
          jam_mulai: jamMulai,
          jam_selesai: jamSelesai,
          ruang: rawRuang,
        });
      }
    } else if (rawKelas && !rawKelas.toLowerCase().includes("pilihan")) {
      classSchedules.push({
        kelas: rawKelas,
        nama_matkul: rawMatkul,
        hari: hariNormalized,
        jam_mulai: jamMulai,
        jam_selesai: jamSelesai,
        ruang: rawRuang,
      });
    }
  }

  return { offerings: Array.from(offeringMap.values()), classSchedules };
}
