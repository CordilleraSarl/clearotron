// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// In-memory courier for driver tests with a simulated outbox. Obtain the same claim a sender needs in production.
// Keep the grant for confirmation retries, and discard it after a proved rejection.
import { claimDelivery } from "../watch/delivery-claims.mjs";
import { load, receiptFile } from "../watch/store.mjs";
import { settleNotice as confirmNotice } from "../watch/notices.mjs";
import { settleDeliveryTest as confirmTest } from "../watch/delivery-test.mjs";

const grants = new Map();
function settle(root, id, options, test) {
  const key = JSON.stringify([root, id, test]);
  const caller = { courier: "example-courier" };
  if (!grants.has(key)) {
    const activityDeliveryId = !test && load(receiptFile(root, id))?.kind === "watch-activity" ? id : options.activityDeliveryId;
    const result = claimDelivery(root, id, { test, caller, activityDeliveryId,
      now: options.now, outboxHas: () => true, maySend: () => true, removePacket: () => {} });
    if (result.busy) return { busy: id };
    if (result.unknown) return result;
    if (!result.claimed) throw new Error("the example courier could not claim the packet");
    if (result.activityDeliveryId !== activityDeliveryId) throw new Error("the grant covers different events");
    grants.set(key, result.claimToken);
  }
  caller.claimToken = grants.get(key);
  const confirm = test ? confirmTest : confirmNotice;
  const result = confirm(root, id, { ...options, caller, removePacket: () => {} });
  if (result.settled && options.outcome === "failed") grants.delete(key);
  return result;
}

export const settleNotice = (root, id, options) => settle(root, id, options, false);
export const settleDeliveryTest = (root, id, options) => settle(root, id, options, true);
