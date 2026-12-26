/**
 * Training badges (docs/adr/094): one per training unit whose criteria (BADGE_CRITERIA) are met, its body shaped as an
 * Open Badges 3.0 AchievementCredential (1EdTech OB 3.0, on the W3C Verifiable Credentials 2.0 data model): the
 * achievement (its id names the unit and the criteria's version), its name, description and criteria in English with
 * the five languages in the `noema:texts` extension, the issuer (the tenant), the recipient (the person) and the day it
 * was awarded. It is **unsigned**: no proof, no wallet, no verification here — signing and offering it are C1-CRED's
 * (phase 5), which takes the stored body as it is. Pure.
 */
import { BADGE_CRITERIA, BADGE_MIN_RUNS } from '../../../contracts/tdev-community.ts';
import { TDEV_LOCALES, type Text } from '../../../contracts/tdev.ts';
import type { Localized } from '../../../contracts/pedagogy.ts';

export const OB3_CONTEXT = ['https://www.w3.org/ns/credentials/v2', 'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json'];

/** "{term}" is the unit's name in that language */
const DESCRIPTION: Text = {
  en: 'The holder studied “{term}”, practised it in teaching simulations and reviewed it on schedule.',
  el: 'Ο κάτοχος μελέτησε το «{term}», το εξάσκησε σε προσομοιώσεις διδασκαλίας και το επανέλαβε στην ώρα του.',
  ru: 'Владелец изучил «{term}», отработал это в симуляциях преподавания и повторил по расписанию.',
  de: 'Die Inhaberin oder der Inhaber hat „{term}“ gelernt, in Unterrichtssimulationen geübt und planmäßig wiederholt.',
  fr: 'Le titulaire a étudié « {term} », l’a pratiqué dans des simulations d’enseignement et l’a révisé selon le calendrier.',
};
const CRITERIA: Text = {
  en: 'Studied the unit; completed at least {runs} different simulations that practise it; did its first spaced review, a day after studying it.',
  el: 'Μελέτησε την ενότητα· ολοκλήρωσε τουλάχιστον {runs} διαφορετικές προσομοιώσεις που την εξασκούν· έκανε την πρώτη της επανάληψη, μία μέρα μετά τη μελέτη.',
  ru: 'Изучил раздел; прошёл не менее {runs} разных симуляций, где он отрабатывается; выполнил первое интервальное повторение через день после изучения.',
  de: 'Hat die Einheit gelernt; mindestens {runs} verschiedene Simulationen abgeschlossen, die sie üben; ihre erste Wiederholung einen Tag nach dem Lernen gemacht.',
  fr: 'A étudié l’unité ; a terminé au moins {runs} simulations différentes qui l’exercent ; a fait sa première révision espacée, un jour après l’avoir étudiée.',
};

const fill = (t: Text, f: (s: string, l: (typeof TDEV_LOCALES)[number]) => string): Text =>
  Object.fromEntries(TDEV_LOCALES.map(l => [l, f(t[l], l)])) as unknown as Text;

export interface BadgeFacts {
  readonly badgeId: string;
  readonly tenantId: string;
  readonly tenantName: string | null;
  readonly personId: string;
  readonly unit: string;
  /** the unit's name in the catalogue (absent: its id) */
  readonly name: Localized | null;
  readonly issuedAt: number;
}

/** The unit's name in each language (English, then the id, where the catalogue has none). */
export const unitNames = (unit: string, name: Localized | null): Text =>
  Object.fromEntries(TDEV_LOCALES.map(l => [l, name?.[l] ?? name?.en ?? unit])) as unknown as Text;

export const achievementId = (unit: string): string => `urn:noema:tdev:achievement:${unit}:${BADGE_CRITERIA}`;

/** The unsigned OB 3.0 AchievementCredential of a badge. */
export function badgeCredential(f: BadgeFacts): Record<string, unknown> {
  const names = unitNames(f.unit, f.name);
  const description = fill(DESCRIPTION, (s, l) => s.replace('{term}', names[l]));
  const criteria = fill(CRITERIA, s => s.replace('{runs}', String(BADGE_MIN_RUNS)));
  const when = new Date(f.issuedAt).toISOString();
  return {
    '@context': OB3_CONTEXT,
    id: `urn:noema:tdev:badge:${f.badgeId}`,
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    issuer: { id: `urn:noema:tenant:${f.tenantId}`, type: ['Profile'], ...(f.tenantName ? { name: f.tenantName } : {}) },
    validFrom: when,
    awardedDate: when,
    name: names.en,
    credentialSubject: {
      id: `urn:noema:person:${f.personId}`,
      type: ['AchievementSubject'],
      achievement: {
        id: achievementId(f.unit),
        type: ['Achievement'],
        achievementType: 'Competency',
        name: names.en,
        description: description.en,
        criteria: { narrative: criteria.en },
        tag: [f.unit],
        'noema:texts': { name: names, description, criteria },
      },
    },
  };
}
