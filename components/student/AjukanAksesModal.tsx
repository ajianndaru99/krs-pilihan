"use client";

import { useState, useRef } from "react";
import { callRpcResilient, formatFriendlySystemError } from "@/lib/rpc-resilient";

interface AjukanAksesModalProps {
  isOpen: boolean;
  onClose: () => void;
  kelasList: string[];
  initialNim?: string;
  onSuccess: (msg: string) => void;
  onError: (err: string) => void;
}

export function AjukanAksesModal({
  isOpen,
  onClose,
  kelasList,
  initialNim = "",
  onSuccess,
  onError,
}: AjukanAksesModalProps) {
  const [nim, setNim] = useState(initialNim);
  const [nama, setNama] = useState("");
  const [kelas, setKelas] = useState("");
  const [alasan, setAlasan] = useState("");
  const [kontak, setKontak] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  if (!isOpen) return null;

  const activeNim = nim || initialNim;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setLocalError(null);
    if (!activeNim.trim() || !nama.trim() || !alasan.trim() || !kontak.trim()) {
      const msg = "Mohon lengkapi NIM, Nama Lengkap, Alasan pengajuan, dan Nomor WhatsApp aktif.";
      setLocalError(msg);
      onClose();
      onError(msg);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const fullCatatan = `${alasan.trim()} (Kontak: ${kontak.trim()})`;

      // Coba panggil versi 4 parameter terlebih dahulu (sesuai schema yang aktif di database Supabase)
      let { data, error } = await callRpcResilient<{ ok?: boolean; error?: string; message?: string }>(
        "ajukan_akses",
        {
          p_nim: activeNim.trim(),
          p_nama: nama.trim(),
          p_kelas: kelas.trim(),
          p_catatan: fullCatatan,
        },
        { isSafeToRetry: false, timeoutMs: 12000 }
      );

      // Jika error signature mismatch, coba fallback ke versi 5 parameter
      if (error && (error.code === "PGRST202" || error.message.includes("function"))) {
        const fallbackRes = await callRpcResilient<{ ok?: boolean; error?: string; message?: string }>(
          "ajukan_akses",
          {
            p_nim: activeNim.trim(),
            p_nama: nama.trim(),
            p_kelas: kelas.trim(),
            p_alasan: alasan.trim(),
            p_kontak: kontak.trim(),
          },
          { isSafeToRetry: false, timeoutMs: 12000 }
        );
        data = fallbackRes.data;
        error = fallbackRes.error;
      }

      if (error) {
        const errMsg = formatFriendlySystemError(error, "Gagal mengirim pengajuan akses.");
        setLocalError(errMsg);
        onClose();
        onError(errMsg);
        return;
      }

      const res = data;
      if (res?.ok) {
        setNim("");
        setNama("");
        setKelas("");
        setAlasan("");
        setKontak("");
        setLocalError(null);
        onClose();
        onSuccess(res.message || "Pengajuan akses berhasil dikirim! Admin akan segera memverifikasi.");
      } else {
        const errMsg = res?.error || "Pengajuan tidak dapat diproses.";
        setLocalError(errMsg);
        onClose();
        onError(errMsg);
      }
    } catch (err: unknown) {
      const msg = formatFriendlySystemError(err, "Terjadi kesalahan koneksi.");
      setLocalError(msg);
      onClose();
      onError(msg);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: "rgba(15, 23, 42, 0.65)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999,
        padding: "1rem",
      }}
    >
      <div
        className="card"
        style={{
          width: "100%",
          maxWidth: 500,
          maxHeight: "min(84vh, 580px)",
          overflowY: "auto",
          margin: "auto 0",
          backgroundColor: "#ffffff",
          borderRadius: "var(--radius-lg)",
          padding: "1.25rem 1.5rem",
          boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.2)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
          <h3 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0, color: "var(--text-body)" }}>
            Pengajuan Akses Mahasiswa
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "none",
              border: "none",
              fontSize: "1.25rem",
              cursor: "pointer",
              color: "var(--text-muted)",
            }}
          >
            ✕
          </button>
        </div>

        <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: "1.25rem" }}>
          Jika NIM Anda belum terdaftar di sistem pemilihan mata kuliah, silakan ajukan verifikasi dengan mengisi formulir di bawah ini.
        </p>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Nomor Induk Mahasiswa (NIM)</label>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              className="form-control"
              placeholder="Contoh: 2110211001"
              value={activeNim}
              onChange={(e) => {
                setNim(e.target.value.replace(/\D/g, ""));
                setLocalError(null);
              }}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Nama Lengkap</label>
            <input
              type="text"
              className="form-control"
              placeholder="Sesuai Kartu Tanda Mahasiswa"
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Kelas (Opsional)</label>
            <select
              className="form-control"
              value={kelas}
              onChange={(e) => setKelas(e.target.value)}
            >
              <option value="">-- Pilih Kelas (Opsional) --</option>
              {kelasList.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">Alasan Pengajuan</label>
            <textarea
              className="form-control"
              rows={3}
              placeholder="Jelaskan alasan pengajuan (misal: mahasiswa pindahan, mahasiswa susulan, perbaikan data)..."
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Nomor WhatsApp Aktif (Wajib)</label>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              className="form-control"
              placeholder="08xxxxxxxxxx"
              value={kontak}
              onChange={(e) => setKontak(e.target.value.replace(/\D/g, ""))}
              required
            />
          </div>

          {localError && (
            <div
              className="alert alert-danger"
              style={{
                marginTop: "1rem",
                marginBottom: "0.25rem",
                fontSize: "0.825rem",
                fontWeight: 600,
                lineHeight: 1.45,
              }}
            >
              <span>⚠️ {localError}</span>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "1.25rem" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
              Batal
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Mengirim..." : "Kirim Pengajuan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
