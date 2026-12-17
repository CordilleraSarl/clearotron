// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './fonts.css'
import './tokens.css'
import './base.css'
import { AppShell, type ShellContext } from './shell/AppShell.tsx'
import { api } from './contract/api.ts'
import { startEarly } from './state/useApi.ts'
import { Home } from './screens/Home.tsx'
import { Clearances } from './screens/Clearances.tsx'
import { WatchList } from './screens/WatchList.tsx'
import { Result } from './screens/Result.tsx'
import { NewClearance } from './screens/NewClearance.tsx'
import { NewCompany } from './screens/NewCompany.tsx'
import { SavedSearches } from './screens/SavedSearches.tsx'
import { Preferences } from './screens/Preferences.tsx'
import { RegisterKey } from './screens/RegisterKey.tsx'
import { UseYourAI } from './screens/UseYourAI.tsx'
import { OrderReceipt } from './screens/OrderReceipt.tsx'
import { Profile } from './screens/Profile.tsx'
import { Projects } from './screens/Projects.tsx'
import { GlobalConfig } from './screens/GlobalConfig.tsx'
import { PeopleAccess } from './screens/PeopleAccess.tsx'
import { GiveAccess } from './screens/GiveAccess.tsx'
import { ModifyAccess } from './screens/ModifyAccess.tsx'
import { About } from './screens/About.tsx'
import { resultRoute } from './nav/nav.config.ts'
import type { ScreenId } from './nav/nav.config.ts'
import { PageHeader } from './components/PageHeader.tsx'

/**
 * A screen that exists in the navigation but has not been built yet.
 *
 * It says so plainly rather than showing an empty page with a title. A blank screen is indistinguishable
 * from a broken one, and someone will file it as a bug; this cannot be mistaken for either. Each of these
 * is replaced by the real screen in the phase named on it.
 */
function NotYet({ title, phase, what }: { readonly title: string; readonly phase: string; readonly what: string }) {
  return (
    <div className="screen">
      <PageHeader title={title} />
      <div className="notice quiet">
        <p style={{ margin: 0, color: 'var(--text-muted)' }}>{what}</p>
        <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--text-faint)' }}>
          Being built — {phase}.
        </p>
      </div>
    </div>
  )
}

/**
 * THE COMPANY AND THE VISIT ARE PART OF A SCREEN'S IDENTITY, SO THEY ARE PART OF THE KEY.
 *
 * Every account-scoped screen re-fetched on an owner change and none of them reset their own state, so
 * the data swapped underneath a form that did not. The worst of it was the composer: a clearance drafted
 * for one company survived a switch to another while the context card, the project list and the allowance
 * all changed around it — and the project key in that draft usually did not exist under the new owner.
 * Brand profile was quieter and worse: when the new owner's payload landed, the seeding effect wrote it
 * straight over unsaved edits with nothing said. Brand projects kept the expanded project key and asked
 * for it under the wrong owner, which answers "That project is not available" — a failure caused
 * entirely by the switch.
 *
 * Keying is the React-native answer and it fixes the class, not the four instances: a different owner is
 * a different mount, so every `useState` in the subtree starts fresh. Four `useEffect(() => reset(),
 * [account])` blocks would have to be right in four places and remembered in every screen added after.
 *
 * Screens absent from this list are deployment- or browser-scoped, not account-scoped: Use your AI is a
 * per-identity door, Preferences is this browser, and the two admin screens are firm-wide.
 *
 * `visit` carries the other half: pressing a nav item for the screen you are already standing on. That
 * did nothing at all — the URL was identical, so the router bailed and the composer kept showing
 * "Clearance started" until you went somewhere else and came back. Same key, same mechanism, and it
 * works for every screen instead of only the one that was reported.
 */
const ownerKey = (ctx: ShellContext) => `${ctx.owner ?? '*'}#${ctx.visit}`

