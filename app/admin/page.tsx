"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/lib/supabase";
import {
  Offering,
  AdminSystemStatus,
  AdminPengajuanItem,
  PendaftarStudentItem,
  MasterStudentItem,
  StudentComplaintItem,
  SystemLogItem,
  AdminAlertItem,
  AdminEmailRingkasan,
} from "@/lib/types";
import {
  normalizeAdminStatus,
  parseOfferingsData,
  parsePendaftarData,
  parseExportFallbackPendaftar,
  parsePengajuanData,
  parseKelasData,
  parseMasterStudentsData,
  parseComplaintsData,
  parseLogsData,
  parseAlertsData,
} from "@/lib/admin-adapter";
import { StudentImportRow } from "@/lib/excel-parser";
import { AdminLoginCard } from "@/components/admin/AdminLoginCard";
import { AdminHeader } from "@/components/admin/AdminHeader";
import { OfferingManager } from "@/components/admin/OfferingManager";
import { PendaftarList } from "@/components/admin/PendaftarList";
import { MasterScheduleImport } from "@/components/admin/MasterScheduleImport";
import { StudentImport } from "@/components/admin/StudentImport";
import { AccessRequestsList } from "@/components/admin/AccessRequestsList";
import { ComplaintManager } from "@/components/admin/ComplaintManager";
import { ResetDataModal } from "@/components/admin/ResetDataModal";
import { SystemLogsViewer } from "@/components/admin/SystemLogsViewer";
import { EmailMonitorPanel } from "@/components/admin/EmailMonitorPanel";
import { AdminModal, AdminModalState, AdminModalType } from "@/components/admin/AdminModal";
import { PortalSettingsModal } from "@/components/admin/PortalSettingsModal";
import { SpAdminSection, SpAdminTab } from "@/components/admin/sp/SpAdminSection";
import { normalizeSpAdminStatus } from "@/lib/sp-adapter";
import type { SpAdminStatus } from "@/lib/sp-types";

// Interval 25 detik — cukup fresh untuk monitoring hari H tanpa membebani DB
const ADMIN_POLL_INTERVAL_MS = 25000;

type AdminTab =
  | SpAdminTab
  | "offerings"
  | "pendaftar"
  | "import_jadwal"
  | "import_mahasiswa"
  | "pengajuan"
  | "complaints"
  | "email_monitor"
  | "logs"
  | "batal_reset";

interface SupabaseUserSession {
  email?: string;
}

function getRpcFailure(
  error: { message: string } | null,
  data: unknown,
  fallbackMessage: string
): string | null {
  if (error) return error.message;
  const res = data as { ok?: boolean; error?: string } | null;
  if (res?.ok === false) return res.error || fallbackMessage;
  return null;
}

