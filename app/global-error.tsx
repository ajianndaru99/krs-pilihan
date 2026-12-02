"use client";

export default function GlobalError({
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
    <html lang="id">
      <body
        style={{
          margin: 0,
          fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
          backgroundColor: "#f8fafc",
          color: "#0f172a",
          display: "flex",
          minHeight: "100vh",
          alignItems: "center",
          justifyContent: "center",
          padding: "1rem",
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: 440,
            backgroundColor: "#ffffff",
            border: "1px solid #cbd5e1",
            borderRadius: "16px",
            padding: "2rem 1.5rem",
            textAlign: "center",
            boxShadow: "0 10px 25px rgba(15, 23, 42, 0.08)",
          }}
        >
          <h1 style={{ fontSize: "1.2rem", fontWeight: 800, margin: "0 0 0.5rem" }}>
            Portal Mengalami Gangguan Sementara
          </h1>
          <p style={{ fontSize: "0.875rem", color: "#475569", lineHeight: 1.55, margin: "0 0 1.25rem" }}>
            Server atau koneksi internet Anda sedang sibuk. Silakan muat ulang halaman untuk melanjutkan.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
            <button
              type="button"
              onClick={handleRetry}
              style={{
                backgroundColor: "#0d8a63",
                color: "#ffffff",
                border: "none",
                borderRadius: "10px",
                padding: "0.8rem 1rem",
                fontWeight: 700,
                fontSize: "0.9rem",
                cursor: "pointer",
              }}
            >
              Muat Ulang Halaman
            </button>
            <a
              href="/"
              style={{
                display: "block",
                backgroundColor: "#f1f5f9",
                color: "#0f172a",
                textDecoration: "none",
                borderRadius: "10px",
                padding: "0.75rem 1rem",
                fontWeight: 600,
                fontSize: "0.875rem",
              }}
            >
              Kembali ke Halaman Utama
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
