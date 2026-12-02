import { supabase } from "@/lib/supabase";

export interface RpcErrorLike {
  message: string;
  code?: string;
}

export interface ResilientRpcOptions {
  /** Maksimal percobaan ulang saat terjadi galat sementara (bawaan: 2, total 3 kali). */
  maxRetries?: number;
  /** Jeda dasar sebelum percobaan ulang pertama dalam ms (bawaan: 600). */
  baseDelayMs?: number;
  /** Batas waktu tunggu per percobaan dalam ms (bawaan: 12000). */
  timeoutMs?: number;
  /** Matikan retry otomatis untuk mutasi non-idempoten bila diperlukan. */
  isSafeToRetry?: boolean;
}

export interface ResilientRpcResult<T> {
  data: T | null;
  error: RpcErrorLike | null;
  attempts: number;
  timedOut: boolean;
}

const TRANSIENT_ERROR_PATTERNS = [
  "failed to fetch",
  "load failed",
  "network",
  "fetch",
  "timeout",
  "timed out",
  "waktu habis",
  "aborted",
  "econnreset",
  "etimedout",
  "429",
  "too many requests",
  "500",
  "502",
  "503",
  "504",
  "520",
  "522",
  "524",
  "bad gateway",
  "service unavailable",
  "gateway timeout",
  "pool",
];

/**
 * Deteksi apakah galat berasal dari kepadatan jaringan/gateway sementara sehingga aman dicoba ulang.
 */
export function isTransientRpcError(err: RpcErrorLike | unknown): boolean {
  if (!err) return false;
  const message =
    typeof err === "string"
      ? err
      : typeof (err as { message?: unknown }).message === "string"
      ? String((err as { message: string }).message)
      : "";
  const lower = message.toLowerCase();
  if (!lower) return false;
  return TRANSIENT_ERROR_PATTERNS.some((pattern) => lower.includes(pattern));
}

/**
 * Terjemahkan pesan teknis jaringan/timeout menjadi arahan berbahasa Indonesia yang jelas bagi mahasiswa.
 */
export function formatFriendlySystemError(
  err: RpcErrorLike | unknown,
  fallback = "Terjadi kendala koneksi saat menghubungi server. Silakan coba beberapa saat lagi."
): string {
  const raw =
    typeof err === "string"
      ? err.trim()
      : err instanceof Error
      ? err.message.trim()
      : typeof (err as { message?: unknown } | null)?.message === "string"
      ? String((err as { message: string }).message).trim()
      : "";

  if (!raw) return fallback;

  if (isTransientRpcError(raw)) {
    return "Koneksi sedang sibuk atau jaringan terganggu karena banyaknya mahasiswa yang mengakses bersamaan. Silakan tunggu beberapa detik lalu coba kembali.";
  }

  return raw;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Panggil Supabase RPC dengan pelindung timeout, exponential backoff, dan jitter acak
 * agar lonjakan ratusan pengguna serentak tidak langsung gagal atau memicu retry bersamaan.
 */
export async function callRpcResilient<T = unknown>(
  rpcName: string,
  params?: Record<string, unknown>,
  options: ResilientRpcOptions = {}
): Promise<ResilientRpcResult<T>> {
  const {
    maxRetries = 2,
    baseDelayMs = 600,
    timeoutMs = 12000,
    isSafeToRetry = true,
  } = options;

  const totalAttempts = isSafeToRetry ? Math.max(1, maxRetries + 1) : 1;
  let lastError: RpcErrorLike | null = null;
  let timedOut = false;

  for (let attempt = 0; attempt < totalAttempts; attempt++) {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    try {
      const rpcPromise = (
        params ? supabase.rpc(rpcName, params) : supabase.rpc(rpcName)
      ) as unknown as Promise<{ data: T | null; error: RpcErrorLike | null }>;

      const timeoutPromise = new Promise<{ data: null; error: RpcErrorLike; __timedOut: true }>(
        (resolve) => {
          timeoutId = setTimeout(() => {
            resolve({
              data: null,
              error: { message: "Waktu tunggu respons server habis (timeout)." },
              __timedOut: true,
            });
          }, timeoutMs);
        }
      );

      const raceResult = await Promise.race([rpcPromise, timeoutPromise]);
      if (timeoutId) clearTimeout(timeoutId);

      if ("__timedOut" in raceResult && raceResult.__timedOut) {
        timedOut = true;
        lastError = raceResult.error;
      } else {
        timedOut = false;
        if (!raceResult.error) {
          return {
            data: raceResult.data,
            error: null,
            attempts: attempt + 1,
            timedOut: false,
          };
        }
        lastError = {
          message: raceResult.error.message || "Terjadi kesalahan server.",
          code: raceResult.error.code,
        };
      }
    } catch (err: unknown) {
      if (timeoutId) clearTimeout(timeoutId);
      const msg = err instanceof Error ? err.message : "Terjadi kesalahan jaringan.";
      lastError = { message: msg };
    }

    const canRetry = attempt < totalAttempts - 1 && isTransientRpcError(lastError);
    if (!canRetry) {
      break;
    }

    // Exponential backoff + jitter acak (0.6x - 1.3x) mencegah gelombang retry serempak
    const expDelay = baseDelayMs * Math.pow(2, attempt);
    const jitteredDelay = Math.floor(expDelay * (0.6 + Math.random() * 0.7));
    await sleep(jitteredDelay);
  }

  return {
    data: null,
    error: lastError,
    attempts: totalAttempts,
    timedOut,
  };
}

export const QUEUE_POLL_BASE_MS = 10000;
export const QUEUE_POLL_BUSY_MS = 14000;
export const QUEUE_POLL_FAR_MS = 17000;
export const QUEUE_POLL_HIDDEN_MS = 28000;
export const QUEUE_POLL_MAX_MS = 35000;
export const QUEUE_FAR_POSITION_THRESHOLD = 100;

export interface AdaptivePollDelayParams {
  position: number | null;
  failCount: number;
  isServerBusy: boolean;
  isHidden: boolean;
  randomValue?: number;
}

/**
 * Hitung jeda polling antrian adaptif (minimal 10 detik) agar antrian belakang (>100)
 * dan tab yang tidak aktif menghemat kapasitas database tanpa melambatkan barisan depan.
 */
export function computeAdaptivePollDelay({
  position,
  failCount,
  isServerBusy,
  isHidden,
  randomValue,
}: AdaptivePollDelayParams): number {
  const rnd = typeof randomValue === "number" ? randomValue : Math.random();

  if (failCount > 0) {
    const backoffBase = Math.min(
      QUEUE_POLL_MAX_MS,
      Math.round(QUEUE_POLL_BASE_MS * Math.pow(1.5, failCount - 1))
    );
    return backoffBase + Math.floor(rnd * 3500);
  }

  if (isHidden) {
    return QUEUE_POLL_HIDDEN_MS + Math.floor(rnd * 4000);
  }

  if (position !== null && position > QUEUE_FAR_POSITION_THRESHOLD) {
    const farBase = isServerBusy ? Math.max(QUEUE_POLL_FAR_MS, 20000) : QUEUE_POLL_FAR_MS;
    return farBase + Math.floor(rnd * 3000);
  }

  const nearBase = isServerBusy ? QUEUE_POLL_BUSY_MS : QUEUE_POLL_BASE_MS;
  return nearBase + Math.floor(rnd * 2500);
}
