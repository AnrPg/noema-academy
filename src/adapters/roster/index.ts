/**
 * The RosterConnector of noema-api (plan S1-SSO, docs/adr/079): each kind of source to its anti-corruption layer
 * (csv.ts, remote.ts). A CSV comes with the call; a remote source is read with its opened secret through the pinned fetch.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok } from '../../kernel/result.ts';
import type { RosterConnector } from '../../ports/roster.ts';
import type { ToolFetch } from '../tool-http/rest.ts';
import { readOneRosterCsv, readSchoolCsv } from './csv.ts';
import { readGoogleClassroom, readMicrosoftSds, readOneRosterRest } from './remote.ts';

const rule = (r: string, field?: string): NoemaError =>
  new NoemaError('input.constraint', `refused: ${r}`, { params: { rule: r, ...(field ? { field } : {}) } });

export function rosterConnector(o: { readonly fetch: ToolFetch; readonly now: () => number }): RosterConnector {
  return {
    async read(source, input) {
      const st = source.settings;
      switch (st.kind) {
        case 'csv':
          return input.csv !== undefined ? ok(readSchoolCsv(input.csv)) : err(rule('source_kind', 'csv'));
        case 'oneroster_csv':
          return input.files !== undefined ? ok(readOneRosterCsv(input.files)) : err(rule('source_kind', 'files'));
        case 'oneroster_rest':
          return input.secret ? readOneRosterRest(o.fetch, st, input.secret) : err(rule('secret_missing'));
        case 'google_classroom':
          return input.secret ? readGoogleClassroom(o.fetch, input.secret, o.now()) : err(rule('secret_missing'));
        case 'ms_sds':
          return input.secret ? readMicrosoftSds(o.fetch, st, input.secret) : err(rule('secret_missing'));
        case 'scim':
          // a SCIM client pushes; nothing is read from it
          return err(rule('source_kind'));
      }
    },
  };
}
