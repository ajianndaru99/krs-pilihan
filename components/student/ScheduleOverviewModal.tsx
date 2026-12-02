"use client";

import { useEffect, useState } from "react";
import { callRpcResilient, formatFriendlySystemError } from "@/lib/rpc-resilient";
import { Offering } from "@/lib/types";

interface ScheduleOverviewModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ScheduleOverviewModal({ isOpen, onClose }: ScheduleOverviewModalProps) {
  const [offerings, setOfferings] = useState<Offering[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [selectedClass, setSelectedClass] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (!isOpen) return;

    // Jika sudah ada data yang dimuat, jangan memanggil server lagi (hemat bandwidth & zero server load)
    if (offerings.length > 0) return;

    let isMounted = true;
    const fetchOfferings = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const { data, error } = await callRpcResilient<{ ok?: boolean; offerings?: Offering[]; error?: string }>(
          "jadwal_kuliah_publik",
          undefined,
          { maxRetries: 2, baseDelayMs: 600, timeoutMs: 10000 }
        );
        if (!isMounted) return;
        if (error) {
          setLoadError(formatFriendlySystemError(error, "Gagal memuat daftar mata kuliah & jadwal."));
          return;
        }
        if (data?.ok && Array.isArray(data.offerings)) {
          setOfferings(data.offerings);
        } else {
          setLoadError(data?.error || "Daftar mata kuliah & jadwal belum tersedia.");
        }
      } catch (err: unknown) {
        if (isMounted) {
          setLoadError(formatFriendlySystemError(err, "Gagal memuat daftar mata kuliah & jadwal."));
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    void fetchOfferings();

    return () => {
      isMounted = false;
    };
  }, [isOpen, offerings.length, reloadTick]);

  if (!isOpen) return null;

  const hasProyek = offerings.some((o) => o.jenis === "proyek");

  // Ambil daftar kelas persis dari data matkul yang diimpor (mis. BBN A, CENGKEH B, TEH E)
  const exactKelasList = Array.from(
    new Set(
      offerings
        .filter((o) => o.jenis !== "proyek")
        .map((o) => (o.kelas || "").trim())
        .filter((k) => k !== "" && k !== "-")
    )
  ).sort((a, b) => a.localeCompare(b, "id", { numeric: true }));

  // Jika kelas memakai kode + huruf paralel (mis. "BBN A".."BBN E"), ekstrak kelompok kodenya untuk tab ringkas
  const getClassGroup = (kelas: string) => {
    const trimmed = kelas.trim();
    const match = trimmed.match(/^(.+?)\s+[A-Z0-9]$/i);
    return match ? match[1].trim() : trimmed;
  };

  const classTabs = (() => {
    if (exactKelasList.length <= 10) {
      return exactKelasList.map((k) => ({
        id: `exact:${k}`,
        label: k.length <= 2 ? `Kelas ${k}` : k,
      }));
    }
    const groups = Array.from(new Set(exactKelasList.map(getClassGroup))).sort((a, b) =>
      a.localeCompare(b, "id", { numeric: true })
    );
    return groups.map((g) => ({
      id: `group:${g}`,
      label: g,
    }));
  })();

