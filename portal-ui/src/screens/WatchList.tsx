// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WATCH LIST: ONE COMPANY'S WATCHED FILINGS FOR THE SIGNED-IN PERSON, ONE LINE EACH, ACROSS THE FULL WIDTH.
//
// Every sentence here is the approved watching design's, character for character, with the filing's own values put
// in. Where the design has no sentence for a state, the screen shows the values and no sentence of its own.
//
// Unread filings come first, the most recently found first; the server sets that order for every surface. A line
// opens in place, under itself, so the list, its filter, its scroll position and the reader's place stay where they
// were, and closing it returns focus to the line. The address names the open filing, so Back closes it. Opening a
// filing or following its office link has no side effect: only Mark as read changes the read marker, only this
// person's, and only for the events it shows. A check interruption and a failed send are two different facts and are
// shown as two. A status is shown short, in the office's own words; the office's full wording stays on its record.
import { useEffect, useId, useRef, useState } from 'react'
import { api, companyRead, mustPickCompany } from '../contract/api.ts'
import { WATCH_FILTERS, watchPath, watchRoute, shortStatus, officeWords, partialCoverage, emailIn, type Found, type FoundFiling, type WatchActivity, type WatchDetail, type WatchEvent, type WatchFilter, type WatchRow } from '../contract/watch.ts'
import { useLoad } from '../state/useApi.ts'
import { runKey } from '../contract/genericKey.ts'
import type { ShellContext } from '../shell/AppShell.tsx'
import { CompanyGate } from '../shell/CompanyPicker.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { checkTime, shortDay, WatchLastChecked, WatchStatusTime } from '../components/WatchStatusTime.tsx'
import { officeDay, seenDay, WatchLine } from '../components/WatchLine.tsx'
import { newEntries, newsFirstSeen, newsOf } from '../contract/watchLine.ts'

const FILTER_LABEL: Readonly<Record<WatchFilter, string>> = { all: 'All', unread: 'Unread', interrupted: 'Interrupted', stopped: 'Stopped' }

