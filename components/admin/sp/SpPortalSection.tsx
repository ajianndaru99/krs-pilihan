"use client";

import { useState, useEffect } from "react";
import { isoToWibInput, wibInputToIso } from "@/lib/portal-schedule";
import { WibDateTimeField } from "@/components/admin/WibDateTimeField";
import type { SpAdminStatus } from "@/lib/sp-types";

interface SpPortalSectionProps {
  status: SpAdminStatus | null;
  onTogglePortal: (nextOpen: boolean) => Promise<void>;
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
  onTogglePortal,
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
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {/* Ringkasan Cepat SP */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem" }}>
        <div className="card" style={{ padding: "1rem" }}>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 700 }}>STATUS PORTAL SP</div>
          <div
            style={{
              fontSize: "1.1rem",
              fontWeight: 800,
              color: status?.portal_open ? "#15803d" : "#b91c1c",
              marginTop: "0.2rem",
            }}
          >
            {status?.portal_open ? "DIBUKA" : "DITUTUP"}
          </div>
          <button
            type="button"
            className={`btn btn-sm ${status?.portal_open ? "btn-outline-danger" : "btn-primary"}`}
            style={{ marginTop: "0.5rem" }}
            onClick={() => void onTogglePortal(!status?.portal_open)}
          >
            {status?.portal_open ? "Tutup Portal SP" : "Buka Portal SP"}
          </button>
        </div>

        <div className="card" style={{ padding: "1rem" }}>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 700 }}>MATKUL SP</div>
          <div style={{ fontSize: "1.35rem", fontWeight: 800, marginTop: "0.2rem" }}>
            {status?.total_offerings ?? 0}
          </div>
          <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
            Batas: {status?.min_sks ?? 1}-{status?.max_sks ?? 6} SKS
          </div>
        </div>

        <div className="card" style={{ padding: "1rem" }}>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 700 }}>TOTAL PENDAFTAR SP</div>
          <div style={{ fontSize: "1.35rem", fontWeight: 800, marginTop: "0.2rem" }}>
            {status?.total_pendaftar ?? 0}
          </div>
        </div>

        <div className="card" style={{ padding: "1rem" }}>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 700 }}>VERIFIKASI BAYAR</div>
          <div style={{ fontSize: "1.1rem", fontWeight: 800, marginTop: "0.2rem" }}>
            <span style={{ color: "#15803d" }}>{status?.sudah_bayar ?? 0} Lunas</span> /{" "}
            <span style={{ color: "#b45309" }}>{status?.belum_bayar ?? 0} Belum</span>
          </div>
        </div>
      </div>

      {/* Form Pengaturan Portal SP */}
      <div className="card" style={{ padding: "1.5rem" }}>
        <h2 style={{ fontSize: "1.1rem", fontWeight: 700, marginTop: 0 }}>
          Pengaturan Portal &amp; Batas SKS Semester Pendek
        </h2>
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
    </div>
  );
}
