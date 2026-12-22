"use client";

import { useState } from "react";
import { AdminModal, AdminModalState } from "@/components/admin/AdminModal";
import { SpImportModal } from "./SpImportModal";
import { SpOfferingFormModal } from "./SpOfferingFormModal";
import { SpScheduleFormModal } from "./SpScheduleFormModal";
import type { SpImportPayloadItem } from "@/lib/sp-import";
import type { OfferingSchedule } from "@/lib/types";
import type { SpOffering } from "@/lib/sp-types";

interface SpOfferingManagerProps {
  offerings: SpOffering[];
  onUpsertOffering: (
    id: number | null,
    kodeMk: string,
    nama: string,
    kelas: string,
    sks: number,
    kuota: number
  ) => Promise<void>;
  onDeleteOffering: (id: number) => Promise<void>;
  onUpsertSchedule: (
    scheduleId: number | null,
    offeringId: number,
    hari: string,
    jamMulai: string,
    jamSelesai: string,
    ruang: string
  ) => Promise<void>;
  onDeleteSchedule: (scheduleId: number) => Promise<void>;
  onImportOfferings: (items: SpImportPayloadItem[]) => Promise<void>;
}

function formatJam(jam: string): string {
  if (!jam) return "";
  const parts = jam.split(":");
  return parts.length >= 2 ? `${parts[0]}:${parts[1]}` : jam;
}

