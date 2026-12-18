"use client";

import { useState, useRef } from "react";
import * as XLSX from "xlsx";
import { parseSpOfferingsImportRows, SpImportPayloadItem } from "@/lib/sp-adapter";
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
  onAddSchedule: (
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
  onAddSchedule,
  onDeleteSchedule,
  onImportOfferings,
}: SpOfferingManagerProps) {
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [kodeMk, setKodeMk] = useState("");
  const [nama, setNama] = useState("");
  const [kelas, setKelas] = useState("A");
  const [sks, setSks] = useState(2);
  const [kuota, setKuota] = useState(40);
  const [saving, setSaving] = useState(false);

  const [schedOffering, setSchedOffering] = useState<SpOffering | null>(null);
  const [hari, setHari] = useState("Senin");
  const [jamMulai, setJamMulai] = useState("08:00");
  const [jamSelesai, setJamSelesai] = useState("09:40");
  const [ruang, setRuang] = useState("");

  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
    setEditId(null);
    setKodeMk("");
    setNama("");
    setKelas("A");
    setSks(2);
    setKuota(40);
    setShowForm(true);
  };

  const openEdit = (off: SpOffering) => {
    setEditId(off.id);
    setKodeMk(off.kode_mk || "");
    setNama(off.nama);
    setKelas(off.kelas || "A");
    setSks(off.sks);
    setKuota(off.kuota);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nama.trim()) return;
    setSaving(true);
    try {
      await onUpsertOffering(editId, kodeMk.trim(), nama.trim(), kelas.trim() || "A", sks, kuota);
      setShowForm(false);
    } finally {
      setSaving(false);
    }
  };

  const handleAddSched = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedOffering) return;
    setSaving(true);
    try {
      await onAddSchedule(schedOffering.id, hari, `${jamMulai}:00`, `${jamSelesai}:00`, ruang.trim());
      setSchedOffering(null);
    } finally {
      setSaving(false);
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: "" });
      const parsed = parseSpOfferingsImportRows(rows);
      if (parsed.length > 0) {
        await onImportOfferings(parsed);
      }
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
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
            Atur bobot SKS (1-6), kuota kelas, dan jadwal perkuliahan SP.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: "none" }}
            onChange={handleFileImport}
          />
          <button
            type="button"
            className="btn btn-secondary"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            title="Kolom: Kode MK, Nama, Kelas, SKS, Kuota, Hari, Jam, Ruang"
          >
            {importing ? "Mengimpor..." : "Impor Excel/CSV SP"}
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
                  <td style={{ padding: "8px", textAlign: "center" }}>
                    <strong>{off.terisi}</strong> / {off.kuota}{" "}
                    <span style={{ fontSize: "0.75rem", color: off.sisa <= 0 ? "#b91c1c" : "#15803d" }}>
                      (Sisa {off.sisa})
                    </span>
                  </td>
                  <td style={{ padding: "8px", fontSize: "0.78rem" }}>
                    {off.jadwal?.length > 0 ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                        {off.jadwal.map((j) => (
                          <div key={j.id || `${j.hari}-${j.jam_mulai}`} style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                            <span>
                              {j.hari}, {formatJam(j.jam_mulai)}-{formatJam(j.jam_selesai)}
                              {j.ruang ? ` (${j.ruang})` : ""}
                            </span>
                            {j.id && (
                              <button
                                type="button"
                                onClick={() => void onDeleteSchedule(j.id as number)}
                                style={{
                                  border: "none",
                                  background: "none",
                                  color: "#b91c1c",
                                  cursor: "pointer",
                                  fontWeight: 700,
                                  fontSize: "0.75rem",
                                }}
                                title="Hapus jadwal"
                              >
                                x
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span style={{ color: "var(--text-muted)" }}>Belum ada jadwal</span>
                    )}
                    <button
                      type="button"
                      onClick={() => setSchedOffering(off)}
                      style={{
                        marginTop: "4px",
                        fontSize: "0.72rem",
                        padding: "2px 6px",
                        borderRadius: 4,
                        border: "1px solid var(--border-color)",
                        backgroundColor: "#f8fafc",
                        cursor: "pointer",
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
                        onClick={() => void onDeleteOffering(off.id)}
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

      {/* Modal Tambah/Edit Matkul SP */}
      {showForm && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15, 23, 42, 0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 99999,
            padding: "1rem",
          }}
        >
          <div className="card" style={{ width: "100%", maxWidth: 460, padding: "1.5rem", backgroundColor: "#ffffff" }}>
            <h3 style={{ marginTop: 0, fontSize: "1.1rem", fontWeight: 800 }}>
              {editId ? "Edit Mata Kuliah SP" : "Tambah Mata Kuliah SP"}
            </h3>
            <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <div>
                <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Kode MK (Opsional)</label>
                <input
                  type="text"
                  className="form-control"
                  value={kodeMk}
                  onChange={(e) => setKodeMk(e.target.value)}
                  placeholder="Contoh: AGT-301"
                />
              </div>
              <div>
                <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Nama Mata Kuliah</label>
                <input
                  type="text"
                  className="form-control"
                  required
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  placeholder="Contoh: Biokimia Tanaman"
                />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.5rem" }}>
                <div>
                  <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Kelas</label>
                  <input
                    type="text"
                    className="form-control"
                    value={kelas}
                    onChange={(e) => setKelas(e.target.value.toUpperCase())}
                  />
                </div>
                <div>
                  <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Bobot SKS</label>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    required
                    className="form-control"
                    value={sks}
                    onChange={(e) => setSks(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Kuota</label>
                  <input
                    type="number"
                    min={0}
                    required
                    className="form-control"
                    value={kuota}
                    onChange={(e) => setKuota(Number(e.target.value))}
                  />
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "0.5rem" }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)} disabled={saving}>
                  Batal
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tambah Jadwal SP */}
      {schedOffering && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15, 23, 42, 0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 99999,
            padding: "1rem",
          }}
        >
          <div className="card" style={{ width: "100%", maxWidth: 420, padding: "1.5rem", backgroundColor: "#ffffff" }}>
            <h3 style={{ marginTop: 0, fontSize: "1.05rem", fontWeight: 800 }}>
              Tambah Jadwal: {schedOffering.nama} ({schedOffering.kelas})
            </h3>
            <form onSubmit={handleAddSched} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <div>
                <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Hari</label>
                <select className="form-control" value={hari} onChange={(e) => setHari(e.target.value)}>
                  {["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"].map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                <div>
                  <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Jam Mulai</label>
                  <input type="time" className="form-control" value={jamMulai} onChange={(e) => setJamMulai(e.target.value)} required />
                </div>
                <div>
                  <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Jam Selesai</label>
                  <input type="time" className="form-control" value={jamSelesai} onChange={(e) => setJamSelesai(e.target.value)} required />
                </div>
              </div>
              <div>
                <label style={{ fontSize: "0.8rem", fontWeight: 700 }}>Ruang (Opsional)</label>
                <input
                  type="text"
                  className="form-control"
                  value={ruang}
                  onChange={(e) => setRuang(e.target.value)}
                  placeholder="Contoh: R. 201"
                />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "0.5rem" }}>
                <button type="button" className="btn btn-secondary" onClick={() => setSchedOffering(null)} disabled={saving}>
                  Batal
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? "Menyimpan..." : "Simpan Jadwal"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
