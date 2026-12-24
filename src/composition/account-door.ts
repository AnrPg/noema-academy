/**
 * NoemaCore.accountUi — the account pages (Me › Profile, AI, Data and sync, Help: src/features/account) for the open
 * subject's engine, which draws them into the frame's Me pages (src/composition/subject-engine.ts accView). Their code is
 * the lazy piece build/account.js (src/composition/account-piece.ts, on build/ui.js's Lit), run the first time one opens:
 *
 *   NoemaCore.accountUi.view(tab, body, { close, tutor }) → Promise   (tab: profile | settings | backup | cloud | help)
 */
import type { BridgeExtension } from './bridge.ts';
import { token } from './container.ts';
import type { AccountPage, AccountPiece } from './account-root.ts';

/** Where build/account.js leaves its module (src/composition/account-piece.ts). */
export const ACCOUNT_PIECE_KEY = '__noemaAccountPiece';
/** the load of build/account.js (registered by the browser root, next to build/app.js) */
export const ACCOUNT_PIECE = token<() => Promise<AccountPiece>>('account.piece', 'the load of build/account.js');

export const accountBridge: BridgeExtension = {
  name: 'accountUi',
  build: r =>
    Object.freeze({
      view: async (tab: string, body: HTMLElement, page: AccountPage): Promise<void> => {
        (await r.get(ACCOUNT_PIECE)()).view(tab, body, page);
      },
    }),
};
