"use client";

import { useState, useRef } from "react";
import * as XLSX from "xlsx";
import {
  parseSpOfferingsImportRows,
  readSpImportSource,
  SP_IMPORT_TEMPLATE_HEADERS,
  type SpImportPayloadItem,
} from "@/lib/sp-import";

interface SpImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (items: SpImportPayloadItem[]) => Promise<void>;
}

function formatJam(jam: string): string {
  if (!jam) return "";
  const parts = jam.split(":");
  return parts.length >= 2 ? `${parts[0]}:${parts[1]}` : jam;
}

export function SpImportModal({ isOpen, onClose, onImport }: SpImportModalProps) {
  const [mode, setMode] = useState<"file" | "paste">("file");
  const [pasteText, setPasteText] = useState("");
  const [previewItems, setPreviewItems] = useState<SpImportPayloadItem[]>([]);
  const [skippedCount, setSkippedCount] = useState(0);
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const resetPreview = () => {
    setPreviewItems([]);
    setSkippedCount(0);
    setSourceLabel(null);
    setErrorMsg(null);
  };

  const handleClose = () => {
    if (isImporting) return;
    resetPreview();
    setPasteText("");
    onClose();
  };

  const handleDownloadTemplate = () => {
    const sampleRows = [
      {
        "Kode MK": "AGT-301",
        "Nama Mata Kuliah": "Biokimia Tanaman",
        Kelas: "A",
        SKS: 3,
        Kuota: 40,
        Hari: "Senin",
        Jam: "08.00-10.30",
        Ruang: "R. 201",
      },
      {
        "Kode MK": "AGT-301",
        "Nama Mata Kuliah": "Biokimia Tanaman",
        Kelas: "A",
        SKS: 3,
        Kuota: 40,
        Hari: "Rabu",
        Jam: "08.00-10.30",
        Ruang: "R. 201",
      },
      {
        "Kode MK": "AGT-205",
        "Nama Mata Kuliah": "Genetika Dasar",
        Kelas: "A",
        SKS: 2,
        Kuota: 35,
        Hari: "Selasa",
        Jam: "13.00-14.40",
        Ruang: "D302",
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows, {
      header: [...SP_IMPORT_TEMPLATE_HEADERS],
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Matkul SP");
    XLSX.writeFile(wb, "template_matkul_sp.xlsx");
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsReading(true);
    setErrorMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const rows = readSpImportSource(buf);
      const parsed = parseSpOfferingsImportRows(rows);
      setPreviewItems(parsed.items);
      setSkippedCount(parsed.skipped);
      setSourceLabel(file.name);
      if (parsed.items.length === 0) {
        setErrorMsg(
          "Tidak ada baris mata kuliah valid. Pastikan terdapat kolom Nama Mata Kuliah (atau MATKUL)."
        );
      }
    } catch (err: unknown) {
      setPreviewItems([]);
      setSkippedCount(0);
      setSourceLabel(null);
      setErrorMsg(err instanceof Error ? err.message : "Gagal membaca berkas Excel/CSV.");
    } finally {
      setIsReading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleParsePaste = () => {
    setErrorMsg(null);
    if (!pasteText.trim()) {
      setErrorMsg("Tempel data CSV atau salinan tabel Excel terlebih dahulu.");
      return;
    }
    try {
      const rows = readSpImportSource(pasteText);
      const parsed = parseSpOfferingsImportRows(rows);
      setPreviewItems(parsed.items);
      setSkippedCount(parsed.skipped);
      setSourceLabel("Data tempel");
      if (parsed.items.length === 0) {
        setErrorMsg(
          "Tidak ada baris mata kuliah valid. Sertakan baris judul kolom seperti Nama Mata Kuliah, Kelas, SKS, Kuota."
        );
      }
    } catch (err: unknown) {
      setPreviewItems([]);
      setSkippedCount(0);
      setSourceLabel(null);
      setErrorMsg(err instanceof Error ? err.message : "Gagal memproses teks CSV/Excel.");
    }
  };

  const handleConfirmImport = async () => {
    if (previewItems.length === 0 || isImporting) return;
    setIsImporting(true);
    setErrorMsg(null);
    try {
      await onImport(previewItems);
      resetPreview();
      setPasteText("");
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal mengimpor data ke database.");
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.65)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 99999,
        padding: "1rem",
      }}
    >
      <div
        className="card"
        style={{
          width: "100%",
          maxWidth: 820,
          maxHeight: "90vh",
          overflowY: "auto",
          padding: "1.5rem",
          backgroundColor: "#ffffff",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "0.75rem",
            flexWrap: "wrap",
            marginBottom: "1rem",
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800 }}>
              Impor Mata Kuliah Semester Pendek
            </h3>
            <p style={{ margin: "0.2rem 0 0", fontSize: "0.82rem", color: "var(--text-muted)" }}>
              Unggah file Excel/CSV atau tempel data langsung, lalu periksa hasil sebelum disimpan.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleDownloadTemplate}
            disabled={isImporting}
          >
            Unduh Template Excel SP
          </button>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className={`btn btn-sm ${mode === "file" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => {
              setMode("file");
              resetPreview();
            }}
            disabled={isImporting}
          >
            Unggah File (.xlsx / .xls / .csv)
          </button>
          <button
            type="button"
            className={`btn btn-sm ${mode === "paste" ? "btn-primary" : "btn-secondary"}`}
            onClick={() => {
              setMode("paste");
              resetPreview();
            }}
            disabled={isImporting}
          >
            Tempel Data CSV / Excel
          </button>
        </div>

        {mode === "file" ? (
          <div
            style={{
              padding: "1.15rem",
              borderRadius: "var(--radius-md)",
              border: "1.5px dashed var(--border-color)",
              backgroundColor: "#f8fafc",
              textAlign: "center",
              marginBottom: "1rem",
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              style={{ display: "none" }}
              onChange={handleFileChange}
            />
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isReading || isImporting}
              onClick={() => fileInputRef.current?.click()}
            >
              {isReading ? "Membaca berkas..." : "Pilih Berkas Excel / CSV"}
            </button>
            <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginTop: "0.5rem" }}>
              Kolom didukung: Kode MK, Nama Mata Kuliah (atau MATKUL), Kelas, SKS, Kuota/KOUTA, Hari, Jam, Ruang.
              Baris dengan mata kuliah dan kelas sama otomatis menggabungkan jadwal pertemuannya.
            </div>
          </div>
        ) : (
          <div style={{ marginBottom: "1rem" }}>
            <textarea
              className="form-control"
              rows={6}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={"Kode MK;Nama Mata Kuliah;Kelas;SKS;Kuota;Hari;Jam;Ruang\nAGT-301;Biokimia Tanaman;A;3;40;Senin;08.00-10.30;R.201"}
              disabled={isImporting}
              style={{ fontFamily: "var(--font-mono)", fontSize: "0.78rem", marginBottom: "0.5rem" }}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleParsePaste}
              disabled={isImporting}
            >
              Baca &amp; Tampilkan Preview
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="alert alert-danger" style={{ fontSize: "0.82rem", marginBottom: "1rem" }}>
            <span>{errorMsg}</span>
          </div>
        )}

        {previewItems.length > 0 && (
          <div style={{ marginBottom: "1rem" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "0.5rem",
                marginBottom: "0.5rem",
                fontSize: "0.84rem",
              }}
            >
              <span>
                Sumber: <strong>{sourceLabel}</strong> •{" "}
                <strong style={{ color: "#15803d" }}>{previewItems.length} matkul valid</strong>
                {skippedCount > 0 ? (
                  <>
                    {" "}• <strong style={{ color: "#b45309" }}>{skippedCount} baris dilewati</strong>
                  </>
                ) : null}
              </span>
            </div>

            <div style={{ width: "100%", overflowX: "auto", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem", textAlign: "left" }}>
                <thead>
                  <tr style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1px solid var(--border-color)" }}>
                    <th style={{ padding: "7px 8px" }}>Kode</th>
                    <th style={{ padding: "7px 8px" }}>Nama Mata Kuliah</th>
                    <th style={{ padding: "7px 8px", textAlign: "center" }}>Kelas</th>
                    <th style={{ padding: "7px 8px", textAlign: "center" }}>SKS</th>
                    <th style={{ padding: "7px 8px", textAlign: "center" }}>Kuota</th>
                    <th style={{ padding: "7px 8px" }}>Jadwal</th>
                  </tr>
                </thead>
                <tbody>
                  {previewItems.map((item, idx) => (
                    <tr key={`${item.nama}-${item.kelas}-${idx}`} style={{ borderBottom: "1px solid var(--border-color)" }}>
                      <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)", whiteSpace: "nowrap" }}>
                        {item.kode_mk || "-"}
                      </td>
                      <td style={{ padding: "6px 8px", fontWeight: 700 }}>{item.nama}</td>
                      <td style={{ padding: "6px 8px", textAlign: "center", fontWeight: 700 }}>{item.kelas}</td>
                      <td style={{ padding: "6px 8px", textAlign: "center" }}>{item.sks}</td>
                      <td style={{ padding: "6px 8px", textAlign: "center" }}>{item.kuota}</td>
                      <td style={{ padding: "6px 8px" }}>
                        {item.jadwal.length > 0 ? (
                          item.jadwal.map((j, jIdx) => (
                            <div key={jIdx} style={{ whiteSpace: "nowrap" }}>
                              {j.hari}, {formatJam(j.jam_mulai)}-{formatJam(j.jam_selesai)}
                              {j.ruang ? ` (${j.ruang})` : ""}
                            </div>
                          ))
                        ) : (
                          <span style={{ color: "#b45309", fontWeight: 600 }}>Jadwal menyusul</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-secondary" onClick={handleClose} disabled={isImporting}>
            Tutup
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={previewItems.length === 0 || isImporting}
            onClick={() => void handleConfirmImport()}
          >
            {isImporting
              ? "Mengimpor ke Database..."
              : `Impor ${previewItems.length} Matkul ke Database`}
          </button>
        </div>
      </div>
    </div>
  );
}
