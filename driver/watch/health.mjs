// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WHEN ONE FILING'S CHECKS COUNT AS INTERRUPTED.
//
// Silence is useful only when the last successful check is visible, so a filing's checks are either healthy or
// interrupted, and there is no third, "overdue" state. A filing is interrupted:
//
//   - at once, when an attempt made after the last valid read was denied: either the office refused the key
//     (`key-refused`), or the installation has no key to send and no request was made (`key-missing`). The two are
//     told apart by the attempt's recorded cause, which the sources set to `no-credential` only for a missing key; or
//   - after a full day without a valid read, once a scheduled attempt in that time has been missed: it failed, or
//     the machine was not running when it fell due. A daily check that is coming due, or is being made, is not
//     missed: an attempt counts as missed only once its grace period has passed.
//
// An interruption belongs to the filing. Another filing at the same office, read healthily, stays healthy.
//
// `key-rejected` is what earlier builds recorded for both denials. A record holding it says nothing about which one
// it was, so a reader shows it without a reason; nothing here writes it any more.

export const DAY_MS = 24 * 60 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;

/**
 * `{ interrupted: false }` or `{ interrupted: true, reason: "key-refused" | "key-missing" | "no-valid-read", since }`.
 * `lastValidAt` is the last valid read's time (ISO) or the watch's start; `lastAttempt` is `{ at, kind, cause }` with
 * `kind` "ok" or a read refusal; `intervalMs` is the source's schedule; `graceMs` is how long after a due time an
 * attempt may still arrive (retries within the source's limits included).
 */
export function interruptionOf({ lastValidAt, lastAttempt = null, now, intervalMs, graceMs = HOUR_MS }) {
  const valid = Date.parse(lastValidAt);
  const at = now instanceof Date ? now.getTime() : Date.parse(now);
  if (!Number.isFinite(valid) || !Number.isFinite(at)) return { interrupted: false };
  const attemptAt = lastAttempt ? Date.parse(lastAttempt.at) : NaN;
  if (lastAttempt?.kind === "denied" && attemptAt > valid)
    return { interrupted: true, reason: lastAttempt.cause === "no-credential" ? "key-missing" : "key-refused", since: lastAttempt.at };
  if (at - valid < DAY_MS) return { interrupted: false };
  // The first attempt due after the last valid read, and whether its grace has run out by now.
  const firstDue = valid + intervalMs;
  if (firstDue + graceMs > at) return { interrupted: false };
  return { interrupted: true, reason: "no-valid-read", since: new Date(valid + DAY_MS).toISOString() };
}
