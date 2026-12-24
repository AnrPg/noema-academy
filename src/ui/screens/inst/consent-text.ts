/**
 * The consent texts the institution screens show and the version each consent records (docs/adr/023, R2-S3-11): one
 * place for every screen that asks for a consent (My data, the consents page, the media card when work is handed in),
 * so they all record the version of the text the person read. The words are inst.admin.purpose.<purpose>.text (the
 * media card shows the same words as inst.assign.media.text); a new text gets a new date here.
 */
import { DPA_VERSION, type ConsentPurpose } from '../../../contracts/consent.ts';

/** the date of the consent texts this app shows, the date of the compliance texts in force (the DPA's) */
export const CONSENT_TEXT_DATE = DPA_VERSION.slice(DPA_VERSION.indexOf('@') + 1);
/** the version a consent for this purpose records: <purpose>@<date> */
export const consentVersion = (p: ConsentPurpose): string => `${p}@${CONSENT_TEXT_DATE}`;
