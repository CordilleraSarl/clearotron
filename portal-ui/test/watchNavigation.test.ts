// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { WATCH_FILTERS, watchPath, watchRoute } from '../src/contract/watch.ts'
import { prose } from './support/prose.ts'

test('a filing and its list keep the same filter in their addresses', () => {
  for (const filter of WATCH_FILTERS) {
    for (const id of [null, 'a1']) {
      const { pathname, search } = new URL(watchPath(id, filter), 'https://example.invalid')
      assert.equal(pathname, id ? '/portal/watch/a1' : '/portal/watch')
      assert.equal(search, filter === 'all' ? '' : `?filter=${filter}`)
      assert.deepEqual(watchRoute(pathname, search), { id, filter })
    }
  }
  assert.deepEqual(watchRoute('/portal/watch/a1', '?filter=unknown'), { id: 'a1', filter: 'all' })
})

test('Back and Forward restore both the selected filing and the filter on the same screen', () => {
  // The shell renders the same Watch list again on popstate. A useState initializer only read the first address.
  const screen = prose(readFileSync(new URL('../src/screens/WatchList.tsx', import.meta.url), 'utf8'))
  assert.match(screen, /const \{ id, filter \} = watchRoute\(window\.location\.pathname, window\.location\.search\)/)
  const history = [
    ['/portal/watch', '', null, 'all'],
    ['/portal/watch', '?filter=stopped', null, 'stopped'],
    ['/portal/watch/a1', '?filter=stopped', 'a1', 'stopped'],
    ['/portal/watch/b2', '?filter=stopped', 'b2', 'stopped'],
  ] as const
  for (const [pathname, search, id, filter] of [...history].reverse().concat(history.slice(1))) {
    assert.deepEqual(watchRoute(pathname, search), { id, filter })
  }
})
