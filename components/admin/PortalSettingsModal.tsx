"use client";

import { useState, useEffect, useRef } from "react";
import { supabase } from "@/lib/supabase";
import { AdminSystemStatus } from "@/lib/types";
import { isoToWibInput, wibInputToIso } from "@/lib/portal-schedule";
import { WibDateTimeField } from "./WibDateTimeField";

interface PortalSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentStatus: AdminSystemStatus | null;
  onSuccess: () => void;
}

type Mode = "manual" | "scheduled";

function getPreviewStatus(mode: Mode, manualOpen: boolean, openAt: string, closeAt: string) {
  if (mode === "manual") {
    return manualOpen
      ? { text: "Portal DIBUKA (manual)", color: "var(--success)" }
      : { text: "Portal DITUTUP (manual)", color: "var(--danger)" };
  }

  const openIso = wibInputToIso(openAt);
  const closeIso = wibInputToIso(closeAt);
  const now = Date.now();

  if (openIso && closeIso) {
    const openTs = new Date(openIso).getTime();
    const closeTs = new Date(closeIso).getTime();
    if (now < openTs) {
      return { text: "Mahasiswa melihat hitung mundur pembukaan", color: "#1d4ed8" };
    }
    if (now >= openTs && now < closeTs) {
      return { text: "Portal DIBUKA (akan tutup otomatis)", color: "var(--success)" };
    }
    return { text: "Portal DITUTUP (jadwal berakhir)", color: "var(--danger)" };
  }

  if (openIso) {
    return now < new Date(openIso).getTime()
      ? { text: "Mahasiswa melihat hitung mundur pembukaan", color: "#1d4ed8" }
      : { text: "Portal DIBUKA (terjadwal)", color: "var(--success)" };
  }

  if (closeIso) {
    return now < new Date(closeIso).getTime()
      ? { text: "Portal DIBUKA (akan tutup otomatis)", color: "var(--success)" }
      : { text: "Portal DITUTUP (jadwal berakhir)", color: "var(--danger)" };
  }

  return { text: "Isi jadwal untuk melihat preview", color: "var(--text-muted)" };
}

