// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// cover-email.mjs — what a test reads off the delivery email: its rating, its conclusion, and the items listed under a
// heading. The email marks each with a class of its own (ct-pill-*, ct-text, an h2 heading), so a test asks for the
// value and not for the markup around it, and a change to the card's styling moves no assertion.

/** The rating the email's pill states, or null where it states none. */
export const ratingIn = (html) => String(html).match(/<span class="ct-pill-[a-z]+"[^>]*>Overall risk: ([^<]+)<\/span>/)?.[1] ?? null;

/** The paragraph that follows the pill: the report's conclusion as the email prints it, or null. */
export const conclusionIn = (html) => String(html).match(/<\/span><\/div><p class="ct-text"[^>]*>(.*?)<\/p>/)?.[1] ?? null;

/**
 * The items the email lists under `heading`, in its order: each numbered item, or the one plain line a list without
 * items carries. Null where the email has no such heading.
 */
export function listUnder(html, heading) {
  const s = String(html);
  const at = s.indexOf(`>${heading}</h2>`);
  if (at < 0) return null;
  const rest = s.slice(at + heading.length + 6);
  const end = rest.search(/<h2 |class="ct-box"|<\/table><\/div>$/);
  const body = end < 0 ? rest : rest.slice(0, end);
  const numbered = [...body.matchAll(/<td class="ct-text"[^>]*>(.*?)<\/td>/g)].map((m) => m[1]);
  if (numbered.length) return numbered;
  return [...body.matchAll(/<p class="ct-text"[^>]*>(.*?)<\/p>/g)].map((m) => m[1]);
}

const decode = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** What the card's header names beside the product's brand: the search and the matter, or null where it names none. */
export const headerIn = (html) => { const m = String(html).match(/<td class="ct-muted ct-wide"[^>]*>(.*?)<\/td>/); return m ? decode(m[1]) : null; };

/** The card's title: the mark, or a batch's count of names. */
export const titleIn = (html) => { const m = String(html).match(/<h1 class="ct-text ct-h1"[^>]*>(.*?)<\/h1>/); return m ? decode(m[1]) : null; };

/** The card's mark rows, in its order: each row's band chip, mark and the line under it, as text. */
export const markRowsIn = (html) => [...String(html).matchAll(/<div class="ct-chip-[a-z]+"[^>]*>(.*?)<\/div><\/td><td[^>]*><div class="ct-text"[^>]*>(.*?)<\/div>(?:<div class="ct-muted"[^>]*>(.*?)<\/div>)?/g)]
  .map((m) => ({ band: decode(m[1]), mark: decode(m[2]), detail: decode(m[3] ?? "") }));
