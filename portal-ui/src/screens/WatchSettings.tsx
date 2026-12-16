// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WATCHING IN INSTALLATION SETTINGS: each office's source and how it stands, and where notifications stand, in the
// design's words. Only the delivery service can confirm a test. Refresh the settings while it is outstanding.
import { useRef, useState } from 'react'
import { api } from '../contract/api.ts'
import type { SourceSetting } from '../contract/watch.ts'
import { useLoad, usePoll } from '../state/useApi.ts'

const OFFICE = { US: 'United States', EU: 'European Union' } as const
const sourceCell = (s: SourceSetting) => (s.off || !s.label ? 'Off' : `${s.label} · ${s.every === 'daily' ? 'Daily' : 'Hourly'}`)
const stateWords = (s: SourceSetting): string | null => (s.off || s.state === 'not-set-up' ? 'Not set up'
  : s.state === 'untested' ? 'Untested' : s.state === 'connected' ? 'Connected'
    : s.interrupted === 1 ? '1 filing interrupted' : s.interrupted > 1 ? `${s.interrupted} filings interrupted` : null)

export function WatchSettings({ owner }: { readonly owner: string | null }) {
  const [sending, setSending] = useState(false)
  const { result, reload, loading } = useLoad(() => api.watchSettings(), [])
  // Two activations may arrive before React disables the button. Allow one request per settings answer.
  const submitted = useRef<typeof result>(null)
  const v = result?.kind === 'ok' ? result.value : null
  const pending = v?.watching && v.delivery === 'pending'
  const retry = result?.kind === 'rateLimited' || result?.kind === 'upstream'
  usePoll(() => {
    if (!loading && (pending || retry)) reload()
  }, { active: Boolean(pending), rateLimited: result?.kind === 'rateLimited' })
  if (!v?.watching) return null
  const send = async () => {
    if (sending || loading || !v.testAction || submitted.current === result) return
    submitted.current = result
    setSending(true)
    // Even a busy response may mean another administrator has already requested the test.
    try { await api.watchDeliveryTest(owner) } finally { setSending(false); reload() }
  }
  const delivery = v.delivery
  return (
    <>
      <div className="cfg-group watch-settings">
        <h2 className="eyebrow cfg-group-head">Watch sources</h2>
        <div className="cfg-rows">
          {v.sources.map((s) => {
            const words = stateWords(s)
            const tone = s.state === 'connected' && !s.off ? '' : s.state === 'interrupted' ? ' bad' : ' off'
            return (
              <div className="cfg-row" key={s.office}>
                <div className="cfg-line">
                  <span className={`cfg-dot${tone}`} />
                  <span className="cfg-name">{OFFICE[s.office]}</span>
                  <span className="cfg-val">{sourceCell(s)}</span>
                  {words ? <span className={`cfg-state${tone}`}>{words}</span> : null}
                </div>
              </div>
            )
          })}
        </div>
        <p className="cfg-note">Change sources and keys in terminal setup.</p>
      </div>
      <div className="cfg-group watch-settings">
        <h2 className="eyebrow cfg-group-head">Notifications</h2>
        <div className="cfg-rows">
          <div className="cfg-row">
            <div className="cfg-line" role="status" aria-atomic="true">
              <span className={`cfg-dot${delivery === 'verified' ? '' : delivery === 'unverified' ? ' bad' : ' off'}`} />
              <span className="cfg-name">{delivery === 'verified' ? 'Email notifications' : 'Set up notifications'}</span>
              {delivery === 'verified' && v.address ? <span className="cfg-val" data-anon="email">{`Email · ${v.address}`}</span> : null}
              {pending ? <span className="cfg-state">Waiting for confirmation</span>
                : delivery === 'verified' ? <span className="cfg-state">Verified</span>
                : delivery === 'unverified' ? <span className="cfg-state bad">Email delivery unverified</span>
                  : delivery === 'off' ? <span className="cfg-state off">Email notifications are off</span> : null}
            </div>
            {pending && v.testTo ? (
              <p className="cfg-note">The test went to <span data-anon="email">{v.testTo}</span>. This page shows the result when the delivery service confirms it.</p>
            ) : null}
            {delivery === 'off' ? (
              <>
                <p className="cfg-note">Changes appear in your watch list. Connect a service to send messages in the background.</p>
                <ol className="cfg-note watch-steps">
                  <li><b>Connect the service</b> Give your agent access to the Clearotron outbox through the operations MCP connection for the companies it serves.</li>
                  <li><b>Set up sending</b> Connect the mailbox and verify the recipient for each user.</li>
                  <li><b>Keep delivery running</b> Collect notices in the background and confirm each successful send.</li>
                </ol>
              </>
            ) : null}
            {delivery === 'unverified' ? (
              <div className="cfg-act">
                <p className="cfg-note"><b>Check delivery</b></p>
                <p className="cfg-note">Verify the address, mailbox and sending permissions, then try again.</p>
              </div>
            ) : null}
            {v.testAction ? (
              <div className="cfg-act">
                <button type="button" className="btn-secondary btn-sm" disabled={sending || loading} onClick={() => void send()}>{v.testAction}</button>
              </div>
            ) : null}
          </div>
        </div>
        <p className="cfg-note">One delivery service for clearances and watches.</p>
      </div>
    </>
  )
}
