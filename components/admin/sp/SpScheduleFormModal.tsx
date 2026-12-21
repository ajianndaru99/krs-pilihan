"use client";

import { useState, useEffect } from "react";
import type { SpOffering } from "@/lib/sp-types";

interface SpScheduleFormModalProps {
  offering: SpOffering | null;
  onClose: () => void;
  onSave: (
    offeringId: number,
    hari: string,
    jamMulai: string,
    jamSelesai: string,
    ruang: string
  ) => Promise<void>;
}

const HARI_OPTIONS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

export function SpScheduleFormModal({ offering, onClose, onSave }: SpScheduleFormModalProps) {
  const [hari, setHari] = useState("Senin");
  const [jamMulai, setJamMulai] = useState("08:00");
  const [jamSelesai, setJamSelesai] = useState("09:40");
  const [ruang, setRuang] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!offering) return;
    setHari("Senin");
    setJamMulai("08:00");
    setJamSelesai("09:40");
    setRuang("");
  }, [offering]);

  if (!offering) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(offering.id, hari, `${jamMulai}:00`, `${jamSelesai}:00`, ruang.trim());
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
          maxWidth: 420,
          maxHeight: "90vh",
          overflowY: "auto",
          padding: "1.5rem",
          backgroundColor: "#ffffff",
        }}
      >
        <h3 style={{ marginTop: 0, fontSize: "1.05rem", fontWeight: 800 }}>
          Tambah Jadwal: {offering.nama} ({offering.kelas})
        </h3>
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <div>
            <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Hari</label>
            <select className="form-control" value={hari} onChange={(e) => setHari(e.target.value)}>
              {HARI_OPTIONS.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
            <div>
              <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Jam Mulai</label>
              <input
                type="time"
                className="form-control"
                value={jamMulai}
                onChange={(e) => setJamMulai(e.target.value)}
                required
              />
            </div>
            <div>
              <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Jam Selesai</label>
              <input
                type="time"
                className="form-control"
                value={jamSelesai}
                onChange={(e) => setJamSelesai(e.target.value)}
                required
              />
            </div>
          </div>
          <div>
            <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Ruang (Opsional)</label>
            <input
              type="text"
              className="form-control"
              value={ruang}
              onChange={(e) => setRuang(e.target.value)}
              placeholder="Contoh: R. 201"
            />
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "0.5rem" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Batal
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Menyimpan..." : "Simpan Jadwal"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
