"use client";

import { useState, useEffect } from "react";
import type { OfferingSchedule } from "@/lib/types";
import type { SpOffering } from "@/lib/sp-types";

interface SpScheduleFormModalProps {
  offering: SpOffering | null;
  editingSchedule: OfferingSchedule | null;
  onClose: () => void;
  onSave: (
    scheduleId: number | null,
    offeringId: number,
    hari: string,
    jamMulai: string,
    jamSelesai: string,
    ruang: string
  ) => Promise<void>;
}

const HARI_OPTIONS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

function toTimeInputValue(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const parts = raw.trim().split(":");
  if (parts.length >= 2) {
    return `${parts[0].padStart(2, "0")}:${parts[1].padStart(2, "0")}`;
  }
  return fallback;
}

export function SpScheduleFormModal({
  offering,
  editingSchedule,
  onClose,
  onSave,
}: SpScheduleFormModalProps) {
  const [hari, setHari] = useState("Senin");
  const [jamMulai, setJamMulai] = useState("08:00");
  const [jamSelesai, setJamSelesai] = useState("09:40");
  const [ruang, setRuang] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!offering) return;
    if (editingSchedule) {
      setHari(HARI_OPTIONS.includes(editingSchedule.hari) ? editingSchedule.hari : "Senin");
      setJamMulai(toTimeInputValue(editingSchedule.jam_mulai, "08:00"));
      setJamSelesai(toTimeInputValue(editingSchedule.jam_selesai, "09:40"));
      setRuang(editingSchedule.ruang || "");
    } else {
      setHari("Senin");
      setJamMulai("08:00");
      setJamSelesai("09:40");
      setRuang("");
    }
    setErrorMsg(null);
  }, [offering, editingSchedule]);

  if (!offering) return null;

  const isEdit = Boolean(editingSchedule?.id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (jamSelesai <= jamMulai) {
      setErrorMsg("Jam selesai harus lebih lambat dari jam mulai.");
      return;
    }
    setSaving(true);
    try {
      await onSave(
        editingSchedule?.id ?? null,
        offering.id,
        hari,
        `${jamMulai}:00`,
        `${jamSelesai}:00`,
        ruang.trim()
      );
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menyimpan jadwal SP.");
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
          {isEdit ? "Edit Jadwal" : "Tambah Jadwal"}: {offering.nama} ({offering.kelas})
        </h3>
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <div>
            <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Hari</label>
            <select className="form-control" value={hari} onChange={(e) => setHari(e.target.value)} disabled={saving}>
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
                disabled={saving}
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
                disabled={saving}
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
              disabled={saving}
            />
          </div>

          {errorMsg && (
            <div className="alert alert-danger" style={{ fontSize: "0.8rem", margin: 0 }}>
              <span>{errorMsg}</span>
            </div>
          )}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "0.55rem",
              marginTop: "0.35rem",
            }}
          >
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
