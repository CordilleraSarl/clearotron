// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// Does the REGISTER KEY page render each state an organisation's key can be in?
//
//   node scripts/register-key-render-check.mjs [--shots <dir>]
//
// The built bundle, served against a stub of the key page's answers, opened at /portal/register-key in a real browser:
// an organisation on the free registers with no key of its own, a key refused by its register, a key saved, and a key
// removed. With --shots, each state is pictured in both themes at 1280 px and at phone width. Every name is invented.
import { createServer } from 'node:http'
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { reapOnExit } from '../shared/reap-on-exit.mjs'   // — a detached group dies with this script
import { browserRun } from '../shared/browser-temp-root.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const DIST = join(HERE, '..', 'portal-ui', 'dist')
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null
if (!existsSync(join(DIST, 'index.html'))) { console.error('register-key-render-check: no built bundle — run `npm run build:ui` first'); process.exit(2) }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' }

const ORG = 'ridgeline-trial'
const ME = { permissions: { run: true, manage: true }, email: 'ana@ridgeline.example', accounts: ['generic'], allAccounts: false,
  access: [{ kind: 'organisation', key: ORG, name: 'Ridgeline Trial', org: ORG }], organisations: [{ key: ORG, name: 'Ridgeline Trial' }],
  accountOrgs: {}, genericOrgs: [ORG] }
const FREE = { id: 'free-tier', label: 'Free tier (EUIPO + USPTO local index)' }
const SIGNA = { id: 'signa', label: 'Signa' }
const CHOICES = [SIGNA, { id: 'clarivate', label: 'Clarivate' }, { id: 'corsearch', label: 'Corsearch' }]
const base = { organisation: ORG, organisationName: 'Ridgeline Trial', withoutKey: FREE, choices: CHOICES }
const STATE = {
  none: { ...base, register: FREE, own: null },
  own: { ...base, register: SIGNA, own: { register: SIGNA, setAt: '2026-12-18T09:00:00Z' } },
}
let current = STATE.none
let post = { status: 200, body: { ok: false, outcome: 'refused', register: 'signa' } }

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const path = url.pathname
  const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
  if (path === '/portal/api/me') return json(200, ME)
  if (path === '/portal/api/register-key') {
    if (req.method === 'POST') { for await (const _ of req) { /* the key is never kept */ } if (post.body.ok) current = STATE.own; return json(post.status, post.body.ok ? { ...post.body, ...current } : post.body) }
    if (req.method === 'DELETE') { current = STATE.none; return json(200, { ok: true, outcome: 'removed', ...current }) }
    return json(200, current)
  }
  if (path.startsWith('/portal/api/')) return json(200, {})
  const file = path.startsWith('/portal') && !path.includes('.') ? '/index.html' : path.replace(/^\/portal/, '')
  const full = join(DIST, file)
  if (!existsSync(full)) { res.writeHead(404); res.end('no'); return }
  res.writeHead(200, { 'content-type': MIME[extname(full)] ?? 'application/octet-stream' })
  res.end(readFileSync(full))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

const { profile: userDir, env: chromeEnv } = browserRun('register-key-check-')
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  `--user-data-dir=${userDir}`, '--window-size=1280,900', '--remote-debugging-port=0', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: chromeEnv })
reapOnExit(chrome)
let said = ''
const wsUrl = await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`chrome did not report a devtools endpoint within 60s:\n${said || '(nothing)'}`)), 60000)
  chrome.stderr.setEncoding('utf8')
  chrome.stderr.on('data', (c) => { said += c; const m = said.match(/ws:\/\/[^\s]+/); if (m) { clearTimeout(t); resolve(m[0]) } })
})
const ws = new WebSocket(wsUrl)
let id = 0
const pending = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) } })
await new Promise((r) => ws.addEventListener('open', r))
const send = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })) })
const { result: targets } = await send('Target.getTargets')
const page = targets.targetInfos.find((t) => t.type === 'page')
const { result: sess } = await send('Target.attachToTarget', { targetId: page.targetId, flatten: true })
const cdp = (method, params = {}) => send(method, params, sess.sessionId)
const text = async () => (await cdp('Runtime.evaluate', { expression: 'document.querySelector(".screen")?.innerText ?? ""', returnByValue: true })).result?.result?.value ?? ''
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const failures = []
const expect = (name, t, ...res) => { for (const re of res) if (!re.test(t)) failures.push(`${name}: the page does not say ${re} — it says ${JSON.stringify(t.slice(0, 300))}`) }
const wait = async (until, waitMs = 8000) => { const t0 = Date.now(); let t = ''; while (Date.now() - t0 < waitMs) { t = await text(); if (until.test(t)) return t; await sleep(200) } return t }
const evalIn = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value

async function capture(name) {
  if (!shots) return
  mkdirSync(shots, { recursive: true })
  for (const [width, height, mobile, tag] of [[1280, 900, false, ''], [390, 844, true, '-phone']]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile })
    for (const theme of ['light', 'dark']) {
      await evalIn(theme === 'dark' ? "document.documentElement.setAttribute('data-theme','dark')" : "document.documentElement.removeAttribute('data-theme')")
      await sleep(400)
      const s = await cdp('Page.captureScreenshot', { format: 'png' })
      writeFileSync(join(shots, `register-key-${name}-${theme}${tag}.png`), Buffer.from(s.result.data, 'base64'))
    }
  }
  await evalIn("document.documentElement.removeAttribute('data-theme')")
  await cdp('Emulation.clearDeviceMetricsOverride', {})
}
/** Type a key and press the button, as a person does. */
async function submitKey(key) {
  await evalIn(`(() => { const i = document.querySelector('input[type=password]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ${JSON.stringify(key)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await evalIn(`[...document.querySelectorAll('button')].find((b) => /Check and save/.test(b.innerText))?.click(); true`)
}

await cdp('Page.enable')
await cdp('Page.navigate', { url: `${origin}/portal/register-key?tenant=${ORG}` })
let t = await wait(/Check and save/)
expect('no key', t, /Register key/, /Your organisation searches with Free tier \(EUIPO \+ USPTO local index\)\./, /Check and save/)
await capture('none')

post = { status: 200, body: { ok: false, outcome: 'refused', register: 'signa' } }
await submitKey('an-invented-key-the-register-refuses')
t = await wait(/did not accept/)
expect('refused', t, /Signa did not accept this key\. Nothing was saved\./)
await capture('refused')

post = { status: 200, body: { ok: true, outcome: 'saved' } }
await submitKey('an-invented-key-the-register-accepts')
t = await wait(/Saved\./)
expect('saved', t, /Saved\. Your organisation's next searches use Signa\./, /Remove key/)
await capture('saved')
if (/an-invented-key/.test(t)) failures.push('the key is shown on the page after it was saved')

await evalIn(`[...document.querySelectorAll('button')].find((b) => /Remove key/.test(b.innerText))?.click(); true`)
t = await wait(/Removed\./)
expect('removed', t, /Removed\. Your organisation's next searches use Free tier/)
await capture('removed')

const overflow = await evalIn('document.documentElement.scrollWidth - document.documentElement.clientWidth')
if (overflow > 0) failures.push(`the page scrolls sideways by ${overflow}px`)

ws.close()
server.close()
if (failures.length) { console.error(`register-key-render-check: ${failures.length} state(s) wrong:\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log(`register-key-render-check: every state rendered as the key page says it should${shots ? `; pictures in ${shots}` : ''}`)
process.exit(0)
