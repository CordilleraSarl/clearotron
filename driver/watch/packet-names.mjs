// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// Both the courier and the failure route recognise a Watch packet without loading an office reader.

export const WATCH_PACKETS = Object.freeze([
  Object.freeze({ kind: "watch-status-changed", suffix: "status-changed" }),
  Object.freeze({ kind: "watch-checks-interrupted", suffix: "checks-interrupted" }),
  Object.freeze({ kind: "watch-checks-resumed", suffix: "checks-resumed" }),
  Object.freeze({ kind: "watch-delivery-test", suffix: "delivery-test" }),
  Object.freeze({ kind: "watch-activity", suffix: "activity" }),
]);
export const OUTBOX_SUFFIX = Object.freeze(Object.fromEntries(WATCH_PACKETS.map((p) => [p.kind, p.suffix])));
export const outboxName = (notice) => `watch-${notice.id}.${OUTBOX_SUFFIX[notice.kind]}`;
export const WATCH_PACKET = new RegExp(`^watch-([0-9a-f]{24})\\.(${Object.values(OUTBOX_SUFFIX).join("|")})\\.pending$`);

export function watchPacket(marker) {
  const m = WATCH_PACKET.exec(marker);
  return m ? { deliveryId: m[1], notice: WATCH_PACKETS.find((p) => p.suffix === m[2]).kind } : null;
}
