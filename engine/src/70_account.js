/* ===================== Account menu: profile, subjects, backup & restore, cloud ===================== */
/** Collapsible section (closed by default) with an optional status pill and ⓘ tooltip. */
function accSection(icon, title, { status = null, info = null, open = false, body }) {
  // icon: an emoji (the older sections) or { line: '<src/ui/art/icons.ts key>' }, a line icon of the new frame (no emoji on new headers)
  const head = icon && typeof icon === 'object' ? [h('span', { class: 'ns-svg accico', html: window.NoemaArt ? NoemaArt.svg(icon.line, 'i') : '' }), ' ', title] : [`${icon} ${title}`];
  const ti = info ? tip(info, { within: true }) : null;   // the summary is the control: the ⓘ describes it, never a control inside it
  const d = h('details', { class: 'accsec', open: open || null },
    h('summary', { 'aria-describedby': ti ? ti.dataset.box : null }, h('span', { class: 'chev' }, '▸'), h('span', { class: 'grow' }, ...head), ti, status ? h('span', { class: 'pill ' + (status.ok ? 'c' : 'warnpill') }, status.text) : null),
    h('div', { class: 'accsecbody' }, body));
  return d;
}
/** Settings › Data: the outside activities (external-embed@1, docs/INTERACTIVE_EMBED.md) the learner let open without asking — one quiet
    line with ⓘ and "Ask again" (S.settings.embedOk, an account setting, src/runtimes/external-embed); nothing at all while there is no yes to forget. */
function embedConsentRow() {
  const chosen = () => (S.settings?.embedOk && typeof S.settings.embedOk === 'object' ? Object.keys(S.settings.embedOk) : []), ids = chosen();
  if (!ids.length) return null;
  const providers = window.NoemaCore?.runtimes?.checks?.embed?.PROVIDERS || [];
  const names = ids.map(id => providers.find(p => p.id === id)?.name || id);
  const row = h('div', { class: 'subrow embedconsent', 'data-embed-consent': '' },
    h('span', { class: 'grow tiny' }, tE('engine.act.embed.settings', { names: window.NoemaI18n?.fmt?.list ? NoemaI18n.fmt.list(names) : names.join(', ') }), ' ', tip(tE('engine.act.embed.settingsTip'))),
    h('button', { class: 'btn small ghost', type: 'button', onclick: () => { S.settings.embedOk = {}; save(); row.remove(); toast(tE('engine.act.embed.forgotten')); } }, tE('engine.act.embed.forget')));
  return row;
}
/** Settings › Data and sync: "Space on this device" — what the app keeps here and what the browser allows (NoemaCore.storage.estimate),
    and whether it promised to keep it (persist); a button asks it to. The account itself is in IndexedDB, which grows with the
    device's free space (src/adapters/browser/kv-mirror.ts). */
function deviceSpaceSection() {
  const ST = window.NoemaCore?.storage;
  if (!ST?.estimate) return null;
  const line = h('span', { class: 'tiny' }, '…');   // i18n-ignore (a placeholder)
  const note = h('span', { class: 'tiny muted' });
  const btn = h('button', { class: 'btn small', type: 'button', 'data-space': 'keep', hidden: true, onclick: keep });
  btn.textContent = tE('engine.space.keep');
  const sec = accSection({ line: 'download' }, tE('engine.space.title'), { status: { ok: false, text: '…' }, info: tE('engine.space.info'),   // i18n-ignore (a placeholder)
    body: h('div', { class: 'act-spaceset', 'data-space': 'section' }, h('div', { class: 'row' }, line), h('div', { class: 'row' }, note), h('div', { class: 'row' }, btn)) });
  const pill = sec.querySelector('summary .pill');
  async function draw() {
    const e = await ST.estimate().catch(() => null);
    const kept = !!e?.persisted;
    pill.className = 'pill ' + (kept ? 'c' : 'warnpill'); pill.textContent = tE(kept ? 'engine.space.kept' : 'engine.space.mayEvict');
    line.textContent = e?.usage == null ? tE('engine.space.unknown') : e.quota ? tE('engine.space.used', { used: fmtBytes(e.usage), quota: fmtBytes(e.quota) }) : tE('engine.space.usedOnly', { used: fmtBytes(e.usage) });
    note.textContent = tE(kept ? 'engine.space.keptLine' : 'engine.space.notKeptLine');
    btn.hidden = kept;
  }
  async function keep() {
    btn.disabled = true;
    const yes = await ST.persist().catch(() => false);
    btn.disabled = false;
    if (!yes) toast(tE('engine.space.refused'), 5000);
    draw();
  }
  draw();
  return sec;
}
/** Settings › Data and sync: "Prepare Python for offline" — the core, numpy, scipy and the allow-listed extras, with progress and what is
    on the device (one line; the details per part in its ⓘ). Only where Python activities can run (the website, the runtime switched on).
    The service is the runtime's own (src/runtimes/py-module: ACT.runtime('py-module@1') → .py), loaded when the section is drawn. */
