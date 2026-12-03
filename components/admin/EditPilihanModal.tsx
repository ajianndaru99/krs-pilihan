"use client";

import { useState, useEffect, useMemo } from "react";
import { Offering, PendaftarStudentItem } from "@/lib/types";
import { getCourseBaseName } from "@/components/student/OfferingSelector";

interface EditPilihanModalProps {
  isOpen: boolean;
  student: PendaftarStudentItem | null;
  offerings: Offering[];
  onClose: () => void;
  onSave: (
    nim: string,
    offeringIds: number[],
    allowOverQuota: boolean,
    resetEmailStatus: boolean
  ) => Promise<void>;
}

const MAX_PILIHAN = 4;

export function EditPilihanModal({
  isOpen,
  student,
  offerings,
  onClose,
  onSave,
}: EditPilihanModalProps) {
  const [draftIds, setDraftIds] = useState<number[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedAddId, setSelectedAddId] = useState<string>("");
  const [allowOverQuota, setAllowOverQuota] = useState(false);
  const [resetEmailStatus, setResetEmailStatus] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && student) {
      setDraftIds(student.pilihan.map((p) => p.id).filter((id) => id > 0));
      setSearchQuery("");
      setSelectedAddId("");
      setAllowOverQuota(false);
      setResetEmailStatus(Boolean(student.email && student.email !== "-"));
      setErrorMsg(null);
    }
  }, [isOpen, student]);

  const offeringsMap = useMemo(() => {
    const map = new Map<number, Offering>();
    for (const off of offerings) map.set(off.id, off);
    return map;
  }, [offerings]);

  const originalSet = useMemo(
    () => new Set(student?.pilihan.map((p) => p.id) ?? []),
    [student]
  );

  const selectedBaseSet = useMemo(() => {
    const set = new Set<string>();
    for (const id of draftIds) {
      const off = offeringsMap.get(id) ?? student?.pilihan.find((p) => p.id === id);
      if (off?.nama) set.add(getCourseBaseName(off.nama));
    }
    return set;
  }, [draftIds, offeringsMap, student]);

  const candidateOfferings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return offerings
      .filter((off) => !draftIds.includes(off.id))
      .filter((off) => {
        if (!q) return true;
        return (
          off.nama.toLowerCase().includes(q) ||
          (off.kelas || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const nameCmp = a.nama.localeCompare(b.nama, "id");
        if (nameCmp !== 0) return nameCmp;
        return (a.kelas || "").localeCompare(b.kelas || "", "id", { numeric: true });
      });
  }, [offerings, draftIds, searchQuery]);

  if (!isOpen || !student) return null;

  const removedCount = Array.from(originalSet).filter((id) => !draftIds.includes(id)).length;
  const addedCount = draftIds.filter((id) => !originalSet.has(id)).length;
  const hasChanges = removedCount > 0 || addedCount > 0;
  const hasEmail = Boolean(student.email && student.email !== "-");

  const handleRemove = (id: number) => {
    setErrorMsg(null);
    setDraftIds((prev) => prev.filter((item) => item !== id));
  };

  const handleAdd = () => {
    setErrorMsg(null);
    const addId = Number(selectedAddId);
    if (!addId || draftIds.includes(addId)) return;

    if (draftIds.length >= MAX_PILIHAN) {
      setErrorMsg(`Maksimal ${MAX_PILIHAN} mata kuliah. Hapus salah satu terlebih dahulu bila ingin menukar.`);
      return;
    }

    const off = offeringsMap.get(addId);
    if (off && selectedBaseSet.has(getCourseBaseName(off.nama))) {
      setErrorMsg(`Mata kuliah "${off.nama}" sudah ada di daftar pilihan mahasiswa ini.`);
      return;
    }

    if (off && !allowOverQuota && off.sisa <= 0) {
      setErrorMsg(
        `Kuota "${off.nama}" (${off.kelas || "A"}) sudah penuh. Pilih kelas lain atau centang opsi lampaui kuota.`
      );
      return;
    }

    setDraftIds((prev) => [...prev, addId]);
    setSelectedAddId("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (draftIds.length < 1 || draftIds.length > MAX_PILIHAN) {
      setErrorMsg(
        `Pilihan akhir harus 1 sampai ${MAX_PILIHAN} mata kuliah. Untuk mengosongkan seluruhnya agar memilih ulang, gunakan tombol "Batalkan Semua".`
      );
      return;
    }

    if (!hasChanges) {
      onClose();
      return;
    }

    setIsSaving(true);
    try {
      await onSave(student.nim, draftIds, allowOverQuota, hasEmail ? resetEmailStatus : false);
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gagal memperbarui pilihan mata kuliah.";
      setErrorMsg(msg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.65)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 99999,
        padding: "1rem",
      }}
    >
      <div
        className="card"
        style={{
          width: "100%",
          maxWidth: 620,
          maxHeight: "90vh",
          overflowY: "auto",
          backgroundColor: "#ffffff",
          borderRadius: "var(--radius-xl)",
          boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.2)",
          padding: "1.5rem",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "1rem",
            borderBottom: "1px solid var(--border-color)",
            paddingBottom: "0.85rem",
            marginBottom: "1rem",
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800, color: "var(--text-main)" }}>
              Ubah Sebagian Pilihan Mata Kuliah
            </h3>
            <p style={{ margin: "0.25rem 0 0", fontSize: "0.825rem", color: "var(--text-muted)" }}>
              <strong>{student.nama}</strong> ({student.nim}) • Kelas Tetap: <strong>{student.kelas || "-"}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            style={{
              background: "none",
              border: "none",
              fontSize: "1.15rem",
              cursor: "pointer",
              color: "var(--text-muted)",
              padding: "2px 6px",
            }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {/* Daftar pilihan aktif */}
          <div style={{ marginBottom: "1rem" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "0.45rem",
              }}
            >
              <span style={{ fontSize: "0.825rem", fontWeight: 700, color: "var(--text-body)" }}>
                Daftar Pilihan Saat Ini ({draftIds.length}/{MAX_PILIHAN})
              </span>
              {hasChanges && (
                <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--primary)" }}>
                  Hapus: {removedCount} • Tambah: {addedCount}
                </span>
              )}
            </div>

            {draftIds.length === 0 ? (
              <div
                style={{
                  padding: "0.85rem",
                  borderRadius: "var(--radius-md)",
                  backgroundColor: "#fef2f2",
                  border: "1px dashed #fca5a5",
                  fontSize: "0.8rem",
                  color: "#991b1b",
                }}
              >
                Daftar kosong. Tambahkan minimal 1 mata kuliah pengganti di bawah, atau tutup dan gunakan &ldquo;Batalkan Semua&rdquo; bila mahasiswa akan memilih ulang sendiri.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                {draftIds.map((id, idx) => {
                  const off = offeringsMap.get(id);
                  const fallback = student.pilihan.find((p) => p.id === id);
                  const nama = off?.nama || fallback?.nama || `ID #${id}`;
                  const kelas = off?.kelas || fallback?.kelas || "A";
                  const isAdded = !originalSet.has(id);
                  const jadwalText = off?.jadwal?.length
                    ? off.jadwal
                        .map(
                          (j) =>
                            `${j.hari}, ${j.jam_mulai.slice(0, 5)}-${j.jam_selesai.slice(0, 5)}${
                              j.ruang ? ` (${j.ruang})` : ""
                            }`
                        )
                        .join("; ")
                    : null;

                  return (
                    <div
                      key={id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "0.75rem",
                        padding: "0.6rem 0.75rem",
                        borderRadius: "var(--radius-md)",
                        border: isAdded ? "1.5px solid #6ee7b7" : "1px solid var(--border-color)",
                        backgroundColor: isAdded ? "#ecfdf5" : "#f8fafc",
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--text-main)" }}>
                          {idx + 1}. {nama}
                        </div>
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "2px" }}>
                          Kelas <strong>{kelas}</strong>
                          {jadwalText ? ` • ${jadwalText}` : ""}
                          {isAdded ? " • [Baru]" : ""}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemove(id)}
                        disabled={isSaving}
                        style={{
                          padding: "0.3rem 0.65rem",
                          fontSize: "0.75rem",
                          fontWeight: 700,
                          borderRadius: "var(--radius-sm)",
                          border: "1px solid #fecaca",
                          backgroundColor: "#fee2e2",
                          color: "#b91c1c",
                          cursor: "pointer",
                          flexShrink: 0,
                        }}
                      >
                        Hapus
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tambah / Pilih Pengganti */}
          <div
            style={{
              padding: "0.85rem",
              borderRadius: "var(--radius-md)",
              backgroundColor: "#f8fafc",
              border: "1px solid var(--border-color)",
              marginBottom: "1rem",
            }}
          >
            <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-body)", marginBottom: "0.45rem" }}>
              Tambah Mata Kuliah / Kelas Pengganti
            </div>
            <input
              type="text"
              className="form-control"
              placeholder="Cari nama matkul atau kelas (mis. SAYURAN C, TEH)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              disabled={isSaving}
              style={{ marginBottom: "0.5rem", fontSize: "0.825rem", padding: "0.45rem 0.75rem" }}
            />
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <select
                className="form-control"
                value={selectedAddId}
                onChange={(e) => setSelectedAddId(e.target.value)}
                disabled={isSaving || draftIds.length >= MAX_PILIHAN}
                style={{ flex: "1 1 260px", fontSize: "0.825rem", padding: "0.45rem 0.75rem" }}
              >
                <option value="">
                  {draftIds.length >= MAX_PILIHAN
                    ? "Maksimal 4 pilihan tercapai — hapus dulu untuk menukar"
                    : `-- Pilih Mata Kuliah (${candidateOfferings.length} opsi) --`}
                </option>
                {candidateOfferings.map((off) => {
                  const isDupBase = selectedBaseSet.has(getCourseBaseName(off.nama));
                  const isFull = off.sisa <= 0;
                  const jadwalLabel = off.jadwal?.[0]
                    ? `${off.jadwal[0].hari} ${off.jadwal[0].jam_mulai.slice(0, 5)}`
                    : "";
                  return (
                    <option key={off.id} value={off.id} disabled={isDupBase}>
                      {off.nama} ({off.kelas || "A"}) — Sisa {off.sisa}/{off.kuota}
                      {isFull ? " [PENUH]" : ""}
                      {jadwalLabel ? ` • ${jadwalLabel}` : ""}
                      {isDupBase ? " [Matkul sudah ada]" : ""}
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleAdd}
                disabled={isSaving || !selectedAddId || draftIds.length >= MAX_PILIHAN}
                style={{ padding: "0.45rem 0.9rem", fontSize: "0.825rem" }}
              >
                + Tambah
              </button>
            </div>
          </div>

          {/* Opsi tambahan */}
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginBottom: "1rem" }}>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                fontSize: "0.8rem",
                color: "var(--text-body)",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={allowOverQuota}
                onChange={(e) => setAllowOverQuota(e.target.checked)}
                disabled={isSaving}
              />
              <span>Izinkan melampaui kuota kelas tujuan (khusus kebijakan prodi)</span>
            </label>

            {hasEmail && (
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.5rem",
                  fontSize: "0.8rem",
                  color: "var(--text-body)",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={resetEmailStatus}
                  onChange={(e) => setResetEmailStatus(e.target.checked)}
                  disabled={isSaving}
                />
                <span>Tandai email bukti perlu dikirim ulang (reset status terkirim)</span>
              </label>
            )}
          </div>

          {errorMsg && (
            <div className="alert alert-danger" style={{ fontSize: "0.825rem", marginBottom: "1rem" }}>
              <span>{errorMsg}</span>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.65rem" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={isSaving}>
              Batal
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSaving || !hasChanges || draftIds.length < 1 || draftIds.length > MAX_PILIHAN}
            >
              {isSaving ? "Menyimpan..." : "Simpan Perubahan Pilihan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