export function SpOfferingManager({
  offerings,
  onUpsertOffering,
  onDeleteOffering,
  onUpsertSchedule,
  onDeleteSchedule,
  onImportOfferings,
}: SpOfferingManagerProps) {
  const [search, setSearch] = useState("");
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingOffering, setEditingOffering] = useState<SpOffering | null>(null);
  const [schedOffering, setSchedOffering] = useState<SpOffering | null>(null);
  const [editingSchedule, setEditingSchedule] = useState<OfferingSchedule | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [modal, setModal] = useState<AdminModalState>({
    isOpen: false,
    type: "info",
    title: "",
    message: "",
  });

  const filtered = offerings.filter((o) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      o.nama.toLowerCase().includes(q) ||
      o.kode_mk.toLowerCase().includes(q) ||
      o.kelas.toLowerCase().includes(q)
    );
  });

  const openAdd = () => {
    setEditingOffering(null);
    setShowFormModal(true);
  };

  const openEdit = (off: SpOffering) => {
    setEditingOffering(off);
    setShowFormModal(true);
  };

  const openAddSchedule = (off: SpOffering) => {
    setEditingSchedule(null);
    setSchedOffering(off);
  };

  const openEditSchedule = (off: SpOffering, sched: OfferingSchedule) => {
    setEditingSchedule(sched);
    setSchedOffering(off);
  };

  const confirmDeleteOffering = (off: SpOffering) => {
    setModal({
      isOpen: true,
      type: "danger",
      title: "Hapus Mata Kuliah SP",
      message: `Apakah Anda yakin ingin menghapus "${off.nama}" (Kelas ${off.kelas}) beserta seluruh jadwalnya? Tindakan ini tidak dapat dibatalkan.`,
      confirmText: "Ya, Hapus",
      onConfirm: async () => {
        setModal((prev) => ({ ...prev, isOpen: false }));
        await onDeleteOffering(off.id);
      },
    });
  };

  const confirmDeleteSchedule = (off: SpOffering, sched: OfferingSchedule) => {
    if (!sched.id) return;
    const scheduleId = sched.id;
    setModal({
      isOpen: true,
      type: "danger",
      title: "Hapus Jadwal Pertemuan SP",
      message: `Hapus jadwal ${sched.hari}, ${formatJam(sched.jam_mulai)}-${formatJam(sched.jam_selesai)} pada mata kuliah "${off.nama}" (Kelas ${off.kelas})?`,
      confirmText: "Ya, Hapus",
      onConfirm: async () => {
        setModal((prev) => ({ ...prev, isOpen: false }));
        await onDeleteSchedule(scheduleId);
      },
    });
  };

  return (
    <div className="card" style={{ padding: "1.5rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.85rem",
          marginBottom: "1.15rem",
        }}
      >
        <div>
          <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>
            Mata Kuliah Semester Pendek ({offerings.length})
          </h2>
          <p style={{ color: "var(--text-muted)", fontSize: "0.84rem", marginTop: "0.2rem", marginBottom: 0 }}>
            Tambah, edit, atau hapus mata kuliah SP, bobot SKS (1-6), kuota kelas, serta jadwal pertemuan.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowImportModal(true)}
          >
            Impor Excel/CSV SP
          </button>
          <button type="button" className="btn btn-primary" onClick={openAdd}>
            + Tambah Matkul SP
          </button>
        </div>
      </div>

      <input
        type="text"
        className="form-control"
        placeholder="Cari nama matkul, kode MK, atau kelas..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        style={{ marginBottom: "1rem" }}
      />

      <div style={{ width: "100%", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem", textAlign: "left" }}>
          <thead>
            <tr style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "2px solid var(--border-color)" }}>
              <th style={{ padding: "8px" }}>Kode / Mata Kuliah</th>
              <th style={{ padding: "8px", textAlign: "center" }}>Kelas</th>
              <th style={{ padding: "8px", textAlign: "center" }}>SKS</th>
              <th style={{ padding: "8px", textAlign: "center" }}>Terisi / Kuota</th>
              <th style={{ padding: "8px" }}>Jadwal</th>
              <th style={{ padding: "8px", textAlign: "center" }}>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)" }}>
                  Belum ada mata kuliah Semester Pendek.
                </td>
              </tr>
            ) : (
              filtered.map((off) => (
                <tr key={off.id} style={{ borderBottom: "1px solid var(--border-color)" }}>
                  <td style={{ padding: "8px" }}>
                    <div style={{ fontWeight: 700 }}>{off.nama}</div>
                    {off.kode_mk && (
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                        {off.kode_mk}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: "8px", textAlign: "center", fontWeight: 700 }}>{off.kelas}</td>
                  <td style={{ padding: "8px", textAlign: "center", fontWeight: 800, color: "#1d4ed8" }}>
                    {off.sks} SKS
                  </td>
                  <td style={{ padding: "8px", textAlign: "center", whiteSpace: "nowrap" }}>
                    <strong>{off.terisi}</strong> / {off.kuota}{" "}
                    <span style={{ fontSize: "0.75rem", color: off.sisa <= 0 ? "#b91c1c" : "#15803d" }}>
                      (Sisa {off.sisa})
                    </span>
                  </td>
                  <td style={{ padding: "8px", fontSize: "0.78rem" }}>
                    {off.jadwal?.length > 0 ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        {off.jadwal.map((j) => (
                          <div
                            key={j.id || `${j.hari}-${j.jam_mulai}`}
                            style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}
                          >
                            <span style={{ whiteSpace: "nowrap" }}>
                              {j.hari}, {formatJam(j.jam_mulai)}-{formatJam(j.jam_selesai)}
                              {j.ruang ? ` (${j.ruang})` : ""}
                            </span>
                            {j.id && (
                              <span style={{ display: "inline-flex", gap: "4px", alignItems: "center" }}>
                                <button
                                  type="button"
                                  onClick={() => openEditSchedule(off, j)}
                                  style={{
                                    border: "1px solid #bfdbfe",
                                    backgroundColor: "#eff6ff",
                                    color: "#1d4ed8",
                                    borderRadius: 4,
                                    padding: "1px 6px",
                                    cursor: "pointer",
                                    fontWeight: 700,
                                    fontSize: "0.7rem",
                                  }}
                                  title="Edit jadwal ini"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => confirmDeleteSchedule(off, j)}
                                  style={{
                                    border: "1px solid #fecaca",
                                    backgroundColor: "#fef2f2",
                                    color: "#b91c1c",
                                    borderRadius: 4,
                                    padding: "1px 6px",
                                    cursor: "pointer",
                                    fontWeight: 700,
                                    fontSize: "0.7rem",
                                  }}
                                  title="Hapus jadwal ini"
                                >
                                  Hapus
                                </button>
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span style={{ color: "var(--text-muted)" }}>Belum ada jadwal</span>
                    )}
                    <button
                      type="button"
                      onClick={() => openAddSchedule(off)}
                      style={{
                        marginTop: "5px",
                        fontSize: "0.72rem",
                        padding: "2px 7px",
                        borderRadius: 4,
                        border: "1px solid var(--border-color)",
                        backgroundColor: "#f8fafc",
                        cursor: "pointer",
                        fontWeight: 600,
                      }}
                    >
                      + Jadwal
                    </button>
                  </td>
                  <td style={{ padding: "8px", textAlign: "center" }}>
                    <div style={{ display: "flex", gap: "4px", justifyContent: "center" }}>
                      <button type="button" className="btn btn-sm btn-secondary" onClick={() => openEdit(off)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger"
                        onClick={() => confirmDeleteOffering(off)}
                      >
                        Hapus
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <SpOfferingFormModal
        isOpen={showFormModal}
        editingOffering={editingOffering}
        onClose={() => setShowFormModal(false)}
        onSave={onUpsertOffering}
      />

      <SpScheduleFormModal
        offering={schedOffering}
        editingSchedule={editingSchedule}
        onClose={() => {
          setSchedOffering(null);
          setEditingSchedule(null);
        }}
        onSave={onUpsertSchedule}
      />

      <SpImportModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        onImport={onImportOfferings}
      />

      <AdminModal modal={modal} onClose={() => setModal((prev) => ({ ...prev, isOpen: false }))} />
    </div>
  );
}
