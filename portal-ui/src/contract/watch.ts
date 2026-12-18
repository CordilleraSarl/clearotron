// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WATCH ROUTES' ANSWERS, DECODED. Pure: `api.ts` calls the routes and hands each body here.
//
// Every field fails closed. A count the server did not send is 0, a status it did not send is null, and a
// send result in a state this file does not know is no send result at all, rather than a guess at one.

import { runKey } from './genericKey.ts'

export type WatchFilter = 'all' | 'unread' | 'interrupted' | 'stopped'
export const WATCH_FILTERS: readonly WatchFilter[] = ['all', 'unread', 'interrupted', 'stopped']

const WATCH_PATH = '/portal/watch'

/** The list filter stays in the address while a filing is open. */
export function watchRoute(pathname: string, search: string): { readonly id: string | null; readonly filter: WatchFilter } {
  const id = pathname.slice(WATCH_PATH.length).replace(/^\/+/, '').split('/')[0] || null
  const filter = new URLSearchParams(search).get('filter')
  return { id, filter: WATCH_FILTERS.find((f) => f === filter) ?? 'all' }
}

export function watchPath(id: string | null, filter: WatchFilter): string {
  return `${WATCH_PATH}${id ? `/${id}` : ''}${filter === 'all' ? '' : `?filter=${filter}`}`
}

/** A status as the office recorded it: its own wording where it gives one, its own code, its own date. */
export type OfficeStatus = { readonly text: string | null; readonly code: string | null; readonly date: string | null }

/** An office entry can have more than one source. A date it specifies is separate from the entry's own date. */
export type WatchActivity = {
  readonly message?: string
  readonly part: string | null
  readonly board: string | null
  readonly type: string | null
  readonly text: string | null
  readonly code: string | null
  readonly ref: string | null
  readonly document: string | null
  readonly late: boolean
  readonly correction: boolean
  /** Proven to repeat an entry the other office reader already held: kept in the history, never news. */
  readonly repeat: boolean
  readonly publishedOn: string | null
  readonly publishedLate: boolean
  readonly beforeStart: boolean
  readonly onStartDay: boolean
  readonly background: boolean
  readonly date: string | null
  readonly proceeding: string | null
  readonly dates: readonly { readonly label: string | null; readonly date: string }[]
  readonly links: readonly { readonly label: string | null; readonly href: string }[]
}

type Coverage = {
  readonly part: string
  readonly complete: boolean
  readonly warning: string | null
  readonly failedSince: string | null
  readonly lastCompleteAt: string | null
  readonly unverifiedSince: string | null
  readonly through: string | null
  readonly from: string | null
  readonly missing: readonly { readonly from: string; readonly to: string }[]
  readonly message: string | null
}

/**
 * The one event a row leads with, chosen on the server for Home and the Watch list alike: the person's newest unread
 * change or activity in detection order, or with nothing unread, their newest one already read. `date` is the office's
 * own date for it; `detectedAt` is when this installation found it. `entry` is the newest-dated entry of an activity
 * batch and `more` counts the batch's other entries.
 */
export type WatchHeadline = {
  readonly seq: number
  readonly kind: 'change' | 'activity'
  readonly detectedAt: string | null
  readonly read: boolean
  readonly date: string | null
  readonly from: OfficeStatus | null
  readonly to: OfficeStatus | null
  readonly entry: WatchActivity | null
  /** Every genuine entry of an activity batch, newest office date first; `entry` is the first of them. */
  readonly entries: readonly WatchActivity[]
  readonly more: number
}

export type OfficeLink = { readonly label: string | null; readonly href: string }

export type WatchRow = {
  readonly id: string
  readonly office: string
  readonly number: string
  readonly mark: string | null
  readonly owners: readonly string[]
  readonly officeRecord: OfficeLink | null
  readonly headline: WatchHeadline | null
  readonly state: 'active' | 'stopped'
  readonly status: OfficeStatus | null
  readonly unread: number
  readonly interrupted: boolean
  readonly sendFailed: boolean
  readonly sendUnconfirmed: boolean
  readonly lastSuccessfulCheck: string | null
  readonly latestActivity: WatchActivity | null
  readonly coverage: readonly Coverage[]
}

export type WatchList =
  | { readonly watching: false }
  | { readonly watching: true; readonly usActivity?: boolean; readonly counts: Readonly<Record<WatchFilter, number>>; readonly items: readonly WatchRow[] }

