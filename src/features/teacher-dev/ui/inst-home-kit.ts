/**
 * What the screens of phase 6's training home, advisor, reflection, insights, progress and badges share (UI-6, docs/adr/099,
 * 100): their sheet (./inst-home-css.ts), adopted once (the names of terms: ./inst-terms.ts; the View switch: ./inst-base.ts).
 */
import { adoptInstCss } from '../../../ui/screens/inst/kit.ts';
import { TrainScreen } from './inst-base.ts';
import type { LaterStore } from './model.ts';
import { HOME6_CSS } from './inst-home-css.ts';

/** a training screen of phase 6: the training sheet and this one */
export class Train6Screen extends TrainScreen {
  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-training-6home', HOME6_CSS);
  }

  /** a date in the interface language ("26 Dec"), with the time when asked */
  protected day(iso: string, time = false): string {
    return this.i18n.format.date(
      iso,
      time ? { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short' },
    );
  }
}

/**
 * The advisor's card put off for its week ("Not now", docs/adr/099): kept on this device only, per person and tenant, as
 * the week's id; a new week brings a new card.
 */
const offKey = (person: string, tenant: string): string => `noema-inst:tdev-advisor-off:${person}:${tenant}`;
export function advisorOff(store: LaterStore | null, person: string, tenant: string, week: string): boolean {
  try {
    return store?.getItem(offKey(person, tenant)) === week;
  } catch {
    return false;
  }
}
/** false when the device could not keep it (the card shows again) */
export function putAdvisorOff(store: LaterStore | null, person: string, tenant: string, week: string | null): boolean {
  try {
    if (week === null) store?.removeItem?.(offKey(person, tenant));
    else store?.setItem(offKey(person, tenant), week);
    return !!store;
  } catch {
    return false;
  }
}
