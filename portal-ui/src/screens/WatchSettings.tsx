// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WATCHING IN INSTALLATION SETTINGS: each office's source and how it stands, and where notifications stand, in the
// design's words. Sources and keys change in terminal setup, which the screen says; nothing here sets one. A test that
// did not arrive is repeated from here. Where the design has no words yet (the first test's button, a test still
// waiting, more than one interrupted filing) the screen shows the values and no sentence, and offers no action.
import { useState } from 'react'
import { api } from '../contract/api.ts'
import type { SourceSetting } from '../contract/watch.ts'
import { useLoad } from '../state/useApi.ts'

const OFFICE = { US: 'United States', EU: 'European Union' } as const
const sourceCell = (s: SourceSetting) => (s.off || !s.label ? 'Off' : `${s.label} · ${s.every === 'daily' ? 'Daily' : 'Hourly'}`)
const stateWords = (s: SourceSetting): string | null => (s.off || s.state === 'not-set-up' ? 'Not set up'
  : s.state === 'untested' ? 'Untested' : s.state === 'connected' ? 'Connected' : s.interrupted === 1 ? '1 filing interrupted' : null)

export function WatchSettings({ owner }: { readonly owner: string | null }) {
  const [visit, setVisit] = useState(0)
  const [sending, setSending] = useState(false)
  const { result } = useLoad(() => api.watchSettings(), [visit])
  const v = result?.kind === 'ok' ? result.value : null
  if (!v?.watching) return null
  const repeat = async () => {
    setSending(true)
    try { await api.watchDeliveryTest(owner) } finally { setSending(false); setVisit((n) => n + 1) }
  }
  const delivery = v.delivery
  return (
    <>
      <div className="cfg-group">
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
      <div className="cfg-group">
        <h2 className="eyebrow cfg-group-head">Notifications</h2>
        <div className="cfg-rows">
          <div className="cfg-row">
            <div className="cfg-line">
              <span className={`cfg-dot${delivery === 'verified' ? '' : delivery === 'unverified' ? ' bad' : ' off'}`} />
              <span className="cfg-name">{delivery === 'verified' ? 'Email notifications' : 'Set up notifications'}</span>
              {delivery === 'verified' && v.address ? <span className="cfg-val" data-anon="email">{`Email · ${v.address}`}</span> : null}
              {delivery === 'verified' ? <span className="cfg-state">Verified</span>
                : delivery === 'unverified' ? <span className="cfg-state bad">Email delivery unverified</span>
                  : delivery === 'off' ? <span className="cfg-state off">Email notifications are off</span> : null}
            </div>
            {delivery === 'off' ? <p className="cfg-note">Changes appear in your watch list. Connect a service to send messages in the background.</p> : null}
            {delivery === 'unverified' ? (
              <div className="cfg-act">
                <p className="cfg-note"><b>Check delivery</b></p>
                <p className="cfg-note">Verify the address, mailbox and sending permissions, then try again.</p>
                <button type="button" className="btn-secondary btn-sm" disabled={sending} onClick={() => { void repeat() }}>Repeat test</button>
              </div>
            ) : null}
          </div>
        </div>
        <p className="cfg-note">One delivery service for clearances and watches.</p>
      </div>
    </>
  )
}
