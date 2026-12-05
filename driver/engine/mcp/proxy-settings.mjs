// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// proxy-settings.mjs — the outbound proxy an environment configures, read once for the engine's own fetches.
//
// An install that must reach the internet through a proxy sets `HTTPS_PROXY` (or `HTTP_PROXY`), and the AI
// programs honour it: engine-env.mjs hands them the proxy and certificate settings. The engine's own Node code
// fetches through undici's global dispatcher (http-dispatcher.mjs), which went direct whatever was set, so the
// register and research calls of an install behind a required proxy failed while its model turns worked.
//
// The settings are read as undici's EnvHttpProxyAgent reads them, the lower-case spelling first. `NO_PROXY`
// names the hosts that go direct. This machine's own loopback is always among them: a proxy elsewhere cannot
// reach the servers listening here, so a local stand-in or a local service is never sent through one. A
// `NO_PROXY` of `*` sends nothing through the proxy and is passed on as it is.
//
// PURE.

/** The hosts no proxy carries, in the form undici's no-proxy matching reads (an IPv6 address in brackets). */
export const LOOPBACK_HOSTS = Object.freeze(["localhost", "127.0.0.1", "[::1]"]);

const setting = (env, lower, upper) => String(env?.[lower] ?? env?.[upper] ?? "").trim();

/**
 * The proxy `env` configures, as `{ httpProxy, httpsProxy, noProxy }` with an empty string for a scheme that has
 * none, or null when it configures no proxy at all. `NO_PROXY` alone configures none.
 */
export function proxyOf(env = process.env) {
  const httpProxy = setting(env, "http_proxy", "HTTP_PROXY");
  const httpsProxy = setting(env, "https_proxy", "HTTPS_PROXY");
  if (!httpProxy && !httpsProxy) return null;
  const listed = setting(env, "no_proxy", "NO_PROXY");
  const noProxy = listed === "*" ? "*" : [listed, ...LOOPBACK_HOSTS].filter(Boolean).join(",");
  return { httpProxy, httpsProxy, noProxy };
}
