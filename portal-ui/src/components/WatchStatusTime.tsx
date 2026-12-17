// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md

// A check happened at an instant, shown in the reader's own time.
export const shortDay = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date(iso)) : null)
export const checkTime = (iso: string | null) => (iso && Number.isFinite(Date.parse(iso))
  ? `${shortDay(iso)} · ${new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))}`
  : null)

export function WatchLastChecked({ at }: { readonly at: string | null }) {
  const value = checkTime(at)
  return at && value ? <time dateTime={at}>Last checked {value}</time> : null
}

// On a partial read this time belongs to the status alone. Keep it next to its
// label, away from the office's other lists and their different dates.
export function WatchStatusTime({ at }: { readonly at: string | null }) {
  if (!at || !Number.isFinite(Date.parse(at))) return null
  return (
    <span className="watch-status-time">
      <strong>Status</strong>
      <WatchLastChecked at={at} />
    </span>
  )
}
