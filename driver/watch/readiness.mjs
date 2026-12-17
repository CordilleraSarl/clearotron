// SPDX-License-Identifier: AGPL-3.0-only
// Copyright 2026 Cordillera Sàrl. Additional terms under section 7 of the AGPL-3.0 apply — see ADDITIONAL-TERMS.md
//
// WHETHER EACH PART OF A WATCH CHECK COULD RUN, AND WHICH EXISTING SETTING IT NEEDS. DATA ONLY: NO WORDS, NO VALUES.
//
// A check that could not run must say so, never pass for one that found nothing. So each part a pass would read is
// named with the one existing setting it uses, by its purpose, and whether that setting is there. No setting is
// written here and no value is ever returned: only its name and whether it is set.
//
//   us-status                                the installation's TSDR key, the one key the US status read already uses
//   us-prosecution, us-documents             the same key
//   us-board                                 the Open Data Portal key the bulk register download uses, and a daily-feed
//                                            reader handed to the worker
//   eu-status                                the EUIPO production credential clearances use
//
// The activity parts beyond the status read, and activity notices, run only under the worker's internal rehearsal
// capability (`REHEARSAL_ACTIVITY_SETTING`), which nothing writes and no screen shows. Activity notices are then saved
// with their receipts; a receiver delivers them only with its own separate switch, which this never turns on.

import { TSDR_KEY_SETTING, settingsFromEnv, SOURCE_CATALOGUE, REHEARSAL_ACTIVITY_SETTING, rehearsalActivityOn } from "./source-catalogue.mjs";
import { API_KEY_ENV as ODP_KEY_SETTING } from "../../providers/uspto-local/src/sync.js";

export { REHEARSAL_ACTIVITY_SETTING, rehearsalActivityOn };

const set = (v) => Boolean(String(v ?? "").trim());

/** Each part's readiness: `{ needs, set, runs }`, where `needs` names settings and `runs` says whether the pass reads it. */
export function watchReadiness(env = process.env, { boardReader = false } = {}) {
  const settings = settingsFromEnv(env);
  const rehearsal = rehearsalActivityOn(env);
  const tsdr = SOURCE_CATALOGUE["uspto-tsdr"].configured(settings["uspto-tsdr"] ?? {});
  const eu = SOURCE_CATALOGUE.euipo.configured(settings.euipo ?? {});
  const usOn = settings.offices?.US !== "off", euOn = settings.offices?.EU !== "off";
  const us = (runs) => ({ needs: [TSDR_KEY_SETTING], set: tsdr, runs: usOn && runs });
  return {
    rehearsal,
    parts: {
      "us-status": us(true),
      "us-prosecution": us(rehearsal),
      "us-documents": us(rehearsal),
      "us-board": { needs: [ODP_KEY_SETTING], set: set(env?.[ODP_KEY_SETTING]) && boardReader === true, reader: boardReader === true, runs: usOn && rehearsal },
      "eu-status": { needs: ["EUIPO_ENVIRONMENT", "EUIPO_CLIENT_ID", "EUIPO_CLIENT_SECRET"], set: eu, runs: euOn },
    },
    notices: { activity: rehearsal, receiver: false },
  };
}
