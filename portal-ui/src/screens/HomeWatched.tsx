// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WATCHED FILINGS ON HOME: a bounded preview between the clearances in flight and the ones recently finished, so the
// latest finished report stays on a laptop's first screen on a busy day too. It follows the rail's company selector,
// names the company on each line, and is not drawn at all for a person with no watches or on an installation where
// watching is off.
//
// The band carries the counts, each a way into the Watch list: unread filings, interrupted checks, and notices whose
// send failed or was not confirmed, each counted on its own so a failure never hides inside another count. Below it,
// at most three filings with an unread change, newest found first, in the order and with the event the Watch list
// shows; a changed filing with a failure says both. A quiet day is the band alone. A count of nothing is never read
// as a successful check. Nothing here marks anything read.
import { useEffect } from 'react'
import { api } from '../contract/api.ts'
import type { SummaryRow, WatchFilter } from '../contract/watch.ts'
import { watchPath } from '../contract/watch.ts'
import { runKey } from '../contract/genericKey.ts'
import { useLoad } from '../state/useApi.ts'
import type { ShellContext } from '../shell/AppShell.tsx'
import { WatchLine } from '../components/WatchLine.tsx'

/** How many filings with news Home previews; the Watch list has the rest. */
export const HOME_PREVIEW = 3

// Home's own history entry remembers the company selection Home was left with, so Back from a filing Home opened, in
// whatever company that filing is, returns to Home as it was, All companies included.
const HOME_OWNER = 'homeOwner'

export function HomeWatched({ ctx, preview = HOME_PREVIEW }: {
  readonly ctx: ShellContext
  /** Lines this Home has room for: fewer while several clearances are in flight, so recent reports stay in view. */
  readonly preview?: number
}) {
  const { result } = useLoad(() => api.watchSummary(), [])
  useEffect(() => {
    const state: unknown = window.history.state
    if (state && typeof state === 'object' && HOME_OWNER in state) {
      const { [HOME_OWNER]: owner, ...rest } = state as Record<string, unknown>
      // Used once: a later visit to this entry finds Home as the reader then left it.
      window.history.replaceState(Object.keys(rest).length ? rest : null, '')
      if ((owner === null || typeof owner === 'string') && owner !== ctx.owner) ctx.setOwner(owner)
    }
  }, [])
  /** Select the filing's company for the Watch list, remembering on this entry what Home had selected. */
  const enter = (key: string) => {
    window.history.replaceState({ ...(window.history.state ?? {}), [HOME_OWNER]: ctx.owner }, '')
    ctx.setOwner(key)
  }
  const summary = result?.kind === 'ok' ? result.value : null
  if (!summary?.watching || summary.active === 0) return null
  const rows = summary.rows.filter((r) => ctx.owner === null || runKey(r) === ctx.owner)
  const changed = rows.filter((r) => r.unread > 0)
  // A count is a way in only where it names one company's list: with every company in view, the list to open is the
  // company of the first filing it counts.
  const goTo = (filter: WatchFilter, of: readonly SummaryRow[]) => () => {
    const first = of[0]
    if (first && ctx.owner === null) enter(runKey(first))
    ctx.go(watchPath(null, filter))
  }
  const counts: readonly { readonly label: string; readonly of: readonly SummaryRow[]; readonly filter: WatchFilter; readonly failure: boolean }[] = [
    { label: 'Unread', of: changed, filter: 'unread', failure: false },
    { label: 'Interrupted', of: rows.filter((r) => r.interrupted), filter: 'interrupted', failure: true },
    { label: 'Send failed', of: rows.filter((r) => r.sendFailed), filter: 'all', failure: true },
    { label: 'Send not confirmed', of: rows.filter((r) => r.sendUnconfirmed), filter: 'all', failure: true },
  ]
  const open = (r: SummaryRow) => { enter(runKey(r)); ctx.go(`/portal/watch/${encodeURIComponent(r.id)}`) }
  return (
    <>
      <div className="home2-done-band watch-home-band">
        <span className="home2-band-label">Watched filings</span>
        {counts.filter((c) => c.label === 'Unread' || c.of.length > 0).map((c) => (
          <button key={c.label} type="button" className="watch-home-count" data-failure={c.failure ? 'true' : undefined} onClick={goTo(c.filter, c.of)}>
            {c.label} <span className="clr-tab-count">{c.of.length}</span>
          </button>
        ))}
        <span className="home2-band-rule" />
        <button type="button" className="btn-ghost btn-sm" onClick={() => ctx.go('/portal/watch')}>Watch list</button>
      </div>
      {changed.length ? (
        <ul className="watch-rows watch-home-rows">
          {changed.slice(0, preview).map((r) => (
            <li key={`${runKey(r)}:${r.id}`} className="watch-row">
              <WatchLine row={r} company={ctx.ownerName(runKey(r))} onOpen={() => open(r)} />
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}
