"use client";

import { useState, useEffect, useMemo } from "react";
import { getCourseBaseName } from "@/components/student/OfferingSelector";
import type { SpOffering, SpPendaftarItem } from "@/lib/sp-types";

interface SpEditPilihanModalProps {
  isOpen: boolean;
  student: SpPendaftarItem | null;
  offerings: SpOffering[];
  minSks: number;
  maxSks: number;
  onClose: () => void;
  onSave: (nim: string, offeringIds: number[], allowOverQuota: boolean) => Promise<void>;
}

export function SpEditPilihanModal({
  isOpen,
  student,
  offerings,
  minSks,
  maxSks,
  onClose,
  onSave,
}: SpEditPilihanModalProps) {
  const [draftIds, setDraftIds] = useState<number[]>([]);
  const [selectedAddId, setSelectedAddId] = useState("");
  const [allowOverQuota, setAllowOverQuota] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && student) {
      setDraftIds(student.pilihan.map((p) => p.id).filter((id) => id > 0));
      setSelectedAddId("");
      setAllowOverQuota(false);
      setErrorMsg(null);
    }
  }, [isOpen, student]);

  const offeringsMap = useMemo(() => {
    const map = new Map<number, SpOffering>();
    for (const off of offerings) map.set(off.id, off);
    return map;
  }, [offerings]);

  const originalSet = useMemo(() => new Set(student?.pilihan.map((p) => p.id) ?? []), [student]);

  const selectedBaseSet = useMemo(() => {
    const set = new Set<string>();
    for (const id of draftIds) {
      const off = offeringsMap.get(id) ?? student?.pilihan.find((p) => p.id === id);
      if (off?.nama) set.add(getCourseBaseName(off.nama));
    }
    return set;
  }, [draftIds, offeringsMap, student]);

  const totalSks = useMemo(() => {
    return draftIds.reduce((sum, id) => {
      const off = offeringsMap.get(id) ?? student?.pilihan.find((p) => p.id === id);
      return sum + (off?.sks ?? 0);
    }, 0);
  }, [draftIds, offeringsMap, student]);

  if (!isOpen || !student) return null;

  const hasChanges =
    draftIds.length !== originalSet.size || draftIds.some((id) => !originalSet.has(id));

  const candidateOfferings = offerings
    .filter((o) => !draftIds.includes(o.id))
    .sort((a, b) => a.nama.localeCompare(b.nama, "id"));

  const handleAdd = () => {
    setErrorMsg(null);
    const addId = Number(selectedAddId);
    if (!addId || draftIds.includes(addId)) return;

    const off = offeringsMap.get(addId);
    if (!off) return;

    if (totalSks + off.sks > maxSks) {
      setErrorMsg(`Total SKS (${totalSks + off.sks} SKS) akan melebihi batas maksimal ${maxSks} SKS.`);
      return;
    }
    if (selectedBaseSet.has(getCourseBaseName(off.nama))) {
      setErrorMsg(`Mata kuliah "${off.nama}" sudah ada pada daftar pilihan.`);
      return;
    }
    if (!allowOverQuota && off.sisa <= 0) {
      setErrorMsg(`Kuota "${off.nama}" (${off.kelas}) penuh. Centang lampaui kuota bila perlu.`);
      return;
    }

    setDraftIds((prev) => [...prev, addId]);
    setSelectedAddId("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (totalSks < minSks || totalSks > maxSks) {
      setErrorMsg(`Total SKS akhir harus antara ${minSks} dan ${maxSks} SKS.`);
      return;
    }
    if (!hasChanges) {
      onClose();
      return;
    }
    setIsSaving(true);
    try {
      await onSave(student.nim, draftIds, allowOverQuota);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memperbarui pilihan SP.");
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
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 99999,
        padding: "1rem",
      }}
    >
      <div className="card" style={{ width: "100%", maxWidth: 580, maxHeight: "90vh", overflowY: "auto", padding: "1.5rem", backgroundColor: "#ffffff" }}>
        <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 800 }}>Ubah Pilihan Matkul SP</h3>
        <p style={{ margin: "0.2rem 0 1rem", fontSize: "0.82rem", color: "var(--text-muted)" }}>
          <strong>{student.nama}</strong> ({student.nim}) • Total saat ini: <strong>{totalSks} / {maxSks} SKS</strong>
        </p>

        <form onSubmit={handleSubmit}>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", marginBottom: "1rem" }}>
            {draftIds.length === 0 ? (
              <div className="alert alert-danger" style={{ fontSize: "0.8rem" }}>
                <span>Minimal harus tersisa {minSks} SKS. Tambahkan matkul pengganti atau gunakan Batalkan Semua.</span>
              </div>
            ) : (
              draftIds.map((id, idx) => {
                const off = offeringsMap.get(id) ?? student.pilihan.find((p) => p.id === id);
                return (
                  <div
                    key={id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "0.55rem 0.75rem",
                      borderRadius: "var(--radius-md)",
                      border: "1px solid var(--border-color)",
                      backgroundColor: "#f8fafc",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: "0.84rem", fontWeight: 700 }}>
                        {idx + 1}. {off?.nama || `ID #${id}`}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                        Kelas {off?.kelas || "A"} • <strong>{off?.sks ?? 0} SKS</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger"
                      onClick={() => setDraftIds((prev) => prev.filter((item) => item !== id))}
                      disabled={isSaving}
                    >
                      Hapus
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.85rem", flexWrap: "wrap" }}>
            <select
              className="form-control"
              style={{ flex: 1, minWidth: 240 }}
              value={selectedAddId}
              onChange={(e) => setSelectedAddId(e.target.value)}
              disabled={isSaving}
            >
              <option value="">-- Pilih Matkul SP Pengganti --</option>
              {candidateOfferings.map((o) => (
                <option key={o.id} value={o.id} disabled={selectedBaseSet.has(getCourseBaseName(o.nama))}>
                  {o.nama} ({o.kelas}) • {o.sks} SKS • Sisa {o.sisa}/{o.kuota}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-secondary" onClick={handleAdd} disabled={isSaving || !selectedAddId}>
              + Tambah
            </button>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.8rem", marginBottom: "0.85rem" }}>
            <input
              type="checkbox"
              checked={allowOverQuota}
              onChange={(e) => setAllowOverQuota(e.target.checked)}
              disabled={isSaving}
            />
            <span>Izinkan melampaui kuota kelas tujuan</span>
          </label>

          {errorMsg && (
            <div className="alert alert-danger" style={{ fontSize: "0.8rem", marginBottom: "0.85rem" }}>
              <span>{errorMsg}</span>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={isSaving}>
              Batal
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSaving || !hasChanges || totalSks < minSks || totalSks > maxSks}
            >
              {isSaving ? "Menyimpan..." : "Simpan Perubahan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