export function WatchList({ ctx }: { readonly ctx: ShellContext }) {
  const account = ctx.owner
  const needsOwner = mustPickCompany(ctx.me, account)
  // The shell renders again on Back and Forward, including a change to the filter alone.
  const { id, filter } = watchRoute(window.location.pathname, window.location.search)
  const open = (nextId: string | null, nextFilter = filter) => ctx.go(watchPath(nextId, nextFilter))
  const { result, reload } = useLoad(() => companyRead(needsOwner, () => api.watchList(account ?? '', filter)), [account, needsOwner, filter])
  const [adding, setAdding] = useState(false)
  // A LINK TO ONE FILING NAMES NO COMPANY: a notice links to /portal/watch/<id>. For a person who works in several
  // companies and has none selected, the filing's company is read from their own watches, as Home reads them, and
  // selected in the rail; a filing it does not find leaves the choice to them.
  const { result: whose } = useLoad(
    () => (needsOwner && id ? api.watchSummary() : Promise.resolve({ kind: 'notFound' as const })), [needsOwner, id])
  useEffect(() => {
    if (!needsOwner || !id || whose?.kind !== 'ok' || !whose.value.watching) return
    const mine = whose.value.rows.find((row) => row.id === id)
    if (mine) ctx.setOwner(runKey(mine))
  }, [whose])
  // A filing read under Unread leaves the list. Focus then moves to the line that took its place, or with none left,
  // to the filters, never to the top of the page; and the address no longer names it.
  const leaving = useRef<{ readonly id: string; readonly next: string | null } | null>(null)
  const items0 = result?.kind === 'ok' && result.value.watching ? result.value.items : null
  useEffect(() => {
    const gone = leaving.current
    if (!gone || !items0) return
    leaving.current = null
    if (items0.some((row) => row.id === gone.id)) return
    open(null)
    const next = gone.next && items0.some((row) => row.id === gone.next) ? document.getElementById(`watch-open-${gone.next}`) : null
    ;(next ?? document.querySelector<HTMLElement>('.watch-filters [aria-pressed="true"]'))?.focus()
  }, [items0])

  if (needsOwner || result?.kind === 'pickAccount') return <CompanyGate ctx={ctx} heading="Watch list" line="Pick a company to see its watch list." />
  if (!result) return <div className="screen" />
  if (result.kind !== 'ok') return <div className="screen"><PageHeader title="Watch list" /></div>
  const list = result.value
  if (!list.watching) {
    return (
      <div className="screen">
        <PageHeader title="Watch list" />
        <div className="notice prose">
          <h2 className="watch-empty-head">Watching is off</h2>
          <p style={{ margin: '8px 0 0' }}>Run setup in the terminal to enable watching. Your clearance settings stay as they are.</p>
        </div>
      </div>
    )
  }
  const { counts, items } = list
  const none = counts.all === 0 && counts.stopped === 0
  const add = <button type="button" className="btn-primary btn-sm" onClick={() => setAdding(true)}>Watch a filing</button>
  return (
    <div className="screen">
      <PageHeader title="Watch list" actions={adding ? null : add} />
      {adding ? (
        <AddWatch key={account} usActivity={list.usActivity === true} account={account ?? ''} ctx={ctx} onCancel={() => setAdding(false)}
          onDone={(watchId) => { setAdding(false); reload(); open(watchId, 'all') }} />
      ) : null}
      {none ? (
        <div className="notice prose">
          <h2 className="watch-empty-head">Watch your first filing</h2>
          <p style={{ margin: '8px 0 0' }}>Enter an application number to follow status changes.</p>
          {adding ? null : <div className="watch-actions">{add}</div>}
        </div>
      ) : (
        <>
          <div className="clr-tabs watch-filters">
            {WATCH_FILTERS.map((f) => (
              <button key={f} type="button" aria-pressed={f === filter} className="clr-tab" onClick={() => open(null, f)}>
                {FILTER_LABEL[f]} <span className="clr-tab-count">{counts[f]}</span>
              </button>
            ))}
          </div>
          {/* A filing named in the address but not under this filter still opens, above the list. */}
          {id && !items.some((row) => row.id === id) ? (
            <Record key={id} account={account ?? ''} id={id} ctx={ctx} panelId={`watch-panel-${id}`} onChanged={reload} />
          ) : null}
          <ul className="watch-rows">
            {items.map((row, i) => (
              <Row key={row.id} row={row} open={row.id === id} account={account ?? ''} ctx={ctx}
                onToggle={() => open(row.id === id ? null : row.id)} onChanged={reload}
                onMarked={() => { leaving.current = { id: row.id, next: items[i + 1]?.id ?? items[i - 1]?.id ?? null } }} />
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

/**
 * Watch a filing: an office and an application number, then the office's own record to confirm. Nothing is saved
 * until Start watching, and the office is read again then; if its answer changed, the new answer is shown to confirm.
 * A filing already watched offers View watch, and a stopped one Resume watching, never a silent restart.
 * The server checks again at confirmation in case another tab started the watch in the meantime.
 */
export function AddWatch({ account, usActivity, ctx, onCancel, onDone, onView = onDone, initial }: {
  readonly account: string
  readonly usActivity: boolean
  readonly ctx: ShellContext
  readonly onCancel: () => void
  readonly onDone: (id: string) => void
  readonly onView?: (id: string) => void
  readonly initial?: { readonly office: 'US' | 'EU'; readonly number: string }
}) {
  const [office, setOffice] = useState<'US' | 'EU'>(initial?.office ?? 'US')
  const [number, setNumber] = useState(initial?.number ?? '')
  const [found, setFound] = useState<Found | null>(null)
  const [known, setKnown] = useState<{ readonly kind: 'existing' | 'stopped'; readonly id: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const errorId = useId()
  const find = async () => {
    setBusy(true)
    setKnown(null)
    setRefusal(null)
    const r = await api.watchFind(account, office, number)
    setBusy(false)
    setFound(r.kind === 'ok' ? r.value : null)
    if (r.kind === 'ok' && r.value.watching && r.value.watch) {
      const { id, state } = r.value.watch
      setKnown({ kind: state === 'active' ? 'existing' : 'stopped', id })
    }
  }
  const start = async (f: FoundFiling) => {
    setBusy(true)
    const r = await api.watchStart(account, f.office, f.number, f.evidence)
    setBusy(false)
    if (r.kind !== 'ok') return
    const s = r.value
    if (s.kind === 'started') onDone(s.id)
    else if (s.kind === 'existing' || s.kind === 'stopped') setKnown({ kind: s.kind, id: s.id })
    else if (s.kind === 'changed') await find()
    else if (s.kind === 'refused') {
      setFound(null)
      setRefusal(s.message ?? null)
    }
  }
  const resume = async (id: string) => {
    setBusy(true)
    const r = await api.watchAct(account, id, 'resume')
    setBusy(false)
    if (r.kind === 'ok') onDone(id)
  }
  const on = found?.watching ? found : null
  const f = on?.filing ?? null
  const message = refusal ?? on?.message
  const every = on?.source.every === 'hourly' ? 'Hourly' : on?.source.every === 'daily' ? 'Daily' : null

  if (on && f) {
    return (
      <div className="notice prose watch-confirm">
        <h2 className="watch-empty-head">Watch this filing?</h2>
        <p className="watch-record-mark" data-anon="mark">{f.mark ?? `${f.office} ${f.number}`}</p>
        <p className="watch-record-line"><span data-anon="mark">{f.office} {f.number}</span>{f.owners.length ? <> · <span data-anon="mark">{f.owners.join(', ')}</span></> : null}</p>
        <dl className="watch-facts">
          <div><dt>Status</dt><dd data-anon="mark">{shortStatus(f.status)}</dd></div>
          <div><dt>Source</dt><dd>{[on.source.label, every].filter(Boolean).join(' · ')}</dd></div>
          <div><dt>Workspace</dt><dd data-anon="mark">{ctx.ownerName(account)}</dd></div>
          {on.notifications.delivering && on.notifications.address ? <div><dt>Notifications</dt><dd data-anon="mark">Email · {on.notifications.address}</dd></div> : null}
        </dl>
        <div className="watch-actions">
          <button type="button" className="btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
          {known?.kind === 'existing' ? (
            <button type="button" className="btn-primary btn-sm" onClick={() => onView(known.id)}>View watch</button>
          ) : known?.kind === 'stopped' ? (
            <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void resume(known.id)}>Resume watching</button>
          ) : (
            <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void start(f)}>Start watching</button>
          )}
        </div>
      </div>
    )
  }
  return (
    <form className="notice prose watch-add" onSubmit={(e) => { e.preventDefault(); void find() }}>
      <h2 className="watch-empty-head">Watch a filing</h2>
      {usActivity && office === 'US' ? (
        <p style={{ margin: '6px 0 12px' }}>Follow changes to a filing’s status, office history, documents and Board entries.</p>
      ) : (
        <p style={{ margin: '6px 0 12px' }}>Follow changes to a filing’s status. A new document alone won’t trigger an alert.</p>
      )}
      <label className="watch-field">
        <span className="field-label">Office</span>
        <select className="ctx-select" value={office} disabled={busy} onChange={(e) => { setOffice(e.target.value === 'EU' ? 'EU' : 'US'); setFound(null); setRefusal(null) }}>
          <option value="US">United States</option>
          <option value="EU">European Union</option>
        </select>
      </label>
      <label className="watch-field">
        <span className="field-label">Application number</span>
        <input className="ctx-input" value={number} inputMode="numeric" autoComplete="off" spellCheck={false} readOnly={busy}
          aria-invalid={on?.refusal === 'invalid-number' || on?.refusal === 'absent' ? true : undefined}
          aria-describedby={message ? errorId : undefined}
          onChange={(e) => { setNumber(e.target.value); setFound(null); setRefusal(null) }} />
      </label>
      {message ? <p className="watch-alert" id={errorId} role="alert">{message}</p> : null}
      <div className="watch-actions">
        <button type="button" className="btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn-primary btn-sm" disabled={busy || !number.trim()}>Find filing</button>
      </div>
    </form>
  )
}

function Row({ row, open, account, ctx, onToggle, onChanged, onMarked }: {
  readonly row: WatchRow
  readonly open: boolean
  readonly account: string
  readonly ctx: ShellContext
  readonly onToggle: () => void
  readonly onChanged: () => void
  readonly onMarked: () => void
}) {
  const item = useRef<HTMLLIElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(open)
  const panelId = `watch-panel-${row.id}`
  useEffect(() => {
    // Opened from the address (Home, a link, Back or Forward): bring the line into view. Closed by Back: give focus
    // back to the line whose panel held it, rather than to the top of the page.
    if (open) {
      item.current?.scrollIntoView?.({ block: 'nearest' })
      // Arrived from another screen or a link, focus is nowhere: put it on the line that opened.
      if (document.activeElement === document.body || document.activeElement === null) button.current?.focus()
    } else if (wasOpen.current && (document.activeElement === document.body || document.activeElement === null)) button.current?.focus()
    wasOpen.current = open
  }, [open])
  return (
    <li ref={item} className="watch-row" data-open={open ? 'true' : undefined}
      onKeyDown={(e) => { if (open && e.key === 'Escape') { onToggle(); button.current?.focus() } }}>
      <WatchLine row={row} open={open} panelId={panelId} onOpen={onToggle} openRef={button} />
      {open ? <Record account={account} id={row.id} ctx={ctx} panelId={panelId} onChanged={onChanged} onMarked={onMarked}
        skipHref={row.officeRecord?.href ?? null} headlineSeq={row.headline && !row.headline.read && row.unread > 0 ? row.headline.seq : null} /> : null}
    </li>
  )
}


/** What the delivery service did with a notice, in the design's words. A pending, failed or unconfirmed send reads the
 *  same whichever channel the agent used. A confirmed email has its own words; any other confirmed send reads "Sent",
 *  never with the channel name the agent reported. */
function sendWords(e: WatchEvent): string | null {
  const s = e.send
  if (!s) return null
  if (s.state === 'pending') return 'Send pending'
  if (s.state === 'failed') return 'Send failed'
  if (s.state === 'uncertain') return 'Send not confirmed'
  if (s.state === 'sent') return emailIn(s, 'sent') ? 'Email sent' : 'Sent'
  return null
}

/**
 * The office's own account of one entry, as its notices word it, each part once: a proceeding's type is not repeated
 * when the entry's own words begin with it. `shown` drops what the line above already says, the date and the words,
 * so an entry is not read twice. An entry the office dated before it arrived also says when it was first seen here.
 * A link that goes where the line's office record already goes is not repeated: one link for each place.
 */
function Activity({ entry, skipHref = null, shown = false, seenAt = null }: {
  readonly entry: WatchActivity
  readonly skipHref?: string | null
  readonly shown?: boolean
  readonly seenAt?: string | null
}) {
  const links = entry.links.filter((link) => link.href !== skipHref)
  const parts = entry.message ? entry.message.split(' · ') : [officeDay(entry.date), entry.text ?? entry.code].filter((x): x is string => Boolean(x))
  const same = (a: string, b: string | null) => b !== null && a.toLowerCase() === b.toLowerCase()
  const once = parts.filter((part, i) => !parts.slice(i + 1).some((later) => later.toLowerCase().startsWith(`${part.toLowerCase()} `)))
  const told = shown ? once.filter((part) => !same(part, officeDay(entry.date)) && !same(part, entry.text) && !same(part, entry.code)
    && !(entry.part && same(part, entry.part === 'us-board' ? 'Board' : entry.part === 'us-documents' ? 'Document' : null))) : once
  // A batch says once, after its entries, the day it was first seen; an entry says it only when it stands alone.
  const seen = entry.late && seenAt && !told.some((part) => part.startsWith('first seen')) ? seenDay(seenAt) : null
  const words = [...told.map((part) => (same(part, entry.text) && entry.text ? officeWords(entry.text) : part)), seen ? `first seen ${seen}` : null].filter(Boolean).join(' · ')
  if (!words && !links.length) return null
  return (
    <div className="watch-activity">
      {words ? <span data-anon="mark">{words}</span> : null}
      {links.length ? (
        <div className="watch-row-foot">
          {links.map((link) => <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">{link.label === 'Board record' ? 'Board record' : 'Office record'}</a>)}
        </div>
      ) : null}
    </div>
  )
}

function StartOfHistory({ started, skipHref }: { readonly started: WatchDetail['started']; readonly skipHref: string | null }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="watch-start" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Watch started</summary>
      {started.status ? <p className="watch-muted" data-anon="mark">{shortStatus(started.status)}</p> : null}
      {open ? started.entries.map((entry, i) => <Activity key={i} entry={entry} skipHref={skipHref} />) : null}
    </details>
  )
}

/** The filing's history, newest first. When the office reports several entries together, they stay together. */
function historyRows(w: WatchDetail, skipHref: string | null) {
  const events = [...w.history].reverse().flatMap((e) => {
    const what = e.kind === 'change' ? <span data-anon="mark">{shortStatus(e.to)}</span> : e.kind === 'interrupted' ? 'Checks interrupted'
      : e.kind === 'recovered' ? 'Checks resumed' : e.kind === 'activity' ? e.entries.map((entry, i) => <Activity key={i} entry={entry} skipHref={skipHref} seenAt={e.at} />) : e.message
    // Activity keeps each office date. A resume sentence already includes the installation time.
    const when = e.kind === 'resumed' || e.kind === 'activity' ? null : shortDay(e.at)
    return what ? [{ key: String(e.seq), what, send: sendWords(e), when }] : []
  })
  const start = w.started.entries.length
    ? { what: <StartOfHistory started={w.started} skipHref={skipHref} />, send: null }
    : { what: 'Watch started', send: w.started.status ? <span data-anon="mark">{shortStatus(w.started.status)}</span> : null }
  return [...events, { key: 'started', ...start, when: shortDay(w.started.at) }]
}

/**
 * One unread event, as it happened. For the event the line above already leads with, only what the line does not say:
 * the status before a change; for an office batch, every entry with its own date, or for a single entry its other
 * facts and links. Any other unread event is said in full.
 */
function News({ e, skipHref, headline }: { readonly e: WatchEvent; readonly skipHref: string | null; readonly headline: boolean }) {
  if (e.kind === 'activity') {
    // Only the batch's new entries: an entry proven to repeat one already held is in the History, never beside them.
    const fresh = newEntries(e)
    if (!fresh.length) return null
    const single = headline && fresh.length === 1
    if (fresh.length === 1) return <Activity entry={fresh[0]!} skipHref={skipHref} shown={single} seenAt={single ? null : e.at} />
    const seen = newsFirstSeen(e)
    return (
      <>
        {fresh.map((entry, i) => <Activity key={i} entry={entry} skipHref={skipHref} />)}
        {seen ? <p className="watch-muted">first seen {seen}</p> : null}
      </>
    )
  }
  const before = shortStatus(e.from)
  return (
    <>
      {headline ? null : <p className="watch-now-status" data-anon="mark">{shortStatus(e.to)}</p>}
      {headline || !e.to?.date ? null : <p className="watch-muted">Changed {officeDay(e.to.date)}</p>}
      {before ? <p className="watch-muted">Previously “<span data-anon="mark">{before}</span>”.</p> : null}
    </>
  )
}

function Record({ account, id, ctx, panelId, onChanged, onMarked, skipHref = null, headlineSeq = null }: {
  readonly account: string
  readonly id: string
  readonly ctx: ShellContext
  readonly panelId: string
  readonly onChanged: () => void
  /** Called once Mark as read has marked what the panel showed, before the list is asked again. */
  readonly onMarked?: () => void
  /** The office record the line above already links to. */
  readonly skipHref?: string | null
  /** The event the line above leads with, which the panel does not say again. */
  readonly headlineSeq?: number | null
}) {
  const { result, reload } = useLoad(() => api.watchDetail(account, id), [account, id])
  const [stopping, setStopping] = useState(false)
  const [busy, setBusy] = useState(false)
  if (!result) return <section className="watch-panel" id={panelId} />
  const w: WatchDetail | null = result.kind === 'ok' ? result.value : null
  if (!w) return <section className="watch-panel" id={panelId}><p>That page does not exist.</p></section>

  // The events this person has not read, newest first. These, and only these, are what Mark as read marks: a change
  // found after this panel opened is not on it, and stays unread.
  const news = newsOf(w)
  const act = async (action: 'stop' | 'resume') => {
    setBusy(true)
    await api.watchAct(account, id, action)
    setBusy(false)
    setStopping(false)
    reload()
    onChanged()
  }
  const markRead = async () => {
    setBusy(true)
    for (const e of news) await api.watchAct(account, id, 'read', e.seq)
    setBusy(false)
    onMarked?.()
    reload()
    onChanged()
  }
  const name = w.mark ?? `${w.office} ${w.number}`
  const latestChange = [...w.history].reverse().find((e) => e.kind === 'change') ?? null
  // Every channel failed, and one of them was an email.
  const failedEmail = latestChange?.send?.state === 'failed' && emailIn(latestChange.send, 'failed')
  // Every channel failed, and none was an email.
  const failedOther = latestChange?.send?.state === 'failed' && !failedEmail
  const uncertain = w.history.find((e) => e.send?.state === 'uncertain' && e.send.message)?.send?.message
  const active = w.state === 'active'
  const partial = partialCoverage(w)
  const every = w.source.every === 'hourly' ? 'Hourly' : w.source.every === 'daily' ? 'Daily' : null
  const skip = skipHref ?? w.officeRecord?.href ?? null
  // A list that failed, has a gap or is unverified gets one warning at the top, its first; every list's own line, with
  // its source and date, stays under Details, where a list still waiting for its first check is also said.
  const failed = w.coverage.filter((c) => !c.complete && c.message && c.warning !== 'limited' && c.warning !== 'unchecked')
  const warning = active && (w.interrupted || w.source.off)
    ? (w.source.off ? w.source.message : 'This filing could not be read. This is the last known status.')
    : active ? failed[0]?.message ?? null : null

  return (
    <section className="watch-panel" id={panelId} aria-label={name}>
      {/* One failure is said first, before anything that could be read as current. */}
      {warning ? <p className="watch-alert">{warning}</p> : null}
      {failedEmail ? <p className="watch-alert" role="status">The email failed. The change is saved and delivery is still pending.</p> : null}
      {failedOther ? <p className="watch-alert" role="status">The send failed. The change is saved and delivery is still pending.</p> : null}
      {uncertain ? <p className="watch-alert" role="status">{uncertain}</p> : null}

      {active && news.length ? (
        <ol className="watch-news">
          {news.map((e) => <li key={e.seq}><News e={e} skipHref={skip} headline={e.seq === headlineSeq} /></li>)}
        </ol>
      ) : active && headlineSeq === null ? (
        <div className="watch-standing">
          {skipHref ? null : <p className="watch-now-status" data-anon="mark">{shortStatus(w.status)}</p>}
          {latestChange && w.changedAt ? <p className="watch-muted">Changed {officeDay(w.changedAt)}</p>
            : !partial ? <p className="watch-muted"><WatchLastChecked at={w.lastSuccessfulCheck} /></p> : null}
        </div>
      ) : null}

      <div className="watch-actions">
        {/* Only where the line above had no office link to give. */}
        {w.officeRecord && !skipHref ? <a className="btn-ghost btn-sm" href={w.officeRecord.href} target="_blank" rel="noopener noreferrer">Office record</a> : null}
        {active && news.length ? <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void markRead()}>Mark as read</button> : null}
        {!active ? <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void act('resume')}>Resume watching</button> : null}
      </div>

      <details className="watch-fold">
        <summary>History</summary>
        <ol className="watch-history">
          {historyRows(w, skip).map((r) => (
            <li key={r.key}>
              <div className="watch-history-what">{r.what}</div>
              <span className="watch-muted">{r.send}</span>
              <span className="watch-muted">{r.when}</span>
            </li>
          ))}
        </ol>
        {w.backgroundActivity.length ? (
          <div className="watch-background">
            {w.backgroundActivity.map((entry, i) => <Activity key={i} entry={entry} skipHref={skip} />)}
          </div>
        ) : null}
      </details>

      <details className="watch-fold">
        <summary>Details</summary>
        {active && (w.interrupted || w.source.off) ? (
          <div className="watch-trouble">
            {!partial && w.lastSuccessfulCheckMessage ? <p className="watch-muted">{w.lastSuccessfulCheckMessage}</p> : null}
            <p className="watch-muted">Changes during the interruption may be missing.</p>
          </div>
        ) : null}
        <dl className="watch-facts">
          <div><dt>Status</dt><dd data-anon="mark">{shortStatus(w.status)}</dd></div>
          <div><dt>Source</dt><dd>
            {[w.source.label, w.source.off ? null : every].filter(Boolean).join(' · ')}
            {w.coverage.map((source) => {
              if (!source.message) return null
              const entries = source.complete ? w.firstReadActivity?.parts.find((p) => p.part === source.part)?.entries : null
              const bad = !source.complete && source.warning !== 'limited' && source.warning !== 'unchecked'
              return (
                <div className="watch-coverage" key={source.part}>
                  {entries?.length ? (
                    <details>
                      <summary>{source.message}</summary>
                      {entries.map((entry, i) => <Activity key={i} entry={entry} skipHref={skip} />)}
                    </details>
                  ) : <span className={bad ? 'watch-alert' : ''}>{source.message}</span>}
                </div>
              )
            })}
          </dd></div>
          {active && partial ? <div><dt>Last successful check</dt><dd><WatchStatusTime at={w.lastSuccessfulCheck} /></dd></div>
            : !w.lastSuccessfulCheckMessage ? <div><dt>Last successful check</dt><dd>{checkTime(w.lastSuccessfulCheck)}</dd></div> : null}
          <div><dt>Company or organisation</dt><dd data-anon="mark">{ctx.ownerName(account)}</dd></div>
          {w.owners.length ? <div><dt>Owner</dt><dd data-anon="mark">{w.owners.join(', ')}</dd></div> : null}
          {w.notifications.delivering && w.notifications.address ? <div><dt>Notifications</dt><dd data-anon="mark">Email · {w.notifications.address}</dd></div> : null}
        </dl>
        {active ? (
          stopping ? (
            <div className="notice prose watch-confirm" role="dialog" aria-label={`Stop watching ${name}?`}>
              <p style={{ margin: 0, fontWeight: 600 }}>Stop watching <span data-anon="mark">{name}</span>?</p>
              <p style={{ margin: '6px 0 0' }}>Future checks for you will stop. The history stays under Stopped. Other people’s watches are unaffected.</p>
              <div className="watch-actions">
                <button type="button" className="btn-ghost btn-sm" onClick={() => setStopping(false)}>Cancel</button>
                <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void act('stop')}>Stop watching</button>
              </div>
            </div>
          ) : (
            <div className="watch-actions"><button type="button" className="btn-ghost btn-sm" onClick={() => setStopping(true)}>Stop watching</button></div>
          )
        ) : null}
      </details>
    </section>
  )
}