  const filteredOfferings = offerings.filter((item) => {
    // Filter kelas dinamis berdasarkan hasil impor
    if (selectedClass === "proyek") {
      if (item.jenis !== "proyek") return false;
    } else if (selectedClass.startsWith("exact:")) {
      const target = selectedClass.slice("exact:".length);
      if ((item.kelas || "").trim() !== target) return false;
    } else if (selectedClass.startsWith("group:")) {
      const targetGroup = selectedClass.slice("group:".length).toLowerCase();
      const itemGroup = getClassGroup(item.kelas || "").toLowerCase();
      if (item.jenis === "proyek" || itemGroup !== targetGroup) return false;
    }

    // Filter pencarian
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchName = item.nama.toLowerCase().includes(q);
      const matchKelas = item.kelas?.toLowerCase().includes(q);
      const matchSchedule = item.jadwal?.some(
        (j) =>
          j.hari.toLowerCase().includes(q) ||
          (j.ruang || "").toLowerCase().includes(q)
      );
      return matchName || matchKelas || Boolean(matchSchedule);
    }

    return true;
  });

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: "rgba(15, 23, 42, 0.7)",
        backdropFilter: "blur(3px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 99999,
        padding: "0.75rem",
        animation: "fadeIn 0.15s ease-out",
      }}
      onClick={onClose}
    >
      <div
        style={{
          backgroundColor: "#ffffff",
          borderRadius: "var(--radius-xl, 1rem)",
          width: "100%",
          maxWidth: "640px",
          maxHeight: "88vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.2)",
          overflow: "hidden",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: "1rem 1.25rem",
            borderBottom: "1px solid var(--border-color, #e2e8f0)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            backgroundColor: "#f8fafc",
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 800, color: "var(--text-main)" }}>
              📋 Daftar & Jadwal Mata Kuliah Pilihan
            </h3>
            <p style={{ margin: "2px 0 0 0", fontSize: "0.75rem", color: "var(--text-muted)" }}>
              Fakultas Pertanian INSTIPER Yogyakarta
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "none",
              border: "none",
              fontSize: "1.25rem",
              cursor: "pointer",
              color: "var(--text-muted)",
              lineHeight: 1,
              padding: "4px 8px",
              borderRadius: "4px",
            }}
            title="Tutup"
          >
            ✕
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div style={{ padding: "0.75rem 1.25rem 0.5rem", borderBottom: "1px solid #f1f5f9" }}>
          {/* Kolom Pencarian & Dropdown Kelas Impor */}
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
            <input
              type="text"
              placeholder="Cari mata kuliah, kelas, hari, atau ruang..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                flex: "1 1 200px",
                padding: "0.5rem 0.75rem",
                borderRadius: "var(--radius-md, 0.5rem)",
                border: "1px solid var(--border-color, #cbd5e1)",
                fontSize: "0.825rem",
              }}
            />
            {exactKelasList.length > 0 && (
              <select
                value={selectedClass.startsWith("exact:") ? selectedClass : "all"}
                onChange={(e) => setSelectedClass(e.target.value)}
                aria-label="Filter kelas pilihan"
                style={{
                  flex: "0 1 180px",
                  minWidth: 145,
                  padding: "0.5rem 0.65rem",
                  borderRadius: "var(--radius-md, 0.5rem)",
                  border: "1px solid var(--border-color, #cbd5e1)",
                  fontSize: "0.8rem",
                  backgroundColor: "#ffffff",
                  color: "var(--text-main)",
                }}
              >
                <option value="all">Semua Kelas ({exactKelasList.length})</option>
                {exactKelasList.map((k) => (
                  <option key={k} value={`exact:${k}`}>
                    {k}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Tab Filter Kelas Dinamis (mengikuti kelas hasil impor) */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.3rem",
              overflowX: "auto",
              WebkitOverflowScrolling: "touch",
              paddingBottom: "4px",
              scrollbarWidth: "none",
            }}
          >
            {[
              { id: "all", label: "Semua" },
              ...classTabs,
              ...(hasProyek ? [{ id: "proyek", label: "Proyek Terapan" }] : []),
            ].map((tab) => {
              const active = selectedClass === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedClass(tab.id)}
                  style={{
                    flexShrink: 0,
                    padding: "0.3rem 0.65rem",
                    borderRadius: "var(--radius-full, 9999px)",
                    fontSize: "0.725rem",
                    fontWeight: active ? 800 : 600,
                    backgroundColor: active ? "var(--primary)" : "#f1f5f9",
                    color: active ? "#ffffff" : "var(--text-main)",
                    border: "none",
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Daftar Mata Kuliah (Scrollable Body) */}
        <div
          style={{
            padding: "0.75rem 1.25rem",
            overflowY: "auto",
            flex: 1,
            display: "flex",
            flexDirection: "column",
            gap: "0.6rem",
          }}
        >
          {loading ? (
            <div style={{ textAlign: "center", padding: "2rem", color: "var(--text-muted)", fontSize: "0.85rem" }}>
              Memuat daftar mata kuliah &amp; jadwal...
            </div>
          ) : loadError && offerings.length === 0 ? (
            <div style={{ textAlign: "center", padding: "1.75rem 1rem" }}>
              <p style={{ color: "var(--danger)", fontSize: "0.85rem", fontWeight: 600, margin: "0 0 0.85rem" }}>
                {loadError}
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setReloadTick((n) => n + 1)}
                style={{ padding: "0.45rem 1rem", fontSize: "0.825rem" }}
              >
                Coba Muat Ulang
              </button>
            </div>
          ) : filteredOfferings.length === 0 ? (
            <div style={{ textAlign: "center", padding: "2rem", color: "var(--text-muted)", fontSize: "0.85rem" }}>
              Tidak ada mata kuliah yang cocok dengan filter.
            </div>
          ) : (
            filteredOfferings.map((item) => (
              <div
                key={item.id}
                style={{
                  padding: "0.75rem 0.9rem",
                  borderRadius: "var(--radius-lg, 0.75rem)",
                  border: "1px solid var(--border-color, #e2e8f0)",
                  backgroundColor: "#ffffff",
                  boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.35rem",
                }}
              >
                {/* Baris Atas: Badge Kelas & Kuota Ringkas Sejajar */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                  <span
                    style={{
                      fontSize: "0.7rem",
                      fontWeight: 800,
                      padding: "2px 8px",
                      borderRadius: "var(--radius-full, 9999px)",
                      backgroundColor: item.jenis === "proyek" ? "#fef3c7" : "var(--primary-light, #ecfdf5)",
                      color: item.jenis === "proyek" ? "#92400e" : "var(--primary)",
                      textTransform: "uppercase",
                      whiteSpace: "nowrap",
                      flexShrink: 0,
                    }}
                  >
                    {item.jenis === "proyek" ? "PROYEK" : `KELAS ${item.kelas || "-"}`}
                  </span>
                  <div
                    style={{
                      fontSize: "0.725rem",
                      fontWeight: 700,
                      color: "var(--primary)",
                      backgroundColor: "var(--primary-light, #ecfdf5)",
                      padding: "2px 8px",
                      borderRadius: "var(--radius-full, 9999px)",
                      whiteSpace: "nowrap",
                      flexShrink: 0,
                    }}
                  >
                    Kuota: {item.kuota} Mhs
                  </div>
                </div>

                {/* Nama Mata Kuliah Mandiri - Bebas Wrap Tanpa Mendesak Badge */}
                <strong style={{ fontSize: "0.9rem", color: "var(--text-main)", lineHeight: 1.35, marginTop: "2px" }}>
                  {item.nama}
                </strong>

                {/* Jadwal Kuliah */}
                {item.jadwal && item.jadwal.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginTop: "0.15rem" }}>
                    {item.jadwal.map((j, idx) => (
                      <span
                        key={idx}
                        style={{
                          fontSize: "0.725rem",
                          backgroundColor: "#f8fafc",
                          border: "1px solid #e2e8f0",
                          borderRadius: "4px",
                          padding: "2px 6px",
                          color: "var(--text-body)",
                        }}
                      >
                        📅 <strong>{j.hari}</strong>: {j.jam_mulai?.slice(0, 5)} - {j.jam_selesai?.slice(0, 5)} {j.ruang ? `(${j.ruang})` : ""}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Modal Footer */}
        <div
          style={{
            padding: "0.75rem 1.25rem",
            borderTop: "1px solid var(--border-color, #e2e8f0)",
            backgroundColor: "#f8fafc",
            textAlign: "right",
          }}
        >
          <button
            type="button"
            className="btn btn-primary"
            onClick={onClose}
            style={{ padding: "0.45rem 1.25rem", fontSize: "0.85rem", borderRadius: "var(--radius-md)" }}
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
