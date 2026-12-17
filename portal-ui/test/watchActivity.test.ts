// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeSummary, decodeWatchDetail, decodeWatchList, partialCoverage } from '../src/contract/watch.ts'

const filing = { id: 'one', office: 'US', number: '00000056', status: { text: 'Recorded' } }

test('a successful status check cannot count an unread source, a missing day or a forward span as complete', () => {
  const lastSuccessfulCheck = '2032-01-05T05:30:00Z'
  const failedSince = '2032-01-03T08:30:00Z'
  const lastCompleteAt = '2032-01-02T08:30:00Z'
  const missing = [{ from: '2032-01-02', to: '2032-01-02' }]
  for (const [part, fields] of [
    ['us-prosecution', { warning: 'unchecked' }],
    ['us-documents', { unverifiedSince: failedSince, lastCompleteAt }],
    ['us-board', { missing }],
    ['us-board', { from: '2032-01-01', through: '2032-01-03' }],
    ['us-board', { warning: 'failed', failedSince, missing }],
  ] as const) {
    const row = { ...filing, account: 'example', lastSuccessfulCheck, interrupted: true, coverage: { [part]: { complete: true, ...fields } } }
    const detail = decodeWatchDetail({ watch: row })
    const list = decodeWatchList({ watching: true, items: [row] })
    const home = decodeSummary({ watching: true, active: 1, unread: [row] })
    assert.ok(detail && list.watching && home.watching)
    for (const watch of [detail, list.items[0], home.rows[0]]) {
      assert.ok(watch && partialCoverage(watch))
      assert.equal(watch.lastSuccessfulCheck, lastSuccessfulCheck)
      assert.equal(watch.interrupted, true)
      const source = watch.coverage[0]
      assert.equal(source?.part, part)
      assert.equal(source?.complete, false)
      assert.equal(source?.message, null)
      for (const [key, value] of Object.entries(fields)) assert.deepEqual(Reflect.get(source, key), value)
    }
  }
  for (const coverage of [null, {}, { 'us-prosecution': { complete: true, lastCompleteAt } }]) {
    const watch = decodeWatchDetail({ watch: { ...filing, coverage } })
    assert.ok(watch && !partialCoverage(watch))
  }
})

test('a calendar day and a source link are evidence only if the answer supports them', () => {
  const view = (date: unknown, href: unknown) => decodeWatchDetail({ watch: {
    ...filing, changedAt: date, status: { ...filing.status, date }, officeRecord: { href },
    lastSuccessfulCheck: '2032-03-04T20:01:00Z',
  } })
  for (const date of ['2031-02-29', '2031-13-05', '2031-12-00', '2031-02', null]) {
    const w = view(date, null)
    assert.equal(w?.changedAt, null)
    assert.equal(w?.status?.date, null)
  }
  for (const href of ['javascript:window.close()', 'https://', 'https:///host', 'https://name@example.invalid/',
    'http://example.invalid/', 'https://example.invalid/\npath', 'https://[broken']) {
    assert.equal(view(null, href)?.officeRecord, null)
  }
  const link = 'https://example.invalid/filing#document=seven'
  const w = view('2032-02-29', link)
  assert.equal(w?.changedAt, '2032-02-29')
  assert.equal(w?.status?.date, '2032-02-29')
  assert.equal(w?.officeRecord?.href, link)
})

const links = [
  { label: 'Example office', href: 'https://example.invalid/office/fictional' },
  { label: 'Example board', href: 'https://example.invalid/proceeding/fictional' },
]
const request = { part: 'us-board', board: 'extension-request', type: null, code: null, document: null, ref: null, late: false, correction: false, repeat: false, publishedOn: null, publishedLate: false, beforeStart: false, onStartDay: false, background: false, text: 'Extension requested', date: '2032-01-05', links, proceeding: '01234', dates: [] }
const decision = { ...request, board: 'extension-decision', text: 'Extension granted', dates: [{ label: 'Board date', date: '2032-02-20' }] }
const activity = { seq: 10, kind: 'activity', at: '2032-01-07T04:00:00Z', entries: [request, decision], send: { state: 'sent', via: 'email' } }