/** One channel the delivery agent reported on for a notice, with that channel's own outcome. */
export type SendChannel = {
  readonly via: string
  readonly state: 'sent' | 'failed' | 'uncertain'
  readonly at: string | null
}

export type SendResult = {
  readonly state: 'saved' | 'pending' | 'sent' | 'failed' | 'uncertain'
  readonly via: string | null
  readonly at: string | null
  readonly message: string | null
  readonly channels: readonly SendChannel[]
}

export type WatchEvent = {
  readonly seq: number
  readonly at: string | null
  readonly kind: 'change' | 'activity' | 'interrupted' | 'recovered' | 'resumed' | 'source-changed' | 'gap'
  readonly message: string | null
  readonly from: OfficeStatus | null
  readonly to: OfficeStatus | null
  readonly read: boolean
  readonly send: SendResult | null
  readonly entries: readonly WatchActivity[]
}

export type WatchDetail = {
  readonly id: string
  readonly office: string
  readonly number: string
  readonly state: 'active' | 'stopped'
  readonly mark: string | null
  readonly owners: readonly string[]
  readonly status: OfficeStatus | null
  readonly previousStatus: OfficeStatus | null
  readonly changedAt: string | null
  readonly officeRecord: OfficeLink | null
  readonly lastSuccessfulCheck: string | null
  readonly lastSuccessfulCheckMessage: string | null
  readonly interrupted: boolean
  readonly unread: readonly number[]
  readonly source: { readonly off: boolean; readonly message: string | null; readonly label: string | null; readonly every: 'hourly' | 'daily' | null }
  /** When this person started watching, and the status then: the first line of their history. */
  readonly started: { readonly at: string | null; readonly status: OfficeStatus | null; readonly entries: readonly WatchActivity[] }
  readonly firstReadActivity: {
    readonly at: string
    readonly parts: readonly { readonly part: string; readonly at: string; readonly entries?: readonly WatchActivity[] }[]
  } | null
  readonly history: readonly WatchEvent[]
  readonly backgroundActivity: readonly WatchActivity[]
  readonly detailsReadAt: string | null
  readonly coverage: readonly Coverage[]
  readonly notifications: { readonly address: string | null; readonly delivering: boolean }
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const arr = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : [])
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const HOUR_MS = 3_600_000
const SEND_STATES = new Set(['saved', 'pending', 'sent', 'failed', 'uncertain'])
const EVENT_KINDS = new Set(['change', 'activity', 'interrupted', 'recovered', 'resumed', 'source-changed', 'gap'])

/** Office dates are calendar days. Never turn an invalid day into another day or substitute the check time. */
function officeDate(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
  const date = new Date(v)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === v ? v : null
}

function sourceHref(v: unknown): string | null {
  if (typeof v !== 'string' || !/^https:\/\/[^/]/.test(v) || /[\s\\]/.test(v)) return null
  try {
    const url = new URL(v)
    return url.username || url.password ? null : v
  } catch { return null }
}

function decodeActivity(v: unknown): WatchActivity | null {
  const entry = rec(v)
  const text = str(entry['text'])?.trim() || null
  const code = str(entry['code'])?.trim() || null
  const date = officeDate(entry['date'])
  if (!text && !code && !date) return null
  const dates = arr(entry['dates']).flatMap((value) => {
    const item = rec(value)
    const label = str(item['label'])?.trim()
    const date = officeDate(item['date'])
    return date ? [{ label: label || null, date }] : []
  })
  const links = (arr(entry['displayLinks']).length ? arr(entry['displayLinks']) : arr(entry['links'])).flatMap((value) => {
    const item = rec(value)
    const href = sourceHref(item['href'])
    return href ? [{ label: str(item['label']), href }] : []
  })
  return { ...(str(entry['message']) ? { message: String(entry['message']) } : {}), part: str(entry['part']), board: str(entry['board']), type: str(entry['type']),
    text, code, date, proceeding: str(entry['proceeding']), ref: str(entry['ref']), document: str(entry['document']),
    late: entry['late'] === true, correction: entry['correction'] === true, repeat: entry['repeat'] === true, dates, links,
    beforeStart: entry['beforeStart'] === true, onStartDay: entry['onStartDay'] === true, background: entry['background'] === true,
    publishedOn: officeDate(entry['publishedOn']), publishedLate: entry['publishedLate'] === true }
}