function pyOfflineSection() {
  const ID = 'py-module@1';   // i18n-ignore
  if (typeof ACT === 'undefined' || !ACT.enabled(ID)) return null;
  const line = h('span', { class: 'tiny' }, tE('engine.py.checking'));
  const info = h('span', {});
  const bar = h('progress', { class: 'act-pybar', max: '1', value: '0', hidden: true });
  const btn = h('button', { class: 'btn small', type: 'button', 'data-py': 'prepare', hidden: true, onclick: () => prepare(false) });
  const body = h('div', { class: 'act-pyset' }, h('div', { class: 'row' }, line, info), h('div', { class: 'row' }, btn, bar));
  const sec = accSection({ line: 'download' }, tE('engine.py.title'), { status: { ok: false, text: '…' }, info: tE('engine.py.info'), body });   // i18n-ignore (a placeholder)
  const pill = sec.querySelector('summary .pill');
  const service = () => ACT.runtime(ID).then(rt => rt?.py || null, () => null);
  let all = null;
  const setPill = (ok, text) => { pill.className = 'pill ' + (ok ? 'c' : 'warnpill'); pill.textContent = text; };
  async function draw() {
    let n = null, st = null;
    try { const PY = await service(); if (!PY) throw new Error('no python'); const man = await PY._manifest(); all = ['numpy', 'scipy', ...Object.keys(man.wheels || {})]; n = await PY.need(all); st = await PY.status(); } catch (e) { n = null; }
    if (!sec.isConnected && n === null) return;
    if (!n) { setPill(false, tE('engine.py.notReady')); line.textContent = tE('engine.py.noFiles'); btn.hidden = true; info.replaceChildren(); return; }
    const ready = n.missing === 0;
    setPill(ready, ready ? tE('engine.py.ready') : n.missing < n.files ? tE('engine.py.partly') : tE('engine.py.notReady'));
    line.textContent = ready ? tE('engine.py.have', { size: fmtBytes(n.bytes) }) : tE('engine.py.part', { have: fmtBytes(n.bytes - n.missingBytes), total: fmtBytes(n.bytes) });
    const G = st && st.groups ? st.groups : {};
    const parts = Object.entries(G).map(([k, g]) => `${k === 'core' ? 'Python' : k} ${fmtBytes(g.bytes)} ${g.ready ? '✓' : '—'}`).join(' · ');   // i18n-ignore (names and marks)
    info.replaceChildren(tip(parts + '\n' + (st && st.persisted ? tE('engine.py.kept') : tE('engine.py.mayEvict'))));
    btn.textContent = tE('engine.py.prepare', { size: fmtBytes(n.missingBytes) }); btn.hidden = ready; btn.disabled = false;
  }
  async function prepare(force) {
    btn.disabled = true; bar.hidden = false; bar.value = 0;
    const onProgress = d => { if (d.totalBytes) { bar.value = d.bytes / d.totalBytes; line.textContent = tE('engine.py.progress', { done: fmtBytes(d.bytes), total: fmtBytes(d.totalBytes) }); } };
    let r; try { const PY = await service(); if (!PY) throw Object.assign(new Error('no python'), { code: 'unavailable' }); r = await PY.prepareOffline({ include: all || ['numpy', 'scipy'], onProgress, force }); } catch (e) { r = { ok: false, failed: [{}], code: e.code }; }
    bar.hidden = true;
    if (r.code === 'save-data') {
      line.textContent = tE('engine.py.saveData'); btn.disabled = false;
      btn.replaceWith(h('button', { class: 'btn small', type: 'button', 'data-py': 'anyway', onclick: e => { e.target.replaceWith(btn); prepare(true); } }, tE('engine.py.anyway')));
      return;
    }
    await draw();
    if (!r.ok) line.textContent = tE('engine.py.failed', { n: (r.failed || []).length || 1 });
  }
  draw();
  return sec;
}
const fmtBytes = n => n > 1e6 ? tE('engine.common.sizeMB', { size: window.NoemaI18n?.fmt ? NoemaI18n.fmt.number(n / 1e6, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : (n / 1e6).toFixed(1) }) : n > 1e3 ? tE('engine.common.sizeKB', { size: nf(Math.round(n / 1e3)) }) : tE('engine.common.sizeB', { size: nf(n) });
/** A moment / a day / a time of day in the UI language (the same fields the browser's toLocale…String() shows). */
const WHEN_DAY = { year: 'numeric', month: 'numeric', day: 'numeric' }, WHEN_TIME = { hour: 'numeric', minute: '2-digit', second: '2-digit' };
const fmtWhen = t => t ? (window.NoemaI18n?.fmt ? NoemaI18n.fmt.date(t, { ...WHEN_DAY, ...WHEN_TIME }) : new Date(t).toLocaleString()) : '—';
const fmtDay = t => window.NoemaI18n?.fmt ? NoemaI18n.fmt.date(t, WHEN_DAY) : new Date(t).toLocaleDateString();
const fmtTime = t => window.NoemaI18n?.fmt ? NoemaI18n.fmt.time(t, WHEN_TIME) : new Date(t).toLocaleTimeString();
/** A language's name in the UI language (Intl.DisplayNames), for the learner (else the English one the prompts use). */
const uiLangName = code => window.NoemaI18n?.fmt?.langName ? NoemaI18n.fmt.langName(code) : window.NoemaLLM?.langLabel ? NoemaLLM.langLabel(code) : code;
/** the 🗣 language the tutor writes in ('' = automatic: the app's language) */
const chatLang = () => S.settings.chatLang || '';
/** 🗣 the language of the AI conversations: automatic, the course's language, every UI language (the tutor's choices) */
function chatLangSelect({ cls = '', onChange = null, persist = true } = {}) {
  return h('select', { class: cls, title: tE('engine.tutor.chatLangTip'), 'aria-label': tE('engine.tutor.chatLangAria'), onchange: e => { if (persist) { S.settings.chatLang = e.target.value; save(); } onChange?.(e.target.value); } },
    ...TUTOR_UI.chatLangs().map(([v, l]) => h('option', { value: v, selected: TUTOR_UI.chatLangIs(v) || (!v && !chatLang()), ...(v ? { lang: v } : {}) }, '🗣 ' + l)));
}
/** A restore point's name in the UI language of now: its catalog key (k, p) when it has one, else the words it was saved with. */
const storedLabel = x => x.k && window.NoemaI18n?.has(x.k) ? tE(x.k, x.p || {}) : x.label;
/** A cloud snapshot's name: the app's own snapshots are stored with fixed English names (matched by engine/cloud.js too) → the UI language;
    any other name (older snapshots taken in another language, self-tests) as stored. */
const SNAP_LABEL = { 'Manual snapshot': 'engine.cl.snapManual', 'Daily auto-snapshot': 'engine.cl.snapDaily' };   // i18n-ignore (stored names)
const snapLabel = l => Object.prototype.hasOwnProperty.call(SNAP_LABEL, l) ? tE(SNAP_LABEL[l]) : l;
function accountSettings() { try { return JSON.parse(Noema.kv.get(Noema.kv.accountKey('settings')) || '{}'); } catch (e) { return {}; } }
function putAccountSettings(patch) { flushSave(); const s = Object.assign(accountSettings(), patch); Noema.kv.set(Noema.kv.accountKey('settings'), JSON.stringify(s)); Object.assign(S.settings, patch); seeSettings(); }

const ME_PAGE = { profile: 'me/profile', settings: 'me/ai', subjects: 'subjects', backup: 'me/data', cloud: 'me/data', help: 'help' };
/** the account's pages: the frame's (Me ›, the Subjects page, Help) */
function openAccountMenu(tab = 'profile') { TUTOR_UI?.close(); $$('.modal').forEach(m => m.remove()); go('#/' + (ME_PAGE[tab] || 'me')); }

/** A subject's name for people: its title, else the Roadmap step it was made for, else its id made readable ("cur-bq29at-prerequisite-round-1-storage-tables-k8jn" → "Prerequisite round 1 storage tables"). */
function subjectLabel(sid, list = []) {
  const m = list.find(s => s.id === sid); if (m?.title) return m.title;
  if (sid === SUBJ.id) return SUBJ.title;
  const st = window.NoemaCurriculum?.stepsOf?.(ACCOUNT.id, sid)?.[0]; if (st?.c.nodes[st.nid]?.title) return window.NoemaCurriculum.shownNode(st.c, st.nid).title;
  const w = String(sid).replace(/^cur-[a-z0-9]+-/, '').replace(/-[a-z0-9]{4}$/, '').replace(/[-_]+/g, ' ').trim();
  return w ? w[0].toUpperCase() + w.slice(1) : sid;
}
const ACC_VIEWS = {
  /** ⚙️ Settings: the AI (Gemini for the tutor, Claude optionally), how the app looks and studies, this subject. */
  /** opts.only = 'ai': just the AI sections (the shell has its own page for language and appearance). */
  settings(body, close, opts = {}) {
    const set = accountSettings(); const CL = window.NoemaClaude; const acc = ACCOUNT.id;
    // — Gemini (the tutor and every in-app AI helper)
    const key = h('input', { type: 'password', value: S.settings.apiKey || '', placeholder: 'AIza…', autocomplete: 'off', 'aria-label': tE('engine.acc.geminiKey') });   // i18n-ignore (the shape of a key)
    const sel = h('select', { 'aria-label': tE('engine.acc.geminiModel') }, ...(S.settings.models.length ? S.settings.models : TUTOR_UI.gemini.fallbackModels).map(m => h('option', { value: m, selected: m === S.settings.model }, m)));
    const gstat = h('div', { class: 'tiny' }, S.settings.model ? tE('engine.acc.currentModel', { model: S.settings.model }) : tE('engine.acc.modelOnFirstUse'));
    const geminiBox = h('div', {},
      !S.settings.apiKey ? h('div', { class: 'callout warn' }, h('span', { class: 'ci' }, '🔑'), h('b', { class: 't' }, tE('engine.acc.noGeminiKey')), h('div', {}, tE('engine.acc.freeTwoMin') + ' ', h('button', { class: 'linkish', onclick: () => openGuide('gemini') }, tE('engine.acc.showMeHow')))) : null,
      h('div', { class: 'field' }, h('label', {}, tE('engine.acc.geminiKey') + ' ', tip(tE('engine.acc.geminiKeyTip'))), key, h('div', { class: 'tiny' }, ACCOUNT.kind === 'cloud' ? tE('engine.acc.keyStoredCloud') : tE('engine.acc.keyStoredLocal'))),
      h('div', { class: 'field' }, h('label', {}, tE('engine.acc.geminiModel')), sel,
        h('div', { class: 'row' },
          h('button', { class: 'btn small', onclick: async () => { S.settings.apiKey = key.value.trim(); gstat.textContent = tE('engine.acc.detecting'); try { const ms = await TUTOR_UI.gemini.detect(); sel.innerHTML = ''; ms.forEach(m => sel.append(h('option', { value: m, selected: m === S.settings.model }, m))); gstat.textContent = tE('engine.acc.foundModels', { n: ms.length, model: S.settings.model }); } catch (e) { gstat.textContent = '⚠️ ' + errText(e); } } }, '🔍 ' + tE('engine.acc.detectModels')),
          h('button', { class: 'btn small', onclick: async () => { S.settings.apiKey = key.value.trim(); S.settings.model = sel.value; save(); gstat.textContent = tE('engine.acc.testing'); try { const t = await TUTOR_UI.gemini.test('Reply with exactly: ' + tE('engine.acc.testReply')); gstat.textContent = '✅ ' + t.trim().slice(0, 80); } catch (e) { gstat.textContent = '⚠️ ' + errText(e); } } }, '🧪 ' + tE('engine.acc.test'))),   // i18n-ignore (a prompt)
        gstat));
    // — Claude (optional): the API key for ✨ Create with Claude and curricula; never synced
    const ckey = h('input', { type: 'password', value: CL ? CL.Key.get(acc) : '', placeholder: 'sk-ant-…', autocomplete: 'off', spellcheck: 'false', 'aria-label': tE('engine.acc.claudeKey') });   // i18n-ignore (the shape of a key)
    const remember = h('input', { type: 'checkbox', checked: CL ? (CL.Key.remembered(acc) || !CL.Key.get(acc)) : true });
    const jgetA = (k, d) => { try { const v = Noema.kv.get(Noema.kv.accountKey(k)); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
    const cmodel = h('select', { 'aria-label': tE('engine.acc.claudeModel') }, h('option', { value: '' }, tE('engine.acc.newestSonnet')));
    const savedModel = jgetA('claudeModel', ''); if (savedModel) cmodel.append(h('option', { value: savedModel, selected: true }, savedModel));
    const cbudget = h('input', { type: 'number', min: 1, step: 1, value: jgetA('claudeBudget', 15), style: { width: '90px' }, 'aria-label': tE('engine.acc.limitSubjectAria') });
    const nbudget = h('input', { type: 'number', min: 1, step: 1, value: set.curBudget || 8, style: { width: '90px' }, 'aria-label': tE('engine.acc.limitStepAria') });
    const curProv = h('select', { 'aria-label': tE('engine.acc.curAI') }, ...[['', tE('engine.acc.prov_rec')], ['claudeapp', '💬 ' + tE('engine.acc.prov_claudeapp')], ['auto', tE('engine.acc.prov_auto')], ['claude', tE('engine.acc.prov_claude')], ['gemini', tE('engine.acc.prov_gemini')]].map(([v, l]) => h('option', { value: v, selected: (set.curProvider || '') === v }, l)));
    const cstat = h('div', { class: 'tiny' });
    const checkClaude = async () => {
      const k = ckey.value.trim();
      if (!k) { CL.Key.forget(acc); cstat.textContent = tE('engine.acc.noClaudeKey'); return true; }
      if (!CL.Key.looksValid(k)) { cstat.textContent = '⚠️ ' + tE('engine.acc.notClaudeKey'); return false; }
      cstat.textContent = '⏳ ' + tE('engine.acc.checking');
      try { const ms = await CL.models(k); const cur = cmodel.value; cmodel.innerHTML = ''; cmodel.append(h('option', { value: '' }, tE('engine.acc.newestSonnet') + ' — ' + CL.defaultModel(ms)), ...ms.map(m => h('option', { value: m.id, selected: m.id === cur }, m.name))); CL.Key.set(acc, k, remember.checked); cstat.textContent = '✅ ' + (remember.checked ? tE('engine.acc.keyWorksRemembered') : tE('engine.acc.keyWorksTab')); return true; }
      catch (e) { cstat.textContent = '❌ ' + errText(e); return false; }
    };
    const claude = !CL ? h('p', { class: 'tiny' }, tE('engine.acc.noClaudeModule')) : h('div', {},
      h('p', { class: 'tiny' }, tE('engine.acc.claudeIntro')),
      h('div', { class: 'field' }, h('label', {}, tE('engine.acc.claudeKey') + ' ', tip(tE('engine.acc.claudeKeyTip'))), ckey,
        h('label', { class: 'row tiny' }, remember, tE('engine.acc.remember')),
        h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: checkClaude }, '✔️ ' + tE('engine.acc.checkKey')), CL.Key.get(acc) ? h('button', { class: 'btn small ghost', onclick: () => { CL.Key.forget(acc); ckey.value = ''; cstat.textContent = '🗑 ' + tE('engine.acc.keyRemoved'); } }, tE('engine.acc.removeKey')) : null), cstat),
      h('div', { class: 'field' }, h('label', {}, tE('engine.acc.claudeModel') + ' ', tip(tE('engine.acc.claudeModelTip'))), cmodel),
      h('div', { class: 'row' }, h('div', { class: 'field' }, h('label', {}, tE('engine.acc.limitSubject')), cbudget), h('div', { class: 'field' }, h('label', {}, tE('engine.acc.limitStep')), nbudget)),
      h('div', { class: 'field' }, h('label', {}, tE('engine.acc.curAI') + ' ', tip(tE('engine.acc.curAITip'))), curProv),
      h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => { close(); Noema.claudeGuide(); } }, '✨ ' + tE('engine.acc.createWithClaude')), h('button', { class: 'btn small', onclick: () => openAccountMenu('help') }, '❓ ' + tE('engine.acc.howClaude'))));
    if (CL && CL.Key.get(acc)) setTimeout(checkClaude, 0);
    // — display & studying
    const theme = h('select', { 'aria-label': tE('engine.acc.theme') }, ...[['auto', tE('engine.acc.themeAuto')], ['light', tE('engine.acc.themeLight')], ['dark', tE('engine.acc.themeDark')]].map(([v, l]) => h('option', { value: v, selected: S.settings.theme === v }, l)));
    const goal = h('input', { type: 'number', min: 20, step: 10, value: S.settings.goal, 'aria-label': tE('engine.acc.goal') });
    const snd = h('input', { type: 'checkbox', checked: S.settings.sound });
    const chunk = h('input', { type: 'checkbox', checked: S.settings.chunk });
    const uiL = h('select', { 'aria-label': t('set.uiLang') }, h('option', { value: '', selected: !S.settings.lang }, t('set.uiLangAuto', { lang: NoemaI18n.LOCALES.find(l => l.tag === NoemaI18n.browser())?.name })),
      ...NoemaI18n.LOCALES.filter(l => NoemaI18n.available().includes(l) || l.tag === S.settings.lang).map(l => h('option', { value: l.tag, selected: S.settings.lang === l.tag, lang: l.tag }, `${l.name} · ${l.tag}`)));
    const chatL = chatLangSelect({ persist: false });
    const langBox = h('div', {}, h('div', { class: 'field' }, h('label', {}, tE('engine.acc.chatLang') + ' ', tip(tE('engine.acc.chatLangTip'))), chatL,
      h('div', { class: 'tiny' }, tE('engine.acc.chatLangNote', { title: SUBJ.title, lang: uiLangName(SUBJ.language || 'en') }))));
    const display = h('div', {}, h('div', { class: 'row' }, h('div', { class: 'field' }, h('label', {}, tE('engine.acc.theme')), theme), h('div', { class: 'field' }, h('label', {}, tE('engine.acc.goal')), goal)),
      h('div', { class: 'field' }, h('label', {}, t('set.uiLang') + ' ', tip(t('set.uiLangTip'))), uiL),
      h('label', { class: 'row', style: { margin: '8px 0' } }, snd, tE('engine.acc.sound')),
      h('label', { class: 'row', style: { margin: '8px 0' } }, chunk, tE('engine.acc.chunk')));
    const subject = h('div', { class: 'row' },
      h('button', { class: 'btn small', onclick: () => show('backup') }, '💾 ' + tE('engine.acc.backupBtn')),
      h('button', { class: 'btn small', onclick: () => confirmBox(tE('engine.home.resetConfirm', { title: SUBJ.title }), async () => { await Noema.backup.restorePoint(ACCOUNT.id, tE('engine.home.resetPoint', { title: SUBJ.title }), { k: 'engine.home.resetPoint', p: { title: SUBJ.title } }); learnt('subject.reset', null); flushSave(); close(); route(); renderTopStats(); }) }, '🗑️ ' + tE('engine.acc.resetBtn', { title: SUBJ.title })));
    const show = t => openAccountMenu(t);
    const hasClaude = !!(CL && CL.Key.get(acc));
    body.append(
      accSection('🤖', tE('engine.acc.secGemini'), { status: { ok: !!S.settings.apiKey, text: S.settings.apiKey ? tE('engine.acc.keySet') : tE('engine.acc.noKey') }, open: !S.settings.apiKey, body: geminiBox }),
      accSection('✨', tE('engine.acc.secClaude'), { status: { ok: true, text: hasClaude ? tE('engine.acc.claudeOnDevice') : tE('engine.acc.claudeAppNoKey') }, info: tE('engine.acc.secClaudeInfo'), body: claude }),
      accSection('🗣️', tE('engine.acc.chatLang'), { status: { ok: true, text: chatLang() ? uiLangName(chatLang()) : tE('engine.acc.chatLangAuto', { lang: uiLangName(uiLang()) }) }, body: langBox }),
      opts.only === 'ai' ? null : accSection('🎨', tE('engine.acc.secDisplay'), { open: !!S.settings.apiKey, body: display }),
      opts.only === 'ai' || !window.NoemaShell?.mt ? null : accSection('🌐', t('mt.set.title'), { body: NoemaShell.mt.panel(acc, { heading: false }) }),   // machine translation of shared texts: consent, provider, caps (src/features/translation, docs/i18n.md §11) — like Me › Language & appearance
      opts.only === 'ai' ? null : accSection('📘', tE('engine.acc.secSubject', { title: SUBJ.title }), { body: subject }),
      h('div', { class: 'row', style: { justifyContent: 'flex-end', marginTop: '16px' } },
        h('button', { class: 'btn primary', 'data-act': 'save-settings', onclick: async () => {
          S.settings.apiKey = key.value.trim(); S.settings.model = sel.value; S.settings.theme = theme.value; S.settings.goal = Math.max(20, +goal.value || 120); S.settings.sound = snd.checked; S.settings.chunk = chunk.checked; S.settings.chatLang = chatL.value; const relabel = (S.settings.lang || '') !== uiL.value; S.settings.lang = uiL.value || undefined; save();
          putAccountSettings({ curProvider: curProv.value || undefined, curBudget: Math.max(1, +nbudget.value || 8) });
          if (CL) { Noema.kv.set(Noema.kv.accountKey('claudeBudget'), JSON.stringify(Math.max(1, +cbudget.value || 15))); if (cmodel.value) Noema.kv.set(Noema.kv.accountKey('claudeModel'), JSON.stringify(cmodel.value)); else Noema.kv.del(Noema.kv.accountKey('claudeModel'));
            if ((ckey.value.trim() || '') !== CL.Key.get(acc) || remember.checked !== CL.Key.remembered(acc)) { if (!(await checkClaude())) return; } }
          if (relabel) { flushSave(); location.reload(); return; }   // the menus are drawn once: show them in the new language
          applyTheme(); close(); route(); toast(tE('engine.acc.saved'));
        } }, tE('engine.acc.saveSettings'))));
  },

  profile(body, close) {
    const set = accountSettings();
    const name = h('input', { value: ACCOUNT.name, maxlength: 30 });
    const emoji = h('input', { value: ACCOUNT.emoji || '🙂', maxlength: 4, style: { width: '80px', textAlign: 'center', fontSize: '22px' } });
    const learner = h('textarea', { class: 'answer', style: { minHeight: '90px' }, placeholder: tE('engine.acc.learnerPh') }, set.learner || ACCOUNT.learner || '');
    const ask = h('input', { type: 'checkbox', checked: set.askSubjectOnStart ?? Noema.config.askSubjectOnStart });
    const pin = h('input', { type: 'password', inputmode: 'numeric', maxlength: 8, placeholder: ACCOUNT.pin ? tE('engine.acc.newPin') : tE('engine.acc.optPin') });
    const bySub = Object.entries(Noema.stats.get().bySubject || {}).sort((a, b) => b[1] - a[1]);
    // each chip names its subject (a Roadmap step's subject by its step), never by its id
    const xpChips = bySub.map(([sid, xp]) => h('span', { class: 'pill', 'data-sid': sid }, tE('engine.acc.xpChip', { title: subjectLabel(sid), n: xp })));
    Noema.subjectsFor(ACCOUNT.id).then(list => xpChips.forEach(c => { c.textContent = tE('engine.acc.xpChip', { title: subjectLabel(c.dataset.sid, list), n: bySub.find(x => x[0] === c.dataset.sid)[1] }); })).catch(NoemaCore.errors.catcher('engine.acc.xpChips', { severity: 'debug' }));
    body.append(
      h('div', { class: 'row' }, h('div', { class: 'field grow' }, h('label', {}, tE('engine.acc.name')), name), h('div', { class: 'field' }, h('label', {}, tE('engine.acc.emoji')), emoji)),
      h('div', { class: 'field' }, h('label', {}, tE('engine.acc.aboutMe') + ' ', tip(tE('engine.acc.aboutMeTip'))), learner),
      h('label', { class: 'row', style: { margin: '8px 0' } }, ask, tE('engine.acc.askOnStart')),
      ACCOUNT.kind === 'local' ? h('div', { class: 'field' }, h('label', {}, tE('engine.acc.pin')), h('div', { class: 'row' }, pin, ACCOUNT.pin ? h('button', { class: 'btn small', onclick: () => { Noema.saveLocalAccount({ ...ACCOUNT, pin: null }); toast(tE('engine.acc.pinRemoved')); } }, tE('engine.acc.removePin')) : null)) : null,
      bySub.length ? h('div', { class: 'field' }, h('label', {}, tE('engine.acc.xpBySubject')), h('div', { class: 'row' }, ...xpChips)) : null,
      h('div', { class: 'row', style: { marginTop: '14px' } },
        h('button', { class: 'btn primary', onclick: async () => {
          const patch = { name: name.value.trim() || ACCOUNT.name, emoji: emoji.value.trim() || ACCOUNT.emoji };
          putAccountSettings({ learner: learner.value.trim(), askSubjectOnStart: ask.checked });
          if (ACCOUNT.kind === 'local') { const a = { ...ACCOUNT, ...patch }; if (pin.value) a.pin = await (async () => { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(a.id + ':' + pin.value)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); })(); Noema.saveLocalAccount(a); }
          else { try { await NoemaCloud.saveProfile({ ...patch, learner: learner.value.trim() }); } catch (e) { toast('⚠️ ' + errText(e)); } }
          toast(tE('engine.acc.savedReloading')); setTimeout(() => location.reload(), 600);
        } }, tE('engine.acc.saveProfile')),
        h('button', { class: 'btn', onclick: () => { close(); Noema.openSubjectPicker(); } }, '📚 ' + t('top.switchSubject')),
        h('button', { class: 'btn', onclick: () => { close(); Noema.openAccountPicker(); } }, '👥 ' + tE('engine.acc.switchProfile'))),
      ACCOUNT.kind === 'local' ? h('div', { class: 'dangerzone' }, h('b', {}, tE('engine.acc.danger')),
        h('p', { class: 'tiny' }, tE('engine.acc.deleteNote')),
        h('button', { class: 'btn small', onclick: () => confirmBox(tE('engine.acc.deleteConfirm', { name: ACCOUNT.name }), async () => {
          Noema.backup.download(await Noema.backup.collect(ACCOUNT.id, { includeSecrets: false }));
          Noema.wipeAccountData(ACCOUNT.id); Noema.removeLocalAccount(ACCOUNT.id); Noema.jset('noema1:current', {}); setTimeout(() => location.reload(), 800);
        }) }, '🗑️ ' + tE('engine.acc.deleteProfile'))) : null);
  },

  async backup(body) {
    const inc = h('input', { type: 'checkbox' });
    const fsSupported = Noema.autoBackup.supported();
    const fsBox = h('div'); const rpBox = h('div');
    const hd0 = fsSupported ? await Noema.autoBackup.handle(ACCOUNT.id) : null;
    const ok0 = hd0 ? await Noema.autoBackup.permitted(hd0) : false;
    const drawFs = async () => {
      fsBox.innerHTML = '';
      const hd = await Noema.autoBackup.handle(ACCOUNT.id);
      if (!fsSupported) { fsBox.append(h('p', { class: 'tiny' }, tE('engine.bk.noFolders')), guideBtn('backupFolder', '📁 ' + tE('engine.bk.howFolders'))); return; }
      if (!hd) { fsBox.append(guideBody('backupFolder', { compact: true }), h('button', { class: 'btn primary', onclick: async () => { try { const n = await Noema.autoBackup.choose(ACCOUNT.id); toast('✅ ' + tE('engine.bk.autoTo', { folder: n })); drawFs(); } catch (e) { if (e.name !== 'AbortError') toast('⚠️ ' + errText(e)); } } }, '📁 ' + tE('engine.bk.chooseFolder'))); return; }
      const ok = await Noema.autoBackup.permitted(hd);
      fsBox.append(h('div', { class: 'row' }, h('span', { class: 'pill ' + (ok ? 'c' : 'warnpill') }, ok ? '✅ ' + tE('engine.bk.onFolder', { folder: hd.name }) : '⏸️ ' + tE('engine.bk.pausedFolder', { folder: hd.name })),
        ok ? h('button', { class: 'btn small', onclick: async () => { await Noema.autoBackup.run(ACCOUNT.id, true); toast('💾 ' + tE('engine.bk.backedUp')); drawFs(); } }, tE('engine.bk.backUpNow')) : h('button', { class: 'btn small primary', onclick: async () => { if (await Noema.autoBackup.permitted(hd, true)) { Noema.autoBackup.start(ACCOUNT.id); await Noema.autoBackup.run(ACCOUNT.id, true); toast('✅ ' + tE('engine.bk.resumed')); } drawFs(); } }, tE('engine.bk.resume')),
        h('button', { class: 'btn small ghost', onclick: async () => { await Noema.autoBackup.disable(ACCOUNT.id); drawFs(); } }, tE('engine.bk.turnOff'))),
        h('div', { class: 'tiny', style: { marginTop: '6px' } }, tE('engine.bk.lastFolder', { when: fmtWhen(Noema.jget(`noema1:${ACCOUNT.id}:meta:lastFolderBackup`, 0)), folder: hd.name })));
    };
    const drawRP = async () => {
      rpBox.innerHTML = '';
      const pts = await Noema.backup.listRestorePoints(ACCOUNT.id);
      if (!pts.length) { rpBox.append(h('p', { class: 'tiny' }, tE('engine.bk.noPoints'))); return; }
      pts.forEach(p => rpBox.append(h('div', { class: 'subrow' }, h('div', { class: 'grow' }, h('b', {}, storedLabel(p)), h('div', { class: 'tiny' }, `${fmtWhen(p.at)} · ${fmtBytes(p.size)}`)),
        h('button', { class: 'btn small', onclick: async () => Noema.backup.download(await Noema.backup.getRestorePoint(p.key)) }, '⬇️'),
        h('button', { class: 'btn small', onclick: () => confirmBox(tE(ACCOUNT.kind === 'cloud' ? 'engine.bk.goBackCloud' : 'engine.bk.goBack'), async () => { await Noema.backup.apply(await Noema.backup.getRestorePoint(p.key), ACCOUNT.id, 'replace'); toast(tE('engine.bk.restored')); setTimeout(() => location.reload(), 700); }) }, tE('engine.bk.restore')))));
    };
    const pts0 = await Noema.backup.listRestorePoints(ACCOUNT.id);
    const nConv = (await Noema.convos.list(ACCOUNT.id)).length;
    const lastDl = Noema.jget(`noema1:${ACCOUNT.id}:meta:lastDownloadBackup`, 0);
    body.append(
      h('p', { class: 'tiny', style: { margin: '0 0 10px' } }, tE(ACCOUNT.kind === 'cloud' ? 'engine.bk.introCloud' : 'engine.bk.intro', { n: nConv })),
      accSection('⬇️', tE('engine.bk.secDownload'), { status: lastDl ? { ok: true, text: tE('engine.bk.lastOn', { date: fmtDay(lastDl) }) } : null,
        info: tE('engine.bk.downloadInfo'),
        body: [h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: async () => { flushSave(); Noema.backup.download(await Noema.backup.collect(ACCOUNT.id, { includeSecrets: inc.checked })); } }, '💾 ' + tE('engine.bk.download')), h('label', { class: 'row tiny' }, inc, tE('engine.bk.includeKey'), tip(tE('engine.bk.includeKeyTip'))))] }),
      accSection('📁', tE('engine.bk.secFolder'), { status: !fsSupported ? { ok: false, text: tE('engine.bk.notInBrowser') } : hd0 ? (ok0 ? { ok: true, text: tE('engine.bk.on') } : { ok: false, text: tE('engine.bk.paused') }) : { ok: false, text: tE('engine.bk.off') },
        info: tE('engine.bk.folderInfo'), body: fsBox }),
      accSection('⬆️', tE('engine.bk.secRestore'), { info: tE('engine.bk.restoreInfo'),
        body: [h('p', { class: 'tiny' }, tE('engine.bk.oldFile')),
          h('label', { class: 'btn' }, '📂 ' + tE('engine.bk.chooseFile'), h('input', { type: 'file', accept: '.json', style: { display: 'none' }, onchange: async e => {
            let obj; try { let raw; try { raw = JSON.parse(await e.target.files[0].text()); } catch (pe) { throw new Error(tE('loader.backup.notBackup')); } obj = Noema.backup.validate(raw); } catch (er) { toast('⚠️ ' + errText(er), 4000); return; }   // not JSON at all: the same words as any other file that is not a backup (the parser's English stays out)
            modal((b, c2) => b.append(h('h3', {}, tE('engine.bk.restoreTitle')), h('p', { class: 'muted' }, tE('engine.bk.fileInfo', { name: obj.account.name, when: fmtWhen(obj.createdAt), items: Object.keys(obj.data).length, convs: (obj.conversations || []).length })),
              ACCOUNT.kind === 'cloud' ? h('p', { class: 'tiny' }, tE('engine.bk.cloudWarn')) : null,
              h('div', { style: { display: 'grid', gap: '8px' } },
                h('button', { class: 'btn primary', onclick: async () => { c2(); await Noema.backup.apply(obj, ACCOUNT.id, 'replace'); toast(tE('engine.bk.restored')); setTimeout(() => location.reload(), 700); } }, '♻️ ' + tE('engine.bk.replace', { name: ACCOUNT.name })),
                h('button', { class: 'btn', onclick: async () => { c2(); await Noema.backup.apply(obj, ACCOUNT.id, 'merge'); toast(tE('engine.bk.merged')); setTimeout(() => location.reload(), 700); } }, '🔀 ' + tE('engine.bk.merge')),
                h('button', { class: 'btn', onclick: async () => { c2(); const base = tE('engine.bk.restoredName', { name: obj.account.name || tE('engine.bk.restoredDefault') }); const id = (base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'restored') + '-' + Date.now().toString(36).slice(-4); Noema.saveLocalAccount({ id, name: base, emoji: obj.account.emoji || '♻️', created: Date.now() }); await Noema.backup.apply(obj, id, 'replace'); Noema.switchTo(id, null); } }, '➕ ' + tE('engine.bk.asNew')),   // i18n-ignore
                h('button', { class: 'btn ghost', onclick: c2 }, tE('engine.core.cancel')))));
          } })), guideBtn('restore', '♻️ ' + tE('engine.bk.howRestore'))] }),
      accSection('🕘', tE('engine.bk.secPoints'), { status: { ok: true, text: nf(pts0.length) }, info: tE('engine.bk.pointsInfo'), body: rpBox }),
      embedConsentRow(),
      deviceSpaceSection() || '',   // what the app keeps on this device, and whether the browser keeps it for good
      pyOfflineSection() || '');   // Prepare Python for offline: only where Python activities can run
    drawFs(); drawRP();
  },

  async cloud(body, close) {
    if (!Noema.config.supabaseUrl || !window.NoemaCloud) {
      body.append(h('div', { class: 'callout warn' }, h('span', { class: 'ci' }, '☁️'), h('b', { class: 't' }, tE('engine.cl.notSetUp')), h('div', {}, tE('engine.cl.notSetUpNote'))),
        accSection('🛠️', tE('engine.cl.secOwner'), { open: true, body: guideBody('cloudOwner', { compact: true }) }),
        accSection('🐙', tE('engine.cl.secGithub'), { body: guideBody('github', { compact: true }) }));
      return;
    }
    const sess = NoemaCloud.session();
    if (!sess) {
      body.append(h('p', {}, tE('engine.cl.signInIntro')), h('button', { class: 'btn ai', onclick: () => { close(); Noema.openAccountPicker(); } }, '☁️ ' + tE('engine.cl.signIn')),
        accSection('☁️', tE('engine.cl.secHow'), { body: guideBody('cloudUser', { compact: true }) }), accSection('👥', tE('engine.cl.secFriends'), { body: guideBody('friends', { compact: true }) }));
      return;
    }
    if (ACCOUNT.kind !== 'cloud') {
      body.append(h('p', {}, tE('engine.cl.localWhileSignedIn', { email: sess.user.email, name: ACCOUNT.name })),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => Noema.switchTo('u_' + sess.user.id, SUBJ.id) }, tE('engine.cl.switchToCloud')),
          h('button', { class: 'btn', onclick: () => confirmBox(tE('engine.cl.copyConfirm', { name: ACCOUNT.name }), async () => {
            const target = 'u_' + sess.user.id; await NoemaCloud.snapshot(tE('engine.cl.snapBeforeCopy', { name: ACCOUNT.name })).catch(NoemaCore.errors.catcher('engine.acc.snapshot', { severity: 'warning' }));
            await Noema.backup.apply(await Noema.backup.collect(ACCOUNT.id, { includeSecrets: true }), target, 'merge');
            const keys = Object.keys(Noema.kv.accountData(target)); const mt = Noema.jget(`noema1:${target}:meta:mtime`, {}); keys.forEach(k => mt[k] = Date.now()); Noema.jset(`noema1:${target}:meta:mtime`, mt);
            toast(tE('engine.cl.copied')); Noema.switchTo(target, SUBJ.id);
          }) }, '⬆️ ' + tE('engine.cl.copyBtn'))));
      return;
    }
    const stBox = h('div');
    const drawSt = () => { const s = NoemaCloud.status(); stBox.innerHTML = ''; stBox.append(h('div', { class: 'row' }, h('span', { class: 'pill ' + (s.error ? '' : 'c') }, s.error ? '⚠️ ' + errText(s.error) : s.syncing ? '🔄 ' + tE('engine.cl.syncing') : '✅ ' + tE('engine.cl.synced', { time: s.lastSync ? fmtTime(s.lastSync) : '' })), s.pending ? h('span', { class: 'pill' }, tE('engine.cl.pending', { n: s.pending })) : null)); };
    NoemaCloud.onStatus(drawSt); drawSt();
    const snapBox = h('div');
    const drawSnaps = async () => {
      snapBox.innerHTML = '';
      let list = []; try { list = await NoemaCloud.listSnapshots(); } catch (e) { snapBox.append(h('p', { class: 'tiny' }, '⚠️ ' + errText(e))); return; }
      if (!list.length) snapBox.append(h('p', { class: 'tiny' }, tE('engine.cl.noSnaps')));
      list.forEach(sn => snapBox.append(h('div', { class: 'subrow' }, h('div', { class: 'grow' }, h('b', {}, snapLabel(sn.label)), h('div', { class: 'tiny' }, `${fmtWhen(sn.created_at)} · ${fmtBytes(sn.size_bytes || 0)}`)),
        h('button', { class: 'btn small', onclick: async () => Noema.backup.download(await NoemaCloud.getSnapshot(sn.id)) }, '⬇️'),
        h('button', { class: 'btn small', onclick: () => confirmBox(tE('engine.cl.restoreSnapConfirm'), async () => { await NoemaCloud.snapshot(tE('engine.cl.snapBeforeRestore')); await Noema.backup.apply(await NoemaCloud.getSnapshot(sn.id), ACCOUNT.id, 'replace'); await NoemaCloud.push(ACCOUNT.id).catch(NoemaCore.errors.catcher('engine.acc.push', { severity: 'warning' })); toast(tE('engine.bk.restored')); setTimeout(() => location.reload(), 900); }) }, tE('engine.bk.restore')),
        h('button', { class: 'iconbtn', onclick: async () => { await NoemaCloud.deleteSnapshot(sn.id); drawSnaps(); } }, '🗑️'))));
    };
    body.append(h('p', { class: 'tiny' }, tE('engine.cl.signedInAs', { email: sess.user.email })), stBox,
      h('div', { class: 'row', style: { margin: '10px 0' } },
        h('button', { class: 'btn', onclick: async () => { try { await NoemaCloud.push(ACCOUNT.id); const n = await NoemaCloud.pull(ACCOUNT.id); toast(n ? tE('engine.cl.pulled', { n }) : tE('engine.cl.upToDate')); if (n) setTimeout(() => location.reload(), 800); } catch (e) { toast('⚠️ ' + errText(e)); } } }, '🔄 ' + tE('engine.cl.syncNow')),
        h('button', { class: 'btn', onclick: async () => { try { await NoemaCloud.snapshot(); toast('📸 ' + tE('engine.cl.snapSaved')); drawSnaps(); } catch (e) { toast('⚠️ ' + errText(e)); } } }, '📸 ' + tE('engine.cl.takeSnap')),
        h('label', { class: 'btn' }, '🗄️ ' + tE('engine.cl.uploadDb'), h('input', { type: 'file', accept: '.db,.sqlite,.gz,.zip,.json', style: { display: 'none' }, onchange: async e => { try { await NoemaCloud.uploadFile('db', e.target.files[0]); toast('☁️ ' + tE('engine.cl.dbUploaded')); } catch (er) { toast('⚠️ ' + errText(er), 4000); } } })),
        h('button', { class: 'btn ghost', onclick: async () => { await NoemaCloud.push(ACCOUNT.id).catch(NoemaCore.errors.catcher('engine.acc.pushBeforeSignOut', { severity: 'warning' })); if (await NoemaCloud.signOut() === false) return; Noema.jset('noema1:current', {}); location.reload(); } }, tE('engine.cl.signOut'))),
      accSection('🩺', tE('engine.cl.secCheck'), { info: tE('engine.cl.checkInfo'), body: selfTestBox() }),
      accSection('📸', tE('engine.cl.secSnaps'), { open: true, info: tE('engine.cl.snapsInfo'), body: snapBox }),
      accSection('👥', tE('engine.cl.secFriends'), { body: guideBody('friends', { compact: true }) }));
    drawSnaps();
  },
};

