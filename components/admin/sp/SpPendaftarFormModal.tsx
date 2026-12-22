"use client";

import { useState, useEffect, useMemo } from "react";
import { getCourseBaseName } from "@/components/student/OfferingSelector";
import type { MasterStudentItem } from "@/lib/types";
import type { SpOffering, SpPendaftarItem } from "@/lib/sp-types";

export type SpPendaftarFormMode = "edit" | "manual_enroll";

interface SpPendaftarFormModalProps {
  isOpen: boolean;
  mode: SpPendaftarFormMode;
  student: SpPendaftarItem | null;
  masterStudents: MasterStudentItem[];
  offerings: SpOffering[];
  minSks: number;
  maxSks: number;
  onClose: () => void;
  onSaveEdit: (payload: {
    nim: string;
    nama: string;
    kelas: string;
    sudahBayar: boolean;
    paymentNote: string;
  }) => Promise<void>;
  onManualEnroll: (payload: {
    nim: string;
    namaBaru: string;
    kelasBaru: string;
    offeringIds: number[];
    sudahBayar: boolean;
    paymentNote: string;
    allowOverQuota: boolean;
    allowOverSks: boolean;
  }) => Promise<void>;
}

export function SpPendaftarFormModal({
  isOpen,
  mode,
  student,
  masterStudents,
  offerings,
  minSks,
  maxSks,
  onClose,
  onSaveEdit,
  onManualEnroll,
}: SpPendaftarFormModalProps) {
  const [nim, setNim] = useState("");
  const [nama, setNama] = useState("");
  const [kelas, setKelas] = useState("");
  const [sudahBayar, setSudahBayar] = useState(false);
  const [paymentNote, setPaymentNote] = useState("");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [selectedAddId, setSelectedAddId] = useState("");
  const [allowOverQuota, setAllowOverQuota] = useState(true);
  const [allowOverSks, setAllowOverSks] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (mode === "edit" && student) {
      setNim(student.nim);
      setNama(student.nama);
      setKelas(student.kelas === "-" ? "" : student.kelas);
      setSudahBayar(student.sudah_bayar);
      setPaymentNote(student.payment_note || "");
    } else {
      setNim("");
      setNama("");
      setKelas("");
      setSudahBayar(false);
      setPaymentNote("");
      setSelectedIds([]);
      setSelectedAddId("");
      setAllowOverQuota(true);
      setAllowOverSks(false);
    }
    setErrorMsg(null);
  }, [isOpen, mode, student]);

  const matchedMaster = useMemo(() => {
    const clean = nim.trim();
    if (!clean) return null;
    return masterStudents.find((s) => s.nim === clean) ?? null;
  }, [nim, masterStudents]);

  useEffect(() => {
    if (mode === "manual_enroll" && matchedMaster) {
      setNama(matchedMaster.nama);
      setKelas(matchedMaster.kelas || "");
    }
  }, [mode, matchedMaster]);

  const offeringsMap = useMemo(() => {
    const map = new Map<number, SpOffering>();
    for (const off of offerings) map.set(off.id, off);
    return map;
  }, [offerings]);

  const selectedBaseSet = useMemo(() => {
    const set = new Set<string>();
    for (const id of selectedIds) {
      const off = offeringsMap.get(id);
      if (off?.nama) set.add(getCourseBaseName(off.nama));
    }
    return set;
  }, [selectedIds, offeringsMap]);

  const totalSks = useMemo(
    () => selectedIds.reduce((sum, id) => sum + (offeringsMap.get(id)?.sks ?? 0), 0),
    [selectedIds, offeringsMap]
  );

  if (!isOpen) return null;

  const handleAddOffering = () => {
    setErrorMsg(null);
    const id = Number(selectedAddId);
    if (!id || selectedIds.includes(id)) return;
    const off = offeringsMap.get(id);
    if (!off) return;
    if (!allowOverSks && totalSks + off.sks > maxSks) {
      setErrorMsg(`Total SKS (${totalSks + off.sks} SKS) melebihi batas ${maxSks} SKS.`);
      return;
    }
    if (selectedBaseSet.has(getCourseBaseName(off.nama))) {
      setErrorMsg(`Mata kuliah "${off.nama}" sudah dipilih.`);
      return;
    }
    setSelectedIds((prev) => [...prev, id]);
    setSelectedAddId("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSaving(true);
    try {
      if (mode === "edit" && student) {
        if (!nama.trim()) {
          throw new Error("Nama mahasiswa tidak boleh kosong.");
        }
        await onSaveEdit({
          nim: student.nim,
          nama: nama.trim(),
          kelas: kelas.trim(),
          sudahBayar,
          paymentNote: paymentNote.trim(),
        });
      } else {
        if (!nim.trim()) throw new Error("NIM mahasiswa wajib diisi.");
        if (!matchedMaster && !nama.trim()) {
          throw new Error("NIM belum ada di data master. Isi Nama Mahasiswa agar otomatis ditambahkan.");
        }
        if (selectedIds.length === 0) {
          throw new Error("Pilih minimal 1 mata kuliah Semester Pendek.");
        }
        await onManualEnroll({
          nim: nim.trim(),
          namaBaru: nama.trim(),
          kelasBaru: kelas.trim(),
          offeringIds: selectedIds,
          sudahBayar,
          paymentNote: paymentNote.trim(),
          allowOverQuota,
          allowOverSks,
        });
      }
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menyimpan data pendaftar SP.");
    } finally {
      setSaving(false);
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
      <div
        className="card"
        style={{
          width: "100%",
          maxWidth: 540,
          maxHeight: "90vh",
          overflowY: "auto",
          padding: "1.5rem",
          backgroundColor: "#ffffff",
        }}
      >
        <h3 style={{ margin: 0, fontSize: "1.08rem", fontWeight: 800 }}>
          {mode === "edit"
            ? `Edit Data & Pembayaran SP (${student?.nim})`
            : "Daftarkan Mahasiswa ke SP (Manual Admin)"}
        </h3>
        <p style={{ margin: "0.25rem 0 1rem", fontSize: "0.82rem", color: "var(--text-muted)" }}>
          {mode === "edit"
            ? "Perbarui identitas mahasiswa, status pembayaran, atau catatan verifikasi pembayaran SP."
            : "Daftarkan mahasiswa secara langsung beserta pilihan mata kuliah dan status bayarnya."}
        </p>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {mode === "manual_enroll" && (
            <div>
              <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>NIM Mahasiswa</label>
              <input
                type="text"
                className="form-control"
                value={nim}
                onChange={(e) => setNim(e.target.value)}
                placeholder="Ketik NIM mahasiswa..."
                required
                disabled={saving}
              />
              {nim.trim() && (
                <div style={{ fontSize: "0.75rem", marginTop: "0.2rem", color: matchedMaster ? "#15803d" : "#b45309" }}>
                  {matchedMaster
                    ? `Ditemukan di data master: ${matchedMaster.nama} (Kelas ${matchedMaster.kelas || "-"})`
                    : "NIM belum ada di data master. Isi Nama & Kelas di bawah agar otomatis didaftarkan."}
                </div>
              )}
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "0.6rem" }}>
            <div>
              <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Nama Mahasiswa</label>
              <input
                type="text"
                className="form-control"
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                placeholder="Nama lengkap mahasiswa"
                required
                disabled={saving}
              />
            </div>
            <div>
              <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Kelas Tetap</label>
              <input
                type="text"
                className="form-control"
                value={kelas}
                onChange={(e) => setKelas(e.target.value)}
                placeholder="Contoh: AGT A"
                disabled={saving}
              />
            </div>
          </div>

          {mode === "manual_enroll" && (
            <div
              style={{
                padding: "0.75rem",
                borderRadius: "var(--radius-md)",
                border: "1px solid var(--border-color)",
                backgroundColor: "#f8fafc",
              }}
            >
              <div style={{ fontSize: "0.8rem", fontWeight: 700, marginBottom: "0.45rem" }}>
                Mata Kuliah SP Diambil ({totalSks} SKS)
              </div>
              {selectedIds.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginBottom: "0.55rem" }}>
                  {selectedIds.map((id, idx) => {
                    const off = offeringsMap.get(id);
                    return (
                      <div
                        key={id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: "0.8rem",
                          padding: "4px 8px",
                          backgroundColor: "#ffffff",
                          borderRadius: 6,
                          border: "1px solid var(--border-color)",
                        }}
                      >
                        <span>
                          {idx + 1}. <strong>{off?.nama}</strong> ({off?.kelas}, {off?.sks} SKS)
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => setSelectedIds((prev) => prev.filter((x) => x !== id))}
                          disabled={saving}
                        >
                          Hapus
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                <select
                  className="form-control"
                  style={{ flex: 1, minWidth: 200 }}
                  value={selectedAddId}
                  onChange={(e) => setSelectedAddId(e.target.value)}
                  disabled={saving}
                >
                  <option value="">-- Pilih Matkul SP --</option>
                  {offerings
                    .filter((o) => !selectedIds.includes(o.id))
                    .map((o) => (
                      <option key={o.id} value={o.id} disabled={selectedBaseSet.has(getCourseBaseName(o.nama))}>
                        {o.nama} ({o.kelas}) • {o.sks} SKS • Sisa {o.sisa}/{o.kuota}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleAddOffering}
                  disabled={saving || !selectedAddId}
                >
                  + Tambah
                </button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem", marginTop: "0.55rem", fontSize: "0.78rem" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <input
                    type="checkbox"
                    checked={allowOverQuota}
                    onChange={(e) => setAllowOverQuota(e.target.checked)}
                    disabled={saving}
                  />
                  <span>Izinkan melampaui kuota kelas</span>
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <input
                    type="checkbox"
                    checked={allowOverSks}
                    onChange={(e) => setAllowOverSks(e.target.checked)}
                    disabled={saving}
                  />
                  <span>
                    Izinkan di luar batas SKS ({minSks}–{maxSks} SKS)
                  </span>
                </label>
              </div>
            </div>
          )}

          <div>
            <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Status Pembayaran SP</label>
            <select
              className="form-control"
              value={sudahBayar ? "paid" : "unpaid"}
              onChange={(e) => setSudahBayar(e.target.value === "paid")}
              disabled={saving}
            >
              <option value="unpaid">Belum Bayar</option>
              <option value="paid">Sudah Bayar (Lunas)</option>
            </select>
          </div>

          <div>
            <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Catatan Pembayaran / Admin (Opsional)</label>
            <input
              type="text"
              className="form-control"
              value={paymentNote}
              onChange={(e) => setPaymentNote(e.target.value)}
              placeholder="Contoh: Lunas via transfer BNI / No. Kuitansi..."
              disabled={saving}
            />
          </div>

          {errorMsg && (
            <div className="alert alert-danger" style={{ fontSize: "0.8rem", margin: 0 }}>
              <span>{errorMsg}</span>
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.55rem", marginTop: "0.25rem" }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Batal
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Menyimpan..." : "Simpan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
