"use client";

import { useState } from "react";
import * as XLSX from "xlsx";
import { normalizeHari, parseJamRange } from "@/lib/excel-parser";

interface MasterScheduleImportProps {
  onImportOfferings: (offerings: unknown[]) => Promise<{ inserted: number; updated: number }>;
  onImportClassSchedules: (jadwal: unknown[]) => Promise<{ inserted: number }>;
  onSuccess: (msg: string) => void;
  onError: (err: string) => void;
}

interface OfferingPayload {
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

interface ClassSchedulePayload {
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
 * Ekstrak baris data sebagai objek key-value meski baris atas berisi judul/kolom kosong.
 */
function parseSheetWithSmartHeader(sheet: XLSX.WorkSheet): Record<string, unknown>[] {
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

export function MasterScheduleImport({
  onImportOfferings,
  onImportClassSchedules,
  onSuccess,
  onError,
}: MasterScheduleImportProps) {
  const [loading, setLoading] = useState(false);

  const handleDownloadTemplate = () => {
    const sampleData = [
      {
        MATKUL: "Sistem produksi tanaman penghasil bahan bakar nabati",
        KELAS: "BBN A",
        KUOTA: 25,
        HARI: "",
        JAM: "",
        RUANG: "",
        JENIS: "matkul",
      },
      {
        MATKUL: "Sistem produksi tanaman penghasil bahan bakar nabati",
        KELAS: "BBN B",
        KUOTA: 25,
        HARI: "Senin",
        JAM: "08.00-09.40",
        RUANG: "R. Kuliah 1",
        JENIS: "matkul",
      },
      {
        MATKUL: "Dasar Agronomi",
        KELAS: "SPKS G",
        KUOTA: "",
        HARI: "Selasa",
        JAM: "09.00-10.40",
        RUANG: "R. Kuliah 201",
        JENIS: "",
      },
      {
        MATKUL: "Proyek Mandiri Inovasi Agroteknologi",
        KELAS: "Semua",
        KUOTA: 150,
        HARI: "Rabu",
        JAM: "13.00-14.40",
        RUANG: "Laboratorium Terpadu",
        JENIS: "proyek",
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Master Jadwal");
    XLSX.writeFile(wb, "template_master_jadwal_keseluruhan.xlsx");
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoading(true);
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: "array" });
      const sheetName = wb.SheetNames[0];
      const sheet = wb.Sheets[sheetName];
      const rawRows = parseSheetWithSmartHeader(sheet);

      if (rawRows.length === 0) {
        onError("Berkas master jadwal kosong atau baris header (MATKUL, KELAS, KUOTA) tidak ditemukan.");
        return;
      }

      const offeringMap = new Map<string, OfferingPayload>();
      const classScheduleList: ClassSchedulePayload[] = [];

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
            const digitsOnly = valStr.replace(/[^0-9]/g, "");
            const num = digitsOnly ? parseInt(digitsOnly, 10) : NaN;
            if (!isNaN(num) && num > 0) rawKuota = num;
          } else if (keyLower === "jenis" || keyLower === "tipe") {
            if (valStr.toLowerCase().includes("proyek")) rawJenis = "proyek";
          }
        }

        if (!rawMatkul) continue;

        const parsedTime = parseJamRange(rawJam);
        const hasValidTime = Boolean(rawHari && parsedTime.jamMulai);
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
          classScheduleList.push({
            kelas: rawKelas,
            nama_matkul: rawMatkul,
            hari: hariNormalized,
            jam_mulai: jamMulai,
            jam_selesai: jamSelesai,
            ruang: rawRuang,
          });
        }
      }

      if (offeringMap.size === 0 && classScheduleList.length === 0) {
        onError("Tidak ada baris valid yang terdeteksi. Pastikan ada kolom MATKUL, KELAS, dan KUOTA/KOUTA.");
        return;
      }

      let resOfferings = { inserted: 0, updated: 0 };
      if (offeringMap.size > 0) {
        resOfferings = await onImportOfferings(Array.from(offeringMap.values()));
      }

      let resClasses = { inserted: 0 };
      if (classScheduleList.length > 0) {
        resClasses = await onImportClassSchedules(classScheduleList);
      }

      onSuccess(
        `Impor Berhasil: ${resOfferings.inserted} matkul pilihan baru ditambahkan, ${resOfferings.updated} diperbarui, dan ${resClasses.inserted} slot jadwal kelas tetap dipetakan.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gagal memproses berkas master jadwal.";
      onError(msg);
    } finally {
      setLoading(false);
      e.target.value = "";
    }
  };

  return (
    <div className="card" style={{ padding: "1.75rem", marginBottom: "1.5rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem" }}>
        <div>
          <h3 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>
            Impor Master Jadwal &amp; Mata Kuliah Pilihan
          </h3>
          <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginTop: "0.25rem" }}>
            Unggah berkas Excel atau CSV berisi daftar mata kuliah pilihan (MATKUL, KELAS, KUOTA/KOUTA) maupun
            jadwal kelas tetap. Baris judul dan kolom kosong di atas otomatis dilewati.
          </p>
        </div>

        <button type="button" className="btn btn-secondary" onClick={handleDownloadTemplate} style={{ fontSize: "0.85rem" }}>
          Unduh Template (.xlsx)
        </button>
      </div>

      <div
        style={{
          marginTop: "1.25rem",
          padding: "1.5rem",
          border: "2px dashed var(--border-color)",
          borderRadius: "var(--radius-md)",
          textAlign: "center",
          backgroundColor: "var(--bg-subtle)",
        }}
      >
        <input
          type="file"
          id="masterScheduleInput"
          accept=".xlsx, .xls, .csv"
          onChange={handleFileUpload}
          style={{ display: "none" }}
          disabled={loading}
        />
        <label
          htmlFor="masterScheduleInput"
          className="btn btn-primary"
          style={{ cursor: loading ? "not-allowed" : "pointer", display: "inline-block" }}
        >
          {loading ? "Memproses Berkas..." : "Pilih Berkas Excel / CSV"}
        </label>
        <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "0.75rem" }}>
          Mendukung format <strong>.xlsx, .xls, .csv</strong> dengan kolom: <strong>MATKUL, KELAS, KUOTA / KOUTA</strong> (opsional: HARI, JAM, RUANG, JENIS).
        </p>
      </div>
    </div>
  );
}
