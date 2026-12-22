"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { callRpcResilient, formatFriendlySystemError } from "@/lib/rpc-resilient";
import { findSpScheduleClash, parseSpOfferingsData } from "@/lib/sp-adapter";
import { getCourseBaseName } from "@/components/student/OfferingSelector";
import { InteractiveModal } from "@/components/student/InteractiveModal";
import { SpCheckNimCard } from "@/components/sp/SpCheckNimCard";
import { SpOfferingSelector } from "@/components/sp/SpOfferingSelector";
import { SpUsulanMatkulModal } from "@/components/sp/SpUsulanMatkulModal";
import type { ModalDetailItem, ModalDialogState } from "@/lib/types";
import type {
  SpBuktiResponse,
  SpOffering,
  SpPortalStatus,
  SpStudentCheckResponse,
  SpStudentUsulanItem,
} from "@/lib/sp-types";

const SP_QUOTA_REFRESH_MIN_MS = 10000;

function buildUsulanDetails(items: SpStudentUsulanItem[]): ModalDetailItem[] {
  return items.map((u) => ({
    label:
      u.status === "approved"
        ? `DISETUJUI ADMIN • ${u.sks_usulan} SKS`
        : u.status === "rejected"
          ? `DITOLAK ADMIN • ${u.sks_usulan} SKS`
          : `MENUNGGU ACC ADMIN • ${u.sks_usulan} SKS`,
    value: u.nama_matkul,
    subValue: u.catatan_admin ? `Catatan Admin: ${u.catatan_admin}` : undefined,
  }));
}

