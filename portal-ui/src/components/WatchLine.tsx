// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// ONE WATCHED FILING ON ONE LINE, THE SAME ON HOME AND THE WATCH LIST.
//
// A reader tells same-name filings apart by office, number and owner, so all three are always on the line. The mark
// and the summary of what happened both open the filing; the number beside the mark is the office's own record, a
// separate link, so following it never opens or reads anything here. An unread filing leads with the event the
// server chose for it, in the strongest type: a new status, or the entries of an office batch side by side, so an
// entry of one kind is never hidden behind another. Its office date sits on its own line beneath, with the day it
// was first seen here when the office dated it earlier than it arrived. A filing with nothing unread carries its
// short current status in regular type. Unread, an interrupted check and a delivery problem are each said in words:
// none hides another, none is carried by colour alone, and a failure reads louder than Unread. Nothing here marks
// anything read.
import type { Ref } from 'react'
import { shortStatus, type OfficeLink, type WatchRow } from '../contract/watch.ts'
import { cuesOf, headlineWords, officeDay, oneDay, whenWords } from '../contract/watchLine.ts'

export { officeDay, seenDay } from '../contract/watchLine.ts'
import { Icon } from './Icon.tsx'

/** The office and number, linked to the office's own record when the server gave an https address for it. */
export function FilingNumber({ office, number, link }: { readonly office: string; readonly number: string; readonly link: OfficeLink | null }) {
  const text = `${office} ${number}`
  return link
    ? <a className="watch-number" href={link.href} target="_blank" rel="noopener noreferrer" data-anon="mark">{text}</a>
    : <span className="watch-number" data-anon="mark">{text}</span>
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
  const e = row.headline
  const news = e && !e.read && row.unread > 0 ? e : null
  const quiet = shortStatus(row.status)
  const head = news ? headlineWords(news) : { named: quiet ? [{ words: quiet, date: row.status?.date ?? null }] : [], more: 0 }
  const shared = oneDay(head.named)
  const when = news ? whenWords(news) : officeDay(row.status?.date ?? null)
  const expands = open !== undefined
  return (
    <div className="watch-line" data-open={open ? 'true' : undefined}>
      <div className="watch-id">
        <button type="button" className="watch-open" ref={openRef} onClick={onOpen} id={`watch-open-${row.id}`}
          aria-expanded={expands ? open : undefined} aria-controls={open ? panelId : undefined}>
          {expands ? <span className="watch-chevron" aria-hidden="true"><Icon name="chevron-right" size={15} /></span> : null}
          <span className="watch-mark" data-anon="mark">{row.mark ?? `${row.office} ${row.number}`}</span>
        </button>
        <span className="watch-where">
          {company ? <span data-anon="mark">{company}</span> : null}
          <FilingNumber office={row.office} number={row.number} link={row.officeRecord} />
        </span>
      </div>
      <span className="watch-owner" data-anon="mark">{row.owners.join(', ')}</span>
      {/* The summary opens the filing too, for a pointer or a finger; the mark is its keyboard control. */}
      <button type="button" className="watch-what" tabIndex={-1} onClick={onOpen} data-news={news ? 'true' : undefined}
        aria-expanded={expands ? open : undefined} aria-controls={open ? panelId : undefined}>
        <span className="watch-summary">
          <span className="watch-short" data-anon="mark">
            {head.named.map((n, i) => (
              <span key={i} className="watch-named">
                {i ? ' · ' : null}{n.words}
                {/* Each entry its own office day, where the days differ; one shared day is said once, beneath. */}
                {!shared && n.date ? <time className="watch-named-day" dateTime={n.date}> {officeDay(n.date)}</time> : null}
              </span>
            ))}
          </span>
        </span>
        {/* The count of entries not named, then the day, on one line beneath, so a batch keeps the line's height. */}
        {head.more || when ? (
          <span className="watch-when">
            {head.more ? <span className="watch-more">{head.more} more</span> : null}
            {head.more && when ? ' · ' : null}
            {when}
          </span>
        ) : null}
      </button>
      <span className="watch-cues">
        {cuesOf(row).map((c) => <span key={c.words} className="watch-flag" data-failure={c.failure ? 'true' : undefined}>{c.words}</span>)}
      </span>
    </div>
  )
}
