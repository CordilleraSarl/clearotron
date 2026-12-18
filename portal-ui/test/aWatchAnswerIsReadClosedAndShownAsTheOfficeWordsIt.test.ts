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
import { decodeWatchList, decodeWatchDetail, decodeFound, decodeStarted, decodeSummary, decodeWatchSettings, statusWords, shortStatus, officeWords, EU_STATUSES } from '../src/contract/watch.ts'
import { headlineWords, whenWords } from '../src/contract/watchLine.ts'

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

test('a status is shown short: the office’s first sentence, never markup, and the code when no wording can be shown', () => {
  const us = (text: string | null, code = '641') => shortStatus({ text, code, date: null })
  assert.equal(us('A non-final action has been mailed. This is a letter from the examining attorney requesting additional information.'), 'A non-final action has been mailed')
  assert.equal(us('Registered. The registration date is used to determine when post-registration maintenance documents are due.', '800'), 'Registered')
  assert.equal(us('Sec. 8 (6-yr) accepted. The registration remains in force.', '700'), 'Sec. 8 (6-yr) accepted', 'an abbreviation is not the end of a sentence')
  assert.equal(us('Published for opposition'), 'Published for opposition')
  assert.equal(us('Registered. See <a href="https://example.invalid/x">the page</a>.', '800'), '800', 'wording that still holds markup is not shown as words')
  assert.equal(us(null, '630'), '630')
  // Wording in capitals: the sentence ends where the office's text ends it, before the case changes.
  assert.equal(us('REGISTERED. SEE THE OFFICE RECORD FOR DETAILS.', '800'), 'Registered')
  assert.equal(us('A NON-FINAL ACTION HAS BEEN MAILED. THIS IS A LETTER FROM THE EXAMINING ATTORNEY.'), 'A non-final action has been mailed')
  assert.equal(us('SEC. 8 (6-YR) ACCEPTED. THE REGISTRATION REMAINS IN FORCE.', '700'), 'Sec. 8 (6-yr) accepted')
  assert.equal(us('REGISTERED UNDER NO. 5 IN THE U.S. REGISTER. MAINTENANCE IS DUE LATER.', '800'), 'Registered under no. 5 in the U.S. register')
  assert.equal(us('TEAS STATEMENT OF USE RECEIVED. SEE TSDR.', '688'), 'TEAS statement of use received')
  assert.equal(us('Sec. 8 & 15 accepted and acknowledged. Inc. names are unchanged.', '702'), 'Sec. 8 & 15 accepted and acknowledged')
  // As the server sends a capitals wording: already in sentence case, its later sentences starting in lower case.
  assert.equal(us('A response is due. see the office letter for details.', '641'), 'A response is due')
  assert.equal(us('Registered. see the office record for details.', '800'), 'Registered')
  assert.equal(us('Sec. 8 (6-yr) accepted. the registration remains in force.', '700'), 'Sec. 8 (6-yr) accepted')
  assert.equal(us('Registered under no. 5 in the u.s. register. maintenance is due later.', '800'), 'Registered under no. 5 in the u.s. register')
  assert.equal(us('Response filed, e.g. an amendment. see the record.', '641'), 'Response filed, e.g. an amendment')
  assert.equal(us('Suspended pending outcome of related proceedings, i.e. an opposition.', '654'), 'Suspended pending outcome of related proceedings, i.e. an opposition')
  assert.equal(us('REGISTERED', '800'), 'Registered')
  assert.equal(us('   ', '800'), '800', 'blank wording is no wording')
  assert.equal(shortStatus({ text: null, code: null, date: null }), null)
  assert.equal(shortStatus(null), null)
  assert.equal(EU_STATUSES.length, 18)
  for (const status of EU_STATUSES) {
    const shown = shortStatus({ text: status, code: status, date: null })
    assert.ok(shown && !shown.includes('_') && shown === shown.charAt(0).toUpperCase() + shown.slice(1).toLowerCase(), `${status} reads as ${shown}`)
  }
})

test('office capitals become sentence case, and the offices’ own abbreviations keep their capitals', () => {
  assert.equal(officeWords('TEAS CHANGE OF CORRESPONDENCE RECEIVED'), 'TEAS change of correspondence received')
  assert.equal(officeWords('NOTICE OF ALLOWANCE - ISSUED'), 'Notice of allowance - issued')
  assert.equal(officeWords('Teas change received'), 'Teas change received', 'wording the office wrote in mixed case is kept')
})

