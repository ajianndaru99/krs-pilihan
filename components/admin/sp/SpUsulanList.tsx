"use client";

import { useState, useMemo } from "react";
import * as XLSX from "xlsx";
import { formatWIBDateTime } from "@/lib/admin-adapter";
import { AdminModal, AdminModalState } from "@/components/admin/AdminModal";
import {
  SpUsulanActionModal,
  type SpUsulanActionMode,
  type SpUsulanConfirmPayload,
} from "./SpUsulanActionModal";
import type { SpUsulanItem, SpUsulanRingkasan } from "@/lib/sp-types";

interface SpUsulanListProps {
  usulan: SpUsulanItem[];
  ringkasan: SpUsulanRingkasan[];
  schemaError: string | null;
  onTindakLanjuti: (payload: SpUsulanConfirmPayload) => Promise<void>;
  onDeleteUsulan: (id: number) => Promise<void>;
}

const STATUS_BADGE: Record<
  SpUsulanItem["status"],
  { label: string; bg: string; color: string }
> = {
  pending: { label: "Menunggu", bg: "#fef3c7", color: "#b45309" },
  approved: { label: "Disetujui", bg: "#dcfce7", color: "#166534" },
  rejected: { label: "Ditolak", bg: "#fee2e2", color: "#991b1b" },
};

const STATUS_ORDER: Record<SpUsulanItem["status"], number> = {
  pending: 0,
  approved: 1,
  rejected: 2,
};

