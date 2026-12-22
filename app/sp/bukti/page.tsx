"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { formatWaktuDaftarWib } from "@/lib/portal-schedule";
import { callRpcResilient, formatFriendlySystemError } from "@/lib/rpc-resilient";
import { QrCode } from "@/lib/qr-generator";
import type { SpBuktiResponse } from "@/lib/sp-types";

function formatJam(jam: string): string {
  if (!jam) return "";
  const parts = jam.split(":");
  return parts.length >= 2 ? `${parts[0]}:${parts[1]}` : jam;
}

function formatJadwalText(
  jadwal: Array<{ hari: string; jam_mulai: string; jam_selesai: string; ruang?: string }> | undefined
): string {
  if (!jadwal || jadwal.length === 0) return "-";
  return jadwal
    .map(
      (j) =>
        `${j.hari}, ${formatJam(j.jam_mulai)}-${formatJam(j.jam_selesai)}${j.ruang ? ` (${j.ruang})` : ""}`
    )
    .join("; ");
}

interface SpBuktiActionButtonsProps {
  onPrint: () => void;
  onBackHome: () => void;
  onRefresh: () => void;
}

function SpBuktiActionButtons({ onPrint, onBackHome, onRefresh }: SpBuktiActionButtonsProps) {
  return (
    <div className="no-print sp-bukti-inline-actions">
      <button type="button" className="btn btn-primary sp-bukti-action-print" onClick={onPrint}>
        Cetak / Simpan PDF
      </button>
      <div className="sp-bukti-action-row">
        <button type="button" className="btn btn-secondary" onClick={onBackHome}>
          Kembali ke Beranda
        </button>
        <button type="button" className="btn btn-secondary" onClick={onRefresh}>
          Refresh
        </button>
      </div>
    </div>
  );
}

