// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// Navigation is DATA, not JSX.
//
// This is the seam that decides whether the next surface is an extension or a rewrite. A new one must
// land as entries in this array plus screens, with no edit to the sidebar, the drawer, the breadcrumb,
// the active-state logic or the mobile layout.
//
// A sidebar written as JSX with `{permissions.manage && <NavItem …/>}` cannot do that: every new
// surface touches the shell, and the gate ends up smeared across markup. Here, gating is one field.

import type { Permissions } from '../contract/api.ts'

/**
 * The narrowest shape every function here takes: what the reader may DO.
 *
 * It replaces a `Role` argument, and the difference is not cosmetic. A role was one word standing for a
 * bundle of unrelated allowances, so a screen gated on it inherited every other thing that word implied;
 * a permission is the single allowance the entry actually needs, named.
 *
 * `allAccounts` is the one fact here that is not a permission: whether the reader sees everything, which
 * is what the server asks before it serves the installation's own settings. Absent reads as no.
 */
export type Viewer = { readonly permissions: Permissions; readonly allAccounts?: boolean }

/**
 * Screen ids, and why the dots are where they are.
 *
 * Active-state highlighting is a DOT-PREFIX match (`current === id || current.startsWith(id + '.')`,
 * AppShell). That makes an id's dot structure a behavioural claim, not a naming convention: any entry
 * whose id is a dot-prefix of the current screen lights up.
 *
 * The old scheme filed the company screens under `settings.*` alongside `settings` itself, so
 * standing on `settings.profile` highlighted the Settings parent — a top-level item claiming to be the
 * page you are on when it is not. The fault was a parent that was a PAGE of its own with other pages
 * filed under it.
 *
 * `brand` is a parent of the other kind: Company settings, a group whose pages are exactly its three
 * children and which has no page of its own (its address lands on Profile). Lighting it while on one of
 * them is true, the way `admin` lights for Global config. What must stay outside the prefix is anything
 * that is NOT one of the company's settings — which is why making a company is `new-company` and not
 * `brand.new`: under the prefix, Company settings would claim a page about a different company. A test
 * pins both halves.
 */
export type ScreenId =
  | 'home'
  | 'clearances'
  | 'watch'
  | 'new'
  | 'ai'
  | 'result'
  // One accepted order's receipt, reached from Start and from its Clearances row (/portal/orders/<reference>).
  | 'order'
  | 'preferences'
  | 'about'
  // People — a setting of the installation, reached from the avatar menu rather than from the rail.
  | 'people'
  // …and the form it opens. A dot-child of People, and like People it is off the rail.
  | 'people.add'
  // …and the form that CHANGES one, which is the same form filled in. Off the rail for the same reason.
  | 'people.modify'
  // Company settings, and the three pages it opens into (see above)
  | 'brand'
  | 'brand.profile'
  | 'brand.projects'
  | 'brand.searches'
  // making a company — deliberately outside the `brand.` prefix (see above)
  | 'new-company'
  // an organisation's own register key, reached from the New clearance line (screens/RegisterKey.tsx)
  | 'register-key'
  // administration — dot-scoped under a real parent that SHOULD highlight for them
  | 'admin'
  | 'admin.config'

