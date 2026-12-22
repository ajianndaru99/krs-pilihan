"use client";

import { useState, useMemo } from "react";
import * as XLSX from "xlsx";
import { formatWIBDateTime } from "@/lib/admin-adapter";
import { AdminModal, AdminModalState } from "@/components/admin/AdminModal";
import { SpEditPilihanModal } from "./SpEditPilihanModal";
import { SpPendaftarFormModal, type SpPendaftarFormMode } from "./SpPendaftarFormModal";
import type { MasterStudentItem } from "@/lib/types";
import type { SpOffering, SpPendaftarItem } from "@/lib/sp-types";

interface SpPendaftarListProps {
  pendaftar: SpPendaftarItem[];
  offerings: SpOffering[];
  masterStudents: MasterStudentItem[];
  minSks: number;
  maxSks: number;
  onToggleBayar: (nim: string, nextPaid: boolean) => Promise<void>;
  onSaveEditPendaftar: (payload: {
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
  onUpdatePilihan: (
    nim: string,
    offeringIds: number[],
    allowOverQuota: boolean,
    allowOverSks: boolean
  ) => Promise<void>;
  onBatalDaftar: (nim: string) => Promise<void>;
}

export function SpPendaftarList({
  pendaftar,
  offerings,
  masterStudents,
  minSks,
  maxSks,
  onToggleBayar,
  onSaveEditPendaftar,
  onManualEnroll,
  onUpdatePilihan,
  onBatalDaftar,
}: SpPendaftarListProps) {
  const [search, setSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState<"all" | "paid" | "unpaid">("all");
  const [togglingNim, setTogglingNim] = useState<string | null>(null);
  const [editingChoicesStudent, setEditingChoicesStudent] = useState<SpPendaftarItem | null>(null);
  const [formMode, setFormMode] = useState<SpPendaftarFormMode>("edit");
  const [formStudent, setFormStudent] = useState<SpPendaftarItem | null>(null);
  const [showFormModal, setShowFormModal] = useState(false);
  const [modal, setModal] = useState<AdminModalState>({
    isOpen: false,
    type: "info",
    title: "",
    message: "",
  });

  const paidCount = useMemo(() => pendaftar.filter((p) => p.sudah_bayar).length, [pendaftar]);
  const unpaidCount = pendaftar.length - paidCount;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pendaftar.filter((item) => {
      const matchSearch =
        !q ||
        item.nim.toLowerCase().includes(q) ||
        item.nama.toLowerCase().includes(q) ||
        item.kelas.toLowerCase().includes(q);
      const matchPay =
        paymentFilter === "all" ||
        (paymentFilter === "paid" && item.sudah_bayar) ||
        (paymentFilter === "unpaid" && !item.sudah_bayar);
      return matchSearch && matchPay;
    });
  }, [pendaftar, search, paymentFilter]);

  const handleTogglePaid = async (item: SpPendaftarItem) => {
    setTogglingNim(item.nim);
    try {
      await onToggleBayar(item.nim, !item.sudah_bayar);
    } finally {
      setTogglingNim(null);
    }
  };

  const handleExportPaidOnly = () => {
    const paidList = pendaftar.filter((p) => p.sudah_bayar);
    if (paidList.length === 0) {
      setModal({
        isOpen: true,
        type: "warning",
        title: "Belum Ada Pendaftar Lunas",
        message:
          "Belum ada mahasiswa berstatus Sudah Bayar. Mahasiswa yang berstatus Belum Bayar tidak ikut diekspor.",
      });
      return;
    }

    const rows: Record<string, string | number>[] = [];
    paidList.forEach((p) => {
      p.pilihan.forEach((opt) => {
        rows.push({
          No: rows.length + 1,
          NIM: p.nim,
          Nama: p.nama,
          "Kelas Tetap": p.kelas || "-",
          "Kode MK": opt.kode_mk || "-",
          "Mata Kuliah SP": opt.nama,
          "Kelas SP": opt.kelas,
          "SKS Matkul": opt.sks,
          "Total SKS Mahasiswa": p.total_sks,
          "Status Bayar": "Sudah Bayar",
          "Catatan Pembayaran": p.payment_note || "-",
          "Waktu Daftar": formatWIBDateTime(p.registered_at).full,
          "Waktu Verifikasi Bayar": p.paid_at ? formatWIBDateTime(p.paid_at).full : "-",
        });
      });
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Pendaftar SP Lunas");
    XLSX.writeFile(wb, `pendaftar_sp_sudah_bayar_${new Date().toISOString().slice(0, 10)}.xlsx`);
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
          marginBottom: "1rem",
        }}
      >
        <div>
          <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>
            Pendaftar &amp; Pembayaran Semester Pendek ({pendaftar.length})
          </h2>
          <p style={{ color: "var(--text-muted)", fontSize: "0.83rem", margin: "0.2rem 0 0" }}>
            Sudah Bayar: <strong style={{ color: "#15803d" }}>{paidCount}</strong> • Belum Bayar:{" "}
            <strong style={{ color: "#b45309" }}>{unpaidCount}</strong> (Hanya status Sudah Bayar yang diekspor ke Excel)
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setFormMode("manual_enroll");
              setFormStudent(null);
              setShowFormModal(true);
            }}
          >
            + Daftarkan Mahasiswa
          </button>
          <button type="button" className="btn btn-primary" onClick={handleExportPaidOnly}>
            Ekspor Excel SP (Sudah Bayar: {paidCount})
          </button>
        </div>
      </div>

