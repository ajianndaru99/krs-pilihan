"use client";

import { useState } from "react";
import * as XLSX from "xlsx";
import {
  ClassScheduleImportPayload,
  OfferingImportPayload,
  parseScheduleSource,
} from "@/lib/schedule-import";

interface MasterScheduleImportProps {
  onImportOfferings: (offerings: OfferingImportPayload[]) => Promise<{ inserted: number; updated: number }>;
  onImportClassSchedules: (jadwal: ClassScheduleImportPayload[]) => Promise<{ inserted: number }>;
  onSuccess: (msg: string) => void;
  onError: (err: string) => void;
}

export function MasterScheduleImport({
  onImportOfferings,
  onImportClassSchedules,
  onSuccess,
  onError,
}: MasterScheduleImportProps) {
  const [loading, setLoading] = useState(false);
  const [showCsvPaste, setShowCsvPaste] = useState(false);
  const [csvText, setCsvText] = useState("");

  const handleDownloadTemplate = () => {
    const sampleData = [
      {
        HARI: "KAMIS",
        MATKUL: "Sistem produksi tanaman cengkeh dan obat-obatan",
        KELAS: "CENGKEH A",
        KOUTA: "25 MAHASISWA",
        WAKTU: "10.40-12.00",
        RUANG: "D403",
      },
      {
        HARI: "JUMAT",
        MATKUL: "Sistem produksi tanaman penghasil bahan bakar nabati",
        KELAS: "BBN A",
        KOUTA: "25 MAHASISWA",
        WAKTU: "13.00-14.20",
        RUANG: "D404",
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Matkul Pilihan");
    XLSX.writeFile(wb, "template_matkul_pilihan.xlsx");
  };

  const submitPayloads = async (
    offerings: OfferingImportPayload[],
    classSchedules: ClassScheduleImportPayload[]
  ) => {
    if (offerings.length === 0 && classSchedules.length === 0) {
      onError(
        "Tidak ada baris valid yang terdeteksi. Pastikan ada kolom MATKUL, KELAS, dan KUOTA/KOUTA."
      );
      return false;
    }

    let resOfferings = { inserted: 0, updated: 0 };
    if (offerings.length > 0) {
      resOfferings = await onImportOfferings(offerings);
    }

    let resClasses = { inserted: 0 };
    if (classSchedules.length > 0) {
      resClasses = await onImportClassSchedules(classSchedules);
    }

    const parts = [
      `${resOfferings.inserted} matkul pilihan baru ditambahkan`,
      `${resOfferings.updated} diperbarui`,
    ];
    if (resClasses.inserted > 0) {
      parts.push(`${resClasses.inserted} slot jadwal kelas tetap dipetakan`);
    }
    onSuccess(`Impor Berhasil: ${parts.join(", ")}.`);
    return true;
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoading(true);
    try {
      const buffer = await file.arrayBuffer();
      const { offerings, classSchedules } = parseScheduleSource({ type: "buffer", data: buffer });
      await submitPayloads(offerings, classSchedules);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gagal memproses berkas master jadwal.";
      onError(msg);
    } finally {
      setLoading(false);
      e.target.value = "";
    }
  };

  const handleCsvPasteImport = async () => {
    if (!csvText.trim()) return;
    setLoading(true);
    try {
      const { offerings, classSchedules } = parseScheduleSource({ type: "csv", text: csvText });
      const ok = await submitPayloads(offerings, classSchedules);
      if (ok) {
        setCsvText("");
        setShowCsvPaste(false);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gagal memproses teks CSV.";
      onError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="card" style={{ padding: "1.75rem", marginBottom: "1.5rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: "1rem",
        }}
      >
        <div>
          <h3 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>
            Impor Master Jadwal &amp; Mata Kuliah Pilihan
          </h3>
          <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginTop: "0.25rem" }}>
            Unggah Excel/CSV berisi daftar mata kuliah pilihan (HARI, MATKUL, KELAS, KUOTA/KOUTA, WAKTU/JAM, RUANG).
            Penamaan kelas di sini hanya untuk kelas mata kuliah pilihan dan tidak mengubah data kelas mahasiswa.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleDownloadTemplate}
          style={{ fontSize: "0.85rem" }}
        >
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
        <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "0.75rem" }}>
          <label
            htmlFor="masterScheduleInput"
            className="btn btn-primary"
            style={{ cursor: loading ? "not-allowed" : "pointer", display: "inline-block" }}
          >
            {loading ? "Memproses Berkas..." : "Pilih Berkas Excel / CSV"}
          </label>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowCsvPaste((prev) => !prev)}
            disabled={loading}
          >
            {showCsvPaste ? "Tutup Panel Tempel CSV" : "Atau Tempel Data CSV"}
          </button>
        </div>
        <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "0.75rem", marginBottom: 0 }}>
          Mendukung format <strong>.xlsx, .xls, .csv</strong> dengan kolom:{" "}
          <strong>HARI, MATKUL, KELAS, KUOTA/KOUTA, WAKTU/JAM, RUANG</strong>.
        </p>
      </div>

      {showCsvPaste && (
        <div style={{ marginTop: "1rem", display: "flex", flexDirection: "column", gap: "0.65rem" }}>
          <textarea
            className="form-control"
            rows={7}
            placeholder={"Tempel isi CSV termasuk header:\nHARI,MATKUL,KELAS,KOUTA,WAKTU,RUANG\nKAMIS,Sistem produksi...,CENGKEH A,25 MAHASISWA,10.40-12.00,D403"}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            disabled={loading}
            style={{ fontFamily: "var(--font-mono)", fontSize: "0.8rem" }}
          />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleCsvPasteImport}
              disabled={loading || !csvText.trim()}
            >
              {loading ? "Mengimpor..." : "Impor Data CSV"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
