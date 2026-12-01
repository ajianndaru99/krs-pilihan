"use client";

import type { CSSProperties } from "react";
import { PortalPublicStatus } from "@/lib/types";
import { formatWIBDateTime, formatCountdown } from "@/lib/portal-schedule";

interface PortalStatusBannerProps {
  portalStatus: PortalPublicStatus | null;
  countdownSeconds: number | null;
  onOpenSchedule?: () => void;
}

export function PortalStatusBanner({
  portalStatus,
  countdownSeconds,
  onOpenSchedule,
}: PortalStatusBannerProps) {
  if (!portalStatus) return null;

  const phase = portalStatus.portal_phase;
  const note = portalStatus.portal_note?.trim();

  // 1. Fase Upcoming: Jadwal Buka + Hitung Mundur + Perintah Singkat
  if (phase === "upcoming") {
    const countdown = formatCountdown(countdownSeconds ?? 0);
    const pad = (n: number) => String(n).padStart(2, "0");

    return (
      <div
        className="card"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderRadius: "var(--radius-xl)",
          border: "1px solid var(--primary-border)",
          boxShadow: "var(--shadow-card)",
          padding: "1.25rem 1.25rem 1.15rem",
          marginBottom: "1.15rem",
          textAlign: "center",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: "3px",
            backgroundColor: "var(--primary)",
          }}
        />

        <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.75rem" }}>
          Jadwal Buka:{" "}
          <strong style={{ color: "var(--text-main)" }}>
            {formatWIBDateTime(portalStatus.scheduled_open_at)}
          </strong>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: "0.4rem",
            marginBottom: "0.9rem",
          }}
        >
          {countdown.days > 0 && (
            <>
              <div style={boxStyle}>
                <div style={digitStyle}>{pad(countdown.days)}</div>
                <div style={labelStyle}>HARI</div>
              </div>
              <div style={separatorStyle}>:</div>
            </>
          )}

          <div style={boxStyle}>
            <div style={digitStyle}>{pad(countdown.hours)}</div>
            <div style={labelStyle}>JAM</div>
          </div>

          <div style={separatorStyle}>:</div>

          <div style={boxStyle}>
            <div style={digitStyle}>{pad(countdown.minutes)}</div>
            <div style={labelStyle}>MENIT</div>
          </div>

          <div style={separatorStyle}>:</div>

          <div style={boxStyle}>
            <div style={digitStyle}>{pad(countdown.seconds)}</div>
            <div style={labelStyle}>DETIK</div>
          </div>
        </div>

        <p
          style={{
            margin: 0,
            fontSize: "0.8rem",
            color: "var(--text-body)",
            lineHeight: 1.5,
            paddingTop: "0.7rem",
            borderTop: "1px solid var(--border-subtle)",
          }}
        >
          Silakan cek <strong>NIM</strong> dan tinjau{" "}
          {onOpenSchedule ? (
            <button
              type="button"
              onClick={onOpenSchedule}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                color: "var(--primary)",
                fontWeight: 700,
                textDecoration: "underline",
                cursor: "pointer",
                fontSize: "inherit",
              }}
            >
              Jadwal &amp; Kuota
            </button>
          ) : (
            <strong>Jadwal &amp; Kuota</strong>
          )}{" "}
          kelas terlebih dahulu.
        </p>

        {note && (
          <div
            style={{
              marginTop: "0.65rem",
              backgroundColor: "var(--bg-subtle)",
              borderRadius: "var(--radius-sm)",
              padding: "0.45rem 0.7rem",
              fontSize: "0.76rem",
              color: "var(--text-body)",
              lineHeight: 1.45,
            }}
          >
            {note}
          </div>
        )}
      </div>
    );
  }

  // 2. Fase Open dengan Jadwal Tutup Otomatis
  if (phase === "open" && portalStatus.scheduled_close_at) {
    const countdown = formatCountdown(countdownSeconds ?? 0);
    const isNearClose = (countdownSeconds ?? 0) <= 900;

    return (
      <div
        style={{
          backgroundColor: isNearClose ? "var(--warning-light)" : "var(--primary-light)",
          borderRadius: "var(--radius-lg)",
          border: `1px solid ${isNearClose ? "var(--warning-border)" : "var(--primary-border)"}`,
          padding: "0.75rem 1rem",
          marginBottom: "1.15rem",
          fontSize: "0.8rem",
          color: isNearClose ? "#92400e" : "var(--primary-dark)",
          display: "flex",
          flexDirection: "column",
          gap: "0.25rem",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.4rem" }}>
          <span>
            Portal dibuka hingga <strong>{formatWIBDateTime(portalStatus.scheduled_close_at)}</strong>
          </span>
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontWeight: 700,
              fontSize: "0.82rem",
              padding: "0.1rem 0.45rem",
              borderRadius: "var(--radius-xs)",
              backgroundColor: "#ffffff",
              border: `1px solid ${isNearClose ? "var(--warning-border)" : "var(--primary-border)"}`,
            }}
          >
            Sisa {countdown.formatted}
          </span>
        </div>

        {note && (
          <div style={{ fontSize: "0.76rem", opacity: 0.9 }}>
            {note}
          </div>
        )}
      </div>
    );
  }

  // 3. Fase Closed
  if (phase === "closed") {
    return (
      <div
        style={{
          backgroundColor: "var(--danger-light)",
          borderRadius: "var(--radius-lg)",
          border: "1px solid var(--danger-border)",
          padding: "0.85rem 1rem",
          marginBottom: "1.15rem",
          fontSize: "0.82rem",
          color: "#991b1b",
          lineHeight: 1.5,
        }}
      >
        <div style={{ fontWeight: 800, marginBottom: "0.2rem", color: "var(--danger)" }}>
          Portal Pemilihan Ditutup
        </div>
        <div>
          {portalStatus.portal_mode === "scheduled" && portalStatus.scheduled_close_at ? (
            <>
              Portal pemilihan berakhir pada{" "}
              <strong>{formatWIBDateTime(portalStatus.scheduled_close_at)}</strong>.
            </>
          ) : (
            <>Portal pemilihan saat ini sedang ditutup oleh administrator.</>
          )}
        </div>

        {note && (
          <div
            style={{
              marginTop: "0.45rem",
              padding: "0.4rem 0.65rem",
              backgroundColor: "#ffffff",
              borderRadius: "var(--radius-xs)",
              border: "1px solid var(--danger-border)",
              fontSize: "0.775rem",
              color: "#7f1d1d",
            }}
          >
            {note}
          </div>
        )}

        <div style={{ marginTop: "0.35rem", fontSize: "0.75rem", color: "#7f1d1d" }}>
          Mahasiswa yang sudah terdaftar tetap dapat memeriksa NIM untuk mencetak bukti KRS.
        </div>
      </div>
    );
  }

  return null;
}

const boxStyle: CSSProperties = {
  backgroundColor: "var(--primary-light)",
  border: "1px solid var(--primary-border)",
  borderRadius: "var(--radius-md)",
  minWidth: "56px",
  padding: "0.5rem 0.4rem",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
};

const digitStyle: CSSProperties = {
  fontSize: "1.35rem",
  fontWeight: 800,
  fontFamily: "var(--font-mono)",
  lineHeight: 1.1,
  letterSpacing: "0.02em",
  color: "var(--primary-dark)",
};

const labelStyle: CSSProperties = {
  fontSize: "0.58rem",
  fontWeight: 700,
  letterSpacing: "0.08em",
  color: "var(--primary)",
  marginTop: "3px",
};

const separatorStyle: CSSProperties = {
  fontSize: "1.15rem",
  fontWeight: 800,
  color: "var(--primary)",
  opacity: 0.55,
  userSelect: "none",
  lineHeight: 1,
  paddingBottom: "10px",
};