function screen(id: ScreenId, ctx: ShellContext) {
  switch (id) {
    case 'home':
      return <Home key={ownerKey(ctx)} ctx={ctx} />
    case 'clearances':
      return <Clearances key={ownerKey(ctx)} ctx={ctx} />
    case 'watch':
      return <WatchList key={ownerKey(ctx)} ctx={ctx} />
    case 'new':
      // Keyed on the ?search= slug: editing search X, editing search Y, and a fresh composer are
      // three different mounts. Without the key, sidebar "New clearance" from edit mode reconciles
      // in place and the hydrated edit state (heading, levers, open save panel) survives the
      // navigation — a composer that says Edit under a URL that says new.
      return (
        <NewClearance
          key={`${ownerKey(ctx)}::${new URLSearchParams(window.location.search).get('search') ?? ''}`}
          ctx={ctx}
        />
      )
    case 'ai':
      return <UseYourAI ctx={ctx} />
    case 'order':
      // Keyed on the address: two orders' receipts are two mounts, each following its own reference.
      return <OrderReceipt key={`${window.location.pathname}${window.location.search}#${ctx.visit}`} ctx={ctx} />
    case 'result': {
      // /portal/result/<runId>             — the run: its own document, or a batch's list of names.
      // /portal/result/<runId>/<markSlug>  — ONE name's document out of a batch, in the shell.
      //
      // The reading of the two is `resultRoute`, in nav.config beside the route it reads — it used to be
      // a `.pop()` here, which no test could reach and which returned the mark slug as the run id the
      // moment the route grew a second argument.
      const { runId, markSlug } = resultRoute(window.location.pathname)
      // A bare /portal/result has no run to show, so it goes back to the list rather than rendering an
      // empty shell. The old `runId === 'result'` half of this test is GONE with the read that needed
      // it: `.pop()` on the bare path returned the screen's own name, so the name had to be excluded —
      // which also refused /portal/result/result, a run legitimately identified as "result".
      if (!runId) {
        // replace, not push: a pushed redirect makes /portal/result a Back-button trap — every
        // Back lands on the bare path, which re-redirects onto a fresh history entry, forever.
        ctx.go('/portal/clearances', { replace: true })
        return <div className="screen" />
      }
      // KEYED ON THE RUN, NOT ON THE COMPANY. Every other screen is owner-scoped and remounts when
      // the switcher moves; this one is not — it shows one identified run, and the switcher has no say
      // in which. Keying it on `ownerKey` remounted an open report every time someone touched the
      // switcher, discarding the measured frame height and reloading the document for no reason. The
      // run id is the identity that actually matters here: moving between reads of the same mark should
      // remount, so the frame re-measures against the new document instead of inheriting a stale height.
      // THE MARK IS PART OF THE KEY, for the reason the run is. Moving between two names of one batch
      // is moving between two documents under one run id, so a key without the slug reconciles in
      // place and the new document inherits the height measured for the old one.
      return (
        <Result key={`${runId}/${markSlug ?? ''}#${ctx.visit}`} ctx={ctx} runId={runId} markSlug={markSlug} />
      )
    }
    // Company settings has no page of its own; its address lands on its first page. A REPLACE, like the
    // bare result route above, so Back does not return to an address that only ever forwards — and a
    // redirect rather than rendering Profile here, so the rail lights the page that is actually open.
    case 'brand':
      ctx.go('/portal/brand/profile', { replace: true })
      return <div className="screen" />
    case 'brand.profile':
      return <Profile key={ownerKey(ctx)} ctx={ctx} />
    case 'brand.projects':
      return <Projects key={ownerKey(ctx)} ctx={ctx} />
    case 'brand.searches':
      return <SavedSearches key={ownerKey(ctx)} ctx={ctx} />
    // NOT keyed on the company in view. There is no company yet, and keying on whatever the switcher
    // happens to hold would throw the half-typed form away the moment somebody changed it — the switcher
    // is still on screen while this page is open. `about` and `preferences` are the unkeyed precedents.
    case 'new-company':
      return <NewCompany ctx={ctx} />
    case 'preferences':
      return <Preferences ctx={ctx} />
    // Unkeyed on the company in view: the key belongs to the organisation the address names.
    case 'register-key':
      return <RegisterKey ctx={ctx} />
    // No ctx: the source offer is the same for every reader and depends on no account, no owner and
    // no role. Passing one would imply a scope it does not have.
    case 'about':
      return <About />
    case 'people':
      return <PeopleAccess ctx={ctx} />
    // NOT keyed on the company in view: who can use the install is not a company's question, and a
    // half-filled form must survive somebody touching the switcher beside it.
    case 'people.add':
      return <GiveAccess ctx={ctx} />
    // Unkeyed on the company for the same reason, and keyed on the ADDRESS inside the screen instead:
    // opening a second person is a different form with different contents, and React would otherwise
    // hand them the first person's unsaved ticks.
    case 'people.modify':
      return <ModifyAccess ctx={ctx} />
    // Admin settings has no screen of its own; landing on the parent shows its only child. People used
    // to be that first child and moved to the rail, so the parent now falls through to Global config.
    case 'admin':
    case 'admin.config':
      return <GlobalConfig ctx={ctx} />
    default: {
      // A ScreenId with no case above fails to narrow to `never`, so adding one to the union IS a
      // compile error — now. The comment that used to sit here CLAIMED that and was wrong: nothing
      // asserted it, `default` just returned the placeholder below and TypeScript said nothing about
      // the missing case. The placeholder stays as the runtime belt (a bad id from a stale bundle
      // should say so, not paint an empty page); the assertion is the braces.
      const unhandled: never = id
      void unhandled   // `noUnusedLocals` is on — the annotation is the assertion, this read satisfies it
      return <NotYet title="Not built" phase="a later phase" what="This screen has not been built yet." />
    }
  }
}

// ── THE LIST IS ASKED FOR NOW, BESIDE THE IDENTITY CALL, NOT AFTER IT ────────────────────────────
//
// The shell asks who you are and draws an empty frame until that answers. No screen is mounted behind
// that frame, so on the two pages that list clearances the list was not even REQUESTED until the
// identity call had come back — two round trips in series, and whatever one costs paid twice. The
// portal's own work on this path measures about 25 ms cold and under 10 ms warm, so the wait is the
// trips, not the work.
//
// ONLY THE PAGES THAT WANT IT. A person landing on Preferences or Use your AI would otherwise pay a
// request they never read, against a rate budget shared across their tabs. Home and Clearances make
// the identical `runsMine` call, so one early request serves whichever mounts.
//
// NOT AN EXTRA CALL: the screen consumes this instead of making its own. See `startEarly`.
// THE PATHS ARE THE NAV'S OWN, not a guess at them. The first version of this gate read `/portal` for
// the home page; home is `/portal/home`, so the early request never fired on the page it was written
// for and the measurement showed the list still arriving after the identity call. A test ties this list
// to the nav entries so it cannot drift back.
const EARLY_RUNS_PATHS = ['/portal/home', '/portal/clearances', '/portal']
const here = window.location.pathname.replace(/[?#].*$/, '').replace(/\/+$/, '') || '/portal'
if (EARLY_RUNS_PATHS.includes(here)) startEarly('runs:mine', () => api.runsMine())

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing from index.html')

createRoot(root).render(
  <StrictMode>
    <AppShell render={screen} />
  </StrictMode>,
)