test('a row leads with its event: a batch names each kind of entry once, newest first, and counts the rest', () => {
  const entry = (text: string, date: string, late = false) => ({ text, code: null, date, late })
  const list = decodeWatchList({ watching: true, items: [{ id: 'a1', office: 'US', number: '00000103', mark: 'Vellunox', owners: ['Example Holdings GmbH', 7],
    officeRecord: { href: 'javascript:alert(1)' },
    headline: { seq: 4, kind: 'activity', detectedAt: '2026-12-16T22:00:00Z', read: false, date: '2026-12-14', more: 4, entry: entry('AMENDMENT AND RESPONSE ENTERED', '2026-12-14'),
      entries: [entry('AMENDMENT AND RESPONSE ENTERED', '2026-12-14'), entry('TEAS VOLUNTARY AMENDMENT RECEIVED', '2026-12-12'),
        entry("EXAMINER'S AMENDMENT ENTERED", '2026-12-09'), entry('LETTER OF PROTEST EVALUATED', '2026-11-30', true), entry('APPLICANT AMENDMENT ENTERED', '2026-11-28', true)] } }] })
  assert.ok(list.watching)
  if (!list.watching) return
  const row = list.items[0]!
  assert.deepEqual(row.owners, ['Example Holdings GmbH'], 'an owner that is not words is dropped')
  assert.equal(row.officeRecord, null, 'only an https address is a link to the office')
  assert.ok(row.headline)
  if (!row.headline) return
  assert.deepEqual(headlineWords(row.headline), { named: [{ words: 'Amendment and response entered', date: '2026-12-14' }, { words: 'Letter of protest evaluated', date: '2026-11-30' }], more: 3 })
  assert.match(whenWords(row.headline) ?? '', /^first seen \d+ Dec 2026$/, 'different days stay with their entries; the batch has one day first seen')
  const change = decodeWatchList({ watching: true, items: [{ id: 'a2', office: 'US', number: '00000101', unread: 1,
    headline: { seq: 2, kind: 'change', read: false, date: '2026-12-15', to: { text: 'PUBLISHED FOR OPPOSITION', code: '686' }, from: { text: 'Approved for publication' } } }] })
  assert.ok(change.watching)
  if (!change.watching || !change.items[0]?.event) return
  assert.deepEqual(headlineWords(change.items[0].headline), { named: [{ words: 'Published for opposition', date: '2026-12-15' }], more: 0 })
  assert.equal(whenWords(change.items[0].headline), '15 Dec 2026')
  // Only repeated paperwork is grouped: a request and its grant on one day are both named, as are an approval and the
  // publication it led to.
  const pair = decodeWatchList({ watching: true, items: [{ id: 'a4', office: 'US', number: '00000105', unread: 1,
    headline: { seq: 3, kind: 'activity', read: false, date: '2026-12-15', entry: entry('EXTENSION OF TIME TO OPPOSE REQUESTED', '2026-12-15'),
      entries: [entry('EXTENSION OF TIME TO OPPOSE REQUESTED', '2026-12-15'), entry('EXTENSION OF TIME TO OPPOSE GRANTED', '2026-12-15'),
        entry('APPROVED FOR PUBLICATION', '2026-12-15'), entry('PUBLISHED FOR OPPOSITION', '2026-12-15')] } }] })
  assert.ok(pair.watching && pair.items[0]?.headline)
  if (!pair.watching || !pair.items[0]?.headline) return
  assert.deepEqual(headlineWords(pair.items[0].headline), { named: [
    { words: 'Extension of time to oppose requested', date: '2026-12-15' }, { words: 'Extension of time to oppose granted', date: '2026-12-15' },
    { words: 'Approved for publication', date: '2026-12-15' }], more: 1 })
  const odd = decodeWatchList({ watching: true, items: [{ id: 'a3', office: 'US', number: '00000102', headline: { seq: 0, kind: 'change' } }] })
  assert.ok(odd.watching && odd.items[0]?.headline === null, 'an event in a shape this screen does not know is no event')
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
