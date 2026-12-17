// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
// An organisation's own register key: what the key page shows and says, and who is sent to it.
//
// THE WORDS ARE DESIGN'S DRAFT for the trial's one round with the owner, character for character, and they are all in
// this file so the approved set replaces them in one place. Nothing here shows a key: the server never sends one back.
//
// WHO IS SENT HERE. The New clearance line names "Settings", and it opens this page only for a person with Manage on
// the whole organisation the order belongs to, the same test the server applies. Anyone else reads the same sentence
// with no link: it must not send anyone to a page they cannot use.
import { isGenericKey, orgOfGeneric } from './genericKey.ts'

export type RegisterName = { readonly id: string; readonly label: string }

export type RegisterKeyState = {
  readonly organisation: string
  readonly organisationName: string
  /** The register the organisation's searches use now. */
  readonly register: RegisterName | null
  /** What removing its key returns it to: the register it was assigned, else the installation's. */
  readonly withoutKey: RegisterName | null
  readonly own: { readonly register: RegisterName; readonly setAt: string | null } | null
  readonly choices: readonly RegisterName[]
}

/** What a save or a removal came to. `unchecked` is a register that could not be asked. */
export type RegisterKeyOutcome = 'saved' | 'refused' | 'unchecked' | 'removed' | 'none'

/** The key page's path, for one organisation. */
export const registerKeyPath = (organisation: string): string =>
  `/portal/register-key?tenant=${encodeURIComponent(organisation)}`

type Reader = {
  readonly permissions: { readonly manage: boolean }
  readonly allAccounts: boolean
  readonly genericOrgs: readonly string[]
  readonly accountOrgs: Readonly<Record<string, string>>
}

/**
 * The organisation an order on `owner` belongs to, as the reader's own access names it: a company's organisation, or
 * the organisation whose Generic it is. Null where the reader's access does not say.
 */
export function organisationOfOwner(me: Reader, owner: string | null): string | null {
  if (!owner) return null
  if (isGenericKey(owner)) return orgOfGeneric(owner) ?? (me.genericOrgs.length === 1 ? me.genericOrgs[0] ?? null : null)
  return me.accountOrgs[owner] ?? null
}

/** The key page for the organisation of an order on `owner`, when this reader may use it; null otherwise. */
export function registerKeyHrefFor(me: Reader, owner: string | null): string | null {
  if (!me.permissions.manage) return null
  const org = organisationOfOwner(me, owner)
  if (!org) return null
  if (!me.allAccounts && !me.genericOrgs.includes(org)) return null
  return registerKeyPath(org)
}

/** The one word of the New clearance line that opens the key page. */
export const SETTINGS_WORD = 'Settings'

// ── The key page (design's draft, section 8 of the trial's words) ──────────────────────────────────────────────
export const REGISTER_KEY_WORDS = {
  heading: 'Register key',
  intro: (register: string): string =>
    `Your organisation searches with ${register}. To search with your own Signa, Clarivate, or Corsearch account, add its key. Your key is used only for your organisation's searches.`,
  registerLabel: 'Register',
  keyLabel: 'Key',
  save: 'Check and save',
  saved: (register: string): string => `Saved. Your organisation's next searches use ${register}.`,
  refused: (register: string): string => `${register} did not accept this key. Nothing was saved.`,
  remove: 'Remove key',
  removed: (register: string): string => `Removed. Your organisation's next searches use ${register}.`,
} as const
