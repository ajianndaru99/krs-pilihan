"use client";

import { useState } from "react";
import { Offering } from "@/lib/types";

interface DeleteAllOfferingsModalProps {
  isOpen: boolean;
  offerings: Offering[];
  onClose: () => void;
  onConfirmDeleteAll: () => Promise<void>;
}

const CONFIRM_KEYWORD = "HAPUS-SEMUA-MATKUL";

export function DeleteAllOfferingsModal({
  isOpen,
  offerings,
  onClose,
  onConfirmDeleteAll,
}: DeleteAllOfferingsModalProps) {
  const [confirmInput, setConfirmInput] = useState("");
  const [deleting, setDeleting] = useState(false);

  if (!isOpen) return null;

  const occupiedCount = offerings.filter((o) => o.terisi > 0).length;
  const isMatched = confirmInput.trim() === CONFIRM_KEYWORD;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMatched) return;
    setDeleting(true);
    try {
      await onConfirmDeleteAll();
      setConfirmInput("");
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.7)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 99999,
        padding: "1rem",
        animation: "fadeIn 0.15s ease-out",
      }}
    >
      <div className="card" style={{ width: "100%", maxWidth: 480, padding: "1.75rem", backgroundColor: "#fff" }}>
        <h3 style={{ fontSize: "1.15rem", fontWeight: 700, color: "var(--danger)", marginBottom: "0.5rem" }}>
          Hapus Semua Mata Kuliah &amp; Kuota
        </h3>
        <p style={{ fontSize: "0.875rem", color: "var(--text-body)", marginBottom: "0.85rem" }}>
          Tindakan ini akan menghapus seluruh <strong>{offerings.length} penawaran mata kuliah</strong> beserta
          jadwalnya sebelum Anda mengimpor daftar mata kuliah baru.
        </p>

        {occupiedCount > 0 && (
          <div className="alert alert-warning" style={{ fontSize: "0.82rem", marginBottom: "0.85rem" }}>
            <span>
              Terdapat <strong>{occupiedCount} mata kuliah</strong> yang masih memiliki pendaftar. Database akan menolak
              penghapusan pada mata kuliah tersebut; jalankan <strong>Reset Data Uji</strong> terlebih dahulu jika masih
              data simulasi.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" style={{ fontWeight: 600 }}>
              Ketik persis <code>{CONFIRM_KEYWORD}</code> untuk konfirmasi:
            </label>
            <input
              type="text"
              className="form-control"
              placeholder={CONFIRM_KEYWORD}
              value={confirmInput}
              onChange={(e) => setConfirmInput(e.target.value)}
              disabled={deleting}
              autoFocus
              required
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "1.25rem" }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setConfirmInput("");
                onClose();
              }}
              disabled={deleting}
            >
              Batal
            </button>
            <button type="submit" className="btn btn-danger" disabled={deleting || !isMatched}>
              {deleting ? "Menghapus..." : "Ya, Hapus Semua"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
