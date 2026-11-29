// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// THE PORTAL REFUSES AN ORDER WITH NO WEB-RESEARCH SERVICE, BEFORE ANYTHING IS SPENT, IN EACH READER'S WORDS.
// No search runs without web research (owner, 2026-11-27; design, 2026-11-29). An installation that names no service,
// or whose setting names none, is refused at the review and at the start, and New clearance marks every product it
// cannot run. The person who runs the install is told to choose one in setup; everyone else is told to ask whoever
// administers it. Both sentences are his item 1375 (2026-11-29). A demo searches nothing and is never refused for it.
// The portal reads the setting from its settings files as well as its environment, because the worker gives an
// upgraded installation its setting by writing it there at boot. Invented names; no network, no model, no spend.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { makePortalService, portalOrderRefusal } from "../portal-service.mjs";
import { orderTimeRefusal } from "../run-requirements.mjs";
import { runTables } from "../order-tables.mjs";
import { WEB_RESEARCH_ADMIN_SENTENCE as ADMIN, WEB_RESEARCH_SUBMITTER_SENTENCE as SUBMITTER } from "../web-research-names.mjs";
import { SERVER_INSTALL_SET } from "../../shared/server-units.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const GRANTS = { tenants: { celta: { accounts: ["generic", "zephyr"], users: { "cli@celta.example": ["zephyr"] } } },
  people: { "staff@example-firm.com": { run: true, manage: true, everything: true }, "cli@celta.example": { run: true } } };
const STAFF = { email: "staff@example-firm.com" };    // sees everything: the person who runs the install
const CLIENT = { email: "cli@celta.example" };         // runs searches for one company, and sees nothing else
const ORDER = { account: "generic", markName: "QUILLBRAE", classes: [9], product: "global-preliminary-search", geography: { mode: "worldwide" } };
const orderOf = (who) => (who === CLIENT ? { ...ORDER, account: "zephyr" } : ORDER);

// An installation that holds everything an order needs but its web-research service.
const HOME = mkdtempSync(join(tmpdir(), "no-web-research-"));
const CONFIGURED = {
  CLEAROTRON_REPORTS_DIR: join(HOME, "pool"), CLEAROTRON_WORK_DIR: join(HOME, "workspace"), CLEAROTRON_QUEUE_DIR: join(HOME, "queue"),
  TRADEMARK_MCP_TOKEN_SECRET: "s", PORTAL_SECRET: "s", CLEAROTRON_DATABASE: "signa", SIGNA_API_KEY: "k",
  CLEAROTRON_AI: "anthropic-agent", CLEAROTRON_CLAUDE_PATH: process.execPath, CLEAROTRON_AI_BILLING: "subscription", PERPLEXITY_API_KEY: "p",
};
const refusalWith = (research) => async () => orderTimeRefusal(research === undefined ? CONFIGURED : { ...CONFIGURED, CLEAROTRON_WEB_RESEARCH: research }, await runTables());

function service({ demo = false, orderRefusal = refusalWith(undefined), readWebResearch } = {}) {
  const queued = [];
  const svc = makePortalService({ secret: "s".repeat(32), grants: GRANTS, demo, orderRefusal, audit: () => {},
    ...(readWebResearch ? { readWebResearch } : {}),
    trigger: async (job) => { queued.push(job); return { ok: true, id: job.id }; } });
  return { svc, queued };
}

test("the control: an installation configured with its web research is not refused, and one without it is, by name", async () => {
  assert.equal(await refusalWith("perplexity")(), null, "a fully configured installation was refused at order time");
  for (const research of [undefined, "perplexty"]) {
    const r = await refusalWith(research)();
    assert.ok(r, `an installation whose web research is ${research ?? "unset"} was not refused at order time`);
    assert.deepEqual(r.names, ["CLEAROTRON_WEB_RESEARCH"], "the refusal named something other than the web-research setting");
    assert.equal(r.installer, ADMIN, "the person who runs the install is not given the approved sentence");
    assert.equal(r.client, SUBMITTER, "everyone else is not given the approved sentence");
  }
});

