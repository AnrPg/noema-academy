/**
 * What the screens of "cred" share (docs/adr/104, 105, 103): the area's words (inst.creds.*; a micro-credential is a
 * "badge" at a school or a centre), the catalogue a definition picks from (courses, programmes, the outcomes, the
 * learners), a credential as a card, its status, a QR code drawn from the check address (the same encoder the PDF prints
 * with), a wallet offer (OID4VCI: the QR, the link for a wallet on this device, the code to type) and a certificate as it
 * prints (an HTML likeness of the PDF beside the PDF itself).
 */
import { html, nothing, svg, type TemplateResult } from 'lit';
import type {
  CredListMicroOutput,
  CredOfferToWalletOutput,
  CredVerifyCertificateOutput,
  NoemaOpsClient,
} from '../../../contracts/generated/ops-sdk.ts';
import { qrEncode } from '../domain/vc/qr.ts';
import { icon } from '../../../ui/kit/icons.ts';
import type { InstContext } from '../../../ui/screens/inst/registry.ts';
import { P5Screen } from '../../../ui/screens/inst/p5-kit.ts';

export type Micro = CredListMicroOutput['micros'][number];
export type Candidate = NonNullable<CredListMicroOutput['candidates']>[number];
export type Award = NonNullable<CredListMicroOutput['awards']>[number];
export type Result = Candidate['results'][number];
export type Criterion = Result['criterion'];
export type Credential = NonNullable<CredVerifyCertificateOutput['credential']>;
export type Achievement = Credential['achievement'];
export type Offer = CredOfferToWalletOutput;
export interface Outcome {
  readonly id: string;
  readonly code?: string;
  readonly text: string;
  readonly subject?: string;
}
export interface Person {
  readonly id: string;
  readonly name: string;
}

/** what the definition, the award and the certificates pick from */
export interface CredCatalogue {
  readonly courses: ReadonlyMap<string, { readonly id: string; readonly code: string; readonly title: string; readonly ects: number }>;
  readonly programmes: readonly { readonly id: string; readonly code: string; readonly name: string }[];
  readonly outcomes: readonly Outcome[];
  readonly learners: readonly Person[];
}

/** the outcomes of the tenant, every page (a framework holds up to 2000) */
async function allOutcomes(ops: NoemaOpsClient, tenantId: string): Promise<Outcome[]> {
  const out: Outcome[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 20; i++) {
    const r = await ops.planListOutcomes({ tenantId, limit: 200, ...(cursor ? { cursor } : {}) });
    out.push(...r.outcomes);
    cursor = r.next;
    if (!cursor) break;
  }
  return out;
}

export async function loadCredCatalogue(
  ctx: InstContext,
  unnamed: string,
  want: { outcomes?: boolean; learners?: boolean } = {},
): Promise<CredCatalogue> {
  const t = ctx.tenant.id;
  const [c, p, o, l] = await Promise.all([
    ctx.ops.enrolListCourses({ tenantId: t }),
    ctx.ops.enrolListProgrammes({ tenantId: t }),
    want.outcomes ? allOutcomes(ctx.ops, t) : Promise.resolve([]),
    want.learners ? ctx.ops.iamListMembers({ tenantId: t, role: 'learner', limit: 200 }) : Promise.resolve({ items: [] }),
  ]);
  const learners = l.items
    .filter(x => x.status === 'active')
    .map(x => ({ id: x.personId, name: x.displayName ?? unnamed }))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const x of learners) ctx.people.set(x.id, x.name);
  return { courses: new Map(c.courses.map(x => [x.id, x])), programmes: p.programmes, outcomes: o, learners };
}

/** a QR code of a text as SVG (the quiet zone included); null when the text is too long for version 10 */
export function qrSvg(text: string, label: string, big = false): TemplateResult {
  const q = qrEncode(text, 'M');
  if (!q) return html``;
  const n = q.size + 8;
  const d: string[] = [];
  q.modules.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) d.push(`M${String(x + 4)} ${String(y + 4)}h1v1h-1z`);
    });
  });
  return html`<span class="p5-qr ${big ? 'p5-big' : ''}" role="img" aria-label=${label}
    >${svg`<svg viewBox=${`0 0 ${String(n)} ${String(n)}`} shape-rendering="crispEdges" aria-hidden="true"><rect width=${n} height=${n} fill="#fff"></rect><path d=${d.join('')} fill="#111"></path></svg>`}</span
  >`;
}