export default function SpBuktiPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<SpBuktiResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showLookupInput, setShowLookupInput] = useState(false);
  const [searchNim, setSearchNim] = useState("");
  const [qrUrl, setQrUrl] = useState("");
  const [isScanMode, setIsScanMode] = useState(false);

  const handleBackToHomepage = useCallback(() => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("sp_nim");
    }
    router.replace("/");
  }, [router]);

  const fetchBukti = useCallback(async (targetNim: string) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const { data: res, error } = await callRpcResilient<SpBuktiResponse>(
        "sp_hasil_saya",
        { p_nim: targetNim.trim() },
        { maxRetries: 2, baseDelayMs: 500, timeoutMs: 10000 }
      );
      if (error) {
        setErrorMessage(formatFriendlySystemError(error, "Gagal mengambil data bukti SP."));
        setData(null);
        setShowLookupInput(true);
        return;
      }
      if (!res?.ok || !res.mahasiswa || !res.pendaftaran) {
        setErrorMessage(res?.error || "Data pendaftaran Semester Pendek tidak ditemukan.");
        setData(null);
        setShowLookupInput(true);
        return;
      }
      setData(res);
      setShowLookupInput(false);
      if (typeof window !== "undefined") {
        localStorage.setItem("sp_saved_nim", res.mahasiswa.nim);
        setQrUrl(`${window.location.origin}/sp/bukti?nim=${encodeURIComponent(res.mahasiswa.nim)}&scan=1`);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const urlNim = params.get("nim");
    const scanned = params.get("scan") === "1" || params.get("verified") === "1";
    setIsScanMode(scanned);

    const savedNim = sessionStorage.getItem("sp_nim") || localStorage.getItem("sp_saved_nim");
    const targetNim = (urlNim || savedNim || "").trim();

    if (targetNim) {
      setSearchNim(targetNim);
      void fetchBukti(targetNim);
    } else {
      setShowLookupInput(true);
      setLoading(false);
    }
  }, [fetchBukti]);

  if (loading) {
    return (
      <div className="container" style={{ textAlign: "center", paddingTop: "5rem" }}>
        <div className="spinner spinner-primary spinner-lg" style={{ marginBottom: "1rem" }} />
        <p style={{ color: "var(--text-muted)" }}>Memuat bukti pendaftaran Semester Pendek...</p>
      </div>
    );
  }

  if (showLookupInput || !data?.mahasiswa || !data.pendaftaran) {
    return (
      <div className="container" style={{ maxWidth: 480, marginTop: "3rem", padding: "0 1rem" }}>
        {isScanMode && (
          <div className="sp-scan-banner sp-scan-banner-invalid">
            <div className="sp-scan-banner-title">Dokumen Tidak Terdaftar di Server</div>
            <div className="sp-scan-banner-desc">
              Hasil pindai QR tidak menemukan pendaftaran Semester Pendek aktif untuk NIM{" "}
              <strong>{searchNim || "-"}</strong>. Pendaftaran mungkin belum dilakukan atau telah dibatalkan admin.
            </div>
          </div>
        )}

        <div className="card" style={{ textAlign: "center", padding: "2rem 1.75rem" }}>
          <Image
            src="/logo-instiper.png"
            alt="Logo INSTIPER"
            width={56}
            height={56}
            priority
            style={{ objectFit: "contain", display: "block", margin: "0 auto 1rem" }}
          />
          <h2 style={{ fontSize: "1.2rem", fontWeight: 800, margin: "0 0 0.4rem", color: "var(--text-main)" }}>
            Cek Bukti Pendaftaran SP
          </h2>
          <p style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginBottom: "1.25rem" }}>
            Masukkan NIM Anda untuk melihat atau mencetak PDF bukti pendaftaran SP.
          </p>

          {errorMessage && (
            <div className="alert alert-danger" style={{ textAlign: "left", marginBottom: "1rem" }}>
              <span>{errorMessage}</span>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (searchNim.trim()) void fetchBukti(searchNim.trim());
            }}
            style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}
          >
            <input
              type="text"
              className="input input-lg"
              placeholder="Contoh: 230102001"
              value={searchNim}
              onChange={(e) => setSearchNim(e.target.value)}
              style={{ textAlign: "center", fontWeight: 700 }}
            />
            <button type="submit" className="btn btn-primary" disabled={!searchNim.trim()}>
              Cari Bukti SP
            </button>
            <button type="button" className="btn btn-secondary" onClick={handleBackToHomepage}>
              Kembali ke Beranda
            </button>
          </form>
        </div>
      </div>
    );
  }

  const { mahasiswa, pendaftaran } = data;
  const waktuDaftarWib = formatWaktuDaftarWib(pendaftaran.waktu_daftar);
  const qrLink =
    qrUrl ||
    `${typeof window !== "undefined" ? window.location.origin : ""}/sp/bukti?nim=${encodeURIComponent(mahasiswa.nim)}&scan=1`;
  const tanggalCetak = new Date().toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const statusColor = pendaftaran.sudah_bayar
    ? { border: "#16a34a", color: "#166534", bg: "#f0fdf4", label: "STATUS: SUDAH BAYAR" }
    : { border: "#d97706", color: "#b45309", bg: "#fffbeb", label: "STATUS: BELUM BAYAR" };

  return (
    <div className="container sp-bukti-page">
      {/* Banner Hasil Verifikasi Real-Time saat QR Dipindai Kamera/Petugas */}
      {isScanMode && (
        <div
          className={`no-print sp-scan-banner ${
            pendaftaran.sudah_bayar ? "sp-scan-banner-paid" : "sp-scan-banner-unpaid"
          }`}
        >
          <div className="sp-scan-banner-title">
            {pendaftaran.sudah_bayar
              ? "Dokumen SP Terverifikasi Asli & Lunas"
              : "Dokumen SP Terdaftar (Pembayaran Belum Diverifikasi)"}
          </div>
          <div className="sp-scan-banner-desc">
            Data resmi server FAPERTA INSTIPER untuk <strong>{mahasiswa.nama}</strong> ({mahasiswa.nim}) •{" "}
            <strong>{pendaftaran.total_sks} SKS</strong> (
            {pendaftaran.sudah_bayar && pendaftaran.paid_at
              ? `Lunas: ${formatWaktuDaftarWib(pendaftaran.paid_at)}`
              : "Status di sistem admin masih Belum Bayar"}
            ).
          </div>
        </div>
      )}

      {/* Ringkasan Khusus Layar HP (Tanpa Barcode di Layar; Tombol Tepat di Bawah Total Beban SKS) */}
      <div className="card mobile-screen-summary sp-bukti-mobile-card">
        <div className="sp-bukti-mobile-head">
          <Image src="/logo-instiper.png" alt="Logo INSTIPER" width={50} height={46} priority />
          <div className="sp-bukti-faculty">Fakultas Pertanian • INSTIPER Yogyakarta</div>
          <h2 className="sp-bukti-mobile-title">Bukti Pendaftaran SP</h2>
          <span
            className="sp-bukti-status-badge"
            style={{
              borderColor: statusColor.border,
              color: statusColor.color,
              backgroundColor: statusColor.bg,
            }}
          >
            {statusColor.label}
          </span>
        </div>

        <div className="sp-bukti-info-grid">
          <div className="sp-bukti-info-row">
            <span className="sp-bukti-info-label">NIM</span>
            <strong>{mahasiswa.nim}</strong>
          </div>
          <div className="sp-bukti-info-row">
            <span className="sp-bukti-info-label">Nama</span>
            <strong>{mahasiswa.nama}</strong>
          </div>
          <div className="sp-bukti-info-row">
            <span className="sp-bukti-info-label">Kelas</span>
            <strong>{mahasiswa.kelas || "-"}</strong>
          </div>
          <div className="sp-bukti-info-row">
            <span className="sp-bukti-info-label">Waktu Daftar</span>
            <span suppressHydrationWarning>{waktuDaftarWib}</span>
          </div>
          <div className="sp-bukti-info-row">
            <span className="sp-bukti-info-label">Total Beban</span>
            <strong>{pendaftaran.total_sks} SKS</strong>
          </div>
          {pendaftaran.sudah_bayar && pendaftaran.paid_at && (
            <div className="sp-bukti-info-row">
              <span className="sp-bukti-info-label">Terverifikasi</span>
              <span>{formatWaktuDaftarWib(pendaftaran.paid_at)}</span>
            </div>
          )}
        </div>

        <SpBuktiActionButtons
          onPrint={() => window.print()}
          onBackHome={handleBackToHomepage}
          onRefresh={() => void fetchBukti(mahasiswa.nim)}
        />

        <div className="sp-bukti-mobile-courses">
          <div className="sp-bukti-mobile-section-title">
            Rincian Mata Kuliah &amp; SKS Diambil ({pendaftaran.pilihan.length})
          </div>
          {pendaftaran.pilihan.map((item, idx) => (
            <div key={item.id} className="sp-bukti-course-item">
              <div className="sp-bukti-course-top">
                <span className="sp-bukti-course-name">
                  {idx + 1}. {item.nama}
                </span>
                <span className="sp-bukti-course-sks">{item.sks} SKS</span>
              </div>
              <div className="sp-bukti-course-meta">
                {item.kode_mk ? <span>{item.kode_mk} • </span> : null}
                <span>Kelas {item.kelas}</span>
              </div>
              <div className="sp-bukti-course-sched">
                Jadwal: {formatJadwalText(item.jadwal)}
              </div>
            </div>
          ))}
          <div className="sp-bukti-total-row">
            <span>TOTAL SKS</span>
            <strong>{pendaftaran.total_sks} SKS</strong>
          </div>
        </div>

        {!pendaftaran.sudah_bayar && (
          <div className="sp-bukti-pay-note" style={{ marginBottom: 0 }}>
            <strong>Catatan:</strong> Selesaikan pembayaran SP sesuai total SKS agar status berubah menjadi Sudah Bayar.
          </div>
        )}
      </div>

      {/* Lembar Formal A4 (Layar Desktop & Cetak PDF dari HP maupun Desktop) */}
      <div className="card desktop-formal-preview print-formal-sheet sp-bukti-sheet">
        <div className="sp-bukti-kop">
          <Image src="/logo-instiper.png" alt="Logo INSTIPER" width={60} height={60} priority />
          <div className="sp-bukti-kop-text">
            <div className="sp-bukti-faculty">
              Fakultas Pertanian • Institut Pertanian Stiper Yogyakarta
            </div>
            <h1 className="sp-bukti-title">BUKTI PENDAFTARAN SEMESTER PENDEK (SP)</h1>
          </div>
          <div
            className="sp-bukti-status-badge"
            style={{
              borderColor: statusColor.border,
              color: statusColor.color,
              backgroundColor: statusColor.bg,
            }}
          >
            {statusColor.label}
          </div>
        </div>

        <div className="sp-bukti-info-grid student-info-grid">
          <div className="sp-bukti-info-row">
            <span className="sp-bukti-info-label">NIM:</span>
            <strong>{mahasiswa.nim}</strong>
          </div>
          <div className="sp-bukti-info-row">
            <span className="sp-bukti-info-label">Kelas:</span>
            <strong>{mahasiswa.kelas || "-"}</strong>
          </div>
          <div className="sp-bukti-info-row">
            <span className="sp-bukti-info-label">Nama:</span>
            <strong>{mahasiswa.nama}</strong>
          </div>
          <div className="sp-bukti-info-row">
            <span className="sp-bukti-info-label">Waktu Daftar:</span>
            <span suppressHydrationWarning>{waktuDaftarWib}</span>
          </div>
          <div className="sp-bukti-info-row">
            <span className="sp-bukti-info-label">Total Beban:</span>
            <strong>{pendaftaran.total_sks} SKS</strong>
          </div>
          {pendaftaran.sudah_bayar && pendaftaran.paid_at && (
            <div className="sp-bukti-info-row">
              <span className="sp-bukti-info-label">Terverifikasi:</span>
              <span>{formatWaktuDaftarWib(pendaftaran.paid_at)}</span>
            </div>
          )}
        </div>

        <SpBuktiActionButtons
          onPrint={() => window.print()}
          onBackHome={handleBackToHomepage}
          onRefresh={() => void fetchBukti(mahasiswa.nim)}
        />

        <div className="sp-bukti-table-wrap">
          <table className="sp-bukti-table">
            <thead>
              <tr>
                <th style={{ width: 32, textAlign: "center" }}>No</th>
                <th style={{ whiteSpace: "nowrap" }}>Kode MK</th>
                <th>Mata Kuliah</th>
                <th style={{ textAlign: "center", whiteSpace: "nowrap" }}>Kelas</th>
                <th style={{ textAlign: "center", whiteSpace: "nowrap" }}>SKS</th>
                <th style={{ whiteSpace: "nowrap" }}>Jadwal &amp; Ruang</th>
              </tr>
            </thead>
            <tbody>
              {pendaftaran.pilihan.map((item, idx) => (
                <tr key={item.id}>
                  <td style={{ textAlign: "center" }}>{idx + 1}</td>
                  <td style={{ fontFamily: "var(--font-mono)", whiteSpace: "nowrap" }}>
                    {item.kode_mk || "-"}
                  </td>
                  <td style={{ fontWeight: 700 }}>{item.nama}</td>
                  <td style={{ textAlign: "center", fontWeight: 700, whiteSpace: "nowrap" }}>
                    {item.kelas}
                  </td>
                  <td style={{ textAlign: "center", fontWeight: 700 }}>{item.sks}</td>
                  <td>{formatJadwalText(item.jadwal)}</td>
                </tr>
              ))}
              <tr className="sp-bukti-table-total">
                <td colSpan={4} style={{ textAlign: "right" }}>
                  TOTAL SKS DIAMBIL
                </td>
                <td style={{ textAlign: "center" }}>{pendaftaran.total_sks}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>

        {!pendaftaran.sudah_bayar && (
          <div className="sp-bukti-pay-note">
            <strong>Catatan Pembayaran:</strong> Silakan selesaikan pembayaran biaya Semester Pendek sesuai total SKS di atas agar status kepesertaan Anda ditandai lunas oleh admin dan masuk daftar resmi peserta SP.
          </div>
        )}

        {/* Barcode / QR Code & Tanda Tangan HANYA tampil saat Cetak / Simpan PDF */}
        <div className="sp-bukti-footer sp-print-only-footer">
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <div className="sp-bukti-qr-box">
              <QrCode value={qrLink} size={118} />
            </div>
            <span style={{ fontSize: "0.66rem", color: "#475569", marginTop: 4, fontWeight: 600 }}>
              Pindai QR untuk verifikasi SP
            </span>
          </div>

          <div style={{ width: 220, fontSize: "0.82rem" }}>
            <p style={{ margin: 0 }}>Yogyakarta, {tanggalCetak}</p>
            <p style={{ margin: "2px 0 0" }}>Mahasiswa Bersangkutan,</p>
            <div style={{ height: 55 }} />
            <p style={{ margin: 0 }}>
              <strong>( {mahasiswa.nama} )</strong>
            </p>
            <p style={{ fontSize: "0.74rem", margin: "2px 0 0" }}>NIM. {mahasiswa.nim}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
