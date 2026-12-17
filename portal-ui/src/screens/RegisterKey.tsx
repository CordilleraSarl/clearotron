// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// Register key — an organisation's own key for Signa, Clarivate or Corsearch, added, replaced or removed.
//
// FOR A PERSON WITH MANAGE ON THE WHOLE ORGANISATION. The server answers anyone else as it answers a page that does not
// exist, and this screen then says what it says for any settings it could not load.
//
// THE KEY GOES ONE WAY. It is typed into a password field, sent once to be checked with its register, and never shown
// again: the server answers with the register and the date it was set, and nothing here can display a key because
// nothing it receives holds one. A refused key leaves the field as typed, so a mistyped character can be fixed; a saved
// one clears it.
//
// The words are design's draft in contract/registerKey.ts, where the approved set replaces them.
import { useState } from 'react'
import { api, isOk, saveFailureText } from '../contract/api.ts'
import { REGISTER_KEY_WORDS as W } from '../contract/registerKey.ts'
import type { RegisterKeyState } from '../contract/registerKey.ts'
import type { ShellContext } from '../shell/AppShell.tsx'
import { useLoad } from '../state/useApi.ts'
import { PageHeader } from '../components/PageHeader.tsx'

/** The organisation named in the address, as the New clearance line links here. */
const tenantFromAddress = (): string | null => {
  try { return new URLSearchParams(window.location.search).get('tenant') } catch { return null }
}

export function RegisterKey({ ctx }: { readonly ctx: ShellContext }) {
  const organisation = tenantFromAddress() ?? (ctx.me.genericOrgs.length === 1 ? ctx.me.genericOrgs[0] ?? null : null)
  const load = useLoad(() => (organisation ? api.registerKey(organisation) : Promise.resolve({ kind: 'notFound' as const })), [organisation])
  const [state, setState] = useState<RegisterKeyState | null>(null)
  const [register, setRegister] = useState<string>('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ readonly text: string; readonly ok: boolean } | null>(null)

  const shown = state ?? (load.result && isOk(load.result) ? load.result.value : null)
  const chosen = register || shown?.own?.register.id || shown?.choices[0]?.id || ''
  const labelOf = (id: string) => shown?.choices.find((c) => c.id === id)?.label ?? id

  const save = async () => {
    if (!organisation || !chosen || !key.trim()) return
    setBusy(true)
    setSaid(null)
    const r = await api.saveRegisterKey(organisation, chosen, key)
    setBusy(false)
    if (!isOk(r)) { setSaid({ text: saveFailureText(r, 'That could not be saved. Nothing was changed.'), ok: false }); return }
    if (r.value.outcome === 'saved' && r.value.state) {
      setState(r.value.state)
      setKey('')
      setSaid({ text: W.saved(r.value.state.register?.label ?? labelOf(chosen)), ok: true })
    } else if (r.value.outcome === 'refused') {
      setSaid({ text: W.refused(labelOf(chosen)), ok: false })
    } else {
      setSaid({ text: 'That could not be saved. Nothing was changed.', ok: false })
    }
  }

  const remove = async () => {
    if (!organisation) return
    setBusy(true)
    setSaid(null)
    const r = await api.removeRegisterKey(organisation)
    setBusy(false)
    if (!isOk(r)) { setSaid({ text: saveFailureText(r, 'That could not be saved. Nothing was changed.'), ok: false }); return }
    setState(r.value.state)
    setRegister('')
    if (r.value.outcome === 'removed') setSaid({ text: W.removed(r.value.state.register?.label ?? ''), ok: true })
  }

  return (
    <div className="screen">
      <div className="measure">
        <PageHeader title={W.heading} />
        {!shown ? (
          load.loading ? null : (
            <div className="empty" style={{ textAlign: 'left' }} role="alert">
              <p>The settings could not be loaded just now.</p>
            </div>
          )
        ) : (
          <section className="ctx-card">
            <p style={{ marginTop: 0 }}>{W.intro(shown.register?.label ?? '')}</p>
            <label className="profile-field">
              <span className="profile-field-label">{W.registerLabel}</span>
              <select className="ctx-input" value={chosen} onChange={(e) => setRegister(e.target.value)} disabled={busy}>
                {shown.choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </label>
            <label className="profile-field">
              <span className="profile-field-label">{W.keyLabel}</span>
              <input
                type="password"
                className="ctx-input"
                autoComplete="off"
                spellCheck={false}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                disabled={busy}
                style={{ fontFamily: 'var(--font-mono)' }}
              />
            </label>
            {said ? (
              <p role={said.ok ? 'status' : 'alert'} style={{ color: said.ok ? 'var(--text-strong)' : 'var(--tone-high)' }}>{said.text}</p>
            ) : null}
            <div className="row-foot" style={{ marginTop: 14 }}>
              <button type="button" className="btn-primary" disabled={busy || !key.trim() || !chosen} onClick={() => void save()}>
                {W.save}
              </button>
              {shown.own ? (
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => void remove()}>
                  {W.remove}
                </button>
              ) : null}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
