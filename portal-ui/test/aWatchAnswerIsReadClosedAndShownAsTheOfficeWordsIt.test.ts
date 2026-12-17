// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// A watch answer is read closed, and a status is shown as the office words it.
//
// A count the server did not send is 0, a send result in a state this screen does not know is none at all, and an
// office record that is not an https address is no link. A status keeps the office's own wording, in sentence case
// when it is written in capitals; a status with no wording is shown as its code and never turned into words here.
// Every filing here is invented.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeWatchList, decodeWatchDetail, decodeFound, decodeStarted, decodeSummary, decodeWatchSettings, statusWords, tileLetter } from '../src/contract/watch.ts'

test('a list the server sent with watching off, or with counts missing, reads closed', () => {
  assert.deepEqual(decodeWatchList({}), { watching: false })
  assert.deepEqual(decodeWatchList({ watching: 'yes' }), { watching: false }, 'only true is on')
  const on = decodeWatchList({ watching: true, counts: { all: 2 }, items: [{ id: 'a1', office: 'EU', number: '099999952', unread: 1 }, { id: 'no-number' }] })
  assert.ok(on.watching)
  if (!on.watching) return
  assert.deepEqual(on.counts, { all: 2, unread: 0, interrupted: 0, stopped: 0 })
  assert.deepEqual(on.items.map((r) => [r.id, r.unread, r.interrupted, r.sendFailed, r.state]), [['a1', 1, false, false, 'active']], 'a row with no number is dropped')
})

test('one watch reads closed: an unknown send state is no send result, and only an https office record is a link', () => {
  const w = decodeWatchDetail({ watch: {
    id: 'a1', office: 'US', number: '00000031', state: 'active', mark: 'Vellunox',
    officeRecord: { label: 'US 00000031', href: 'javascript:alert(1)' },
    source: { label: 'USPTO', every: 3_600_000 },
    history: [
      { seq: 2, kind: 'change', at: '2026-12-08T10:00:00Z', to: { text: 'Published for opposition' }, send: { state: 'sent', via: 'email' } },
      { seq: 3, kind: 'change', at: '2026-12-09T10:00:00Z', to: { code: '630' }, send: { state: 'delivered-maybe' } },
      { seq: 4, kind: 'something-new' },
    ],
    started: { at: '2026-11-02T09:00:00Z', status: { text: 'Approved for publication' } },
  } })
  assert.ok(w)
  if (!w) return
  assert.equal(w.officeRecord, null)
  assert.equal(w.source.every, 'hourly')
  assert.deepEqual(w.history.map((e) => [e.seq, e.send?.state ?? null]), [[2, 'sent'], [3, null]])
  assert.equal(w.notifications.delivering, false, 'delivery is on only when the server says so')
  assert.equal(decodeWatchDetail({ watch: { id: 'a1' } }), null, 'a watch with no office or number is not one')
})

test('a status is the office’s own words, put in sentence case when written in capitals, and a bare code stays a code', () => {
  assert.equal(statusWords({ text: 'APPLICATION_PUBLISHED', code: 'APPLICATION_PUBLISHED', date: null }), 'Application published')
  assert.equal(statusWords({ text: 'Published for opposition', code: null, date: null }), 'Published for opposition')
  assert.equal(statusWords({ text: null, code: '630', date: null }), '630')
  assert.equal(statusWords(null), null)
})

test('the tile carries the first letter of the mark, and a mark with none a neutral mark', () => {
  assert.equal(tileLetter('vellunox'), 'V')
  assert.equal(tileLetter(null), '·')
})

test('a found filing carries what was read back unchanged, and a refusal is named by its kind and shows no filing', () => {
  const read = { ok: true, office: 'US', applicationNumber: '00000045', mark: 'Quenvara', owners: ['Example Audio Inc'], status: { text: 'Under examination' }, statusKey: 'X' }
  const found = decodeFound({ watching: true, read, source: { label: 'USPTO', every: 3_600_000 }, notifications: { address: 'reader@example.invalid', delivering: false } })
  assert.ok(found.watching)
  if (!found.watching) return
  assert.deepEqual([found.filing?.number, found.filing?.evidence, found.refusal, found.source.every, found.notifications.delivering], ['00000045', read, null, 'hourly', false])
  const refused = decodeFound({ watching: true, read: { ok: false, kind: 'unavailable-source' } })
  assert.ok(refused.watching)
  if (!refused.watching) return
  assert.deepEqual([refused.filing, refused.refusal], [null, 'unavailable-source'])
  assert.deepEqual(decodeFound({ watching: false }), { watching: false })
})

test('a start answers started, already watching, stopped, changed or refused, and nothing it cannot read as started', () => {
  assert.deepEqual(decodeStarted({ started: { id: 'a1' } }), { kind: 'started', id: 'a1' })
  assert.deepEqual(decodeStarted({ existing: { id: 'a1' } }), { kind: 'existing', id: 'a1' })
  assert.deepEqual(decodeStarted({ stopped: { id: 'a1' } }), { kind: 'stopped', id: 'a1' })
  assert.deepEqual(decodeStarted({ changed: { statusKey: 'Y' } }), { kind: 'changed', evidence: { statusKey: 'Y' } })
  assert.deepEqual(decodeStarted({ started: {} }), { kind: 'refused' }, 'a start with no watch id is no start')
})

test('Home lists each filing once, unread first, and drops a row that does not say whose it is', () => {
  const row = (id: string, account: string | null, extra = {}) => ({ id, office: 'EU', number: '099999952', ...(account ? { account } : {}), ...extra })
  const s = decodeSummary({ watching: true, active: 3,
    unread: [row('a1', 'example-studio', { unread: 1 })],
    interrupted: [row('a1', 'example-studio', { unread: 1, interrupted: true }), row('b2', 'other-example', { interrupted: true }), row('c3', null)],
    sendFailed: [] })
  assert.ok(s.watching)
  if (!s.watching) return
  assert.deepEqual(s.rows.map((r) => [r.id, r.account]), [['a1', 'example-studio'], ['b2', 'other-example']])
  assert.deepEqual(decodeSummary({}), { watching: false })
})

test('Installation settings read closed: an unknown source state is Not set up, and an unknown notification state is off', () => {
  const v = decodeWatchSettings({ watching: true, address: 'admin@example.invalid', delivery: { state: 'sending-maybe' },
    sources: [{ office: 'US', label: 'USPTO', every: 3_600_000, state: 'working-probably' }, { office: 'EU', off: true, label: null, state: 'not-set-up' }, { office: 'XX' }] })
  assert.ok(v.watching)
  if (!v.watching) return
  assert.deepEqual(v.sources.map((s) => [s.office, s.state, s.off]), [['US', 'not-set-up', false], ['EU', 'not-set-up', true]], 'an office no source reads is dropped')
  assert.equal(v.delivery, 'off')
  assert.deepEqual(decodeWatchSettings({}), { watching: false })
})
