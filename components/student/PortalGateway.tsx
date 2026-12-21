"use client";

import { useState } from "react";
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
  const [activeChoice, setActiveChoice] = useState<"pilihan" | "sp" | null>(null);
  const pilihanPill = getStatusPill(pilihanStatus);
  const spPill = getStatusPill(spStatus);

  return (
    <div className="portal-gateway-wrap">
      <div className="portal-gateway-hero">
        <Image
          src="/logo-instiper.png"
          alt="Logo INSTIPER"
          width={86}
          height={78}
          priority
          className="portal-gateway-logo"
        />
        <h1 className="portal-gateway-title">Portal KRS Fakultas Pertanian</h1>
        <p className="portal-gateway-subtitle">INSTIPER YOGYAKARTA</p>
      </div>

      <div className="card portal-gateway-shell">
        <div className="portal-gateway-intro">
          <h2>Pilih Tujuan Layanan KRS Anda</h2>
          <p>
            Pilih layanan <strong>KRS Pilihan</strong> atau <strong>Semester Pendek (SP)</strong>.
          </p>
        </div>

        <div className="portal-gateway-grid">
          {/* Opsi 1: KRS Mata Kuliah Pilihan */}
          <div
            className={`portal-gateway-card${activeChoice === "pilihan" ? " is-selected" : ""}`}
            onMouseEnter={() => setActiveChoice("pilihan")}
            onMouseLeave={() => setActiveChoice(null)}
            onTouchStart={() => setActiveChoice("pilihan")}
            onClick={() => setActiveChoice("pilihan")}
          >
            <div className="portal-gateway-card-head">
              <span
                className="portal-gateway-badge"
                style={{
                  backgroundColor: pilihanPill.bg,
                  color: pilihanPill.color,
                  border: `1px solid ${pilihanPill.border}`,
                }}
              >
                {pilihanPill.text}
              </span>
              <h3 className="portal-gateway-card-title">KRS Mata Kuliah Pilihan</h3>
            </div>

            <div className="portal-gateway-card-actions">
              <button
                type="button"
                className="btn portal-gateway-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveChoice("pilihan");
                  onSelectPilihan();
                }}
              >
                Masuk
              </button>
              <Link
                href="/bukti"
                className="portal-gateway-link"
                onClick={(e) => e.stopPropagation()}
              >
                Cetak Bukti KRS Pilihan
              </Link>
            </div>
          </div>

          {/* Opsi 2: Semester Pendek (SP) */}
          <div
            className={`portal-gateway-card${activeChoice === "sp" ? " is-selected" : ""}`}
            onMouseEnter={() => setActiveChoice("sp")}
            onMouseLeave={() => setActiveChoice(null)}
            onTouchStart={() => setActiveChoice("sp")}
            onClick={() => setActiveChoice("sp")}
          >
            <div className="portal-gateway-card-head">
              <span
                className="portal-gateway-badge"
                style={{
                  backgroundColor: spPill.bg,
                  color: spPill.color,
                  border: `1px solid ${spPill.border}`,
                }}
              >
                {spPill.text}
              </span>
              <h3 className="portal-gateway-card-title">Semester Pendek (SP)</h3>
            </div>

            <div className="portal-gateway-card-actions">
              <Link
                href="/sp"
                className="btn portal-gateway-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveChoice("sp");
                }}
              >
                Masuk
              </Link>
              <Link
                href="/sp/bukti"
                className="portal-gateway-link"
                onClick={(e) => e.stopPropagation()}
              >
                Cetak Bukti SP
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
