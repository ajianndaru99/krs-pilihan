"use client";

import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import {
  normalizeSpAdminStatus,
  parseSpOfferingsData,
  parseSpPendaftarData,
  parseSpUsulanData,
} from "@/lib/sp-adapter";
import type { SpImportPayloadItem } from "@/lib/sp-import";
import { SpPortalSection } from "./SpPortalSection";
import { SpOfferingManager } from "./SpOfferingManager";
import { SpPendaftarList } from "./SpPendaftarList";
import { SpUsulanList } from "./SpUsulanList";
import type { AdminModalType } from "@/components/admin/AdminModal";
import type {
  SpAdminStatus,
  SpOffering,
  SpPendaftarItem,
  SpUsulanItem,
  SpUsulanRingkasan,
} from "@/lib/sp-types";

export type SpAdminTab = "sp_portal" | "sp_offerings" | "sp_pendaftar" | "sp_usulan";

interface SpAdminSectionProps {
  tab: SpAdminTab;
  refreshSignal?: number;
  onStatusUpdated?: (nextStatus: SpAdminStatus | null) => void;
  showPopup: (type: AdminModalType, title: string, message: string) => void;
}

function getRpcError(error: { message: string } | null, data: unknown, fallback: string): string | null {
  if (error) return error.message;
  const res = data as { ok?: boolean; error?: string } | null;
  if (res?.ok === false) return res.error || fallback;
  return null;
}

