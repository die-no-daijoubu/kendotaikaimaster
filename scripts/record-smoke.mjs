/**
 * Records a smoke script's pass count to `smoke-record.json`, so what a run
 * actually checked is written down rather than remembered. A count that drops
 * between runs means a check stopped running, which is the failure mode a
 * green suite cannot show you.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";

export function recordSmoke(name, passedCount) {
  const path = "smoke-record.json";
  const record = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  record[name] = {
    passed: passedCount,
    at: new Date().toISOString(),
    base: process.env.SMOKE_BASE_URL ?? "http://localhost:3000",
  };
  writeFileSync(path, JSON.stringify(record, null, 2) + "\n");
}
