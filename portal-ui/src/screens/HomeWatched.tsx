// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WATCHED FILINGS ON HOME: the person's unread changes, interrupted checks and failed sends, across every company they
// may watch in, with the company named on each row. It follows the company filter as the rest of Home does, and it is
// not drawn at all for a person with no watches or on an installation where watching is off. A row opens that filing
// in its own company's watch list.
import { api } from '../contract/api.ts'
import { partialCoverage, statusWords, type SummaryRow } from '../contract/watch.ts'
import { runKey } from '../contract/genericKey.ts'
import { useLoad } from '../state/useApi.ts'
import type { ShellContext } from '../shell/AppShell.tsx'

const shortDay = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date(iso))
const checkTime = (iso: string | null) => (iso
  ? `${shortDay(iso)} · ${new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))}`
  : null)

// Each line is one value composed as the board writes it: "Vellunox · Published for opposition", then
// "Example Studio · US 00000031 · Last checked 14 Dec · 10:00".
const whatOf = (r: SummaryRow) => [r.mark ?? `${r.office} ${r.number}`, statusWords(r.status)].filter(Boolean).join(' · ')
const lineOf = (r: SummaryRow, company: string) => partialCoverage(r) ? `${company} · ${r.office} ${r.number}`
  : `${company} · ${r.office} ${r.number} · Last checked ${checkTime(r.lastSuccessfulCheck) ?? ''}`
const flagOf = (r: SummaryRow) => (r.unread > 0 ? 'Unread' : r.interrupted ? 'Check interrupted'
  : r.sendUnconfirmed ? 'Send not confirmed' : 'Send failed')

export function HomeWatched({ ctx }: { readonly ctx: ShellContext }) {
  const { result } = useLoad(() => api.watchSummary(), [])
  const summary = result?.kind === 'ok' ? result.value : null
  if (!summary?.watching || summary.active === 0) return null
  const rows = summary.rows.filter((r) => ctx.owner === null || runKey(r) === ctx.owner)
  const open = (r: SummaryRow) => { ctx.setOwner(runKey(r)); ctx.go(`/portal/watch/${encodeURIComponent(r.id)}`) }
  return (
    <>
      <div className="home2-done-band">
        <span className="home2-band-label">Watched filings</span>
        <span className="home2-band-rule" />
        <button type="button" className="btn-ghost btn-sm" onClick={() => ctx.go('/portal/watch')}>Watch list</button>
      </div>
      {rows.map((r) => (
        <button type="button" key={`${runKey(r)}:${r.id}`} className="home2-done watch-home-row" onClick={() => open(r)}>
          <span className="watch-home-what" data-anon="mark">{whatOf(r)}</span>
          <span className="watch-home-line" data-anon="company">{lineOf(r, ctx.ownerName(runKey(r)))}</span>
          <span className="chip">{flagOf(r)}</span>
        </button>
      ))}
    </>
  )
}
