"use client";

import { supabase } from "@/lib/supabase";
import type { SpImportPayloadItem } from "@/lib/sp-import";
import type { UseSpAdminDataResult } from "@/lib/use-sp-admin";
import type { MasterStudentItem } from "@/lib/types";
import { SpPortalSection } from "./SpPortalSection";
import { SpOfferingManager } from "./SpOfferingManager";
import { SpPendaftarList } from "./SpPendaftarList";
import { SpUsulanList } from "./SpUsulanList";
import type { SpUsulanConfirmPayload } from "./SpUsulanActionModal";
import type { AdminModalType } from "@/components/admin/AdminModal";

export type SpAdminTab = "sp_portal" | "sp_offerings" | "sp_pendaftar" | "sp_usulan";

interface SpAdminSectionProps {
  tab: SpAdminTab;
  spData: UseSpAdminDataResult;
  masterStudents: MasterStudentItem[];
  onMasterStudentChanged: () => Promise<void> | void;
  showPopup: (type: AdminModalType, title: string, message: string) => void;
}

function getRpcError(error: { message: string } | null, data: unknown, fallback: string): string | null {
  if (error) return error.message;
  const res = data as { ok?: boolean; error?: string } | null;
  if (res?.ok === false) return res.error || fallback;
  return null;
}

function isMissingRpcError(error: { code?: string; message?: string } | null, fnName: string): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST202" ||
    Boolean(error.message && error.message.toLowerCase().includes(fnName.toLowerCase()))
  );
}