export type NavEntry = {
  readonly id: ScreenId
  readonly label: string
  /** URL path under /portal. The SPA reads window.location, so these are real, linkable URLs. */
  readonly path: string
  /** Lucide icon name. Resolved by the shell — this file stays free of imports it does not need. */
  readonly icon: string
  /**
   * Omitted ⇒ visible to everyone who can sign in, which is what ACCESS already means. Present ⇒ only a
   * person holding that permission sees the entry, and only they route to it.
   *
   * One gate, not a list. Nothing here needs two, and a list would invite an entry that reads "either of
   * these will do" — which is a rank wearing a permission's clothes.
   *
   * `'everything'` is the one gate that is not a permission: the reader sees everything. It is what the
   * server asks before it serves the installation's own settings, and an entry that asked Manage instead
   * was offered to a manager of one organisation and opened on "This page is not available."
   */
  readonly needs?: keyof Permissions | 'everything'
  /** Sub-entries revealed when the parent is active. */
  readonly children?: readonly NavEntry[]
  /**
 * A heading above a group of children.
 *
 * It read as the operator's own name until. NAV is static module data and the brand seam is a
 * runtime value off /portal/api/me, so the choice was to thread runtime state into a constant or to
 * drop the name. Dropped: the divider sits above screens only a manager reaches, so the operator's name
 * on it was decoration, and decoration is a poor reason to make static data dynamic.
 */
  readonly groupLabel?: string
  /** Routable, but not listed in the sidebar. For screens reached from a row or a link. */
  readonly hidden?: boolean
  /**
   * This screen OWNS everything under its path — `/portal/result/<runId>/<mark>` is the run's screen.
   *
   * Without it, every entry owned its subtree, and an entry whose path is a prefix of a typed one
   * answered for addresses it knows nothing about: `/portal/admin/zzz`, `/portal/admin/people` and
   * `/portal/admin/roster` all rendered Global config, with the address bar keeping the path that was
   * asked for, while `/portal/zzz` got "That page does not exist" (measured on a published beta,
   * 2026-09-11). A guessed or stale address showing a legitimate-looking page is the defect; the 404
   * everywhere else is what makes it one. So a subtree is DECLARED, and everything else matches exactly.
   */
  readonly subtree?: boolean
  /**
   * WHAT THE COMPANY SWITCHER REACHES.
   *
   * `'account'` — the screen spans everything the account holds and IGNORES the switcher.
   * `'owner'`   — the screen is about one company, and the switcher chooses which.
   *
   * This is the field that makes the switcher's scope visible instead of mysterious. The sidebar draws
   * the switcher as the header of the `owner` group, so what it governs is everything printed beneath
   * it — above the line you review across everything, below it you configure and start work for one
   * owner. The top bar reads the same field: it names the scope you are in, the account or the owner.
   *
   * It is NOT a role test. Both groups are identical for everyone who signs in; what differs is how
   * many companies they hold, and quantity is a rendering decision, never a layout.
   */
  readonly scope?: 'account' | 'owner'
  /**
   * WHICH SIDE OF THE SWITCHER this item is drawn on, when that is not what its scope says.
   *
   * These were one field and they are two questions. `scope` answers what the top bar NAMES — the
   * account, or the selected company — and it is a fact about the screen. Which side of the line an
   * item sits on is a layout decision, and for one item the two answers differ: Connect your AI is
   * issued per identity, so the top bar must name the account, and the owner placed it last in the
   * rail (2026-09-17). Changing its scope to move it would have made the top bar print a company's
   * name over a page that has nothing to do with that company.
   *
   * Unset means the scope decides, which is what every other item wants and what this always did.
   *
   * `foot` is a third place: pinned to the bottom of the rail, just above Collapse, outside the list
   * that scrolls. Last in the list was not the same thing — on a tall screen it drew straight under
   * Company settings with the whole rail's empty height below it, and the boards draw it at the bottom.
   */
  readonly rail?: 'above' | 'below' | 'foot'
}