function selfTestBox() {
  const box = h('div');
  const list = h('div', { class: 'selftest' });
  const run = h('button', { class: 'btn primary', onclick: async () => {
    run.disabled = true; list.innerHTML = ''; const rows = {};
    const res = await NoemaCloud.selfTest(st => {
      const r = rows[st.name] || (rows[st.name] = list.appendChild(h('div', { class: 'strow' })));
      r.innerHTML = ''; r.className = 'strow ' + (st.running ? 'run' : st.ok ? 'ok' : 'bad');
      r.append(h('span', { class: 'sti' }, st.running ? '⏳' : st.ok ? '✅' : '❌'), h('b', {}, st.name), st.ms != null ? h('span', { class: 'tiny' }, ' ' + tE('engine.cl.ms', { n: st.ms }) + ` ${st.note ? '· ' + st.note : ''}`) : null,
        st.error ? h('div', { class: 'tiny' }, '⚠️ ' + errText(st.error)) : null, st.hint ? h('div', { class: 'tiny sthint' }, '👉 ' + st.hint) : null);
    });
    const bad = res.filter(r => !r.ok).length;
    list.append(h('div', { class: 'fb ' + (bad ? 'bad' : 'ok') }, bad ? tE('engine.cl.checksFailed', { n: bad }) : tE('engine.cl.allWorks')));
    run.disabled = false;
  } }, '🩺 ' + tE('engine.cl.runCheck'));
  box.append(h('p', { class: 'tiny' }, tE('engine.cl.checkNote')), run, list);
  return box;
}

