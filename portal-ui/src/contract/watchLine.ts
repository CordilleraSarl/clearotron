// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// THE WORDS OF ONE WATCHED FILING'S LINE, pure, for Home and the Watch list alike: what happened, when, and each
// standing fact. WatchLine.tsx draws them.
import { officeWords, shortStatus, type WatchActivity, type WatchDetail, type WatchEvent, type WatchHeadline, type WatchRow } from './watch.ts'

/** An office's date is a calendar day, so it is shown as that day wherever the reader is. */
export const officeDay = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso)) : null)

/** The day this installation first saw something, in the reader's own zone. */
export const seenDay = (iso: string | null) => (iso && Number.isFinite(Date.parse(iso)) ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)) : null)

/** The office's list an entry came from, in the words its notices already use; the office history has none. */
const PART_WORD: Readonly<Record<string, string>> = { 'us-board': 'Board', 'us-documents': 'Document' }

/** How many kinds of entry the line names before it counts the rest. */
const NAMED = 3

// WHAT KIND OF ENTRY, for the line only: a batch of four amendments and a letter of protest reads as one amendment,
// the protest, and a count, rather than the first three amendments with the protest behind "2 more". Only entries
// that repeat one kind of paperwork are grouped: amendments, changes of correspondence or representative, and fees.
// Every other entry is its own kind by its own words, so a request is never folded into its grant, nor an approval
// for publication into the publication. A kind says nothing about what an entry means or what anyone should do: every
// entry stays, with its date, when the filing is opened.
const KINDS: readonly RegExp[] = [/amendment/i, /correspondence|change of address|attorney|representative/i, /\bfees?\b/i]
const kindOf = (x: WatchActivity, words: string) => {
  const i = KINDS.findIndex((k) => k.test(words))
  return `${x.part ?? ''}:${i >= 0 ? i : words.toLowerCase()}`
}

/** One entry, short: its list where that is not the office history, then the office's own words for it. */
export function entryWords(x: WatchActivity): string | null {
  const words = x.text ? officeWords(x.text) : x.code
  return [x.part ? PART_WORD[x.part] : null, words].filter(Boolean).join(' · ') || null
}

/** One thing the line names, with the office's date for it. */
export type Named = { readonly words: string; readonly date: string | null }

/**
 * What happened, short: the new status for a change; for activity, the newest entry of each kind in the batch, up to
 * three kinds, newest first, each with its own office date, and a count of every entry not named.
 */
export function headlineWords(e: WatchHeadline): { readonly named: readonly Named[]; readonly more: number } {
  if (e.kind === 'change') {
    const words = shortStatus(e.to)
    return { named: words ? [{ words, date: e.date }] : [], more: 0 }
  }
  const named = new Map<string, Named>()
  for (const x of e.entries) {
    const words = entryWords(x)
    if (!words) continue
    const kind = kindOf(x, words)
    if (!named.has(kind)) named.set(kind, { words, date: x.date })
  }
  const shown = [...named.values()].slice(0, NAMED)
  return { named: shown, more: Math.max(0, e.entries.length - shown.length) }
}

/** Whether every thing the line names happened on one office day, so the day is said once, beneath them. */
export const oneDay = (named: readonly Named[]) => named.every((n) => n.date === named[0]?.date)

/**
 * The line beneath what happened: the one office day when everything named shares it, then, for a batch the office
 * dated before it arrived, the one day the batch was first seen here. With different days, each named entry carries
 * its own beside it, and this line has only the day first seen.
 */
export function whenWords(e: WatchHeadline): string | null {
  const { named } = headlineWords(e)
  const late = e.kind === 'activity' && e.entries.some((x) => x.late)
  const seen = late ? seenDay(e.detectedAt) : null
  const day = oneDay(named) ? officeDay(named[0]?.date ?? e.date) : null
  return [day, seen ? `first seen ${seen}` : null].filter(Boolean).join(' · ') || null
}

/** Each standing fact about the filing, in words, side by side; failures are marked to read louder than Unread. */
export function cuesOf(row: WatchRow): readonly { readonly words: string; readonly failure: boolean }[] {
  if (row.state === 'stopped') return [{ words: 'Stopped', failure: false }]
  return [row.unread > 0 ? { words: 'Unread', failure: false } : null, row.interrupted ? { words: 'Check interrupted', failure: true } : null,
    row.sendFailed ? { words: 'Send failed', failure: true } : null, row.sendUnconfirmed ? { words: 'Send not confirmed', failure: true } : null]
    .filter((c): c is { words: string; failure: boolean } => c !== null)
}

/**
 * The unread events a filing's panel shows as news, newest first, and exactly the events its Mark as read marks: a
 * change found after the panel opened is not among them.
 */
export const newsOf = (w: WatchDetail): readonly WatchEvent[] =>
  [...w.history].reverse().filter((e) => (e.kind === 'change' || e.kind === 'activity') && w.unread.includes(e.seq))

/**
 * The entries of an unread office batch that are news: all but those proven to repeat an entry already held. An
 * entry that is not marked, or not proven, stays news; every entry stays in the History.
 */
export const newEntries = (e: WatchEvent): readonly WatchActivity[] => e.entries.filter((x) => !x.repeat)

/** The day a batch's news was first seen here, said only when one of its new entries carries an earlier office date. */
export const newsFirstSeen = (e: WatchEvent): string | null => (newEntries(e).some((x) => x.late) ? seenDay(e.at) : null)