// ARRAY ORDER IS SIDEBAR ORDER — AppShell maps this straight into the nav list.
//
// ── THE LINE, AND WHY IT IS WHERE IT IS ──────────────────────────────────────────────────────────
// Everything with `scope: 'account'` comes first, then the company switcher, then everything with
// `scope: 'owner'`. THE LINE IS NAVIGATION: above it is the dashboard, below it is working on one
// company. It is NOT a statement about what the company filter reaches — Home sits above the line and
// its chips filter its rows, and Clearances sits below it and always filtered. Reading the line as the
// filter's boundary is what left the chips on Home changing nothing at all. The switcher stops being a filter of unknown reach and becomes the label on the group
// it governs.
//
// Clearances is above the line, with company as one more filter inside it. It is where Home hands
// off ("All clearances →") and Home is account-wide, so an owner-scoped Clearances would break that
// handoff at the seam — and a multi-brand user would have no single archive. It is also already the
// screen built for slicing: filter, sort, search, paging, families. One more filter costs it nothing;
// a second place to be confused about scope costs plenty.
export const NAV: readonly NavEntry[] = [
  // Home leads: it is where the portal opens and it answers "what is happening with my work" before
  // anything is clicked. It spans everything and stays above the line.
  { id: 'home', label: 'Home', path: '/portal/home', icon: 'panel-left', scope: 'account' },
  // PEOPLE, in the AVATAR MENU above Installation settings rather than in the rail (2026-09-10). Who reaches this
  // installation is a setting of the installation, not a place anyone works, so it sits with the other
  // settings. `hidden` keeps it routable and off the rail, and avatarMenuFor lists it. It is still not
  // about one company, so its scope stays 'account'; the top bar names the screen on it, as it does on
  // every screen the avatar menu reaches (avatarEntryOf). `needs: 'manage'` is the whole gate, and the
  // page itself lists only people whose access falls inside the viewer's own.
  { id: 'people', label: 'People', path: '/portal/people', icon: 'users', needs: 'manage', hidden: true, scope: 'account' },
  // Give access — reached from `+ Add a person` on People and from nowhere else, hence `hidden`. The same
  // permission as the page that opens it. The label is the screen's own title, which the top bar prints.
  { id: 'people.add', label: 'Give access', path: '/portal/people/add', icon: 'users', needs: 'manage', hidden: true, scope: 'account' },
  // Change or remove one — reached from a row's Modify on People, and from nowhere else. Which person
  // rides in `?email=`, the way Projects carries `?project=`: the address is data about the page, not a
  // place, and putting it in the path would put somebody's email in the browser history of a machine
  // they do not use. Same permission as the page that opens it, and the server narrows again anyway.
  { id: 'people.modify', label: 'Modify access', path: '/portal/people/modify', icon: 'users', needs: 'manage', hidden: true, scope: 'account' },

  // ── below the switcher: one company at a time ─────────────────────────────────────────────────
  // New clearance leads the group because it is the one ACTION here, and it is company-specific by
  // nature: a run is started for exactly one company, under that company's framework and defaults.
  // `needs: 'run'` — and the entry is ABSENT for a person without it, never present and refusing. A
  // control that only ever says no is worse than no control; someone who cannot start a clearance still
  // reaches every report for every company they can see, which is what access already means.
  { id: 'new', label: 'New clearance', path: '/portal/new', icon: 'plus-circle', needs: 'run', scope: 'owner' },
  // CLEARANCES MOVED DOWN HERE, and it is a correction rather than a preference: the screen has always
  // filtered its rows by the switcher's value while sitting in the group whose whole definition is that
  // the switcher does not reach it. It obeyed a control the layout said did not apply to it, and nothing
  // on the page said it was filtered. Below the line the two agree.
  { id: 'clearances', label: 'Clearances', path: '/portal/clearances', icon: 'layers', scope: 'owner' },
  // THE WATCH LIST FOLLOWS CLEARANCES, for anyone who may order clearances: the watching design approved for build on
  // 2026-12-14. It lists one company's watches at a time, so it sits below the line with Clearances. Owns its subtree:
  // the selected watch is in the path, /portal/watch/<id>.
  { id: 'watch', label: 'Watch list', path: '/portal/watch', icon: 'eye', needs: 'run', scope: 'owner', subtree: true },
  // Reached from a row, never from the sidebar — but it must still RESOLVE, or "Open the report" leads
  // to "That page does not exist." `hidden` keeps it out of the nav while keeping it routable; a screen
  // you can navigate to and a screen you can see in a menu are different questions.
  // OWNS ITS SUBTREE: the run, and the mark within it, are in the path — /portal/result/<runId>/<mark>.
  { id: 'result', label: 'Clearance', path: '/portal/result', icon: 'layers', hidden: true, subtree: true },
  // ONE ORDER'S RECEIPT, reached from Start and from the order's Clearances row, never from the sidebar. It owns its
  // subtree for the reason `result` does: the reference is in the path, /portal/orders/<reference>?account=<company>.
  // Its label is never drawn: the rail skips a hidden entry, and the top bar names only the avatar menu's screens. It
  // reuses the result screen's word rather than add one nobody approved.
  { id: 'order', label: 'Clearance', path: '/portal/orders', icon: 'layers', hidden: true, subtree: true },
  // About — the AGPL §13 source offer. `hidden`, and reached from the AVATAR MENU, which
  // renders on every screen: §13 wants the offer available wherever the user is, and the sidebar is
  // the WORK lane. A sidebar item would rank a licence notice above "New clearance" in the visual
  // hierarchy, which is not what it is for. `hidden` is what keeps it routable — routing is derived
  // from this array, so an entry removed to tidy the sidebar turns the menu link into a dead one.
  { id: 'about', label: 'About', path: '/portal/about', icon: 'info', hidden: true },

  // COMPANY SETTINGS, ONE RAIL ITEM THAT OPENS INTO THE COMPANY'S THREE PAGES. Three top-level items of
  // equal weight read as three places to work; they are one place with three pages, and the rail says so
  // by revealing them under their parent while one of them is open. The parent has no page of its own:
  // its address lands on Profile. Each child repeats `scope`, because the top bar reads the scope of the
  // screen you are on, and a child is what you are on. The ids and routes keep the `brand` spelling —
  // the rename is to what a reader sees, and a route is neither read nor renamed.
  {
    id: 'brand',
    label: 'Company settings',
    path: '/portal/brand',
    icon: 'settings',
    scope: 'owner',
    children: [
      { id: 'brand.profile', label: 'Profile', path: '/portal/brand/profile', icon: 'user', scope: 'owner' },
      { id: 'brand.projects', label: 'Projects', path: '/portal/brand/projects', icon: 'folder', scope: 'owner' },
      { id: 'brand.searches', label: 'Search templates', path: '/portal/brand/searches', icon: 'bookmark', scope: 'owner' },
    ],
  },
  // PINNED TO THE BOTTOM OF THE RAIL, above Collapse, where every board draws it (owner, 2026-09-18) —
  // not merely last in the list, which on a tall screen sat straight under Company settings. Its scope
  // stays 'account' — the two are different
  // questions and this is the item that proves it (owner's ruling, 2026-09-17). The connector is issued
  // per identity, so the top bar must name the account rather than whichever company is selected;
  // moving it by changing its scope would have printed a company's name over a page that has nothing to
  // do with that company. `rail` moves it and leaves the naming alone.
  //
  // THE LINE ITSELF DID NOT MOVE, and that was the ruling's other half. Every approved board draws the
  // switcher after Clearances, which would have put New clearance and Clearances above it; "All
  // companies" shows every clearance and choosing one filters that list, so Clearances belongs under
  // the control that filters it. The board is stale on that point and the rail is not.
  { id: 'ai', label: 'Connect your AI', path: '/portal/ai', icon: 'sparkles', scope: 'account', rail: 'foot' },
  // Creating a company. `hidden`, because it is reached from `+ New company` on the Company settings
  // pages, the pick panel and the switcher — routing is DERIVED from this array, so the entry is what
  // makes those buttons work, not what puts it in the rail.
  //
  // NOT `brand.new`: under that prefix the Company settings item would light up over a page for making a
  // different company (see the ScreenId note above).
  //
  // NO `scope`. An 'owner'-scoped id prints the SELECTED company's name in the top bar, which over a
  // page for making a different one is the conflation this whole family exists to remove. Scope-less
  // reads as 'account', which is right: the page belongs to the installation, not to a company.
  //
  // `needs` rather than a check in the markup, per this file's opening rule. It is the same permission
  // as the control that opens it — the people who may manage.
  { id: 'new-company', label: 'New company', path: '/portal/brand/new', icon: 'plus-circle', needs: 'manage', hidden: true },
  // Off the rail: Manage is not enough on its own (it must cover the whole organisation), so it is reached from the
  // New clearance line, which links it only for a person who can use it.
  { id: 'register-key', label: 'Register key', path: '/portal/register-key', icon: 'settings', needs: 'manage', hidden: true },

  // Administration, reached from the AVATAR MENU rather than the sidebar — it is rare, it is not part of
  // the work lane, and it belongs to the person rather than to either scope. `hidden`, not deleted:
  // routing is DERIVED from this array, so removing the entries would not tidy the sidebar, it would
  // turn the avatar menu's links into dead ones.
  //
  // People is not in this group. It needs Manage, and the avatar menu lists it above Installation settings by its
  // own id, so its route and its dot-child stay as they were. What remains here is the installation's own
  // settings, which is genuinely rare and genuinely global — and so gated on what the server asks before
  // serving them, seeing everything. Manage acts inside what a person can see, and a manager of one
  // organisation cannot see the installation.
  {
    id: 'admin',
    label: 'Admin settings',
    path: '/portal/admin',
    icon: 'settings',
    needs: 'everything',
    hidden: true,
    children: [
      { id: 'admin.config', label: 'Installation settings', path: '/portal/admin/config', icon: 'server', needs: 'everything' },
    ],
  },

  // Reached from the avatar menu only — hence `hidden`, not deleted. Routing is DERIVED from this array,
  // so removing the entry would not "take it out of the sidebar", it would turn the avatar menu's link
  // into a dead one. TOP-LEVEL and role-less on purpose: as a child of `admin` (which is staff-gated) it
  // would stop routing for every client, which is precisely who needs it most.
  { id: 'preferences', label: 'Your preferences', path: '/portal/preferences', icon: 'sliders', hidden: true },
]

