// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// The persistent shell: sidebar, top bar, and the one place a screen is chosen.
//
// Two nouns are kept rigidly apart here, because the design pack is emphatic about it and because
// conflating them is how a filter turns into a security boundary in someone's head:
//
//   ACCOUNT     — who you signed in as (the tenant). Fixed identity. Never switchable in the app.
//   COMPANY — the client a clearance is FOR. A work filter, switchable, purely presentational.
//
// The server enforces the account; the company switcher only narrows what is already permitted.

import { useCallback, useEffect, useState } from 'react'
// React 19's @types/react removed the GLOBAL `JSX` namespace — it lives under `React.JSX` now. Importing
// the type is better than reaching for the namespace either way: it says where the type comes from, and
// it does not depend on a global that a future types major can move again.
import type { ReactElement } from 'react'
import type { Me, Organisation } from '../contract/api.ts'
import { api, onSessionEnded, PRODUCT_NAME } from '../contract/api.ts'
import { navGroupsFor, avatarMenuFor, avatarEntryOf, scopeOf, screenForPath, HOME, type NavEntry, type ScreenId } from '../nav/nav.config.ts'
import { Icon } from '../components/Icon.tsx'
import { Logo, wordmarkFor } from '../components/Logo.tsx'
import { useLoad, useEndedWhileHidden } from '../state/useApi.ts'
import { tabTitle } from '../contract/tabTitle.ts'
import { confirmDiscard, attachBeforeUnload } from '../state/guard.ts'
import { readBlurChoice, writeBlurChoice } from '../state/blurChoice.ts'
import { ALL_OWNERS, ownerNameMap, ownerNameFrom } from '../contract/ownerNames.ts'
import { switcherKeys, switcherLabel, pickerGroups, type CompanyGroup, type CompanyRow } from './companyRows.ts'
import { permissionsPhrase } from './accessWords.ts'
import { canManage } from './permissions.ts'
import { canRun } from './permissions.ts'   // who the Watch list's count is for
import { NEW_COMPANY_PATH } from './CompanyPicker.tsx'
import { GENERIC_ACCOUNT, isGenericKey, orgOfGeneric, runKey } from '../contract/genericKey.ts'
import { companyFactsMap, type CompanyFacts } from '../contract/companyFacts.ts'
import type { RosterCompany } from '../contract/api.ts'

const MOBILE = '(max-width: 899px)'

