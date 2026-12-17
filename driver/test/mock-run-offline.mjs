// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// A MOCK RUN NEVER REACHES A REAL SERVICE. Imported for its effect by every file that runs a mock clearance in its own
// process: pipeline-mock-harness.mjs, and the files that set up the same run themselves.
// The driver fetches cited register records in code, in this process, through the
// active provider's adapter, and so did every mock run: it sent the placeholder key to the real register, which refused
// it. Every request this process makes to a host other than this machine is now refused here, before it leaves, failing
// as a network failure does, which the record fetch already answers; local servers a test starts are untouched. Each
// refusal is kept, so a test can show the path ran and nothing reached a real service.
const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;
const refusedRequests = [];
const fetchBeforeTheHarness = globalThis.fetch;
globalThis.fetch = async function harnessFetch(input, init) {
  const url = String(input?.url ?? input);
  let host = "";
  try { host = new URL(url).host; } catch { /* not a URL: let fetch refuse it as before */ }
  if (host && !LOCAL_HOST.test(host)) {
    refusedRequests.push({ host, path: (() => { try { return new URL(url).pathname; } catch { return ""; } })() });
    throw new TypeError("fetch failed", { cause: new Error(`a mock run refuses the network: ${host}`) });
  }
  return fetchBeforeTheHarness(input, init);
};
/** The requests to other hosts this process's mock runs made, each refused before it left. */
export const mockRunRefusedRequests = () => refusedRequests.map((r) => ({ ...r }));
