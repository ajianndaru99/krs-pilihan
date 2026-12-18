"use client";

import Image from "next/image";
import Link from "next/link";
import type { PortalPublicStatus } from "@/lib/types";
import type { SpPortalStatus } from "@/lib/sp-types";

interface PortalGatewayProps {
  pilihanStatus: PortalPublicStatus | null;
  spStatus: SpPortalStatus | null;
  onSelectPilihan: () => void;
}

function getStatusPill(
  status: { portal_open?: boolean; portal_phase?: "upcoming" | "open" | "closed" } | null
) {
  if (!status) {
    return { text: "MEMUAT...", bg: "#f1f5f9", color: "#475569", border: "#cbd5e1" };
  }
  if (status.portal_open || status.portal_phase === "open") {
    return { text: "PORTAL DIBUKA", bg: "#dcfce7", color: "#166534", border: "#86efac" };
  }
  if (status.portal_phase === "upcoming") {
    return { text: "SEGERA DIBUKA", bg: "#dbeafe", color: "#1e40af", border: "#93c5fd" };
  }
  return { text: "PORTAL DITUTUP", bg: "#fee2e2", color: "#991b1b", border: "#fca5a5" };
}

export function PortalGateway({
  pilihanStatus,
  spStatus,
  onSelectPilihan,
}: PortalGatewayProps) {
  const pilihanPill = getStatusPill(pilihanStatus);
  const spPill = getStatusPill(spStatus);
  const maxSks = spStatus?.max_sks ?? 6;

  return (
    <div style={{ maxWidth: 680, margin: "1.5rem auto 2.5rem" }}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          marginBottom: "1.35rem",
        }}
      >
        <Image
          src="/logo-instiper.png"
          alt="Logo INSTIPER"
          width={86}
          height={78}
          priority
          style={{ objectFit: "contain", marginBottom: "0.45rem" }}
        />
        <h1
          style={{
            fontSize: "clamp(1.25rem, 4vw, 1.55rem)",
            fontWeight: 800,
            color: "var(--primary)",
            letterSpacing: "-0.02em",
            textTransform: "uppercase",
            margin: "0 0 0.25rem",
          }}
        >
          Portal KRS Fakultas Pertanian
        </h1>
        <p style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text-muted)", margin: 0 }}>
          INSTIPER YOGYAKARTA
        </p>
      </div>

      <div
        className="card"
        style={{
          padding: "clamp(1.25rem, 4vw, 1.85rem)",
          borderRadius: "var(--radius-xl)",
          backgroundColor: "#ffffff",
          boxShadow: "var(--shadow-card)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div style={{ textAlign: "center", marginBottom: "1.25rem" }}>
          <h2 style={{ fontSize: "1.08rem", fontWeight: 800, margin: "0 0 0.3rem", color: "var(--text-main)" }}>
            Pilih Tujuan Layanan KRS Anda
          </h2>
          <p style={{ fontSize: "0.84rem", color: "var(--text-muted)", margin: 0 }}>
            Silakan pilih apakah Anda ingin masuk ke <strong>KRS Mata Kuliah Pilihan</strong> atau{" "}
            <strong>Semester Pendek (SP)</strong>.
          </p>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(245px, 1fr))",
            gap: "1rem",
          }}
        >
          {/* Opsi 1: KRS Mata Kuliah Pilihan */}
          <div
            style={{
              padding: "1.15rem",
              borderRadius: "var(--radius-lg)",
              border: "1.5px solid var(--border-color)",
              backgroundColor: "#f8fafc",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: "0.9rem",
            }}
          >
            <div>
              <span
                style={{
                  display: "inline-block",
                  fontSize: "0.7rem",
                  fontWeight: 800,
                  padding: "2px 8px",
                  borderRadius: "var(--radius-full)",
                  backgroundColor: pilihanPill.bg,
                  color: pilihanPill.color,
                  border: `1px solid ${pilihanPill.border}`,
                  marginBottom: "0.6rem",
                }}
              >
                {pilihanPill.text}
              </span>
              <h3 style={{ fontSize: "1.02rem", fontWeight: 800, margin: "0 0 0.35rem", color: "var(--text-main)" }}>
                KRS Mata Kuliah Pilihan
              </h3>
              <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: 0, lineHeight: 1.5 }}>
                Pemilihan mata kuliah pilihan &amp; proyek terapan, atau mengecek serta mencetak ulang tanda bukti KRS Pilihan Anda.
              </p>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onSelectPilihan}
                style={{ width: "100%", fontWeight: 700, padding: "0.7rem" }}
              >
                Masuk ke KRS Pilihan
              </button>
              <Link
                href="/bukti"
                style={{
                  textAlign: "center",
                  fontSize: "0.76rem",
                  fontWeight: 700,
                  color: "var(--primary)",
                  textDecoration: "none",
                }}
              >
                Langsung Cetak Bukti KRS Pilihan
              </Link>
            </div>
          </div>

          {/* Opsi 2: Semester Pendek (SP) */}
          <div
            style={{
              padding: "1.15rem",
              borderRadius: "var(--radius-lg)",
              border: "1.5px solid #93c5fd",
              backgroundColor: "#eff6ff",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: "0.9rem",
            }}
          >
            <div>
              <span
                style={{
                  display: "inline-block",
                  fontSize: "0.7rem",
                  fontWeight: 800,
                  padding: "2px 8px",
                  borderRadius: "var(--radius-full)",
                  backgroundColor: spPill.bg,
                  color: spPill.color,
                  border: `1px solid ${spPill.border}`,
                  marginBottom: "0.6rem",
                }}
              >
                {spPill.text}
              </span>
              <h3 style={{ fontSize: "1.02rem", fontWeight: 800, margin: "0 0 0.35rem", color: "#1e3a8a" }}>
                Semester Pendek (SP)
              </h3>
              <p style={{ fontSize: "0.8rem", color: "#1e40af", margin: 0, lineHeight: 1.5 }}>
                Pengisian KRS Semester Pendek dengan batas maksimal <strong>{maxSks} SKS</strong> per mahasiswa dan cetak bukti pendaftaran SP.
              </p>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              <Link
                href="/sp"
                className="btn btn-primary"
                style={{ width: "100%", fontWeight: 700, padding: "0.7rem", textDecoration: "none", textAlign: "center" }}
              >
                Masuk ke Semester Pendek (SP)
              </Link>
              <Link
                href="/sp/bukti"
                style={{
                  textAlign: "center",
                  fontSize: "0.76rem",
                  fontWeight: 700,
                  color: "#1d4ed8",
                  textDecoration: "none",
                }}
              >
                Langsung Cetak Bukti SP
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
