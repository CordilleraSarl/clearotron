// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// FILINGS IN THIS REPORT: THE US AND EU FILINGS A DELIVERED REPORT CITES, EACH WITH THE READER'S OWN WATCH ON IT.
//
// Drawn from the list publish saved beside the report and from nothing else. Every sentence is the approved watching
// design's, character for character, with the filing's own values put in. Nothing at all is drawn where the reader may
// not watch the report's filings, watching is off, the report has no list or the document in view cites none: a
// report published before the list opens as delivered, with no new sentence. Watch opens the same Add step as the
// Watch list, filled in with the office and the saved number. A row without a usable number explains why.
import { useState } from 'react'
import { api } from '../contract/api.ts'
import type { ReportFiling } from '../contract/watch.ts'
import { useLoad } from '../state/useApi.ts'
import type { ShellContext } from '../shell/AppShell.tsx'
import { AddWatch } from '../screens/WatchList.tsx'

const reportDay = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso))

export function ReportFilings({ runId, document, ctx }: { readonly runId: string; readonly document: string | null; readonly ctx: ShellContext }) {
  const { result, reload } = useLoad(() => api.watchReportFilings(runId), [runId])
  const [adding, setAdding] = useState<ReportFiling | null>(null)
  if (!result || result.kind !== 'ok' || !result.value.watching) return null
  const { account, statusesAt, filings } = result.value
  const rows = filings.filter((f) => f.document === document)
  if (!account || !rows.length) return null
  const openWatch = (id: string) => { ctx.setOwner(account); ctx.go(`/portal/watch/${encodeURIComponent(id)}`) }
  return (
    <section className="notice report-filings" style={{ marginTop: 20 }}>
      <h2 className="watch-empty-head">Filings in this report</h2>
      {statusesAt ? <p className="report-filings-at">{`Statuses at ${reportDay(statusesAt)}. Open a watch to see the current record.`}</p> : null}
      {adding && adding.number ? (
        <AddWatch key={`${account}:${adding.office}:${adding.number}`} account={account} ctx={ctx} usActivity={result.value.usActivity === true} initial={{ office: adding.office, number: adding.number }} onView={openWatch}
          onCancel={() => setAdding(null)} onDone={() => { setAdding(null); reload() }} />
      ) : null}
      <ul className="report-filings-list">
        {rows.map((f, i) => (
          <li key={`${f.office}:${f.applicationNumber ?? f.registrationNumber ?? i}`} className="report-filing">
            <span className="watch-row-body">
              {f.mark ? <span className="watch-mark" data-anon="mark">{f.mark}</span> : null}
              <span className="report-filing-line">
                <span data-anon="number">{f.office} {f.applicationNumber ?? f.registrationNumber ?? ''}</span>
                {f.owner ? <> · <span data-anon="owner">{f.owner}</span></> : null}
              </span>
              {f.status ? <span className="report-filing-status">{f.status}</span> : null}
              {!f.number ? <span className="report-filing-status">{f.applicationNumber
                ? 'Enter the application number as the office shows it: 8 digits for the US, up to 9 for the EU.'
                : 'No application number in the saved record.'}</span> : null}
            </span>
            {f.watch ? (
              <button type="button" className="btn-ghost btn-sm" onClick={() => openWatch(f.watch!.id)}>{f.watch.state === 'active' ? 'View watch' : 'Stopped'}</button>
            ) : f.number ? (
              <button type="button" className="btn-primary btn-sm" onClick={() => setAdding(f)}>Watch</button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
