// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// ONE WATCHED FILING ON ONE LINE, THE SAME ON HOME AND THE WATCH LIST.
//
// A reader tells same-name filings apart by office, number and owner, so all three are always on the line. The mark
// opens the filing; the number beside it is the office's own record, a separate link, so following it never opens or
// reads anything here. An unread filing leads with the event the server chose for it, in the strongest type, with
// the office's own date. A filing with nothing unread carries its short current status in regular type. Unread, an
// interrupted check and a delivery problem are each said in words, side by side: none hides another, and none is
// carried by colour alone. Nothing here marks anything read.
import type { Ref } from 'react'
import { shortStatus, statusWords, type OfficeLink, type WatchHeadline, type WatchRow } from '../contract/watch.ts'

/** An office's date is a calendar day, so it is shown as that day wherever the reader is. */
export const officeDay = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso)) : null)

/** The office's list an entry came from, in the words its notices already use; the office history has none. */
const PART_WORD: Readonly<Record<string, string>> = { 'us-board': 'Board', 'us-documents': 'Document' }

/** What happened, short: the new status for a change, the newest entry of a batch for activity. */
export function headlineWords(e: WatchHeadline): string | null {
  if (e.kind === 'change') return shortStatus(e.to)
  const x = e.entry
  if (!x) return null
  const words = statusWords({ text: x.text, code: x.code, date: null })
  return [x.part ? PART_WORD[x.part] : null, words].filter(Boolean).join(' · ') || null
}

/** Each standing fact about the filing, in words, side by side. */
export function cuesOf(row: WatchRow): readonly string[] {
  if (row.state === 'stopped') return ['Stopped']
  return [row.unread > 0 ? 'Unread' : null, row.interrupted ? 'Check interrupted' : null,
    row.sendFailed ? 'Send failed' : null, row.sendUnconfirmed ? 'Send not confirmed' : null].filter((c): c is string => c !== null)
}

/** The office and number, linked to the office's own record when the server gave an https address for it. */
export function FilingNumber({ office, number, link }: { readonly office: string; readonly number: string; readonly link: OfficeLink | null }) {
  const text = `${office} ${number}`
  return link
    ? <a className="watch-number" href={link.href} target="_blank" rel="noopener noreferrer" data-anon="number">{text}</a>
    : <span className="watch-number" data-anon="number">{text}</span>
}

export function WatchLine({ row, company, open, panelId, onOpen, openRef }: {
  readonly row: WatchRow
  /** Home names the company on each line, because it shows every company the person may watch in. */
  readonly company?: string
  /** On the Watch list the line expands in place; on Home it goes to the filing. */
  readonly open?: boolean
  readonly panelId?: string
  readonly onOpen: () => void
  readonly openRef?: Ref<HTMLButtonElement>
}) {
  const e = row.event
  const news = e && !e.read && row.unread > 0 ? e : null
  const words = news ? headlineWords(news) : shortStatus(row.status)
  const day = news ? news.date : row.status?.date ?? null
  return (
    <div className="watch-line" onClick={(ev) => { if (!(ev.target as Element).closest('a, button')) onOpen() }}>
      <div className="watch-id">
        <button type="button" className="watch-open" ref={openRef} onClick={onOpen}
          aria-expanded={open === undefined ? undefined : open} aria-controls={open ? panelId : undefined}>
          <span className="watch-mark" data-anon="mark">{row.mark ?? `${row.office} ${row.number}`}</span>
        </button>
        <span className="watch-where">
          {company ? <span data-anon="company">{company}</span> : null}
          <FilingNumber office={row.office} number={row.number} link={row.officeRecord} />
        </span>
      </div>
      <span className="watch-owner" data-anon="owner">{row.owners.join(', ')}</span>
      <span className="watch-what" data-news={news ? 'true' : undefined}>
        {words ? (news ? <strong className="watch-short">{words}</strong> : <span className="watch-short">{words}</span>) : null}
        {news && news.more ? <span className="watch-more">{news.more} more</span> : null}
        {day ? <time dateTime={day}>{officeDay(day)}</time> : null}
      </span>
      <span className="watch-cues">{cuesOf(row).map((c) => <span key={c} className="watch-flag">{c}</span>)}</span>
    </div>
  )
}
