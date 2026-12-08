// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// fake-stamp-reader.mjs — a stand-in for the Windows stamp reader (shared/process-table.mjs windowsStampReaderScript),
// for machines without PowerShell. It speaks the reader's protocol: one request a line, "<number> <pid>", one reply a
// line, "<number>:<row>", the row in the shape `parseWindowsRows` reads, or empty for a process it cannot find.
//
// The stamp it prints is this machine's own start stamp for the pid (`procStarttime`), written as the Windows tick count
// that `windowsTicksToMs` turns back into that number, so a record written from its answer is verified on this machine by
// the same check a stop makes. How it misbehaves is set by its environment:
//
//   FAKE_STAMP_DELAY_MS   wait this long before each reply
//   FAKE_STAMP_HOLD_DIR   reply to a request only once <dir>/<pid> exists
//   FAKE_STAMP_EXIT_NOW   exit at once, answering nothing
//   FAKE_STAMP_EXIT_ON    exit, unanswered, on the request with this count (1 is the first)
//   FAKE_STAMP_WRONG_PID  reply with the row of the next pid up
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { procStarttime } from "../../claim-liveness.mjs";

const env = process.env;
if (env.FAKE_STAMP_EXIT_NOW) process.exit(0);
const delay = Number(env.FAKE_STAMP_DELAY_MS ?? 0);
const exitOn = Number(env.FAKE_STAMP_EXIT_ON ?? 0);
const holdDir = env.FAKE_STAMP_HOLD_DIR ?? null;
const FILETIME_EPOCH = 116444736000000000n;

const rowFor = (pid) => {
  const stamp = procStarttime(pid);
  if (!stamp || !/^\d+$/.test(stamp)) return "";
  return `${pid}|${process.pid}|${BigInt(stamp) * 10000n + FILETIME_EPOCH}|1|invented stand-in ${pid}`;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The row is read when the request arrives, as the real reader's query is, and the reply may come later.
async function answer(id, pid) {
  const asked = env.FAKE_STAMP_WRONG_PID ? pid + 1 : pid;
  const row = Number.isInteger(pid) && pid > 0 ? rowFor(asked) : "";
  if (holdDir) while (!existsSync(join(holdDir, String(pid)))) await sleep(10);
  if (delay) await sleep(delay);
  process.stdout.write(`${id}:${row}\n`);
}

let count = 0;
const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  count++;
  if (exitOn && count === exitOn) process.exit(0);
  const [id, pid] = line.trim().split(" ");
  answer(id, Number(pid));
});
lines.on("close", () => process.exit(0));
