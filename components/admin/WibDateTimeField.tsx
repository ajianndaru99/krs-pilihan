"use client";

import { formatWIBDateTime, getTodayWibDate, wibInputToIso } from "@/lib/portal-schedule";

interface WibDateTimeFieldProps {
  label: string;
  value: string;
  onChange: (nextVal: string) => void;
  disabled?: boolean;
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));

/**
 * Input tanggal + jam + menit WIB terpisah agar pemilihan waktu tidak mudah
 * tertutup otomatis oleh popover bawaan datetime-local browser.
 */
export function WibDateTimeField({ label, value, onChange, disabled = false }: WibDateTimeFieldProps) {
  const [datePart, timePart] = value.includes("T") ? value.split("T") : ["", ""];
  const [rawHour, rawMinute] = timePart.includes(":") ? timePart.split(":") : ["08", "00"];
  const hourPart = HOURS.includes(rawHour) ? rawHour : "08";
  const minutePart = MINUTES.includes(rawMinute) ? rawMinute : "00";

  const handleDateChange = (nextDate: string) => {
    if (!nextDate) {
      onChange("");
      return;
    }
    onChange(`${nextDate}T${hourPart}:${minutePart}`);
  };

  const handleTimeChange = (nextHour: string, nextMinute: string) => {
    const targetDate = datePart || getTodayWibDate();
    onChange(`${targetDate}T${nextHour}:${nextMinute}`);
  };

  const controlStyle = {
    padding: "0.48rem 0.55rem",
    borderRadius: "var(--radius-sm)",
    border: "1.5px solid var(--border-light)",
    fontSize: "0.82rem",
    backgroundColor: "#ffffff",
    color: "var(--text-main)",
    boxSizing: "border-box" as const,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
        <label style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-body)" }}>
          {label}
        </label>
        {value && !disabled && (
          <button
            type="button"
            onClick={() => onChange("")}
            style={{
              background: "none",
              border: "none",
              padding: 0,
              fontSize: "0.72rem",
              fontWeight: 600,
              color: "var(--danger)",
              cursor: "pointer",
              textDecoration: "underline",
            }}
          >
            Kosongkan
          </button>
        )}
      </div>

      <input
        type="date"
        aria-label={`${label} Tanggal`}
        value={datePart}
        disabled={disabled}
        onChange={(e) => handleDateChange(e.target.value)}
        style={{ ...controlStyle, width: "100%" }}
      />

      <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
        <select
          aria-label={`${label} Jam`}
          value={hourPart}
          disabled={disabled}
          onChange={(e) => handleTimeChange(e.target.value, minutePart)}
          style={{ ...controlStyle, flex: 1 }}
        >
          {HOURS.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
        <span style={{ fontWeight: 700, color: "var(--text-body)" }}>:</span>
        <select
          aria-label={`${label} Menit`}
          value={minutePart}
          disabled={disabled}
          onChange={(e) => handleTimeChange(hourPart, e.target.value)}
          style={{ ...controlStyle, flex: 1 }}
        >
          {MINUTES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-muted)", flexShrink: 0 }}>
          WIB
        </span>
      </div>

      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", minHeight: "1.1rem" }}>
        {value ? formatWIBDateTime(wibInputToIso(value)) : "Belum diatur"}
      </div>
    </div>
  );
}