/** the base of the screens of "cred" */
export class CredScreen extends P5Screen {
  constructor() {
    super();
    this.wordsAt = 'inst.creds.';
  }

  /** "micro-credential" at a university, "badge" at a school or a centre */
  micro(key: string, params?: Readonly<Record<string, string | number>>): string {
    return this.kw(key, params);
  }

  course(cat: CredCatalogue, id: string | undefined): string {
    const c = id ? cat.courses.get(id) : undefined;
    return c ? `${c.code} ${c.title}` : this.w('crit.someCourse');
  }

  outcome(cat: CredCatalogue | null, id: string | undefined, known?: readonly Outcome[]): string {
    const o = [...(known ?? []), ...(cat?.outcomes ?? [])].find(x => x.id === id);
    return o ? `${o.code ? o.code + ' · ' : ''}${o.text}` : this.w('crit.someOutcome');
  }

  /** a criterion in words: an outcome at its level, a course completed (with a grade) */
  criterion(cat: CredCatalogue | null, c: Criterion, known?: readonly Outcome[]): string {
    if (c.kind === 'outcome') return this.w('crit.outcome.' + (c.min ?? 'mastered'), { what: this.outcome(cat, c.outcomeId, known) });
    const name = cat ? this.course(cat, c.courseId) : this.w('crit.someCourse');
    return c.minGrade ? this.w('crit.courseGrade', { what: name, grade: c.minGrade }) : this.w('crit.course', { what: name });
  }

  /** what a criterion is about, without its level: the outcome or the course */
  criterionName(cat: CredCatalogue | null, c: Criterion, known?: readonly Outcome[]): string {
    return c.kind === 'outcome' ? this.outcome(cat, c.outcomeId, known) : cat ? this.course(cat, c.courseId) : this.w('crit.someCourse');
  }

  /** a criterion's state, as a pill */
  statePill(r: Pick<Result, 'met' | 'state'>): TemplateResult {
    const cls = r.met ? 'p5-ok' : r.state === 'developing' ? 'p5-warn' : r.state === 'no_evidence' ? '' : 'p5-bad';
    return html`<span class="ia-pill ${cls}">${this.w('state.' + r.state)}</span>`;
  }

  /** what a criterion's evidence says, in a line */
  evidenceWords(r: Result): string {
    const str = (v: unknown): string => (typeof v === 'string' ? v : '');
    const parts = r.evidence.map(e => {
      if (e['source'] === 'gradebook')
        return this.w('ev.gradebook', {
          n: Number(e['entries'] ?? 0),
          mean: this.num(Number(e['mean'] ?? 0) / 100, 0),
          need: this.num(Number(e['mastery'] ?? 0) / 100, 0),
        });
      if (e['source'] === 'exam') return this.w('ev.exam', { state: this.w('state.' + (str(e['state']) || 'no_evidence')) });
      if (e['source'] === 'course')
        return e['completed']
          ? e['grade']
            ? this.w('ev.courseGrade', { grade: str(e['grade']) })
            : this.w('ev.courseDone')
          : this.w('ev.courseOpen');
      return '';
    });
    return parts.filter(Boolean).join(' · ') || this.w('ev.none');
  }

  /** a credential's status, as a pill */
  status(s: Credential['status']): TemplateResult {
    return html`<span class="ia-pill ${s === 'valid' ? 'p5-ok' : 'p5-bad'}">${this.w('status.' + s)}</span>`;
  }