const holds = (who: Viewer, gate: NonNullable<NavEntry['needs']>): boolean =>
  gate === 'everything' ? who.allAccounts === true : who.permissions[gate]
const visible = (e: NavEntry, who: Viewer): boolean => !e.needs || holds(who, e.needs)

/**
 * The nav tree as one person sees it. Hidden entries are absent, not disabled.
 *
 * `hidden` applies at BOTH levels. It used to be filtered on top-level entries only, so a hidden child
 * would have been listed in the sidebar anyway — a latent bug that had never fired because no child was
 * hidden yet. It fires the moment one is, and "routable but unlisted" is a shape this file promises.
 *
 * `entries` exists so that clause can be TESTED. Nothing in NAV is a hidden child today, so a test over
 * the real array asserts `undefined !== true` and passes just as happily with the child filter deleted —
 * which is exactly what it did before this parameter existed. Production callers pass one argument.
 */
export function navFor(who: Viewer, entries: readonly NavEntry[] = NAV): readonly NavEntry[] {
  return entries.filter((e) => visible(e, who) && !e.hidden).map((e) =>
    e.children ? { ...e, children: e.children.filter((c) => visible(c, who) && !c.hidden) } : e,
  )
}

/**
 * The sidebar in two groups, with the company switcher belonging between them.
 *
 * The split is read off `scope`, never off a permission and never off a hardcoded id list — so adding a screen
 * puts it on the correct side of the switcher by declaring one field, and cannot put it on the wrong
 * side by being inserted at the wrong index. An entry with no `scope` sorts into `account`: the safe
 * default is "the switcher does not reach this", because a screen wrongly claimed by the switcher
 * silently narrows what someone sees, while one wrongly left out merely ignores it.
 */