      <div style={{ display: "flex", gap: "0.75rem", marginBottom: "1rem", flexWrap: "wrap" }}>
        <input
          type="text"
          className="form-control"
          style={{ flex: 1, minWidth: 220 }}
          placeholder="Cari NIM, Nama, atau Kelas Mahasiswa..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="form-control"
          style={{ width: 200 }}
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value as "all" | "paid" | "unpaid")}
        >
          <option value="all">Semua ({pendaftar.length})</option>
          <option value="paid">Sudah Bayar ({paidCount})</option>
          <option value="unpaid">Belum Bayar ({unpaidCount})</option>
        </select>
      </div>

      <div style={{ width: "100%", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.83rem", textAlign: "left" }}>
          <thead>
            <tr style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "2px solid var(--border-color)" }}>
              <th style={{ padding: "8px", textAlign: "center", width: 40 }}>No</th>
              <th style={{ padding: "8px" }}>NIM &amp; Nama</th>
              <th style={{ padding: "8px" }}>Mata Kuliah SP Diambil</th>
              <th style={{ padding: "8px", textAlign: "center", whiteSpace: "nowrap" }}>Total SKS</th>
              <th style={{ padding: "8px", textAlign: "center", whiteSpace: "nowrap" }}>Status Pembayaran</th>
              <th style={{ padding: "8px", whiteSpace: "nowrap" }}>Waktu Daftar</th>
              <th style={{ padding: "8px", textAlign: "center", width: 160 }}>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)" }}>
                  Belum ada data pendaftar Semester Pendek yang cocok.
                </td>
              </tr>
            ) : (
              filtered.map((item, idx) => {
                const isToggling = togglingNim === item.nim;
                return (
                  <tr key={item.nim} style={{ borderBottom: "1px solid var(--border-color)" }}>
                    <td style={{ padding: "8px", textAlign: "center", color: "var(--text-muted)" }}>{idx + 1}</td>
                    <td style={{ padding: "8px" }}>
                      <div style={{ fontWeight: 700, fontFamily: "var(--font-mono)" }}>{item.nim}</div>
                      <div style={{ fontWeight: 600 }}>{item.nama}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Kelas {item.kelas}</div>
                    </td>
                    <td style={{ padding: "8px" }}>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                        {item.pilihan.map((p) => (
                          <span
                            key={p.id}
                            style={{
                              fontSize: "0.75rem",
                              padding: "2px 7px",
                              borderRadius: "var(--radius-sm)",
                              backgroundColor: "#e0f2fe",
                              color: "#0369a1",
                            }}
                          >
                            {p.nama} ({p.kelas}, {p.sks} SKS)
                          </span>
                        ))}
                      </div>
                    </td>
                    <td style={{ padding: "8px", textAlign: "center", fontWeight: 800, color: "#1d4ed8", whiteSpace: "nowrap" }}>
                      {item.total_sks} SKS
                    </td>
                    <td style={{ padding: "8px", textAlign: "center" }}>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "4px" }}>
                        <span
                          style={{
                            fontSize: "0.74rem",
                            fontWeight: 800,
                            padding: "2px 8px",
                            borderRadius: "var(--radius-full)",
                            backgroundColor: item.sudah_bayar ? "#dcfce7" : "#fef3c7",
                            color: item.sudah_bayar ? "#166534" : "#b45309",
                          }}
                        >
                          {item.sudah_bayar ? "Sudah Bayar" : "Belum Bayar"}
                        </span>
                        {item.payment_note ? (
                          <span style={{ fontSize: "0.71rem", color: "var(--text-muted)", maxWidth: 165 }}>
                            {item.payment_note}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          className={`btn btn-sm ${item.sudah_bayar ? "btn-secondary" : "btn-primary"}`}
                          disabled={isToggling}
                          onClick={() => void handleTogglePaid(item)}
                          style={{ fontSize: "0.72rem", padding: "3px 8px", whiteSpace: "nowrap" }}
                        >
                          {isToggling
                            ? "Menyimpan..."
                            : item.sudah_bayar
                              ? "Batalkan Bayar"
                              : "Tandai Sudah Bayar"}
                        </button>
                      </div>
                    </td>
                    <td style={{ padding: "8px", fontSize: "0.78rem", whiteSpace: "nowrap" }}>
                      {formatWIBDateTime(item.registered_at).full}
                    </td>
                    <td style={{ padding: "8px", textAlign: "center" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          style={{ fontSize: "0.73rem" }}
                          onClick={() => {
                            setFormMode("edit");
                            setFormStudent(item);
                            setShowFormModal(true);
                          }}
                        >
                          Edit Data &amp; Bayar
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          style={{ fontSize: "0.73rem" }}
                          onClick={() => setEditingChoicesStudent(item)}
                        >
                          Ubah Matkul
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          style={{ fontSize: "0.73rem" }}
                          onClick={() =>
                            setModal({
                              isOpen: true,
                              type: "danger",
                              title: "Batalkan Pendaftaran SP",
                              message: `Batalkan pendaftaran SP untuk ${item.nama} (${item.nim})? Kuota matkul akan dikembalikan dan mahasiswa dapat mengisi ulang.`,
                              confirmText: "Ya, Batalkan",
                              onConfirm: async () => {
                                setModal((prev) => ({ ...prev, isOpen: false }));
                                await onBatalDaftar(item.nim);
                              },
                            })
                          }
                        >
                          Batalkan Semua
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <AdminModal modal={modal} onClose={() => setModal((prev) => ({ ...prev, isOpen: false }))} />

      <SpEditPilihanModal
        isOpen={Boolean(editingChoicesStudent)}
        student={editingChoicesStudent}
        offerings={offerings}
        minSks={minSks}
        maxSks={maxSks}
        onClose={() => setEditingChoicesStudent(null)}
        onSave={onUpdatePilihan}
      />

      <SpPendaftarFormModal
        isOpen={showFormModal}
        mode={formMode}
        student={formStudent}
        masterStudents={masterStudents}
        offerings={offerings}
        minSks={minSks}
        maxSks={maxSks}
        onClose={() => setShowFormModal(false)}
        onSaveEdit={onSaveEditPendaftar}
        onManualEnroll={onManualEnroll}
      />
    </div>
  );
}
