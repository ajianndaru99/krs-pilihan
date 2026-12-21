"use client";

import { useState, useEffect } from "react";
import type { SpOffering } from "@/lib/sp-types";

interface SpOfferingFormModalProps {
  isOpen: boolean;
  editingOffering: SpOffering | null;
  onClose: () => void;
  onSave: (
    id: number | null,
    kodeMk: string,
    nama: string,
    kelas: string,
    sks: number,
    kuota: number
  ) => Promise<void>;
}

export function SpOfferingFormModal({
  isOpen,
  editingOffering,
  onClose,
  onSave,
}: SpOfferingFormModalProps) {
  const [kodeMk, setKodeMk] = useState("");
  const [nama, setNama] = useState("");
  const [kelas, setKelas] = useState("A");
  const [sks, setSks] = useState(2);
  const [kuota, setKuota] = useState(40);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editingOffering) {
      setKodeMk(editingOffering.kode_mk || "");
      setNama(editingOffering.nama);
      setKelas(editingOffering.kelas || "A");
      setSks(editingOffering.sks);
      setKuota(editingOffering.kuota);
    } else {
      setKodeMk("");
      setNama("");
      setKelas("A");
      setSks(2);
      setKuota(40);
    }
  }, [isOpen, editingOffering]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nama.trim()) return;
    setSaving(true);
    try {
      await onSave(
        editingOffering?.id ?? null,
        kodeMk.trim(),
        nama.trim(),
        kelas.trim() || "A",
        sks,
        kuota
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.6)",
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
        <h3 style={{ marginTop: 0, fontSize: "1.1rem", fontWeight: 800 }}>
          {editingOffering ? "Edit Mata Kuliah SP" : "Tambah Mata Kuliah SP"}
        </h3>
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <div>
            <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Kode MK (Opsional)</label>
            <input
              type="text"
              className="form-control"
              value={kodeMk}
              onChange={(e) => setKodeMk(e.target.value)}
              placeholder="Contoh: AGT-301"
            />
          </div>
          <div>
            <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Nama Mata Kuliah</label>
            <input
              type="text"
              className="form-control"
              required
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              placeholder="Contoh: Biokimia Tanaman"
            />
          </div>
          <div className="form-grid-3">
            <div>
              <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Kelas</label>
              <input
                type="text"
                className="form-control"
                value={kelas}
                onChange={(e) => setKelas(e.target.value.toUpperCase())}
              />
            </div>
            <div>
              <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Bobot SKS</label>
              <input
                type="number"
                min={1}
                max={6}
                required
                className="form-control"
                value={sks}
                onChange={(e) => setSks(Number(e.target.value))}
              />
            </div>
            <div>
              <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Kuota</label>
              <input
                type="number"
                min={0}
                required
                className="form-control"
                value={kuota}
                onChange={(e) => setKuota(Number(e.target.value))}
              />
            </div>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "0.5rem" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Batal
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Menyimpan..." : "Simpan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