function useIsMobile(): boolean {
  const [m, setM] = useState(() => window.matchMedia(MOBILE).matches)
  useEffect(() => {
    const mq = window.matchMedia(MOBILE)
    const on = (e: MediaQueryListEvent) => setM(e.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return m
}

/** Theme, on the same localStorage key every other Cordillera surface uses. */
function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState<string>(() => document.documentElement.getAttribute('data-theme') ?? 'light')
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.setAttribute('data-theme', next)
    // Wrapped because localStorage throws in a null-origin context, and a theme toggle must never be
    // the thing that breaks a page.
    try {
      localStorage.setItem('cordillera-theme', next)
    } catch {
      /* private mode, or a sandboxed frame */
    }
    setTheme(next)
  }
  return [theme, toggle]
}

/** Client-side routing over real URLs, so every screen is linkable and Back works. */
function usePath(): [string, (p: string, opts?: { replace?: boolean }) => void, number] {
  // State tracks path AND query; the returned path is the pathname alone. Both halves matter:
  // the screen is decided by the pathname (a target carrying ?query must still resolve), but a
  // navigation that changes ONLY the query (edit search X → fresh composer, same /portal/new)
  // must still re-render — a pathname-only state would be unchanged and React would bail out,
  // leaving the old screen instance (and its ?search-keyed mount) on screen under the new URL.
  const [loc, setLoc] = useState(() => window.location.pathname + window.location.search)
  useEffect(() => {
    const on = () => setLoc(window.location.pathname + window.location.search)
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [])
  // NAVIGATING TO WHERE YOU ALREADY ARE IS STILL A REQUEST, AND IT HAD NO EFFECT.
  //
  // Press "New clearance" from a submitted clearance and nothing happened: `go` computed a location byte-
  // identical to the current one, React bailed out of `setLoc`, and even had it re-rendered the composer's
  // key was '' before and '' after, so it reconciled in place with `submitted` intact. The user sat on
  // "Clearance started" and had to visit another screen and come back.
  //
  // The earlier fix addressed the sibling case — a query CHANGE (edit search X → fresh composer) — and
  // correctly; it just does not reach a navigation that changes neither path nor query. A monotonic nonce
  // in the state makes "go here again" a distinct render, and it is folded into the screen key below, so
  // this works for every screen rather than only the composer.
  const [visit, setVisit] = useState(0)
  const go = (p: string, opts?: { replace?: boolean }) => {
    // THE GUARD SITS HERE BECAUSE THIS IS THE FUNNEL. Every nav item, every in-screen link and every
    // redirect goes through this one function, so asking here covers the ones nobody has written yet.
    // A `replace` navigation is exempt: those are corrections the app makes to its own URL (the bare
    // /portal/result redirect), never a user leaving a page, and prompting on one would be baffling.
    if (!opts?.replace && !confirmDiscard('Leave this page?')) return
    if (opts?.replace) window.history.replaceState(null, '', p)
    else window.history.pushState(null, '', p)
    const u = new URL(p, window.location.origin)
    const next = u.pathname + u.search
    // Only a REPEAT of the same location needs the nonce. Bumping it on every navigation would remount
    // screens that were going to remount anyway, throwing away scroll position for nothing.
    if (next === loc && !opts?.replace) setVisit((n) => n + 1)
    setLoc(next)
  }
  return [loc.replace(/\?.*$/, ''), go, visit]
}

function NavList({
  entries,
  current,
  go,
  collapsed,
  counts,
}: {
  readonly entries: readonly NavEntry[]
  readonly current: ScreenId | null
  readonly go: (p: string) => void
  /** A number beside an entry: the Watch list's filings with an unread change. Zero is not drawn. */
  readonly counts?: Readonly<Partial<Record<ScreenId, number>>>
  readonly collapsed: boolean
}) {
  // A PARENT THAT IS OPEN CLOSES ON A SECOND CLICK, and opens again on a third — a toggle both ways, as
  // the board behaves. Only the fold changes: the page you are on stays where it is. Leaving the group
  // forgets the fold, so coming back to it opens it.
  const [folded, setFolded] = useState<string | null>(null)
  const within = (id: string): boolean => current === id || (current?.startsWith(id + '.') ?? false)
  useEffect(() => {
    if (folded !== null && current !== folded && !(current?.startsWith(folded + '.') ?? false)) setFolded(null)
  }, [current, folded])
  return (
    <>
      {entries.map((e) => {
        const active = within(e.id)
        const open = Boolean(e.children) && active && folded !== e.id
        return (
          <div key={e.id}>
            <button
              type="button"
              className={`nav-item${active ? ' active' : ''}`}
              onClick={() => {
                // Collapsed to icons there is no fold to show, so the item keeps navigating.
                if (e.children && active && !collapsed) { setFolded(open ? e.id : null); return }
                setFolded(null)
                go(e.path)
              }}
              aria-current={active ? 'page' : undefined}
              aria-expanded={e.children && !collapsed ? open : undefined}
              title={collapsed ? e.label : undefined}
            >
              <Icon name={e.icon} />
              {collapsed ? null : <span>{e.label}</span>}
              {!collapsed && (counts?.[e.id] ?? 0) > 0 ? <span className="nav-count">{counts?.[e.id]}</span> : null}
            </button>
            {/* Sub-items reveal under their parent when it is active, per the design. */}
            {e.children && open && !collapsed ? (
              <div className="nav-sub">
                {e.children.map((c) => (
                  <div key={c.id}>
                    {c.groupLabel ? <div className="eyebrow nav-group">{c.groupLabel}</div> : null}
                    <button
                      type="button"
                      className={`nav-item${current === c.id ? ' active' : ''}`}
                      onClick={() => go(c.path)}
                      aria-current={current === c.id ? 'page' : undefined}
                    >
                      <span>{c.label}</span>
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )
      })}
    </>
  )
}

export type ShellContext = {
  readonly me: Me
  /** The company in view, or null for "All companies". Only a person who can see several companies. */
  readonly owner: string | null
  /**
   * Set the company in view — the same value the sidebar switcher sets.
   *
   * Exposed so a screen can offer the choice where the decision is being made (New clearance opens with
   * "who is this for"), without a second source of truth: this narrows what is already permitted and is
   * never a request field. The server stamps identity from the verified sign-in, and a body that named
   * an owner would be a tenancy hole, not a convenience.
   */
  readonly setOwner: (owner: string | null) => void
  /**
   * Ask for the company list again.
   *
   * The roster is fetched once when the shell mounts and does not poll, which is right for a list that
   * changes when somebody makes it change and never on its own. It made exactly one screen impossible:
   * creating a company and then selecting it, because the shell's list would not contain the key the
   * create had just written. The company would be selected, the rail would show its slug rather than its
   * name, and the picker would not list it at all — a finished feature that looks broken on the one path
   * it exists for.
   *
   * A screen that CHANGES the list calls this. Nothing polls it.
   */
  readonly refreshCompanies: () => void
  /**
   * A company's DISPLAY NAME, from its account key. The one resolver in the app.
   *
   * The portal is keyed by slug and read by people: `vantor` is a route parameter, "Vantor Labs"
   * is the client. Before this existed only the sidebar switcher resolved a name, and only for staff
   * (it read the staff-only roster) — so the same company read "Foxglade Interactive" in the rail and
   * "foxglade" in the heading beside it, and a client, who had no name source at all, saw the slug
   * everywhere. Two sources, two answers, one entity.
   *
   * Falls back to the key, never to a blank: a name we do not have is a cosmetic gap, an empty label
   * where a company should be is a broken screen. `null` is the "All companies" view.
   *
   * NEVER use the result as a value. Requests, `<option value>` and grouping keys stay keyed by key.
   */
  readonly ownerName: (key: string | null) => string
  /**
   * Every company this identity may act for, keyed.
   *
   * Resolved HERE because the shell already holds both sources — the roster it fetched for the
   * switcher, and a client's own grants off `me` — so a screen that needs the list costs no request.
   * Home needs it and cannot derive it from the run list: a company with no clearances yet has no
   * run to be derived from, and a set-up-but-unused owner vanishing from the list is precisely the one
   * a person is most likely to be looking for.
   */
  readonly ownerKeys: readonly string[]
  /**
   * Which organisation a company belongs to — its key, or null when the server did not say.
   *
   * A company sits in exactly one organisation; that constraint is the server's. Resolved here from the
   * same two sources as the names — a person's own grants off `me`, the roster for someone who can see
   * the whole install — so the switcher, the pick panel and the chips group the same company under the
   * same heading.
   */
  readonly orgOf: (key: string) => string | null
  /**
   * The organisations this person can SEE, in the server's order. More than one is what turns the
   * switcher's group headings on and the top bar's organisation label off.
   */
  readonly organisations: readonly Organisation[]
  /**
   * The three facts about a company — what it sells, how many marketplaces, which territories.
   *
   * `undefined` for a company we hold no facts about, which the pick panel renders as a company with a
   * name and no line under it. That is the fresh-install case and a newly created company, not an error.
   */
  readonly factsFor: (key: string) => CompanyFacts | undefined
  readonly go: (path: string, opts?: { replace?: boolean }) => void
  /**
   * Bumped when someone navigates to the screen they are already on.
   *
   * Folded into the screen key, so "New clearance" pressed from a finished clearance is a fresh mount
   * rather than a no-op. A counter rather than a callback because the shell cannot know what any given
   * screen would need to reset, and should not have to.
   */
  readonly visit: number
  /**
   * Whether the sidebar is collapsed to icons right now.
   *
   * Screens need it for one reason: several of them tell a reader with no company selected to pick
   * one "at the top left", and with the sidebar collapsed there is no top left — an outside user read
   * that sentence, found nothing where it pointed, and stopped. A sentence about WHERE a control is has
   * to know whether that control is on screen, and only the shell knows.
   *
   * It is not a general licence for screens to lay themselves out around the chrome. This is the shell
   * answering a question about the shell, which a screen cannot answer and must not guess.
   */
  readonly sidebarCollapsed: boolean
  /**
   * The screen-share blur, and the one way to change it.
   *
   * Preferences draws the same eye button the top bar carries, and both are bound to THIS state. A second
   * copy — the class on the document, or the value read back from storage — would let the two buttons
   * disagree, and the next press of either would then be a click that appears to do nothing.
   */
  readonly blurNames: boolean
  readonly setBlurNames: (on: boolean) => void
}

/**
 * What a reader whose session has gone is told — ONE panel, whether the session was already gone when
 * they arrived or ended while they were working.
 *
 * It says nothing was lost, because that is the question a reader actually has and the honest answer:
 * a 401 never reached the server's write path.
 */
function SessionEnded() {
  return (
    <div className="screen">
      <div className="notice">
        <h1 style={{ fontSize: 19, margin: '0 0 8px' }}>Your session has ended</h1>
        <p style={{ margin: '0 0 12px', color: 'var(--text-muted)' }}>
          Nothing is wrong with this install and nothing has been lost — signing in again brings you
          straight back to your clearances.
        </p>
        {/* A real navigation, not a client-side route change: the session cookie is gone, so the
            server has to establish a new one before any screen can load. */}
        <a className="btn-primary" href="/portal" style={{ display: 'inline-block', textDecoration: 'none' }}>
          Sign in again
        </a>
      </div>
    </div>
  )
}

export function AppShell({ render }: { readonly render: (screen: ScreenId, ctx: ShellContext) => ReactElement }) {
  const [path, go, visit] = usePath()
  const [theme, toggleTheme] = useTheme()
  const [collapsed, setCollapsed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  // RESTORED, NOT A CONSTANT: a reload during a screen share must not bring the names back. Remembered in
  // this browser only (state/blurChoice.ts), and a browser that refuses storage simply starts it off.
  const [anon, setAnon] = useState(() => readBlurChoice(() => localStorage))
  const [avatarOpen, setAvatarOpen] = useState(false)
  const [owner, setOwner] = useState<string | null>(null)

  // SWITCHING COMPANY IS NOT A NAVIGATION, WHICH IS WHY IT NEEDED ITS OWN GUARD.
  //
  // It is a <select> in the sidebar, so it never touches `go` — and it is the exit the owner actually
  // hit: editing one company's Brand profile, switch to another, and every edit is gone with nothing said.
  // The wording names the switch rather than a page, because from the user's side nothing "left".
  const setOwnerGuarded = useCallback((next: string | null) => {
    if (!confirmDiscard('Switch company?')) return
    setOwner(next)
  }, [])

  // The browser-level half: reload, closing the tab, and the Cloudflare Access logout link, which is a
  // real <a> and so leaves the document without passing through `go`.
  useEffect(() => attachBeforeUnload(), [])
  const mobile = useIsMobile()

  // `me` is RELOADED after somebody creates a company, because a person's own company list arrives on it.
  // The shell therefore waits for the FIRST answer only: a reload keeps the answer it has on screen until
  // the new one lands, rather than blanking every screen for the length of a request.
  const { result: meResult, reload: reloadMe } = useLoad(() => api.me(), [])
  // THE WATCH LIST'S COUNT, loaded here with `me` and above every early return, so the hooks run in the same order
  // on every render. Asked again on each move, so reading a change lowers it on the next screen; asked only for a
  // person who may order clearances, the only people the Watch list is for.
  const mayWatch = meResult?.kind === 'ok' && canRun(meResult.value)
  const { result: watchRes } = useLoad(
    () => (mayWatch ? api.watchSummary() : Promise.resolve({ kind: 'notFound' as const })), [mayWatch, path, visit])

  // — subscribed for the life of the shell, which is the life of the app. The
  // unsubscribe matters in the test environment and under a remount, where a stale closure holding a
  // dead setState is the way this becomes a warning nobody reads.
  const [sessionEnded, setSessionEnded] = useState(false)
  useEffect(() => onSessionEnded(() => setSessionEnded(true)), [])

  // A SINGLE-OWNER IDENTITY IS ALWAYS IN THAT OWNER'S VIEW.
  //
  // `owner` starts null, meaning "no particular company", and for staff that is the real state they
  // begin in. For a client with exactly one grant it never was: there is no second world to be looking
  // at, and nothing renders a switcher for them. But every screen reads `ctx.owner` to decide what to
  // CALL the company, so a permanent null had them all falling back to "no owner in view" — which
  // is why a client's Clearances page was headed "Clearances" and the composer's context card printed
  // the account slug it had got from the server's echo instead of a name.
  //
  // Resolving it here rather than defending against null on every screen keeps one meaning for one
  // field. It changes nothing about tenancy: the account still travels as a query parameter the server
  // checks against the verified sign-in, and naming your own grant is not a claim taken on trust.
  //
  // DERIVED, NOT SET IN AN EFFECT, and that is not a style preference. An effect that calls setOwner
  // after mount re-renders the whole tree a beat after paint, which re-runs every screen's useLoad with
  // a changed account and refetches. On the Result screen that lands mid-measurement: the report frame
  // remounts while the embed bridge is settling its height, and the frame's slack oscillates between
  // two settled values. It showed up as render-check.mjs failing intermittently at 99px and 14px on
  // alternate runs — a real symptom of a redundant render, caught only because that check drives a
  // real browser.

  // The roster, fetched HERE rather than inside the switcher, because names are needed by every screen
  // and not only by the control that picks one. Asked only by a person whose grant is the whole install —
  // the one person who holds no named company list of their own. Everyone else carries their companies,
  // names and organisations on `me`, and asking would spend one of their 120/min on a request that adds
  // nothing.
  const readsRoster = meResult?.kind === 'ok' && meResult.value.allAccounts
  const { result: rosterResult, reload: reloadRoster } = useLoad(
    () => (readsRoster ? api.roster() : Promise.resolve({ kind: 'ok' as const, value: { companies: [] as readonly RosterCompany[], unreadable: [] } })),
    [readsRoster],
  )

  // Applied before any name can be drawn: the first render is the empty frame that waits for /me, so a
  // restored blur is on the document before the names arrive. Mirrored into storage from the one state,
  // whichever button changed it.
  useEffect(() => {
    document.documentElement.classList.toggle('anon-on', anon)
    writeBlurChoice(() => localStorage, anon)
  }, [anon])

  // Navigating closes the drawer; leaving it open over the new screen reads as a stuck menu.
  useEffect(() => {
    setDrawer(false)
    setAvatarOpen(false)
  }, [path])

  // THE TAB CARRIES THE INSTALLATION'S NAME once /me says what it is. index.html's title is the product's,
  // and stays the title of an installation that names nothing.
  const brandName = meResult?.kind === 'ok' ? meResult.value.brandName : PRODUCT_NAME
  // AND A COUNT AT ITS FRONT of this person's searches that ended while the tab was out of view, which goes
  // the moment the tab is looked at (board TabTitle, approved 2026-11-25). In view, never a count.
  const endedWhileHidden = useEndedWhileHidden(meResult?.kind === 'ok')
  useEffect(() => { document.title = tabTitle(brandName, endedWhileHidden) }, [brandName, endedWhileHidden])

  // THE WAIT IS NAMED, NOT LEFT BLANK. This frame stands for the whole of the /me round trip, and no
  // screen is mounted behind it — so a screen's own loading state cannot cover this window, however
  // careful that screen is. The list screen already had one and it never got the chance: what the
  // reader saw was this empty div, for the two to five seconds reported on production.
  //
  // The wording is About's, already shipped. A new sentence on a client surface is a design decision
  // and not this change's to make.
  if (!meResult) return <div className="screen"><p>Loading…</p></div>

  // ── — A SESSION THAT HAS GONE IS NOT AN ENROLMENT PROBLEM ────────────────
  //
  // Checked BEFORE the funnel below, because the funnel's reasoning does not cover it. That reasoning —
  // every non-ok says the same thing, so "no grants" and "not yours" cannot be told apart — is right for
  // the tenancy shapes and wrong for a 401: an unauthenticated caller learns only that they are
  // unauthenticated, which they already knew, so naming it is an oracle over nothing.
  //
  // What it replaced was not a vague message but a FALSE one. A reader whose session had expired was
  // told "You are signed in, but this address has not been enrolled for any account yet" — on the first
  // screen they meet, sending them to ask for an account they already have. Found by the owner on a
  // fresh install.
  //
  // ── — AND WHENEVER IT ARRIVES, NOT ONLY AT MOUNT ──────────────────────────
  //
  // `me` is loaded once with empty deps, so this branch alone answers only the reader who arrives with
  // no session. A session that ends MID-VISIT lands on some later screen's own load, and that screen
  // renders its own notice — "The settings could not be loaded just now" — which never says "sign in".
  // `sessionEnded` is the same answer for the same fact, announced from the one place every request
  // already funnels through (contract/api.ts), so it covers a load, a poll, a save and an admin action
  // alike. One panel, both paths: a second wording here would be a second answer to one event.
  if (sessionEnded || (meResult && meResult.kind === 'signedOut')) return <SessionEnded />

  if (!meResult || meResult.kind !== 'ok') {
    // Every REMAINING non-ok shape lands here, and every one of them says the same thing. That is on
    // purpose: distinguishing "you have no grants" from "that account is not yours" would be an existence
    // oracle on a page anyone signed in can reach.
    return (
      <div className="screen">
        <div className="notice">
          <h1 style={{ fontSize: 19, margin: '0 0 8px' }}>No clearances are available to you</h1>
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            You are signed in, but this address has not been enrolled for any company yet. Enrolment can
            be arranged — it is two-sided, so it needs doing in two places.
          </p>
        </div>
      </div>
    )
  }

  const me: Me = meResult.value
  const groups = navGroupsFor(me)
  const entry = screenForPath(path, me) ?? (path === '/portal' || path === '/portal/' ? HOME : null)
  // Whether the screen is one the avatar menu leads to, which the rail cannot highlight. The top bar then
  // says where you are: the title slot names the screen and the avatar draws active (avatarEntryOf).
  const personal = entry !== null && avatarEntryOf(entry.id, me) !== null

  // ONE name map, from both sources, resolved once. A client's own grants carry names on `me`; staff
  // reach every customer and take theirs from the roster. Neither source is per-screen, so neither is
  // consulted per-screen. While the roster is still in flight a staff member reads the key for a frame,
  // which is the same fallback a missing name gets — never a blank where a company should be.
  const names = ownerNameMap(me.accountNames, rosterResult?.kind === 'ok' ? rosterResult.value.companies : [])
  // One organisation's Generic is called what Generic is called; the key only says which one. A person
  // who can see several organisations has several Generics, so the name carries its organisation — two
  // rows both reading "Generic default" would be two different things saying the same words. The
  // switcher and the pick panel head their rows by organisation and name each Generic plainly
  // (companyRows.ts); everywhere else a Generic is named, it is named here.
  const ownerName = (key: string | null): string => {
    if (key === null || !isGenericKey(key)) return ownerNameFrom(names, key)
    const plain = ownerNameFrom(names, GENERIC_ACCOUNT)
    const org = orgOfGeneric(key)
    if (!org || me.organisations.length < 2) return plain
    return `${plain} · ${me.organisations.find((o) => o.key === org)?.name ?? org}`
  }

  // The same two sources and the same precedence, for the three facts that tell one company from
  // another in the pick panel. Parallel to the name map rather than folded into it: a company with no
  // facts is a company, a company with no name is a broken row.
  const facts = companyFactsMap(me.accountFacts, rosterResult?.kind === 'ok' ? rosterResult.value.companies : [])
  const factsFor = (key: string): CompanyFacts | undefined => facts[isGenericKey(key) ? GENERIC_ACCOUNT : key]

  // WHICH owners are offered is a separate question from what they are CALLED, and it is answered from
  // the roster's own key list — not from the keys of the name map. An account whose profile carries no
  // name contributes no entry to that map, and deriving the menu from it would make such an account
  // silently unselectable: a customer that exists, has runs, and cannot be picked.
  //
  // GENERIC, ONE PER ORGANISATION, FROM ONE LIST — the rule is on `switcherKeys` (shell/companyRows.ts),
  // where it can be driven rather than read.
  const ownerKeys: readonly string[] = switcherKeys(me, rosterResult?.kind === 'ok' ? rosterResult.value.companies : null)

  // Which organisation each of those companies sits in — the person's own grants first, the roster for
  // someone who can see the whole install. A company neither source places reads null and is grouped
  // under no heading: visibly unplaced, never filed under a guess.
  const rosterOrgs: Readonly<Record<string, string>> = Object.fromEntries(
    (rosterResult?.kind === 'ok' ? rosterResult.value.companies : []).flatMap((c) => (c.org ? [[c.key, c.org]] : [])),
  )
  const orgOf = (key: string): string | null => orgOfGeneric(key) ?? me.accountOrgs[key] ?? rosterOrgs[key] ?? null
  const organisations = me.organisations
  // A company just created reaches a person's list on `me` — their own companies, and which organisation
  // each sits in — and, for someone who can see the whole install, on the roster. Both are asked again.
  const refreshCompanies = (): void => {
    reloadMe()
    reloadRoster()
  }

  // NOBODY IS ASKED TO CHOOSE BETWEEN ONE THING AND ITSELF.
  //
  // This asked the wrong question for a long time. It keyed on how many companies the LOGIN was granted,
  // so it fired for a client holding one and never for the person running the install — who holds all of
  // them, and was therefore asked to pick from a list of one on every screen of a one-company install.
  //
  // Asked of the company list itself, it is right for both: a client with one grant has one, and a fresh
  // install has one because Generic ships with every install and is a company like any other. While the
  // roster is still in flight the list is empty and nothing is auto-selected, which is the same one-frame
  // tolerance the name resolution already carries.
  // A ROSTER THAT FAILED IS NOT A ONE-COMPANY INSTALL. With the list missing, the one company left is
  // Generic, and selecting it narrowed every screen to Generic's clearances with nothing said: measured on
  // the test portal, twenty-five names became one. So nothing is chosen for the reader then — they stay on
  // All companies and see every clearance, each company named by its key where its name did not arrive.
  const rosterFailed = readsRoster && !!rosterResult && rosterResult.kind !== 'ok'
  const sole = !rosterFailed && ownerKeys.length === 1 ? ownerKeys[0] ?? null : null

  // What every screen means by "the company in view": the switcher's choice, or the only one there is.
  const ownerInView = owner ?? sole
  // The Watch list's count, from the summary loaded beside `me` above: the filings with an unread change in the
  // company in view, or in every company when none is.
  const watchSummary = watchRes?.kind === 'ok' && watchRes.value.watching ? watchRes.value : null
  const navCounts = { watch: watchSummary ? watchSummary.rows.filter((r) => r.unread > 0 && (ownerInView === null || runKey(r) === ownerInView)).length : 0 }

  const body = entry
    ? render(entry.id, { me, owner: ownerInView, setOwner: setOwnerGuarded, refreshCompanies,
        ownerName, ownerKeys, orgOf, organisations, factsFor, go, visit, sidebarCollapsed: collapsed,
        blurNames: anon, setBlurNames: setAnon })
    : // An unknown path and a staff-only path a client typed both land here, indistinguishably.
      <div className="screen">
        <div className="empty">
          <p>That page does not exist.</p>
          <button type="button" className="nav-item" style={{ width: 'auto', margin: '0 auto' }} onClick={() => go(HOME.path)}>
            Back to {HOME.label}
          </button>
        </div>
      </div>

  // Staff always get the switcher (their reach is the roster, not a named list); a client gets one only
  // when their grant actually covers more than one company.

  // WHO YOU SIGNED IN AS — where the portal actually knows. Staff are the operator, read from the brand
  // seam rather than written here (: the literal was one deployment's firm name, shipped to every
  // fork); a client with exactly one grant is that company. A client with several is a firm whose own
  // name this portal has never been told, and naming one of their clients instead would be worse than
  // staying quiet. Null ⇒ the block is not rendered at all; see the identity corner below — so a staff
  // identity on a deployment that sent no brand renders nothing here rather than an empty label.
  // THE ORGANISATION, FOR EVERYONE. One slot, one meaning.
  //
  // It used to render the organisation for staff and the COMPANY for a client holding one grant — one
  // label over two different nouns, so it was true for staff and false for the commonest client case.
  // The company is already named in the rail and in the page heading; a client loses nothing here, and
  // the dual meaning goes with it.
  //
  // Null ⇒ the block is not rendered at all, so an install that was sent no organisation name shows
  // nothing rather than an empty label.
  //
  // AND ONLY FOR A PERSON WHO CAN SEE EXACTLY ONE. Somebody who can see two organisations is inside
  // neither of them in particular, and naming one would tell them the screen is scoped to it when it is
  // not. So the slot has two cases and the second is empty: one organisation, its name; several, nothing.
  // It never shows a company and it is never a control — there is no organisation switcher.
  //
  // Read off `organisations`, which the server resolves, and never off the brand setting. The brand is
  // one name for the whole install; on a hosted install holding unrelated organisations it would print
  // the operator's name over a customer's screens.
  const accountName = organisations.length === 1 ? (organisations[0]?.name || null) : null
  const grouped = pickerGroups(ownerKeys, orgOf, organisations, ownerName, factsFor)

  return (
    <div className="app">
      {mobile && drawer ? <button type="button" className="scrim" aria-label="Close menu" onClick={() => setDrawer(false)} /> : null}

      <nav className={`sidebar${collapsed && !mobile ? ' collapsed' : ''}${drawer ? ' open' : ''}`} aria-label="Main">
        <div className="sidebar-head">
          <button
            type="button"
            className="nav-item"
            style={{ padding: '4px 6px' }}
            onClick={() => go(HOME.path)}
            aria-label={`${wordmarkFor(me.brandName)} — go to ${HOME.label.toLowerCase()}`}
          >
            <Logo markOnly={collapsed && !mobile} brandName={me.brandName} />
          </button>

          {/* COMPANY LIVES HERE, in the rail, above the navigation it filters.
              It sat in the top bar briefly and the placement was wrong: up there it read as a sibling
              of the screen title, when what it actually is is the thing every item below it is scoped
              to. Next to the nav, the relationship is the layout. What the top-bar version got right
              was the WEIGHT, and that is kept — it is bold and full-size here, not a 13px form control
              under a 9.5px label.
              ACCOUNT is no longer in this block: it is fixed identity, not a filter, so it moved beside
              the avatar where identity belongs. The two nouns stay rigidly apart (see the header), and
              now they are in different regions entirely, which says it more plainly than a label could. */}
        </div>

        {/* ── THE SIDEBAR, IN TWO GROUPS, WITH THE SWITCHER BETWEEN THEM ────────────────────────────
            The switcher used to float above the whole nav, governing an unstated subset of it — so the
            only way to know whether picking a company changed a screen was to pick one and watch.
            Drawn as the HEADER OF THE GROUP IT GOVERNS, its reach is simply visible: everything printed
            beneath it is about one company, everything above spans the account.

            The split is read off each entry's `scope`, never off role. Both groups are identical for
            everyone who signs in — what differs is how many companies they hold, and quantity is a
            rendering decision. */}
        <div className="sidebar-scroll">
          <NavList entries={groups.account} current={entry?.id ?? null} go={go} collapsed={collapsed && !mobile} />

          {groups.owner.length ? (
            <div style={{ marginTop: 18 }}>
              {collapsed && !mobile ? (
                // Collapsed to icons there is no room for a control, and a switcher that silently
                // disappeared would leave the group below it looking unscoped. A rule stands in for it:
                // the boundary survives even when the label cannot.
                <div style={{ height: 1, background: 'var(--border-hairline)', margin: '0 8px 12px' }} />
              ) : (
                // THE SWITCHER ALWAYS RENDERS. It used to appear only for an identity holding more than
                // one company, which meant a fresh install had no control at all and one materialised
                // later, when a second company was added — and a control that appears by itself reads as
                // a bug rather than as a simplification.
                //
                // There is also never nothing to list: Generic ships with every install and is a company
                // like any other, so the empty state this condition was protecting against cannot occur.
                // With exactly one company the switcher opens on it, and nobody is asked to choose
                // between one thing and itself.
                <div style={{ marginBottom: 10 }}>
                  <div className="eyebrow">Company</div>
                  <BrandOwnerSwitcher
                    grouped={grouped}
                    value={ownerInView}
                    onChange={setOwnerGuarded}
                    onAdd={canManage(me) ? () => go(NEW_COMPANY_PATH) : undefined}
                  />
                </div>
              )}
              <NavList entries={groups.owner} current={entry?.id ?? null} go={go} collapsed={collapsed && !mobile} counts={navCounts} />
            </div>
          ) : null}
        </div>

        {/* PINNED TO THE BOTTOM, outside the list that scrolls, just above Collapse — where every board
            draws Connect your AI. On a phone there is no Collapse, and it still closes the drawer. */}
        {groups.foot.length ? (
          <div className="sidebar-pinned">
            <NavList entries={groups.foot} current={entry?.id ?? null} go={go} collapsed={collapsed && !mobile} />
          </div>
        ) : null}

        {!mobile ? (
          <div className="sidebar-foot">
            <button type="button" className="nav-item" onClick={() => setCollapsed((c) => !c)}>
              <Icon name="panel-left" />
              {collapsed ? null : <span>Collapse</span>}
            </button>
          </div>
        ) : null}
      </nav>

      <main className="main">
        <header className="topbar">
          {mobile ? (
            <button type="button" className="icon-btn" aria-label="Open menu" onClick={() => setDrawer(true)}>
              <Icon name="menu" />
            </button>
          ) : null}
          {/* THE TITLE NAMES THE SCOPE YOU ARE IN, NOT THE SCREEN YOU ARE ON.
              The screen name earned nothing up here — the sidebar already highlights the active item, so
              the top bar spent its largest text repeating it. What it says instead is read off the
              screen's own `scope`, the same field that decides which side of the switcher it sits on:
              an owner-scoped screen names the company, an account-scoped one names the account.
              THAT IT VARIES IS THE POINT. Home and Clearances span everything the account holds and
              deliberately ignore the switcher, so naming one company over them would be actively
              misleading — it would assert a filter that is not being applied. Below the line the title
              and the switcher agree, because there the switcher is what chose it.
              AND ON AN ACCOUNT-SCOPED SCREEN IT SAYS NOTHING. It used to say `accountName`, which was
              the COMPANY for a client holding one grant — so the bar named a company over Home, which
              spans all of them. With that slot now carrying the ORGANISATION for everyone, repeating it
              here would print one name twice on one bar, which is how a label stops being read.
              Screens keep their own heading in the body, so nothing is lost to a screen reader.
              EXCEPT WHERE THE RAIL HIGHLIGHTS NOTHING. A screen the avatar menu leads to — People and
              the two forms it opens, Preferences, the installation's settings, About — is not in the
              rail, so the one thing that said where you were was missing. There the slot names the
              screen, in its entry's own label, and the avatar below draws active. Only a company name
              is marked for the blur; a screen's name is not a name anyone needs hidden. */}
          <h1 data-anon={personal ? undefined : 'mark'}>
            {!entry ? 'Not found' : personal ? entry.label : scopeOf(entry.id) === 'owner' ? ownerName(ownerInView) : ''}
          </h1>

          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 4, position: 'relative' }}>
            {/* ACCOUNT — who you signed in as. It belongs up here, at the far right beside the avatar,
                because that is the identity corner: it is not selectable, it never changes while you
                are signed in, and putting it next to the person's own initials says "this is you"
                without a sentence. It used to sit in the rail directly above the company control,
                where two adjacent bold values under two 9.5px labels invited exactly the conflation
                the header of this file warns about.
                The label stays. Different regions already separate the two nouns, but a bare bold word
                beside an avatar could still be read as a company by someone who has not been told.

                RENDERED ONLY WHEN THERE IS A TRUE ANSWER. This used to print `accounts[0]` for any
                client, which is right for the ordinary case — one grant, and the account IS the brand
                owner — and false for a firm holding three: it picked one of their CLIENTS at random and
                labelled it their identity. Invisible while the company lived in a select in the
                rail; unmissable now that the two sit at either end of one bar. A firm's own name is not
                a fact this portal holds, so the honest move is to say nothing and let the avatar menu
                (which carries the signed-in address) answer "who am I". */}
            {!mobile && accountName ? (
              <div style={{ textAlign: 'right', marginRight: 8, minWidth: 0 }}>
                <div className="eyebrow">Organisation</div>
                <div
                  style={{ fontWeight: 700, color: 'var(--text-strong)', fontSize: 14, lineHeight: 1.2, whiteSpace: 'nowrap' }}
                  data-anon="mark"
                >
                  {accountName}
                </div>
              </div>
            ) : null}
            <button
              type="button"
              className="icon-btn"
              aria-pressed={anon}
              aria-label="Blur names for screen sharing"
              title="Blur names for screen sharing"
              onClick={() => setAnon((a) => !a)}
            >
              <Icon name={anon ? 'eye-off' : 'eye'} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-pressed={theme === 'dark'}
              aria-label="Switch light or dark theme"
              title="Switch light or dark theme"
              onClick={toggleTheme}
            >
              <Icon name="theme" />
            </button>
            <button
              type="button"
              className="icon-btn avatar"
              aria-haspopup="menu"
              aria-expanded={avatarOpen}
              aria-label="Settings and about"
              // ACTIVE ON THE SCREENS IT LEADS TO, the way a rail item is on its own: `personal` above.
              aria-current={personal ? 'true' : undefined}
              onClick={() => setAvatarOpen((o) => !o)}
            >
              {initials(me.email)}
            </button>

            {avatarOpen ? (
              <div className="float" role="menu" style={{ position: 'absolute', right: 0, top: 40, width: 240, padding: 6, zIndex: 50 }}>
                <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border-hairline)' }}>
                  <div className="eyebrow">Signed in as</div>
                  <div style={{ fontSize: 13, wordBreak: 'break-all' }} data-anon="mark">
                    {me.email}
                  </div>
                  {/* What this person may DO, in the words People prints — never a role noun. It sits
                      beside the address because it answers a question about the person, not about
                      any company they hold. */}
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                    {permissionsPhrase(me.permissions)}
                  </div>
                </div>
                {/* The only door to Preferences: it is a hidden entry in nav.config, kept routable
                    precisely so this link resolves. "Profile" was dropped from the label — with Brand
                    profile now a top-level screen of its own, promising one here would send a person
                    looking for their brand's settings to the wrong page. */}
                {/* PREFERENCES AND ADMIN LIVE HERE, and they are MAPPED FROM DATA, not written out.
                    Admin moved off the sidebar because it belongs to the PERSON rather than to either
                    scope — in the sidebar it would have had to sit on one side of the company
                    switcher, claiming to be account-scoped or owner-scoped when it is neither.
                    Rendering the list rather than guarding literals with a permission test is this
                    file's own rule (nav.config's header): a JSX guard puts the gate back in markup, and
                    the source scan that checks every navigation target resolves cannot see one — it
                    would read a manage-only path as a dead link, and be right to. Someone without
                    Manage simply gets a shorter list, with no such path anywhere in the shell. */}
                {avatarMenuFor(me).map((e) => (
                  <div key={e.id}>
                    {e.groupLabel ? (
                      <div className="eyebrow nav-group" style={{ padding: '8px 10px 2px' }}>{e.groupLabel}</div>
                    ) : null}
                    <button type="button" className="nav-item" role="menuitem" onClick={() => go(e.path)}>
                      {e.label}
                    </button>
                  </div>
                ))}
                {/* — F47. NOT Cloudflare's endpoint directly: it does not exist
                    on local sign-in, which is what every fresh install runs, and a browser got a raw
                    {"error":"not_found"} instead of signing out. The portal resolves the mode. */}
                <a className="nav-item" role="menuitem" href="/portal/sign-out">
                  Log out
                </a>
              </div>
            ) : null}
          </div>
        </header>

        {/* A COMPANY FILE THE ROSTER COULD NOT READ is named, with the sentences Profile prints for a
            framework it cannot read (owner, 2026-09-18). Staff only: nobody else reads the roster. A
            roster that failed whole draws no notice of its own — see `sole` above for what it does draw. */}
        {readsRoster && rosterResult?.kind === 'ok' && rosterResult.value.unreadable.length ? (
          <div className="notice" role="status" style={{ margin: '12px 24px 0' }}>
            {rosterResult.value.unreadable.map((u) => (
              <p key={u.key} style={{ margin: '0 0 4px' }}>
                <span className="mono" data-anon="mark">{u.key}</span>{' '}
                <b style={{ color: 'var(--tone-high)' }}>This company&rsquo;s framework could not be read.</b>{' '}
                This needs an administrator to look at it.
              </p>
            ))}
          </div>
        ) : null}
        {body}
      </main>
    </div>
  )
}

/**
 * Which company's world you are looking at.
 *
 * It knows nothing about who is signed in, and that is the point of this shape. It is handed the rows
 * the pick panel draws — grouped, ordered and tagged by ONE function — so its labels, its order and its
 * headings cannot drift from the panel beside it.
 *
 * GROUP HEADINGS ARE `<optgroup>`s, and they appear only for a person who can see more than one
 * organisation. The control stays a native select: it is the most load-bearing piece of context on the
 * page, and a native control is the one every keyboard, screen reader and phone already knows how to
 * open. The pick panel's card draws Generic's Default tag as a pill; an option holds text only, so here
 * the tag is the word after the name, from `switcherLabel`, beside the rows it labels.
 */
/**
 * The value `+ New company` carries in the switcher. Never a company key — company keys are slugs, and a
 * colon is not in the slug alphabet — so choosing it can only ever mean the action.
 */
const NEW_COMPANY_OPTION = ':new-company'

function BrandOwnerSwitcher({
  grouped,
  value,
  onChange,
  onAdd,
}: {
  readonly grouped: { readonly headings: boolean; readonly groups: readonly CompanyGroup[] }
  readonly value: string | null
  readonly onChange: (v: string | null) => void
  /** Absent ⇒ no create action. Someone without Manage never gets one. */
  readonly onAdd?: (() => void) | undefined
}) {
  const option = (r: CompanyRow) => (
    <option key={r.key} value={r.key}>
      {switcherLabel(r)}
    </option>
  )

  return (
    <select
      value={value ?? ''}
      // CHOOSING `+ New company` IS NOT A SWITCH. The select is controlled, so the value it shows stays the
      // company in view; the action goes through the guarded navigation like every other way into the
      // create screen, and an unsaved edit is asked about there.
      onChange={(e) => (e.target.value === NEW_COMPANY_OPTION ? onAdd?.() : onChange(e.target.value || null))}
      aria-label="Company"
      // BLURRED WITH THE REST. It shows the company in view on every screen, so a screen share with the
      // blur on read every name off the list except the one in the rail.
      data-anon="mark"
      style={{
        width: '100%',
        marginTop: 4,
        padding: '6px 9px',
        borderRadius: 8,
        border: '1px solid var(--border-hairline)',
        background: 'var(--surface-raised)',
        // Set at the weight of a heading rather than of a form field. This is the single most
        // load-bearing piece of context on the page — which client's world you are looking at — and at
        // the browser's default select type it read as a filter dropdown somebody had left in the rail.
        fontSize: 15,
        fontWeight: 700,
        color: 'var(--text-strong)',
      }}
    >
      <option value="">{ALL_OWNERS}</option>
      {grouped.groups.map((g) =>
        grouped.headings && g.org ? (
          <optgroup key={g.org.key} label={g.org.name}>
            {g.rows.map(option)}
          </optgroup>
        ) : (
          g.rows.map(option)
        ),
      )}
      {/* THE OWNER'S PLACEMENT (2026-09-11): the same menu a person opens to pick a company, so making one
          is one click from every screen, whether or not a company is selected. The pick panel and the
          Company profile keep theirs. */}
      {onAdd ? (
        <option value={NEW_COMPANY_OPTION} data-action="new-company">+ New company</option>
      ) : null}
    </select>
  )
}

const initials = (email: string): string => {
  const name = email.split('@')[0] ?? ''
  const parts = name.split(/[._-]+/).filter(Boolean)
  const letters = parts.length >= 2 ? `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}` : name.slice(0, 2)
  return letters.toUpperCase()
}