test('a same-day request and decision keep their own wording, dates, links and one personal receipt', () => {
  const view = (read: boolean) => decodeWatchDetail({ watch: {
    ...filing, unread: read ? [] : [10], history: [{ seq: 7, kind: 'change', read: true, to: filing.status }, { ...activity, read }],
  } })
  const one = view(false), other = view(true)
  assert.ok(one && other)
  assert.deepEqual(one.history.map((e) => [e.seq, e.kind, e.send?.state]), [[7, 'change', undefined], [10, 'activity', 'sent']])
  assert.deepEqual(one.history[1]?.entries, [request, decision])
  assert.deepEqual(one.unread, [10])
  assert.deepEqual(other.unread, [])
  assert.equal(other.history[1]?.read, true)
  assert.equal(one.status?.text, 'Recorded')
  assert.equal(one.changedAt, null)
})

test('incomplete evidence cannot fabricate a date, an unsafe link, a second receipt or a personal read action', () => {
  const incomplete = { text: 'Document filed', links: [{ href: 'file:///local' }, { href: 'javascript:open()' }],
    dates: [{ label: 'Example date', date: '2032-02-30' }, { date: '2032-02-21' }] }
  const w = decodeWatchDetail({ watch: { ...filing,
    history: [{ ...activity, entries: [null, {}, incomplete] }, { ...activity, seq: -1 }, { ...activity, seq: 1.5 }, { ...activity, entries: [] }],
  } })
  assert.ok(w)
  assert.equal(w.history.length, 1)
  assert.deepEqual(w.history[0]?.entries, [{ part: null, type: null, board: null, code: null, document: null, ref: null, late: false, correction: false, repeat: false, publishedOn: null, publishedLate: false, beforeStart: false, onStartDay: false, background: false, text: 'Document filed', date: null, proceeding: null, dates: [{ label: null, date: '2032-02-21' }], links: [] }])
})

test('the list uses the personal summary and coverage supplied, never a shared record or another recipient', () => {
  const coverage = { 'us-prosecution': { complete: false, message: 'Example source unavailable' }, 'us-board': { complete: true } }
  const list = decodeWatchList({ watching: true, counts: { all: 2, unread: 1 }, items: [
    { ...filing, latestActivity: decision, coverage, unread: 1 },
    { ...filing, id: 'later', events: [activity] },
  ] })
  assert.ok(list.watching)
  assert.deepEqual(list.items.map((row) => [row.latestActivity?.text, row.coverage.map(c => [c.part, c.complete, c.message]), row.unread]), [
    [decision.text, [['us-prosecution', false, 'Example source unavailable'], ['us-board', true, null]], 1], [undefined, [], 0],
  ])
})

test('the starting entries belong to this watch and are never inferred from a later discovery or another starting record', () => {
  const prior = { ...request, text: 'Prior item', date: '2031-12-01' }
  const late = { ...decision, date: '2031-11-01', late: true }
  const now = { ...filing, history: [{ ...activity, entries: [late] }], unread: [10] }
  const view = (entries: unknown[]) => decodeWatchDetail({ watch: {
    ...now, started: { at: '2032-01-15T00:00:00Z' }, startedActivity: { at: '2032-01-15T00:00:00Z', parts: {
      'us-board': { complete: true, entries }, 'us-documents': { complete: false, entries: [] },
    } },
  } })
  const one = view([prior]), two = view([prior, request])
  assert.deepEqual(one?.started.entries, [prior])
  assert.deepEqual(two?.started.entries, [prior, request])
  assert.deepEqual(one?.history.at(-1)?.entries, [late])
  assert.deepEqual(two?.unread, [10])
  assert.deepEqual(decodeWatchDetail({ watch: now })?.started.entries, [])
})

test('publication day and missing Board files stay separate from the office day and other coverage', () => {
  const missing = [{ from: '2032-01-03', to: '2032-01-04' }]
  const watch = decodeWatchDetail({ watch: {
    ...filing, coverage: {
      'us-board': { through: '2032-01-08', complete: false, missing },
      'us-prosecution': { complete: true },
    },
    history: [{ ...activity, entries: [
      { ...decision, publishedOn: '2032-01-08', publishedLate: true },
      { ...request, publishedOn: '2032-01-07', publishedLate: false },
      { ...decision, publishedOn: '2032-02-31', date: null },
    ] }],
  } })
  assert.ok(watch)
  assert.deepEqual(watch.coverage.map(c => [c.part, c.complete, c.through, c.missing]), [
    ['us-board', false, '2032-01-08', missing], ['us-prosecution', true, null, []],
  ])
  assert.deepEqual(watch.history[0]?.entries.map(e => [e.date, e.publishedOn, e.publishedLate]), [
    ['2032-01-05', '2032-01-08', true], ['2032-01-05', '2032-01-07', false], [null, null, false],
  ])
})

