/**
 * The entry of build/account.js (tools/esbuild.mjs, kind "lazy", on build/ui.js's shared Lit): the account pages
 * (src/features/account). NoemaCore.accountUi (src/composition/account-door.ts) runs it the first time one opens. The only
 * module with a side effect on import; tests import account-root.ts instead.
 */
import { ACCOUNT_PIECE_KEY } from './account-door.ts';
import { accountPiece } from './account-root.ts';

(globalThis as Record<string, unknown>)[ACCOUNT_PIECE_KEY] = accountPiece();