/** Which side of the company switcher an entry is drawn on: its own answer, or the one its scope implies. */
const railSideOf = (e: NavEntry): 'above' | 'below' | 'foot' =>
  e.rail ?? ((e.scope ?? 'account') === 'account' ? 'above' : 'below')

export function navGroupsFor(who: Viewer, entries: readonly NavEntry[] = NAV): {
  readonly account: readonly NavEntry[]
  readonly owner: readonly NavEntry[]
  /** Pinned to the bottom of the rail, outside the list that scrolls, just above Collapse. */
  readonly foot: readonly NavEntry[]
} {
  const visibleEntries = navFor(who, entries)
  return {
    account: visibleEntries.filter((e) => railSideOf(e) === 'above'),
    owner: visibleEntries.filter((e) => railSideOf(e) === 'below'),
    foot: visibleEntries.filter((e) => railSideOf(e) === 'foot'),
  }
}

/**
 * What the screen you are on is scoped to — which is what the top bar names.
 *
 * An unknown or unscoped screen reads `'account'`, matching navGroupsFor's default: the title then
 * names the account, which is true of every signed-in identity, rather than naming a company the
 * screen may not be showing.
 */
export function scopeOf(id: string | null, entries: readonly NavEntry[] = NAV): 'account' | 'owner' {
  if (!id) return 'account'
  const hit = flatten(entries).find((e) => e.id === id)
  return hit?.scope === 'owner' ? 'owner' : 'account'
}