export function SpAdminSection({
  tab,
  spData,
  masterStudents,
  onMasterStudentChanged,
  showPopup,
}: SpAdminSectionProps) {
  const {
    spStatus: status,
    spOfferings: offerings,
    spPendaftar: pendaftar,
    spUsulan: usulan,
    spUsulanRingkasan: usulanRingkasan,
    spLoading: loading,
    spSchemaMissing: schemaMissing,
    spUsulanSchemaError: usulanSchemaError,
    refreshSpAll,
    applyOptimisticPayment,
  } = spData;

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
    await refreshSpAll(true);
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
    await refreshSpAll(true);
    showPopup("success", "Tersimpan", `Mata kuliah SP "${nama}" (${sks} SKS) berhasil disimpan.`);
  };

  const handleDeleteOffering = async (id: number) => {
    const { data, error } = await supabase.rpc("admin_sp_delete_offering", { p_id: id });
    const err = getRpcError(error, data, "Gagal menghapus mata kuliah SP.");
    if (err) {
      showPopup("danger", "Gagal", err);
      return;
    }
    await refreshSpAll(true);
    showPopup("success", "Terhapus", "Mata kuliah SP berhasil dihapus.");
  };

  const handleUpsertSchedule = async (
    scheduleId: number | null,
    offeringId: number,
    hari: string,
    jamMulai: string,
    jamSelesai: string,
    ruang: string
  ) => {
    if (scheduleId === null) {
      const { data, error } = await supabase.rpc("admin_sp_add_schedule", {
        p_offering_id: offeringId,
        p_hari: hari,
        p_jam_mulai: jamMulai,
        p_jam_selesai: jamSelesai,
        p_ruang: ruang || null,
      });
      const err = getRpcError(error, data, "Gagal menambah jadwal SP.");
      if (err) throw new Error(err);
      await refreshSpAll(true);
      return;
    }

    const { data, error } = await supabase.rpc("admin_sp_upsert_schedule", {
      p_schedule_id: scheduleId,
      p_offering_id: offeringId,
      p_hari: hari,
      p_jam_mulai: jamMulai,
      p_jam_selesai: jamSelesai,
      p_ruang: ruang || null,
    });
    if (isMissingRpcError(error, "admin_sp_upsert_schedule")) {
      throw new Error(
        "Jalankan supabase/patch56_sp_alur_usulan_dan_kontrol_penuh_admin.sql di Supabase SQL Editor untuk mengaktifkan fitur edit jadwal SP."
      );
    }
    const err = getRpcError(error, data, "Gagal memperbarui jadwal SP.");
    if (err) throw new Error(err);
    await refreshSpAll(true);
  };

  const handleDeleteSchedule = async (scheduleId: number) => {
    const { data, error } = await supabase.rpc("admin_sp_delete_schedule", { p_schedule_id: scheduleId });
    const err = getRpcError(error, data, "Gagal menghapus jadwal SP.");
    if (err) {
      showPopup("danger", "Gagal", err);
      return;
    }
    await refreshSpAll(true);
  };

  const handleImportOfferings = async (items: SpImportPayloadItem[]) => {
    const { data, error } = await supabase.rpc("admin_sp_import_offerings", { p_items: items });
    const err = getRpcError(error, data, "Gagal mengimpor mata kuliah SP.");
    if (err) throw new Error(err);
    const res = data as { inserted?: number; updated?: number } | null;
    await refreshSpAll(true);
    showPopup(
      "success",
      "Impor SP Berhasil",
      `${res?.inserted ?? 0} matkul SP ditambahkan, ${res?.updated ?? 0} diperbarui.`
    );
  };

  const handleToggleBayar = async (nim: string, nextPaid: boolean) => {
    applyOptimisticPayment(nim, nextPaid);
    const { data, error } = await supabase.rpc("admin_sp_tandai_bayar", {
      p_nim: nim,
      p_sudah_bayar: nextPaid,
      p_payment_note: null,
    });
    const err = getRpcError(error, data, "Gagal mengubah status pembayaran SP.");
    if (err) {
      await refreshSpAll(true);
      showPopup("danger", "Gagal", err);
      return;
    }
    await refreshSpAll(true);
  };

  const handleSaveEditPendaftar = async (payload: {
    nim: string;
    nama: string;
    kelas: string;
    sudahBayar: boolean;
    paymentNote: string;
  }) => {
    const { error: updErr } = await supabase.rpc("admin_update_student", {
      p_nim: payload.nim,
      p_nama: payload.nama,
      p_kelas: payload.kelas,
    });
    if (updErr) {
      const { error: impErr } = await supabase.rpc("admin_import_students", {
        p_students: [{ nim: payload.nim, nama: payload.nama, kelas: payload.kelas || undefined }],
      });
      if (impErr) throw new Error(impErr.message);
    }

    applyOptimisticPayment(payload.nim, payload.sudahBayar, payload.paymentNote);
    const { data, error } = await supabase.rpc("admin_sp_tandai_bayar", {
      p_nim: payload.nim,
      p_sudah_bayar: payload.sudahBayar,
      p_payment_note: payload.paymentNote,
    });
    const err = getRpcError(error, data, "Gagal menyimpan status pembayaran SP.");
    if (err) {
      await refreshSpAll(true);
      throw new Error(err);
    }

    await Promise.all([Promise.resolve(onMasterStudentChanged()), refreshSpAll(true)]);
    showPopup("success", "Tersimpan", `Data & status pembayaran SP untuk ${payload.nama} (${payload.nim}) diperbarui.`);
  };

  const handleManualEnroll = async (payload: {
    nim: string;
    namaBaru: string;
    kelasBaru: string;
    offeringIds: number[];
    sudahBayar: boolean;
    paymentNote: string;
    allowOverQuota: boolean;
    allowOverSks: boolean;
  }) => {
    const existsInMaster = masterStudents.some((s) => s.nim === payload.nim);
    if (!existsInMaster || payload.namaBaru) {
      const { error: impErr } = await supabase.rpc("admin_import_students", {
        p_students: [
          {
            nim: payload.nim,
            nama: payload.namaBaru,
            kelas: payload.kelasBaru || undefined,
          },
        ],
      });
      if (impErr) throw new Error(impErr.message);
    }

    const { data, error } = await supabase.rpc("admin_sp_daftarkan_manual", {
      p_nim: payload.nim,
      p_offering_ids: payload.offeringIds,
      p_sudah_bayar: payload.sudahBayar,
      p_payment_note: payload.paymentNote || null,
      p_izinkan_lebih_kuota: payload.allowOverQuota,
      p_izinkan_lebih_sks: payload.allowOverSks,
    });
    if (isMissingRpcError(error, "admin_sp_daftarkan_manual")) {
      throw new Error(
        "Jalankan supabase/patch56_sp_alur_usulan_dan_kontrol_penuh_admin.sql di Supabase SQL Editor untuk mengaktifkan pendaftaran SP manual oleh admin."
      );
    }
    const err = getRpcError(error, data, "Gagal mendaftarkan mahasiswa ke SP.");
    if (err) throw new Error(err);

    const res = data as { message?: string } | null;
    await Promise.all([Promise.resolve(onMasterStudentChanged()), refreshSpAll(true)]);
    showPopup("success", "Terdaftar", res?.message || `Mahasiswa ${payload.nim} berhasil didaftarkan ke SP.`);
  };

  const handleUpdatePilihan = async (
    nim: string,
    offeringIds: number[],
    allowOverQuota: boolean,
    allowOverSks: boolean
  ) => {
    const { data, error } = await supabase.rpc("admin_sp_ubah_pilihan_mahasiswa", {
      p_nim: nim,
      p_offering_ids: offeringIds,
      p_izinkan_lebih_kuota: allowOverQuota,
      p_izinkan_lebih_sks: allowOverSks,
    });

    if (isMissingRpcError(error, "admin_sp_ubah_pilihan_mahasiswa")) {
      if (allowOverSks) {
        throw new Error(
          "Jalankan supabase/patch56_sp_alur_usulan_dan_kontrol_penuh_admin.sql di Supabase SQL Editor untuk mengaktifkan dispensasi batas SKS."
        );
      }
      const fallbackRes = await supabase.rpc("admin_sp_ubah_pilihan_mahasiswa", {
        p_nim: nim,
        p_offering_ids: offeringIds,
        p_izinkan_lebih_kuota: allowOverQuota,
      });
      const fallbackErr = getRpcError(fallbackRes.error, fallbackRes.data, "Gagal memperbarui pilihan SP mahasiswa.");
      if (fallbackErr) throw new Error(fallbackErr);
    } else {
      const err = getRpcError(error, data, "Gagal memperbarui pilihan SP mahasiswa.");
      if (err) throw new Error(err);
    }

    await refreshSpAll(true);
    showPopup("success", "Diperbarui", `Pilihan mata kuliah SP untuk NIM ${nim} berhasil diperbarui.`);
  };

  const handleBatalDaftar = async (nim: string) => {
    const { data, error } = await supabase.rpc("admin_sp_batal_daftar", { p_nim: nim });
    const err = getRpcError(error, data, "Gagal membatalkan pendaftaran SP.");
    if (err) {
      showPopup("danger", "Gagal", err);
      return;
    }
    await refreshSpAll(true);
    showPopup("success", "Dibatalkan", `Pendaftaran SP untuk NIM ${nim} telah dibatalkan.`);
  };

  const handleTindakLanjutiUsulan = async (payload: SpUsulanConfirmPayload) => {
    const { data, error } = await supabase.rpc("admin_sp_tindaklanjuti_usulan", {
      p_id: payload.id,
      p_status: payload.status,
      p_catatan_admin: payload.catatanAdmin || null,
      p_tambah_ke_offerings: payload.tambahKeOfferings,
      p_kelas: payload.kelas,
      p_kuota: payload.kuota,
      p_kode_mk: payload.kodeMk || null,
      p_nama_resmi: payload.namaResmi || null,
      p_sks_resmi: payload.sksResmi,
    });

    if (isMissingRpcError(error, "admin_sp_tindaklanjuti_usulan") && payload.status !== "pending") {
      const fallbackRes = await supabase.rpc("admin_sp_tindaklanjuti_usulan", {
        p_id: payload.id,
        p_status: payload.status,
        p_catatan_admin: payload.catatanAdmin || null,
        p_tambah_ke_offerings: payload.tambahKeOfferings,
        p_kelas: payload.kelas,
        p_kuota: payload.kuota,
      });
      const fallbackErr = getRpcError(
        fallbackRes.error,
        fallbackRes.data,
        "Gagal menindaklanjuti usulan mata kuliah SP."
      );
      if (fallbackErr) throw new Error(fallbackErr);
      await refreshSpAll(true);
      showPopup("success", "Usulan Diproses", "Status usulan mata kuliah SP berhasil diperbarui.");
      return;
    }

    const err = getRpcError(error, data, "Gagal menindaklanjuti usulan mata kuliah SP.");
    if (err) throw new Error(err);
    const res = data as { message?: string } | null;
    await refreshSpAll(true);
    showPopup("success", "Usulan Diproses", res?.message || "Status usulan mata kuliah SP diperbarui.");
  };

  const handleDeleteUsulan = async (id: number) => {
    const { data, error } = await supabase.rpc("admin_sp_hapus_usulan", { p_id: id });
    if (isMissingRpcError(error, "admin_sp_hapus_usulan")) {
      showPopup(
        "warning",
        "Patch 56 Belum Aktif",
        "Jalankan supabase/patch56_sp_alur_usulan_dan_kontrol_penuh_admin.sql di Supabase SQL Editor untuk menghapus baris usulan."
      );
      return;
    }
    const err = getRpcError(error, data, "Gagal menghapus usulan mata kuliah SP.");
    if (err) {
      showPopup("danger", "Gagal", err);
      return;
    }
    await refreshSpAll(true);
    showPopup("success", "Terhapus", "Usulan mata kuliah SP berhasil dihapus.");
  };

  if (schemaMissing) {
    return (
      <div className="card" style={{ padding: "1.5rem" }}>
        <div className="alert alert-warning" style={{ marginBottom: 0 }}>
          <span>
            Database Semester Pendek belum diaktifkan. Jalankan file{" "}
            <code>supabase/patch54_semester_pendek.sql</code> di Supabase SQL Editor terlebih dahulu, lalu muat ulang
            halaman ini. ({schemaMissing})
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
      {tab === "sp_portal" && <SpPortalSection status={status} onSaveSettings={handleSaveSettings} />}

      {tab === "sp_offerings" && (
        <SpOfferingManager
          offerings={offerings}
          onUpsertOffering={handleUpsertOffering}
          onDeleteOffering={handleDeleteOffering}
          onUpsertSchedule={handleUpsertSchedule}
          onDeleteSchedule={handleDeleteSchedule}
          onImportOfferings={handleImportOfferings}
        />
      )}

      {tab === "sp_pendaftar" && (
        <SpPendaftarList
          pendaftar={pendaftar}
          offerings={offerings}
          masterStudents={masterStudents}
          minSks={status?.min_sks ?? 1}
          maxSks={status?.max_sks ?? 6}
          onToggleBayar={handleToggleBayar}
          onSaveEditPendaftar={handleSaveEditPendaftar}
          onManualEnroll={handleManualEnroll}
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
          onDeleteUsulan={handleDeleteUsulan}
        />
      )}
    </div>
  );
}
