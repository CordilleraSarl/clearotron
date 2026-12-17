// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WATCHED FILINGS ON HOME: a short preview between the clearances in flight and the ones recently finished, so both
// stay on a laptop's first screen. It follows Home's one company filter, names the company on each line, and is not
// drawn at all for a person with no watches or on an installation where watching is off.
//
// At most three filings with an unread change, newest found first, in the order and with the event the Watch list
// shows. A filing whose check is interrupted or whose notice could not be confirmed stays in view on its own line even
// when nothing on it is unread, and a changed filing with the same trouble says both. A quiet day is the one band
// line. An empty list here never says that checks succeeded. A line opens that filing in its own company's watch
// list; its number is the office's record. Nothing here marks anything read.
import { api } from '../contract/api.ts'
import type { SummaryRow } from '../contract/watch.ts'
import { runKey } from '../contract/genericKey.ts'
import { useLoad } from '../state/useApi.ts'
import type { ShellContext } from '../shell/AppShell.tsx'
import { WatchLine } from '../components/WatchLine.tsx'

/** How many filings with news Home previews; the Watch list has the rest. */
export const HOME_PREVIEW = 3

const troubled = (r: SummaryRow) => r.interrupted || r.sendFailed || r.sendUnconfirmed

export function HomeWatched({ ctx }: { readonly ctx: ShellContext }) {
  const { result } = useLoad(() => api.watchSummary(), [])
  const summary = result?.kind === 'ok' ? result.value : null
  if (!summary?.watching || summary.active === 0) return null
  const rows = summary.rows.filter((r) => ctx.owner === null || runKey(r) === ctx.owner)
  const changed = rows.filter((r) => r.unread > 0)
  const preview = changed.slice(0, HOME_PREVIEW)
  // Trouble on a changed filing already in the preview is said on its line; any other stays in view on its own.
  const trouble = rows.filter((r) => troubled(r) && !preview.includes(r))
  const shown = [...preview, ...trouble.slice(0, HOME_PREVIEW)]
  const interrupted = rows.filter((r) => r.interrupted).length
  const open = (r: SummaryRow) => { ctx.setOwner(runKey(r)); ctx.go(`/portal/watch/${encodeURIComponent(r.id)}`) }
  return (
    <>
      <div className="home2-done-band">
        <span className="home2-band-label">Watched filings</span>
        <span className="home2-band-count">{changed.length} unread · {interrupted} interrupted</span>
        <span className="home2-band-rule" />
        <button type="button" className="btn-ghost btn-sm" onClick={() => ctx.go('/portal/watch')}>Watch list</button>
      </div>
      {shown.length ? (
        <ul className="watch-rows watch-home-rows">
          {shown.map((r) => (
            <li key={`${runKey(r)}:${r.id}`} className="watch-row">
              <WatchLine row={r} company={ctx.ownerName(runKey(r))} onOpen={() => open(r)} />
            </li>
          ))}
        </ul>
      ) : null}
    </>
  )
}