test('earlier Board context is separate from the start snapshot and carries no personal read or send data', () => {
  const watch = decodeWatchDetail({ watch: {
    ...filing, coverage: { 'us-board': { from: '2032-01-08', through: '2032-01-10', complete: false } },
    earlier: [
      { ...request, beforeStart: true, seq: 4, read: false, send: { state: 'sent' } },
      { ...decision, onStartDay: true }, { ...request, beforeStart: true, date: null },
    ],
  } })
  assert.ok(watch)
  assert.equal(watch.coverage[0]?.from, '2032-01-08')
  assert.deepEqual(watch.backgroundActivity, [{ ...request, beforeStart: true }])
  assert.deepEqual(watch.started.entries, [])
  assert.deepEqual(watch.history, [])
  assert.deepEqual(watch.unread, [])
})

test('undated Board context keeps its publication day apart from a new entry in an existing proceeding', () => {
  const original = { ...request, text: 'Earlier document', date: null, publishedOn: '2032-01-03', background: true }
  const fresh = { ...request, text: 'New document', date: null, publishedOn: '2032-01-05' }
  const watch = decodeWatchDetail({ watch: {
    ...filing, earlier: [original, { ...fresh, beforeStart: true }], unread: [10],
    history: [{ ...activity, entries: [fresh] }],
  } })
  assert.ok(watch)
  assert.deepEqual(watch.backgroundActivity, [original])
  assert.deepEqual(watch.started.entries, [])
  assert.deepEqual(watch.history[0]?.entries, [fresh])
  assert.deepEqual(watch.unread, [10])
})

test('a later first read can never be labelled as the original watch start', () => {
  const started = { at: '2032-01-01T04:00:00Z', status: filing.status }
  const at = '2032-01-05T05:00:00Z'
  const snapshot = { at, parts: { 'us-board': { at, complete: true, entries: [request] } } }
  for (const fields of [
    { firstReadActivity: snapshot },
    { startedActivity: { ...snapshot, fromFirstRead: true } },
    { startedActivity: snapshot },
  ]) {
    const watch = decodeWatchDetail({ watch: { ...filing, started, ...fields } })
    assert.deepEqual(watch?.started, { ...started, status: { text: filing.status.text, code: null, date: null }, entries: [] })
    assert.deepEqual(watch?.firstReadActivity, { at, parts: [{ part: 'us-board', at, entries: [request] }] })
    assert.doesNotMatch(JSON.stringify([watch?.started, watch?.history]), /Extension requested/)
  }
  const original = decodeWatchDetail({ watch: { ...filing, started,
    startedActivity: { at: started.at, parts: { 'us-board': { complete: true, entries: [request] } } },
  } })
  assert.deepEqual(original?.started.entries, [request])
  assert.equal(original?.firstReadActivity, null)
  const simultaneous = decodeWatchDetail({ watch: { ...filing, started,
    startedActivity: { ...snapshot, at: started.at, fromFirstRead: true },
  } })
  assert.deepEqual(simultaneous?.started.entries, [])
  assert.equal(simultaneous?.firstReadActivity?.at, at)
  const partial = { at: started.at, parts: { 'us-prosecution': { at: started.at, complete: false, entries: [request] } } }
  assert.equal(decodeWatchDetail({ watch: { ...filing, started, firstReadActivity: partial } })?.firstReadActivity, null)
  const mixed = { ...partial, parts: { ...partial.parts, ...snapshot.parts } }
  assert.deepEqual(decodeWatchDetail({ watch: { ...filing, started, firstReadActivity: mixed } })?.firstReadActivity,
    { at, parts: [{ part: 'us-board', at, entries: [request] }] })
})
