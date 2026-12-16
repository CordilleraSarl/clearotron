// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// On a personal connector the client can ask the person directly, outside the assistant's arguments.
// Capability must be present on this request. A stateless legacy connection cannot push a form.
import { createHash, randomBytes } from "node:crypto";
import { CLIENT_CAPABILITIES_META_KEY, inputRequired } from "@modelcontextprotocol/server";
import { normaliseApplicationNumber } from "../../driver/watch/application-number.mjs";

const hasForm = (req) => Boolean(req?.envelope?.[CLIENT_CAPABILITIES_META_KEY]?.elicitation?.form);

// Keep a short-lived digest of the preview the office supplied. The form must concern that read and
// that person. Its random challenge is carried as protocol requestState, never as a tool argument.
// A process restart or an expired preview can lose a confirmation, never grant one.
const pending = new Map();
const keyOf = (who, read) => createHash("sha256").update(JSON.stringify([
  who.email, who.account, who.organisation, read.office, read.applicationNumber, read.mark, read.owners,
  read.statusKey, read.status?.text, read.status?.date, read.readAt,
])).digest("hex");

export function confirmationFor(req, who, preview) {
  if (!preview.read?.ok || preview.watch) return null;
  if (!hasForm(req)) return "later-reply";
  const now = Date.now();
  for (const [key, entry] of pending) if (entry.until <= now) pending.delete(key);
  if (pending.size >= 1024) pending.delete(pending.keys().next().value);
  pending.set(keyOf(who, preview.read), { until: now + 15 * 60_000 });
  return "form";
}

function question(read) {
  const filing = [`${read.office} ${read.applicationNumber}`, read.owners?.join(", ")].filter(Boolean).join(" · ");
  const values = [read.mark, filing,
    [read.status?.text ?? read.statusKey, read.status?.date].filter(Boolean).join(" · ")];
  return ["Watch this filing?", ...values.filter(Boolean).map((value) => String(value).replace(/\s+/g, " ").trim())].join("\n");
}

/** Returns the protocol's input request, or the way the start was confirmed. A refusal saves nothing. */
export function confirmStart(req, who, args) {
  const read = args.evidence;
  const key = keyOf(who, read);
  const entry = pending.get(key);
  const state = req?.requestState?.();
  const response = req?.inputResponses?.watch;
  if (!hasForm(req)) {
    if (entry || state != null || response) throw new Error("Cancel");
    return "assistant";
  }
  const filing = normaliseApplicationNumber(args.office, args.number);
  if (!entry || entry.closed || entry.until <= Date.now() || !filing.ok || filing.office !== read.office || filing.number !== read.applicationNumber)
    throw new Error("Cancel");
  if (state == null && !response && !entry.challenge) {
    entry.challenge = randomBytes(32).toString("base64url");
    return inputRequired({ inputRequests: { watch: inputRequired.elicit({
      message: question(read), requestedSchema: { type: "object", properties: {} },
    }) }, requestState: entry.challenge });
  }
  if (!entry.challenge || state !== entry.challenge) throw new Error("Cancel");
  // Keep the consumed digest until expiry. A repeat with a different capability cannot
  // downgrade a cancelled or completed form into an assistant-only start.
  entry.closed = true;
  delete entry.challenge;
  if (response?.action !== "accept") return "cancelled";
  return "person";
}
