"use client";

import { useState, useEffect } from "react";
import { callRpcResilient, formatFriendlySystemError } from "@/lib/rpc-resilient";

interface SpUsulanMatkulModalProps {
  isOpen: boolean;
  nim: string;
  initialNama: string;
  maxSks: number;
  onClose: () => void;
  onSubmitted: (message: string) => void;
}

const MAX_CATATAN_LEN = 500;

export function SpUsulanMatkulModal({
  isOpen,
  nim,
  initialNama,
  maxSks,
  onClose,
  onSubmitted,
}: SpUsulanMatkulModalProps) {
  const [namaMatkul, setNamaMatkul] = useState("");
  const [sksUsulan, setSksUsulan] = useState(2);
  const [catatan, setCatatan] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sksCap = Math.min(6, Math.max(1, maxSks));

  useEffect(() => {
    if (!isOpen) return;
    setNamaMatkul(initialNama.trim());
    setSksUsulan(Math.min(2, sksCap));
    setCatatan("");
    setErrorMsg(null);
  }, [isOpen, initialNama, sksCap]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNama = namaMatkul.trim();
    if (cleanNama.length < 3 || cleanNama.length > 150) {
      setErrorMsg("Nama mata kuliah harus antara 3 sampai 150 karakter.");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const { data, error } = await callRpcResilient<{
        ok?: boolean;
        error?: string;
        message?: string;
      }>(
        "sp_ajukan_matkul",
        {
          p_nim: nim.trim(),
          p_nama_matkul: cleanNama,
          p_sks: sksUsulan,
          p_catatan: catatan.trim() || null,
        },
        { maxRetries: 1, baseDelayMs: 600, timeoutMs: 10000 }
      );

      if (error) {
        setErrorMsg(formatFriendlySystemError(error, "Gagal mengirim usulan mata kuliah."));
        return;
      }
      if (!data?.ok) {
        setErrorMsg(data?.error || "Usulan mata kuliah ditolak oleh server.");
        return;
      }

      onSubmitted(data.message || "Usulan mata kuliah berhasil dikirim ke admin.");
      onClose();
    } finally {
      setIsSubmitting(false);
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
        zIndex: 100060,
        padding: "0.75rem",
      }}
    >
      <div
        className="card"
        style={{
          width: "100%",
          maxWidth: 460,
          maxHeight: "90vh",
          overflowY: "auto",
          padding: "1.35rem",
          backgroundColor: "#ffffff",
        }}
      >
        <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 800, color: "var(--text-main)" }}>
          Usulkan Mata Kuliah SP ke Admin
        </h3>
        <p style={{ margin: "0.25rem 0 1rem", fontSize: "0.82rem", color: "var(--text-muted)", lineHeight: 1.45 }}>
          Ketik nama mata kuliah yang belum tersedia di daftar Semester Pendek agar dapat ditinjau oleh admin.
        </p>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div>
            <label htmlFor="sp-usulan-nama" style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.3rem" }}>
              Nama Mata Kuliah
            </label>
            <input
              id="sp-usulan-nama"
              type="text"
              className="form-control"
              required
              minLength={3}
              maxLength={150}
              value={namaMatkul}
              onChange={(e) => setNamaMatkul(e.target.value)}
              placeholder="Contoh: Biokimia Tanaman"
              disabled={isSubmitting}
              autoFocus
            />
          </div>

          <div>
            <label htmlFor="sp-usulan-sks" style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.3rem" }}>
              Perkiraan Bobot SKS
            </label>
            <select
              id="sp-usulan-sks"
              className="form-control"
              value={sksUsulan}
              onChange={(e) => setSksUsulan(Number(e.target.value))}
              disabled={isSubmitting}
            >
              {Array.from({ length: sksCap }, (_, idx) => idx + 1).map((val) => (
                <option key={val} value={val}>
                  {val} SKS
                </option>
              ))}
            </select>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.3rem" }}>
              <label htmlFor="sp-usulan-catatan" style={{ fontSize: "0.8rem", fontWeight: 700 }}>
                Catatan Tambahan (Opsional)
              </label>
              <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                {catatan.length}/{MAX_CATATAN_LEN}
              </span>
            </div>
            <textarea
              id="sp-usulan-catatan"
              className="form-control"
              rows={3}
              maxLength={MAX_CATATAN_LEN}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Misal: semester/kurikulum lama, mengulang, atau kode MK jika tahu"
              disabled={isSubmitting}
            />
          </div>

          {errorMsg && (
            <div className="alert alert-danger" style={{ fontSize: "0.82rem", margin: 0 }}>
              <span>{errorMsg}</span>
            </div>
          )}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "0.6rem",
              marginTop: "0.25rem",
            }}
          >
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              disabled={isSubmitting}
              style={{ width: "100%", fontWeight: 700 }}
            >
              Batal
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSubmitting || namaMatkul.trim().length < 3}
              style={{ width: "100%", fontWeight: 700 }}
            >
              {isSubmitting ? "Mengirim..." : "Kirim"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
