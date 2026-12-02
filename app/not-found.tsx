import Link from "next/link";
import Image from "next/image";

export default function NotFound() {
  return (
    <div className="container" style={{ maxWidth: 480, marginTop: "3.5rem", padding: "0 1rem" }}>
      <div
        className="card"
        style={{
          textAlign: "center",
          padding: "2.25rem 1.75rem",
          borderRadius: "var(--radius-xl)",
        }}
      >
        <div style={{ marginBottom: "1rem" }}>
          <Image
            src="/logo-instiper.png"
            alt="Logo INSTIPER"
            width={64}
            height={58}
            style={{ objectFit: "contain", display: "block", margin: "0 auto" }}
          />
        </div>

        <span
          style={{
            display: "inline-block",
            fontSize: "0.75rem",
            fontWeight: 800,
            padding: "3px 10px",
            borderRadius: "var(--radius-full)",
            backgroundColor: "var(--warning-light)",
            color: "var(--warning)",
            border: "1px solid var(--warning-border)",
            marginBottom: "0.75rem",
          }}
        >
          Halaman Tidak Ditemukan (404)
        </span>

        <h1 style={{ fontSize: "1.25rem", fontWeight: 800, margin: "0 0 0.5rem", color: "var(--text-main)" }}>
          Tautan Tidak Tersedia
        </h1>
        <p style={{ fontSize: "0.875rem", color: "var(--text-muted)", lineHeight: 1.55, marginBottom: "1.5rem" }}>
          Alamat halaman yang Anda buka tidak ditemukan atau sudah berpindah. Data antrian serta pendaftaran Anda tetap
          aman di sistem.
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <Link href="/" className="btn btn-primary btn-block">
            Kembali ke Portal Pemilihan
          </Link>
          <Link href="/bukti" className="btn btn-secondary btn-block">
            Cek Bukti Pendaftaran
          </Link>
        </div>
      </div>
    </div>
  );
}
