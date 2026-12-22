// ==============================================================================
// HOOK TERPUSAT (SINGLE SOURCE OF TRUTH) DATA ADMIN SEMESTER PENDEK (SP)
// Menjaga sinkronisasi instan antara Header KPI, Sidebar Badge, dan Tabel SP
// ==============================================================================

import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "./supabase";
import {
  normalizeSpAdminStatus,
  parseSpOfferingsData,
  parseSpPendaftarData,
  parseSpUsulanData,
} from "./sp-adapter";
import type {
  SpAdminStatus,
  SpOffering,
  SpPendaftarItem,
  SpUsulanItem,
  SpUsulanRingkasan,
} from "./sp-types";

// Interval polling cepat saat admin aktif membuka menu SP (tetap patuh aturan >= 10 detik)
export const SP_ACTIVE_POLL_INTERVAL_MS = 10000;
const SP_TAB_SWITCH_THROTTLE_MS = 2500;

export interface UseSpAdminDataResult {
  spStatus: SpAdminStatus | null;
  spOfferings: SpOffering[];
  spPendaftar: SpPendaftarItem[];
  spUsulan: SpUsulanItem[];
  spUsulanRingkasan: SpUsulanRingkasan[];
  spLoading: boolean;
  spSchemaMissing: string | null;
  spUsulanSchemaError: string | null;
  refreshSpAll: (silent?: boolean) => Promise<void>;
  applyOptimisticPayment: (nim: string, nextPaid: boolean, nextNote?: string | null) => void;
}

export function useSpAdminData(
  enabled: boolean,
  isSpMode: boolean,
  activeTabKey: string
): UseSpAdminDataResult {
  const [spStatus, setSpStatus] = useState<SpAdminStatus | null>(null);
  const [spOfferings, setSpOfferings] = useState<SpOffering[]>([]);
  const [spPendaftar, setSpPendaftar] = useState<SpPendaftarItem[]>([]);
  const [spUsulan, setSpUsulan] = useState<SpUsulanItem[]>([]);
  const [spUsulanRingkasan, setSpUsulanRingkasan] = useState<SpUsulanRingkasan[]>([]);
  const [spLoading, setSpLoading] = useState(true);
  const [spSchemaMissing, setSpSchemaMissing] = useState<string | null>(null);
  const [spUsulanSchemaError, setSpUsulanSchemaError] = useState<string | null>(null);

  const inFlightRef = useRef(false);
  const lastFetchedAtRef = useRef(0);

  const refreshSpAll = useCallback(async (silent = false) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (!silent) setSpLoading(true);

    try {
      const [stRes, offRes, pendRes, usulanRes] = await Promise.all([
        supabase.rpc("admin_sp_status"),
        supabase.rpc("admin_sp_list_offerings"),
        supabase.rpc("admin_sp_list_pendaftar"),
        supabase
          .rpc("admin_sp_list_usulan")
          .then((r) => r, (err: unknown) => ({ data: null, error: { message: String(err) } })),
      ]);

      const coreErr = stRes.error || offRes.error || pendRes.error;
      if (coreErr) {
        setSpSchemaMissing(coreErr.message);
        return;
      }

      setSpSchemaMissing(null);
      const nextOfferings = parseSpOfferingsData(offRes.data);
      const nextPendaftar = parseSpPendaftarData(pendRes.data);
      let nextPendingUsulan = 0;

      if (usulanRes.error) {
        setSpUsulanSchemaError(usulanRes.error.message);
        setSpUsulan([]);
        setSpUsulanRingkasan([]);
      } else {
        const resObj = usulanRes.data as { ok?: boolean; error?: string } | null;
        if (resObj && resObj.ok === false) {
          setSpUsulanSchemaError(resObj.error || "Gagal memuat usulan mata kuliah SP.");
          setSpUsulan([]);
          setSpUsulanRingkasan([]);
        } else {
          setSpUsulanSchemaError(null);
          const parsedUsulan = parseSpUsulanData(usulanRes.data);
          setSpUsulan(parsedUsulan.usulan);
          setSpUsulanRingkasan(parsedUsulan.ringkasan);
          nextPendingUsulan = parsedUsulan.usulan.filter((u) => u.status === "pending").length;
        }
      }

      const baseStatus = normalizeSpAdminStatus(stRes.data);
      if (baseStatus) {
        const paidCount = nextPendaftar.filter((p) => p.sudah_bayar).length;
        // Kunci konsistensi 100%: angka header & sidebar dihitung dari array tabel yang sama persis
        setSpStatus({
          ...baseStatus,
          total_offerings: nextOfferings.length,
          total_pendaftar: nextPendaftar.length,
          sudah_bayar: paidCount,
          belum_bayar: nextPendaftar.length - paidCount,
          pending_usulan: usulanRes.error ? baseStatus.pending_usulan : nextPendingUsulan,
        });
      }

      setSpOfferings(nextOfferings);
      setSpPendaftar(nextPendaftar);
      lastFetchedAtRef.current = Date.now();
    } finally {
      inFlightRef.current = false;
      if (!silent) setSpLoading(false);
    }
  }, []);

  // Muat awal saat sesi admin aktif
  useEffect(() => {
    if (!enabled) return;
    void refreshSpAll(false);
  }, [enabled, refreshSpAll]);

  // Penyegaran cepat saat admin berpindah sub-tab SP (throttled 2.5 detik agar ringan)
  useEffect(() => {
    if (!enabled || !isSpMode) return;
    if (Date.now() - lastFetchedAtRef.current >= SP_TAB_SWITCH_THROTTLE_MS) {
      void refreshSpAll(true);
    }
  }, [enabled, isSpMode, activeTabKey, refreshSpAll]);

  // Polling 10 detik saat admin aktif memantau tab SP, otomatis jeda saat tab browser di latar
  useEffect(() => {
    if (!enabled || !isSpMode) return;

    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void refreshSpAll(true);
    }, SP_ACTIVE_POLL_INTERVAL_MS);

    const handleVis = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void refreshSpAll(true);
      }
    };
    document.addEventListener("visibilitychange", handleVis);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVis);
    };
  }, [enabled, isSpMode, refreshSpAll]);

  const applyOptimisticPayment = useCallback(
    (nim: string, nextPaid: boolean, nextNote?: string | null) => {
      setSpPendaftar((prev) => {
        const updated = prev.map((item) => {
          if (item.nim !== nim) return item;
          return {
            ...item,
            sudah_bayar: nextPaid,
            paid_at: nextPaid ? item.paid_at || new Date().toISOString() : null,
            payment_note:
              nextNote === undefined ? item.payment_note : (nextNote || "").trim(),
          };
        });
        const paidCount = updated.filter((p) => p.sudah_bayar).length;
        setSpStatus((st) =>
          st
            ? {
                ...st,
                total_pendaftar: updated.length,
                sudah_bayar: paidCount,
                belum_bayar: updated.length - paidCount,
              }
            : st
        );
        return updated;
      });
    },
    []
  );

  return {
    spStatus,
    spOfferings,
    spPendaftar,
    spUsulan,
    spUsulanRingkasan,
    spLoading,
    spSchemaMissing,
    spUsulanSchemaError,
    refreshSpAll,
    applyOptimisticPayment,
  };
}
