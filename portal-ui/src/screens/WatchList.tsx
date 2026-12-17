// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WATCH LIST: ONE COMPANY'S WATCHED FILINGS FOR THE SIGNED-IN PERSON, WITH THE SELECTED FILING BESIDE THE LIST.
//
// Every sentence here is the approved watching design's, character for character, with the filing's own values put
// in. Where the design has no sentence for a state, the screen shows the values and no sentence of its own.
//
// Opening a filing has no side effect: only Mark as read changes the read marker, and only this person's. A check
// interruption and a failed send are two different facts and are shown as two. A status runs to its full length and
// wraps; it is never cut short. The tile carries the mark's first letter: it is not the filed image, and no image
// is fetched. On a phone one record shows at a time, and Back returns to the list and its filter.
import { useId, useState } from 'react'
import { api, companyRead, mustPickCompany } from '../contract/api.ts'
import { WATCH_FILTERS, watchPath, watchRoute, statusWords, tileLetter, partialCoverage, type Found, type FoundFiling, type WatchActivity, type WatchDetail, type WatchEvent, type WatchFilter, type WatchRow } from '../contract/watch.ts'
import { useLoad } from '../state/useApi.ts'
import type { ShellContext } from '../shell/AppShell.tsx'
import { CompanyGate } from '../shell/CompanyPicker.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { Icon } from '../components/Icon.tsx'
import { checkTime, shortDay, WatchLastChecked, WatchStatusTime } from '../components/WatchStatusTime.tsx'

const FILTER_LABEL: Readonly<Record<WatchFilter, string>> = { all: 'All', unread: 'Unread', interrupted: 'Interrupted', stopped: 'Stopped' }

// An office's date is a calendar day, so it is shown as that day wherever the reader is.
const officeDay = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso)) : null)

