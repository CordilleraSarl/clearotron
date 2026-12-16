// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE EU OFFICE'S OWN RECORD OF ONE FILING, FOR A WATCH.
//
// Read from EUIPO's Trademark search API, version 1.1.0, as its published specification describes it: one record
// at GET /trademarks/{applicationNumber}, the number nine digits, the record's `status` one of the office's named
// statuses and its `statusDate` the date of that status. The record carries no status history, so a read is the
// latest status only. A missing number answers 404 with a problem object; a rejected credential 401, or 403 when
// the application is not on the plan; an exhausted quota 429.
//
// PRODUCTION ONLY. EUIPO's sandbox holds sample data and is not to feed a production system, so a watch read
// against any other environment is refused rather than allowed to record a test record as a live status.
//
// This source keeps its own token, separate from the clearance client's, and takes its transport as an argument,
// so every reply can be played back from invented data and nothing here reaches the network in a test.
//
// ONE TOKEN PER CREDENTIAL, REUSED (design, 2026-12-16). A token is kept for its credential context (the environment,
// the client id and the secret, through one transport) and shared by every source this process makes for it: the
// background pass and each find. It is used until the expiry its own answer gives, less a minute, and dropped at the
// first 401, when one fresh token is fetched and the read tried once more. Kept in this process's memory only, under a
// digest of the credential, never written anywhere. Every request is counted, the token's included (`requestCount`).

import { createHash } from "node:crypto";
import { ENV } from "../../../providers/euipo/src/euipo-client.js";
import { parseJsonBody } from "../../../providers/_shared/http-body.mjs";

const DEFAULT_TIMEOUT_MS = 20_000;

/** A record from the API as the fields a watch read keeps. */
export function mapEuipoRecord(t) {
  const number = typeof t?.applicationNumber === "string" ? t.applicationNumber.trim() : "";
  return {
    office: "EU",
    applicationNumber: number || null,
    kind: /^W/i.test(number) ? "international-registration" : "application",
    mark: t?.wordMarkSpecification?.verbalElement ?? null,
    owners: Array.isArray(t?.applicants) ? t.applicants.map((a) => a?.name).filter((x) => typeof x === "string" && x.trim()) : [],
    classes: Array.isArray(t?.goodsAndServices) ? t.goodsAndServices.map((g) => g?.classNumber).filter(Number.isInteger) : [],
    statusCode: typeof t?.status === "string" && t.status.trim() ? t.status.trim() : null,
    statusText: typeof t?.status === "string" && t.status.trim() ? t.status.trim() : null,
    statusDate: typeof t?.statusDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(t.statusDate) ? t.statusDate.slice(0, 10) : null,
    history: null,
  };
}

/** The records a reply holds: one record, or a search page's list. Null when it holds neither. */
export function euipoRecordsOf(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if (Array.isArray(body.trademarks)) return body.trademarks.map(mapEuipoRecord);
  if ("applicationNumber" in body) return [mapEuipoRecord(body)];
  return null;
}

// The tokens this process holds: by transport, then by a digest of the credential context.
const TOKENS = new WeakMap();
const NO_TRANSPORT = {};
const EXPIRY_MARGIN_MS = 60_000;
const contextOf = (cfg) => createHash("sha256").update(JSON.stringify([cfg.environment ?? null, cfg.clientId ?? null, cfg.clientSecret ?? null])).digest("hex");

/**
 * The EU source. `cfg` is `{ environment, clientId, clientSecret }`; `send` is the transport (fetch's signature), and
 * `now()` the clock in epoch ms that a token's expiry is read against.
 */
export function euipoWatchSource(cfg = {}, { send = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, now = () => Date.now() } = {}) {
  const bucket = typeof send === "function" ? send : NO_TRANSPORT;
  if (!TOKENS.has(bucket)) TOKENS.set(bucket, new Map());
  const held = TOKENS.get(bucket);
  const context = contextOf(cfg);
  let requests = 0;
  const current = () => { const h = held.get(context); return h && (h.expiresAt == null || now() < h.expiresAt) ? h.token : null; };
  const drop = (tok) => { if (held.get(context)?.token === tok) held.delete(context); };

  const call = async (url, init) => {
    requests += 1;
    try {
      const resp = await send(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      const raw = await resp.text();
      const { body, parseError } = parseJsonBody(raw);
      return { httpStatus: resp.status, body, parseError, retryAfter: resp.headers?.get?.("retry-after") ?? null };
    } catch (e) {
      return { transport: e?.name === "TimeoutError" || e?.name === "AbortError" ? "timeout" : "network" };
    }
  };

  const fetchToken = async () => {
    const r = await call(ENV.production.auth, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.clientId, client_secret: cfg.clientSecret, scope: "uid" }),
    });
    if (r.transport) return { reply: r };
    // A token request the server answered with a refusal is a refused credential, whatever code it chose.
    if (r.httpStatus >= 400 && r.httpStatus < 500 && r.httpStatus !== 429) return { reply: { httpStatus: 401, stage: "token" } };
    if (!(r.httpStatus >= 200 && r.httpStatus <= 299) || !r.body?.access_token) return { reply: { ...r, stage: "token" } };
    const life = Number(r.body.expires_in);
    held.set(context, { token: r.body.access_token, expiresAt: Number.isFinite(life) && life > 0 ? now() + Math.max(0, life * 1000 - EXPIRY_MARGIN_MS) : null });
    return { token: r.body.access_token };
  };

  return {
    id: "euipo",
    office: "EU",
    available: true,
    unavailableReason: null,
    async fetchOne(n) {
      const environment = String(cfg.environment ?? "").trim();
      if (!environment) return { refused: { kind: "unavailable-source", reason: "environment-unset" } };
      if (environment !== "production") return { refused: { kind: "unavailable-source", reason: "test-environment" } };
      if (!cfg.clientId || !cfg.clientSecret) return { refused: { kind: "denied", reason: "no-credential" } };
      const url = `${ENV.production.api}/trademarks/${encodeURIComponent(n.number)}`;
      const get = (tok) => call(url, { headers: { Authorization: `Bearer ${tok}`, "X-IBM-Client-Id": cfg.clientId, Accept: "application/json" } });
      let token = current();
      if (!token) { const t = await fetchToken(); if (!t.token) return t.reply; token = t.token; }
      let r = await get(token);
      if (r.httpStatus === 401) {            // a held token may have expired or been withdrawn: one fresh token, one retry
        drop(token);
        const t = await fetchToken();
        if (!t.token) return t.reply;
        r = await get(t.token);
        if (r.httpStatus === 401) drop(t.token);
      }
      return r;
    },
    requestCount: () => requests,
    recordsOf: euipoRecordsOf,
    provesAbsence: euipoProvesAbsence,
  };
}

/** The office's own not-found answer: a 404 carrying its problem object, which a gateway's or a moved address's does not. */
export function euipoProvesAbsence(reply) {
  const b = reply?.body;
  return Number(reply?.httpStatus) === 404 && Boolean(b) && typeof b === "object" && Number(b.status) === 404
    && /not-found/.test(String(b.type ?? "") + String(b.code ?? ""));
}