/**
 * Everything routable for a role, including entries the sidebar does not list.
 *
 * Permission-filtered but NOT hidden-filtered, and the asymmetry with navFor is the entire point:
 * `hidden` answers "does this appear in a menu", `needs` answers "may this person reach it at all".
 * Only the second is a boundary.
 */
function routableFor(who: Viewer, entries: readonly NavEntry[] = NAV): readonly NavEntry[] {
  return entries.filter((e) => visible(e, who)).map((e) =>
    e.children ? { ...e, children: e.children.filter((c) => visible(c, who)) } : e,
  )
}

const flatten = (entries: readonly NavEntry[]): NavEntry[] =>
  entries.flatMap((e) => [e, ...(e.children ? flatten(e.children) : [])])

/**
 * What the avatar menu offers: the things that belong to the PERSON rather than to either scope.
 *
 * Derived from NAV and permission-filtered HERE, in the data, for the reason this file opens with: a
 * menu written as `{permissions.manage && <button …/>}` puts the gate back into markup, and the source
 * scan that checks every navigation target resolves cannot see a JSX guard — it would read a
 * manage-only path as a dead link and be right to. Mapping over a filtered list means a person without
 * Manage simply has fewer entries, with no literal in the shell to mislead anyone.
 *
 * Preferences, People and the admin screens are all `hidden` in NAV: off the sidebar, still routable,
 * and reached from here. People sits directly above Installation settings; both are the installation's own.
 */
export function avatarMenuFor(who: Viewer, entries: readonly NavEntry[] = NAV): readonly NavEntry[] {
  const all = flatten(routableFor(who, entries))
  const pick = (id: string) => all.find((e) => e.id === id)
  // About is LAST and is visible to every role, unlike the three above it. It is the AGPL §13 source
  // offer, which is owed to whoever is using the service — so it is the one entry here that is
  // not about administering anything. The avatar menu is the right home for it precisely because this
  // file's rule holds: it renders on every screen already, it is mapped from data, and adding the entry
  // costs the shell nothing. A sidebar item would have ranked a licence notice above "New clearance"
  // in the work lane, which is not what it is for.
  return [pick('preferences'), pick('people'), pick('admin.config'), pick('about')]
    .filter((e): e is NavEntry => !!e)
}

/**
 * The avatar-menu entry a screen is reached through — the entry itself, or the one its id is a dot-child
 * of — or null for a screen the avatar menu does not lead to.
 *
 * THE RAIL CANNOT HIGHLIGHT A SCREEN IT DOES NOT CARRY, and every screen the avatar menu leads to is one of
 * those. So where this answers, the top bar says where you are instead: its title slot names the screen and
 * the avatar draws active. Asked of the menu itself and of the rail's own dot-prefix rule, never of a list
 * of ids or titles — a screen added to the menu, or a form opened from one, is covered by being there, and
 * a renamed entry is named by its new label. The children count: Give access and Modify access are
 * `people.add` and `people.modify`, reached through People.
 */
export function avatarEntryOf(id: string | null, who: Viewer, entries: readonly NavEntry[] = NAV): NavEntry | null {
  if (!id) return null
  return avatarMenuFor(who, entries).find((e) => id === e.id || id.startsWith(e.id + '.')) ?? null
}

/**
 * Resolve a URL path to a screen, respecting what the person may do.
 *
 * Someone who does not see everything and types /portal/admin/config gets `null` — the same as a path that does not
 * exist. The server is the real boundary (that endpoint refuses them), but the UI must not present a
 * screen it cannot fill, and it must not distinguish "not for you" from "not a thing".
 */
