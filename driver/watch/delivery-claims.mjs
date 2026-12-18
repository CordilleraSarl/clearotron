// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A Watch sender must win permission to submit before sending. The private receipt and the test record each
// already have one lock. Keep the claim on that record, under that lock, so the worker, a competing sender
// and a confirmation can never overwrite one another. Only the winner receives the random token.

import { createHash, randomBytes } from "node:crypto";
import { load, save, withLockSync, receiptFile, deliveryTestFile, CouldNotLook } from "./store.mjs";
import { followerAccess, grantsForPass } from "./access.mjs";
import { HOLD_MS } from "./episodes.mjs";
import { outboxName } from "./packet-names.mjs";

const digest = (id, { sub, jti, courier, claimToken }) =>
  createHash("sha256").update(JSON.stringify([id, sub ?? null, jti ?? null, courier, claimToken])).digest("hex");
const nameOf = (record) => outboxName({ id: record.id, kind: record.kind ?? "watch-delivery-test" });
/** Does `caller` hold the current claim on this record, by its private receipt? */
export const claimHeldBy = (record, caller) => Boolean(record?.claim && caller?.claimToken && record.claim.digest === digest(record.id, caller));
export const activityDigest = (activity) => createHash("sha256").update(JSON.stringify(activity)).digest("hex");

/** A claim is a single attempt. A timeout is never permission to try again, even if the packet is still there. */
export function claimExpired(record, now) {
  return record?.state === "pending" && record.claim && !(Date.parse(record.claim.expiresAt) > new Date(now).getTime());
}

/** Called under the record lock. Preserve the digest for reconciliation with proof from the same attempt. */
export function expireClaim(file, record, now, removePacket) {
  if (!claimExpired(record, now)) return false;
  const at = new Date(now).toISOString();
  // A notice's channel is the agent's to choose, and an expired claim reported none: it names no channel. A test is
  // an email by design.
  const attempt = { at, outcome: "uncertain", via: record.kind ? null : "email", why: "claim-expired" };
  if (record.kind) {
    record.state = "uncertain";
    record.updatedAt = at;
    record.attempts.push(attempt);
  } else {
    record.state = "unverified";
    record.settled = { ...attempt, messageId: null, attestation: null };
  }
  save(file, record);
  removePacket(nameOf(record));
  return true;
}

/** A test may be the only pending message before delivery has ever been verified. */
export function expireTestClaim(root, now, removePacket) {
  const file = deliveryTestFile(root);
  try {
    if (claimExpired(load(file), now)) withLockSync(file, () => expireClaim(file, load(file), now, removePacket));
  } catch (e) {
    // An unreadable test cannot be verified or claimed. Other notices still have their own receipts.
    if (!(e instanceof CouldNotLook)) throw e;
  }
}

const currentAccess = (recipient) => followerAccess(grantsForPass())(recipient);

export function claimDelivery(root, id, { test, caller, now, outboxHas, removePacket, maySend = currentAccess, activityDeliveryId }) {
  const file = test ? deliveryTestFile(root) : receiptFile(root, id);
  const lost = { ok: true, deliveryId: id, claimed: false };
  return withLockSync(file, () => {
    const record = load(file);
    if (!record || record.id !== id) return { unknown: id };
    const at = now ?? new Date();
    if (expireClaim(file, record, at, removePacket)) return lost;
    const rejected = test ? record.state === "unverified" && record.settled?.outcome === "failed" : record.state === "failed";
    if (!rejected && (record.state !== "pending" || record.claim)) return lost;
    // A standalone activity packet requires an explicit opt-in to that very packet.
    // A mixed status can still travel alone, or with its separately identified section.
    if (!test && record.kind === "watch-activity") {
      if (activityDeliveryId !== id || !record.activityDigest) return lost;
    } else if (activityDeliveryId != null && (test || record.kind !== "watch-status-changed" ||
        !record.activity?.digest || record.activity.disabled || activityDeliveryId !== record.activity.id)) return lost;
    if (!record.handedOffAt || !outboxHas(nameOf(record), record, activityDeliveryId)) return lost;
    if (!test) {
      // The worker may have queued this notice before the person lost access. Look again
      // under the claim lock, even on a retry. Unknown permissions leave the packet untouched.
      const access = maySend(record.recipient);
      if (access === false) {
        record.state = "saved";
        record.updatedAt = new Date(at).toISOString();
        record.attempts.push({ at: record.updatedAt, outcome: "withdrawn", via: null, why: "access-lost" });
        save(file, record);
        removePacket(nameOf(record));
        return { withdrawn: record.recipient };
      }
      if (access !== true) return lost;
    }
    const claimToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(new Date(at).getTime() + HOLD_MS).toISOString();
    record.claim = { claimedBy: caller.courier, claimedAt: new Date(at).toISOString(), expiresAt,
      ...(activityDeliveryId ? { activityDeliveryId } : {}),
      digest: digest(id, { ...caller, claimToken }) };
    record.state = "pending";
    if (test) record.settled = null;
    else {
      record.updatedAt = record.claim.claimedAt;
      // A new claim after a failure starts its channels afresh. Every earlier attempt stays in `attempts`.
      delete record.underClaim;
    }
    save(file, record);
    return { ok: true, deliveryId: id, claimed: true, claimToken, expiresAt, ...(activityDeliveryId ? { activityDeliveryId } : {}) };
  });
}

/** Under the settlement lock: whether `caller` holds this record's current claim, ending an expired pending one first.
 * Returns a refusal, or null when the caller may report. */
export function holdsClaim(file, record, { caller, now, removePacket }) {
  if (!caller?.claimToken || !record.claim || record.claim.digest !== digest(record.id, caller) || record.state === "saved")
    return { refused: "the current delivery claim is required" };
  expireClaim(file, record, now, removePacket);
  return null;
}

/** Under the settlement lock. Replaying a receipt is safe. A later proof can confirm an uncertain send,
 * but a late rejection can never reopen one. A new claim after a rejection replaces the old digest. */
export function checkClaim(file, record, { caller, now, outcome, removePacket }) {
  const held = holdsClaim(file, record, { caller, now, removePacket });
  if (held) return held;
  const previous = record.kind ? record.state : record.settled?.outcome;
  if (previous === "sent") return { settled: record, alreadySent: true };
  if (previous === "failed" || previous === "uncertain") {
    if (previous === outcome) return { settled: record };
    if (previous !== "uncertain" || outcome !== "sent") return { refused: "the delivery attempt has ended" };
  }
  return null;
}