// Never infer a starting record from an entry's date. An older item can first arrive years later.
function startedEntries(snapshot: unknown): WatchActivity[] {
  const parts = rec(rec(snapshot)['parts'])
  return Object.values(parts).flatMap((part) => arr(rec(part)['entries']).flatMap((entry) => decodeActivity(entry) ?? []))
}

function firstReadTimes(snapshot: unknown): WatchDetail['firstReadActivity'] {
  const parts = Object.entries(rec(rec(snapshot)['parts'])).flatMap(([part, record]) => {
    const item = rec(record)
    const at = str(item['at'])
    if (item['complete'] === false || !at || !Number.isFinite(Date.parse(at))) return []
    const entries = arr(item['entries']).flatMap((entry) => decodeActivity(entry) ?? [])
    return [{ part, at, ...(entries.length ? { entries } : {}) }]
  }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  return parts[0] ? { at: parts[0].at, parts } : null
}

const coverage = (v: unknown): Coverage[] => Object.entries(rec(v)).map(([part, record]) => {
  const item = rec(record)
  const gaps = arr(item['missing'])
  const missing = gaps.flatMap((gap) => {
    const from = officeDate(rec(gap)['from'])
    const to = officeDate(rec(gap)['to'] ?? from)
    return from && to && from <= to ? [{ from, to }] : []
  })
  const warning = str(item['warning'])
  const failedSince = str(item['failedSince'])
  const unverifiedSince = str(item['unverifiedSince'])
  const complete = item['complete'] === true && !warning && !failedSince && !unverifiedSince && !gaps.length && !item['from']
  return { part, complete, warning, failedSince, unverifiedSince, lastCompleteAt: str(item['lastCompleteAt']),
    from: officeDate(item['from']), through: officeDate(item['through']), missing, message: str(item['message']) }
})

// The status timestamp cannot describe the entire check if a part was unread or only read from a given day.
export const partialCoverage = (watch: { readonly coverage: readonly Coverage[] }) => watch.coverage.some(c => !c.complete)

export function decodeStatus(v: unknown): OfficeStatus | null {
  if (!v || typeof v !== 'object') return null
  const r = rec(v)
  const s = { text: str(r['text']), code: str(r['code']) ?? str(r['key']), date: officeDate(r['date']) }
  return s.text || s.code ? s : null
}

const owners = (v: unknown): readonly string[] => arr(v).filter((o): o is string => typeof o === 'string' && o.trim().length > 0)

/** Only an https address is offered as the office record: anything else is not a link to the office. */
function officeLink(v: unknown): OfficeLink | null {
  const record = rec(v)
  const href = sourceHref(record['href'])
  return href ? { label: str(record['label']), href } : null
}

/** A headline the server sent in a shape this file does not know is no headline, never a guess at one. */
function decodeHeadline(v: unknown): WatchHeadline | null {
  const r = rec(v)
  const seq = num(r['seq'])
  const kind = r['kind'] === 'change' || r['kind'] === 'activity' ? r['kind'] : null
  if (seq === null || !Number.isSafeInteger(seq) || seq < 1 || !kind) return null
  const entry = kind === 'activity' ? decodeActivity(r['entry']) : null
  if (kind === 'activity' && !entry) return null
  const listed = kind === 'activity' ? arr(r['entries']).flatMap((x) => decodeActivity(x) ?? []) : []
  const more = num(r['more'])
  return { seq, kind, detectedAt: str(r['detectedAt']), read: r['read'] === true, date: officeDate(r['date']),
    from: kind === 'change' ? decodeStatus(r['from']) : null, to: kind === 'change' ? decodeStatus(r['to']) : null,
    entry, entries: listed.length ? listed : entry ? [entry] : [], more: more !== null && Number.isSafeInteger(more) && more > 0 ? more : 0 }
}

function decodeRow(v: unknown): WatchRow | null {
  const r = rec(v)
  const id = str(r['id'])
  const office = str(r['office'])
  const number = str(r['number'])
  if (!id || !office || !number) return null
  return {
    id, office, number, mark: str(r['mark']), owners: owners(r['owners']), officeRecord: officeLink(r['officeRecord']),
    headline: decodeHeadline(r['headline']), state: r['state'] === 'stopped' ? 'stopped' : 'active',
    status: decodeStatus(r['status']), unread: num(r['unread']) ?? 0, interrupted: r['interrupted'] === true,
    sendFailed: r['sendFailed'] === true, sendUnconfirmed: r['sendUnconfirmed'] === true, lastSuccessfulCheck: str(r['lastSuccessfulCheck']),
    latestActivity: decodeActivity(r['latestActivity']), coverage: coverage(r['coverage']),
  }
}

export function decodeWatchList(b: Record<string, unknown>): WatchList {
  if (b['watching'] !== true) return { watching: false }
  const c = rec(b['counts'])
  const counts = Object.fromEntries(WATCH_FILTERS.map((f) => [f, num(c[f]) ?? 0])) as Record<WatchFilter, number>
  return { watching: true, ...(b['usActivity'] === true ? { usActivity: true } : {}), counts, items: arr(b['items']).flatMap((v) => { const row = decodeRow(v); return row ? [row] : [] }) }
}

const CHANNEL_STATES = new Set(['sent', 'failed', 'uncertain'])

/** A channel is kept only with a name and a known outcome: anything else is no channel result. */
function decodeChannel(v: unknown): SendChannel | null {
  const r = rec(v)
  const via = str(r['via'])
  const state = str(r['state'])
  return via && state && CHANNEL_STATES.has(state) ? { via, state: state as SendChannel['state'], at: str(r['at']) } : null
}

/** Whether an email is what ended in `state`: read from the channels where there are any, so the words never depend on
 *  the order they were reported in; otherwise from the one channel an earlier answer named. */
export function emailIn(s: SendResult, state: SendChannel['state']): boolean {
  return s.channels.length ? s.channels.some((c) => c.via.trim().toLowerCase() === 'email' && c.state === state)
    : s.state === state && (s.via === null || s.via === 'email')
}

function decodeSend(v: unknown): SendResult | null {
  const r = rec(v)
  const state = str(r['state'])
  const channels = Array.isArray(r['channels']) ? r['channels'].map(decodeChannel).filter((c): c is SendChannel => c !== null) : []
  return state && SEND_STATES.has(state) ? {
    state: state as SendResult['state'], via: str(r['via']), at: str(r['at']), message: str(r['message']), channels,
  } : null
}

function decodeEvent(v: unknown): WatchEvent | null {
  const r = rec(v)
  const seq = num(r['seq'])
  const kind = str(r['kind'])
  if (seq === null || !kind || !EVENT_KINDS.has(kind)) return null
  const entries = kind === 'activity' ? arr(r['entries']).flatMap((v) => decodeActivity(v) ?? []) : []
  if (kind === 'activity' && (!Number.isSafeInteger(seq) || seq < 1 || !entries.length)) return null
  return { seq, at: str(r['at']), kind: kind as WatchEvent['kind'], message: str(r['message']), entries,
    from: decodeStatus(r['from']), to: decodeStatus(r['to']), read: r['read'] === true, send: decodeSend(r['send']) }
}

/** One watch in full, or null when the answer is not one: the screen then says the watch is not there. */
export function decodeWatchDetail(b: Record<string, unknown>): WatchDetail | null {
  const w = rec(b['watch'])
  const id = str(w['id'])
  const office = str(w['office'])
  const number = str(w['number'])
  if (!id || !office || !number) return null
  const source = rec(w['source'])
  const every = num(source['every'])
  const notifications = rec(rec(w['details'])['notifications'])
  const startedAt = str(rec(w['started'])['at'])
  const snapshot = rec(w['startedActivity'])
  const original = startedAt && snapshot['at'] === startedAt && !snapshot['fromFirstRead']
  return {
    id, office, number, state: w['state'] === 'stopped' ? 'stopped' : 'active', mark: str(w['mark']),
    owners: owners(w['owners']),
    status: decodeStatus(w['status']), previousStatus: decodeStatus(w['previousStatus']), changedAt: officeDate(w['changedAt']),
    officeRecord: officeLink(w['officeRecord']),
    lastSuccessfulCheck: str(w['lastSuccessfulCheck']), lastSuccessfulCheckMessage: str(w['lastSuccessfulCheckMessage']),
    interrupted: w['interrupted'] === true,
    unread: arr(w['unread']).filter((s): s is number => typeof s === 'number'),
    source: { off: source['off'] === true, message: str(source['message']), label: str(source['label']),
      every: every === HOUR_MS ? 'hourly' : every === 24 * HOUR_MS ? 'daily' : null },
    started: { at: startedAt, status: decodeStatus(rec(w['started'])['status']),
      entries: original ? startedEntries(snapshot) : [] },
    firstReadActivity: firstReadTimes(w['firstReadActivity'] ?? (original ? null : w['startedActivity'])),
    history: arr(w['history']).flatMap((v) => { const e = decodeEvent(v); return e ? [e] : [] }),
    backgroundActivity: arr(w['earlier']).flatMap((v) => {
      const entry = decodeActivity(v)
      return entry && (entry.background || (entry.date && entry.beforeStart)) ? [entry] : []
    }),
    coverage: coverage(w['coverage']), detailsReadAt: str(w['detailsReadAt']),
    notifications: { address: str(notifications['address']), delivering: notifications['delivering'] === true },
  }
}

/**
 * A status as a screen shows it. The office's own wording, put in sentence case when it is written in capitals; a
 * status the office gave no wording for is shown as its code, never turned into words here.
 */
export function statusWords(s: OfficeStatus | null): string | null {
  if (!s) return null
  if (s.text) return officeWords(s.text)
  return s.code
}

// Abbreviations the US and EU offices write in their entries and statuses. They keep their capitals when the rest of
// a wording written in capitals is put in sentence case: "TEAS CHANGE OF ADDRESS RECEIVED" reads "TEAS change of
// address received", never "Teas change of address received".
const KEEP_CAPITALS = new Set(['TEAS', 'TTAB', 'ESTTA', 'TSDR', 'USPTO', 'PTO', 'EUIPO', 'EUTM', 'WIPO', 'IB', 'IR', 'TM',
  'SOU', 'NOA', 'XML', 'PDF', 'US', 'EU', 'USA'])

/** Office wording as a screen shows it: its own words, put in sentence case only when written in capitals. */
export function officeWords(text: string): string {
  const plain = text.replace(/_/g, ' ').trim()
  if (/[a-z]/.test(plain)) return plain
  const lower = plain.replace(/[A-Z][A-Z0-9'.&-]*/g, (word) => (KEEP_CAPITALS.has(word.replace(/[.'-]/g, '')) ? word : word.toLowerCase()))
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