test("with no service, or one the setting does not name, the review and the start refuse in each reader's words, and nothing is queued", async () => {
  for (const research of [undefined, "perplexty"]) {
    for (const [who, words] of [[STAFF, ADMIN], [CLIENT, SUBMITTER]]) {
      const { svc, queued } = service({ orderRefusal: refusalWith(research) });
      const plan = await svc.route("POST", "/portal/api/run/plan", who, orderOf(who));
      assert.equal(plan.status, 409, JSON.stringify(plan.json));
      assert.equal(plan.json.code, "not_configured");
      assert.deepEqual(plan.json.errors, [words], `${who.email} was not given their sentence (web research ${research ?? "unset"})`);
      assert.equal(plan.json.confirmationToken, undefined, "a refused review handed out a ticket");
      // A ticket minted while the installation could search is asked again at the start.
      const ticket = (await service({ orderRefusal: async () => null }).svc.route("POST", "/portal/api/run/plan", who, orderOf(who))).json.confirmationToken;
      assert.ok(ticket, "the control: a configured installation's review mints a ticket");
      const run = await svc.route("POST", "/portal/api/run", who, { ...orderOf(who), confirmationToken: ticket });
      assert.equal(run.status, 409, JSON.stringify(run.json));
      assert.deepEqual(run.json.errors, [words]);
      assert.equal(queued.length, 0, "an order with no web-research service reached the queue");
    }
  }
});

test("/me holds New clearance's start and carries each reader's sentence; a demo reads as able", async () => {
  const me = async (opts, who) => (await service(opts).svc.route("GET", "/portal/api/me", who, {})).json;
  assert.equal((await me({}, STAFF)).canSearch, false, "an installation with no web-research service reads as able to search");
  assert.equal((await me({}, STAFF)).searchRefusal, ADMIN);
  assert.equal((await me({}, CLIENT)).searchRefusal, SUBMITTER);
  assert.equal((await me({ demo: true }, STAFF)).canSearch, true, "a demo was refused for the web research it never runs");
});

test("New clearance marks every product it cannot run with the reader's sentence, and only where the snapshot says so", async () => {
  const rows = async (readWebResearch, who, demo = false) =>
    (await service({ readWebResearch, demo, orderRefusal: async () => null }).svc.route("GET", "/portal/api/searches", who, {}, { account: who === CLIENT ? "zephyr" : "generic" })).json.products;
  for (const [reading, cause] of [[{ service: null, chosen: false, invalid: false }, "unset"], [{ service: null, chosen: true, invalid: true }, "invalid"]]) {
    for (const [who, words] of [[STAFF, ADMIN], [CLIENT, SUBMITTER]]) {
      const products = await rows(() => reading, who);
      assert.ok(products.length >= 4, `the product list came back short: ${products.length}`);
      for (const p of products) {
        assert.equal(p.available, false, `${p.key} was offered with web research ${cause}`);
        assert.equal(p.unavailableNote, words, `${p.key} did not carry ${who.email}'s sentence (web research ${cause})`);
      }
    }
  }
  // A chosen service, a snapshot taken before the field existed, and a demo refuse nothing here.
  for (const [label, reading, demo] of [["a chosen service", { service: "perplexity", chosen: true, invalid: false }, false],
    ["a snapshot that does not say", null, false], ["a demo", { service: null, chosen: false, invalid: false }, true]]) {
    const products = await rows(() => reading, STAFF, demo);
    for (const p of products) assert.notEqual(p.unavailableNote, ADMIN, `${p.key} was refused for its web research with ${label}`);
  }
});

test("the portal reads the setting the worker wrote into the services' settings file, so it does not refuse what the worker accepts", async () => {
  // A packaged installation's user units, as `clearotron start --background` writes them, read the services' file.
  const home = mkdtempSync(join(tmpdir(), "no-web-research-units-"));
  try {
    const units = join(home, ".config", "systemd", "user");
    mkdirSync(units, { recursive: true });
    const template = (u) => readFileSync(join(REPO, "driver", "systemd", u), "utf8");
    for (const u of SERVER_INSTALL_SET) writeFileSync(join(units, u), template(u));
    const ask = (servicesFile) => {
      writeFileSync(join(home, ".env"), servicesFile);
      return runTables().then((tables) => portalOrderRefusal({ env: { ...CONFIGURED, INVOCATION_ID: "0123456789abcdef0123456789abcdef" }, tables,
        argv: [], home, repoRoot: mkdtempSync(join(tmpdir(), "no-web-research-install-")),
        cgroup: () => "0::/user.slice/user-1000.slice/user@1000.service/app.slice/clearotron-portal.service\n", readFile: () => null, template }));
    };
    assert.equal(await ask("CLEAROTRON_WEB_RESEARCH=perplexity\n"), null,
      "the portal refused an order although the services' settings file names the web-research service");
    const refused = await ask("# no web research yet\n");
    assert.ok(refused, "the control: with no service in the file or the environment, the portal refuses");
    assert.equal(refused.installer, ADMIN);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test.after(() => rmSync(HOME, { recursive: true, force: true }));
