"use client";

import { useState, useMemo } from "react";
import { getCourseBaseName } from "@/components/student/OfferingSelector";
import type { SpOffering } from "@/lib/sp-types";

interface SpOfferingSelectorProps {
  offerings: SpOffering[];
  selectedIds: number[];
  minSks: number;
  maxSks: number;
  isSubmitting: boolean;
  isRefreshingQuota?: boolean;
  hasPendingUsulan?: boolean;
  approvedCourseNames?: string[];
  onToggleOffering: (offering: SpOffering) => void;
  onSubmitSelection: () => void;
  onResetAll: () => void;
  onBack: () => void;
  onRequestUsulan: (prefill: string) => void;
  onRefreshQuota: () => void;
}

function formatJam(jam: string): string {
  if (!jam) return "";
  const parts = jam.split(":");
  return parts.length >= 2 ? `${parts[0]}:${parts[1]}` : jam;
}

export function SpOfferingSelector({
  offerings,
  selectedIds,
  minSks,
  maxSks,
  isSubmitting,
  isRefreshingQuota = false,
  hasPendingUsulan = false,
  approvedCourseNames = [],
  onToggleOffering,
  onSubmitSelection,
  onResetAll,
  onBack,
  onRequestUsulan,
  onRefreshQuota,
}: SpOfferingSelectorProps) {
  const [search, setSearch] = useState("");

  const approvedBaseSet = useMemo(
    () => new Set(approvedCourseNames.map((n) => getCourseBaseName(n))),
    [approvedCourseNames]
  );

  const selectedItems = useMemo(
    () => offerings.filter((o) => selectedIds.includes(o.id)),
    [offerings, selectedIds]
  );

  const totalSks = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.sks, 0),
    [selectedItems]
  );

  const selectedBaseNames = useMemo(
    () => new Set(selectedItems.map((o) => getCourseBaseName(o.nama))),
    [selectedItems]
  );

  const filteredOfferings = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return offerings;
    return offerings.filter(
      (o) =>
        o.nama.toLowerCase().includes(q) ||
        o.kode_mk.toLowerCase().includes(q) ||
        o.kelas.toLowerCase().includes(q)
    );
  }, [offerings, search]);

  const remainingSks = Math.max(0, maxSks - totalSks);
  const progressPct = Math.min(100, Math.round((totalSks / Math.max(1, maxSks)) * 100));
  const isReadyToSubmit =
    !hasPendingUsulan && totalSks >= minSks && totalSks <= maxSks && selectedIds.length > 0;
  const trimmedSearch = search.trim();

  return (
    <div className="has-mobile-bottom-bar" style={{ maxWidth: 960, margin: "0 auto 2.5rem" }}>
      {/* Peringatan ringkas: hanya sekali pengisian */}
      <div
        role="alert"
        style={{
          padding: "0.7rem 0.95rem",
          borderRadius: "var(--radius-md)",
          backgroundColor: "#fffbeb",
          border: "1.5px solid #f59e0b",
          color: "#78350f",
          marginBottom: "0.85rem",
          lineHeight: 1.4,
          fontSize: "0.82rem",
        }}
      >
        <strong>Penting: Pengisian hanya 1 kali.</strong> Pilih semua matkul sekaligus ({minSks}–{maxSks} SKS) sebelum klik Simpan.
      </div>

      {/* Ringkasan SKS Berjalan */}
      <div
        className="card"
        style={{
          padding: "1.1rem 1.25rem",
          marginBottom: "1rem",
          position: "sticky",
          top: "0.5rem",
          zIndex: 20,
          backgroundColor: "#ffffff",
          border: "1px solid var(--border-color)",
          boxShadow: "var(--shadow-card)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
            marginBottom: "0.6rem",
          }}
        >
          <div>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-muted)" }}>
              TOTAL BEBAN SKS DIPILIH ({selectedItems.length} Mata Kuliah)
            </div>
            <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "var(--text-main)" }}>
              {totalSks} / {maxSks} SKS{" "}
              <span style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-muted)" }}>
                (Sisa jatah: {remainingSks} SKS)
              </span>
            </div>
          </div>

          <div className="sp-desktop-only" style={{ gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-secondary" onClick={onBack} disabled={isSubmitting}>
              Ganti NIM
            </button>
            {selectedIds.length > 0 && (
              <button type="button" className="btn btn-secondary" onClick={onResetAll} disabled={isSubmitting}>
                Reset Pilihan
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={onSubmitSelection}
              disabled={!isReadyToSubmit || isSubmitting}
              style={{ fontWeight: 700 }}
            >
              {isSubmitting ? "Menyimpan..." : `Simpan Sekaligus (${totalSks} SKS)`}
            </button>
          </div>
        </div>

        <div
          style={{
            width: "100%",
            height: 8,
            borderRadius: "var(--radius-full)",
            backgroundColor: "#e2e8f0",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: `${progressPct}%`,
              height: "100%",
              backgroundColor: totalSks === maxSks ? "#16a34a" : "var(--primary)",
              transition: "width 0.2s ease",
            }}
          />
        </div>
      </div>

      {/* Pencarian & Aksi Cepat */}
      <div style={{ marginBottom: "1rem" }}>
        <input
          type="text"
          className="form-control"
          placeholder="Cari nama mata kuliah, kode MK, atau kelas..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="sp-search-actions">
          <button
            type="button"
            className="btn btn-sm sp-usulan-btn"
            onClick={() => onRequestUsulan(trimmedSearch)}
            disabled={isSubmitting}
          >
            + Usulkan Matkul
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm sp-refresh-btn"
            onClick={onRefreshQuota}
            disabled={isRefreshingQuota || isSubmitting}
          >
            {isRefreshingQuota ? "Memuat..." : "Refresh"}
          </button>
        </div>
      </div>

      {/* Daftar Matkul SP */}
      {filteredOfferings.length === 0 ? (
        <div
          className="card"
          style={{
            padding: "1.75rem 1.25rem",
            textAlign: "center",
            border: "1.5px dashed #93c5fd",
            backgroundColor: "#eff6ff",
          }}
        >
          <div style={{ fontWeight: 700, color: "#1e3a8a", marginBottom: "0.35rem" }}>
            {trimmedSearch
              ? `Mata kuliah "${trimmedSearch}" tidak ditemukan di daftar SP.`
              : "Belum ada mata kuliah Semester Pendek yang dibuka."}
          </div>
          <p style={{ fontSize: "0.82rem", color: "#1e40af", margin: "0 0 1rem" }}>
            Anda dapat mengusulkan mata kuliah tersebut agar ditinjau oleh admin.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onRequestUsulan(trimmedSearch)}
            style={{ fontWeight: 700 }}
          >
            {trimmedSearch ? `Usulkan "${trimmedSearch}" ke Admin` : "Usulkan Mata Kuliah ke Admin"}
          </button>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
            gap: "0.85rem",
          }}
        >
          {filteredOfferings.map((off) => {
            const isSelected = selectedIds.includes(off.id);
            const isFull = off.sisa <= 0;
            const isDupCourse = !isSelected && selectedBaseNames.has(getCourseBaseName(off.nama));
            const exceedsSks = !isSelected && totalSks + off.sks > maxSks;
            const isDisabled = !isSelected && (isFull || isDupCourse || exceedsSks);
            const isApprovedProposal = approvedBaseSet.has(getCourseBaseName(off.nama));

            return (
              <div
                key={off.id}
                onClick={() => {
                  if (!isDisabled && !isSubmitting) onToggleOffering(off);
                }}
                style={{
                  padding: "1rem",
                  borderRadius: "var(--radius-lg)",
                  border: isSelected
                    ? "2px solid var(--primary)"
                    : "1px solid var(--border-color)",
                  backgroundColor: isSelected ? "#f0fdf4" : isDisabled ? "#f8fafc" : "#ffffff",
                  opacity: isDisabled && !isSelected ? 0.68 : 1,
                  cursor: isDisabled ? "not-allowed" : "pointer",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: "0.75rem",
                }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem" }}>
                    <span
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 800,
                        padding: "2px 8px",
                        borderRadius: "var(--radius-full)",
                        backgroundColor: "#dbeafe",
                        color: "#1e40af",
                      }}
                    >
                      {off.sks} SKS • Kelas {off.kelas}
                    </span>
                    <span
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        color: isFull ? "#b91c1c" : "#15803d",
                      }}
                    >
                      {isFull ? "Penuh" : `Sisa ${off.sisa}/${off.kuota}`}
                    </span>
                  </div>

                  <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "var(--text-main)", marginTop: "0.5rem" }}>
                    {off.nama}
                  </div>
                  {isApprovedProposal && (
                    <div style={{ marginTop: "0.2rem" }}>
                      <span
                        style={{
                          fontSize: "0.68rem",
                          fontWeight: 800,
                          padding: "1px 7px",
                          borderRadius: "var(--radius-full)",
                          backgroundColor: "#dcfce7",
                          color: "#166534",
                          border: "1px solid #86efac",
                        }}
                      >
                        Usulan Anda (Disetujui Admin)
                      </span>
                    </div>
                  )}
                  {off.kode_mk && (
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                      Kode: {off.kode_mk}
                    </div>
                  )}

                  <div style={{ marginTop: "0.5rem", fontSize: "0.78rem", color: "var(--text-body)", lineHeight: 1.45 }}>
                    {off.jadwal && off.jadwal.length > 0
                      ? off.jadwal.map((j, idx) => (
                          <div key={idx}>
                            {j.hari}, {formatJam(j.jam_mulai)}-{formatJam(j.jam_selesai)}
                            {j.ruang ? ` (${j.ruang})` : ""}
                          </div>
                        ))
                      : "Jadwal menyusul"}
                  </div>
                </div>

                <div>
                  {isSelected ? (
                    <div style={{ fontSize: "0.8rem", fontWeight: 800, color: "#15803d" }}>
                      Terpilih (Klik untuk batalkan)
                    </div>
                  ) : isFull ? (
                    <div style={{ fontSize: "0.76rem", fontWeight: 700, color: "#b91c1c" }}>Kuota penuh</div>
                  ) : isDupCourse ? (
                    <div style={{ fontSize: "0.76rem", fontWeight: 700, color: "#b45309" }}>
                      Kelas lain matkul ini sudah dipilih
                    </div>
                  ) : exceedsSks ? (
                    <div style={{ fontSize: "0.76rem", fontWeight: 700, color: "#b45309" }}>
                      Melebihi sisa batas {maxSks} SKS
                    </div>
                  ) : (
                    <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--primary)" }}>
                      Klik untuk memilih (+{off.sks} SKS)
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Bar Simpan Tetap Khusus Layar HP */}
      <div className="sp-mobile-submit-bar">
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "var(--text-muted)" }}>
            {selectedItems.length} Matkul
          </div>
          <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "var(--text-main)", whiteSpace: "nowrap" }}>
            {totalSks} / {maxSks} SKS
          </div>
        </div>
        <div style={{ display: "flex", gap: "0.4rem", flexShrink: 0 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onBack}
            disabled={isSubmitting}
          >
            Keluar
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onSubmitSelection}
            disabled={!isReadyToSubmit || isSubmitting}
            style={{ fontWeight: 700 }}
          >
            {isSubmitting ? "Menyimpan..." : "Simpan Sekaligus"}
          </button>
        </div>
      </div>
    </div>
  );
}