/**
 * The statuses the EU office's own trademark search interface names (version 1.1.0 of its specification). Each is
 * already a short name, shown in sentence case: "APPLICATION_PUBLISHED" reads "Application published".
 */
export const EU_STATUSES: readonly string[] = ['RECEIVED', 'UNDER_EXAMINATION', 'APPLICATION_PUBLISHED', 'REGISTRATION_PENDING',
  'REGISTERED', 'WITHDRAWN', 'REFUSED', 'OPPOSITION_PENDING', 'APPEALED', 'CANCELLATION_PENDING', 'CANCELLED', 'SURRENDERED',
  'EXPIRED', 'APPEALABLE', 'START_OF_OPPOSITION_PERIOD', 'ACCEPTANCE_PENDING', 'ACCEPTED', 'REMOVED_FROM_REGISTER']

// A full stop after one of these does not end the office's sentence: "Sec. 8", "U.S. registration", "No. 5", "e.g.", in
// any case.
const NOT_AN_END = /(?:^|[\s(])(?:[a-z]|sec|secs|no|nos|reg|inc|ltd|co|corp|art|arts|para|pp|vol|ch|fig|approx|incl|etc|cf|u\.s|e\.g|i\.e|v|vs)\.$/i

/**
 * A status as a row or a filing's page shows it: short, and in the office's own words. A US office wording can run
 * to a paragraph; its first sentence is shown and the rest stays behind the office record. A sentence ends at a full
 * stop and a space before the next word, whatever its case: the server puts a wording the office wrote in capitals
 * into sentence case before it is stored, so the second sentence of "A RESPONSE IS DUE. SEE THE LETTER." arrives as
 * "A response is due. see the letter." with no capital left to mark it, and stores already hold wordings in both
 * forms. A full stop after an abbreviation ends nothing. Wording that still holds markup
 * is not shown as words at all, and the status falls back to the office's own code, as a status the office gave no
 * wording for does. Nothing is added: no meaning, importance, deadline or action is put into the words.
 */
export function shortStatus(s: OfficeStatus | null): string | null {
  if (!s) return null
  const raw = s.text && !/[<>]/.test(s.text) ? s.text.replace(/_/g, ' ').replace(/\s+/g, ' ').trim() : ''
  if (!raw) return s.code
  let first = raw
  const ends = /\.\s+(?=[\p{L}\p{N}“"(])/gu
  for (let m = ends.exec(raw); m; m = ends.exec(raw)) {
    const head = raw.slice(0, m.index + 1)
    if (!NOT_AN_END.test(head)) { first = head; break }
  }
  return officeWords(first.replace(/\.$/, ''))
}

/** A filing the office answered for, as the confirmation shows it. `evidence` goes back unchanged on Start watching. */
export type FoundFiling = {
  readonly office: string
  readonly number: string
  readonly mark: string | null
  readonly owners: readonly string[]
  readonly status: OfficeStatus | null
  readonly evidence: Record<string, unknown>
}

type OwnWatch = { readonly id: string; readonly state: 'active' | 'stopped' }

function ownWatch(v: unknown): OwnWatch | null {
  const w = rec(v)
  const id = str(w['id'])
  const state = w['state']
  return id && (state === 'active' || state === 'stopped') ? { id, state } : null
}

/** Find filing returns the person's own watch, or a refusal with the explanation appropriate to their access. */
export type Found =
  | { readonly watching: false }
  | {
      readonly watching: true
      readonly filing: FoundFiling | null
      readonly watch: OwnWatch | null
      readonly refusal: string | null
      readonly message: string | null
      readonly source: { readonly label: string | null; readonly every: 'hourly' | 'daily' | null }
      readonly notifications: { readonly address: string | null; readonly delivering: boolean }
    }

export function decodeFound(b: Record<string, unknown>): Found {
  if (b['watching'] !== true) return { watching: false }
  const read = rec(b['read'])
  const source = rec(b['source'])
  const every = num(source['every'])
  const notifications = rec(b['notifications'])
  const office = str(read['office'])
  const number = str(read['applicationNumber'])
  const filing = read['ok'] === true && office && number
    ? { office, number, mark: str(read['mark']), owners: arr(read['owners']).filter((o): o is string => typeof o === 'string' && o.length > 0), status: decodeStatus(read['status']), evidence: read }
    : null
  return {
    watching: true, filing, watch: filing ? ownWatch(b['watch']) : null,
    refusal: filing ? null : (str(read['kind']) ?? 'incomplete'), message: filing ? null : str(read['message']),
    source: { label: str(source['label']), every: every === HOUR_MS ? 'hourly' : every === 24 * HOUR_MS ? 'daily' : null },
    notifications: { address: str(notifications['address']), delivering: notifications['delivering'] === true },
  }
}

/** What Start watching did: started, already watching, stopped (resume it instead), the office's answer changed, or refused. */
export type Started =
  | { readonly kind: 'started' | 'existing' | 'stopped'; readonly id: string }
  | { readonly kind: 'changed'; readonly evidence: Record<string, unknown> }
  | { readonly kind: 'refused'; readonly message?: string }

export function decodeStarted(b: Record<string, unknown>): Started {
  for (const kind of ['started', 'existing', 'stopped'] as const) {
    const id = str(rec(b[kind])['id'])
    if (id) return { kind, id }
  }
  if (b['changed'] && typeof b['changed'] === 'object') return { kind: 'changed', evidence: rec(b['changed']) }
  const message = str(b['message'])
  return message ? { kind: 'refused', message } : { kind: 'refused' }
}

/** One filing on Home: a watch list row with the company it belongs to. */
export type SummaryRow = WatchRow & { readonly account: string; readonly organisation: string | null }

/** What Home shows of a person's watches across every company they may watch in. */
export type Summary =
  | { readonly watching: false }
  | { readonly watching: true; readonly active: number; readonly rows: readonly SummaryRow[] }

/**
 * Home's rows, each filing once: unread changes first, then interrupted checks, then failed or unconfirmed sends. A row with no
 * company is dropped, since the screen could not say whose it is.
 */
export function decodeSummary(b: Record<string, unknown>): Summary {
  if (b['watching'] !== true) return { watching: false }
  const seen = new Set<string>()
  const rows: SummaryRow[] = []
  for (const group of ['unread', 'interrupted', 'sendFailed', 'sendUnconfirmed']) {
    for (const v of arr(b[group])) {
      const row = decodeRow(v)
      const r = rec(v)
      const account = str(r['account'])
      if (!row || !account) continue
      const key = `${account}\u0000${str(r['organisation']) ?? ''}\u0000${row.id}`
      if (seen.has(key)) continue
      seen.add(key)
      rows.push({ ...row, account, organisation: str(r['organisation']) })
    }
  }
  return { watching: true, active: num(b['active']) ?? 0, rows }
}

/** One office in Installation settings: its source and how often it checks, and how it stands. */
export type SourceSetting = {
  readonly office: 'US' | 'EU'
  readonly off: boolean
  readonly label: string | null
  readonly every: 'hourly' | 'daily'
  readonly state: 'not-set-up' | 'untested' | 'interrupted' | 'connected'
  readonly interrupted: number
}
/** Where notification setup stands: no test yet, one waiting, the last one confirmed, or the last one not. */
export type DeliveryState = 'off' | 'pending' | 'verified' | 'unverified'
export type WatchSettings =
  | { readonly watching: false }
  | {
      readonly watching: true
      readonly sources: readonly SourceSetting[]
      readonly delivery: DeliveryState
      /** The actual recipient, even when a different administrator is viewing installation settings. */
      readonly testTo: string | null
      readonly testAction: 'Send test' | 'Repeat test' | null
    }

const SOURCE_STATES = ['not-set-up', 'untested', 'interrupted', 'connected'] as const
const DELIVERY_STATES = ['off', 'pending', 'verified', 'unverified'] as const

/** Installation settings' watching, read closed: a state this screen does not know is Not set up, or notifications off. */
export function decodeWatchSettings(b: Record<string, unknown>): WatchSettings {
  if (b['watching'] !== true) return { watching: false }
  const sources = arr(b['sources']).flatMap((v): SourceSetting[] => {
    const r = rec(v)
    const office = r['office'] === 'US' || r['office'] === 'EU' ? r['office'] : null
    if (!office) return []
    const state = SOURCE_STATES.find((s) => s === r['state']) ?? 'not-set-up'
    return [{ office, off: r['off'] === true, label: str(r['label']), every: r['every'] === 86_400_000 ? 'daily' : 'hourly',
      state, interrupted: num(r['interrupted']) ?? 0 }]
  })
  const delivery = rec(b['delivery'])
  const state = DELIVERY_STATES.find((s) => s === delivery['state'])
  // An unknown state can never authorise another test. The answer's top-level address belongs to the viewer.
  return { watching: true, sources, delivery: state ?? 'off',
    testTo: str(rec(delivery['test'])['to']),
    testAction: state === 'off' ? 'Send test' : state === 'unverified' ? 'Repeat test' : null }
}

/** One filing a delivered report cites, as publish saved it, with the reader's own watch on it. */
export type ReportFiling = {
  readonly office: 'US' | 'EU'
  readonly applicationNumber: string | null
  readonly registrationNumber: string | null
  readonly mark: string | null
  readonly owner: string | null
  readonly status: string | null
  /** The document whose table shows it on a Knockout batch; null on a run with one document. */
  readonly document: string | null
  readonly watch: OwnWatch | null
  /** Its application number, normalised, where a watch can be started from the row; null where it cannot. */
  readonly number: string | null
}
export type ReportFilings =
  | { readonly watching: false }
  | { readonly watching: true; readonly usActivity?: boolean; readonly account: string | null; readonly statusesAt: string | null; readonly filings: readonly ReportFiling[] }

/**
 * Filings in this report, read closed: a row from another office is dropped, a watch in a state this screen does not
 * know is none, a row the server refused offers no watch, and a date that is not a date is none.
 */
export function decodeReportFilings(b: Record<string, unknown>): ReportFilings {
  if (b['watching'] !== true) return { watching: false }
  const filings = arr(b['filings']).flatMap((v): ReportFiling[] => {
    const r = rec(v)
    const office = r['office'] === 'US' || r['office'] === 'EU' ? r['office'] : null
    if (!office) return []
    const applicationNumber = str(r['applicationNumber'])
    const number = applicationNumber && r['refused'] == null ? str(r['number']) : null
    return [{ office, applicationNumber, registrationNumber: str(r['registrationNumber']), mark: str(r['mark']),
      owner: str(r['owner']), status: str(r['status']), document: str(r['document']), watch: number ? ownWatch(r['watch']) : null, number }]
  })
  const at = str(b['statusesAt'])
  const company = rec(b['company'])
  const account = str(company['account'])
  return { watching: true, ...(b['usActivity'] === true ? { usActivity: true } : {}), account: account ? runKey({ account, organisation: str(company['organisation']) }) : null,
    statusesAt: at && !Number.isNaN(Date.parse(at)) ? at : null, filings }
}