export function SpUsulanList({
  usulan,
  ringkasan,
  schemaError,
  onTindakLanjuti,
  onDeleteUsulan,
}: SpUsulanListProps) {
  const [filterStatus, setFilterStatus] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [search, setSearch] = useState("");
  const [actionItem, setActionItem] = useState<SpUsulanItem | null>(null);
  const [actionMode, setActionMode] = useState<SpUsulanActionMode>("approve_add");
  const [modal, setModal] = useState<AdminModalState>({
    isOpen: false,
    type: "info",
    title: "",
    message: "",
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return usulan
      .filter((item) => {
        const matchStatus = filterStatus === "all" || item.status === filterStatus;
        const matchQuery =
          !q ||
          item.nim.toLowerCase().includes(q) ||
          item.nama.toLowerCase().includes(q) ||
          item.nama_matkul.toLowerCase().includes(q);
        return matchStatus && matchQuery;
      })
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.id - a.id);
  }, [usulan, filterStatus, search]);

  if (schemaError) {
    return (
      <div className="card" style={{ padding: "1.5rem" }}>
        <div className="alert alert-warning" style={{ marginBottom: 0 }}>
          <span>
            Fitur Usulan Mata Kuliah SP belum aktif di database. Jalankan{" "}
            <code>supabase/patch55_sp_usulan_matkul.sql</code> dan{" "}
            <code>supabase/patch56_sp_alur_usulan_dan_kontrol_penuh_admin.sql</code> di Supabase SQL Editor lalu muat
            ulang halaman ini. ({schemaError})
          </span>
        </div>
      </div>
    );
  }

  const handleExport = () => {
    if (filtered.length === 0) return;
    const rows = filtered.map((item, idx) => ({
      No: idx + 1,
      "Waktu Usulan": formatWIBDateTime(item.created_at).full,
      NIM: item.nim,
      "Nama Mahasiswa": item.nama,
      Kelas: item.kelas,
      "Mata Kuliah Diusulkan": item.nama_matkul,
      "SKS Usulan": item.sks_usulan,
      "Catatan Mahasiswa": item.catatan || "-",
      Status: STATUS_BADGE[item.status].label,
      "Catatan Admin": item.catatan_admin || "-",
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Usulan Matkul SP");
    XLSX.writeFile(wb, `usulan_matkul_sp_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const confirmDelete = (item: SpUsulanItem) => {
    setModal({
      isOpen: true,
      type: "danger",
      title: "Hapus Usulan Mata Kuliah SP",
      message: `Hapus usulan "${item.nama_matkul}" dari ${item.nama} (${item.nim})? Tindakan ini tidak dapat dibatalkan.`,
      confirmText: "Ya, Hapus",
      onConfirm: async () => {
        setModal((prev) => ({ ...prev, isOpen: false }));
        await onDeleteUsulan(item.id);
      },
    });
  };

  const pendingCount = usulan.filter((u) => u.status === "pending").length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {ringkasan.length > 0 && (
        <div className="card" style={{ padding: "1.25rem 1.5rem" }}>
          <h3 style={{ margin: "0 0 0.75rem", fontSize: "1rem", fontWeight: 700 }}>
            Ringkasan Mata Kuliah Paling Banyak Diusulkan
          </h3>
          <div style={{ width: "100%", overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem", textAlign: "left" }}>
              <thead>
                <tr style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "1.5px solid var(--border-color)" }}>
                  <th style={{ padding: "7px 8px" }}>Mata Kuliah</th>
                  <th style={{ padding: "7px 8px", textAlign: "center", whiteSpace: "nowrap" }}>Total Pengusul</th>
                  <th style={{ padding: "7px 8px", textAlign: "center", whiteSpace: "nowrap" }}>Menunggu</th>
                </tr>
              </thead>
              <tbody>
                {ringkasan.slice(0, 10).map((r) => (
                  <tr key={r.nama_matkul} style={{ borderBottom: "1px solid var(--border-color)" }}>
                    <td style={{ padding: "6px 8px", fontWeight: 700 }}>{r.nama_matkul}</td>
                    <td style={{ padding: "6px 8px", textAlign: "center" }}>{r.jumlah_pengusul}</td>
                    <td
                      style={{
                        padding: "6px 8px",
                        textAlign: "center",
                        fontWeight: 700,
                        color: r.jumlah_pending > 0 ? "#b45309" : "var(--text-muted)",
                      }}
                    >
                      {r.jumlah_pending}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card" style={{ padding: "1.5rem" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
            marginBottom: "1rem",
          }}
        >
          <div>
            <h2 style={{ fontSize: "1.15rem", fontWeight: 700, margin: 0 }}>
              Usulan Mata Kuliah SP ({usulan.length})
            </h2>
            <p style={{ color: "var(--text-muted)", fontSize: "0.83rem", margin: "0.2rem 0 0" }}>
              Menunggu keputusan admin: <strong style={{ color: "#b45309" }}>{pendingCount}</strong> (Mahasiswa pengusul
              tertahan sampai di-ACC atau ditolak)
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleExport}
            disabled={filtered.length === 0}
          >
            Ekspor Excel Usulan ({filtered.length})
          </button>
        </div>

        <div style={{ display: "flex", gap: "0.75rem", marginBottom: "1rem", flexWrap: "wrap" }}>
          <input
            type="text"
            className="form-control"
            style={{ flex: 1, minWidth: 220 }}
            placeholder="Cari NIM, nama mahasiswa, atau mata kuliah..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="form-control"
            style={{ width: 200 }}
            value={filterStatus}
            onChange={(e) =>
              setFilterStatus(e.target.value as "all" | "pending" | "approved" | "rejected")
            }
          >
            <option value="all">Semua ({usulan.length})</option>
            <option value="pending">Menunggu ({pendingCount})</option>
            <option value="approved">Disetujui</option>
            <option value="rejected">Ditolak</option>
          </select>
        </div>

        <div style={{ width: "100%", overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem", textAlign: "left" }}>
            <thead>
              <tr style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "2px solid var(--border-color)" }}>
                <th style={{ padding: "8px", whiteSpace: "nowrap" }}>Waktu</th>
                <th style={{ padding: "8px" }}>Pengusul</th>
                <th style={{ padding: "8px" }}>Mata Kuliah &amp; SKS</th>
                <th style={{ padding: "8px" }}>Catatan</th>
                <th style={{ padding: "8px", textAlign: "center" }}>Status</th>
                <th style={{ padding: "8px", textAlign: "center", width: 175 }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)" }}>
                    Tidak ada usulan mata kuliah SP pada filter ini.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const badge = STATUS_BADGE[item.status];
                  return (
                    <tr key={item.id} style={{ borderBottom: "1px solid var(--border-color)" }}>
                      <td style={{ padding: "8px", whiteSpace: "nowrap", fontSize: "0.76rem" }}>
                        {formatWIBDateTime(item.created_at).full}
                      </td>
                      <td style={{ padding: "8px" }}>
                        <div style={{ fontWeight: 700, fontFamily: "var(--font-mono)" }}>{item.nim}</div>
                        <div style={{ fontWeight: 600 }}>{item.nama}</div>
                        <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>Kelas {item.kelas}</div>
                      </td>
                      <td style={{ padding: "8px" }}>
                        <div style={{ fontWeight: 700 }}>{item.nama_matkul}</div>
                        <div style={{ fontSize: "0.75rem", color: "#1d4ed8", fontWeight: 700 }}>
                          {item.sks_usulan} SKS
                        </div>
                      </td>
                      <td style={{ padding: "8px", fontSize: "0.78rem", color: "var(--text-body)", maxWidth: 230 }}>
                        {item.catatan || "-"}
                        {item.catatan_admin ? (
                          <div style={{ marginTop: "4px", fontSize: "0.74rem", color: "var(--text-muted)" }}>
                            <strong>Admin:</strong> {item.catatan_admin}
                          </div>
                        ) : null}
                      </td>
                      <td style={{ padding: "8px", textAlign: "center" }}>
                        <span
                          style={{
                            fontSize: "0.72rem",
                            fontWeight: 800,
                            padding: "2px 8px",
                            borderRadius: "var(--radius-full)",
                            backgroundColor: badge.bg,
                            color: badge.color,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {badge.label}
                        </span>
                        {item.resolved_at && (
                          <div style={{ fontSize: "0.69rem", color: "var(--text-muted)", marginTop: "3px" }}>
                            {formatWIBDateTime(item.resolved_at).date}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: "8px", textAlign: "center" }}>
                        {item.status === "pending" ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              style={{ fontSize: "0.72rem", whiteSpace: "nowrap" }}
                              onClick={() => {
                                setActionItem(item);
                                setActionMode("approve_add");
                              }}
                            >
                              ACC &amp; Buka Matkul
                            </button>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px" }}>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger"
                                style={{ fontSize: "0.72rem" }}
                                onClick={() => {
                                  setActionItem(item);
                                  setActionMode("reject");
                                }}
                              >
                                Tolak
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-secondary"
                                style={{ fontSize: "0.72rem" }}
                                onClick={() => confirmDelete(item)}
                              >
                                Hapus
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px" }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              style={{ fontSize: "0.72rem" }}
                              onClick={() => {
                                setActionItem(item);
                                setActionMode("edit");
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger"
                              style={{ fontSize: "0.72rem" }}
                              onClick={() => confirmDelete(item)}
                            >
                              Hapus
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <SpUsulanActionModal
        item={actionItem}
        mode={actionMode}
        onClose={() => setActionItem(null)}
        onConfirm={onTindakLanjuti}
      />

      <AdminModal modal={modal} onClose={() => setModal((prev) => ({ ...prev, isOpen: false }))} />
    </div>
  );
}
