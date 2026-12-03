"use client";

import { useState } from "react";
import * as XLSX from "xlsx";
import { Offering, PendaftarStudentItem } from "@/lib/types";
import { formatWIBDateTime } from "@/lib/admin-adapter";
import { AdminModal, AdminModalState } from "@/components/admin/AdminModal";
import { EditEmailModal } from "./EditEmailModal";
import { EditPilihanModal } from "./EditPilihanModal";

interface PendaftarListProps {
  pendaftar: PendaftarStudentItem[];
  offerings?: Offering[];
  kelasList: string[];
  onBatalDaftar?: (nim: string) => Promise<void>;
  onUpdatePilihan?: (
    nim: string,
    offeringIds: number[],
    allowOverQuota: boolean,
    resetEmailStatus: boolean
  ) => Promise<void>;
  onRefresh?: () => Promise<void>;
  onEmailUpdated?: (nim: string, newEmail: string, emailTerkirim: boolean) => void;
}

type SortField = "nim" | "nama" | "kelas" | "waktu";
type SortOrder = "asc" | "desc";

export function PendaftarList({
  pendaftar,
  offerings = [],
  kelasList,
  onBatalDaftar,
  onUpdatePilihan,
  onRefresh,
  onEmailUpdated,
}: PendaftarListProps) {
  const [search, setSearch] = useState("");
  const [filterKelas, setFilterKelas] = useState("all");
  const [sortField, setSortField] = useState<SortField>("waktu");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [editingStudent, setEditingStudent] = useState<PendaftarStudentItem | null>(null);
  const [editingPilihanStudent, setEditingPilihanStudent] = useState<PendaftarStudentItem | null>(null);
  const [modal, setModal] = useState<AdminModalState>({
    isOpen: false,
    type: "info",
    title: "",
    message: "",
  });

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortOrder(field === "waktu" ? "desc" : "asc");
    }
  };

  const filtered = pendaftar
    .filter((item) => {
      const matchSearch =
        item.nim.toLowerCase().includes(search.toLowerCase()) ||
        item.nama.toLowerCase().includes(search.toLowerCase()) ||
        (item.email ? item.email.toLowerCase().includes(search.toLowerCase()) : false);
      const matchKelas = filterKelas === "all" || item.kelas === filterKelas;
      return matchSearch && matchKelas;
    })
    .sort((a, b) => {
      let cmp = 0;
      if (sortField === "nama") {
        cmp = a.nama.localeCompare(b.nama, "id");
      } else if (sortField === "nim") {
        cmp = a.nim.localeCompare(b.nim, "id", { numeric: true });
      } else if (sortField === "kelas") {
        cmp = (a.kelas || "").localeCompare(b.kelas || "", "id");
      } else if (sortField === "waktu") {
        const timeA = a.registered_at ? new Date(a.registered_at.replace(" ", "T")).getTime() : 0;
        const timeB = b.registered_at ? new Date(b.registered_at.replace(" ", "T")).getTime() : 0;
        cmp = timeA - timeB;
      }
      if (cmp === 0) {
        cmp = a.nim.localeCompare(b.nim, "id", { numeric: true });
      }
      return sortOrder === "asc" ? cmp : -cmp;
    });

  const handleExportExcel = () => {
    if (pendaftar.length === 0) {
      setModal({
        isOpen: true,
        type: "warning",
        title: "Data Masih Kosong",
        message: "Belum ada data pendaftar yang dapat diekspor ke file Excel.",
      });
      return;
    }

    const rows: Record<string, string | number>[] = [];
    pendaftar.forEach((p) => {
      p.pilihan.forEach((opt, oIdx) => {
        rows.push({
          No: rows.length + 1,
          NIM: p.nim,
          Nama: p.nama,
          "Kelas Tetap": p.kelas || "-",
          Email: p.email || "-",
          "Pilihan Ke": oIdx + 1,
          "Mata Kuliah / Proyek": opt.nama,
          Jenis: opt.jenis,
          "Kelas Pilihan": opt.kelas || (opt.jenis === "proyek" ? "Semua" : "A"),
          "Waktu Registrasi": formatWIBDateTime(p.registered_at).full,
        });
      });
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Pendaftar KRS");
    XLSX.writeFile(wb, `pendaftar_krs_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="card" style={{ padding: "1.5rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "1rem",
          marginBottom: "1.25rem",
        }}
      >
        <div>
          <h2 style={{ fontSize: "1.2rem", fontWeight: 700, margin: 0 }}>
            Data Mahasiswa Masuk ({filtered.length} Terpilih / Total {pendaftar.length})
          </h2>
          <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginTop: "0.25rem" }}>
            Daftar seluruh mahasiswa yang telah menyelesaikan pemilihan KRS secara sah.
          </p>
        </div>

        <button type="button" className="btn btn-primary" onClick={handleExportExcel}>
          Ekspor ke Excel (.xlsx)
        </button>
      </div>

      <div style={{ display: "flex", gap: "0.75rem", marginBottom: "1rem", flexWrap: "wrap" }}>
        <input
          type="text"
          className="form-control"
          style={{ flex: 1, minWidth: 220 }}
          placeholder="Cari berdasarkan NIM atau Nama Mahasiswa..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="form-control"
          style={{ width: 180 }}
          value={filterKelas}
          onChange={(e) => setFilterKelas(e.target.value)}
        >
          <option value="all">Semua Kelas Tetap</option>
          {kelasList.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </div>

      <div style={{ width: "100%", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem", textAlign: "left" }}>
          <thead>
            <tr style={{ backgroundColor: "var(--bg-subtle)", borderBottom: "2px solid var(--border-color)" }}>
              <th style={{ padding: "8px 8px", width: 44, textAlign: "center", whiteSpace: "nowrap" }}>No</th>
              <th
                onClick={() => handleSort("nim")}
                style={{ padding: "8px 10px", width: 120, cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
                title="Urutkan NIM"
              >
                <div style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                  <span>NIM</span>
                  <span style={{ fontSize: "0.8rem", color: sortField === "nim" ? "#059669" : "#94a3b8", fontWeight: 800 }}>
                    {sortField === "nim" ? (sortOrder === "asc" ? "▲" : "▼") : "⇅"}
                  </span>
                </div>
              </th>
              <th
                onClick={() => handleSort("nama")}
                style={{ padding: "8px 10px", minWidth: 160, cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
                title="Urutkan Nama Mahasiswa"
              >
                <div style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                  <span>Nama Mahasiswa</span>
                  <span style={{ fontSize: "0.8rem", color: sortField === "nama" ? "#059669" : "#94a3b8", fontWeight: 800 }}>
                    {sortField === "nama" ? (sortOrder === "asc" ? "▲" : "▼") : "⇅"}
                  </span>
                </div>
              </th>
              <th
                onClick={() => handleSort("kelas")}
                style={{ padding: "8px 8px", width: 85, cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
                title="Urutkan Kelas"
              >
                <div style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                  <span>Kelas</span>
                  <span style={{ fontSize: "0.8rem", color: sortField === "kelas" ? "#059669" : "#94a3b8", fontWeight: 800 }}>
                    {sortField === "kelas" ? (sortOrder === "asc" ? "▲" : "▼") : "⇅"}
                  </span>
                </div>
              </th>
              <th style={{ padding: "8px 10px", minWidth: 160, whiteSpace: "nowrap" }}>Email Mahasiswa</th>
              <th style={{ padding: "8px 10px", minWidth: 200, whiteSpace: "nowrap" }}>Mata Kuliah / Proyek Terpilih</th>
              <th
                onClick={() => handleSort("waktu")}
                style={{ padding: "8px 10px", width: 155, cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
                title="Urutkan Waktu Terdaftar"
              >
                <div style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                  <span>Waktu Terdaftar</span>
                  <span style={{ fontSize: "0.8rem", color: sortField === "waktu" ? "#059669" : "#94a3b8", fontWeight: 800 }}>
                    {sortField === "waktu" ? (sortOrder === "desc" ? "▼" : "▲") : "⇅"}
                  </span>
                </div>
              </th>
              {(onBatalDaftar || onUpdatePilihan) && (
                <th style={{ padding: "8px 8px", width: 120, textAlign: "center", whiteSpace: "nowrap" }}>Aksi</th>
              )}
            </tr>
          </thead>
          <tbody>
            {filtered.length > 0 ? (
              filtered.map((item, idx) => (
                <tr key={item.nim} style={{ borderBottom: "1px solid var(--border-color)" }}>
                  <td style={{ padding: "7px 8px", textAlign: "center", color: "var(--text-muted)" }}>{idx + 1}</td>
                  <td style={{ padding: "7px 10px", fontWeight: 700, fontFamily: "var(--font-mono)", fontSize: "0.825rem" }}>
                    {item.nim}
                  </td>
                  <td style={{ padding: "7px 10px", fontWeight: 600 }}>{item.nama}</td>
                  <td style={{ padding: "7px 8px" }}>{item.kelas}</td>
                  <td style={{ padding: "7px 10px", fontSize: "0.825rem", whiteSpace: "nowrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      {item.email && item.email !== "-" ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                          <span style={{ color: "#047857", fontWeight: 600 }}>{item.email}</span>
                          {item.email_terkirim ? (
                            <span style={{ fontSize: "0.72rem", color: "#15803d", fontWeight: 700 }}>
                              Terkirim
                            </span>
                          ) : (
                            <span style={{ fontSize: "0.72rem", color: "#b45309", fontWeight: 700 }}>
                              Belum Terkirim
                            </span>
                          )}
                        </div>
                      ) : (
                        <span style={{ color: "var(--text-muted)", fontStyle: "italic" }}>Tidak ada email</span>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditingStudent(item)}
                        style={{
                          fontSize: "0.725rem",
                          padding: "2px 6px",
                          borderRadius: "4px",
                          border: "1px solid var(--border-color)",
                          backgroundColor: "#f8fafc",
                          cursor: "pointer",
                          fontWeight: 700,
                          color: "var(--text-color)",
                          lineHeight: 1.1,
                        }}
                        title="Edit alamat email mahasiswa ini"
                      >
                        Edit
                      </button>
                    </div>
                  </td>
                  <td style={{ padding: "7px 10px" }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                      {item.pilihan.map((p, pIdx) => (
                        <span
                          key={pIdx}
                          style={{
                            fontSize: "0.75rem",
                            padding: "2px 6px",
                            borderRadius: "var(--radius-sm)",
                            backgroundColor: p.jenis === "matkul" ? "#e0f2fe" : "#fef3c7",
                            color: p.jenis === "matkul" ? "#0369a1" : "#b45309",
                          }}
                        >
                          {p.nama} {p.kelas ? `(Kls ${p.kelas})` : ""}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td style={{ padding: "8px 12px", fontSize: "0.825rem", whiteSpace: "nowrap" }}>
                    {(() => {
                      const timeObj = formatWIBDateTime(item.registered_at);
                      if (timeObj.date === "-") return <span style={{ color: "var(--text-muted)" }}>-</span>;
                      return (
                        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                          <span style={{ fontWeight: 600, color: "var(--text-main)" }}>{timeObj.date}</span>
                          <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                            {timeObj.time}
                          </span>
                        </div>
                      );
                    })()}
                  </td>
                  {(onBatalDaftar || onUpdatePilihan) && (
                    <td style={{ padding: "8px 10px", textAlign: "center" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px", alignItems: "center" }}>
                        {onUpdatePilihan && (
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            style={{ padding: "3px 8px", fontSize: "0.75rem", borderRadius: "var(--radius-sm)", width: "100%" }}
                            onClick={() => setEditingPilihanStudent(item)}
                            title="Hapus atau ganti mata kuliah tertentu tanpa membatalkan semuanya"
                          >
                            Ubah Matkul
                          </button>
                        )}
                        {onBatalDaftar && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger"
                            style={{ padding: "3px 8px", fontSize: "0.75rem", borderRadius: "var(--radius-sm)", width: "100%" }}
                            onClick={() => {
                              setModal({
                                isOpen: true,
                                type: "danger",
                                title: "Batalkan Semua Pilihan",
                                message: `Apakah Anda yakin ingin membatalkan SELURUH pendaftaran untuk ${item.nama} (${item.nim})? Kuota semua mata kuliah akan dikembalikan dan mahasiswa dapat memilih ulang.`,
                                confirmText: "Ya, Batalkan Semua",
                                onConfirm: async () => {
                                  setModal((prev) => ({ ...prev, isOpen: false }));
                                  await onBatalDaftar(item.nim);
                                },
                              });
                            }}
                          >
                            Batalkan Semua
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={onBatalDaftar || onUpdatePilihan ? 8 : 7} style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)" }}>
                  Belum ada data pendaftar yang cocok.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminModal
        modal={modal}
        onClose={() => setModal((prev) => ({ ...prev, isOpen: false }))}
      />

      {editingStudent && (
        <EditEmailModal
          isOpen={Boolean(editingStudent)}
          onClose={() => setEditingStudent(null)}
          nim={editingStudent.nim}
          nama={editingStudent.nama}
          kelas={editingStudent.kelas}
          currentEmail={editingStudent.email}
          onSuccess={(newEmail, emailTerkirim) => {
            editingStudent.email = newEmail;
            editingStudent.email_terkirim = emailTerkirim;
            onEmailUpdated?.(editingStudent.nim, newEmail, emailTerkirim);
            onRefresh?.();
            setModal({
              isOpen: true,
              type: "success",
              title: "Email Berhasil Diperbarui",
              message: `Email mahasiswa ${editingStudent.nama} (${editingStudent.nim}) berhasil diperbarui menjadi "${newEmail}".`,
            });
          }}
        />
      )}

      {onUpdatePilihan && (
        <EditPilihanModal
          isOpen={Boolean(editingPilihanStudent)}
          student={editingPilihanStudent}
          offerings={offerings}
          onClose={() => setEditingPilihanStudent(null)}
          onSave={onUpdatePilihan}
        />
      )}
    </div>
  );
}
