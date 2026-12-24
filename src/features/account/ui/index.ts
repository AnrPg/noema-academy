/**
 * The account pages (src/features/account/ui): Me › Profile, Me › AI, Me › Data and sync (the cloud and Backup & restore)
 * and Help, as Lit elements in the page's own DOM. `accountView` draws one of them into the frame's page body (the
 * frame's Me pages: src/composition/ui-root.ts mePage → the engine's accView).
 */
import { NoemaAccAi } from './ai.ts';
import { NoemaAccBackup } from './backup.ts';
import { NoemaAccCloud } from './cloud.ts';
import { NoemaAccPython, NoemaAccSpace } from './device.ts';
import type { AccountEnv } from './env.ts';
import { NoemaAccHelp } from './help.ts';
import { NoemaAccProfile } from './profile.ts';

export type { AccountEnv } from './env.ts';
export { NoemaAccAi, NoemaAccBackup, NoemaAccCloud, NoemaAccHelp, NoemaAccProfile, NoemaAccPython, NoemaAccSpace };

const ELEMENTS: readonly (readonly [string, CustomElementConstructor])[] = [
  ['noema-acc-profile', NoemaAccProfile],
  ['noema-acc-ai', NoemaAccAi],
  ['noema-acc-backup', NoemaAccBackup],
  ['noema-acc-cloud', NoemaAccCloud],
  ['noema-acc-help', NoemaAccHelp],
  ['noema-acc-space', NoemaAccSpace],
  ['noema-acc-python', NoemaAccPython],
];
export function defineAccountElements(): void {
  for (const [n, c] of ELEMENTS) if (!customElements.get(n)) customElements.define(n, c);
}

/** the account's pages by the names the frame asks for (settings: the AI page) */
export const ACCOUNT_VIEWS: Readonly<Record<string, string>> = {
  profile: 'noema-acc-profile',
  settings: 'noema-acc-ai',
  backup: 'noema-acc-backup',
  cloud: 'noema-acc-cloud',
  help: 'noema-acc-help',
};

/** draws one account page into body → the element (null: no such page) */
export function accountView(view: string, body: HTMLElement, env: AccountEnv): HTMLElement | null {
  defineAccountElements();
  const tag = ACCOUNT_VIEWS[view];
  if (!tag) return null;
  const el = document.createElement(tag) as HTMLElement & { env?: AccountEnv };
  el.env = env;
  body.append(el);
  return el;
}
