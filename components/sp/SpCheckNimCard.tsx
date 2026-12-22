"use client";

import Image from "next/image";
import Link from "next/link";
import { PortalStatusBanner } from "@/components/student/PortalStatusBanner";
import type { PortalPublicStatus } from "@/lib/types";
import type { SpPortalStatus, SpStudentCheckResponse, SpStudentUsulanItem } from "@/lib/sp-types";

interface SpCheckNimCardProps {
  nim: string;
  setNim: (val: string) => void;
  studentInfo: SpStudentCheckResponse | null;
  loading: boolean;
  portalStatus: SpPortalStatus | null;
  countdownSeconds: number | null;
  onCheckNim: (e: React.FormEvent) => void;
  onRefreshNimStatus: () => void;
  onResetStudent: () => void;
  onProceedSelect: () => void;
  onRequestUsulan: () => void;
  onGoBukti: (targetNim: string) => void;
}

const USULAN_STATUS_STYLE: Record<
  SpStudentUsulanItem["status"],
  { label: string; bg: string; color: string; border: string }
> = {
  pending: { label: "Menunggu ACC", bg: "#fef3c7", color: "#b45309", border: "#fcd34d" },
  approved: { label: "Disetujui Admin", bg: "#dcfce7", color: "#166534", border: "#86efac" },
  rejected: { label: "Ditolak Admin", bg: "#fee2e2", color: "#991b1b", border: "#fca5a5" },
};