  /** a credential's line under its name: what kind, when, ECTS */
  credMeta(c: Pick<Credential, 'kind' | 'issuedAt' | 'achievement' | 'institution'>, issuer = false): string {
    return [
      issuer ? c.institution : '',
      this.micro('kind.' + c.kind),
      this.day(c.issuedAt),
      c.achievement.ects ? this.w('ects', { n: this.num(c.achievement.ects) }) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /** a credential as a card: the badge, its name and line, an action beside */
  credCard(c: Credential, extra: TemplateResult | typeof nothing = nothing, issuer = false): TemplateResult {
    return html`<div class="ia-card p5-cred" data-credential=${c.id}>
      <span class="p5-medal" aria-hidden="true">${icon(c.kind === 'micro' ? 'star' : 'doc')}</span>
      <span class="p5-cred-body">
        <b>${c.achievement.name}</b>
        <span class="ia-muted">${this.credMeta(c, issuer)}</span>
        ${c.status === 'valid' ? nothing : this.status(c.status)}
      </span>
      ${extra}
    </div>`;
  }

  /** the certificate as it prints (an HTML likeness of the PDF: the PDF itself is one press away) */
  certificateDoc(
    o: { institution: string; holder: string; achievement: Achievement; issuedAt?: string; code?: string; check?: string },
    preview: boolean,
  ): TemplateResult {
    const a = o.achievement;
    const facts = [
      a.ects ? this.w('ects', { n: this.num(a.ects) }) : '',
      a.eqfLevel ? this.w('eqf', { n: a.eqfLevel }) : '',
      o.issuedAt ? this.day(o.issuedAt) : '',
    ].filter(Boolean);
    return html`<article class="p5-doc p5-cert" aria-label=${this.w('cert.docLabel')}>
      <p class="p5-dsm">${o.institution}</p>
      <h2>${this.t(a.type === 'MicroCredential' ? 'inst.cred.certificate.title_micro' : 'inst.cred.certificate.title')}</h2>
      <p class="p5-center">
        <span class="p5-dsm">${this.t('inst.cred.certificate.awarded_to')}</span><br /><b class="p5-holder">${o.holder}</b><br />
        <span class="p5-dsm">${this.t('inst.cred.certificate.for')}</span><br /><b>${a.name}</b>
      </p>
      ${
        a.outcomes?.length
          ? html`<ul class="p5-outs">
              ${a.outcomes.map(x => html`<li>${x.code ? html`<b>${x.code}</b> ` : nothing}${x.text}</li>`)}
            </ul>`
          : nothing
      }
      ${facts.length ? html`<p class="p5-dsm p5-center">${facts.join(' · ')}</p>` : nothing}
      <div class="p5-dft">
        <span
          >${preview ? html`<b class="p5-stamp">${this.t('inst.cred.certificate.preview')}</b>` : this.t('inst.cred.certificate.signed')}<br />
          ${o.code ? html`${this.t('inst.cred.certificate.code')} ${o.code}` : nothing}</span
        >
        ${o.check ? qrSvg(o.check, this.w('qrLabel')) : html`<span class="p5-qr p5-qr-empty" aria-hidden="true"></span>`}
      </div>
    </article>`;
  }

  /** a wallet offer: the QR to scan, the link for a wallet on this device, the code to type, until when */
  offerBlock(o: Offer): TemplateResult {
    return html`<div class="ia-card p5-offer" role="group" aria-label=${this.w('wallet.title')}>
      <b>${this.w('wallet.title')}</b>
      <div class="p5-two">
        ${qrSvg(o.offerUri, this.w('wallet.qr'), true)}
        <div class="p5-form">
          <p class="ia-muted">${this.w('wallet.how')}</p>
          <a class="ia-btn p5-main cr-wallet-open" href=${o.offerUri}>${icon('link')}<span>${this.w('wallet.open')}</span></a>
          ${o.txCode ? html`<p>${this.w('wallet.code')} <b class="p5-hash cr-txcode">${o.txCode}</b></p>` : nothing}
          <p class="ia-muted">${this.w('wallet.until', { time: this.i18n.format.date(o.expiresAt, { timeStyle: 'short' }) })}</p>
        </div>
      </div>
    </div>`;
  }
}
