// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { api } from '../src/contract/api.ts'
import { decodeFound, decodeReportFilings, decodeStarted, decodeSummary, decodeWatchDetail, decodeWatchSettings } from '../src/contract/watch.ts'
import { prose } from './support/prose.ts'

const screen = (file: string) => prose(readFileSync(new URL(`../src/${file}.tsx`, import.meta.url), 'utf8'))
const list = screen('screens/WatchList')
const settings = screen('screens/WatchSettings')

test('only an initial or unsuccessful delivery test offers a send, and the request carries the selected company alone', async (t) => {
  const requests: { path: string; method: string; body: unknown }[] = []
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    requests.push({ path, method: init.method!, body: JSON.parse(String(init.body)) })
    return Response.json({ watching: true, test: { state: 'pending', handedOff: true } })
  })
  for (const [state, expected] of [['off', 'Send test'], ['unverified', 'Repeat test'], ['pending', null], ['verified', null], ['unknown', null], [undefined, null]]) {
    const s = decodeWatchSettings({ watching: true, address: 'viewer@example.invalid',
      delivery: { state, test: { to: 'requester@example.invalid' } } })
    assert.ok(s.watching)
    assert.equal(s.testAction, expected)
    if (state === 'pending') assert.equal(s.testTo, 'requester@example.invalid', 'the waiting message names the actual test recipient')
    if (s.testAction) await api.watchDeliveryTest(state === 'off' ? 'generic:sample' : null)
  }
  const path = '/portal/api/watch/settings/delivery-test'
  assert.deepEqual(requests, [
    { path, method: 'POST', body: { account: 'generic', tenant: 'sample' } },
    { path, method: 'POST', body: {} },
  ])
  assert.match(settings, /disabled=\{sending \|\| loading\}.*\{v.testAction\}/)
  assert.match(settings, /submitted\.current === result\) return/)
  assert.match(settings, /await api\.watchDeliveryTest\(owner\)/)
  assert.match(settings, /usePoll\([\s\S]*pending \|\| retry\)\) reload\(\)/)
  assert.match(settings, /Waiting for confirmation/)
  assert.match(settings, /The test went to .*\{v.testTo\}.*This page shows the result when the delivery service confirms it\./)
  assert.match(settings, /1 filing interrupted.*\$\{s.interrupted\} filings interrupted/)
})

test('confirmation keeps the test recipient when another administrator opens settings', () => {
  const viewer = 'another-admin@example.invalid'
  const tested = 'original-recipient@example.invalid'
  for (const to of [tested, undefined]) {
    const s = decodeWatchSettings({ watching: true, address: viewer, delivery: { state: 'verified', test: { to } } })
    assert.ok(s.watching)
    assert.equal(s.testTo, to ?? null, 'a missing test address is never filled with the viewer’s address')
    assert.equal(s.testAction, null)
  }
  assert.match(settings, /delivery === 'verified' && v\.testTo.*Email · \$\{v\.testTo\}/)
})

test('the office explanation reaches the labelled input on lookup or confirmation, without displaying the reason code', () => {
  for (const [kind, message] of [
    ['invalid-number', 'This looks like a registration number. Enter the application number instead.'],
    ['unsupported-office', 'Only US and EU applications can be watched.'],
    ['absent', 'The office has no application with this number. Check the number and try again.'],
    ['incomplete', "The office's answer didn't match this number, so nothing was started. Try again later."],
    ['unavailable-source', "EU filings aren't being checked on this installation. Ask your administrator."],
    ['unavailable-source', 'Change sources and keys in terminal setup.'],
    ['temporary', "The office didn't answer just now. Try again in a few minutes."],
    ['denied', "The office refused this installation's key. Ask your administrator to check the US connection."],
  ]) {
    const read = { ok: false, kind, message }
    const result = decodeFound({ watching: true, read, watch: { id: 'hidden', state: 'active' } })
    assert.ok(result.watching)
    assert.deepEqual([result.message, result.filing, result.watch], [message, null, null])
    assert.deepEqual(decodeStarted({ refused: read, message }), { kind: 'refused', message })
  }
  assert.match(list, /aria-describedby=\{message \? errorId : undefined\}/)
  assert.match(list, /id=\{errorId\} role="alert">\{message\}/)
  assert.match(list, /Pick a company to see its watch list\./)
})

test('lookup and report rows identify existing watches, and an unusable report number has an explanation instead of a control', () => {
  const read = { ok: true, office: 'EU', applicationNumber: '000000074' }
  for (const state of ['active', 'stopped']) {
    const watch = { id: 'own', state }
    const found = decodeFound({ watching: true, read, watch })
    assert.ok(found.watching)
    assert.deepEqual(found.watch, watch)
    assert.deepEqual(found.filing?.evidence, read)
  }
  const report = decodeReportFilings({ watching: true, company: { account: 'generic', organisation: 'sample' }, filings: [
    { office: 'EU', number: '000000074', watch: { id: 'unsafe', state: 'active' } },
    { office: 'US', applicationNumber: '0000001', number: '0000001', refused: 'registration-number' },
    { ...read, number: read.applicationNumber, watch: { id: 'own', state: 'active' } },
  ] })
  assert.ok(report.watching)
  assert.equal(report.account, 'generic:sample')
  assert.deepEqual(report.filings.map((f) => [f.number, f.watch?.id]), [[null, undefined], [null, undefined], [read.applicationNumber, 'own']])
  const rows = screen('components/ReportFilings')
  assert.match(rows, /No application number in the saved record\./)
  assert.match(rows, /Enter the application number as the office shows it: 8 digits for the US, up to 9 for the EU\./)
  for (const page of [list, rows]) assert.match(page, /View watch/)
})

test('uncertain email, interrupted checks and an explicit resume keep their separate messages and dates', () => {
  const row = { account: 'sample', id: 'own', office: 'EU', number: '000000074', sendUnconfirmed: true }
  const summary = decodeSummary({ watching: true, active: 1, sendUnconfirmed: [row] })
  assert.ok(summary.watching)
  assert.deepEqual(summary.rows.map((w) => [w.sendUnconfirmed, w.sendFailed]), [[true, false]])
  const check = 'We last checked this filing successfully on 12 December at 10:00 CET.'
  const resume = 'Checks resumed on 16 December. Review the office record for activity while checks were stopped.'
  const sent = "We can't confirm the email was sent. The change is saved."
  const d = decodeWatchDetail({ watch: { ...row, interrupted: true, lastSuccessfulCheckMessage: check,
    source: { off: true, message: 'Change sources and keys in terminal setup.' },
    history: [{ seq: 1, kind: 'change', send: { state: 'uncertain', via: 'email', message: sent } },
      { seq: 2, kind: 'recovered' }, { seq: -1, kind: 'resumed', message: resume }] } })
  assert.ok(d)
  assert.deepEqual([d.lastSuccessfulCheckMessage, d.source.off, d.source.message], [check, true, 'Change sources and keys in terminal setup.'])
  assert.deepEqual(d.history.map((e) => [e.kind, e.message, e.send?.message]), [
    ['change', null, sent], ['recovered', null, undefined], ['resumed', resume, undefined],
  ])
  for (const page of [list, screen('screens/HomeWatched')]) assert.match(page, /Send not confirmed/)
})