export function PortalSettingsModal({
  isOpen,
  onClose,
  currentStatus,
  onSuccess,
}: PortalSettingsModalProps) {
  const [mode, setMode] = useState<Mode>("manual");
  const [manualOpen, setManualOpen] = useState(false);
  const [openAt, setOpenAt] = useState("");
  const [closeAt, setCloseAt] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const initializedForOpenRef = useRef(false);

  // Sinkronisasi state awal hanya sekali saat modal dibuka agar polling latar tidak mereset input
  useEffect(() => {
    if (!isOpen) {
      initializedForOpenRef.current = false;
      return;
    }
    if (!initializedForOpenRef.current && currentStatus) {
      initializedForOpenRef.current = true;
      setMode((currentStatus.portal_mode as Mode) ?? "manual");
      setManualOpen(currentStatus.portal_open);
      setOpenAt(isoToWibInput(currentStatus.scheduled_open_at));
      setCloseAt(isoToWibInput(currentStatus.scheduled_close_at));
      setNote(currentStatus.portal_note ?? "");
      setValidationError(null);
    }
  }, [isOpen, currentStatus]);

  if (!isOpen) return null;

  const validate = (): string | null => {
    if (mode !== "scheduled") return null;
    const openIso = wibInputToIso(openAt);
    const closeIso = wibInputToIso(closeAt);
    if (!openAt && !closeAt) {
      return "Isi minimal satu jadwal (buka atau tutup) untuk mode Terjadwal.";
    }
    if (openIso && closeIso && new Date(closeIso).getTime() <= new Date(openIso).getTime()) {
      return "Jadwal tutup harus setelah jadwal buka.";
    }
    return null;
  };

  const handleSave = async () => {
    const err = validate();
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    setSaving(true);

    try {
      const openIso = openAt ? wibInputToIso(openAt) : null;
      const closeIso = closeAt ? wibInputToIso(closeAt) : null;

      const { data, error } = await supabase.rpc("admin_atur_portal", {
        p_mode: mode,
        p_manual_open: mode === "manual" ? manualOpen : null,
        p_open_at: mode === "scheduled" ? openIso : null,
        p_close_at: mode === "scheduled" ? closeIso : null,
        p_note: note.trim() || null,
      });

      if (error) {
        setValidationError(error.message);
        return;
      }

      const res = data as { ok?: boolean; error?: string } | null;
      if (!res?.ok) {
        setValidationError(res?.error ?? "Gagal menyimpan pengaturan portal.");
        return;
      }

      onSuccess();
      onClose();
    } catch (e: unknown) {
      setValidationError(e instanceof Error ? e.message : "Kesalahan koneksi.");
    } finally {
      setSaving(false);
    }
  };

  const preview = getPreviewStatus(mode, manualOpen, openAt, closeAt);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
        backgroundColor: "rgba(15, 23, 42, 0.5)",
        backdropFilter: "blur(4px)",
      }}
    >
      <div
        className="card"
        style={{
          width: "100%",
          maxWidth: 540,
          maxHeight: "min(90vh, 720px)",
          overflowY: "auto",
          borderRadius: "var(--radius-xl)",
          backgroundColor: "#ffffff",
          boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.25)",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "1.15rem 1.5rem",
            borderBottom: "1px solid var(--border-light)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "1rem",
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 800, color: "var(--text-main)" }}>
              Atur Jadwal Portal
            </h2>
            <p style={{ margin: "0.2rem 0 0", fontSize: "0.8rem", color: "var(--text-muted)" }}>
              Kelola buka/tutup portal pemilihan KRS
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "none",
              border: "none",
              fontSize: "0.82rem",
              fontWeight: 700,
              cursor: "pointer",
              color: "var(--text-muted)",
              padding: "0.25rem 0.5rem",
              flexShrink: 0,
            }}
          >
            Tutup
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: "1.5rem" }}>
          <div style={{ marginBottom: "1.25rem" }}>
            <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-body)", marginBottom: "0.5rem" }}>
              Mode Kontrol Portal
            </div>
            <div style={{ display: "flex", gap: "0.75rem" }}>
              {(["manual", "scheduled"] as const).map((m) => (
                <label
                  key={m}
                  style={{
                    flex: 1,
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                    padding: "0.65rem 0.85rem",
                    borderRadius: "var(--radius-md)",
                    border: `2px solid ${mode === m ? "var(--primary)" : "var(--border-light)"}`,
                    backgroundColor: mode === m ? "#f0fdf4" : "#ffffff",
                    cursor: "pointer",
                    fontSize: "0.85rem",
                    fontWeight: mode === m ? 700 : 500,
                    color: mode === m ? "var(--primary)" : "var(--text-body)",
                  }}
                >
                  <input
                    type="radio"
                    name="portal_mode"
                    value={m}
                    checked={mode === m}
                    onChange={() => {
                      setMode(m);
                      setValidationError(null);
                    }}
                    style={{ accentColor: "var(--primary)" }}
                  />
                  {m === "manual" ? "Manual" : "Terjadwal"}
                </label>
              ))}
            </div>
          </div>

          {mode === "manual" && (
            <div
              style={{
                padding: "1rem",
                borderRadius: "var(--radius-md)",
                backgroundColor: "#f8fafc",
                border: "1px solid var(--border-light)",
                marginBottom: "1.25rem",
              }}
            >
              <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-body)", marginBottom: "0.5rem" }}>
                Status Portal (efektif sekarang)
              </div>
              <div style={{ display: "flex", gap: "0.75rem" }}>
                {[true, false].map((val) => (
                  <label
                    key={String(val)}
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "center",
                      gap: "0.5rem",
                      padding: "0.6rem 0.85rem",
                      borderRadius: "var(--radius-md)",
                      border: `2px solid ${manualOpen === val ? (val ? "var(--success)" : "var(--danger)") : "var(--border-light)"}`,
                      backgroundColor: manualOpen === val ? (val ? "#f0fdf4" : "#fef2f2") : "#ffffff",
                      cursor: "pointer",
                      fontSize: "0.85rem",
                      fontWeight: manualOpen === val ? 700 : 500,
                      color: manualOpen === val ? (val ? "var(--success)" : "var(--danger)") : "var(--text-muted)",
                    }}
                  >
                    <input
                      type="radio"
                      name="manual_state"
                      checked={manualOpen === val}
                      onChange={() => setManualOpen(val)}
                      style={{ accentColor: val ? "var(--success)" : "var(--danger)" }}
                    />
                    {val ? "Buka Portal" : "Tutup Portal"}
                  </label>
                ))}
              </div>
            </div>
          )}

          {mode === "scheduled" && (
            <div
              style={{
                padding: "1rem",
                borderRadius: "var(--radius-md)",
                backgroundColor: "#f8fafc",
                border: "1px solid var(--border-light)",
                marginBottom: "1.25rem",
              }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                  gap: "1rem",
                }}
              >
                <WibDateTimeField
                  label="Jadwal Buka (WIB)"
                  value={openAt}
                  disabled={saving}
                  onChange={(val) => {
                    setOpenAt(val);
                    setValidationError(null);
                  }}
                />
                <WibDateTimeField
                  label="Jadwal Tutup (WIB)"
                  value={closeAt}
                  disabled={saving}
                  onChange={(val) => {
                    setCloseAt(val);
                    setValidationError(null);
                  }}
                />
              </div>
              <div
                style={{
                  marginTop: "0.75rem",
                  fontSize: "0.75rem",
                  color: "#475569",
                  backgroundColor: "#eff6ff",
                  border: "1px solid #bfdbfe",
                  borderRadius: "var(--radius-sm)",
                  padding: "0.45rem 0.65rem",
                  lineHeight: 1.45,
                }}
              >
                Semua waktu menggunakan WIB (UTC+7). Kosongkan jadwal buka untuk mode tutup otomatis saja, atau kosongkan jadwal tutup untuk membuka tanpa batas waktu.
              </div>
            </div>
          )}

          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-body)", display: "block", marginBottom: "0.3rem" }}>
              Catatan / Pengumuman untuk Mahasiswa <span style={{ fontWeight: 400, color: "var(--text-muted)" }}>(opsional)</span>
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Contoh: Portal dibuka selama 2 hari. Hubungi prodi jika ada kendala."
              rows={2}
              maxLength={300}
              style={{
                width: "100%",
                padding: "0.6rem 0.75rem",
                borderRadius: "var(--radius-sm)",
                border: "1.5px solid var(--border-light)",
                fontSize: "0.82rem",
                resize: "vertical",
                boxSizing: "border-box",
                lineHeight: 1.45,
              }}
            />
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", textAlign: "right" }}>
              {note.length}/300
            </div>
          </div>

          <div
            style={{
              padding: "0.6rem 0.85rem",
              borderRadius: "var(--radius-md)",
              backgroundColor: "#f8fafc",
              border: "1px solid var(--border-light)",
              fontSize: "0.8rem",
              marginBottom: "1rem",
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
            }}
          >
            <span style={{ color: "var(--text-muted)", fontWeight: 600, flexShrink: 0 }}>Preview mahasiswa:</span>
            <span style={{ color: preview.color, fontWeight: 700 }}>{preview.text}</span>
          </div>

          {validationError && (
            <div
              style={{
                padding: "0.6rem 0.85rem",
                borderRadius: "var(--radius-md)",
                backgroundColor: "#fef2f2",
                border: "1px solid #fecaca",
                fontSize: "0.8rem",
                color: "#dc2626",
                marginBottom: "0.85rem",
                fontWeight: 600,
              }}
            >
              {validationError}
            </div>
          )}

          <div style={{ display: "flex", gap: "0.75rem", justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-secondary"
              disabled={saving}
              style={{ fontSize: "0.85rem", padding: "0.6rem 1.25rem" }}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="btn btn-primary"
              disabled={saving}
              style={{ fontSize: "0.85rem", padding: "0.6rem 1.5rem", display: "flex", alignItems: "center", gap: "0.4rem" }}
            >
              {saving ? (
                <>
                  <span className="spinner spinner-primary" style={{ width: 14, height: 14, borderColor: "#ffffff", borderTopColor: "transparent" }} />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <span>Simpan Pengaturan</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
