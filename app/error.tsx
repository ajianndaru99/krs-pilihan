"use client";

export default function ErrorPage({
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  const handleRetry = () => {
    if (retry) {
      retry();
      return;
    }
    if (reset) {
      reset();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  return (
    <div className="container" style={{ maxWidth: 480, marginTop: "3.5rem", padding: "0 1rem" }}>
      <div
        className="card"
        style={{
          textAlign: "center",
          padding: "2.25rem 1.75rem",
          borderRadius: "var(--radius-xl)",
          border: "1.5px solid var(--warning-border)",
        }}
      >
        <span
          style={{
            display: "inline-block",
            fontSize: "0.75rem",
            fontWeight: 800,
            padding: "3px 10px",
            borderRadius: "var(--radius-full)",
            backgroundColor: "var(--danger-light)",
            color: "var(--danger)",
            border: "1px solid var(--danger-border)",
            marginBottom: "0.75rem",
          }}
        >
          Gangguan Sementara
        </span>

        <h1 style={{ fontSize: "1.2rem", fontWeight: 800, margin: "0 0 0.5rem", color: "var(--text-main)" }}>
          Halaman Mengalami Kendala Memuat
        </h1>
        <p style={{ fontSize: "0.875rem", color: "var(--text-muted)", lineHeight: 1.55, marginBottom: "1.5rem" }}>
          Koneksi sempat terputus atau peramban mengalami kendala sementara. Antrian dan pilihan Anda yang sudah tersimpan
          di server tetap aman.
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <button type="button" className="btn btn-primary btn-block" onClick={handleRetry}>
            Coba Muat Ulang
          </button>
          <a href="/" className="btn btn-secondary btn-block">
            Kembali ke Halaman Utama
          </a>
        </div>
      </div>
    </div>
  );
}