export function WatchList({ ctx }: { readonly ctx: ShellContext }) {
  const account = ctx.owner
  const needsOwner = mustPickCompany(ctx.me, account)
  // The shell renders again on Back and Forward, including a change to the filter alone.
  const { id, filter } = watchRoute(window.location.pathname, window.location.search)
  const open = (nextId: string | null, nextFilter = filter) => ctx.go(watchPath(nextId, nextFilter))
  const { result, reload } = useLoad(() => companyRead(needsOwner, () => api.watchList(account ?? '', filter)), [account, needsOwner, filter])
  const [adding, setAdding] = useState(false)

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
          <p className="watch-counts">{counts.all} active · {counts.unread} unread · {counts.interrupted} interrupted</p>
          <div className="watch-split" data-open={id ? 'record' : 'list'}>
            <div className="watch-list-pane">
              <div className="clr-tabs">
                {WATCH_FILTERS.map((f) => (
                  <button key={f} type="button" aria-pressed={f === filter} className="clr-tab" onClick={() => open(null, f)}>
                    {FILTER_LABEL[f]} <span className="clr-tab-count">{counts[f]}</span>
                  </button>
                ))}
              </div>
              <ul className="watch-rows">
                {items.map((row) => <Row key={row.id} row={row} selected={row.id === id} onOpen={() => open(row.id)} />)}
              </ul>
            </div>
            {id ? (
              <Record key={id} account={account ?? ''} id={id} ctx={ctx} onBack={() => open(null)} onChanged={reload} />
            ) : null}
          </div>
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
        <p className="watch-record-line"><span data-anon="number">{f.office} {f.number}</span>{f.owners.length ? <> · <span data-anon="owner">{f.owners.join(', ')}</span></> : null}</p>
        <dl className="watch-facts">
          <div><dt>Status</dt><dd>{statusWords(f.status)}</dd></div>
          <div><dt>Source</dt><dd>{[on.source.label, every].filter(Boolean).join(' · ')}</dd></div>
          <div><dt>Workspace</dt><dd data-anon="company">{ctx.ownerName(account)}</dd></div>
          {on.notifications.delivering && on.notifications.address ? <div><dt>Notifications</dt><dd data-anon="email">Email · {on.notifications.address}</dd></div> : null}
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

function Row({ row, selected, onOpen }: { readonly row: WatchRow; readonly selected: boolean; readonly onOpen: () => void }) {
  return (
    <li>
      <button type="button" className="watch-row" aria-current={selected ? 'true' : undefined} onClick={onOpen}>
        <span className="watch-tile" aria-hidden="true">{tileLetter(row.mark)}</span>
        <span className="watch-row-body">
          <span className="watch-row-head">
            <span className="watch-mark" data-anon="mark">{row.mark ?? `${row.office} ${row.number}`}</span>
            <span className="chip chip-mono">{row.office}</span>
            {row.unread > 0 ? <span className="dot dot-on" aria-label="Unread" /> : null}
          </span>
          <span className="watch-status">{statusWords(row.status)}</span>
          {row.latestActivity ? <span className="watch-activity" data-anon="mark">{row.latestActivity.message ?? [officeDay(row.latestActivity.date), row.latestActivity.text ?? row.latestActivity.code].filter(Boolean).join(' · ')}</span> : null}
          <span className="watch-row-foot">
            <span data-anon="number">{row.office} {row.number}</span>
            {row.interrupted ? <span className="watch-flag">Check interrupted</span> : null}
            {row.sendFailed ? <span className="watch-flag">Send failed</span> : null}
            {row.sendUnconfirmed ? <span className="watch-flag">Send not confirmed</span> : null}
          </span>
        </span>
      </button>
    </li>
  )
}

/** What a history row says the delivery service did with its notice, in the design's words, where it has them. */
function sendWords(e: WatchEvent): string | null {
  const s = e.send
  if (!s) return null
  const email = s.via === null || s.via === 'email'
  if (s.state === 'pending') return 'Send pending'
  if (s.state === 'failed' && email) return 'Send failed'
  if (s.state === 'uncertain' && email) return 'Send not confirmed'
  if (s.state === 'sent' && email) return 'Email sent'
  return null
}

/** Render the office's own account. A proceeding number by itself says nothing about an outcome. */
function Activity({ entry }: { readonly entry: WatchActivity }) {
  return (
    <div className="watch-activity">
      {entry.message ? <span data-anon="mark">{entry.message}</span>
        : entry.text || entry.code ? <strong data-anon="mark">{entry.text ?? entry.code}</strong> : null}
      <div className="watch-row-foot">
        {!entry.message && entry.date ? <time dateTime={entry.date}>{officeDay(entry.date)}</time> : null}
        {!entry.message && entry.dates.map((item, i) => <time key={i} dateTime={item.date}>{officeDay(item.date)}</time>)}
        {!entry.message && entry.proceeding ? <span data-anon="number">{entry.proceeding}</span> : null}
        {!entry.message && entry.document ? <span data-anon="number">{entry.document}</span> : null}
        {entry.links.map((link) => <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">{link.label === 'Board record' ? 'Board record' : 'Office record'}</a>)}
      </div>
    </div>
  )
}

function StartOfHistory({ started }: { readonly started: WatchDetail['started'] }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="watch-start" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Watch started</summary>
      {started.status ? <p className="watch-muted">{statusWords(started.status)}</p> : null}
      {open ? started.entries.map((entry, i) => <Activity key={i} entry={entry} />) : null}
    </details>
  )
}

/** When the office reports several entries together, keep their one receipt and read marker together too. */
function historyRows(w: WatchDetail) {
  const events = [...w.history].reverse().flatMap((e) => {
    const what = e.kind === 'change' ? statusWords(e.to) : e.kind === 'interrupted' ? 'Checks interrupted'
      : e.kind === 'recovered' ? 'Checks resumed' : e.kind === 'activity' ? e.entries.map((entry, i) => <Activity key={i} entry={entry} />) : e.message
    // Activity keeps each office date. A resume sentence already includes the installation time.
    const when = e.kind === 'resumed' || e.kind === 'activity' ? null : shortDay(e.at)
    const unread = e.kind === 'activity' && !e.read && w.unread.includes(e.seq) ? e.seq : undefined
    return what ? [{ key: String(e.seq), what, send: sendWords(e), when, unread }] : []
  })
  const start = w.started.entries.length
    ? { what: <StartOfHistory started={w.started} />, send: null }
    : { what: 'Watch started', send: statusWords(w.started.status) }
  return [...events, { key: 'started', ...start, when: shortDay(w.started.at), unread: undefined }]
}

function Record({ account, id, ctx, onBack, onChanged }: {
  readonly account: string
  readonly id: string
  readonly ctx: ShellContext
  readonly onBack: () => void
  readonly onChanged: () => void
}) {
  const { result, reload } = useLoad(() => api.watchDetail(account, id), [account, id])
  const [tab, setTab] = useState<'history' | 'details'>('history')
  const [stopping, setStopping] = useState(false)
  const [busy, setBusy] = useState(false)
  if (!result) return <section className="watch-record" />
  const w: WatchDetail | null = result.kind === 'ok' ? result.value : null
  if (!w) return <section className="watch-record"><p>That page does not exist.</p></section>

  const act = async (action: 'read' | 'stop' | 'resume', seq?: number) => {
    setBusy(true)
    await api.watchAct(account, id, action, seq)
    setBusy(false)
    setStopping(false)
    reload()
    onChanged()
  }
  const name = w.mark ?? `${w.office} ${w.number}`
  const latestChange = [...w.history].reverse().find((e) => e.kind === 'change') ?? null
  // Mark as read reads the newest unread change; pressed again, the one before it.
  const unreadChange = [...w.history].reverse().find((e) => e.kind === 'change' && w.unread.includes(e.seq)) ?? null
  const failedEmail = latestChange?.send?.state === 'failed' && (latestChange.send.via === null || latestChange.send.via === 'email')
  const uncertain = w.history.find((e) => e.send?.state === 'uncertain' && e.send.message)?.send?.message
  const active = w.state === 'active'
  const partial = partialCoverage(w)
  const every = w.source.every === 'hourly' ? 'Hourly' : w.source.every === 'daily' ? 'Daily' : null

  return (
    <section className="watch-record" aria-label={name}>
      <button type="button" className="btn-ghost btn-sm watch-back" onClick={onBack}><Icon name="arrow-left" /> Back</button>
      <div className="watch-record-head">
        <span className="watch-tile watch-tile-lg" aria-hidden="true">{tileLetter(w.mark)}</span>
        <div>
          <h2 className="watch-record-mark" data-anon="mark">{name}</h2>
          <p className="watch-record-line"><span data-anon="number">{w.office} {w.number}</span>{w.owners.length ? <> · <span data-anon="owner">{w.owners.join(', ')}</span></> : null}</p>
        </div>
        <span className="chip">{!active ? 'Stopped' : w.interrupted ? 'Check interrupted' : w.unread.length ? 'Unread' : 'Watching'}</span>
      </div>

      <div className="watch-now">
        {active && (w.interrupted || w.source.off) ? (
          <>
            <p className="watch-muted">{w.source.off ? w.source.message : 'This filing could not be read. This is the last known status.'}</p>
            <p className="watch-now-status">{statusWords(w.status)}</p>
            {!partial && w.lastSuccessfulCheckMessage ? <p className="watch-muted">{w.lastSuccessfulCheckMessage}</p> : null}
            <p className="watch-muted">Changes during the interruption may be missing.</p>
          </>
        ) : active && latestChange ? (
          <>
            {w.changedAt ? <p className="watch-muted">Changed {officeDay(w.changedAt)}</p> : null}
            <p className="watch-now-status">{statusWords(w.status)}</p>
            {w.previousStatus ? <p className="watch-muted">Previously “{statusWords(w.previousStatus)}”.</p> : null}
          </>
        ) : active ? (
          <>
            {!partial ? <p className="watch-muted"><WatchLastChecked at={w.lastSuccessfulCheck} /></p> : null}
            <p className="watch-now-status">{statusWords(w.status)}</p>
            <p className="watch-muted">This is the most recent status we could verify.</p>
          </>
        ) : null}
        {active && partial ? <p className="watch-muted"><WatchStatusTime at={w.lastSuccessfulCheck} /></p> : null}
        {failedEmail ? <p className="watch-alert" role="status">The email failed. The change is saved and delivery is still pending.</p> : null}
        {uncertain ? <p className="watch-alert" role="status">{uncertain}</p> : null}
        <div className="watch-actions">
          {w.officeRecord ? <a className="btn-ghost btn-sm" href={w.officeRecord.href} target="_blank" rel="noopener noreferrer">Office record</a> : null}
          {active && unreadChange ? <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void act('read', unreadChange.seq)}>Mark as read</button> : null}
          {!active ? <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => void act('resume')}>Resume watching</button> : null}
        </div>
      </div>

      <dl className="watch-facts">
        <div><dt>Source</dt><dd>
          {[w.source.label, w.source.off ? null : every].filter(Boolean).join(' · ')}
          {w.coverage.map((source) => {
            if (!source.message) return null
            const entries = source.complete ? w.firstReadActivity?.parts.find((p) => p.part === source.part)?.entries : null
            const warning = !source.complete && source.warning !== 'limited'
            return (
              <div className="watch-coverage" key={source.part}>
                {entries?.length ? (
                  <details>
                    <summary>{source.message}</summary>
                    {entries.map((entry, i) => <Activity key={i} entry={entry} />)}
                  </details>
                ) : <span className={warning ? 'watch-alert' : ''}>{source.message}</span>}
              </div>
            )
          })}
        </dd></div>
        {/* During an interruption the sentence above already names this instant in the installation's zone. */}
        {!partial && !w.lastSuccessfulCheckMessage ? <div><dt>Last successful check</dt><dd>{checkTime(w.lastSuccessfulCheck)}</dd></div> : null}
      </dl>

      <div className="clr-tabs">
        <button type="button" aria-pressed={tab === 'history'} className="clr-tab" onClick={() => setTab('history')}>History</button>
        <button type="button" aria-pressed={tab === 'details'} className="clr-tab" onClick={() => setTab('details')}>Details</button>
      </div>
      {tab === 'history' ? (
        <>
          <ol className="watch-history">
            {historyRows(w).map((r) => (
              <li key={r.key}>
                <div className="watch-history-what">
                  {r.what}
                  {active && r.unread !== undefined ? <button className="btn-ghost btn-sm" type="button" disabled={busy} onClick={() => void act('read', r.unread)}>Mark as read</button> : null}
                </div>
                <span className="watch-muted">{r.send}</span>
                <span className="watch-muted">{r.when}</span>
              </li>
            ))}
          </ol>
          {w.backgroundActivity.length ? (
            <div className="watch-background">
              {w.backgroundActivity.map((entry, i) => <Activity key={i} entry={entry} />)}
            </div>
          ) : null}
        </>
      ) : (
        <dl className="watch-facts">
          <div><dt>Company or organisation</dt><dd data-anon="company">{ctx.ownerName(account)}</dd></div>
          {w.owners.length ? <div><dt>Owner</dt><dd data-anon="owner">{w.owners.join(', ')}</dd></div> : null}
          {w.notifications.delivering && w.notifications.address ? <div><dt>Notifications</dt><dd data-anon="email">Email · {w.notifications.address}</dd></div> : null}
        </dl>
      )}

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
          <button type="button" className="btn-ghost btn-sm" onClick={() => setStopping(true)}>Stop watching</button>
        )
      ) : null}
    </section>
  )
}