export default function AdminPage() {
  const [sessionUser, setSessionUser] = useState<SupabaseUserSession | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  // Form Login
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Data Dashboard
  const [activeTab, setActiveTab] = useState<AdminTab>("sp_portal");
  const [portalOpen, setPortalOpen] = useState(false);
  const [status, setStatus] = useState<AdminSystemStatus | null>(null);
  const [spStatus, setSpStatus] = useState<SpAdminStatus | null>(null);
  const [spRefreshSignal, setSpRefreshSignal] = useState(0);
  const [offerings, setOfferings] = useState<Offering[]>([]);
  const [pendaftar, setPendaftar] = useState<PendaftarStudentItem[]>([]);
  const [students, setStudents] = useState<MasterStudentItem[]>([]);
  const [requests, setRequests] = useState<AdminPengajuanItem[]>([]);
  const [complaints, setComplaints] = useState<StudentComplaintItem[]>([]);
  const [logs, setLogs] = useState<SystemLogItem[]>([]);
  const lastAlertIdRef = useRef<number | null>(null);
  const [incomingAlert, setIncomingAlert] = useState<AdminAlertItem | null>(null);
  const [kelasList, setKelasList] = useState<string[]>([]);
  const [emailRingkasan, setEmailRingkasan] = useState<AdminEmailRingkasan | null>(null);
  const [isSendingBatchEmail, setIsSendingBatchEmail] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string>("");
  const [showPortalSettingsModal, setShowPortalSettingsModal] = useState(false);
  const isAdminPollInFlightRef = useRef(false);
  const isInitialLoadDoneRef = useRef(false);
  const isPortalModalOpenRef = useRef(false);

  useEffect(() => {
    isPortalModalOpenRef.current = showPortalSettingsModal;
  }, [showPortalSettingsModal]);

  // Modal Dialog Interaktif Admin
  const [adminModal, setAdminModal] = useState<AdminModalState>({
    isOpen: false,
    type: "info",
    title: "",
    message: "",
  });

  const closeModal = useCallback(() => {
    setAdminModal((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const showAdminPopup = useCallback(
    (
      type: AdminModalType,
      title: string,
      message: string,
      details?: { label: string; value: string }[],
      onConfirm?: () => void
    ) => {
      setAdminModal({
        isOpen: true,
        type,
        title,
        message,
        details,
        onConfirm,
        confirmText: type === "confirm" || type === "danger" ? "Ya, Lanjutkan" : undefined,
        cancelText: "Batal",
      });
    },
    []
  );

  // Muat data statis (master mahasiswa & daftar kelas) hanya saat mount atau setelah perubahan master
  const loadStaticData = useCallback(async () => {
    try {
      const [studRes, kRes] = await Promise.all([
        supabase.rpc("admin_list_students"),
        supabase.rpc("daftar_kelas"),
      ]);

      const parsedStudents = parseMasterStudentsData(studRes.data);
      setStudents(parsedStudents);
      setKelasList(parseKelasData(kRes.data));
    } catch {
      // Abaikan jika gagal memuat data statis; dapat di-refresh manual
    }
  }, []);

  // Muat data dinamis dashboard admin (tanpa data statis master mahasiswa & kelas)
  const loadAdminData = useCallback(async (isSilent = false) => {
    if (!isSilent) setIsRefreshing(true);
    try {
      const [
        stRes,
        offRes,
        pendRes,
        reqRes,
        compRes,
        logRes,
        erRes,
        spStRes,
      ] = await Promise.all([
        supabase.rpc("admin_status"),
        supabase.rpc("admin_list_offerings"),
        supabase.rpc("admin_list_pendaftar"),
        supabase.rpc("admin_list_pengajuan"),
        supabase.rpc("admin_list_complaints").then((r) => r, () => ({ data: null, error: null })),
        supabase.rpc("admin_list_logs", { p_limit: 50 }).then((r) => r, () => ({ data: null, error: null })),
        supabase.rpc("admin_ringkasan_email").then((r) => r, () => ({ data: null, error: null })),
        supabase.rpc("admin_sp_status").then((r) => r, () => ({ data: null, error: null })),
      ]);

      const normalizedSp = normalizeSpAdminStatus(spStRes?.data);
      if (normalizedSp) {
        setSpStatus(normalizedSp);
      }

      // 1. Status sistem
      const normalizedStatus = normalizeAdminStatus(stRes.data);
      if (normalizedStatus) {
        setStatus(normalizedStatus);
        setPortalOpen(normalizedStatus.portal_open);
      }

      // 2. Offerings
      setOfferings(parseOfferingsData(offRes.data));

      // 3. Pendaftar (fallback ke admin_export_pendaftaran hanya bila RPC utama error)
      let pendaftarList = parsePendaftarData(pendRes.data);
      if (pendRes.error && pendaftarList.length === 0) {
        const { data: expData } = await supabase.rpc("admin_export_pendaftaran");
        pendaftarList = parseExportFallbackPendaftar(expData);
      }
      setPendaftar(pendaftarList);

      if (pendaftarList.length > 0) {
        setStatus((prev) => {
          if (!prev) return prev;
          if (prev.sudah_daftar === 0 || !prev.sudah_daftar) {
            return {
              ...prev,
              sudah_daftar: pendaftarList.length,
              total_registered: pendaftarList.length,
            };
          }
          return prev;
        });
      }

      // 4. Pengajuan Akses
      setRequests(parsePengajuanData(reqRes.data));

      // 5. Laporan Kendala Mahasiswa (Complaints)
      if (compRes && !compRes.error && compRes.data) {
        setComplaints(parseComplaintsData(compRes.data));
      }

      // 6. Log Aktivitas Database & Sistem (p_limit: 50)
      if (logRes && !logRes.error && logRes.data) {
        const parsedLogs = parseLogsData(logRes.data);
        setLogs(parsedLogs);
        if (lastAlertIdRef.current === null) {
          const maxLogId = parsedLogs.reduce((max, item) => (item.id > max ? item.id : max), 0);
          lastAlertIdRef.current = maxLogId;
        }
      }

      // 7. Ringkasan Status Email Mahasiswa (Patch 37)
      if (erRes && !erRes.error && erRes.data) {
        const res = erRes.data as { ok?: boolean } & AdminEmailRingkasan;
        if (res.ok !== false) {
          setEmailRingkasan({
            total_daftar: res.total_daftar || 0,
            punya_email: res.punya_email || 0,
            terkirim: res.terkirim || 0,
            belum_terkirim: res.belum_terkirim || 0,
            tanpa_email: res.tanpa_email || 0,
          });
        }
      }

      setLastSyncTime(new Date().toLocaleTimeString("id-ID"));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gagal memuat data admin.";
      if (!isSilent) setActionError(msg);
    } finally {
      if (!isSilent) setIsRefreshing(false);
    }
  }, []);

  // Cek sesi Auth Supabase saat mount (hindari double-fetch antara getSession & onAuthStateChange)
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSessionUser(session?.user || null);
      setCheckingAuth(false);
      if (session?.user && !isInitialLoadDoneRef.current) {
        isInitialLoadDoneRef.current = true;
        loadStaticData();
        loadAdminData();
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSessionUser(session?.user || null);
      if (session?.user) {
        if (!isInitialLoadDoneRef.current) {
          isInitialLoadDoneRef.current = true;
          loadStaticData();
          loadAdminData();
        }
      } else {
        isInitialLoadDoneRef.current = false;
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [loadAdminData, loadStaticData]);

  // Polling data admin & notifikasi log sistem (tunggal & terkoordinasi setiap 25 detik)
  useEffect(() => {
    if (!sessionUser) return;

    const pollAlertsAndData = async () => {
      // Jangan ganggu form modal jadwal portal saat admin sedang memilih waktu
      if (isPortalModalOpenRef.current) return;
      if (isAdminPollInFlightRef.current) return;
      isAdminPollInFlightRef.current = true;
      try {
        // 1. Cek notifikasi peringatan log mental / error terkini
        try {
          const isFirstCursorSync = lastAlertIdRef.current === null;
          const cursorId = lastAlertIdRef.current ?? 0;

          const { data: alertRes, error: alertErr } = await supabase.rpc("admin_get_latest_alerts", {
            p_after_id: cursorId,
          });

          if (!alertErr) {
            const resObj = alertRes as { ok?: boolean; latest_id?: number } | null;
            if (resObj && resObj.ok !== false) {
              if (typeof resObj.latest_id === "number" && resObj.latest_id > cursorId) {
                lastAlertIdRef.current = resObj.latest_id;
              } else if (isFirstCursorSync) {
                lastAlertIdRef.current = typeof resObj.latest_id === "number" ? resObj.latest_id : 0;
              }

              // Pop-up hanya untuk alert pendaftaran mental/error mahasiswa (bukan aktivitas toggle/pengaturan admin)
              if (!isFirstCursorSync) {
                const parsedAlerts = parseAlertsData(alertRes);
                if (parsedAlerts.length > 0) {
                  const firstMentalAlert = parsedAlerts.find(
                    (a) =>
                      a.event_type === "DAFTAR_MENTAL" ||
                      (a.level === "error" && !a.event_type.startsWith("ADMIN_") && a.nim !== "-")
                  );
                  if (firstMentalAlert) {
                    setIncomingAlert(firstMentalAlert);
                  }
                }
              }
            }
          }
        } catch {
          // Abaikan jika RPC alerts belum aktif
        }

        // 2. Muat data dinamis admin (silent refresh)
        await loadAdminData(true);
      } finally {
        isAdminPollInFlightRef.current = false;
      }
    };

    const timer = setInterval(() => {
      // Jeda polling otomatis bila tab browser di latar belakang (hemat kuota koneksi)
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      void pollAlertsAndData();
    }, ADMIN_POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void pollAlertsAndData();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [sessionUser, loadAdminData]);

  // Handler Login Admin
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setActionError(null);
    try {
      const cleanUsername = username.trim();
      const normalizedEmail = cleanUsername.includes("@")
        ? cleanUsername.toLowerCase()
        : `${cleanUsername.toLowerCase()}@admin.local`;

      const { error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password: password.trim(),
      });

      if (error) {
        setActionError("Login admin gagal. Periksa username dan password Anda.");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Terjadi kesalahan saat masuk.";
      setActionError(msg);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setSessionUser(null);
  };

  const isSpMode =
    activeTab === "sp_portal" ||
    activeTab === "sp_offerings" ||
    activeTab === "sp_pendaftar" ||
    activeTab === "sp_usulan";

  // Handler Toggle Portal (otomatis menyesuaikan mode SP atau KRS Pilihan)
  const handleTogglePortal = () => {
    if (isSpMode) {
      const nextSpState = !Boolean(spStatus?.portal_open);
      showAdminPopup(
        nextSpState ? "confirm" : "danger",
        nextSpState ? "Buka Portal Semester Pendek" : "Tutup Portal Semester Pendek",
        nextSpState
          ? "Apakah Anda yakin ingin MEMBUKA portal Semester Pendek (SP)? Mahasiswa dapat langsung masuk dan memilih matkul SP."
          : "Apakah Anda yakin ingin MENUTUP portal Semester Pendek (SP)? Mahasiswa tidak akan dapat mengisi KRS SP baru.",
        undefined,
        async () => {
          const { data, error } = await supabase.rpc("admin_sp_toggle_portal", { p_buka: nextSpState });
          const errMsg = getRpcFailure(error, data, "Gagal mengubah status portal SP.");
          if (errMsg) {
            showAdminPopup("danger", "Gagal Mengubah Portal SP", errMsg);
            return;
          }
          setSpRefreshSignal((n) => n + 1);
          await loadAdminData(true);
          showAdminPopup(
            "success",
            "Status Portal SP Diperbarui",
            nextSpState ? "Portal Semester Pendek berhasil DIBUKA." : "Portal Semester Pendek berhasil DITUTUP."
          );
        }
      );
      return;
    }

    const nextState = !portalOpen;
    showAdminPopup(
      nextState ? "confirm" : "danger",
      nextState ? "Buka Portal Pemilihan" : "Tutup Portal Pemilihan",
      nextState
        ? "Apakah Anda yakin ingin MEMBUKA portal pemilihan? Mahasiswa dapat langsung masuk dan memilih mata kuliah."
        : "Apakah Anda yakin ingin MENUTUP portal pemilihan? Mahasiswa baru tidak akan dapat mendaftar.",
      undefined,
      async () => {
        try {
          const { data, error } = await supabase.rpc("admin_toggle_portal", { p_buka: nextState });
          if (error) {
            showAdminPopup("danger", "Gagal Mengubah Portal", error.message);
            return;
          }
          const res = data as { ok?: boolean; error?: string } | null;
          if (res?.ok) {
            setPortalOpen(nextState);
            loadAdminData();
            showAdminPopup(
              "success",
              "Status Portal Diperbarui",
              nextState ? "Portal pemilihan mahasiswa berhasil DIBUKA." : "Portal pemilihan berhasil DITUTUP."
            );
          } else {
            showAdminPopup("danger", "Gagal", res?.error || "Gagal mengubah portal.");
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : "Kesalahan koneksi.";
          showAdminPopup("danger", "Kesalahan", msg);
        }
      }
    );
  };

  // Handler Sapu Sesi Menggantung / Idle
  const handleSapuSesi = () => {
    showAdminPopup(
      "confirm",
      "Sapukan Sesi Aktif Tertahan?",
      "Sesi aktif yang menggantung akan dibersihkan dan slot antrian yang menunggu (jika ada) akan dipromosikan. Mahasiswa yang masih memilih tetap dilindungi otomatis jika slot masih tersedia.",
      undefined,
      async () => {
        try {
          setIsRefreshing(true);
          const { data, error } = await supabase.rpc("admin_sapu_sesi");
          if (error) {
            showAdminPopup("danger", "Gagal Menyapu Sesi", error.message);
            return;
          }
          const res = data as { ok?: boolean; message?: string; error?: string } | null;
          if (res?.ok) {
            showAdminPopup("info", "Pembersihan Sesi Selesai", res.message || "Sesi aktif tertahan berhasil dibersihkan.");
            await loadAdminData(true);
          } else {
            showAdminPopup("danger", "Gagal", res?.error || "Gagal menyapu sesi.");
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : "Kesalahan koneksi.";
          showAdminPopup("danger", "Kesalahan", msg);
        } finally {
          setIsRefreshing(false);
        }
      }
    );
  };

  // Handler Kuota
  const handleUpdateKuota = async (offeringId: number, newKuota: number) => {
    const { data, error } = await supabase.rpc("admin_update_kuota", {
      p_offering_id: offeringId,
      p_kuota: newKuota,
    });
    const errMsg = getRpcFailure(error, data, "Gagal memperbarui kuota mata kuliah.");
    if (errMsg) {
      showAdminPopup("danger", "Gagal Mengubah Kuota", errMsg);
      return;
    }
    loadAdminData();
    showAdminPopup("success", "Kuota Diperbarui", `Kapasitas kuota berhasil diubah menjadi ${newKuota}.`);
  };

  // Handler Upsert Offering
  const handleUpsertOffering = async (
    id: number | null,
    nama: string,
    topik: string,
    jenis: "matkul" | "proyek",
    kuota: number
  ) => {
    const { data, error } = await supabase.rpc("admin_upsert_offering", {
      p_id: id,
      p_nama: nama,
      p_topik: topik,
      p_jenis: jenis,
      p_kuota: kuota,
    });
    const errMsg = getRpcFailure(error, data, "Gagal menyimpan mata kuliah pilihan.");
    if (errMsg) {
      showAdminPopup("danger", "Gagal Menyimpan", errMsg);
      return;
    }
    loadAdminData();
    showAdminPopup("success", "Berhasil", `Pilihan "${nama}" berhasil disimpan.`);
  };

  // Handler Delete Offering
  const handleDeleteOffering = async (id: number) => {
    const { data, error } = await supabase.rpc("admin_delete_offering", { p_id: id });
    const errMsg = getRpcFailure(error, data, "Gagal menghapus mata kuliah pilihan.");
    if (errMsg) {
      showAdminPopup("danger", "Gagal Menghapus", errMsg);
      return;
    }
    loadAdminData();
    showAdminPopup("success", "Berhasil", "Mata kuliah pilihan berhasil dihapus.");
  };

  // Handler Delete All Offerings (diproses bertahap via admin_delete_offering)
  const handleDeleteAllOfferings = async () => {
    const snapshot = [...offerings];
    let deleted = 0;
    let skipped = 0;
    let firstError = "";

    const CHUNK_SIZE = 10;
    for (let i = 0; i < snapshot.length; i += CHUNK_SIZE) {
      const chunk = snapshot.slice(i, i + CHUNK_SIZE);
      const results = await Promise.all(
        chunk.map((item) => supabase.rpc("admin_delete_offering", { p_id: item.id }))
      );
      for (const r of results) {
        const errMsg = getRpcFailure(r.error, r.data, "Tidak dapat menghapus pilihan.");
        if (errMsg) {
          skipped++;
          if (!firstError) firstError = errMsg;
        } else {
          deleted++;
        }
      }
    }

    await loadAdminData(true);
    if (skipped > 0) {
      showAdminPopup(
        deleted > 0 ? "warning" : "danger",
        "Penghapusan Sebagian",
        `${deleted} mata kuliah dihapus, ${skipped} dilewati (${firstError}).`
      );
      return;
    }
    showAdminPopup("success", "Berhasil", `Seluruh ${deleted} mata kuliah pilihan beserta jadwalnya berhasil dihapus.`);
  };

  // Handler Add Schedule
  const handleAddSchedule = async (
    offeringId: number,
    hari: string,
    jamMulai: string,
    jamSelesai: string,
    ruang: string
  ) => {
    const { data, error } = await supabase.rpc("admin_tambah_jadwal", {
      p_offering_id: offeringId,
      p_hari: hari,
      p_jam_mulai: jamMulai,
      p_jam_selesai: jamSelesai,
      p_ruang: ruang,
    });
    const errMsg = getRpcFailure(error, data, "Gagal menambahkan jadwal pertemuan.");
    if (errMsg) {
      showAdminPopup("danger", "Gagal Menambah Jadwal", errMsg);
      return;
    }
    loadAdminData();
    showAdminPopup("success", "Jadwal Disimpan", `Jadwal ${hari} (${jamMulai} - ${jamSelesai}) berhasil ditambahkan.`);
  };

  // Handler Delete Schedule
  const handleDeleteSchedule = async (scheduleId: number) => {
    const { data, error } = await supabase.rpc("admin_hapus_jadwal", { p_schedule_id: scheduleId });
    const errMsg = getRpcFailure(error, data, "Gagal menghapus jadwal pertemuan.");
    if (errMsg) {
      showAdminPopup("danger", "Gagal Menghapus Jadwal", errMsg);
      return;
    }
    loadAdminData();
  };

  // Handler Setujui Pengajuan
  const handleApproveRequest = async (id: number, catatan?: string) => {
    const { data, error } = await supabase.rpc("admin_setujui_pengajuan", {
      p_id: id,
      p_catatan: catatan || null,
    });
    if (error) {
      showAdminPopup("danger", "Gagal Menyetujui", error.message);
      throw error;
    }
    const res = data as { ok?: boolean; error?: string } | null;
    if (res?.ok === false) {
      showAdminPopup("danger", "Gagal Menyetujui", res.error || "Gagal menyetujui pengajuan.");
      throw new Error(res.error || "Gagal menyetujui.");
    }
    loadAdminData();
    showAdminPopup("success", "Pengajuan Disetujui", "Mahasiswa bersangkutan kini dapat login dan mendaftar.");
  };

  // Handler Tolak Pengajuan
  const handleRejectRequest = async (id: number, catatan: string) => {
    const { data, error } = await supabase.rpc("admin_tolak_pengajuan", {
      p_id: id,
      p_catatan: catatan,
    });
    if (error) {
      showAdminPopup("danger", "Gagal Menolak Pengajuan", error.message);
      throw error;
    }
    const res = data as { ok?: boolean; error?: string } | null;
    if (res?.ok === false) {
      showAdminPopup("danger", "Gagal Menolak", res.error || "Gagal memproses penolakan.");
      throw new Error(res.error || "Gagal menolak.");
    }
    loadAdminData();
    showAdminPopup("success", "Pengajuan Ditolak", "Pengajuan akses mahasiswa telah ditolak dengan catatan yang tersimpan.");
  };

  // Handler Setujui Banyak Pengajuan Akses Sekaligus (Bulk Approve)
  const handleBulkApproveRequest = async (
    ids: number[],
    catatan?: string,
    onProgress?: (current: number, total: number) => void
  ) => {
    let successCount = 0;
    let failCount = 0;
    let lastError = "";

    try {
      for (let i = 0; i < ids.length; i++) {
        if (onProgress) onProgress(i + 1, ids.length);
        const id = ids[i];
        try {
          const { data, error } = await supabase.rpc("admin_setujui_pengajuan", {
            p_id: id,
            p_catatan: catatan || null,
          });
          if (error) throw new Error(error.message);
          const res = data as { ok?: boolean; error?: string } | null;
          if (res?.ok === false) throw new Error(res.error || "Gagal menyetujui pengajuan.");
          successCount++;
        } catch (err) {
          failCount++;
          lastError = err instanceof Error ? err.message : "Gagal memproses";
        }
      }
    } finally {
      loadAdminData(true);
    }

    if (failCount === 0) {
      showAdminPopup(
        "success",
        "Pengajuan Massal Disetujui",
        `${successCount} pengajuan akses mahasiswa berhasil disetujui dan didaftarkan ke sistem.`
      );
    } else if (successCount > 0) {
      showAdminPopup(
        "warning",
        "Pengajuan Massal Sebagian Berhasil",
        `${successCount} pengajuan berhasil disetujui, namun ${failCount} pengajuan gagal (${lastError}).`
      );
    } else {
      showAdminPopup("danger", "Gagal Memproses Pengajuan", lastError || "Terjadi kesalahan.");
    }
  };

  // Handler Tolak Banyak Pengajuan Akses Sekaligus (Bulk Reject)
  const handleBulkRejectRequest = async (
    ids: number[],
    catatan: string,
    onProgress?: (current: number, total: number) => void
  ) => {
    let successCount = 0;
    let failCount = 0;
    let lastError = "";

    try {
      for (let i = 0; i < ids.length; i++) {
        if (onProgress) onProgress(i + 1, ids.length);
        const id = ids[i];
        try {
          const { data, error } = await supabase.rpc("admin_tolak_pengajuan", {
            p_id: id,
            p_catatan: catatan,
          });
          if (error) throw new Error(error.message);
          const res = data as { ok?: boolean; error?: string } | null;
          if (res?.ok === false) throw new Error(res.error || "Gagal menolak pengajuan.");
          successCount++;
        } catch (err) {
          failCount++;
          lastError = err instanceof Error ? err.message : "Gagal memproses";
        }
      }
    } finally {
      loadAdminData(true);
    }

    if (failCount === 0) {
      showAdminPopup(
        "success",
        "Pengajuan Massal Ditolak",
        `${successCount} pengajuan akses mahasiswa telah ditolak beserta pesan balasan admin.`
      );
    } else if (successCount > 0) {
      showAdminPopup(
        "warning",
        "Pengajuan Massal Sebagian Berhasil",
        `${successCount} pengajuan berhasil ditolak, namun ${failCount} pengajuan gagal (${lastError}).`
      );
    } else {
      showAdminPopup("danger", "Gagal Memproses Pengajuan", lastError || "Terjadi kesalahan.");
    }
  };

  // Handler Balas Pengajuan
  const handleReplyRequest = async (id: number, catatan: string) => {
    const { data, error } = await supabase.rpc("admin_balas_pengajuan", {
      p_id: id,
      p_catatan: catatan,
    });
    if (error) {
      showAdminPopup("danger", "Gagal Menyimpan Balasan", error.message);
      throw error;
    }
    const res = data as { ok?: boolean; error?: string } | null;
    if (res?.ok === false) {
      showAdminPopup("danger", "Gagal Menyimpan", res.error || "Gagal memproses pesan.");
      throw new Error(res.error || "Gagal menyimpan balasan.");
    }
    loadAdminData();
    showAdminPopup("success", "Pesan Balasan Tersimpan", "Pesan akan muncul saat mahasiswa memasukkan NIM di halaman login.");
  };

  // Handler Balas Kendala Mahasiswa
  const handleReplyComplaint = async (id: number, catatan: string) => {
    const { data, error } = await supabase.rpc("admin_balas_kendala", {
      p_id: id,
      p_catatan: catatan,
    });
    if (error) {
      showAdminPopup("danger", "Gagal Menyimpan Balasan Kendala", error.message);
      throw error;
    }
    const res = data as { ok?: boolean; error?: string } | null;
    if (res?.ok === false) {
      showAdminPopup("danger", "Gagal Menyimpan", res.error || "Gagal memproses pesan kendala.");
      throw new Error(res.error || "Gagal menyimpan pesan kendala.");
    }
    loadAdminData(true);
    showAdminPopup("success", "Balasan Kendala Tersimpan", "Pesan dari admin berhasil disimpan dan dapat dibaca oleh mahasiswa.");
  };

  // Handler Batalkan Pendaftaran Per NIM (seluruh pilihan)
  const handleBatalDaftar = async (nim: string) => {
    const { data, error } = await supabase.rpc("admin_batal_daftar", { p_nim: nim });
    const errMsg = getRpcFailure(error, data, "Gagal membatalkan pendaftaran.");
    if (errMsg) {
      showAdminPopup("danger", "Gagal Membatalkan", errMsg);
      return;
    }
    loadAdminData();
    showAdminPopup("success", "Pendaftaran Dibatalkan", `Pendaftaran untuk NIM ${nim} berhasil dibatalkan dan kuota dikembalikan.`);
  };

  // Handler Ubah / Hapus Sebagian Pilihan Mata Kuliah Mahasiswa
  const handleUpdatePilihanMahasiswa = async (
    nim: string,
    offeringIds: number[],
    allowOverQuota: boolean,
    resetEmailStatus: boolean
  ) => {
    const { data, error } = await supabase.rpc("admin_ubah_pilihan_mahasiswa", {
      p_nim: nim,
      p_offering_ids: offeringIds,
      p_izinkan_lebih_kuota: allowOverQuota,
      p_reset_email_status: resetEmailStatus,
    });
    const errMsg = getRpcFailure(error, data, "Gagal memperbarui pilihan mata kuliah mahasiswa.");
    if (errMsg) {
      throw new Error(errMsg);
    }
    const res = data as { removed_count?: number; added_count?: number; message?: string } | null;
    await loadAdminData(true);
    showAdminPopup(
      "success",
      "Pilihan Diperbarui",
      res?.message ||
        `Pilihan mata kuliah untuk NIM ${nim} berhasil diperbarui (hapus ${res?.removed_count ?? 0}, tambah ${res?.added_count ?? 0}).`
    );
  };

  // Handler update email mahasiswa di state lokal pendaftar
  const handleEmailUpdated = (nim: string, newEmail: string, emailTerkirim: boolean) => {
    setPendaftar((prev) =>
      prev.map((item) =>
        item.nim === nim
          ? {
              ...item,
              email: newEmail && newEmail !== "-" ? newEmail : undefined,
              email_terkirim: emailTerkirim,
            }
          : item
      )
    );
  };

  // Handler Batal Daftar dari Tabel Mahasiswa (dengan konfirmasi dialog)
  const handleBatalDaftarWithConfirm = async (nim: string, nama: string) => {
    showAdminPopup(
      "danger",
      "Batalkan Pemilihan KRS",
      `Apakah Anda yakin ingin membatalkan pemilihan KRS untuk ${nama} (${nim})? Seluruh kuota kelas yang dipilih akan dikembalikan dan mahasiswa dapat memilih ulang.`,
      undefined,
      async () => {
        await handleBatalDaftar(nim);
      }
    );
  };

  // Handler Update Mahasiswa
  const handleUpdateStudent = async (nim: string, nama: string, kelas: string) => {
    const { error: updErr } = await supabase.rpc("admin_update_student", {
      p_nim: nim,
      p_nama: nama,
      p_kelas: kelas,
    });

    if (updErr) {
      // Fallback via admin_import_students
      const { error: impErr } = await supabase.rpc("admin_import_students", {
        p_students: [{ nim, nama, kelas: kelas || undefined }],
      });
      if (impErr) {
        showAdminPopup("danger", "Gagal Memperbarui Mahasiswa", impErr.message);
        throw impErr;
      }
    }

    loadStaticData();
    loadAdminData();
    showAdminPopup("success", "Berhasil", `Data mahasiswa ${nama} (${nim}) berhasil disimpan.`);
  };

  // Handler Delete Mahasiswa
  const handleDeleteStudent = async (nim: string) => {
    const { error } = await supabase.rpc("admin_delete_student", { p_nim: nim });
    if (error) {
      showAdminPopup("danger", "Gagal Menghapus Mahasiswa", error.message);
      throw error;
    }
    loadStaticData();
    loadAdminData();
    showAdminPopup("success", "Berhasil", `Mahasiswa dengan NIM ${nim} berhasil dihapus.`);
  };

  // Handler Hapus Banyak Mahasiswa Sekaligus (Pakai RPC Batch Patch 50, fallback paralel aman)
  const handleBulkDeleteStudents = async (nims: string[]): Promise<{ deleted: number }> => {
    const cleanNims = Array.from(new Set(nims.map((n) => n.trim()).filter(Boolean)));
    if (cleanNims.length === 0) {
      throw new Error("Pilih minimal satu mahasiswa untuk dihapus.");
    }

    const { data, error } = await supabase.rpc("admin_delete_students_bulk", {
      p_nims: cleanNims,
    });

    if (error) {
      const isMissingRpc =
        error.code === "PGRST202" ||
        error.message.toLowerCase().includes("admin_delete_students_bulk");

      if (!isMissingRpc) {
        throw new Error(error.message);
      }

      // Fallback bila Patch 50 belum dijalankan di Supabase: hapus bertahap per 10 NIM
      let deletedCount = 0;
      const chunkSize = 10;
      for (let i = 0; i < cleanNims.length; i += chunkSize) {
        const chunk = cleanNims.slice(i, i + chunkSize);
        const results = await Promise.all(
          chunk.map((nim) => supabase.rpc("admin_delete_student", { p_nim: nim }))
        );
        for (const r of results) {
          if (r.error) throw new Error(r.error.message);
          deletedCount++;
        }
      }

      await Promise.all([loadStaticData(), loadAdminData()]);
      return { deleted: deletedCount };
    }

    const res = data as { ok?: boolean; error?: string; deleted_students?: number } | null;
    if (res && res.ok === false) {
      throw new Error(res.error || "Gagal menghapus banyak data mahasiswa.");
    }

    await Promise.all([loadStaticData(), loadAdminData()]);
    return { deleted: res?.deleted_students ?? cleanNims.length };
  };

  // Handler Reset Data Uji Coba
  const handleResetDataUji = async (confirmCode: string) => {
    try {
      const { data, error } = await supabase.rpc("admin_reset_data_uji", {
        p_confirm_code: confirmCode,
      });
      if (error) {
        showAdminPopup("danger", "Gagal Mereset Data Uji", error.message);
        return;
      }
      interface ResetResponse {
        ok?: boolean;
        error?: string;
        message?: string;
        pendaftaran_dihapus?: number;
        antrian_dihapus?: number;
        mahasiswa_dummy_dihapus?: number;
      }
      const res = data as ResetResponse | null;
      if (res?.ok) {
        await Promise.all([loadStaticData(), loadAdminData()]);
        showAdminPopup(
          "success",
          "Pembersihan Data Selesai",
          `Data uji coba dibersihkan: ${res.pendaftaran_dihapus || 0} pendaftaran, ${
            res.antrian_dihapus || 0
          } antrian, dan ${res.mahasiswa_dummy_dihapus || 0} mahasiswa dummy.`
        );
      } else {
        showAdminPopup("danger", "Gagal Reset", res?.error || "Gagal mereset data uji.");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Terjadi kesalahan koneksi saat mereset data.";
      showAdminPopup("danger", "Gagal Mereset Data Uji", msg);
    }
  };

  // Handler Resolve Complaint (Setujui & Reset KRS / Tolak)
  const handleResolveComplaint = async (
    id: number,
    action: "reset_and_batal" | "reject",
    catatan?: string
  ) => {
    const { data, error } = await supabase.rpc("admin_resolve_complaint", {
      p_id: id,
      p_action: action,
      p_catatan: catatan || null,
    });
    if (error) {
      throw new Error(error.message);
    }
    const res = data as { ok?: boolean; error?: string; message?: string } | null;
    if (res && res.ok === false) {
      throw new Error(res.error || "Gagal memproses laporan kendala.");
    }
    loadAdminData(true);
  };

  // Handler Resolve Banyak Laporan Kendala Sekaligus (Bulk Reset / Reject)
  const handleBulkResolveComplaint = async (
    ids: number[],
    action: "reset_and_batal" | "reject",
    catatan: string,
    onProgress?: (current: number, total: number) => void
  ) => {
    let successCount = 0;
    let failCount = 0;
    let lastError = "";

    try {
      for (let i = 0; i < ids.length; i++) {
        if (onProgress) onProgress(i + 1, ids.length);
        const id = ids[i];
        try {
          const { data, error } = await supabase.rpc("admin_resolve_complaint", {
            p_id: id,
            p_action: action,
            p_catatan: catatan || null,
          });
          if (error) throw new Error(error.message);
          const res = data as { ok?: boolean; error?: string } | null;
          if (res && res.ok === false) {
            throw new Error(res.error || "Gagal memproses laporan kendala.");
          }
          successCount++;
        } catch (err) {
          failCount++;
          lastError = err instanceof Error ? err.message : "Gagal memproses";
        }
      }
    } finally {
      loadAdminData(true);
    }

    if (failCount === 0) {
      showAdminPopup(
        "success",
        action === "reset_and_batal" ? "Reset KRS Massal Berhasil" : "Penolakan Massal Berhasil",
        action === "reset_and_batal"
          ? `${successCount} pendaftaran mahasiswa berhasil direset beserta pesan balasan admin.`
          : `${successCount} laporan kendala mahasiswa telah ditolak beserta pesan balasan admin.`
      );
    } else if (successCount > 0) {
      showAdminPopup(
        "warning",
        "Tindakan Massal Sebagian Berhasil",
        `${successCount} laporan berhasil diproses, namun ${failCount} laporan gagal (${lastError}).`
      );
    } else {
      showAdminPopup("danger", "Gagal Memproses Tindakan Massal", lastError || "Terjadi kesalahan.");
    }
  };

  // Handler Bersihkan Seluruh Riwayat Log
  const handleClearLogs = async () => {
    showAdminPopup(
      "confirm",
      "Bersihkan Seluruh Riwayat Log?",
      "Seluruh riwayat log aktivitas database dan catatan pendaftaran mental akan dihapus permanen.",
      undefined,
      async () => {
        const { data, error } = await supabase.rpc("admin_clear_logs");
        if (error) {
          showAdminPopup("danger", "Gagal Membersihkan Log", error.message);
          return;
        }
        const res = data as { ok?: boolean; error?: string } | null;
        if (res && res.ok === false) {
          showAdminPopup("danger", "Gagal Membersihkan Log", res.error || "Gagal membersihkan log.");
          return;
        }
        lastAlertIdRef.current = 0;
        setLogs([]);
        showAdminPopup("success", "Berhasil", "Seluruh riwayat log berhasil dibersihkan.");
      }
    );
  };

  // Handler Kirim Ulang Email Secara Batch oleh Admin
  const handleKirimUlangEmail = async () => {
    setIsSendingBatchEmail(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) {
        throw new Error("Sesi admin tidak ditemukan. Silakan login kembali.");
      }

      const res = await fetch("/api/admin-kirim-email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });

      const json = (await res.json()) as {
        ok?: boolean;
        terkirim?: number;
        gagal?: number;
        pesan?: string;
        error?: string;
        sisa_antrian?: number;
      };

      if (!res.ok || json.ok === false) {
        throw new Error(json.error || "Gagal mengirim batch email.");
      }

      await loadAdminData(true);

      if ((json.terkirim ?? 0) > 0) {
        showAdminPopup(
          "success",
          "Pengiriman Batch Selesai",
          `Sebanyak ${json.terkirim} email berhasil dikirimkan ke mahasiswa.${
            (json.gagal ?? 0) > 0 ? ` (${json.gagal} email gagal).` : ""
          }${
            (json.sisa_antrian ?? 0) > 0
              ? ` Masih ada ${json.sisa_antrian} email dalam antrian.`
              : " Seluruh antrian email telah tuntas!"
          }`
        );
      } else {
        showAdminPopup("info", "Hasil Pengiriman", json.pesan || "Tidak ada email yang terkirim.");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Kesalahan pengiriman email.";
      showAdminPopup("danger", "Gagal Mengirim Email", msg);
    } finally {
      setIsSendingBatchEmail(false);
    }
  };

  if (checkingAuth) {
    return (
      <div className="container" style={{ textAlign: "center", paddingTop: "5rem" }}>
        <div className="spinner spinner-primary spinner-lg" style={{ marginBottom: "1rem" }} />
        <p style={{ color: "var(--text-muted)" }}>Memeriksa sesi administrator...</p>
      </div>
    );
  }

  if (!sessionUser) {
    return (
      <AdminLoginCard
        username={username}
        setUsername={setUsername}
        password={password}
        setPassword={setPassword}
        authLoading={authLoading}
        actionError={actionError}
        onLogin={handleLogin}
      />
    );
  }

  return (
    <div className="container" style={{ maxWidth: "min(1480px, 98vw)", paddingBottom: "4rem" }}>
      <AdminHeader
        portalOpen={portalOpen}
        status={status}
        isSpMode={isSpMode}
        spStatus={spStatus}
        onTogglePortal={handleTogglePortal}
        onLogout={handleLogout}
        onRefresh={() => {
          loadStaticData();
          loadAdminData();
          if (isSpMode) setSpRefreshSignal((n) => n + 1);
        }}
        onSapuSesi={handleSapuSesi}
        onAturJadwal={() => {
          if (isSpMode) {
            setActiveTab("sp_portal");
          } else {
            setShowPortalSettingsModal(true);
          }
        }}
        isRefreshing={isRefreshing}
        lastSyncTime={lastSyncTime}
      />

      {actionError && (
        <div className="alert alert-danger" style={{ marginBottom: "1.5rem" }}>
          <span>{actionError}</span>
        </div>
      )}

      {/* Admin Workbench Layout with Sidebar (Desktop-first, responsif di HP) */}
      <div className="admin-layout">
        {/* Sidebar Nav */}
        <nav className="card admin-sidebar">
          {/* SEMESTER PENDEK (SP) */}
          <div className="admin-nav-group-label admin-nav-group-label-sp">
            Semester Pendek (SP)
          </div>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "sp_portal" ? "active" : ""}`}
            onClick={() => setActiveTab("sp_portal")}
          >
            <span>Portal &amp; Aturan SP</span>
          </button>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "sp_offerings" ? "active" : ""}`}
            onClick={() => setActiveTab("sp_offerings")}
          >
            <span>Matkul &amp; SKS SP ({spStatus?.total_offerings ?? 0})</span>
          </button>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "sp_pendaftar" ? "active" : ""}`}
            onClick={() => setActiveTab("sp_pendaftar")}
          >
            <span>Pendaftar &amp; Bayar SP ({spStatus?.total_pendaftar ?? 0})</span>
          </button>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "sp_usulan" ? "active" : ""}`}
            onClick={() => setActiveTab("sp_usulan")}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "0.5rem" }}>
              <span>Usulan Matkul SP ({spStatus?.pending_usulan ?? 0})</span>
              {(spStatus?.pending_usulan ?? 0) > 0 && (
                <span
                  style={{
                    backgroundColor: "var(--warning)",
                    color: "#ffffff",
                    fontSize: "0.68rem",
                    fontWeight: 800,
                    padding: "1px 6px",
                    borderRadius: "var(--radius-full)",
                    flexShrink: 0,
                  }}
                >
                  {spStatus?.pending_usulan} Baru
                </span>
              )}
            </div>
          </button>

          {/* MENU UTAMA */}
          <div className="admin-nav-group-label">
            Matkul Pilihan (Arsip)
          </div>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "offerings" ? "active" : ""}`}
            onClick={() => setActiveTab("offerings")}
          >
            <span>Kelola Kuota ({offerings.length})</span>
          </button>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "pendaftar" ? "active" : ""}`}
            onClick={() => setActiveTab("pendaftar")}
          >
            <span>Mahasiswa Masuk ({pendaftar.length})</span>
          </button>

          {/* DATA MASTER */}
          <div className="admin-nav-group-label">
            Data Master
          </div>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "import_jadwal" ? "active" : ""}`}
            onClick={() => setActiveTab("import_jadwal")}
          >
            <span>Impor Master Jadwal</span>
          </button>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "import_mahasiswa" ? "active" : ""}`}
            onClick={() => setActiveTab("import_mahasiswa")}
          >
            <span>Data & Impor Mahasiswa ({students.length})</span>
          </button>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "pengajuan" ? "active" : ""}`}
            onClick={() => setActiveTab("pengajuan")}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "0.5rem" }}>
              <span>Pengajuan Akses ({requests.filter((r) => r.status === "pending").length})</span>
              {requests.filter((r) => r.status === "pending").length > 0 && (
                <span
                  style={{
                    backgroundColor: "var(--warning)",
                    color: "#ffffff",
                    fontSize: "0.68rem",
                    fontWeight: 800,
                    padding: "1px 6px",
                    borderRadius: "var(--radius-full)",
                    flexShrink: 0,
                  }}
                >
                  {requests.filter((r) => r.status === "pending").length} Baru
                </span>
              )}
            </div>
          </button>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "complaints" ? "active" : ""}`}
            onClick={() => setActiveTab("complaints")}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "0.5rem" }}>
              <span>Laporan Kendala ({complaints.filter((c) => c.status === "pending").length})</span>
              {complaints.filter((c) => c.status === "pending").length > 0 && (
                <span
                  style={{
                    backgroundColor: "var(--warning)",
                    color: "#ffffff",
                    fontSize: "0.68rem",
                    fontWeight: 800,
                    padding: "1px 6px",
                    borderRadius: "var(--radius-full)",
                  }}
                >
                  {complaints.filter((c) => c.status === "pending").length} Baru
                </span>
              )}
            </div>
          </button>

          {/* SISTEM */}
          <div className="admin-nav-group-label">
            Sistem
          </div>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "email_monitor" ? "active" : ""}`}
            onClick={() => setActiveTab("email_monitor")}
          >
            <span>Pantau Email</span>
          </button>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "logs" ? "active" : ""}`}
            onClick={() => setActiveTab("logs")}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", gap: "0.5rem" }}>
              <span>Log & Notifikasi Sistem</span>
              {logs.filter((l) => l.level === "error").length > 0 && (
                <span
                  style={{
                    backgroundColor: "var(--danger)",
                    color: "#ffffff",
                    fontSize: "0.72rem",
                    fontWeight: 800,
                    padding: "2px 7px",
                    borderRadius: "var(--radius-full)",
                    flexShrink: 0,
                    minWidth: "22px",
                    textAlign: "center",
                    lineHeight: "1.2",
                    whiteSpace: "nowrap",
                  }}
                  title={`${logs.filter((l) => l.level === "error").length} catatan perhatian / kendala`}
                >
                  {logs.filter((l) => l.level === "error").length}
                </span>
              )}
            </div>
          </button>
          <button
            type="button"
            className={`admin-nav-item ${activeTab === "batal_reset" ? "active" : ""}`}
            onClick={() => setActiveTab("batal_reset")}
            style={{ color: activeTab === "batal_reset" ? "#ffffff" : "var(--danger)" }}
          >
            <span>Batal & Reset Data</span>
          </button>
        </nav>

        {/* Content Area */}
        <div className="admin-content">
          {isSpMode && (
            <SpAdminSection
              tab={activeTab as SpAdminTab}
              refreshSignal={spRefreshSignal}
              onStatusUpdated={setSpStatus}
              showPopup={showAdminPopup}
            />
          )}

          {activeTab === "offerings" && (
            <OfferingManager
              offerings={offerings}
              onUpdateKuota={handleUpdateKuota}
              onUpsertOffering={handleUpsertOffering}
              onDeleteOffering={handleDeleteOffering}
              onDeleteAllOfferings={handleDeleteAllOfferings}
              onAddSchedule={handleAddSchedule}
              onDeleteSchedule={handleDeleteSchedule}
            />
          )}

          {activeTab === "pendaftar" && (
            <PendaftarList
              pendaftar={pendaftar}
              offerings={offerings}
              kelasList={kelasList}
              onBatalDaftar={handleBatalDaftar}
              onUpdatePilihan={handleUpdatePilihanMahasiswa}
              onEmailUpdated={handleEmailUpdated}
              onRefresh={async () => {
                await loadAdminData(true);
              }}
            />
          )}

          {activeTab === "import_jadwal" && (
            <MasterScheduleImport
              onImportOfferings={async (offs) => {
                const { data, error } = await supabase.rpc("admin_import_offerings", {
                  p_offerings: offs,
                });
                if (error) {
                  throw new Error(error.message);
                }
                const res = data as { ok?: boolean; error?: string; inserted?: number; updated?: number } | null;
                if (res && res.ok === false) {
                  throw new Error(res.error || "Gagal mengimpor mata kuliah pilihan.");
                }
                await loadAdminData();
                return { inserted: res?.inserted ?? 0, updated: res?.updated ?? 0 };
              }}
              onImportClassSchedules={async (scheds) => {
                const { data, error } = await supabase.rpc("admin_import_jadwal_kelas", {
                  p_jadwal: scheds,
                });
                if (error) {
                  throw new Error(error.message);
                }
                const res = data as { ok?: boolean; error?: string; inserted?: number } | null;
                if (res && res.ok === false) {
                  throw new Error(res.error || "Gagal mengimpor jadwal kelas tetap.");
                }
                await Promise.all([loadStaticData(), loadAdminData()]);
                return { inserted: res?.inserted ?? 0 };
              }}
              onSuccess={(msg) => showAdminPopup("success", "Impor Berhasil", msg)}
              onError={(err) => showAdminPopup("danger", "Impor Gagal", err)}
            />
          )}

          {activeTab === "import_mahasiswa" && (
            <StudentImport
              students={students}
              kelasList={kelasList}
              onImportStudents={async (studs: StudentImportRow[]) => {
                const { data, error } = await supabase.rpc("admin_import_students", {
                  p_students: studs,
                });
                if (error) {
                  throw new Error(error.message);
                }
                const res = data as { ok?: boolean; error?: string; inserted?: number; updated?: number } | null;
                if (res && res.ok === false) {
                  throw new Error(res.error || "Gagal memproses data mahasiswa.");
                }
                loadStaticData();
                loadAdminData();
                return { inserted: res?.inserted || 0, updated: res?.updated || 0 };
              }}
              onUpdateStudent={handleUpdateStudent}
              onDeleteStudent={handleDeleteStudent}
              onBulkDeleteStudents={handleBulkDeleteStudents}
              onBatalDaftar={handleBatalDaftarWithConfirm}
              onSuccess={(msg) => showAdminPopup("success", "Berhasil", msg)}
              onError={(err) => showAdminPopup("danger", "Gagal", err)}
            />
          )}

          {activeTab === "pengajuan" && (
            <AccessRequestsList
              requests={requests}
              onApprove={handleApproveRequest}
              onReject={handleRejectRequest}
              onReply={handleReplyRequest}
              onBulkApprove={handleBulkApproveRequest}
              onBulkReject={handleBulkRejectRequest}
            />
          )}

          {activeTab === "complaints" && (
            <ComplaintManager
              complaints={complaints}
              onResolveComplaint={handleResolveComplaint}
              onBulkResolveComplaint={handleBulkResolveComplaint}
              onReplyComplaint={handleReplyComplaint}
              onSuccess={(msg) => showAdminPopup("success", "Berhasil", msg)}
              onError={(err) => showAdminPopup("danger", "Gagal", err)}
            />
          )}

          {activeTab === "email_monitor" && (
            <EmailMonitorPanel
              ringkasan={emailRingkasan}
              isSending={isSendingBatchEmail}
              onKirimUlang={handleKirimUlangEmail}
              onRefresh={() => loadAdminData(false)}
            />
          )}

          {activeTab === "logs" && (
            <SystemLogsViewer
              logs={logs}
              onRefresh={() => loadAdminData(false)}
              onClearLogs={handleClearLogs}
              isRefreshing={isRefreshing}
            />
          )}

          {activeTab === "batal_reset" && (
            <ResetDataModal
              portalOpen={portalOpen}
              onBatalDaftar={handleBatalDaftar}
              onResetDataUji={handleResetDataUji}
            />
          )}
        </div>
      </div>

      <AdminModal modal={adminModal} onClose={closeModal} />

      <PortalSettingsModal
        isOpen={showPortalSettingsModal}
        onClose={() => setShowPortalSettingsModal(false)}
        currentStatus={status}
        onSuccess={() => loadAdminData()}
      />

      {/* POP-UP PERINGATAN DATA PENDAFTARAN MENTAL (Otomatis & Real-time) */}
      {incomingAlert && (
        <div
          className="modal-overlay"
          onClick={() => setIncomingAlert(null)}
          style={{ zIndex: 9999, backgroundColor: "rgba(15, 23, 42, 0.75)" }}
        >
          <div
            className="modal-dialog"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: 480,
              border: "2.5px solid #ef4444",
              borderRadius: "var(--radius-lg)",
              boxShadow: "0 25px 50px -12px rgba(239, 68, 68, 0.4)",
              backgroundColor: "#ffffff",
              padding: "1.75rem 1.5rem",
            }}
          >
            <div style={{ textAlign: "center", marginBottom: "1.25rem" }}>
              <div style={{ fontSize: "2.5rem", marginBottom: "0.35rem" }}>🚨</div>
              <h3 style={{ fontSize: "1.25rem", fontWeight: 800, color: "#b91c1c", margin: 0, letterSpacing: "-0.01em" }}>
                PERINGATAN: DATA PENDAFTARAN MENTAL!
              </h3>
              <p style={{ fontSize: "0.825rem", color: "var(--text-muted)", margin: "4px 0 0 0" }}>
                Sistem mendeteksi ada mahasiswa yang pendaftarannya ditolak oleh database.
              </p>
            </div>

            <div
              style={{
                backgroundColor: "#fef2f2",
                border: "1px solid #fecaca",
                borderRadius: "var(--radius-md)",
                padding: "0.85rem 1rem",
                marginBottom: "1.25rem",
                fontSize: "0.85rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.35rem" }}>
                <span style={{ color: "#991b1b" }}>Waktu Kejadian:</span>
                <strong style={{ color: "#7f1d1d" }}>{incomingAlert.created_at}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.35rem" }}>
                <span style={{ color: "#991b1b" }}>NIM Mahasiswa:</span>
                <strong style={{ color: "#7f1d1d" }}>{incomingAlert.nim}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem" }}>
                <span style={{ color: "#991b1b" }}>Nama:</span>
                <strong style={{ color: "#7f1d1d" }}>{incomingAlert.nama}</strong>
              </div>
              <div style={{ borderTop: "1px dashed #fca5a5", paddingTop: "0.5rem" }}>
                <span style={{ color: "#991b1b", display: "block", fontSize: "0.775rem", fontWeight: 700 }}>
                  Penyebab Mental / Galat:
                </span>
                <div style={{ color: "#991b1b", fontWeight: 700, marginTop: "2px", lineHeight: 1.4 }}>
                  {incomingAlert.pesan}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", gap: "0.75rem" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setActiveTab("logs");
                  setIncomingAlert(null);
                }}
                style={{
                  flex: 1,
                  backgroundColor: "#dc2626",
                  borderColor: "#b91c1c",
                  fontWeight: 800,
                  fontSize: "0.875rem",
                  padding: "0.75rem",
                }}
              >
                📋 Periksa di Log Aktivitas
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setIncomingAlert(null)}
                style={{ padding: "0.75rem 1.25rem", fontSize: "0.875rem" }}
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      <footer
        style={{
          marginTop: "3rem",
          paddingTop: "1.5rem",
          paddingBottom: "2rem",
          borderTop: "1px solid var(--border-color)",
          textAlign: "center",
          fontSize: "0.85rem",
          color: "var(--text-muted)",
        }}
      >
        <p style={{ margin: 0, fontWeight: 700, color: "var(--text-color)" }}>
          INSTIPER Yogyakarta - Fakultas Pertanian
        </p>
        <p style={{ margin: "0.25rem 0 0 0", fontSize: "0.8rem", color: "var(--text-light)" }}>
          2026
        </p>
      </footer>
    </div>
  );
}