export function screenForPath(path: string, who: Viewer, entries: readonly NavEntry[] = NAV): NavEntry | null {
  // Query and hash never pick the screen — the path does. Stripping them HERE (not just in the
  // router state) means a target like /portal/new?search=x resolves wherever it is asked about,
  // including from tests that scan the raw navigation literals out of the source.
  const clean = path.replace(/[?#].*$/, '').replace(/\/+$/, '') || '/portal'
  const all = flatten(routableFor(who, entries))
  // Longest match wins, so /portal/admin/config does not resolve to /portal/admin. A path UNDER an
  // entry resolves only where that entry declares it owns its subtree (`result`, which is
  // /portal/result/<runId>/<mark>); anything else is exact, so an address nobody serves is nobody's.
  const hits = all.filter((e) => clean === e.path || (e.subtree === true && clean.startsWith(e.path + '/')))
  if (!hits.length) return null
  return hits.reduce((a, b) => (b.path.length > a.path.length ? b : a))
}

/**
 * The screen a bare /portal lands on.
 *
 * Looked up BY ID, never taken as NAV[0]. Where a person lands is a product decision; which item happens
 * to sit at the top of the sidebar is a layout one, and deriving the first from the second means any
 * reordering silently re-points /portal and the sidebar wordmark — and leaves AppShell's not-found
 * button naming one screen while going to another. AppShell prints `HOME.label` on that button, so it
 * follows this lookup rather than the array order.
 */
export const HOME: NavEntry = NAV.find((e) => e.id === 'home') as NavEntry

/**
 * The result screen's own route, so the router can take the arguments off a result URL without holding a
 * second copy of the prefix.
 *
 * /portal/result carries two of them now — the run, and optionally one mark of that run — and
 * the router used to read the LAST path segment. That is the same answer as the first argument only
 * while there is exactly one argument, and it fails silently rather than loudly when a second arrives:
 * the mark slug arrives where the run id belongs, no run matches it, and the screen reports a missing
 * report for a report that is on disk. Reading the tail after this path cannot make that mistake.
 */
export const RESULT: NavEntry = NAV.find((e) => e.id === 'result') as NavEntry

/**
 * The run — and the one name of it — that a result URL names.
 *
 *   /portal/result/<runId>             → { runId, markSlug: null }   the run
 *   /portal/result/<runId>/<markSlug>  → { runId, markSlug }         one name out of a batch
 *
 * Anything else, including the bare route, carries no run and answers `runId: null`. The router turns
 * that into a redirect to the list rather than painting an empty screen.
 *
 * IT LIVES HERE RATHER THAN IN THE ROUTER'S SWITCH ARM so that a URL can be handed to it and the answer
 * asserted. The read this replaced took the path's LAST segment, which is the same answer as the first
 * argument only for as long as the route takes one argument. The two-segment form handed the MARK SLUG
 * over as the run id — no run matched it, and the screen told the reader their report was missing while
 * the document sat on disk. Nothing could reach that read to prove it either way; it was four tokens
 * inside a `case`.
 */
/**
 * The result URL for a run, and optionally for one name of it.
 *
 * The other half of `resultRoute`, and here beside it so the two cannot drift: what this composes, that
 * reads back. Every screen that opens a report goes through it rather than writing the prefix again.
 */
export function resultPath(runId: string, markSlug: string | null = null): string {
  const base = `${RESULT.path}/${encodeURIComponent(runId)}`
  return markSlug === null ? base : `${base}/${encodeURIComponent(markSlug)}`
}

export function resultRoute(pathname: string): { runId: string | null; markSlug: string | null } {
  // Query and hash are not arguments — same rule, and the same reason, as screenForPath above.
  const clean = pathname.replace(/[?#].*$/, '')
  if (!clean.startsWith(RESULT.path + '/')) return { runId: null, markSlug: null }
  const tail = clean.slice(RESULT.path.length + 1).split('/').filter(Boolean)
  const runId = tail[0] ? decode(tail[0]) : null
  return { runId, markSlug: runId !== null && tail[1] ? decode(tail[1]) : null }
}

/**
 * decodeURIComponent, except that a malformed escape returns the segment as typed.
 *
 * `decodeURIComponent('%zz')` THROWS, and this runs inside render: an unescaped percent in a pasted or
 * truncated link would take down the whole screen instead of failing to find a run. The raw segment
 * matches no run either, so the reader gets "we do not have that" — which is the truth about a URL
 * nobody can decode.
 */
function decode(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/**
 * The People page and the form it opens, named once so neither screen writes the other's path out.
 * Looked up by id for the reason HOME is.
 */
export const PEOPLE: NavEntry = NAV.find((e) => e.id === 'people') as NavEntry
export const ADD_PERSON: NavEntry = NAV.find((e) => e.id === 'people.add') as NavEntry
export const MODIFY_PERSON: NavEntry = NAV.find((e) => e.id === 'people.modify') as NavEntry
