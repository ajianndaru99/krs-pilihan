"use client";

import { useState, useEffect } from "react";
import { isoToWibInput, wibInputToIso } from "@/lib/portal-schedule";
import { WibDateTimeField } from "@/components/admin/WibDateTimeField";
import type { SpAdminStatus } from "@/lib/sp-types";

interface SpPortalSectionProps {
  status: SpAdminStatus | null;
  onSaveSettings: (payload: {
    mode: "manual" | "scheduled";
    manualOpen: boolean;
    openIso: string | null;
    closeIso: string | null;
    note: string | null;
    minSks: number;
    maxSks: number;
  }) => Promise<void>;
}

export function SpPortalSection({
  status,
  onSaveSettings,
}: SpPortalSectionProps) {
  const [mode, setMode] = useState<"manual" | "scheduled">("manual");
  const [manualOpen, setManualOpen] = useState(false);
  const [openAt, setOpenAt] = useState("");
  const [closeAt, setCloseAt] = useState("");
  const [note, setNote] = useState("");
  const [minSks, setMinSks] = useState(1);
  const [maxSks, setMaxSks] = useState(6);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!status) return;
    setMode(status.portal_mode);
    setManualOpen(status.portal_open);
    setOpenAt(isoToWibInput(status.scheduled_open_at));
    setCloseAt(isoToWibInput(status.scheduled_close_at));
    setNote(status.portal_note || "");
    setMinSks(status.min_sks);
    setMaxSks(status.max_sks);
  }, [status]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings({
        mode,
        manualOpen,
        openIso: mode === "scheduled" && openAt ? wibInputToIso(openAt) : null,
        closeIso: mode === "scheduled" && closeAt ? wibInputToIso(closeAt) : null,
        note: note.trim() || null,
        minSks,
        maxSks,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card" style={{ padding: "1.5rem" }}>
      <h2 style={{ fontSize: "1.1rem", fontWeight: 700, marginTop: 0, marginBottom: "0.35rem" }}>
        Pengaturan Portal &amp; Batas SKS Semester Pendek
      </h2>
      <p style={{ color: "var(--text-muted)", fontSize: "0.84rem", marginTop: 0, marginBottom: "1.15rem" }}>
        Atur pembukaan portal SP (manual atau jadwal otomatis WIB), batas minimal/maksimal SKS, serta catatan pengumuman untuk mahasiswa.
      </p>

      <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: "0.9rem", maxWidth: 620 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
          <div>
            <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Minimal SKS</label>
            <input
              type="number"
              min={1}
              max={6}
              className="form-control"
              value={minSks}
              onChange={(e) => setMinSks(Number(e.target.value))}
            />
          </div>
          <div>
            <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Maksimal SKS</label>
            <input
              type="number"
              min={1}
              max={24}
              className="form-control"
              value={maxSks}
              onChange={(e) => setMaxSks(Number(e.target.value))}
            />
          </div>
        </div>

        <div>
          <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Mode Portal SP</label>
          <select
            className="form-control"
            value={mode}
            onChange={(e) => setMode(e.target.value as "manual" | "scheduled")}
          >
            <option value="manual">Manual (Buka/Tutup Tombol)</option>
            <option value="scheduled">Terjadwal Otomatis (WIB)</option>
          </select>
        </div>

        {mode === "manual" ? (
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.85rem" }}>
            <input
              type="checkbox"
              checked={manualOpen}
              onChange={(e) => setManualOpen(e.target.checked)}
            />
            <span>Portal SP dibuka untuk mahasiswa</span>
          </label>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
            <WibDateTimeField label="Waktu Buka (WIB)" value={openAt} onChange={setOpenAt} />
            <WibDateTimeField label="Waktu Tutup (WIB)" value={closeAt} onChange={setCloseAt} />
          </div>
        )}

        <div>
          <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Catatan Pengumuman Portal SP (Opsional)</label>
          <input
            type="text"
            className="form-control"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Contoh: Pengisian SP dibuka s.d. tanggal ..."
          />
        </div>

        <div>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? "Menyimpan..." : "Simpan Pengaturan Portal SP"}
          </button>
        </div>
      </form>
    </div>
  );
}
