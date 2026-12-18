"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { supabase } from "@/lib/supabase";
import {
  callRpcResilient,
  computeAdaptivePollDelay,
  formatFriendlySystemError,
  QUEUE_POLL_BASE_MS,
} from "@/lib/rpc-resilient";
import { Offering, StudentInfo, ModalDialogState, ModalDetailItem, ModalActionLink, PortalPublicStatus } from "@/lib/types";
import type { SpPortalStatus } from "@/lib/sp-types";
import { findClashBetweenOfferings } from "@/lib/schedule-conflict";
import { InteractiveModal } from "@/components/student/InteractiveModal";
import { PortalGateway } from "@/components/student/PortalGateway";
import { CheckNimCard } from "@/components/student/CheckNimCard";
import { QueueCard } from "@/components/student/QueueCard";
import { OfferingSelector, getCourseBaseName } from "@/components/student/OfferingSelector";
import { AjukanAksesModal } from "@/components/student/AjukanAksesModal";
import { LaporKendalaModal } from "@/components/student/LaporKendalaModal";
import { EmailSetelahDaftarModal } from "@/components/student/EmailSetelahDaftarModal";

const QUOTA_HIDDEN_POLL_MS = 25000;

export default function StudentPage() {
  const router = useRouter();

  // Lazy Initializers untuk sinkronisasi sesi peramban
  const [nim, setNim] = useState<string>(() => {
    if (typeof window !== "undefined") return sessionStorage.getItem("nim") || "";
    return "";
  });
  const [token, setToken] = useState<string>(() => {
    if (typeof window !== "undefined") return sessionStorage.getItem("token") || "";
    return "";
  });
  const [phase, setPhase] = useState<"login" | "queue" | "select">(() => {
    if (typeof window !== "undefined") {
      const savedNim = sessionStorage.getItem("nim");
      const savedToken = sessionStorage.getItem("token");
      if (savedNim && savedToken) return "queue";
    }
    return "login";
  });

  // State Verifikasi & Antrian
  const [pin, setPin] = useState("");
  const [studentInfo, setStudentInfo] = useState<StudentInfo | null>(null);
  const [queueState, setQueueState] = useState<string>("");
  const [queueNumber, setQueueNumber] = useState<number | null>(null);
  const [queuePosition, setQueuePosition] = useState<number | null>(null);
  const [estMinutes, setEstMinutes] = useState<number | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [canRequeue, setCanRequeue] = useState<boolean>(true);

  // State Pilihan & UI
  const [offerings, setOfferings] = useState<Offering[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = sessionStorage.getItem("krs_selected_ids");
        if (saved) return JSON.parse(saved) as number[];
      } catch {
        return [];
      }
    }
    return [];
  });
  const [loading, setLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshingQuota, setIsRefreshingQuota] = useState(false);
  const [kelasList, setKelasList] = useState<string[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = sessionStorage.getItem("krs_cached_daftar_kelas");
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed as string[];
        }
      } catch {
        // Abaikan parsing galat
      }
    }
    return [];
  });
  const [showAjukanModal, setShowAjukanModal] = useState(false);
  const [showLaporModal, setShowLaporModal] = useState(false);
  const [showRegisteredModal, setShowRegisteredModal] = useState(false);
  const [registeredData, setRegisteredData] = useState<{
    nim: string;
    nama?: string;
    kelas?: string;
    token?: string;
    pesan_admin?: string;
    status_kendala?: string;
    alasan_kendala?: string;
  } | null>(null);
  const [networkWarning, setNetworkWarning] = useState<string | null>(null);
  const [adminNotice, setAdminNotice] = useState<{
    type: "pending" | "rejected" | "info";
    title: string;
    message: string;
    instruction?: string;
  } | null>(null);

  // State Modal Dialog Interaktif
  const [modalDialog, setModalDialog] = useState<ModalDialogState>({
    isOpen: false,
    type: "info",
    title: "",
    message: "",
  });
  const [showEmailModal, setShowEmailModal] = useState<boolean>(false);
  const [isSendingEmail, setIsSendingEmail] = useState<boolean>(false);

  const sessionEndTimeRef = useRef<number | null>(null);
  const isExitingRef = useRef(false);
  const pollFailCountRef = useRef(0);
  const isPollingInFlightRef = useRef(false);
  const isServerBusyRef = useRef(false);
  const hasVerifiedSessionOnMountRef = useRef(false);
  const [isServerBusy, setIsServerBusy] = useState(false);
  const [hasQueue, setHasQueue] = useState(false);
  const [offeringsLoading, setOfferingsLoading] = useState(false);
  const [offeringsLoadError, setOfferingsLoadError] = useState<string | null>(null);
  const hasShownQueueAlertRef = useRef(false);
  const isCheckingNimRef = useRef(false);
  const lastCheckNimAtRef = useRef(0);
  const isJoiningQueueRef = useRef(false);
  const lastJoinQueueAtRef = useRef(0);
  const lastJoinWaitingAtRef = useRef(0);
  const lastQueuePollAtRef = useRef(0);
  const lastQuotaPollAtRef = useRef(0);
  const queuePositionRef = useRef<number | null>(null);
  const isSubmittingDaftarRef = useRef(false);
  const portalRefreshScheduledRef = useRef(false);

  // State portal status & countdown untuk fase login
  const [portalView, setPortalView] = useState<"gateway" | "pilihan">("gateway");
  const [portalStatus, setPortalStatus] = useState<PortalPublicStatus | null>(null);
  const [spPortalStatus, setSpPortalStatus] = useState<SpPortalStatus | null>(null);
  const [portalCountdownSeconds, setPortalCountdownSeconds] = useState<number | null>(null);
  const portalStatusRef = useRef<PortalPublicStatus | null>(null);
  const portalServerOffsetMsRef = useRef<number>(0);
  const lastPortalSyncTimeRef = useRef<number>(0);

  useEffect(() => {
    portalStatusRef.current = portalStatus;
  }, [portalStatus]);

  // Ambil status portal saat mount atau transisi batas waktu, dilengkapi retry+jitter
  const fetchPortalStatus = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - lastPortalSyncTimeRef.current < 60000 && lastPortalSyncTimeRef.current > 0) return;

    try {
      const [{ data, error }, { data: spData }] = await Promise.all([
        callRpcResilient<PortalPublicStatus>(
          "portal_status_publik",
          undefined,
          { maxRetries: 2, baseDelayMs: 600, timeoutMs: 8000 }
        ),
        callRpcResilient<SpPortalStatus>(
          "sp_portal_status_publik",
          undefined,
          { maxRetries: 1, baseDelayMs: 500, timeoutMs: 6000 }
        ),
      ]);
      if (spData && spData.ok) {
        setSpPortalStatus(spData);
      }
      if (error || !data || !data.ok) return;

      const serverNow = Date.parse(data.server_now);
      portalServerOffsetMsRef.current = serverNow - Date.now();
      lastPortalSyncTimeRef.current = Date.now();
      portalRefreshScheduledRef.current = false;

      setPortalStatus(data);

      // Hitung sisa detik awal berdasarkan fase
      if (data.portal_phase === "upcoming" && data.scheduled_open_at) {
        const diff = Math.max(0, Math.floor((Date.parse(data.scheduled_open_at) - serverNow) / 1000));
        setPortalCountdownSeconds(diff);
      } else if (data.portal_phase === "open" && data.scheduled_close_at) {
        const diff = Math.max(0, Math.floor((Date.parse(data.scheduled_close_at) - serverNow) / 1000));
        setPortalCountdownSeconds(diff);
      } else {
        setPortalCountdownSeconds(null);
      }
    } catch {
      // Abaikan jika RPC belum aktif
    }
  }, []);

  // Setup interval countdown lokal berbasis timestamp server (kebal sleep/background tab)
  useEffect(() => {
    if (phase !== "login") return;

    void fetchPortalStatus();

    const scheduleJitteredPortalRefresh = () => {
      if (portalRefreshScheduledRef.current) return;
      portalRefreshScheduledRef.current = true;
      setTimeout(() => {
        void fetchPortalStatus(true);
      }, 500 + Math.floor(Math.random() * 2000));
    };

    const syncCountdownFromClock = () => {
      const currentStatus = portalStatusRef.current;
      if (!currentStatus) return;
      const estimatedServerNow = Date.now() + portalServerOffsetMsRef.current;

      if (currentStatus.portal_phase === "upcoming" && currentStatus.scheduled_open_at) {
        const diff = Math.max(0, Math.floor((Date.parse(currentStatus.scheduled_open_at) - estimatedServerNow) / 1000));
        setPortalCountdownSeconds(diff);
        if (diff <= 0) {
          setPortalStatus((p) => (p ? { ...p, portal_open: true, portal_phase: "open" } : p));
          scheduleJitteredPortalRefresh();
        }
      } else if (currentStatus.portal_phase === "open" && currentStatus.scheduled_close_at) {
        const diff = Math.max(0, Math.floor((Date.parse(currentStatus.scheduled_close_at) - estimatedServerNow) / 1000));
        setPortalCountdownSeconds(diff);
        if (diff <= 0) {
          setPortalStatus((p) => (p ? { ...p, portal_open: false, portal_phase: "closed" } : p));
          scheduleJitteredPortalRefresh();
        }
      }
    };

    syncCountdownFromClock();
    const tick = setInterval(syncCountdownFromClock, 1000);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        syncCountdownFromClock();
        void fetchPortalStatus(!portalStatusRef.current);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [phase, fetchPortalStatus]);

  // Simpan selectedIds ke sessionStorage agar pilihan tidak hilang saat refresh
  useEffect(() => {
    if (typeof window !== "undefined") {
      if (selectedIds.length > 0) {
        sessionStorage.setItem("krs_selected_ids", JSON.stringify(selectedIds));
      } else {
        sessionStorage.removeItem("krs_selected_ids");
      }
    }
  }, [selectedIds]);

  // Sinkronisasi sesi sekali saat halaman dimuat ulang dengan sesi tersimpan
  useEffect(() => {
    if (typeof window !== "undefined") {
      const curToken = sessionStorage.getItem("token");
      const curNim = sessionStorage.getItem("nim");
      if ((!curToken || !curNim) && phase !== "login") {
        const timer = setTimeout(() => {
          setPhase("login");
          setNim("");
          setToken("");
          setStudentInfo(null);
          setSelectedIds([]);
        }, 0);
        return () => clearTimeout(timer);
      }

      if (curNim && curToken && phase !== "login" && !hasVerifiedSessionOnMountRef.current) {
        hasVerifiedSessionOnMountRef.current = true;
        let isMounted = true;
        void callRpcResilient<{ sudah_daftar?: boolean; sudah_terdaftar?: boolean }>(
          "cek_nim",
          { p_nim: curNim.trim() },
          { maxRetries: 1, baseDelayMs: 500, timeoutMs: 8000 }
        ).then(({ data }) => {
          if (!isMounted || !data) return;
          if (data.sudah_daftar || data.sudah_terdaftar) {
            sessionStorage.removeItem("nim");
            sessionStorage.removeItem("token");
            sessionStorage.removeItem("krs_selected_ids");
            setPhase("login");
            setNim("");
            setToken("");
            setStudentInfo(null);
            setSelectedIds([]);
          }
        });
        return () => {
          isMounted = false;
        };
      }
    }
  }, [phase]);



  const closeModal = useCallback(() => {
    setModalDialog((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const showPopup = useCallback(
    (
      type: "info" | "warning" | "danger" | "confirm",
      title: string,
      message: string,
      details?: ModalDetailItem[],
      onConfirm?: () => void,
      actionLink?: ModalActionLink
    ) => {
      // Pastikan seluruh formulir modal tertutup seketika agar pop-up notifikasi tampil bersih di depan
      setShowAjukanModal(false);
      setShowLaporModal(false);
      setShowRegisteredModal(false);

      setModalDialog({
        isOpen: true,
        type,
        title,
        message,
        details,
        actionLink,
        onConfirm,
        confirmText: type === "confirm" ? "Kirim" : undefined,
        cancelText: type === "confirm" ? "Batal" : undefined,
      });
    },
    []
  );

  // Fetch Offerings (didefinisikan sebelum checkQueueStatus) dengan retry + pemulihan layar kosong
  const fetchOfferings = useCallback(
    async (curNim: string, curToken: string, isSilent = false) => {
      if (isExitingRef.current) return;
      if (!isSilent) {
        setLoading(true);
        setOfferingsLoading(true);
        setOfferingsLoadError(null);
      } else {
        setIsRefreshingQuota(true);
      }

      try {
        interface ListOfferingsResponse {
          ok?: boolean;
          error?: string;
          pilihan?: Offering[];
          ada_antrian?: boolean;
          sisa_detik?: number;
        }

        const { data, error } = await callRpcResilient<ListOfferingsResponse>(
          "list_offerings",
          { p_nim: curNim, p_token: curToken },
          { maxRetries: 2, baseDelayMs: 650, timeoutMs: 12000 }
        );

        if (isExitingRef.current) return;

        if (error) {
          const friendly = formatFriendlySystemError(
            error,
            "Gagal memuat daftar mata kuliah karena koneksi padat."
          );
          setOfferingsLoadError(friendly);
          if (isSilent) {
            setNetworkWarning("Pembaruan kuota tertunda akibat kepadatan jaringan. Sistem terus mencoba otomatis...");
          }
          return;
        }

        const res = data || {};
        if (res.ok === false) {
          const msg = res.error || "Gagal memuat mata kuliah.";
          setOfferingsLoadError(msg);
          if (!isSilent) {
            showPopup("danger", "Akses Pilihan Ditolak", msg);
          }
          return;
        }

        const loadedOfferings = res.pilihan || [];
        setOfferings(loadedOfferings);
        setOfferingsLoadError(null);
        setNetworkWarning(null);

        if (loadedOfferings.length > 0) {
          const validIdSet = new Set(loadedOfferings.map((o) => o.id));
          setSelectedIds((prev) => {
            const filtered = prev.filter((id) => validIdSet.has(id));
            return filtered.length === prev.length ? prev : filtered;
          });
        }

        if (res.ada_antrian) {
          setHasQueue(true);
          if (!hasShownQueueAlertRef.current) {
            hasShownQueueAlertRef.current = true;
            showPopup(
              "warning",
              "PERHATIAN!",
              "Saat ini mahasiswa lain sedang menunggu antrian. Anda memiliki waktu maksimal 5 MENIT untuk menyelesaikan pemilihan mata kuliah Anda."
            );
          }
          if (typeof res.sisa_detik === "number" && res.sisa_detik > 0) {
            setRemainingSeconds(res.sisa_detik);
            sessionEndTimeRef.current = Date.now() + res.sisa_detik * 1000;
          }
        } else {
          setHasQueue(false);
        }
      } catch (err: unknown) {
        const friendly = formatFriendlySystemError(err, "Terjadi kesalahan jaringan saat memuat mata kuliah.");
        setOfferingsLoadError(friendly);
        if (isSilent) {
          setNetworkWarning("Pembaruan kuota tertunda akibat kepadatan jaringan. Sistem terus mencoba otomatis...");
        }
      } finally {
        if (!isSilent) {
          setLoading(false);
          setOfferingsLoading(false);
        } else {
          setIsRefreshingQuota(false);
        }
      }
    },
    [showPopup]
  );

  // Polling status antrian dengan proteksi in-flight, exponential backoff saat error, dan jitter
  const checkQueueStatus = useCallback(
    async (curNim: string, curToken: string): Promise<boolean> => {
      if (isExitingRef.current) return false;
      if (typeof window !== "undefined" && !sessionStorage.getItem("token")) return false;
      if (isPollingInFlightRef.current) return true;

      isPollingInFlightRef.current = true;
      const startTime = Date.now();

      try {
        interface QueueStatusResponse {
          ok?: boolean;
          state?: string;
          nomor?: number;
          posisi?: number;
          estimasi_menit?: number;
          sisa_detik?: number;
          bisa_antri_lagi?: boolean;
          ada_antrian?: boolean;
          error?: string;
        }

        const { data, error } = await callRpcResilient<QueueStatusResponse>(
          "queue_status",
          { p_nim: curNim, p_token: curToken },
          { maxRetries: 1, baseDelayMs: 800, timeoutMs: 10000 }
        );

        const elapsed = Date.now() - startTime;
        const busy = elapsed > 1800;
        isServerBusyRef.current = busy;
        setIsServerBusy(busy);

        if (isExitingRef.current) return false;
        if (error) {
          pollFailCountRef.current += 1;
          if (pollFailCountRef.current >= 2) {
            setNetworkWarning("Koneksi ke server padat. Posisi antrian Anda tetap terjaga, mencoba kembali otomatis...");
          }
          // Jangan hentikan loop polling saat error sementara; biarkan adaptive backoff mencoba lagi
          return true;
        }

        pollFailCountRef.current = 0;
        setNetworkWarning(null);

        const res = data || {};
        if (res.ok === false) {
          sessionStorage.removeItem("nim");
          sessionStorage.removeItem("token");
          sessionStorage.removeItem("krs_selected_ids");
          setPhase("login");
          setNim("");
          setToken("");
          showPopup(
            "warning",
            "Sesi Antrian Tidak Berlaku",
            res.error || "Sesi antrian tidak ditemukan atau telah direset. Silakan periksa NIM untuk masuk kembali."
          );
          return false;
        }

        setQueueState(res.state || "");
        setQueueNumber(res.nomor ?? null);
        queuePositionRef.current = res.posisi ?? null;
        setQueuePosition(res.posisi ?? null);
        setEstMinutes(res.estimasi_menit ?? null);
        setCanRequeue(res.bisa_antri_lagi !== false);

        if (typeof res.ada_antrian === "boolean") {
          setHasQueue(res.ada_antrian);
        }

        if (typeof res.sisa_detik === "number" && res.sisa_detik > 0) {
          setRemainingSeconds(res.sisa_detik);
          sessionEndTimeRef.current = Date.now() + res.sisa_detik * 1000;
        }

        if (res.state === "active") {
          setPhase("select");
          if (res.ada_antrian) {
            setHasQueue(true);
            if (!hasShownQueueAlertRef.current) {
              hasShownQueueAlertRef.current = true;
              showPopup(
                "warning",
                "PERHATIAN!",
                "Saat ini mahasiswa lain sedang menunggu antrian. Anda memiliki waktu maksimal 5 MENIT untuk menyelesaikan pemilihan mata kuliah Anda."
              );
            }
          } else {
            setHasQueue(false);
          }
          void fetchOfferings(curNim, curToken);
          return false; // Berhenti polling antrian ruang tunggu
        } else if (res.state === "done") {
          if (typeof window !== "undefined") {
            sessionStorage.removeItem("token");
            sessionStorage.removeItem("krs_selected_ids");
            localStorage.setItem("krs_saved_nim", curNim.trim());
          }
          router.push("/bukti");
          return false;
        }

        return true; // Lanjutkan polling
      } catch (err: unknown) {
        pollFailCountRef.current += 1;
        if (pollFailCountRef.current >= 2) {
          const friendly = formatFriendlySystemError(err, "Gangguan jaringan");
          setNetworkWarning(`${friendly} Sistem otomatis menjaga posisi antrian Anda.`);
        }
        return true;
      } finally {
        isPollingInFlightRef.current = false;
      }
    },
    [fetchOfferings, router, showPopup]
  );

  // Setup chained polling saat fase queue (adaptif jarak antrian + jeda tab latar + jitter)
  useEffect(() => {
    if (phase === "queue" && nim && token) {
      isExitingRef.current = false;
      let isMounted = true;
      let timerId: NodeJS.Timeout | null = null;

      const computeNextPollDelay = () => {
        const isHidden = typeof document !== "undefined" && document.visibilityState === "hidden";
        return computeAdaptivePollDelay({
          position: queuePositionRef.current,
          failCount: pollFailCountRef.current,
          isServerBusy: isServerBusyRef.current,
          isHidden,
        });
      };

      const runPollCycle = async () => {
        if (!isMounted) return;
        lastQueuePollAtRef.current = Date.now();
        const shouldContinue = await checkQueueStatus(nim, token);
        if (shouldContinue && isMounted) {
          scheduleNextPoll(computeNextPollDelay());
        }
      };

      const scheduleNextPoll = (delayMs: number) => {
        if (!isMounted) return;
        if (timerId) clearTimeout(timerId);
        timerId = setTimeout(() => {
          void runPollCycle();
        }, delayMs);
      };

      // Jika barusan mendapat data posisi dari join_queue (< 3 detik), langsung tunggu interval adaptif agar tidak menggandakan burst awal
      const justJoinedWaiting = Date.now() - lastJoinWaitingAtRef.current < 3000;
      const initialDelay = justJoinedWaiting ? computeNextPollDelay() : 0;
      scheduleNextPoll(initialDelay);

      const handleVisibility = () => {
        if (
          document.visibilityState === "visible" &&
          isMounted &&
          !isPollingInFlightRef.current &&
          Date.now() - lastQueuePollAtRef.current >= 4000
        ) {
          scheduleNextPoll(300 + Math.floor(Math.random() * 900));
        }
      };
      document.addEventListener("visibilitychange", handleVisibility);

      return () => {
        isMounted = false;
        if (timerId) clearTimeout(timerId);
        document.removeEventListener("visibilitychange", handleVisibility);
      };
    }
  }, [phase, nim, token, checkQueueStatus]);

  // Polling kuota otomatis saat fase select dengan chained timeout, hemat tab latar & anti-overlap
  useEffect(() => {
    if (phase === "select" && nim && token) {
      let isMounted = true;
      let timerId: NodeJS.Timeout | null = null;

      const scheduleQuotaPoll = (overrideDelayMs?: number) => {
        if (!isMounted) return;
        if (timerId) clearTimeout(timerId);
        const isHidden = typeof document !== "undefined" && document.visibilityState === "hidden";
        const base = isHidden ? QUOTA_HIDDEN_POLL_MS : QUEUE_POLL_BASE_MS;
        const delay = typeof overrideDelayMs === "number" ? overrideDelayMs : base + Math.floor(Math.random() * 3000);
        timerId = setTimeout(async () => {
          if (!isMounted) return;
          lastQuotaPollAtRef.current = Date.now();
          await fetchOfferings(nim, token, true);
          if (isMounted) scheduleQuotaPoll();
        }, delay);
      };

      lastQuotaPollAtRef.current = Date.now();
      scheduleQuotaPoll();

      const handleVisibility = () => {
        if (
          document.visibilityState === "visible" &&
          isMounted &&
          Date.now() - lastQuotaPollAtRef.current >= 5000
        ) {
          scheduleQuotaPoll(300 + Math.floor(Math.random() * 900));
        }
      };
      document.addEventListener("visibilitychange", handleVisibility);

      return () => {
        isMounted = false;
        if (timerId) clearTimeout(timerId);
        document.removeEventListener("visibilitychange", handleVisibility);
      };
    }
  }, [phase, nim, token, fetchOfferings]);

  // Hitung mundur sesi aktif saat fase select
  useEffect(() => {
    if (phase === "select") {
      const timer = setInterval(() => {
        if (!sessionEndTimeRef.current) return;
        const diff = Math.max(0, Math.ceil((sessionEndTimeRef.current - Date.now()) / 1000));
        setRemainingSeconds(diff);
        if (diff <= 0) {
          clearInterval(timer);
          setPhase("queue");
          setQueueState("expired");
          showPopup("warning", "Sesi Berakhir", "Sesi pemilihan Anda telah kedaluwarsa. Silakan antri kembali.");
        }
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [phase, showPopup]);

  // Load daftar kelas saat modal ajukan dibuka jika belum terisi
  useEffect(() => {
    if (showAjukanModal && kelasList.length === 0) {
      let isMounted = true;
      void callRpcResilient<string[]>("daftar_kelas", undefined, {
        maxRetries: 2,
        baseDelayMs: 500,
        timeoutMs: 8000,
      }).then(({ data }) => {
        if (isMounted && Array.isArray(data)) {
          setKelasList(data);
          if (typeof window !== "undefined") {
            sessionStorage.setItem("krs_cached_daftar_kelas", JSON.stringify(data));
          }
        }
      });
      return () => {
        isMounted = false;
      };
    }
  }, [showAjukanModal, kelasList.length]);

  // Deteksi status koneksi offline perangkat
  const [isOffline, setIsOffline] = useState(() => {
    if (typeof navigator !== "undefined") {
      return !navigator.onLine;
    }
    return false;
  });
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Handler: Verifikasi NIM (dilengkapi debounce & retry jaringan)
  const handleCheckNim = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNim = nim.trim();
    if (!cleanNim) return;
    const now = Date.now();
    if (isCheckingNimRef.current || now - lastCheckNimAtRef.current < 500) return;

    isCheckingNimRef.current = true;
    lastCheckNimAtRef.current = now;
    setLoading(true);
    try {
      interface CekNimResponse {
        ok: boolean;
        error?: string;
        nama?: string;
        nama_samar?: string;
        kelas?: string;
        sudah_daftar?: boolean;
        sudah_terdaftar?: boolean;
        token?: string;
        pesan_admin?: string;
        status_kendala?: string;
        status_pengajuan?: string;
        alasan_kendala?: string;
        tipe_pesan?: string;
      }

      const { data, error } = await callRpcResilient<CekNimResponse>(
        "cek_nim",
        { p_nim: cleanNim },
        { maxRetries: 2, baseDelayMs: 550, timeoutMs: 10000 }
      );
      if (error) {
        showPopup(
          "danger",
          "Pengecekan Gagal",
          formatFriendlySystemError(error, "Gagal memeriksa NIM karena server sibuk."),
          undefined,
          undefined,
          {
            text: "Mengalami kendala? Laporkan ke Admin di Sini",
            action: () => setShowLaporModal(true),
            icon: "💬",
          }
        );
        return;
      }

      const res = data || { ok: false };

      // Jika NIM belum terdaftar dan memiliki riwayat pengajuan akses (pending / rejected)
      if (!res.ok && res.status_pengajuan) {
        if (res.status_pengajuan === "rejected") {
          setAdminNotice({
            type: "rejected",
            title: "Pengajuan Akses Ditolak",
            message: res.pesan_admin || "Pengajuan akses Anda belum dapat disetujui oleh admin.",
            instruction: "Silakan datang langsung ke Loket Admin FAPERTA untuk verifikasi lebih lanjut.",
          });
        } else {
          setAdminNotice({
            type: "pending",
            title: "Pengajuan Akses Sedang Diproses",
            message: res.pesan_admin
              ? `Pesan dari Admin: "${res.pesan_admin}"`
              : "Pengajuan verifikasi akses Anda sedang menunggu persetujuan admin prodi.",
            instruction: "Mohon menunggu atau hubungi Loket Admin FAPERTA jika mendesak.",
          });
        }
        return;
      }

      if (!res.ok) {
        setAdminNotice(null);
        showPopup(
          "danger",
          "NIM Tidak Ditemukan",
          res.error || "NIM belum terdaftar di sistem pemilihan mata kuliah.",
          undefined,
          undefined,
          {
            text: "NIM Belum Terdaftar? Ajukan Verifikasi Akses di Sini",
            action: () => setShowAjukanModal(true),
            icon: "📝",
          }
        );
        return;
      }

      // Bersihkan notice jika NIM valid
      setAdminNotice(null);

      const isRegistered = res.sudah_daftar || res.sudah_terdaftar;
      if (isRegistered) {
        if (typeof window !== "undefined") {
          sessionStorage.setItem("nim", cleanNim);
          localStorage.setItem("krs_saved_nim", cleanNim);
        }
        setRegisteredData({
          nim: cleanNim,
          nama: res.nama || res.nama_samar || "",
          kelas: res.kelas || "",
          token: res.token,
          pesan_admin: res.pesan_admin,
          status_kendala: res.status_kendala,
          alasan_kendala: res.alasan_kendala,
        });
        setShowRegisteredModal(true);
        return;
      }

      setStudentInfo({
        nama: res.nama || res.nama_samar,
        nama_samar: res.nama || res.nama_samar,
        kelas: res.kelas,
        sudah_terdaftar: false,
        pesan_admin: res.pesan_admin,
        status_kendala: res.status_kendala,
      });
    } catch (err: unknown) {
      const msg = formatFriendlySystemError(err, "Terjadi kesalahan saat memeriksa NIM.");
      showPopup("danger", "Kesalahan", msg, undefined, undefined, {
        text: "Laporkan Kendala Sistem ke Admin",
        action: () => setShowLaporModal(true),
        icon: "💬",
      });
    } finally {
      isCheckingNimRef.current = false;
      setLoading(false);
    }
  };

  // Handler: Masuk Antrian (dilengkapi debounce & retry idempoten untuk ratusan klik serempak)
  const handleJoinQueue = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNim = nim.trim();
    if (!cleanNim) return;
    const now = Date.now();
    if (isJoiningQueueRef.current || now - lastJoinQueueAtRef.current < 600) return;

    isJoiningQueueRef.current = true;
    lastJoinQueueAtRef.current = now;
    isExitingRef.current = false;
    setLoading(true);
    try {
      interface JoinQueueResponse {
        ok: boolean;
        error?: string;
        state?: string;
        token?: string;
        nomor?: number;
        posisi?: number;
        estimasi_menit?: number;
        sisa_detik?: number;
      }

      const { data, error } = await callRpcResilient<JoinQueueResponse>(
        "join_queue",
        {
          p_nim: cleanNim,
          p_pin: pin.trim() || null,
        },
        { maxRetries: 2, baseDelayMs: 700, timeoutMs: 12000 }
      );
      if (error) {
        showPopup(
          "danger",
          "Gagal Masuk Antrian",
          formatFriendlySystemError(error, "Gagal terhubung ke antrian server."),
          undefined,
          undefined,
          {
            text: "Mengalami Kendala? Laporkan ke Admin di Sini",
            action: () => setShowLaporModal(true),
            icon: "💬",
          }
        );
        return;
      }

      const res = data || { ok: false };
      if (!res.ok) {
        showPopup(
          "warning",
          "Akses Antrian Ditolak",
          res.error || "Gagal bergabung ke antrian.",
          undefined,
          undefined,
          {
            text: "Mengalami kendala? Laporkan Kendala / Hubungi Admin",
            action: () => setShowLaporModal(true),
            icon: "💬",
          }
        );
        return;
      }
      const curToken = res.token || "";
      setToken(curToken);
      sessionStorage.setItem("nim", cleanNim);
      sessionStorage.setItem("token", curToken);

      if (res.state === "active") {
        setPhase("select");
        if (typeof res.sisa_detik === "number") {
          setRemainingSeconds(res.sisa_detik);
          sessionEndTimeRef.current = Date.now() + res.sisa_detik * 1000;
        }
        void fetchOfferings(cleanNim, curToken);
      } else {
        lastJoinWaitingAtRef.current = Date.now();
        queuePositionRef.current = res.posisi ?? null;
        setPhase("queue");
        setQueueState(res.state || "waiting");
        setQueueNumber(res.nomor ?? null);
        setQueuePosition(res.posisi ?? null);
        setEstMinutes(res.estimasi_menit ?? null);
      }
    } catch (err: unknown) {
      const msg = formatFriendlySystemError(err, "Terjadi kesalahan koneksi ke antrian.");
      showPopup("danger", "Kesalahan Antrian", msg);
    } finally {
      isJoiningQueueRef.current = false;
      setLoading(false);
    }
  };

  // Handler: Toggle Offering Selection with Real-time Clash & Duplicate Protection
  const handleToggleOffering = (offering: Offering, replaceOfferingId?: number) => {
    // Jika offering sudah terpilih dan bukan pergantian kelas: toggle off (unselect)
    if (selectedIds.includes(offering.id) && !replaceOfferingId) {
      setSelectedIds((prev) => prev.filter((id) => id !== offering.id));
      return;
    }

    // Jika ada replaceOfferingId, filter keluar ID yang digantikan
    const activeSelectedIds = replaceOfferingId
      ? selectedIds.filter((id) => id !== replaceOfferingId)
      : selectedIds;

    const selectedItems = offerings.filter((o) => activeSelectedIds.includes(o.id));

    // Batas maksimal 4 mata kuliah terpilih
    if (activeSelectedIds.length >= 4) {
      showPopup("warning", "Batas Pilihan", "Anda hanya dapat memilih maksimal 4 mata kuliah.");
      return;
    }

    // Proteksi: Mata kuliah sudah terdaftar sebagai matkul wajib di jadwal kelas mahasiswa
    if (offering.sudah_di_kelas) {
      showPopup(
        "danger",
        "Mata Kuliah Wajib Kelas",
        `Mata kuliah "${offering.nama}" tidak dapat dipilih karena sudah menjadi mata kuliah wajib pada jadwal kelas Anda.`
      );
      return;
    }

    // Anti-duplikasi kelas untuk mata kuliah yang sama
    const offeringBase = getCourseBaseName(offering.nama);
    const isDuplicateCourse = selectedItems.some((item) => getCourseBaseName(item.nama) === offeringBase);
    if (isDuplicateCourse) {
      showPopup(
        "warning",
        "Mata Kuliah Sudah Dipilih",
        `Anda sudah memilih mata kuliah "${offering.nama}" di kelas lain. Setiap pilihan mata kuliah harus berbeda.`
      );
      return;
    }

    if (offering.bentrok_kelas) {
      showPopup(
        "warning",
        "Informasi Jadwal Bersamaan",
        `Perhatian: Jadwal "${offering.nama}" bersamaan dengan jadwal kelas Anda. Pilihan tetap disimpan (khusus mahasiswa mengulang atau penyesuaian jadwal).`
      );
    } else {
      const clash = findClashBetweenOfferings(offering, selectedItems);
      if (clash.hasClash) {
        showPopup(
          "warning",
          "Informasi Jadwal Bersamaan",
          `Perhatian: Jadwal "${offering.nama}" bersamaan dengan pilihan "${clash.conflictWith}":\n${clash.detail}\nPilihan tetap disimpan (khusus mahasiswa mengulang atau penyesuaian jadwal).`
        );
      }
    }

    setSelectedIds((prev) => {
      const base = replaceOfferingId ? prev.filter((id) => id !== replaceOfferingId) : prev;
      return [...base, offering.id];
    });
  };

  // Handler: Buka Modal Konfirmasi Pilihan & Langsung Simpan ke Database
  const handleSubmitSelection = () => {
    if (selectedIds.length < 1 || selectedIds.length > 4) {
      showPopup("warning", "Jumlah Pilihan Belum Sesuai", "Silakan pilih minimal 1 dan maksimal 4 mata kuliah.");
      return;
    }

    const selectedItems = offerings.filter((o) => selectedIds.includes(o.id));
    const details = selectedItems.map((item, idx) => {
      const scheduleText =
        item.jadwal && item.jadwal.length > 0
          ? item.jadwal
              .map(
                (j) =>
                  `${j.hari}, ${j.jam_mulai.slice(0, 5)} - ${j.jam_selesai.slice(0, 5)}${
                    j.ruang ? ` (${j.ruang})` : ""
                  }`
              )
              .join("; ")
          : "Jadwal belum ditentukan";

      return {
        label: `Pilihan #${idx + 1} • ${item.jenis === "matkul" ? "Mata Kuliah" : "Proyek Terapan"} (Kelas ${item.kelas || "A"})`,
        value: item.nama,
        schedule: scheduleText,
      };
    });

    showPopup(
      "confirm",
      "Konfirmasi Simpan Pilihan",
      "Pastikan mata kuliah pilihan Anda sudah sesuai (minimal 1, maksimal 4). Pilihan tidak dapat diubah kembali setelah disimpan.",
      details,
      async () => {
        if (isSubmittingDaftarRef.current) return;
        isSubmittingDaftarRef.current = true;
        setIsSubmitting(true);

        const verifySavedOnServer = async (): Promise<boolean> => {
          try {
            const { data: checkData } = await callRpcResilient<{
              ok?: boolean;
              pendaftaran?: { pilihan?: unknown[] };
            }>(
              "hasil_saya",
              { p_nim: nim.trim(), p_token: null },
              { maxRetries: 1, baseDelayMs: 600, timeoutMs: 8000 }
            );
            const hasPilihan = Boolean(
              checkData?.ok && checkData?.pendaftaran?.pilihan && checkData.pendaftaran.pilihan.length > 0
            );
            if (hasPilihan) {
              if (typeof window !== "undefined") {
                sessionStorage.removeItem("token");
                sessionStorage.removeItem("krs_selected_ids");
                localStorage.setItem("krs_saved_nim", nim.trim());
              }
              setShowEmailModal(true);
              return true;
            }
          } catch {
            // Abaikan dan lanjut ke pelaporan error utama
          }
          return false;
        };

        try {
          const { data, error } = await callRpcResilient<{ ok?: boolean; error?: string }>(
            "daftar",
            {
              p_nim: nim.trim(),
              p_token: token.trim(),
              p_offering_ids: selectedIds,
            },
            { isSafeToRetry: false, timeoutMs: 15000 }
          );

          if (error) {
            if (await verifySavedOnServer()) return;
            showPopup(
              "danger",
              "Gagal Mendaftar",
              formatFriendlySystemError(
                error,
                "Koneksi terputus saat menyimpan pilihan. Pilihan Anda masih tersimpan di layar, silakan coba tekan Simpan kembali."
              )
            );
            return;
          }

          const res = data || {};
          if (res.ok) {
            if (typeof window !== "undefined") {
              sessionStorage.removeItem("token");
              sessionStorage.removeItem("krs_selected_ids");
              localStorage.setItem("krs_saved_nim", nim.trim());
            }
            // Data resmi tersimpan di database -> baru munculkan Pop Up Email
            setShowEmailModal(true);
          } else {
            if (res.error && res.error.toLowerCase().includes("sudah pernah")) {
              if (await verifySavedOnServer()) return;
            }
            showPopup("danger", "Pendaftaran Ditolak", res.error || "Gagal menyimpan pendaftaran.");
          }
        } catch (err: unknown) {
          if (await verifySavedOnServer()) return;
          const msg = formatFriendlySystemError(err, "Kesalahan koneksi.");
          showPopup(
            "danger",
            "Kesalahan Jaringan",
            `${msg} Pilihan Anda tetap aman tersimpan, silakan coba tekan Simpan Pilihan kembali.`
          );
        } finally {
          isSubmittingDaftarRef.current = false;
          setIsSubmitting(false);
        }
      }
    );
  };

  // Handler: Kirim Email Bukti setelah Pendaftaran Sukses
  const handleKirimEmailSetelahDaftar = async (emailTujuan: string) => {
    setIsSendingEmail(true);
    const cleanNim = nim.trim();
    const cleanEmail = emailTujuan.trim();

    try {
      // 1. Simpan email mahasiswa ke database dan pastikan selesai (await)
      const { error: rpcErr } = await supabase.rpc("simpan_email_mahasiswa", {
        p_nim: cleanNim,
        p_email: cleanEmail,
      });

      if (rpcErr) {
        console.error("Gagal simpan email mahasiswa via RPC:", rpcErr);
      }

      // 2. Simpan di sessionStorage
      if (typeof window !== "undefined") {
        sessionStorage.setItem("krs_sent_email", cleanEmail);
      }

      // 3. Panggil API kirim email bukti via Brevo dengan keepalive
      try {
        void fetch("/api/send-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nim: cleanNim, email_tujuan: cleanEmail }),
          keepalive: true,
        }).catch(() => {});
      } catch {
        // Abaikan galat fetch background
      }

      setShowEmailModal(false);
      router.push(`/bukti?nim=${encodeURIComponent(cleanNim)}&email=${encodeURIComponent(cleanEmail)}`);
    } catch (err: unknown) {
      console.error("Kesalahan proses simpan email:", err);
      setShowEmailModal(false);
      router.push(`/bukti?nim=${encodeURIComponent(cleanNim)}&email=${encodeURIComponent(cleanEmail)}`);
    } finally {
      setIsSendingEmail(false);
    }
  };

  // Handler: Keluar / Logout dengan Konfirmasi & Bersihkan State Secara Tuntas
  const handleRequestExit = () => {
    showPopup(
      "confirm",
      "Konfirmasi Keluar",
      "Apakah Anda yakin ingin keluar dari portal pemilihan? Sesi antrian Anda akan dihentikan dan Anda akan kembali ke halaman awal.",
      undefined,
      () => {
        isExitingRef.current = true;
        hasVerifiedSessionOnMountRef.current = false;

        // Lepaskan sesi aktif di database seketika agar kuota antrian tidak tertahan 5 menit
        if (nim && token) {
          void supabase.rpc("batal_sesi_antrian", { p_nim: nim, p_token: token }).then(() => {}, () => {});
        }

        if (typeof window !== "undefined") {
          sessionStorage.clear();
        }
        hasShownQueueAlertRef.current = false;
        setHasQueue(false);
        setPhase("login");
        setNim("");
        setToken("");
        setPin("");
        setStudentInfo(null);
        setSelectedIds([]);
        setOfferings([]);
        setQueueState("");
        setQueueNumber(null);
        setQueuePosition(null);
        setRemainingSeconds(null);
        router.replace("/");
      }
    );
  };

  return (
    <>
      {isOffline && (
        <div
          role="status"
          style={{
            position: "sticky",
            top: 0,
            left: 0,
            right: 0,
            backgroundColor: "#b91c1c",
            color: "#ffffff",
            textAlign: "center",
            padding: "0.55rem 1rem",
            fontSize: "0.85rem",
            fontWeight: 600,
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "0.5rem",
            boxShadow: "0 2px 8px rgba(0,0,0,0.2)",
          }}
        >
          <span>Koneksi internet terputus. Sesi Anda tetap tersimpan, sistem akan terhubung otomatis saat online kembali.</span>
        </div>
      )}
      {networkWarning && !isOffline && (
        <div
          role="status"
          style={{
            position: "sticky",
            top: 0,
            left: 0,
            right: 0,
            backgroundColor: "#d97706",
            color: "#ffffff",
            textAlign: "center",
            padding: "0.55rem 1rem",
            fontSize: "0.85rem",
            fontWeight: 600,
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "0.5rem",
            boxShadow: "0 2px 8px rgba(0,0,0,0.2)",
          }}
        >
          <span>{networkWarning}</span>
        </div>
      )}
      <div className="container" style={{ maxWidth: 1080 }}>
      {phase !== "login" && (
        <header
          className="header-banner"
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            gap: "0.2rem",
            marginBottom: "0.85rem",
            padding: "0.65rem 0.85rem",
            width: "100%",
          }}
        >
          <div
            className="logo-container"
            style={{
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              width: "100%",
              margin: "0 auto 0.25rem auto",
            }}
          >
            <Image
              src="/logo-instiper.png"
              alt="Logo INSTIPER"
              width={62}
              height={56}
              priority
              style={{
                objectFit: "contain",
                display: "block",
                margin: "0 auto",
                width: 62,
                height: 56,
              }}
            />
          </div>
          <div
            style={{
              fontSize: "clamp(0.72rem, 2.6vw, 0.8rem)",
              fontWeight: 700,
              color: "var(--primary)",
              textTransform: "uppercase",
              letterSpacing: "0.04em",
              margin: "0.1rem auto 0.05rem",
              textAlign: "center",
              width: "100%",
            }}
          >
            Fakultas Pertanian INSTIPER Yogyakarta
          </div>
          <h1
            style={{
              fontSize: "clamp(1.05rem, 3.8vw, 1.25rem)",
              fontWeight: 800,
              color: "var(--text-main)",
              margin: "0 auto",
              letterSpacing: "-0.02em",
              textAlign: "center",
              lineHeight: 1.25,
              maxWidth: 420,
              width: "100%",
            }}
          >
            Sistem Pemilihan Mata Kuliah Pilihan
          </h1>
        </header>
      )}

      {phase === "login" && portalView === "gateway" && (
        <PortalGateway
          pilihanStatus={portalStatus}
          spStatus={spPortalStatus}
          onSelectPilihan={() => setPortalView("pilihan")}
        />
      )}

      {phase === "login" && portalView === "pilihan" && (
        <CheckNimCard
          nim={nim}
          setNim={setNim}
          studentInfo={studentInfo}
          loading={loading}
          portalStatus={portalStatus}
          countdownSeconds={portalCountdownSeconds}
          adminNotice={adminNotice}
          onClearNotice={() => setAdminNotice(null)}
          onCheckNim={handleCheckNim}
          onJoinQueue={handleJoinQueue}
          onResetVerification={() => {
            setStudentInfo(null);
            setAdminNotice(null);
          }}
          onOpenAjukanModal={() => setShowAjukanModal(true)}
          onBackToGateway={() => {
            setPortalView("gateway");
            setStudentInfo(null);
            setAdminNotice(null);
          }}
        />
      )}

      {phase === "queue" && (
        <QueueCard
          queueState={queueState}
          queueNumber={queueNumber}
          queuePosition={queuePosition}
          estMinutes={estMinutes}
          canRequeue={canRequeue}
          isServerBusy={isServerBusy}
          studentName={studentInfo?.nama || studentInfo?.nama_samar}
          onRequeue={() => handleJoinQueue({ preventDefault: () => {} } as React.FormEvent)}
          onExit={handleRequestExit}
        />
      )}

      {phase === "select" && (
        <OfferingSelector
          offerings={offerings}
          selectedIds={selectedIds}
          remainingSeconds={remainingSeconds}
          hasQueue={hasQueue}
          isSubmitting={isSubmitting}
          isRefreshingQuota={isRefreshingQuota}
          isLoadingOfferings={offeringsLoading}
          loadError={offeringsLoadError}
          onRefreshQuota={() => fetchOfferings(nim, token, true)}
          onRetryLoad={() => fetchOfferings(nim, token, false)}
          onToggleOffering={handleToggleOffering}
          onSubmitSelection={handleSubmitSelection}
          onLogout={handleRequestExit}
        />
      )}

      {!modalDialog.isOpen && (
        <AjukanAksesModal
          isOpen={showAjukanModal}
          onClose={() => setShowAjukanModal(false)}
          kelasList={kelasList}
          initialNim={nim}
          onSuccess={(msg) => {
            setShowAjukanModal(false);
            showPopup("info", "Pengajuan Terkirim", msg);
          }}
          onError={(err) => {
            setShowAjukanModal(false);
            showPopup("danger", "Pengajuan Gagal", err);
          }}
        />
      )}

      {!modalDialog.isOpen && (
        <LaporKendalaModal
          isOpen={showLaporModal}
          nim={registeredData?.nim || nim}
          nama={registeredData?.nama || studentInfo?.nama_samar || ""}
          onClose={() => setShowLaporModal(false)}
          onSuccess={(msg) => {
            setShowLaporModal(false);
            showPopup("info", "Laporan Terkirim", msg);
          }}
          onError={(err) => {
            setShowLaporModal(false);
            showPopup("danger", "Gagal Mengirim Laporan", err);
          }}
        />
      )}

      <EmailSetelahDaftarModal
        isOpen={showEmailModal}
        nim={nim}
        nama={studentInfo?.nama_samar || registeredData?.nama || ""}
        onKirimEmail={handleKirimEmailSetelahDaftar}
        isSending={isSendingEmail}
      />

      <InteractiveModal dialog={modalDialog} onClose={closeModal} />

      {/* Modal Interaktif Khusus Mahasiswa yang Sudah Menyelesaikan Pendaftaran */}
      {showRegisteredModal && registeredData && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(15, 23, 42, 0.65)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "1rem",
            animation: "fadeIn 0.15s ease-out",
          }}
        >
          <div
            className="card"
            style={{
              width: "100%",
              maxWidth: 480,
              maxHeight: "min(84vh, 600px)",
              overflowY: "auto",
              margin: "auto 0",
              backgroundColor: "#ffffff",
              boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.25)",
              borderRadius: "var(--radius-xl)",
              padding: "1.25rem 1.5rem",
              border: "1.5px solid var(--primary-border)",
            }}
          >
            <div style={{ textAlign: "center", marginBottom: "1rem" }}>
              <h3 style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text-main)", margin: "0 0 0.35rem 0" }}>
                Status : Pendaftaran telah Selesai
              </h3>
              <p style={{ fontSize: "0.875rem", color: "var(--text-muted)", margin: 0 }}>
                Mahasiswa <strong>{registeredData.nama || registeredData.nim}</strong> ({registeredData.nim})
                {registeredData.kelas && registeredData.kelas !== "-" ? ` • Kelas ${registeredData.kelas}` : ""}
              </p>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={() => {
                  if (typeof window !== "undefined") {
                    sessionStorage.setItem("nim", registeredData.nim);
                    sessionStorage.removeItem("token");
                    sessionStorage.removeItem("krs_selected_ids");
                    localStorage.setItem("krs_saved_nim", registeredData.nim);
                  }
                  setShowRegisteredModal(false);
                  router.push(`/bukti?nim=${encodeURIComponent(registeredData.nim)}`);
                }}
                style={{ padding: "0.85rem", fontSize: "0.95rem" }}
              >
                📄 Lihat Tanda Bukti Pemilihan Anda
              </button>

              {registeredData.status_kendala === "rejected" ? (
                <div
                  style={{
                    padding: "0.9rem 1rem",
                    borderRadius: "var(--radius-md)",
                    backgroundColor: "#fef2f2",
                    border: "1.5px solid #f87171",
                    color: "#991b1b",
                    fontSize: "0.825rem",
                    textAlign: "left",
                    lineHeight: 1.45,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontWeight: 800, marginBottom: "0.35rem", color: "#b91c1c" }}>
                    <span>⛔</span>
                    <span>Laporan Kendala Ditolak Admin</span>
                  </div>
                  <div
                    style={{
                      fontSize: "0.825rem",
                      fontWeight: 600,
                      color: "#7f1d1d",
                      backgroundColor: "#ffffff",
                      border: "1px solid #fecaca",
                      borderRadius: "var(--radius-sm)",
                      padding: "0.55rem 0.75rem",
                      marginBottom: "0.4rem",
                    }}
                  >
                    💬 Balasan Admin: &ldquo;{registeredData.pesan_admin || "Laporan kendala Anda telah ditolak oleh Admin Akademik."}&rdquo;
                  </div>
                  <div style={{ fontSize: "0.725rem", color: "#991b1b", opacity: 0.9 }}>
                    Keputusan admin bersifat final dan tidak dapat mengajukan laporan kendala kembali.
                  </div>
                </div>
              ) : registeredData.status_kendala === "pending" ? (
                <div
                  style={{
                    padding: "0.75rem 1rem",
                    borderRadius: "var(--radius-md)",
                    backgroundColor: "#fffbeb",
                    border: "1.5px dashed #f59e0b",
                    color: "#92400e",
                    fontSize: "0.825rem",
                    textAlign: "center",
                    fontWeight: 700,
                    lineHeight: 1.4,
                  }}
                >
                  <span>⏳ Laporan Kendala Anda Sedang Ditinjau Admin</span>
                  <div style={{ fontSize: "0.75rem", fontWeight: 500, marginTop: "2px", opacity: 0.9 }}>
                    Mohon menunggu tanggapan admin sebelum mengirim laporan baru.
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary btn-block"
                  onClick={() => {
                    setShowRegisteredModal(false);
                    setShowLaporModal(true);
                  }}
                  style={{
                    padding: "0.85rem 1.25rem",
                    fontSize: "0.875rem",
                    borderColor: "var(--warning-border)",
                    color: "var(--warning)",
                    backgroundColor: "var(--warning-light)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "0.35rem",
                    textAlign: "center",
                    fontWeight: 800,
                  }}
                >
                  <span style={{ fontSize: "1.35rem", lineHeight: 1 }}>⚠️</span>
                  <span style={{ lineHeight: 1.35 }}>
                    Laporkan Kendala / Ajukan Permohonan Reset
                  </span>
                </button>
              )}

              <button
                type="button"
                className="btn"
                onClick={() => setShowRegisteredModal(false)}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--text-muted)",
                  fontSize: "0.825rem",
                  padding: "0.4rem",
                  cursor: "pointer",
                }}
              >
                Tutup Jendela Ini
              </button>
            </div>
          </div>
        </div>
      )}

      {phase !== "select" && (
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
      )}
    </div>
    </>
  );
}
