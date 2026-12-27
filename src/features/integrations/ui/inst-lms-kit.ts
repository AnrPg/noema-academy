/**
 * What the screens of "lms" share (docs/adr/092, docs/adr/103): their base (words under inst.lms.*, the area's sheet, an
 * LTI refusal in the words of i18n/inst-lti), the kinds of learning platform and their own words for each field, a
 * platform's name from its issuer, and a field to copy.
 */
import { css, html, type TemplateResult } from 'lit';
import { icon } from '../../../ui/kit/icons.ts';
import { adoptInstCss, errorText, InstViewsScreen, instTip } from '../../../ui/screens/inst/kit.ts';
import { kindOfIssuer, type LmsKind } from './lms-kind.ts';

export { kindOfIssuer, LMS_KINDS, type LmsKind } from './lms-kind.ts';

/** the fields a platform gives back (integ.register_lti_platform), in the order its administrator finds them */
export const PLATFORM_FIELDS = ['issuer', 'clientId', 'deploymentIds', 'authLoginUrl', 'authTokenUrl', 'jwksUrl'] as const;
export type PlatformField = (typeof PLATFORM_FIELDS)[number];

/** the host of an address (its whole text when it is not one) */
export function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url; // not an address: shown as typed
  }
}

/**
 * The usual addresses of a platform's endpoints from its issuer, where the platform has fixed ones (Moodle's under its
 * site, Canvas's cloud), else null: the administrator copies them from the platform.
 */
export function usualAddresses(kind: LmsKind, issuer: string): Partial<Record<PlatformField, string>> | null {
  const base = issuer.trim().replace(/\/+$/, '');
  if (!/^https:\/\/\S+$/.test(base)) return null;
  if (kind === 'moodle')
    return {
      authLoginUrl: base + '/mod/lti/auth.php',
      authTokenUrl: base + '/mod/lti/token.php',
      jwksUrl: base + '/mod/lti/certs.php',
    };
  if (kind === 'canvas')
    return {
      authLoginUrl: 'https://sso.canvaslms.com/api/lti/authorize_redirect',
      authTokenUrl: 'https://sso.canvaslms.com/login/oauth2/token',
      jwksUrl: 'https://sso.canvaslms.com/api/lti/security/jwks',
    };
  return null;
}

export const LMS_CSS = css`
  .ia-lms .lm-card {
    display: grid;
    gap: 8px;
  }
  .ia-lms .lm-split {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
  }
  .ia-lms .lm-svc {
    display: grid;
    gap: 2px;
    padding: 8px 0;
    border-block-start: 1px solid var(--ia-line);
  }
  .ia-lms .ia-pill.lm-ok {
    background: var(--ok-soft, #e6f4ea);
    color: var(--ok-text, #1e6b37);
  }
  .ia-lms .ia-pill.lm-warn {
    background: var(--warn-soft, #fdf1dc);
    color: var(--warn-text, #7a4a00);
  }
  .ia-lms .ia-pill.lm-bad {
    background: var(--bad-soft, #fbe7e6);
    color: var(--bad-text, #a3251f);
  }
  .ia-lms .lm-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-lms .lm-steps button[aria-current='step'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-lms .lm-tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
    gap: 8px;
  }
  .ia-lms .lm-tiles .ia-btn {
    justify-content: center;
    min-height: 56px;
  }
  .ia-lms .lm-tiles .ia-btn[aria-pressed='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
    color: var(--ia-acc);
  }
  .ia-lms .lm-copy {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .ia-lms .lm-copy .lm-copyrow {
    display: flex;
    gap: 6px;
    min-width: 0;
  }
  .ia-lms .lm-copy code {
    flex: 1;
    min-width: 0;
    padding: 10px;
    border: 1px solid var(--ia-line);
    border-radius: 10px;
    background: var(--bg, #f6f4ef);
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }
  .ia-lms .lm-side {
    display: grid;
    gap: 12px;
  }
  @media (min-width: 760px) {
    .ia-lms .lm-side {
      grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
      align-items: start;
    }
  }
  .ia-lms .lm-pick[aria-current='true'] {
    border-color: var(--ia-acc);
    background: var(--ia-soft);
  }
  .ia-lms .lm-pick {
    width: 100%;
    text-align: start;
    font: inherit;
    cursor: pointer;
  }
  .ia-lms .lm-check {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }
  .ia-lms .lm-check input {
    width: 20px;
    height: 20px;
  }
  .ia-lms .lm-facts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 18px;
    margin: 0;
  }
  .ia-lms .lm-facts div {
    display: grid;
  }
  .ia-lms .lm-facts dt {
    color: var(--ia-ink2);
    font-size: 0.8rem;
  }
  .ia-lms .lm-facts dd {
    margin: 0;
    font-size: 1.1rem;
    font-weight: 600;
  }
  .ia-lms .lm-log {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .ia-lms .lm-log li {
    display: grid;
    gap: 2px;
    padding-inline-start: 12px;
    border-inline-start: 2px solid var(--ia-line);
  }
  .ia-lms .lm-switch {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .ia-lms .lm-switch input {
    width: 44px;
    height: 24px;
  }
  .ia-lms .lm-note > svg,
  .ia-lms h2 > svg,
  .ia-lms .lm-welcome .ia-list .ia-row {
    flex-wrap: nowrap;
    align-items: flex-start;
  }
  .ia-lms .ia-row > svg,
  .ia-lms .lm-note > svg {
    flex: none;
    width: 18px;
    height: 18px;
  }
  .ia-lms .lm-classes {
    display: grid;
    gap: 4px;
    margin: 4px 0 0;
    padding: 0;
    list-style: none;
  }
  .ia-lms .lm-classes li {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .ia-lms .lm-classes a {
    min-height: 24px;
    color: var(--ia-acc);
  }
  .ia-lms .lm-note {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border-radius: 10px;
    background: var(--ia-soft);
  }
`;

