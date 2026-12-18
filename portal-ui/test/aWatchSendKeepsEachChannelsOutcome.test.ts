// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// A notice's send result carries each channel the delivery agent reported on, read closed: a channel without a name or
// with an unknown outcome is no channel result, and an older answer without channels reads as none.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { decodeWatchDetail, emailIn } from '../src/contract/watch.ts'

const detail = (send: unknown) => decodeWatchDetail({ watch: { id: 'w1', office: 'EU', number: '099999901', state: 'active',
  history: [{ seq: 1, kind: 'change', at: '2026-12-15T11:00:00Z', to: { text: 'Opposition pending' }, send }] } })

test('each channel keeps its own outcome, and only a named channel with a known outcome is kept', () => {
  const w = detail({ state: 'sent', via: 'chat', at: '2026-12-15T11:05:00Z', channels: [
    { via: 'email', state: 'failed', at: '2026-12-15T11:04:00Z' }, { via: 'chat', state: 'sent', at: '2026-12-15T11:05:00Z' },
    { via: '', state: 'sent' }, { via: 'pager', state: 'delivered-maybe' }, 'not-a-channel'] })
  assert.deepEqual(w?.history[0]?.send?.channels.map((c) => [c.via, c.state]), [['email', 'failed'], ['chat', 'sent']])
})

test('an answer from before channels were kept reads as no channel results', () => {
  assert.deepEqual(detail({ state: 'sent', via: 'email', at: '2026-12-15T11:05:00Z' })?.history[0]?.send?.channels, [])
})

const send = (state: string, via: string | null, channels?: { via: string, state: string }[]) => detail({ state, via, channels })?.history[0]?.send ?? null

test('a pending, failed or unconfirmed send reads the same whichever channel the agent used; a confirmed send reads Email sent or Sent, never the channel name', () => {
  const list = readFileSync(new URL('../src/screens/WatchList.tsx', import.meta.url), 'utf8')
  const words = list.slice(list.indexOf('function sendWords'), list.indexOf('\n}\n', list.indexOf('function sendWords')))
  assert.match(words, /if \(s\.state === 'failed'\) return 'Send failed'/)
  assert.match(words, /if \(s\.state === 'uncertain'\) return 'Send not confirmed'/)
  assert.match(words, /if \(s\.state === 'sent'\) return emailIn\(s, 'sent'\) \? 'Email sent' : 'Sent'/)
  assert.doesNotMatch(words, /s\.via\b|\.channels/, 'the line never shows a channel name the agent reported')
  assert.match(list, /const failedEmail = latestChange\?\.send\?\.state === 'failed' && emailIn\(latestChange\.send, 'failed'\)/)
  assert.match(list, /const failedOther = latestChange\?\.send\?\.state === 'failed' && !failedEmail/)
  assert.match(list, /\{failedEmail \? <p className="watch-alert" role="status">The email failed\. The change is saved and delivery is still pending\.<\/p> : null\}/)
  assert.match(list, /\{failedOther \? <p className="watch-alert" role="status">The send failed\. The change is saved and delivery is still pending\.<\/p> : null\}/)
})

test('the email words follow the channels, never the order they were reported in', () => {
  // The chat message went first and the email second: the email was sent.
  const both = send('sent', 'chat', [{ via: 'chat', state: 'sent' }, { via: 'email', state: 'sent' }])
  assert.ok(both && emailIn(both, 'sent'))
  const chatOnly = send('sent', 'chat', [{ via: 'chat', state: 'sent' }])
  assert.ok(chatOnly && !emailIn(chatOnly, 'sent'), 'a confirmed chat message is not an email: it reads Sent')
  const earlier = send('sent', 'email')
  assert.ok(earlier && emailIn(earlier, 'sent'), 'an earlier answer without channels reads as before')
  // The chat send is unconfirmed and the email failed: the email is not what is unconfirmed.
  const mixed = send('uncertain', 'email', [{ via: 'chat', state: 'uncertain' }, { via: 'email', state: 'failed' }])
  assert.ok(mixed && !emailIn(mixed, 'uncertain') && emailIn(mixed, 'failed'))
  const reversed = send('uncertain', 'chat', [{ via: 'email', state: 'uncertain' }, { via: 'chat', state: 'failed' }])
  assert.ok(reversed && emailIn(reversed, 'uncertain'))
})
