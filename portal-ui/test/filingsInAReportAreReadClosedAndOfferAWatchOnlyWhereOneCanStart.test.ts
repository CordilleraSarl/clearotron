// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// Filings in this report are read closed, and offer a watch only where one can start.
//
// Watching off is no list. A row from another office is dropped; a watch in a state this screen does not know is none;
// a row the server refused, or one with no application number, offers no watch; a date that is not a date is none.
// Every filing here is invented.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeReportFilings } from '../src/contract/watch.ts'

test('watching off, or an answer that is not on, is no list', () => {
  assert.deepEqual(decodeReportFilings({}), { watching: false })
  assert.deepEqual(decodeReportFilings({ watching: 'yes', filings: [{ office: 'US' }] }), { watching: false })
})

test('rows are read closed, and only a row the server did not refuse offers a watch', () => {
  const r = decodeReportFilings({ watching: true, company: { account: 'example-studio' }, statusesAt: '2026-11-20T21:14:49.087Z', filings: [
    { office: 'EU', applicationNumber: '99999952', number: '099999952', mark: 'KIVOLUNA', owner: 'Example Holdings', status: 'Application published', watch: { id: 'a1', state: 'active' }, refused: null },
    { office: 'US', applicationNumber: '00000045', number: '00000045', mark: 'KIVOLUNE', watch: { id: 'a2', state: 'paused' }, refused: null },
    { office: 'US', applicationNumber: null, registrationNumber: '7000002', number: null, watch: null, refused: 'no-application-number' },
    { office: 'US', applicationNumber: '7000003', number: '7000003', watch: null, refused: 'registration-number' },
    { office: 'JP', applicationNumber: '2026-000001', number: '2026-000001' },
  ] })
  assert.ok(r.watching)
  if (!r.watching) return
  assert.deepEqual([r.account, r.statusesAt], ['example-studio', '2026-11-20T21:14:49.087Z'])
  assert.deepEqual(r.filings.map((f) => [f.office, f.applicationNumber, f.number, f.watch]), [
    ['EU', '99999952', '099999952', { id: 'a1', state: 'active' }],
    ['US', '00000045', '00000045', null],
    ['US', null, null, null],
    ['US', '7000003', null, null],
  ])
  assert.equal(decodeReportFilings({ watching: true, statusesAt: 'Tuesday', filings: [] }).watching && decodeReportFilings({ watching: true, statusesAt: 'Tuesday' }).statusesAt, null)
})
