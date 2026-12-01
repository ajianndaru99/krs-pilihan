// ==============================================================================
// HELPER PENJADWALAN PORTAL & COUNTDOWN (WIB / ASIA/JAKARTA)
// Sistem Pemilihan KRS Mata Kuliah Pilihan — FAPERTA INSTIPER Yogyakarta
// ==============================================================================

/**
 * Format string ISO ke format tanggal dan jam Indonesia (Zona Waktu WIB).
 * Contoh: "Kamis, 26 Nov 2026, 08:00 WIB"
 */
export function formatWIBDateTime(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "-";

    return new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      weekday: "long",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d) + " WIB";
  } catch {
    return dateStr;
  }
}

/**
 * Format jam ringkas WIB.
 * Contoh: "08:00 WIB"
 */
export function formatWIBTime(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "-";

    return new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d) + " WIB";
  } catch {
    return dateStr;
  }
}

export interface CountdownMinuteParts {
  totalSeconds: number;
  days: number;
  hours: number;
  minutes: number;
  isExpired: boolean;
  formattedLabel: string;
}

/**
 * Pecah sisa detik ke hari, jam, dan menit saja (tanpa detik) untuk countdown portal.
 * Membulatkan ke atas ke menit terdekat selama sisa waktu > 0 agar tidak tampil 00:00 sebelum buka.
 */
export function formatCountdownMinutes(totalSeconds: number): CountdownMinuteParts {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds || 0));
  const isExpired = safeSeconds <= 0;
  const roundedTotalMinutes = safeSeconds > 0 ? Math.ceil(safeSeconds / 60) : 0;

  const days = Math.floor(roundedTotalMinutes / 1440);
  const hours = Math.floor((roundedTotalMinutes % 1440) / 60);
  const minutes = roundedTotalMinutes % 60;

  let formattedLabel = `${minutes} menit`;
  if (days > 0) {
    formattedLabel = `${days} hari ${hours} jam ${minutes} menit`;
  } else if (hours > 0) {
    formattedLabel = `${hours} jam ${minutes} menit`;
  }

  return {
    totalSeconds: safeSeconds,
    days,
    hours,
    minutes,
    isExpired,
    formattedLabel,
  };
}

/**
 * Konversi ISO UTC date string ke format value untuk <input type="datetime-local">
 * dalam perspektif waktu lokal WIB (+07:00).
 */
export function isoToWibInput(isoStr: string | null | undefined): string {
  if (!isoStr) return "";
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return "";

    // Gunakan hourCycle "h23" agar tengah malam selalu 00, bukan 24 (wajib untuk datetime-local)
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      hourCycle: "h23",
    });

    const parts = formatter.formatToParts(d);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || "00";

    const year = getPart("year");
    const month = getPart("month");
    const day = getPart("day");
    const rawHour = getPart("hour");
    const hour = rawHour === "24" ? "00" : rawHour;
    const minute = getPart("minute");

    return `${year}-${month}-${day}T${hour}:${minute}`;
  } catch {
    return "";
  }
}

/**
 * Mengambil tanggal hari ini di zona waktu WIB dalam format YYYY-MM-DD.
 */
export function getTodayWibDate(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Konversi nilai <input type="datetime-local"> (yang diinput admin dalam waktu WIB)
 * menjadi ISO string UTC (+07:00 offset).
 */
export function wibInputToIso(inputValue: string): string | null {
  if (!inputValue || !inputValue.trim()) return null;
  try {
    // Input format: "YYYY-MM-DDTHH:mm"
    // Buat representasi dengan offset WIB +07:00
    const clean = inputValue.trim();
    const withOffset = clean.length === 16 ? `${clean}:00+07:00` : `${clean}+07:00`;
    const d = new Date(withOffset);
    if (isNaN(d.getTime())) return null;
    return d.toISOString();
  } catch {
    return null;
  }
}