export default function SemesterPendekPage() {
  const router = useRouter();
  const [nim, setNim] = useState("");
  const [phase, setPhase] = useState<"login" | "select">("login");
  const [studentInfo, setStudentInfo] = useState<SpStudentCheckResponse | null>(null);
  const [portalStatus, setPortalStatus] = useState<SpPortalStatus | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(null);
  const [offerings, setOfferings] = useState<SpOffering[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);
  const [isRefreshingQuota, setIsRefreshingQuota] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showUsulanModal, setShowUsulanModal] = useState(false);
  const [usulanPrefill, setUsulanPrefill] = useState("");
  const submitLockRef = useRef(false);
  const lastQuotaRefreshAtRef = useRef(0);

  const [modal, setModal] = useState<ModalDialogState>({
    isOpen: false,
    type: "info",
    title: "",
    message: "",
  });

  const showPopup = useCallback(
    (
      type: ModalDialogState["type"],
      title: string,
      message: string,
      details?: ModalDetailItem[],
      onConfirm?: () => void,
      confirmText?: string
    ) => {
      setModal({
        isOpen: true,
        type,
        title,
        message,
        details,
        onConfirm,
        confirmText,
      });
    },
    []
  );

  const loadPortalStatus = useCallback(async () => {
    const { data, error } = await callRpcResilient<SpPortalStatus>("sp_portal_status_publik", undefined, {
      maxRetries: 2,
      baseDelayMs: 500,
      timeoutMs: 8000,
    });
    if (!error && data?.ok) {
      setPortalStatus(data);
      setCountdownSeconds(typeof data.seconds_remaining === "number" ? data.seconds_remaining : null);
    }
  }, []);

  useEffect(() => {
    void loadPortalStatus();
  }, [loadPortalStatus]);

  const countdownActive = countdownSeconds !== null && countdownSeconds > 0;
  useEffect(() => {
    if (!countdownActive) return;
    const timer = setInterval(() => {
      setCountdownSeconds((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          void loadPortalStatus();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [countdownActive, loadPortalStatus]);

  const minSks = portalStatus?.min_sks ?? studentInfo?.min_sks ?? 1;
  const maxSks = portalStatus?.max_sks ?? studentInfo?.max_sks ?? 6;

  const usulanList = useMemo(() => studentInfo?.usulan_saya ?? [], [studentInfo?.usulan_saya]);
  const hasPendingUsulan = useMemo(
    () =>
      Boolean(studentInfo?.has_pending_usulan) ||
      usulanList.some((u) => u.status === "pending"),
    [studentInfo?.has_pending_usulan, usulanList]
  );
  const approvedCourseNames = useMemo(
    () => usulanList.filter((u) => u.status === "approved").map((u) => u.nama_matkul),
    [usulanList]
  );

  const openSelectionScreen = useCallback(
    async (targetNim: string): Promise<boolean> => {
      const { data, error } = await callRpcResilient<unknown>(
        "sp_list_offerings",
        { p_nim: targetNim },
        { maxRetries: 2, baseDelayMs: 500, timeoutMs: 9000 }
      );
      if (error) {
        showPopup("danger", "Gagal Memuat Mata Kuliah", formatFriendlySystemError(error, "Gagal terhubung ke server."));
        return false;
      }
      const resObj = data as { ok?: boolean; error?: string } | null;
      if (resObj && resObj.ok === false) {
        showPopup("warning", "Tidak Dapat Membuka Pilihan", resObj.error || "Portal SP belum dibuka.");
        return false;
      }
      lastQuotaRefreshAtRef.current = Date.now();
      setOfferings(parseSpOfferingsData(data));
      setSelectedIds([]);
      setPhase("select");
      return true;
    },
    [showPopup]
  );

  const evaluateNimAndRoute = useCallback(
    async (cleanNim: string) => {
      setLoading(true);
      try {
        const { data, error } = await callRpcResilient<SpStudentCheckResponse>(
          "sp_cek_nim",
          { p_nim: cleanNim },
          { maxRetries: 2, baseDelayMs: 500, timeoutMs: 9000 }
        );
        if (error) {
          showPopup("danger", "Gagal Memeriksa NIM", formatFriendlySystemError(error, "Koneksi bermasalah."));
          return;
        }
        if (!data?.ok) {
          showPopup("danger", "NIM Tidak Ditemukan", data?.error || "NIM tidak terdaftar di data mahasiswa.");
          return;
        }

        setStudentInfo(data);
        if (data.sudah_daftar) {
          setPhase("login");
          return;
        }

        const myUsulan = data.usulan_saya ?? [];
        const stillPending =
          Boolean(data.has_pending_usulan) || myUsulan.some((u) => u.status === "pending");

        if (stillPending) {
          setPhase("login");
          showPopup(
            "warning",
            "Usulan Mata Kuliah Sedang Pending",
            "Usulan mata kuliah Anda sedang ditinjau oleh admin. Anda belum dapat menyimpan pilihan KRS SP sampai admin memberikan ACC atau penolakan.",
            buildUsulanDetails(myUsulan)
          );
          return;
        }

        const approvedItems = myUsulan.filter((u) => u.status === "approved");
        const rejectedItems = myUsulan.filter((u) => u.status === "rejected");

        // Jika ada usulan yang di-ACC admin dan tidak ada lagi pending: langsung masuk ke pilihan matkul + pop-up info pada NIM ini
        if (approvedItems.length > 0 && data.portal_open !== false) {
          const opened = await openSelectionScreen(data.nim || cleanNim);
          if (opened) {
            showPopup(
              "info",
              "Usulan Mata Kuliah Disetujui Admin",
              "Mata kuliah yang Anda usulkan telah di-ACC admin dan sudah masuk ke daftar pilihan. Silakan pilih seluruh mata kuliah SP Anda sekaligus sekarang.",
              buildUsulanDetails(myUsulan)
            );
          }
          return;
        }

        // Jika tidak ada ACC namun ada usulan yang ditolak admin: tampilkan pop-up info beserta catatan admin
        if (rejectedItems.length > 0) {
          setPhase("login");
          showPopup(
            "warning",
            "Informasi Keputusan Usulan Mata Kuliah",
            "Admin telah meninjau usulan mata kuliah Anda. Silakan periksa catatan admin di bawah sebelum melanjutkan pemilihan mata kuliah.",
            buildUsulanDetails(rejectedItems)
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [openSelectionScreen, showPopup]
  );

  const handleCheckNim = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNim = nim.trim();
    if (!cleanNim) return;
    await evaluateNimAndRoute(cleanNim);
  };

  const handleProceedSelect = async () => {
    const cleanNim = studentInfo?.nim || nim.trim();
    if (!cleanNim) return;
    if (hasPendingUsulan) {
      showPopup(
        "warning",
        "Masih Ada Usulan Pending",
        "Mohon tunggu keputusan ACC atau penolakan admin atas usulan mata kuliah Anda sebelum mengisi pilihan."
      );
      return;
    }
    setLoading(true);
    try {
      await openSelectionScreen(cleanNim);
    } finally {
      setLoading(false);
    }
  };

  const verifySavedOnServer = useCallback(
    async (targetNim: string): Promise<boolean> => {
      const { data } = await callRpcResilient<SpBuktiResponse>(
        "sp_hasil_saya",
        { p_nim: targetNim },
        { maxRetries: 2, baseDelayMs: 600, timeoutMs: 9000 }
      );
      const saved = Boolean(data?.ok && data.pendaftaran && data.pendaftaran.pilihan.length > 0);
      if (!saved) return false;

      if (typeof window !== "undefined") {
        sessionStorage.setItem("sp_nim", targetNim);
        localStorage.setItem("sp_saved_nim", targetNim);
      }
      router.push(`/sp/bukti?nim=${encodeURIComponent(targetNim)}`);
      return true;
    },
    [router]
  );

  const handleRefreshQuota = async () => {
    const cleanNim = (studentInfo?.nim || nim).trim();
    if (!cleanNim || isRefreshingQuota) return;

    const elapsed = Date.now() - lastQuotaRefreshAtRef.current;
    if (elapsed < SP_QUOTA_REFRESH_MIN_MS) {
      const waitSec = Math.ceil((SP_QUOTA_REFRESH_MIN_MS - elapsed) / 1000);
      showPopup("info", "Tunggu Sebentar", `Data baru saja diperbarui. Coba lagi dalam ${waitSec} detik.`);
      return;
    }

    setIsRefreshingQuota(true);
    try {
      const { data, error } = await callRpcResilient<unknown>(
        "sp_list_offerings",
        { p_nim: cleanNim },
        { maxRetries: 1, baseDelayMs: 500, timeoutMs: 9000 }
      );
      if (error) {
        showPopup("danger", "Gagal Memuat Ulang", formatFriendlySystemError(error, "Koneksi bermasalah."));
        return;
      }
      const fresh = parseSpOfferingsData(data);
      lastQuotaRefreshAtRef.current = Date.now();
      setOfferings(fresh);

      const fullRemovedNames = fresh
        .filter((o) => selectedIds.includes(o.id) && o.sisa <= 0)
        .map((o) => `${o.nama} (Kelas ${o.kelas})`);

      if (fullRemovedNames.length > 0) {
        const fullIds = new Set(fresh.filter((o) => o.sisa <= 0).map((o) => o.id));
        setSelectedIds((prev) => prev.filter((id) => !fullIds.has(id)));
        showPopup(
          "warning",
          "Pilihan Dihapus Karena Kuota Penuh",
          `Mata kuliah berikut baru saja penuh dan dikeluarkan dari pilihan Anda: ${fullRemovedNames.join(", ")}.`
        );
      }
    } finally {
      setIsRefreshingQuota(false);
    }
  };

  const handleToggleOffering = (off: SpOffering) => {
    if (selectedIds.includes(off.id)) {
      setSelectedIds((prev) => prev.filter((id) => id !== off.id));
      return;
    }

    const selectedItems = offerings.filter((o) => selectedIds.includes(o.id));
    const currentSks = selectedItems.reduce((sum, item) => sum + item.sks, 0);

    if (currentSks + off.sks > maxSks) {
      showPopup(
        "warning",
        "Batas SKS Terlampaui",
        `Menambahkan "${off.nama}" (${off.sks} SKS) akan membuat total menjadi ${currentSks + off.sks} SKS, melebihi batas maksimal ${maxSks} SKS.`
      );
      return;
    }

    const targetBase = getCourseBaseName(off.nama);
    if (selectedItems.some((item) => getCourseBaseName(item.nama) === targetBase)) {
      showPopup("warning", "Mata Kuliah Sama", `Anda sudah memilih mata kuliah "${off.nama}" di kelas lain.`);
      return;
    }

    const clash = findSpScheduleClash(off, selectedItems);
    if (clash.hasClash) {
      showPopup(
        "warning",
        "Informasi Jadwal Bersamaan",
        `Jadwal "${off.nama}" bersamaan dengan ${clash.conflictWith}: ${clash.detail}. Pilihan tetap diperbolehkan, pastikan Anda dapat mengikuti perkuliahan.`
      );
    }

    setSelectedIds((prev) => [...prev, off.id]);
  };

  const handleSubmitSelection = () => {
    if (hasPendingUsulan) {
      showPopup(
        "warning",
        "Usulan Masih Pending",
        "Anda masih memiliki usulan mata kuliah yang menunggu ACC admin. Tunggu keputusan admin sebelum menyimpan pilihan."
      );
      return;
    }

    const selectedItems = offerings.filter((o) => selectedIds.includes(o.id));
    const totalSks = selectedItems.reduce((sum, item) => sum + item.sks, 0);

    if (totalSks < minSks || totalSks > maxSks) {
      showPopup("warning", "Total SKS Tidak Sesuai", `Pilih minimal ${minSks} SKS dan maksimal ${maxSks} SKS.`);
      return;
    }

    const details: ModalDetailItem[] = selectedItems.map((item, idx) => ({
      label: `Pilihan #${idx + 1} • ${item.sks} SKS (Kelas ${item.kelas})`,
      value: item.kode_mk ? `${item.kode_mk} - ${item.nama}` : item.nama,
      schedule:
        item.jadwal?.length > 0
          ? item.jadwal
              .map(
                (j) =>
                  `${j.hari}, ${j.jam_mulai.slice(0, 5)}-${j.jam_selesai.slice(0, 5)}${j.ruang ? ` (${j.ruang})` : ""}`
              )
              .join("; ")
          : "Jadwal menyusul",
    }));

    showPopup(
      "confirm",
      "Konfirmasi Simpan KRS SP",
      `Total ${selectedItems.length} mata kuliah (${totalSks} dari maks. ${maxSks} SKS). Pengisian hanya dapat dilakukan 1 kali dan tidak dapat ditambah lagi setelah dikirim.`,
      details,
      async () => {
        if (submitLockRef.current) return;
        submitLockRef.current = true;
        setIsSubmitting(true);

        const targetNim = (studentInfo?.nim || nim).trim();
        try {
          const { data, error } = await callRpcResilient<{ ok?: boolean; error?: string }>(
            "sp_daftar",
            { p_nim: targetNim, p_offering_ids: selectedIds },
            { maxRetries: 1, baseDelayMs: 600, timeoutMs: 12000 }
          );

          setModal((prev) => ({ ...prev, isOpen: false }));

          const errText = data?.error || "";
          const shouldVerify =
            Boolean(error) || (data?.ok === false && errText.toLowerCase().includes("sudah pernah mengisi"));
          if (shouldVerify) {
            const recovered = await verifySavedOnServer(targetNim);
            if (recovered) return;
          }

          if (error) {
            showPopup("danger", "Gagal Menyimpan", formatFriendlySystemError(error, "Koneksi ke server terganggu."));
            return;
          }
          if (!data?.ok) {
            showPopup("warning", "Pendaftaran Ditolak", errText || "Gagal menyimpan pilihan SP.");
            if (errText.toLowerCase().includes("menunggu keputusan admin")) {
              await evaluateNimAndRoute(targetNim);
            } else {
              await openSelectionScreen(targetNim);
            }
            return;
          }

          if (typeof window !== "undefined") {
            sessionStorage.setItem("sp_nim", targetNim);
            localStorage.setItem("sp_saved_nim", targetNim);
          }
          router.push(`/sp/bukti?nim=${encodeURIComponent(targetNim)}`);
        } finally {
          submitLockRef.current = false;
          setIsSubmitting(false);
        }
      },
      "Kirim"
    );
  };

  const handleUsulanSubmitted = async (serverMsg: string) => {
    const cleanNim = (studentInfo?.nim || nim).trim();
    setSelectedIds([]);
    setPhase("login");
    if (cleanNim) {
      const { data } = await callRpcResilient<SpStudentCheckResponse>(
        "sp_cek_nim",
        { p_nim: cleanNim },
        { maxRetries: 1, baseDelayMs: 400, timeoutMs: 8000 }
      );
      if (data?.ok) {
        setStudentInfo(data);
      }
    }
    showPopup(
      "info",
      "Usulan Terkirim (Menunggu ACC Admin)",
      `${serverMsg} Status NIM Anda saat ini Pending hingga admin melakukan ACC atau menolak usulan tersebut, sehingga seluruh mata kuliah dapat Anda pilih sekaligus nanti.`
    );
  };

  return (
    <div className="container" style={{ maxWidth: 1040 }}>
      {phase === "select" && (
        <header style={{ textAlign: "center", padding: "0.75rem 0 1rem" }}>
          <Image
            src="/logo-instiper.png"
            alt="Logo INSTIPER"
            width={54}
            height={50}
            style={{ objectFit: "contain", margin: "0 auto 0.25rem", display: "block" }}
          />
          <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--primary)", textTransform: "uppercase" }}>
            Fakultas Pertanian INSTIPER Yogyakarta
          </div>
          <h1 style={{ fontSize: "1.2rem", fontWeight: 800, margin: "0.15rem 0 0.2rem", color: "var(--text-main)" }}>
            Pemilihan Mata Kuliah Semester Pendek (SP)
          </h1>
          <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
            <strong>{studentInfo?.nama}</strong> ({studentInfo?.nim}) • Kelas: {studentInfo?.kelas || "-"}
          </div>
        </header>
      )}

      {phase === "login" ? (
        <SpCheckNimCard
          nim={nim}
          setNim={setNim}
          studentInfo={studentInfo}
          loading={loading}
          portalStatus={portalStatus}
          countdownSeconds={countdownSeconds}
          onCheckNim={handleCheckNim}
          onRefreshNimStatus={() => {
            const target = (studentInfo?.nim || nim).trim();
            if (target) void evaluateNimAndRoute(target);
          }}
          onResetStudent={() => {
            setStudentInfo(null);
            setSelectedIds([]);
          }}
          onProceedSelect={handleProceedSelect}
          onRequestUsulan={() => {
            setUsulanPrefill("");
            setShowUsulanModal(true);
          }}
          onGoBukti={(targetNim) => router.push(`/sp/bukti?nim=${encodeURIComponent(targetNim)}`)}
        />
      ) : (
        <SpOfferingSelector
          offerings={offerings}
          selectedIds={selectedIds}
          minSks={minSks}
          maxSks={maxSks}
          isSubmitting={isSubmitting}
          isRefreshingQuota={isRefreshingQuota}
          hasPendingUsulan={hasPendingUsulan}
          approvedCourseNames={approvedCourseNames}
          onToggleOffering={handleToggleOffering}
          onSubmitSelection={handleSubmitSelection}
          onResetAll={() => setSelectedIds([])}
          onBack={() => {
            setPhase("login");
            setSelectedIds([]);
          }}
          onRequestUsulan={(prefill) => {
            setUsulanPrefill(prefill);
            setShowUsulanModal(true);
          }}
          onRefreshQuota={() => void handleRefreshQuota()}
        />
      )}

      <SpUsulanMatkulModal
        isOpen={showUsulanModal}
        nim={(studentInfo?.nim || nim).trim()}
        initialNama={usulanPrefill}
        maxSks={maxSks}
        onClose={() => setShowUsulanModal(false)}
        onSubmitted={(msg) => void handleUsulanSubmitted(msg)}
      />

      <InteractiveModal dialog={modal} onClose={() => setModal((prev) => ({ ...prev, isOpen: false }))} />
    </div>
  );
}