export function SpCheckNimCard({
  nim,
  setNim,
  studentInfo,
  loading,
  portalStatus,
  countdownSeconds,
  onCheckNim,
  onRefreshNimStatus,
  onResetStudent,
  onProceedSelect,
  onRequestUsulan,
  onGoBukti,
}: SpCheckNimCardProps) {
  const minSks = portalStatus?.min_sks ?? studentInfo?.min_sks ?? 1;
  const maxSks = portalStatus?.max_sks ?? studentInfo?.max_sks ?? 6;
  const isPortalClosed =
    portalStatus?.portal_phase === "closed" || portalStatus?.portal_phase === "upcoming";

  const usulanList = studentInfo?.usulan_saya ?? [];
  const hasPendingUsulan =
    Boolean(studentInfo?.has_pending_usulan) ||
    usulanList.some((u) => u.status === "pending");

  const bannerStatus: PortalPublicStatus | null = portalStatus
    ? {
        ok: portalStatus.ok,
        server_now: portalStatus.server_now,
        portal_open: portalStatus.portal_open,
        portal_mode: portalStatus.portal_mode,
        portal_phase: portalStatus.portal_phase,
        scheduled_open_at: portalStatus.scheduled_open_at,
        scheduled_close_at: portalStatus.scheduled_close_at,
        portal_note: portalStatus.portal_note,
        seconds_remaining: portalStatus.seconds_remaining,
      }
    : null;

  return (
    <div style={{ maxWidth: 480, margin: "1.25rem auto 2rem auto" }}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          marginBottom: "0.9rem",
        }}
      >
        <Image
          src="/logo-instiper.png"
          alt="Logo INSTIPER"
          width={84}
          height={76}
          priority
          style={{ objectFit: "contain", marginBottom: "0.4rem" }}
        />
        <span
          style={{
            fontSize: "0.72rem",
            fontWeight: 800,
            padding: "3px 10px",
            borderRadius: "var(--radius-full)",
            backgroundColor: "#eff6ff",
            color: "#1d4ed8",
            border: "1px solid #bfdbfe",
            marginBottom: "0.45rem",
          }}
        >
          SEMESTER PENDEK (SP) • MAKS. {maxSks} SKS
        </span>
        <h1
          style={{
            fontSize: "1.4rem",
            fontWeight: 800,
            color: "var(--primary)",
            letterSpacing: "-0.02em",
            textTransform: "uppercase",
            margin: "0 0 0.2rem",
          }}
        >
          Portal KRS Semester Pendek
        </h1>
        <p style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-muted)", margin: 0 }}>
          FAPERTA INSTIPER YOGYAKARTA
        </p>
      </div>

      <PortalStatusBanner portalStatus={bannerStatus} countdownSeconds={countdownSeconds} />

      <div
        className="card"
        style={{
          padding: "clamp(1.4rem, 4.5vw, 2rem)",
          borderRadius: "var(--radius-xl)",
          backgroundColor: "#ffffff",
          boxShadow: "var(--shadow-card)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        {!studentInfo ? (
          <form onSubmit={onCheckNim}>
            <div style={{ marginBottom: "1rem" }}>
              <label
                htmlFor="sp-nim-input"
                style={{
                  display: "block",
                  fontSize: "0.85rem",
                  fontWeight: 700,
                  color: "var(--text-main)",
                  marginBottom: "0.45rem",
                }}
              >
                Masukkan NIM Mahasiswa
              </label>
              <input
                id="sp-nim-input"
                type="text"
                className="input input-lg"
                placeholder="Contoh: 230102001"
                value={nim}
                onChange={(e) => setNim(e.target.value)}
                disabled={loading}
                autoFocus
                style={{
                  fontWeight: 700,
                  fontSize: "1.05rem",
                  letterSpacing: "0.03em",
                  width: "100%",
                }}
              />
            </div>

            <div
              style={{
                padding: "0.65rem 0.85rem",
                borderRadius: "var(--radius-md)",
                backgroundColor: "#fffbeb",
                border: "1px solid #fde68a",
                color: "#92400e",
                fontSize: "0.78rem",
                lineHeight: 1.4,
                marginBottom: "1rem",
              }}
            >
              <strong>Pengisian hanya 1 kali.</strong> Pilih semua matkul sekaligus ({minSks}–{maxSks} SKS).
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading || !nim.trim()}
              style={{ width: "100%", padding: "0.8rem 1rem", fontSize: "0.95rem", fontWeight: 700 }}
            >
              {loading ? "Memeriksa NIM..." : "Lanjutkan dengan NIM"}
            </button>

            <div style={{ marginTop: "1rem", textAlign: "center", fontSize: "0.8rem" }}>
              <Link href="/sp/bukti" style={{ color: "var(--primary)", fontWeight: 700, textDecoration: "none" }}>
                Sudah mendaftar? Cek &amp; Cetak Bukti SP di sini
              </Link>
              <div style={{ marginTop: "0.45rem" }}>
                <Link href="/" style={{ color: "var(--text-muted)", textDecoration: "none" }}>
                  Kembali ke Beranda
                </Link>
              </div>
            </div>
          </form>
        ) : studentInfo.sudah_daftar ? (
          <div>
            <div
              style={{
                padding: "0.9rem 1rem",
                borderRadius: "var(--radius-md)",
                backgroundColor: "#f0fdf4",
                border: "1px solid #bbf7d0",
                marginBottom: "1rem",
              }}
            >
              <div style={{ fontSize: "0.9rem", fontWeight: 800, color: "#166534", marginBottom: "0.3rem" }}>
                Anda Sudah Mengisi KRS Semester Pendek
              </div>
              <div style={{ fontSize: "0.82rem", color: "#15803d", lineHeight: 1.5 }}>
                Nama: <strong>{studentInfo.nama}</strong> ({studentInfo.nim})<br />
                Total Diambil: <strong>{studentInfo.total_sks ?? 0} SKS</strong><br />
                Status Pembayaran:{" "}
                <strong style={{ color: studentInfo.sudah_bayar ? "#166534" : "#b45309" }}>
                  {studentInfo.sudah_bayar ? "Sudah Diverifikasi Bayar" : "Belum Diverifikasi Bayar"}
                </strong>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onGoBukti(studentInfo.nim || nim.trim())}
                style={{ width: "100%", padding: "0.8rem", fontWeight: 700 }}
              >
                Lihat &amp; Cetak Bukti Pendaftaran SP
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onResetStudent}
                style={{ width: "100%", padding: "0.65rem" }}
              >
                Ganti NIM Lain
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div
              style={{
                padding: "0.85rem 1rem",
                borderRadius: "var(--radius-md)",
                backgroundColor: "#f8fafc",
                border: "1px solid var(--border-color)",
                marginBottom: "0.9rem",
              }}
            >
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 700 }}>DATA MAHASISWA</div>
              <div style={{ fontSize: "1rem", fontWeight: 800, color: "var(--text-main)", marginTop: "0.15rem" }}>
                {studentInfo.nama}
              </div>
              <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>
                NIM: <strong>{studentInfo.nim}</strong> • Kelas: <strong>{studentInfo.kelas || "-"}</strong>
              </div>
            </div>

            {/* Daftar Status Usulan Mata Kuliah NIM Ini */}
            {usulanList.length > 0 && (
              <div
                style={{
                  padding: "0.85rem",
                  borderRadius: "var(--radius-md)",
                  backgroundColor: hasPendingUsulan ? "#fffbeb" : "#f8fafc",
                  border: `1.5px solid ${hasPendingUsulan ? "#f59e0b" : "var(--border-color)"}`,
                  marginBottom: "1rem",
                }}
              >
                <div
                  style={{
                    fontSize: "0.78rem",
                    fontWeight: 800,
                    color: hasPendingUsulan ? "#92400e" : "var(--text-main)",
                    marginBottom: "0.45rem",
                  }}
                >
                  {hasPendingUsulan
                    ? "STATUS PENDING: Menunggu Keputusan Admin"
                    : "Riwayat Usulan Mata Kuliah Anda"}
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                  {usulanList.map((u) => {
                    const st = USULAN_STATUS_STYLE[u.status];
                    return (
                      <div
                        key={u.id}
                        style={{
                          padding: "0.55rem 0.65rem",
                          borderRadius: "var(--radius-sm)",
                          backgroundColor: "#ffffff",
                          border: `1px solid ${st.border}`,
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.4rem" }}>
                          <strong style={{ fontSize: "0.82rem", color: "var(--text-main)" }}>
                            {u.nama_matkul} ({u.sks_usulan} SKS)
                          </strong>
                          <span
                            style={{
                              fontSize: "0.68rem",
                              fontWeight: 800,
                              padding: "2px 7px",
                              borderRadius: "var(--radius-full)",
                              backgroundColor: st.bg,
                              color: st.color,
                              whiteSpace: "nowrap",
                            }}
                          >
                            {st.label}
                          </span>
                        </div>
                        {u.catatan_admin ? (
                          <div style={{ marginTop: "0.25rem", fontSize: "0.75rem", color: "var(--text-body)" }}>
                            <strong>Catatan Admin:</strong> {u.catatan_admin}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {hasPendingUsulan && (
                  <p style={{ margin: "0.55rem 0 0", fontSize: "0.76rem", color: "#92400e", lineHeight: 1.4 }}>
                    Pengisian KRS SP dibuka otomatis setelah admin melakukan ACC atau menolak usulan di atas.
                  </p>
                )}
              </div>
            )}

            {isPortalClosed ? (
              <div className="alert alert-warning" style={{ fontSize: "0.84rem", marginBottom: "1rem" }}>
                <span>Portal Semester Pendek belum dibuka atau sudah ditutup oleh admin.</span>
              </div>
            ) : hasPendingUsulan ? (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.55rem", marginBottom: "0.65rem" }}>
                <button
                  type="button"
                  className="btn sp-usulan-btn"
                  onClick={onRequestUsulan}
                  disabled={loading}
                >
                  + Usulkan Matkul
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onRefreshNimStatus}
                  disabled={loading}
                  style={{ fontWeight: 700 }}
                >
                  {loading ? "Memuat..." : "Refresh"}
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", marginBottom: "0.65rem" }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onProceedSelect}
                  disabled={loading}
                  style={{ width: "100%", padding: "0.82rem", fontWeight: 700 }}
                >
                  {loading ? "Memuat Daftar Mata Kuliah SP..." : "Mulai Pilih Mata Kuliah SP"}
                </button>
                <button
                  type="button"
                  className="btn sp-usulan-btn"
                  onClick={onRequestUsulan}
                  disabled={loading}
                  style={{ width: "100%" }}
                >
                  + Usulkan Matkul Belum Ada
                </button>
              </div>
            )}

            <button
              type="button"
              className="btn btn-secondary"
              onClick={onResetStudent}
              disabled={loading}
              style={{ width: "100%", padding: "0.65rem" }}
            >
              Ganti NIM
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