/** the base of the screens of "lms": their words, their sheet, an LTI refusal in its own words */
export class LmsScreen extends InstViewsScreen {
  override connectedCallback(): void {
    super.connectedCallback();
    adoptInstCss(this.ownerDocument, 'inst-lms', LMS_CSS);
  }

  /** a word of the area (inst.lms.<key>) */
  w(key: string, params?: Readonly<Record<string, string | number>>): string {
    return this.t('inst.lms.' + key, params);
  }

  /** an error's words: an LTI rule's (inst.lti.problem.<rule>), an owner's own step's, else the area's general ones */
  explain = (e: unknown): string => {
    const o = typeof e === 'object' && e !== null ? (e as { code?: unknown; params?: { rule?: unknown; reason?: unknown } }) : {};
    if (o.code === 'auth.forbidden' && o.params?.reason === 'not_owner') return this.w('ownerOnly');
    const rule = o.code === 'input.constraint' && typeof o.params?.rule === 'string' ? 'inst.lti.problem.' + o.params.rule : '';
    return rule && this.i18n.has(rule) ? this.i18n.t(rule) : errorText(this.i18n, e);
  };

  /** why a class list could not be read from its platform (the rule kept in its log), in its words */
  rosterError(code: string): string {
    const k = 'inst.lti.problem.' + code;
    return this.i18n.has(k) ? this.i18n.t(k) : this.w('svc.rosterFailedDetail');
  }

  /** a platform's name on a card: its kind's word and its host ("Moodle · moodle.uni.example") */
  platformName(issuer: string): string {
    return this.w('platform.name', { kind: this.w('kind.' + kindOfIssuer(issuer)), host: hostOf(issuer) });
  }

  /** a platform's kind in a sentence ("Moodle") */
  platformKind(issuer: string): string {
    return this.w('kind.' + kindOfIssuer(issuer));
  }

  /** a moment as its day and time in the person's language */
  when(iso: string): string {
    return this.i18n.format.date(iso, { dateStyle: 'medium', timeStyle: 'short' });
  }

  /** an address to copy into the platform: its label (with ⓘ), the address and a Copy button */
  copyField(id: string, label: string, value: string, tip?: string): TemplateResult {
    return html`<div class="lm-copy">
      <span id=${id}>${label}${tip ? instTip(k => this.t(k), tip) : ''}</span>
      <span class="lm-copyrow"
        ><code aria-labelledby=${id}>${value}</code
        ><button
          type="button"
          class="ia-btn"
          aria-label=${this.w('copy.label', { what: label })}
          @click=${() => {
            void navigator.clipboard.writeText(value).then(
              () => this.ctx?.toast(this.w('copy.done')),
              () => this.ctx?.toast(this.w('copy.failed')),
            );
          }}
        >
          ${icon('copy')}<span>${this.w('copy.button')}</span>
        </button></span
      >
    </div>`;
  }
}
