import { createClient } from "@supabase/supabase-js";
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  process.stderr.write("NEXT_PUBLIC_SUPABASE_URL atau NEXT_PUBLIC_SUPABASE_ANON_KEY belum diisi di .env.local.\n");
  process.exit(1);
}

const userCount = Math.max(1, Number(process.env.SP_LOAD_USERS || 200));
const testNim = (process.env.SP_LOAD_TEST_NIM || "").trim();
const MAX_ERROR_RATE_PCT = 1;
const MAX_P95_MS = 3000;

const supabase = createClient(url, anonKey);

function percentile(sorted, pct) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return sorted[idx];
}

async function measureRpc(stats, name, fn) {
  const start = performance.now();
  try {
    const { error } = await fn();
    const ms = performance.now() - start;
    stats[name].latencies.push(ms);
    if (error) {
      stats[name].errors += 1;
      stats[name].sampleError = error.message;
    }
  } catch (err) {
    const ms = performance.now() - start;
    stats[name].latencies.push(ms);
    stats[name].errors += 1;
    stats[name].sampleError = err instanceof Error ? err.message : String(err);
  }
}

async function main() {
  const rpcNames = ["sp_portal_status_publik", "sp_cek_nim", "sp_hasil_saya"];
  if (testNim) rpcNames.push("sp_list_offerings");

  const stats = {};
  for (const name of rpcNames) {
    stats[name] = { latencies: [], errors: 0, sampleError: "" };
  }

  process.stdout.write(`Uji beban baca-saja SP: ${userCount} pengguna virtual serentak\n`);
  if (testNim) {
    process.stdout.write(`Termasuk sp_list_offerings memakai SP_LOAD_TEST_NIM\n`);
  }

  const startedAt = performance.now();
  await Promise.all(
    Array.from({ length: userCount }, async (_, i) => {
      const fakeNim = `LOADTEST-${i + 1}`;
      await measureRpc(stats, "sp_portal_status_publik", () => supabase.rpc("sp_portal_status_publik"));
      await measureRpc(stats, "sp_cek_nim", () => supabase.rpc("sp_cek_nim", { p_nim: fakeNim }));
      await measureRpc(stats, "sp_hasil_saya", () => supabase.rpc("sp_hasil_saya", { p_nim: fakeNim }));
      if (testNim) {
        await measureRpc(stats, "sp_list_offerings", () => supabase.rpc("sp_list_offerings", { p_nim: testNim }));
      }
    })
  );
  const totalSec = ((performance.now() - startedAt) / 1000).toFixed(2);

  let failed = false;
  let totalReq = 0;
  let totalErr = 0;

  for (const name of rpcNames) {
    const s = stats[name];
    const sorted = [...s.latencies].sort((a, b) => a - b);
    const p50 = Math.round(percentile(sorted, 50));
    const p95 = Math.round(percentile(sorted, 95));
    const max = Math.round(sorted[sorted.length - 1] || 0);
    const errPct = ((s.errors / sorted.length) * 100).toFixed(2);
    totalReq += sorted.length;
    totalErr += s.errors;

    process.stdout.write(
      `${name}: n=${sorted.length}, errors=${s.errors} (${errPct}%), p50=${p50}ms, p95=${p95}ms, max=${max}ms${
        s.sampleError ? ` [err: ${s.sampleError}]` : ""
      }\n`
    );

    if (Number(errPct) > MAX_ERROR_RATE_PCT || p95 > MAX_P95_MS) {
      failed = true;
    }
  }

  process.stdout.write(
    `Total: ${totalReq} request dalam ${totalSec}s, errors=${totalErr} (${((totalErr / Math.max(1, totalReq)) * 100).toFixed(2)}%)\n`
  );

  if (failed) {
    process.stderr.write(
      `GAGAL ambang batas (errors <= ${MAX_ERROR_RATE_PCT}% dan p95 <= ${MAX_P95_MS}ms).\n`
    );
    process.exit(1);
  }
  process.stdout.write("LULUS ambang batas uji beban baca-saja SP.\n");
}

main();
