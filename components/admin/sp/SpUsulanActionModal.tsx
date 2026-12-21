"use client";

import { useState, useEffect } from "react";
import type { SpUsulanItem } from "@/lib/sp-types";

export type SpUsulanActionMode = "approve_add" | "approve_only" | "reject";

interface SpUsulanActionModalProps {
  item: SpUsulanItem | null;
  mode: SpUsulanActionMode;
  onClose: () => void;
  onConfirm: (payload: {
    id: number;
    status: "approved" | "rejected";
    catatanAdmin: string;
    tambahKeOfferings: boolean;
    kelas: string;
    kuota: number;
  }) => Promise<void>;
}

export function SpUsulanActionModal({
  item,
  mode,
  onClose,
  onConfirm,
}: SpUsulanActionModalProps) {
  const [kelas, setKelas] = useState("A");
  const [kuota, setKuota] = useState(40);
  const [catatanAdmin, setCatatanAdmin] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setKelas("A");
    setKuota(40);
    setCatatanAdmin("");
    setErrorMsg(null);
  }, [item, mode]);

  if (!item) return null;

  const isApproveAdd = mode === "approve_add";
  const isReject = mode === "reject";

  const title = isApproveAdd
    ? "Setujui & Tambahkan ke Matkul SP"
    : isReject
      ? "Tolak Usulan Mata Kuliah SP"
      : "Setujui Usulan (Tanpa Menambah Matkul)";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      await onConfirm({
        id: item.id,
        status: isReject ? "rejected" : "approved",
        catatanAdmin: catatanAdmin.trim(),
        tambahKeOfferings: isApproveAdd,
        kelas: kelas.trim().toUpperCase() || "A",
        kuota: Math.max(1, kuota),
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
          maxWidth: 460,
          maxHeight: "90vh",
          overflowY: "auto",
          padding: "1.5rem",
          backgroundColor: "#ffffff",
        }}
      >
        <h3 style={{ margin: 0, fontSize: "1.08rem", fontWeight: 800 }}>{title}</h3>
        <p style={{ margin: "0.3rem 0 1rem", fontSize: "0.82rem", color: "var(--text-muted)", lineHeight: 1.45 }}>
          Mata kuliah: <strong>{item.nama_matkul}</strong> ({item.sks_usulan} SKS)<br />
          Pengusul: <strong>{item.nama}</strong> ({item.nim})
          {!isReject ? (
            <span style={{ display: "block", marginTop: "0.25rem", color: "#15803d" }}>
              Semua usulan pending lain dengan nama mata kuliah sama juga akan ikut ditandai disetujui.
            </span>
          ) : null}
        </p>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }}>
          {isApproveAdd && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.25rem" }}>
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
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.25rem" }}>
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
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.25rem" }}>
              Catatan Admin (Opsional)
            </label>
            <textarea
              className="form-control"
              rows={3}
              value={catatanAdmin}
              onChange={(e) => setCatatanAdmin(e.target.value)}
              placeholder={isReject ? "Alasan penolakan (opsional)" : "Catatan tambahan (opsional)"}
              disabled={saving}
            />
          </div>

          {errorMsg && (
            <div className="alert alert-danger" style={{ fontSize: "0.82rem", margin: 0 }}>
              <span>{errorMsg}</span>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Batal
            </button>
            <button
              type="submit"
              className={`btn ${isReject ? "btn-danger" : "btn-primary"}`}
              disabled={saving}
            >
              {saving
                ? "Memproses..."
                : isApproveAdd
                  ? "Setujui & Tambahkan"
                  : isReject
                    ? "Tolak Usulan"
                    : "Setujui"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
