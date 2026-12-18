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

export default function SpBuktiPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<SpBuktiResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showLookupInput, setShowLookupInput] = useState(false);
  const [searchNim, setSearchNim] = useState("");
  const [qrUrl, setQrUrl] = useState("");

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
      <div className="container" style={{ maxWidth: 480, marginTop: "3.5rem", padding: "0 1rem" }}>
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
            Cek Bukti Pendaftaran Semester Pendek
          </h2>
          <p style={{ fontSize: "0.84rem", color: "var(--text-muted)", marginBottom: "1.25rem" }}>
            Masukkan NIM Anda untuk melihat atau mencetak tanda bukti pemilihan Semester Pendek.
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
            <button type="button" className="btn btn-secondary" onClick={() => router.push("/sp")}>
              Kembali ke Portal SP
            </button>
          </form>
        </div>
      </div>
    );
  }

  const { mahasiswa, pendaftaran } = data;
  const waktuDaftarWib = formatWaktuDaftarWib(pendaftaran.waktu_daftar);

  return (
    <div className="container" style={{ maxWidth: 820, paddingBottom: "3rem" }}>
      <div
        className="no-print"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.75rem",
          marginBottom: "1rem",
        }}
      >
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button type="button" className="btn btn-secondary" onClick={() => router.push("/sp")}>
            Kembali ke Portal SP
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => void fetchBukti(mahasiswa.nim)}>
            Muat Ulang Data
          </button>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => window.print()} style={{ fontWeight: 700 }}>
          Cetak / Simpan PDF
        </button>
      </div>

      <div
        className="card print-container"
        style={{
          padding: "1.75rem 2rem",
          backgroundColor: "#ffffff",
          border: "1px solid #cbd5e1",
        }}
      >
        {/* Kop Surat Resmi */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "1rem",
            borderBottom: "2.5px solid #0f172a",
            paddingBottom: "0.85rem",
            marginBottom: "1rem",
          }}
        >
          <Image src="/logo-instiper.png" alt="Logo INSTIPER" width={62} height={62} priority />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "#15803d", textTransform: "uppercase" }}>
              Fakultas Pertanian • Institut Pertanian Stiper Yogyakarta
            </div>
            <h1 style={{ fontSize: "1.2rem", fontWeight: 800, margin: "0.15rem 0 0", color: "#0f172a" }}>
              BUKTI PENDAFTARAN SEMESTER PENDEK (SP)
            </h1>
          </div>
          <div
            style={{
              padding: "5px 12px",
              borderRadius: 6,
              fontSize: "0.75rem",
              fontWeight: 800,
              border: `1.5px solid ${pendaftaran.sudah_bayar ? "#16a34a" : "#d97706"}`,
              color: pendaftaran.sudah_bayar ? "#166534" : "#b45309",
              backgroundColor: pendaftaran.sudah_bayar ? "#f0fdf4" : "#fffbeb",
              whiteSpace: "nowrap",
            }}
          >
            {pendaftaran.sudah_bayar ? "STATUS: SUDAH BAYAR" : "STATUS: BELUM BAYAR"}
          </div>
        </div>

        {/* Info Mahasiswa */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "0.45rem 1.25rem",
            fontSize: "0.85rem",
            marginBottom: "1rem",
          }}
        >
          <div>
            <span style={{ color: "#64748b", display: "inline-block", width: 115 }}>NIM:</span>
            <strong>{mahasiswa.nim}</strong>
          </div>
          <div>
            <span style={{ color: "#64748b", display: "inline-block", width: 115 }}>Kelas:</span>
            <strong>{mahasiswa.kelas || "-"}</strong>
          </div>
          <div>
            <span style={{ color: "#64748b", display: "inline-block", width: 115 }}>Nama:</span>
            <strong>{mahasiswa.nama}</strong>
          </div>
          <div>
            <span style={{ color: "#64748b", display: "inline-block", width: 115 }}>Waktu Daftar:</span>
            <span suppressHydrationWarning>{waktuDaftarWib}</span>
          </div>
          <div>
            <span style={{ color: "#64748b", display: "inline-block", width: 115 }}>Total Beban:</span>
            <strong>{pendaftaran.total_sks} SKS</strong>
          </div>
          {pendaftaran.sudah_bayar && pendaftaran.paid_at && (
            <div>
              <span style={{ color: "#64748b", display: "inline-block", width: 115 }}>Terverifikasi:</span>
              <span>{formatWaktuDaftarWib(pendaftaran.paid_at)}</span>
            </div>
          )}
        </div>

        {/* Tabel Matkul */}
        <div style={{ marginBottom: "1rem", overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem", textAlign: "left" }}>
            <thead>
              <tr style={{ backgroundColor: "#f1f5f9", borderBottom: "1.5px solid #cbd5e1" }}>
                <th style={{ padding: "7px 8px", width: 32, textAlign: "center" }}>No</th>
                <th style={{ padding: "7px 8px", whiteSpace: "nowrap" }}>Kode MK</th>
                <th style={{ padding: "7px 8px" }}>Mata Kuliah</th>
                <th style={{ padding: "7px 10px", textAlign: "center", whiteSpace: "nowrap" }}>Kelas</th>
                <th style={{ padding: "7px 8px", textAlign: "center", whiteSpace: "nowrap" }}>SKS</th>
                <th style={{ padding: "7px 8px", whiteSpace: "nowrap" }}>Jadwal &amp; Ruang</th>
              </tr>
            </thead>
            <tbody>
              {pendaftaran.pilihan.map((item, idx) => (
                <tr key={item.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                  <td style={{ padding: "6px 8px", textAlign: "center" }}>{idx + 1}</td>
                  <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)", whiteSpace: "nowrap" }}>
                    {item.kode_mk || "-"}
                  </td>
                  <td style={{ padding: "6px 8px", fontWeight: 700 }}>{item.nama}</td>
                  <td style={{ padding: "6px 10px", textAlign: "center", fontWeight: 700, whiteSpace: "nowrap" }}>
                    {item.kelas}
                  </td>
                  <td style={{ padding: "6px 8px", textAlign: "center", fontWeight: 700 }}>{item.sks}</td>
                  <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>
                    {item.jadwal && item.jadwal.length > 0
                      ? item.jadwal
                          .map(
                            (j) =>
                              `${j.hari}, ${formatJam(j.jam_mulai)}-${formatJam(j.jam_selesai)}${j.ruang ? ` (${j.ruang})` : ""}`
                          )
                          .join("; ")
                      : "-"}
                  </td>
                </tr>
              ))}
              <tr style={{ backgroundColor: "#f8fafc", borderTop: "1.5px solid #94a3b8", fontWeight: 800 }}>
                <td colSpan={4} style={{ padding: "7px 10px", textAlign: "right" }}>
                  TOTAL SKS DIAMBIL
                </td>
                <td style={{ padding: "7px 8px", textAlign: "center" }}>{pendaftaran.total_sks}</td>
                <td style={{ padding: "7px 8px" }} />
              </tr>
            </tbody>
          </table>
        </div>

        {/* Catatan Pembayaran */}
        {!pendaftaran.sudah_bayar && (
          <div
            style={{
              padding: "0.65rem 0.85rem",
              borderRadius: 6,
              backgroundColor: "#fffbeb",
              border: "1px solid #fcd34d",
              fontSize: "0.78rem",
              color: "#78350f",
              marginBottom: "1rem",
            }}
          >
            <strong>Catatan Pembayaran:</strong> Silakan selesaikan pembayaran biaya Semester Pendek sesuai total SKS di atas agar status kepesertaan Anda ditandai lunas oleh admin dan masuk daftar resmi peserta SP.
          </div>
        )}

        {/* QR Code + Tanda Tangan */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            gap: "1rem",
            marginTop: "1rem",
            pageBreakInside: "avoid",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <div style={{ padding: 4, border: "1px solid #cbd5e1", borderRadius: 4, backgroundColor: "#ffffff" }}>
              <QrCode
                value={
                  qrUrl ||
                  `${typeof window !== "undefined" ? window.location.origin : ""}/sp/bukti?nim=${encodeURIComponent(mahasiswa.nim)}&scan=1`
                }
                size={105}
              />
            </div>
            <span style={{ fontSize: "0.65rem", color: "#64748b", marginTop: 4 }}>Pindai untuk cek status SP</span>
          </div>

          <div style={{ width: 220, fontSize: "0.82rem" }}>
            <p style={{ margin: 0 }}>
              Yogyakarta, {new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}
            </p>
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
