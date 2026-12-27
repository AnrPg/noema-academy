/* The admin area of the institutions (docs/handoff/ui2-screens.md; ADR 049, 023, 024, 014–015) in a DOM (happy-dom), over
   the fake server and the demo school: the setup checklist, the settings (saved, a stale revision, a broken rule), people
   (an invitation made and revoked, the roles), the DPA and a learner's consents, retention and erasure, the audit log and
   its chain, the oversight queue (approve), and a learner's own data (a consent given and withdrawn, an export asked).
   The layout at 320 px, axe and the five languages are checked in a real browser (tests/inst_admin.js). */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import { ADMIN_SCREENS } from '../features/org/ui/inst.ts';
import { auditDays, auditQuery } from '../features/org/ui/inst-audit.ts';
import { consentMark, consentRows, consentVersion, DPA_VERSION } from '../features/org/ui/inst-consent.ts';
import { erasureConfirmed } from '../features/org/ui/inst-data.ts';
import { inviteInput } from '../features/org/ui/inst-members.ts';
import { settingChange, settingsChange } from '../features/org/ui/inst-settings.ts';
import { seedAdmin } from './inst-admin-seed.ts';
import { DEMO, fakeInstitutions, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';
import { instCatalogs, instServices, INST_LOCALES, mountInstScreen, until } from './inst-test-kit.ts';

let fake: FakeInstitutions, demo: DemoSchool, item: string;
before(async () => {
  fake = fakeInstitutions();
  demo = await seedDemoSchool(fake);
  item = await seedAdmin(fake, demo);
});
afterEach(() => {
  document.body.replaceChildren();
});

const text = (el: Element): string => el.textContent.replace(/\s+/g, ' ');
const submit = (form: HTMLFormElement): void => {
  form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
};
const set = (el: Element, sel: string, value: string): void => {
  const i = el.querySelector(sel) as HTMLInputElement;
  i.value = value;
};

describe('view models', () => {
  test('settingsChange: a valid form becomes the change, a broken rule is named', () => {
    const s = { tenantId: 'tn_x', revision: 3 };
    const good = settingsChange(s, {
      timeZone: 'Europe/Athens',
      locale: 'el',
      currency: 'eur',
      lessonMinutes: '60',
      freeCancelHours: '24',
      weekStart: '1',
      subjects: 'Maths\n maths \nPhysics',
    });
    assert.ok('input' in good);
    assert.equal(good.input.currency, 'EUR');
    assert.deepEqual(good.input.subjects, ['Maths', 'Physics']);
    assert.equal(good.input.revision, 3);
    const bad = settingsChange(s, { timeZone: 'Europe/Athens', currency: 'EUR', lessonMinutes: '5', freeCancelHours: '0' });
    assert.deepEqual(bad, { problem: 'lesson_minutes' });
    assert.deepEqual(settingsChange(s, { timeZone: 'Mars/Base', currency: 'EUR', lessonMinutes: '60', freeCancelHours: '0' }), {
      problem: 'time_zone',
    });
  });

  test('settingChange: one row sends that setting alone', () => {
    const s = { tenantId: 'tn_x', revision: 4 };
    assert.deepEqual(settingChange(s, 'currency', ' gbp '), { input: { tenantId: 'tn_x', revision: 4, currency: 'GBP' } });
    assert.deepEqual(settingChange(s, 'weekStart', '7'), { input: { tenantId: 'tn_x', revision: 4, weekStart: 7 } });
    assert.deepEqual(settingChange(s, 'subjects', 'Maths\nmaths\n Art '), {
      input: { tenantId: 'tn_x', revision: 4, subjects: ['Maths', 'Art'] },
    });
    assert.deepEqual(settingChange(s, 'lessonMinutes', '500'), { problem: 'lesson_minutes' });
    assert.deepEqual(settingChange(s, 'timeZone', 'Mars/Base'), { problem: 'time_zone' });
  });

  test('consentMark, auditDays, erasureConfirmed', () => {
    const c = {
      learnerId: 'p',
      underAge: true,
      inForce: [
        {
          id: 'c1',
          purpose: 'learning_data' as const,
          textVersion: 'v',
          basis: 'self' as const,
          givenBy: 'p',
          status: 'given' as const,
          givenAt: '2026-12-01T10:00:00Z',
        },
      ],
      history: [
        {
          id: 'c2',
          purpose: 'media' as const,
          textVersion: 'v',
          basis: 'self' as const,
          givenBy: 'p',
          status: 'withdrawn' as const,
          givenAt: '2026-12-01T10:00:00Z',
          withdrawnAt: '2026-12-02T10:00:00Z',
        },
      ],
      requests: [{ id: 'r', guardianId: 'g', purposes: ['ai_features' as const], requestedAt: '2026-12-03T10:00:00Z' }],
    };
    assert.equal(consentMark(c, 'learning_data'), 'given');
    assert.equal(consentMark(c, 'ai_features'), 'waits');
    assert.equal(consentMark(c, 'media'), 'withdrawn');
    assert.equal(consentMark(c, 'research'), 'none');
    const days = auditDays([{ at: '2026-12-01T09:00:00' }, { at: '2026-12-01T18:00:00' }, { at: '2026-12-03T08:00:00' }]);
    assert.deepEqual(
      days.map(d => [d.day, d.entries.length]),
      [
        ['2026-12-01', 2],
        ['2026-12-03', 1],
      ],
    );
    assert.ok(erasureConfirmed(' erase ', 'ERASE'));
    assert.ok(erasureConfirmed('διαγραφη', 'ΔΙΑΓΡΑΦΗ'));
    assert.ok(!erasureConfirmed('yes', 'ERASE'));
    assert.ok(!erasureConfirmed('', ''));
  });

  test('inviteInput, auditQuery, consentRows', () => {
    assert.deepEqual(inviteInput('tn_x', { role: 'teacher', days: '7', maxUses: '' }), { tenantId: 'tn_x', role: 'teacher', days: 7 });
    assert.equal(inviteInput('tn_x', { role: 'owner' }).role, 'learner', 'never an owner by invitation');
    assert.deepEqual(auditQuery('tn_x', { outcome: 'denied', actor: '', action: 'org.update_settings' }, 7), {
      tenantId: 'tn_x',
      limit: 50,
      action: 'org.update_settings',
      outcome: 'denied',
      afterSeq: 7,
    });
    assert.equal(auditQuery('tn_x', { outcome: 'nonsense' }).outcome, undefined);
    const rows = consentRows({ learnerId: 'p', underAge: false, inForce: [], history: [], requests: [] });
    assert.equal(rows.length, 5);
    assert.ok(rows.every(r => r.row === undefined));
  });
});

describe('the screens', () => {
  test('the registry: paths under admin, managers only but "my data" and "start teaching", nav 50–59', () => {
    for (const s of ADMIN_SCREENS) {
      assert.ok(s.path === 'admin' || s.path.startsWith('admin/'), s.id);
      assert.ok((s.nav?.order ?? 50) >= 50 && (s.nav?.order ?? 50) <= 59, s.id);
      if (s.id === 'admin.start') assert.ok(s.open && !s.nav, 'start teaching: open to anyone, never in the nav (docs/adr/107)');
      else if (s.id !== 'admin.me') assert.deepEqual(s.roles, ['owner', 'admin'], s.id);
    }
  });

  test('setup: the four steps, done or not, with links', async () => {
    const el = await mountInstScreen('admin.setup', await fake.context(DEMO.owner, demo.school.id));
    const items = await until(() => {
      const x = el.querySelectorAll('.ia-step');
      return x.length === 4 ? x : null;
    });
    assert.ok([...items].every(a => a.getAttribute('href')?.startsWith('#/inst/admin')));
    assert.match(text(el), /Sign the data agreement/);
  });

  test('settings: defaults saved, then a stale revision reads again', async () => {
    const ctx = await fake.context(DEMO.owner, demo.school.id);
    const toasts: string[] = [];
    const el = await mountInstScreen('admin.settings', { ...ctx, toast: t => toasts.push(t) });
    // the owner's design B: read-only rows, no form until a row's Edit is pressed
    const edit = await until(() => el.querySelector<HTMLButtonElement>('#as-edit-lessonMinutes'));
    assert.equal(el.querySelectorAll('.as-rows > li').length, 7);
    assert.equal(el.querySelector('.as-rows form'), null);
    const before = await fake.client(DEMO.owner).orgGetSettings({ tenantId: demo.school.id });
    if (!before.saved) {
      // defaults never saved: kept with one press
      (el.querySelector('.as-keep .ia-main') as HTMLButtonElement).click();
      await until(() => toasts.length);
      assert.ok((await fake.client(DEMO.owner).orgGetSettings({ tenantId: demo.school.id })).saved);
      await until(() => !el.querySelector('.as-keep'));
    }
    (el.querySelector<HTMLButtonElement>('#as-edit-lessonMinutes') ?? edit).click();
    const form = await until(() => el.querySelector<HTMLFormElement>('.as-rows form'));
    assert.equal(el.querySelectorAll('.as-rows form').length, 1, 'one row open at a time');
    set(el, '#as-lessonMinutes', '50');
    const n = toasts.length;
    submit(form);
    await until(() => toasts.length > n && !el.querySelector('.as-rows form'));
    const after = await fake.client(DEMO.owner).orgGetSettings({ tenantId: demo.school.id });
    assert.equal(after.lessonMinutes, 50);
    assert.equal(after.timeZone, before.timeZone, 'the other settings are untouched');
    await until(() => /50 minutes/.test(text(el)));
    // someone else saves in between: the row's revision is stale
    await fake.client(DEMO.owner).orgUpdateSettings({ tenantId: demo.school.id, revision: after.revision, lessonMinutes: 45 });
    (el.querySelector('#as-edit-lessonMinutes') as HTMLButtonElement).click();
    await until(() => el.querySelector('#as-lessonMinutes'));
    set(el, '#as-lessonMinutes', '55');
    submit(el.querySelector('.as-rows form') as HTMLFormElement);
    await until(() => el.querySelector('.ia-err'));
    set(el, '#as-lessonMinutes', '500');
    submit(el.querySelector('.as-rows form') as HTMLFormElement);
    await until(() => /15 to 240/.test(text(el)));
  });

  test('people: an invitation made, then revoked; the roles listed', async () => {
    const el = await mountInstScreen('admin.members', await fake.context(DEMO.owner, demo.school.id));
    await until(() => el.querySelector('details'));
    set(el, '#am-role', 'learner');
    submit((el.querySelector('#am-role') as HTMLElement).closest('form') as HTMLFormElement);
    const code = await until(() => el.querySelector('[aria-live] .ia-item code'));
    assert.ok(code.textContent);
    const revoke = await until(() => [...el.querySelectorAll('button')].find(b => /Revoke/.test(b.textContent)));
    revoke.click();
    await until(() => /Revoked/.test(text(el)));
    assert.match(text(el), /Read the audit log/);
  });

  test('people by name: a role changed, a member removed (asked first), a link added and removed, why I may see a learner', async () => {
    const el = await mountInstScreen('admin.members', await fake.context(DEMO.owner, demo.school.id));
    const row = (id: string) => el.querySelector<HTMLElement>(`[data-person="${id}"]`);
    const staff = await until(() => row(DEMO.teacher));
    assert.match(text(staff), /Nikos Georgiou/, 'S3-02: names, never ids');
    assert.doesNotMatch(text(el), /[0-9a-f]{8}-[0-9a-f]{4}-/);
    assert.equal(row(DEMO.owner)?.querySelector('form'), null, 'no role change or removal of oneself');
    // a role changed
    const learner = DEMO.learners[4] ?? '';
    const f = row(learner)?.querySelector('form') as HTMLFormElement;
    (f.querySelector('select[name="role"]') as HTMLSelectElement).value = 'staff';
    submit(f);
    await until(() => [...(row(learner)?.querySelectorAll('.ia-pill') ?? [])].some(p => /Staff/.test(p.textContent)));
    const m = await fake.client(DEMO.owner).iamListMembers({ tenantId: demo.school.id, role: 'staff' });
    assert.ok(m.items.some(x => x.personId === learner));
    // why I may see a learner (iam.explain_access)
    const why = await until(() =>
      [...(row(DEMO.learners[0] ?? '')?.querySelectorAll('button') ?? [])].find(b => /Why/.test(b.textContent)),
    );
    why.click();
    const box = await until(() => el.querySelector<HTMLElement>('.ia-why'));
    assert.match(text(box), /You may see this learner/);
    // removed, after a yes
    const gone = DEMO.learners[3] ?? '';
    const rm = [...(row(gone)?.querySelectorAll('button') ?? [])].find(b => /Remove/.test(b.textContent)) as HTMLButtonElement;
    rm.click();
    const yes = await until(() => [...(row(gone)?.querySelectorAll('button') ?? [])].find(b => /Yes, remove/.test(b.textContent)));
    yes.click();
    await until(() => !row(gone));
    // R2-S3-04: one compact row each, its commands in "Manage"; the search finds by name
    assert.ok(row(DEMO.teacher)?.querySelector('details.am-manage'));
    const search = el.querySelector<HTMLFormElement>('form.am-filter') as HTMLFormElement;
    (search.querySelector('input[name="q"]') as HTMLInputElement).value = 'chloe';
    submit(search);
    await until(() => !row(DEMO.teacher) && row(DEMO.learners[2] ?? ''));
    (search.querySelector('input[name="q"]') as HTMLInputElement).value = '';
    submit(search);
    await until(() => row(DEMO.teacher));
    // a link added, then removed (its part opens first, and reads the members then)
    const part = el.querySelector<HTMLDetailsElement>('details.am-part') as HTMLDetailsElement;
    part.open = true;
    part.dispatchEvent(new Event('toggle'));
    const lf = (await until(() => el.querySelector('#am-kind'))).closest('form') as HTMLFormElement;
    set(el, '#am-from', DEMO.teacher);
    set(el, '#am-kind', 'teacher_of');
    set(el, '#am-to', DEMO.learners[2] ?? '');
    submit(lf);
    const link = await until(() => el.querySelector<HTMLElement>('[data-kind="teacher_of"]'));
    assert.match(text(link), /Nikos Georgiou.*teacher of.*Chloe Dimou/);
    (link.querySelector('button') as HTMLButtonElement).click();
    await until(() => !el.querySelector('[data-kind="teacher_of"]'));
  });

  test('consent & DPA: the signed version, a learner’s consents, a guardian asked', async () => {
    const el = await mountInstScreen('admin.consent', await fake.context(DEMO.owner, demo.school.id));
    await until(() => new RegExp(DPA_VERSION).test(text(el)));
    // the owner's design B: Agreement and Learners as tabs; every learner a row with a mark per purpose
    assert.equal(el.querySelector('noema-tabs')?.getAttribute('selected'), 'dpa');
    const name = await until(() => el.querySelector<HTMLButtonElement>(`.ad-table button[data-id="${DEMO.learners[0] ?? ''}"]`));
    const active = (await fake.client(DEMO.owner).iamListMembers({ tenantId: demo.school.id, role: 'learner' })).items.filter(
      m => m.status === 'active',
    );
    await until(() => el.querySelectorAll('.ad-table tbody tr').length === active.length);
    assert.equal(el.querySelectorAll('.ad-table thead th').length, 6);
    name.click();
    await until(() => /Learning data/.test(text(el)) && el.querySelector('#ac-guardian'));
    assert.equal(name.getAttribute('aria-expanded'), 'true');
    set(el, '#ac-guardian', DEMO.guardian);
    submit((el.querySelector('#ac-guardian') as HTMLElement).closest('form') as HTMLFormElement);
    await until(() => /Under the age of consent/.test(text(el)));
    // the table says the learner waits for a guardian, and that they are a minor
    await until(
      () => /Waits/.test(text(el.querySelector('.ad-table') as Element)) && /Minor/.test(text(el.querySelector('.ad-table') as Element)),
    );
    assert.match(text(el), /1 learner waits for a guardian/);
    const c = await fake.client(DEMO.owner).iamGetConsents({ tenantId: demo.school.id, learnerId: DEMO.learners[0] ?? '' });
    assert.equal(c.requests.length, 1);
  });

  test('data: retention periods, an erasure and its receipt', async () => {
    const el = await mountInstScreen('admin.data', await fake.context(DEMO.owner, demo.school.id));
    await until(() => el.querySelector('#ar-audit_log'));
    // the owner's design B: one table, one Save
    assert.ok(el.querySelector('.ad-table table #ar-audit_log'));
    assert.equal(el.querySelectorAll('.ad-table form, form .ad-table').length, 1);
    set(el, '#ar-audit_log', '400');
    set(el, '#ar-notifications', '120');
    submit((el.querySelector('#ar-audit_log') as HTMLElement).closest('form') as HTMLFormElement);
    let kept = false;
    for (let i = 0; i < 60 && !kept; i++) {
      await new Promise(r => setTimeout(r, 50));
      const r = await fake.client(DEMO.owner).auditGetRetention({ tenantId: demo.school.id });
      kept = r.categories.find(k => k.id === 'audit_log')?.days === 400 && r.categories.find(k => k.id === 'notifications')?.days === 120;
    }
    assert.ok(kept, 'both periods saved with one Save');
    // the erasure: a wrong word erases nothing, the word itself does
    set(el, '#ae-person', DEMO.learners[5] ?? '');
    set(el, '#ae-confirm', 'yes');
    submit((el.querySelector('#ae-person') as HTMLElement).closest('form') as HTMLFormElement);
    await new Promise(r => setTimeout(r, 50));
    assert.equal(el.querySelector('[role="status"] .ia-pill'), null);
    set(el, '#ae-person', DEMO.learners[5] ?? '');
    set(el, '#ae-confirm', 'erase');
    submit((el.querySelector('#ae-person') as HTMLElement).closest('form') as HTMLFormElement);
    await until(() => el.querySelector('[role="status"] .ia-pill'));
    assert.match(text(el), /Receipt/);
  });

  test('audit: the log, a filter, the chain intact', async () => {
    const ctx = await fake.context(DEMO.owner, demo.school.id);
    let walks = 0;
    const verifyChain = ctx.ops.auditVerifyChain.bind(ctx.ops);
    const ops = { ...ctx.ops, auditVerifyChain: (i: Parameters<typeof verifyChain>[0]) => (walks++, verifyChain(i)) };
    const el = await mountInstScreen('admin.audit', { ...ctx, ops });
    await until(() => el.querySelectorAll('.ia-item').length > 0);
    // R2-S3-07: the actions in words, what they were about by name, never an id or a code on screen
    assert.match(text(el), /Created the institution|Signed the data agreement|Created a class/);
    const shown = el.cloneNode(true) as Element;
    shown.querySelectorAll('noema-tip').forEach(t => {
      t.remove();
    });
    assert.doesNotMatch(text(shown), /[0-9a-f]{8}-[0-9a-f]{4}-|\btn_|org\.create_tenant/);
    // R2-S3-13: a second press while the check runs starts nothing
    const verify = el.querySelector('.ia-head button') as HTMLButtonElement;
    verify.click();
    verify.click();
    await until(() => /Intact/.test(text(el)));
    assert.equal(walks, 1, 'one walk of the chain');
    assert.match(text(el), /anchor/i, 'the last anchor, verified or not');
    assert.doesNotMatch(text(el), /By [0-9a-f]{8}-/, 'S3-02: a person by name');
    // the owner's design B: the entries by day, the outcome as chips, person and operation in a fold
    assert.ok(el.querySelector('h2.ad-day'));
    assert.match(text(el), /Today|Yesterday|\d{4}/);
    const refused = [...el.querySelectorAll<HTMLButtonElement>('.ad-chips button')].find(b => /Refused/.test(b.textContent));
    refused?.click();
    await until(() => refused?.getAttribute('aria-pressed') === 'true' && el.querySelector('.ia-empty, .ia-item'));
    [...el.querySelectorAll<HTMLButtonElement>('.ad-chips button')].find(b => /^\s*All\s*$/.test(b.textContent))?.click();
    await until(() => el.querySelectorAll('.ia-item').length > 0);
    set(el, '#aa-action', 'tutor.refund');
    submit(el.querySelector('form') as HTMLFormElement);
    await until(() => /No entries match/.test(text(el)));
  });

  test('oversight: the waiting call approved, the queue empty; a teacher may not decide', async () => {
    await assert.rejects(
      fake.client(DEMO.teacher).auditDecideOversight({ tenantId: demo.school.id, itemId: item, decision: 'approved' }),
      (e: { code?: string }) => e.code === 'auth.forbidden',
    );
    const el = await mountInstScreen('admin.oversight', await fake.context(DEMO.owner, demo.school.id));
    const approve = await until(() => el.querySelector<HTMLButtonElement>('.ov-card .ia-main'));
    // the owner's design B: a review card in words, the code in the ⓘ, what changes folded
    assert.match(text(el.querySelector('h1') as Element), /To approve \(1\)/);
    assert.match(text(el), /An assistant’s action/);
    assert.match(text(el), /learn\.set_metacog_stage/);
    assert.ok(el.querySelector('.ov-card details summary'));
    approve.click();
    await until(() => /Nothing waits for you/.test(text(el)));
    const log = await fake.client(DEMO.owner).auditSearch({ tenantId: demo.school.id, action: 'oversight.decide' });
    assert.equal(log.entries.at(-1)?.target, item);
  });

  test('my data: a learner gives and withdraws a consent and asks for an export', async () => {
    const me = DEMO.learners[1] ?? '';
    const el = await mountInstScreen('admin.me', await fake.context(me, demo.school.id), instServices('el'));
    const give = await until(() => el.querySelector<HTMLButtonElement>('.ia-item .ia-actions button'));
    give.click();
    await until(() => el.querySelector('.ia-item [data-consent="given"]'));
    const c = await fake.client(me).iamGetConsents({ tenantId: demo.school.id, learnerId: me });
    assert.equal(c.inForce[0]?.textVersion, consentVersion('learning_data'));
    (el.querySelector('.ia-item [data-consent="given"]') as HTMLButtonElement).click();
    await until(() => !el.querySelector('.ia-item [data-consent="given"]'));
    const exp = [...el.querySelectorAll('.ia-card .ia-actions button')].find(b => /αρχείου/.test(b.textContent)) as HTMLButtonElement;
    exp.click();
    await until(() => el.querySelector('.ia-card [role="status"] .ia-pill'));
    // S3-26: the job is polled by itself and kept for the tab: coming back resumes it
    assert.ok(sessionStorage.getItem(`noema.inst.export:${demo.school.id}:${me}`));
    document.body.replaceChildren();
    const back = await mountInstScreen('admin.me', await fake.context(me, demo.school.id));
    await until(() => back.querySelector('.ia-card [role="status"] .ia-pill'));
  });

  test('my data: my corrections to the pedagogy dictionary and their decisions (pedagogy.list_my_corrections)', async () => {
    const ctx = await fake.context(DEMO.teacher, demo.school.id);
    const item = {
      id: 'pc_1',
      release: 'r1',
      target: 'term' as const,
      targetId: 'scaffolding',
      field: 'summary' as const,
      proposed: 'Support that is taken away step by step',
      reason: 'clearer',
      proposedAt: '2026-12-01T10:00:00Z',
      status: 'approved' as const,
      decidedAt: '2026-12-02T10:00:00Z',
    };
    const ops = new Proxy(ctx.ops, {
      get: (t, p, r) => (p === 'pedagogyListMyCorrections' ? () => Promise.resolve({ items: [item] }) : (Reflect.get(t, p, r) as unknown)),
    });
    const el = await mountInstScreen('admin.me', { ...ctx, ops });
    const li = await until(() => el.querySelector('[data-status="approved"]'));
    assert.match(text(li), /scaffolding.*Accepted.*taken away step by step.*decided/);
  });

  test('my data: the name others see; a guardian types no id; an owner is told to hand over before erasure', async () => {
    const me = DEMO.learners[2] ?? '';
    const el = await mountInstScreen('admin.me', await fake.context(me, demo.school.id));
    const name = await until(() => {
      const x = el.querySelector<HTMLInputElement>('#am-name');
      return x?.value ? x : null;
    });
    assert.equal(name.value, 'Chloe Dimou');
    name.value = 'Chloé Dimou';
    submit(name.closest('form') as HTMLFormElement);
    await until(async () => {
      const p = await fake.client(DEMO.teacher).iamGetPeople({ tenantId: demo.school.id, personIds: [me] });
      return p.items[0]?.displayName === 'Chloé Dimou';
    });
    document.body.replaceChildren();
    const g = await mountInstScreen('admin.me', await fake.context(DEMO.guardian, demo.school.id));
    await until(() => /Consents of Ana Pappa/.test(text(g)));
    assert.equal(g.querySelector('input[name="child"]'), null, 'S3-02: no typed id');
    document.body.replaceChildren();
    const o = await mountInstScreen('admin.me', await fake.context(DEMO.owner, demo.school.id));
    await until(() => /hand the institution over/.test(text(o)));
    assert.equal(o.querySelector('input[name="sure"]'), null, 'S3-27');
  });

  test('every key the screens use is in all five catalogs', () => {
    const cats = instCatalogs();
    const en = Object.keys(cats['en'] ?? {}).filter(k => k.startsWith('inst.admin.'));
    assert.ok(en.length > 200);
    for (const loc of INST_LOCALES) for (const k of en) assert.ok(cats[loc]?.[k], `${loc}: ${k}`);
  });
});
