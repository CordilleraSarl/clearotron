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

export type WatchRow = {
  readonly id: string
  readonly office: string
  readonly number: string
  readonly mark: string | null
  readonly state: 'active' | 'stopped'
  readonly status: OfficeStatus | null
  readonly unread: number
  readonly interrupted: boolean
  readonly sendFailed: boolean
  readonly sendUnconfirmed: boolean
  readonly lastSuccessfulCheck: string | null
}

export type WatchList =
  | { readonly watching: false }
  | { readonly watching: true; readonly counts: Readonly<Record<WatchFilter, number>>; readonly items: readonly WatchRow[] }

export type SendResult = {
  readonly state: 'saved' | 'pending' | 'sent' | 'failed' | 'uncertain'
  readonly via: string | null
  readonly at: string | null
  readonly message: string | null
}

export type WatchEvent = {
  readonly seq: number
  readonly at: string | null
  readonly kind: 'change' | 'interrupted' | 'recovered' | 'resumed' | 'source-changed' | 'gap'
  readonly message: string | null
  readonly from: OfficeStatus | null
  readonly to: OfficeStatus | null
  readonly read: boolean
  readonly send: SendResult | null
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
  readonly officeRecord: { readonly label: string | null; readonly href: string } | null
  readonly lastSuccessfulCheck: string | null
  readonly lastSuccessfulCheckMessage: string | null
  readonly interrupted: boolean
  readonly unread: readonly number[]
  readonly source: { readonly off: boolean; readonly message: string | null; readonly label: string | null; readonly every: 'hourly' | 'daily' | null }
  /** When this person started watching, and the status then: the first line of their history. */
  readonly started: { readonly at: string | null; readonly status: OfficeStatus | null }
  readonly history: readonly WatchEvent[]
  readonly notifications: { readonly address: string | null; readonly delivering: boolean }
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const arr = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : [])
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const HOUR_MS = 3_600_000
const SEND_STATES = new Set(['saved', 'pending', 'sent', 'failed', 'uncertain'])
const EVENT_KINDS = new Set(['change', 'interrupted', 'recovered', 'resumed', 'source-changed', 'gap'])

export function decodeStatus(v: unknown): OfficeStatus | null {
  if (!v || typeof v !== 'object') return null
  const r = rec(v)
  const s = { text: str(r['text']), code: str(r['code']) ?? str(r['key']), date: str(r['date']) }
  return s.text || s.code ? s : null
}

function decodeRow(v: unknown): WatchRow | null {
  const r = rec(v)
  const id = str(r['id'])
  const office = str(r['office'])
  const number = str(r['number'])
  if (!id || !office || !number) return null
  return {
    id, office, number, mark: str(r['mark']), state: r['state'] === 'stopped' ? 'stopped' : 'active',
    status: decodeStatus(r['status']), unread: num(r['unread']) ?? 0, interrupted: r['interrupted'] === true,
    sendFailed: r['sendFailed'] === true, sendUnconfirmed: r['sendUnconfirmed'] === true, lastSuccessfulCheck: str(r['lastSuccessfulCheck']),
  }
}

export function decodeWatchList(b: Record<string, unknown>): WatchList {
  if (b['watching'] !== true) return { watching: false }
  const c = rec(b['counts'])
  const counts = Object.fromEntries(WATCH_FILTERS.map((f) => [f, num(c[f]) ?? 0])) as Record<WatchFilter, number>
  return { watching: true, counts, items: arr(b['items']).flatMap((v) => { const row = decodeRow(v); return row ? [row] : [] }) }
}

function decodeSend(v: unknown): SendResult | null {
  const r = rec(v)
  const state = str(r['state'])
  return state && SEND_STATES.has(state) ? {
    state: state as SendResult['state'], via: str(r['via']), at: str(r['at']), message: str(r['message']),
  } : null
}

function decodeEvent(v: unknown): WatchEvent | null {
  const r = rec(v)
  const seq = num(r['seq'])
  const kind = str(r['kind'])
  if (seq === null || !kind || !EVENT_KINDS.has(kind)) return null
  return { seq, at: str(r['at']), kind: kind as WatchEvent['kind'], message: str(r['message']),
    from: decodeStatus(r['from']), to: decodeStatus(r['to']), read: r['read'] === true, send: decodeSend(r['send']) }
}

/** One watch in full, or null when the answer is not one: the screen then says the watch is not there. */
export function decodeWatchDetail(b: Record<string, unknown>): WatchDetail | null {
  const w = rec(b['watch'])
  const id = str(w['id'])
  const office = str(w['office'])
  const number = str(w['number'])
  if (!id || !office || !number) return null
  const record = rec(w['officeRecord'])
  const href = str(record['href'])
  const source = rec(w['source'])
  const every = num(source['every'])
  const notifications = rec(rec(w['details'])['notifications'])
  return {
    id, office, number, state: w['state'] === 'stopped' ? 'stopped' : 'active', mark: str(w['mark']),
    owners: arr(w['owners']).filter((o): o is string => typeof o === 'string' && o.length > 0),
    status: decodeStatus(w['status']), previousStatus: decodeStatus(w['previousStatus']), changedAt: str(w['changedAt']),
    // Only an https address is offered as the office record: anything else is not a link to the office.
    officeRecord: href && href.startsWith('https://') ? { label: str(record['label']), href } : null,
    lastSuccessfulCheck: str(w['lastSuccessfulCheck']), lastSuccessfulCheckMessage: str(w['lastSuccessfulCheckMessage']),
    interrupted: w['interrupted'] === true,
    unread: arr(w['unread']).filter((s): s is number => typeof s === 'number'),
    source: { off: source['off'] === true, message: str(source['message']), label: str(source['label']),
      every: every === HOUR_MS ? 'hourly' : every === 24 * HOUR_MS ? 'daily' : null },
    started: { at: str(rec(w['started'])['at']), status: decodeStatus(rec(w['started'])['status']) },
    history: arr(w['history']).flatMap((v) => { const e = decodeEvent(v); return e ? [e] : [] }),
    notifications: { address: str(notifications['address']), delivering: notifications['delivering'] === true },
  }
}

/**
 * A status as a screen shows it. The office's own wording, put in sentence case when it is written in capitals; a
 * status the office gave no wording for is shown as its code, never turned into words here.
 */
export function statusWords(s: OfficeStatus | null): string | null {
  if (!s) return null
  if (s.text) {
    const plain = s.text.replace(/_/g, ' ').trim()
    return /[a-z]/.test(plain) ? plain : plain.charAt(0) + plain.slice(1).toLowerCase()
  }
  return s.code
}

/** The first letter of the mark, for the tile beside it. It is not the filed image, and no image is fetched. */
export const tileLetter = (mark: string | null): string => (mark?.trim().charAt(0) ?? '').toUpperCase() || '·'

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
  | { readonly watching: true; readonly account: string | null; readonly statusesAt: string | null; readonly filings: readonly ReportFiling[] }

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
  return { watching: true, account: account ? runKey({ account, organisation: str(company['organisation']) }) : null,
    statusesAt: at && !Number.isNaN(Date.parse(at)) ? at : null, filings }
}