ACC_VIEWS.help = function (body) {
  const st = setupStatus();
  const state = { gemini: st.gemini, backupFolder: !!Noema.jget(`noema1:${ACCOUNT.id}:meta:lastFolderBackup`, 0), cloudUser: ACCOUNT.kind === 'cloud', cloudOwner: !!Noema.config.supabaseUrl, claude: !!window.NoemaClaude?.Key.get(ACCOUNT.id) };
  body.append(h('p', { class: 'tiny', style: { margin: '0 0 10px' } }, tE('engine.help.intro')),
    ...Object.entries(GUIDES).map(([id, g]) => {
      if (id !== 'claude' || !Noema.claudeSetupView) return accSection(g.icon, g.title, { status: id in state ? (state[id] ? { ok: true, text: tE('engine.help.done') } : { ok: false, text: tE('engine.help.notSetUp') }) : null, body: guideBody(id) });
      // ✨ Set up Claude: the same numbered steps as in “Create with Claude” (both ways), built when opened
      const holder = h('div', { class: 'claudesetup' });
      const sec = accSection(g.icon, g.title, { status: state.claude ? { ok: true, text: tE('engine.help.apiKeyHere') } : null, body: h('div', {}, guideBody(id), holder) });
      sec.addEventListener('toggle', () => { if (sec.open && !holder.firstChild) holder.append(Noema.claudeSetupView(ACCOUNT.id)); });
      return sec;
    }));
};

/* ---------- sync indicator ---------- */
function wireSyncDot() {
  if (SHL()) return;   // the shell paints its own (engine/shell.js)
  const dot = $('#syncdot'); if (!dot) return;
  if (ACCOUNT.kind !== 'cloud' || !window.NoemaCloud) { dot.remove(); return; }
  const paint = s => { dot.className = 'syncdot ' + (s.error ? 'err' : s.syncing || s.pending ? 'busy' : 'ok'); dot.title = s.error ? tE('engine.cl.syncError', { error: errText(s.error) }) : s.syncing ? tE('engine.cl.syncing') : s.pending ? tE('engine.cl.waiting') : tE('engine.cl.allSynced'); };
  NoemaCloud.onStatus(paint); paint(NoemaCloud.status());
}