export function SpAdminSection({ tab, refreshSignal = 0, onStatusUpdated, showPopup }: SpAdminSectionProps) {
  const [status, setStatus] = useState<SpAdminStatus | null>(null);
  const [offerings, setOfferings] = useState<SpOffering[]>([]);
  const [pendaftar, setPendaftar] = useState<SpPendaftarItem[]>([]);
  const [usulan, setUsulan] = useState<SpUsulanItem[]>([]);
  const [usulanRingkasan, setUsulanRingkasan] = useState<SpUsulanRingkasan[]>([]);
  const [usulanSchemaError, setUsulanSchemaError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState<string | null>(null);

  const loadSpData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [stRes, offRes, pendRes] = await Promise.all([
        supabase.rpc("admin_sp_status"),
        supabase.rpc("admin_sp_list_offerings"),
        supabase.rpc("admin_sp_list_pendaftar"),
      ]);

      const firstErr = stRes.error || offRes.error || pendRes.error;
      if (firstErr) {
        setSchemaMissing(firstErr.message);
        return;
      }
      setSchemaMissing(null);
      const normalized = normalizeSpAdminStatus(stRes.data);
      setStatus(normalized);
      onStatusUpdated?.(normalized);
      setOfferings(parseSpOfferingsData(offRes.data));
      setPendaftar(parseSpPendaftarData(pendRes.data));

      // Muat usulan matkul SP terpisah agar patch55 belum aktif tidak mengganggu tab SP lain
      const usulanRes = await supabase.rpc("admin_sp_list_usulan");
      if (usulanRes.error) {
        setUsulanSchemaError(usulanRes.error.message);
        setUsulan([]);
        setUsulanRingkasan([]);
      } else {
        const resObj = usulanRes.data as { ok?: boolean; error?: string } | null;
        if (resObj && resObj.ok === false) {
          setUsulanSchemaError(resObj.error || "Gagal memuat usulan matkul SP.");
        } else {
          setUsulanSchemaError(null);
          const parsedUsulan = parseSpUsulanData(usulanRes.data);
          setUsulan(parsedUsulan.usulan);
          setUsulanRingkasan(parsedUsulan.ringkasan);
        }
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onStatusUpdated]);

  useEffect(() => {
    void loadSpData(false);
  }, [loadSpData, refreshSignal]);

  const handleSaveSettings = async (payload: {
    mode: "manual" | "scheduled";
    manualOpen: boolean;
    openIso: string | null;
    closeIso: string | null;
    note: string | null;
    minSks: number;
    maxSks: number;
  }) => {
    const { data, error } = await supabase.rpc("admin_sp_atur_portal", {
      p_mode: payload.mode,
      p_manual_open: payload.mode === "manual" ? payload.manualOpen : null,
      p_open_at: payload.openIso,
      p_close_at: payload.closeIso,
      p_note: payload.note,
      p_min_sks: payload.minSks,
      p_max_sks: payload.maxSks,
    });
    const err = getRpcError(error, data, "Gagal menyimpan pengaturan portal SP.");
    if (err) {
      showPopup("danger", "Gagal", err);
      return;
    }
    await loadSpData(true);
    showPopup("success", "Tersimpan", "Pengaturan portal dan batas SKS SP berhasil diperbarui.");
  };

  const handleUpsertOffering = async (
    id: number | null,
    kodeMk: string,
    nama: string,
    kelas: string,
    sks: number,
    kuota: number
  ) => {
    const { data, error } = await supabase.rpc("admin_sp_upsert_offering", {
      p_id: id,
      p_kode_mk: kodeMk || null,
      p_nama: nama,
      p_kelas: kelas,
      p_sks: sks,
      p_kuota: kuota,
    });
    const err = getRpcError(error, data, "Gagal menyimpan mata kuliah SP.");
    if (err) {
      showPopup("danger", "Gagal", err);
      return;
    }
    await loadSpData(true);
    showPopup("success", "Tersimpan", `Mata kuliah SP "${nama}" (${sks} SKS) berhasil disimpan.`);
  };

  const handleDeleteOffering = async (id: number) => {
    const { data, error } = await supabase.rpc("admin_sp_delete_offering", { p_id: id });
    const err = getRpcError(error, data, "Gagal menghapus mata kuliah SP.");
    if (err) {
      showPopup("danger", "Gagal", err);
      return;
    }
    await loadSpData(true);
    showPopup("success", "Terhapus", "Mata kuliah SP berhasil dihapus.");
  };

  const handleAddSchedule = async (
    offeringId: number,
    hari: string,
    jamMulai: string,
    jamSelesai: string,
    ruang: string
  ) => {
    const { data, error } = await supabase.rpc("admin_sp_add_schedule", {
      p_offering_id: offeringId,
      p_hari: hari,
      p_jam_mulai: jamMulai,
      p_jam_selesai: jamSelesai,
      p_ruang: ruang || null,
    });
    const err = getRpcError(error, data, "Gagal menambah jadwal SP.");
    if (err) {
      showPopup("danger", "Gagal", err);
      return;
    }
    await loadSpData(true);
  };

  const handleDeleteSchedule = async (scheduleId: number) => {
    const { data, error } = await supabase.rpc("admin_sp_delete_schedule", { p_schedule_id: scheduleId });
    const err = getRpcError(error, data, "Gagal menghapus jadwal SP.");
    if (err) {
      showPopup("danger", "Gagal", err);
      return;
    }
    await loadSpData(true);
  };

  const handleImportOfferings = async (items: SpImportPayloadItem[]) => {
    const { data, error } = await supabase.rpc("admin_sp_import_offerings", { p_items: items });
    const err = getRpcError(error, data, "Gagal mengimpor mata kuliah SP.");
    if (err) {
      throw new Error(err);
    }
    const res = data as { inserted?: number; updated?: number } | null;
    await loadSpData(true);
    showPopup(
      "success",
      "Impor SP Berhasil",
      `${res?.inserted ?? 0} matkul SP ditambahkan, ${res?.updated ?? 0} diperbarui.`
    );
  };

  const handleToggleBayar = async (nim: string, nextPaid: boolean) => {
    const { data, error } = await supabase.rpc("admin_sp_tandai_bayar", {
      p_nim: nim,
      p_sudah_bayar: nextPaid,
      p_payment_note: null,
    });
    const err = getRpcError(error, data, "Gagal mengubah status pembayaran SP.");
    if (err) {
      showPopup("danger", "Gagal", err);
      return;
    }
    await loadSpData(true);
  };

  const handleUpdatePilihan = async (nim: string, offeringIds: number[], allowOverQuota: boolean) => {
    const { data, error } = await supabase.rpc("admin_sp_ubah_pilihan_mahasiswa", {
      p_nim: nim,
      p_offering_ids: offeringIds,
      p_izinkan_lebih_kuota: allowOverQuota,
    });
    const err = getRpcError(error, data, "Gagal memperbarui pilihan SP mahasiswa.");
    if (err) throw new Error(err);
    await loadSpData(true);
    showPopup("success", "Diperbarui", `Pilihan mata kuliah SP untuk NIM ${nim} berhasil diperbarui.`);
  };

  const handleBatalDaftar = async (nim: string) => {
    const { data, error } = await supabase.rpc("admin_sp_batal_daftar", { p_nim: nim });
    const err = getRpcError(error, data, "Gagal membatalkan pendaftaran SP.");
    if (err) {
      showPopup("danger", "Gagal", err);
      return;
    }
    await loadSpData(true);
    showPopup("success", "Dibatalkan", `Pendaftaran SP untuk NIM ${nim} telah dibatalkan.`);
  };

  const handleTindakLanjutiUsulan = async (payload: {
    id: number;
    status: "approved" | "rejected";
    catatanAdmin: string;
    tambahKeOfferings: boolean;
    kelas: string;
    kuota: number;
  }) => {
    const { data, error } = await supabase.rpc("admin_sp_tindaklanjuti_usulan", {
      p_id: payload.id,
      p_status: payload.status,
      p_catatan_admin: payload.catatanAdmin || null,
      p_tambah_ke_offerings: payload.tambahKeOfferings,
      p_kelas: payload.kelas,
      p_kuota: payload.kuota,
    });
    const err = getRpcError(error, data, "Gagal menindaklanjuti usulan mata kuliah SP.");
    if (err) throw new Error(err);
    const res = data as { message?: string } | null;
    await loadSpData(true);
    showPopup("success", "Usulan Diproses", res?.message || "Status usulan mata kuliah SP diperbarui.");
  };

  if (schemaMissing) {
    return (
      <div className="card" style={{ padding: "1.5rem" }}>
        <div className="alert alert-warning" style={{ marginBottom: 0 }}>
          <span>
            Database Semester Pendek belum diaktifkan. Jalankan file{" "}
            <code>supabase/patch54_semester_pendek.sql</code> di Supabase SQL Editor terlebih dahulu, lalu muat ulang halaman ini. ({schemaMissing})
          </span>
        </div>
      </div>
    );
  }

  if (loading && !status) {
    return (
      <div className="card" style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)" }}>
        Memuat data Semester Pendek...
      </div>
    );
  }

  return (
    <div>
      {tab === "sp_portal" && (
        <SpPortalSection
          status={status}
          onSaveSettings={handleSaveSettings}
        />
      )}

      {tab === "sp_offerings" && (
        <SpOfferingManager
          offerings={offerings}
          onUpsertOffering={handleUpsertOffering}
          onDeleteOffering={handleDeleteOffering}
          onAddSchedule={handleAddSchedule}
          onDeleteSchedule={handleDeleteSchedule}
          onImportOfferings={handleImportOfferings}
        />
      )}

      {tab === "sp_pendaftar" && (
        <SpPendaftarList
          pendaftar={pendaftar}
          offerings={offerings}
          minSks={status?.min_sks ?? 1}
          maxSks={status?.max_sks ?? 6}
          onToggleBayar={handleToggleBayar}
          onUpdatePilihan={handleUpdatePilihan}
          onBatalDaftar={handleBatalDaftar}
        />
      )}

      {tab === "sp_usulan" && (
        <SpUsulanList
          usulan={usulan}
          ringkasan={usulanRingkasan}
          schemaError={usulanSchemaError}
          onTindakLanjuti={handleTindakLanjutiUsulan}
        />
      )}
    </div>
  );
}
