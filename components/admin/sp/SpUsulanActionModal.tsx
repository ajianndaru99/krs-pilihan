"use client";

import { useState, useEffect } from "react";
import type { SpUsulanItem } from "@/lib/sp-types";

export type SpUsulanActionMode = "approve_add" | "reject" | "edit";

export interface SpUsulanConfirmPayload {
  id: number;
  status: "pending" | "approved" | "rejected";
  catatanAdmin: string;
  tambahKeOfferings: boolean;
  kelas: string;
  kuota: number;
  kodeMk: string;
  namaResmi: string;
  sksResmi: number;
}

interface SpUsulanActionModalProps {
  item: SpUsulanItem | null;
  mode: SpUsulanActionMode;
  onClose: () => void;
  onConfirm: (payload: SpUsulanConfirmPayload) => Promise<void>;
}

export function SpUsulanActionModal({
  item,
  mode,
  onClose,
  onConfirm,
}: SpUsulanActionModalProps) {
  const [namaResmi, setNamaResmi] = useState("");
  const [sksResmi, setSksResmi] = useState(2);
  const [kodeMk, setKodeMk] = useState("");
  const [kelas, setKelas] = useState("A");
  const [kuota, setKuota] = useState(40);
  const [status, setStatus] = useState<"pending" | "approved" | "rejected">("approved");
  const [tambahKeOfferings, setTambahKeOfferings] = useState(true);
  const [catatanAdmin, setCatatanAdmin] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setNamaResmi(item.nama_matkul);
    setSksResmi(item.sks_usulan);
    setKodeMk("");
    setKelas("A");
    setKuota(40);
    setCatatanAdmin(item.catatan_admin || "");
    if (mode === "approve_add") {
      setStatus("approved");
      setTambahKeOfferings(true);
    } else if (mode === "reject") {
      setStatus("rejected");
      setTambahKeOfferings(false);
    } else {
      setStatus(item.status);
      setTambahKeOfferings(item.status === "approved");
    }
    setErrorMsg(null);
  }, [item, mode]);

  if (!item) return null;

  const isApproveAdd = mode === "approve_add";
  const isReject = mode === "reject";
  const isEdit = mode === "edit";
  const effectiveStatus = isApproveAdd ? "approved" : isReject ? "rejected" : status;
  const showOfferingFields =
    effectiveStatus === "approved" && (isApproveAdd || tambahKeOfferings);

  const title = isApproveAdd
    ? "ACC & Buka Mata Kuliah SP"
    : isReject
      ? "Tolak Usulan Mata Kuliah SP"
      : "Edit Usulan Mata Kuliah SP";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (namaResmi.trim().length < 3) {
      setErrorMsg("Nama mata kuliah minimal 3 karakter.");
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await onConfirm({
        id: item.id,
        status: effectiveStatus,
        catatanAdmin: catatanAdmin.trim(),
        tambahKeOfferings: showOfferingFields,
        kelas: kelas.trim().toUpperCase() || "A",
        kuota: Math.max(1, kuota),
        kodeMk: kodeMk.trim(),
        namaResmi: namaResmi.trim(),
        sksResmi,
      });
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memproses usulan mata kuliah.");
    } finally {
      setSaving(false);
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
          maxWidth: 500,
          maxHeight: "90vh",
          overflowY: "auto",
          padding: "1.5rem",
          backgroundColor: "#ffffff",
        }}
      >
        <h3 style={{ margin: 0, fontSize: "1.08rem", fontWeight: 800 }}>{title}</h3>
        <p style={{ margin: "0.3rem 0 1rem", fontSize: "0.82rem", color: "var(--text-muted)", lineHeight: 1.45 }}>
          Pengusul: <strong>{item.nama}</strong> ({item.nim})
          {item.catatan ? (
            <span style={{ display: "block", marginTop: "0.2rem" }}>
              Catatan mahasiswa: <em>{item.catatan}</em>
            </span>
          ) : null}
          {effectiveStatus === "approved" ? (
            <span style={{ display: "block", marginTop: "0.25rem", color: "#15803d" }}>
              Saat di-ACC, mahasiswa langsung dapat masuk ke pilihan matkul dengan pop-up pemberitahuan.
            </span>
          ) : null}
        </p>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "0.6rem" }}>
            <div>
              <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.2rem" }}>
                Nama Mata Kuliah Resmi
              </label>
              <input
                type="text"
                className="form-control"
                value={namaResmi}
                onChange={(e) => setNamaResmi(e.target.value)}
                required
                disabled={saving}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.2rem" }}>
                Bobot SKS
              </label>
              <input
                type="number"
                min={1}
                max={6}
                className="form-control"
                value={sksResmi}
                onChange={(e) => setSksResmi(Number(e.target.value))}
                required
                disabled={saving}
              />
            </div>
          </div>

          {isEdit && (
            <div>
              <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.2rem" }}>
                Status Usulan
              </label>
              <select
                className="form-control"
                value={status}
                onChange={(e) => {
                  const next = e.target.value as "pending" | "approved" | "rejected";
                  setStatus(next);
                  if (next === "approved") setTambahKeOfferings(true);
                }}
                disabled={saving}
              >
                <option value="pending">Menunggu (Pending)</option>
                <option value="approved">Disetujui (ACC)</option>
                <option value="rejected">Ditolak</option>
              </select>
            </div>
          )}

          {isEdit && status === "approved" && (
            <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.8rem" }}>
              <input
                type="checkbox"
                checked={tambahKeOfferings}
                onChange={(e) => setTambahKeOfferings(e.target.checked)}
                disabled={saving}
              />
              <span>Buka / sinkronkan juga ke daftar Mata Kuliah SP</span>
            </label>
          )}

          {showOfferingFields && (
            <div className="form-grid-3">
              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.2rem" }}>
                  Kode MK (Opsional)
                </label>
                <input
                  type="text"
                  className="form-control"
                  value={kodeMk}
                  onChange={(e) => setKodeMk(e.target.value)}
                  placeholder="AGT-301"
                  disabled={saving}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.2rem" }}>
                  Kelas SP
                </label>
                <input
                  type="text"
                  className="form-control"
                  value={kelas}
                  onChange={(e) => setKelas(e.target.value.toUpperCase())}
                  required
                  disabled={saving}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.2rem" }}>
                  Kuota
                </label>
                <input
                  type="number"
                  min={1}
                  className="form-control"
                  value={kuota}
                  onChange={(e) => setKuota(Number(e.target.value))}
                  required
                  disabled={saving}
                />
              </div>
            </div>
          )}

          <div>
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.2rem" }}>
              Catatan Admin {effectiveStatus === "rejected" ? "(Ditampilkan ke Mahasiswa)" : "(Opsional)"}
            </label>
            <textarea
              className="form-control"
              rows={3}
              value={catatanAdmin}
              onChange={(e) => setCatatanAdmin(e.target.value)}
              placeholder={
                effectiveStatus === "rejected"
                  ? "Tulis alasan penolakan agar muncul pada pop-up NIM mahasiswa..."
                  : "Catatan tambahan untuk mahasiswa pengusul (opsional)..."
              }
              disabled={saving}
            />
          </div>

          {errorMsg && (
            <div className="alert alert-danger" style={{ fontSize: "0.82rem", margin: 0 }}>
              <span>{errorMsg}</span>
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.55rem", marginTop: "0.25rem" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Batal
            </button>
            <button
              type="submit"
              className={`btn ${effectiveStatus === "rejected" ? "btn-danger" : "btn-primary"}`}
              disabled={saving}
            >
              {saving
                ? "Memproses..."
                : isApproveAdd
                  ? "ACC & Buka"
                  : isReject
                    ? "Tolak"
                    : "Simpan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
