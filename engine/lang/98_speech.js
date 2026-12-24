/* ---------- P9 — Listening and speaking (docs/LANGUAGES.md §3.9, §6.8, §7.5, §8) ----------
   The browser's own speech services only — no server, no key — through NoemaCore.languages.speech
   (src/features/languages/application/speech.ts over src/adapters/browser/speech.ts): speechSynthesis (a voice per course
   language, the stored text sent as written, normal or slow), MediaRecorder for shadowing (kept in memory, never stored or
   sent), SpeechRecognition where the browser has it (its transcript compared with the stored forms by langcore.checkSpoken —
   never by an AI). Here the views: a 🔊 after every word card head, example and bank sentence shown (outside exercises; inside
   them only the intro and the feedback), the widgets of the six types, the 🎧 lane (#/listen/<lang>), the settings, auto-play of
   new words, the session step. */
const SP = { voices: [], warned: {}, capsSet: false, reading: null };
const SPS = () => NoemaCore.languages.speech;
/* a button with no text of its own (the 🔊 / 🔇 is CSS), so it never changes the text of a sentence or a card */
const srCtor = () => SPS().capabilities().recognize;
const synthOK = () => SPS().capabilities().synth;
const recordOK = () => SPS().capabilities().record;
const spPrefs = () => UI.prefs.speech || {};
const spToday = key => SPS().offToday(spPrefs(), key, today());
function setSp(patch) { UI.prefs.speech = { ...spPrefs(), ...patch }; save(); pushCaps(); }
const tagOf = c => SPS().tag(UI.C, c);
const voiceOf = c => SPS().voice(UI.C, c, spPrefs());
const hasVoice = c => !!voiceOf(c);
const langLabel = c => UI.C?.lang[c] ? info(c).name : langName(c);
/** What this device can do, for langcore (no voice / “can't listen now” → no audio items; no recognition → speak as shadowing). */
const speechCaps = () => SPS().caps(UI.C, spPrefs(), today());
function pushCaps() { if (!UI.C) return null; SP.capsSet = true; return SPS().pushCaps(UI.C, spPrefs(), today()); }
function refreshVoices() { SP.voices = SPS().voices().slice(); pushCaps(); }
/** The device's voices; some browsers fill the list only after 'voiceschanged'. */
const loadVoices = (ms = 1200) => SPS().loadVoices(ms).then(() => { refreshVoices(); return SP.voices; });
SPS().onVoicesChanged(() => { refreshVoices(); const s = document.querySelector('.lx-speechset'); if (s && !s.contains(document.activeElement)) s.replaceWith(speechSettings()); });

/** No voice for a language: said once (a notice, not an error); the buttons of that language show 🔇. */
function noVoice(c) {
  for (const b of document.querySelectorAll(`.lx-spk[data-lang="${c}"]`)) { b.title = LT('lang.speech.noVoice', { lang: langLabel(c) }); b.classList.add('lx-mute'); }
  if (SP.warned[c]) return; SP.warned[c] = true;
  toast('🔇 ' + LT('lang.speech.noVoiceToast', { lang: langLabel(c) }));
}
/** Speak a stored text in language c → Promise<boolean> (false: no voice / no speech synthesis). The service calls speak() inside
    the click (Safari), retries with the language only and without vowel marks; here: what the learner is told. */
function say(c, text, { slow = false } = {}) {
  return SPS().say(UI.C, c, text, { slow, prefs: spPrefs() }).then(r => {
    if (r.ok) return true;
    if (r.reason === 'no-voice') noVoice(c); else toast(LT('lang.speech.failed', { lang: langLabel(c), code: r.code }));
    return false;
  });
}
function speakerBtn(c, text) {   // the click is handled once for the whole page (below), so a 🔊 always works, even re-drawn or moved
  return h('button', { type: 'button', class: 'lx-spk', 'data-lang': c, 'data-text': text, 'aria-label': LT('lang.speech.listen', { lang: langLabel(c) }), title: LT('lang.speech.listen', { lang: langLabel(c) }) });   // the icon comes from the CSS (::before): the text of what it follows stays the same
}
document.addEventListener('click', e => {
  const b = e.target.closest?.('.lx-spk'); if (!b) return;
  e.stopPropagation(); e.preventDefault();
  say(b.dataset.lang, b.dataset.text);
}, true);

/* ---------- 🔊 everywhere: the texts get data-say (the stored text, not the faded display); a watcher adds the buttons ---------- */
{
  const w0 = word; word = (code, text, o = {}) => { const e = w0(code, text, o); if (e && text != null && e.dataset) { e.dataset.say = N.nfc(String(text)); e.dataset.sayl = code; } return e; };
  const s0 = sentenceView; sentenceView = (c, s, unknown = []) => { const e = s0(c, s, unknown); if (e?.dataset && s?.text) { e.dataset.say = s.text; e.dataset.sayl = c; } return e; };
  const i0 = wordsIn; wordsIn = (c, s) => { const out = i0(c, s); for (const x of out) if (x && x.dataset) x.dataset.inline = '1'; return out; };   // runs inside prose: no button (but examples are spoken)
}
const SPK_SKIP = 'button, .lx-opts, .lx-opt, select, option, label, .lx-tile, .lx-tile1, .lx-slot, .lx-tiles, .lx-kbd, .lx-cands, .lx-tutor, [data-nospeak], .lx-hidecol, .lx-input, header, .lx-tmsg, .lx-diff, .lx-roman';   // i18n-ignore (selectors)
const SPK_IN_STAGE = '.lx-fb, .lx-ref, .lx-intro, .lx-readtext, .lx-gram, .lx-typology, .lx-overview';   // inside an exercise: never on a prompt it would give away   // i18n-ignore (selectors)
/** a word or a short phrase (up to this many characters) stays on one line with its 🔊; a longer text (a sentence) wraps between its words, and its 🔊 may start the next line */
const SPK_GLUE_MAX = 24;
function decorate(root) {
  if (!UI.C) return;
  if (!SP.capsSet) pushCaps();
  for (const el of root.querySelectorAll('[data-say]:not([data-spk]), .lx-ow:not([data-spk])')) {
    el.dataset.spk = '1';
    if (el.closest(SPK_SKIP) || el.parentElement?.closest('[data-say]')) continue;
    if (el.dataset.inline && !el.parentElement?.closest('.lx-extext')) continue;
    if (el.closest('.lx-stage') && !el.closest(SPK_IN_STAGE)) continue;
    const l = el.dataset.sayl || el.getAttribute('lang') || ''; if (!l || /-latn/i.test(l)) continue;
    const c = UI.C.lang[l] ? l : l.split('-')[0]; if (!UI.C.lang[c] && !N.SPEECH_TAGS[c]) continue;
    const text = el.dataset.say || el.textContent; if (!text || !text.trim()) continue;
    // a word or a short phrase and its 🔊 in one span that does not wrap (98_speech.css): 🔊 never ends up alone on the next line
    if (text.trim().length > SPK_GLUE_MAX) { el.after(speakerBtn(c, text)); continue; }
    const glue = h('span', { class: 'lx-spkglue' }); el.replaceWith(glue); glue.append(el, speakerBtn(c, text));
  }
}
{
  let pending = false;
  new MutationObserver(() => { if (pending) return; pending = true; queueMicrotask(() => { pending = false; try { decorate(document.body || document.documentElement); } catch (e) { console.warn(e); } }); })
    .observe(document.documentElement, { childList: true, subtree: true });
}
/** r replays the audio of a listening exercise (not while typing). */
document.addEventListener('keydown', e => {
  if (e.key !== 'r' || e.ctrlKey || e.metaKey || e.altKey || /input|textarea|select/i.test(document.activeElement?.tagName || '')) return;
  const b = document.querySelector('.lx-stage .lx-play'); if (b) { e.preventDefault(); b.click(); }
});

/* ---------- the parts of the widgets ---------- */
const spRecord = (it, ok) => { try { N.speechRecord(UI.C, UI.L, it, ok, today()); save(); } catch (e) { console.warn(e); } };
const spSentence = it => it.sentence ? LX(it.lang).sentenceById[it.sentence] : null;
/** The stored word or sentence of an item, shown (lang + dir, 🆕 marked). */
function spText(it) {
  const c = it.lang, X = LX(c);
  if (it.sentence) return sentenceView(c, spSentence(it), it.unknown || []);
  return word(c, X.lex[it.lex].lemma, { lex: X.lex[it.lex] });
}
function newLine(it) {
  const c = it.lang; noteNew(c, it.unknown);
  if (!(it.unknown || []).length) return null;
  return h('div', { class: 'tiny lx-newwords' }, '🆕 ', ...it.unknown.flatMap((l, i) => [i ? ' · ' : '', h('button', { class: 'btn ghost small', onclick: () => wordPopup(c, l) }, LX(c).lex[l].lemma), ' = ' + gloss(c, l)]));
}
/** ▶ the audio of an item (played once when shown), 🐢 slowly; without a voice the text can be shown instead. */
function player(it, { auto = true, reveal = true } = {}) {
  const c = it.lang, box = h('div', { class: 'row lx-player' });
  const play = h('button', { type: 'button', class: 'btn primary lx-play', 'aria-label': LT('lang.speech.playIn', { lang: info(c).name }), onclick: () => say(c, it.say) }, '🔊 ' + LT('lang.speech.play'));
  const slow = h('button', { type: 'button', class: 'btn ghost small lx-slow', 'aria-label': LT('lang.speech.playSlowly'), onclick: () => say(c, it.say, { slow: true }) }, '🐢 ' + LT('lang.speech.slowly'));
  box.append(play, slow, h('span', { class: 'tiny lx-keyhint' }, LT('lang.speech.rAgain')));
  if (!hasVoice(c)) {
    box.append(h('span', { class: 'tiny lx-novoice' }, '🔇 ' + LT('lang.speech.noVoiceDot', { lang: info(c).name }) + ' '));
    if (reveal) box.append(h('button', { type: 'button', class: 'btn ghost small lx-revealtxt', onclick: e => e.currentTarget.replaceWith(h('span', { class: 'lx-revealed' }, spText(it))) }, '👁 ' + LT('lang.speech.readInstead')));
  } else if (auto) setTimeout(() => { if (box.isConnected) say(c, it.say); }, 150);
  return box;
}
const fbBoxSp = (ok, ...kids) => h('div', { class: 'lx-fb ' + (ok ? 'ok' : 'bad') }, ok ? '✅ ' : '❌ ', ...kids);
const TONE_MARKS = { 1: '  ā  ˉ', 2: '  á  ˊ', 3: '  ǎ  ˇ', 4: '  à  ˋ', 5: '  a  ·' };
const TONE_OPTS = new Proxy({}, { get: (o, t) => TONE_MARKS[t] ? LT('lang.speech.tone', { t: String(t) }) + TONE_MARKS[t] : undefined });   // “1st  ā  ˉ”

/* ---------- widgets (§6.8) ---------- */
WIDGETS.listen_pick = (it, done) => {
  const c = it.lang, box = h('div', { class: 'lx-ex lx-exlisten', 'data-kind': it.kind, 'data-type': it.type });
  const opts = it.options.map(o => ({ label: it.kind === 'hear_word' ? word(c, o, { sub: false }) : h('span', {}, o), ok: o === it.answer }));
  box.append(h('div', { class: 'lx-q' }, it.ask), player(it),
    options(opts, (o, b, wrap) => { b.classList.add(o.ok ? 'right' : 'wrong'); if (!o.ok) markOpts(wrap, i => opts[i].ok); spRecord(it, !!o.ok); feedback(box, !!o.ok, c, it.lex); done(!!o.ok); }));
  return box;
};
WIDGETS.listen_tone = (it, done) => {
  const c = it.lang, box = h('div', { class: 'lx-ex lx-exlisten lx-extone', 'data-kind': 'tone', 'data-type': it.type });
  const chars = h('div', { class: 'lx-prompt lx-tonechars', lang: c, dir: 'ltr' }, ...it.chars.map((ch, i) => h('span', { class: i === it.at ? 'lx-tonehit' : 'lx-toneoff' }, ch)));
  const opts = it.options.map(o => ({ label: h('span', { lang: 'zh-Latn-pinyin' }, TONE_OPTS[o] || o), ok: o === it.answer }));
  box.append(h('div', { class: 'lx-q' }, it.ask), chars, h('div', { class: 'tiny' }, it.gloss), player(it, { reveal: false }),
    options(opts, (o, b, wrap) => { b.classList.add(o.ok ? 'right' : 'wrong'); if (!o.ok) markOpts(wrap, i => opts[i].ok); spRecord(it, !!o.ok);
      box.append(fbBoxSp(!!o.ok, word(c, LX(c).lex[it.lex].lemma, { lex: LX(c).lex[it.lex] }), h('div', { class: 'tiny' }, wordsIn(c, it.why)))); done(!!o.ok); }));
  return box;
};
WIDGETS.dictation = (it, done) => {
  const c = it.lang, X = LX(c), box = h('div', { class: 'lx-ex lx-exdict', 'data-kind': it.kind, 'data-type': it.type });
  const out = h('div', { class: 'lx-diff', lang: c, dir: X.language.dir || 'ltr' }); let over = false;
  const finish = (ok, r) => {
    if (over) return; over = true; si.input.disabled = true; spRecord(it, ok);
    if (r && !ok && r.diff?.length) out.append(...r.diff.map(d => h('span', { class: 'lx-d d-' + d.op, title: d.op === 'wrong' ? LT('lang.script.youRight', { you: d.t, right: d.want }) : ['same', 'missing', 'extra'].includes(d.op) ? LT('lang.script.op.' + d.op) : d.op }, d.op === 'wrong' ? d.want : d.t)));
    box.append(fbBoxSp(ok, spText(it), ' — ', it.kind === 'word' ? gloss(c, it.lex) : (it.gloss || ''),
      r?.notes?.length ? h('ul', { class: 'lx-list tiny' }, ...r.notes.map(n => h('li', {}, n))) : null, ok && r?.how === 'variant' ? h('div', { class: 'tiny' }, LT('lang.speech.variant')) : null));
    done(ok);
  };
  const check = v => { if (over || !String(v || '').trim()) return; const r = N.checkDictation(UI.C, c, it, v); finish(r.ok, r); };
  const si = scriptInput(c, { placeholder: LT('lang.speech.typeHeard'), autofocus: true, onEnter: check });
  box.append(h('div', { class: 'lx-q' }, '✍️ ' + LT(it.kind === 'word' ? 'lang.speech.dictWord' : 'lang.speech.dictSentence')),
    it.hint ? h('div', { class: 'tiny lx-hint' }, LT('lang.speech.meaning') + ' ', it.hint) : null, newLine(it), player(it, { reveal: false }), si.el, out,
    h('div', { class: 'row' }, h('button', { class: 'btn primary small lx-check', onclick: () => check(si.input.value) }, LT('lang.ex.check')),
      h('button', { class: 'btn ghost small', onclick: () => finish(false, null) }, LT('lang.ex.showMe'))));
  return box;
};
WIDGETS.listen_meaning = (it, done) => {
  const c = it.lang, box = h('div', { class: 'lx-ex lx-exlisten', 'data-kind': it.kind, 'data-type': it.type });
  noteNew(c, it.unknown);
  const opts = it.options.map(o => ({ label: h('span', {}, o), ok: o === it.answer }));
  box.append(h('div', { class: 'lx-q' }, it.ask), player(it),
    options(opts, (o, b, wrap) => { b.classList.add(o.ok ? 'right' : 'wrong'); if (!o.ok) markOpts(wrap, i => opts[i].ok); spRecord(it, !!o.ok);
      box.append(fbBoxSp(!!o.ok, spText(it), h('div', { class: 'tiny' }, it.answer), newLine(it))); done(!!o.ok); }));
  return box;
};
/** A recorder in memory (NoemaCore.languages.speech.record): record → stop → play yourself, or the voice and then you. */
function recorderView(it) {
  const box = h('div', { class: 'lx-rec row' });
  if (!recordOK()) { box.append(h('span', { class: 'tiny lx-norec' }, '🎙️ ' + LT('lang.speech.noRecording'))); return box; }
  let rec = null, clip = null;
  const audio = h('audio', { class: 'lx-mine', controls: true, hidden: true, 'aria-label': LT('lang.speech.yourRecording') });
  const both = h('button', { type: 'button', class: 'btn small lx-both', hidden: true, onclick: async () => { await say(it.lang, it.say); try { audio.currentTime = 0; await audio.play(); } catch (e) { console.warn('[speech] play', e); } } }, '▶ ' + LT('lang.speech.voiceThenYou'));
  const btn = h('button', { type: 'button', class: 'btn small lx-recbtn', onclick: async () => {
    if (rec) {
      const r = rec; rec = null; const c2 = await r.stop();
      clip?.release(); clip = c2; audio.src = c2.url; audio.hidden = false; both.hidden = false;
      btn.textContent = '🎙️ ' + LT('lang.speech.recordAgain'); btn.classList.remove('on'); box.dataset.recorded = '1';
      return;
    }
    const r = await SPS().record();
    if (!r.ok) { box.append(h('span', { class: 'tiny lx-norec' }, '🎙️ ' + LT('lang.speech.noMic', { err: r.error.message }))); btn.disabled = true; return; }
    rec = r.value; btn.textContent = '⏹ ' + LT('lang.sess.stop'); btn.classList.add('on');
  } }, '🎙️ ' + LT('lang.speech.recordYourself'));
  box.append(btn, audio, both);
  return box;
}
WIDGETS.shadowing = (it, done) => {
  const c = it.lang, box = h('div', { class: 'lx-ex lx-exshadow', 'data-kind': it.kind, 'data-type': 'shadowing', ...(it.from ? { 'data-from': it.from } : {}) });
  const grade = h('div', { class: 'row lx-selfgrade' }, h('span', { class: 'lx-badge reg' }, '🙋 ' + LT('lang.speech.selfGraded')),
    h('button', { class: 'btn small lx-good', onclick: () => fin(true) }, '✓ ' + LT('lang.speech.closeToVoice')), h('button', { class: 'btn ghost small lx-notyet', onclick: () => fin(false) }, '✗ ' + LT('lang.script.notYet')));
  let over = false; const fin = ok => { if (over) return; over = true; [...grade.querySelectorAll('button')].forEach(b => b.disabled = true); spRecord(it, ok); done(ok); };
  box.append(h('div', { class: 'lx-q' }, '🗣️ ' + LT(it.from === 'speak' ? 'lang.speech.shadowNoSR' : 'lang.speech.shadowAsk')),
    h('div', { class: 'lx-prompt' }, spText(it)), h('div', { class: 'tiny' }, it.gloss || ''), newLine(it), player(it, { reveal: false }), recorderView(it), grade);
  return box;
};
/** Listen once with the device's recognizer → Promise<[alternatives]> (rejects with the recognizer's error code). */
const hearOnce = c => SPS().hear(UI.C, c).then(r => r.ok ? r.value.slice() : Promise.reject(new Error(r.error.code)));
WIDGETS.speak = (it, done) => {
  if (!srCtor()) return WIDGETS.shadowing({ ...it, type: 'shadowing', from: 'speak' }, done);
  const c = it.lang, X = LX(c), box = h('div', { class: 'lx-ex lx-exspeak', 'data-kind': it.kind, 'data-type': 'speak', 'data-mode': it.mode });
  const s = spSentence(it), lx = it.lex ? X.lex[it.lex] : null;
  const out = h('div', { class: 'lx-heardbox' }); let tries = 0, over = false;
  const mic = h('button', { type: 'button', class: 'btn primary lx-mic', onclick: () => listen() }, '🎤 ' + LT('lang.speech.speak'));
  const give = h('button', { type: 'button', class: 'btn ghost small lx-giveup', onclick: () => end(false) }, LT('lang.ex.showMe'));
  const end = ok => { if (over) return; over = true; mic.disabled = true; give.disabled = true; spRecord(it, ok);
    box.append(fbBoxSp(ok, spText(it), ' — ', it.gloss || '', h('div', { class: 'tiny' }, LT('lang.speech.checkedHeard')))); done(ok); };
  const heardView = r => {
    const tokens = s ? (s.tokens || []).filter(k => !k.p) : [{ t: lx.lemma }];
    return h('div', { class: 'lx-heard' }, h('span', { class: 'tiny' }, LT('lang.speech.heard') + ' '), ['“', word(c, r.heard || '…', { sub: false }), '”'],
      h('div', { class: 'lx-heardwords', lang: c, dir: X.language.dir || 'ltr' }, ...tokens.map((k, i) => h('span', { class: 'lx-hw ' + (r.matched[i] ? 'ok' : 'miss') }, k.t))));
  };
  const listen = async () => {
    if (over) return; mic.disabled = true; mic.textContent = '… ' + LT('lang.speech.listening'); out.innerHTML = '';
    try {
      const alts = await hearOnce(c); mic.textContent = '🎤 ' + LT('lang.speech.speak'); mic.disabled = false;
      if (!alts.length) { out.append(h('div', { class: 'tiny lx-nothing' }, LT('lang.speech.nothingHeard'))); return; }
      const r = SPS().checkSpoken(UI.C, c, it, alts); tries++;
      out.append(heardView(r));
      if (r.ok) return end(true);
      if (tries >= 3) return end(false);
      out.append(h('div', { class: 'tiny lx-again' }, '❌ ' + LT('lang.speech.notQuite', { n: 3 - tries })));
    } catch (e) {
      mic.textContent = '🎤 ' + LT('lang.speech.speak'); mic.disabled = false;
      if (/not-allowed|service-not-allowed|no-recognition|audio-capture/.test(e.message)) { box.replaceWith(WIDGETS.shadowing({ ...it, type: 'shadowing', from: 'speak' }, done)); return; }
      out.append(h('div', { class: 'tiny lx-nothing' }, e.message === 'no-speech' ? LT('lang.speech.nothingHeard') : '⚠️ ' + e.message));
    }
  };
  box.append(h('div', { class: 'lx-q' }, '🎤 ' + (it.mode === 'produce' ? LT('lang.speech.sayIn', { lang: info(c).name }) : LT('lang.speech.sayAloud'))),
    it.mode === 'produce' ? h('div', { class: 'lx-prompt lx-meaning' }, lx?.senses?.[0] ? conceptPic(lx.senses[0], 'lx-exemoji') : '', ' ', it.gloss)
      : h('div', {}, h('div', { class: 'lx-prompt' }, spText(it)), h('div', { class: 'tiny' }, it.gloss || '')),
    newLine(it), it.mode !== 'produce' && hasVoice(c) ? player(it, { auto: false, reveal: false }) : null,
    h('div', { class: 'row' }, mic, give), out,
    h('div', { class: 'tiny lx-srnote' }, LT('lang.speech.srNote')));
  return box;
};

/* ---------- auto-play of a new word (setting), the reader's ▶ the whole text ---------- */
{
  const i0 = exIntro;
  exIntro = (c, lid, done) => { const box = i0(c, lid, done); if (spPrefs().autoplay && !spToday('noListen')) setTimeout(() => { if (box.isConnected && hasVoice(c)) say(c, LX(c).lex[lid].lemma); }, 150); return box; };
}
async function readAloud(btn, c) {
  if (SP.reading) { SP.reading.stop = true; SPS().cancel(); SP.reading = null; btn.textContent = '🔊 ' + LT('lang.speech.wholeText'); return; }
  const job = SP.reading = { stop: false }; btn.textContent = '⏹ ' + LT('lang.sess.stop');
  // each sentence once, in order: the sentence itself, or inside the span that glues a short one to its 🔊 (decorate)
  for (const el of document.querySelectorAll('.lx-reader .lx-rsent > [data-say], .lx-reader .lx-rsent > .lx-spkglue > [data-say]')) {
    if (job.stop || !btn.isConnected) break;
    el.classList.add('lx-reading'); const ok = await say(c, el.dataset.say); el.classList.remove('lx-reading');
    if (!ok) break;
  }
  if (SP.reading === job) { SP.reading = null; btn.textContent = '🔊 ' + LT('lang.speech.wholeText'); }
}

/* ---------- 🎧 the lane ---------- */
const LISTEN_SETS = [
  { id: 'hear', g: 'listen', type: 'listen_pick', icon: '🔊', get title() { return LT('lang.listen.hear'); }, get what() { return LT('lang.listen.hearWhat'); } },
  { id: 'sentences', g: 'listen', type: 'listen_meaning', icon: '👂', get title() { return LT('lang.listen.sentences'); }, get what() { return LT('lang.listen.sentencesWhat'); } },
  { id: 'dictation', g: 'listen', type: 'dictation', icon: '✍️', get title() { return LT('lang.listen.dictation'); }, get what() { return LT('lang.listen.dictationWhat'); } },
  { id: 'shadow', g: 'speak', type: 'shadowing', icon: '🗣️', get title() { return LT('lang.listen.shadow'); }, get what() { return LT('lang.listen.shadowWhat'); } },
  { id: 'speak', g: 'speak', type: 'speak', icon: '🎤', get title() { return LT('lang.listen.speak'); }, get what() { return LT('lang.listen.speakWhat'); } },
  { id: 'tones', g: 'listen', type: 'listen_tone', icon: '🎵', get title() { return LT('lang.listen.tones'); }, get what() { return LT('lang.listen.tonesWhat'); }, only: c => c === 'zh' || LX(c).language.romanization === 'pinyin' }];
const listenMake = (c, set, k) => N.speechItems(UI.C, UI.L, c, set.type, { k, max: 8, caps: pushCaps() });
VIEWS.listen = (v, r) => {
  const c = UI.C.lang[r.arg] ? r.arg : UI.lang;
  const wait = h('p', { class: 'tiny lx-loading' }, '… ' + LT('lang.listen.looking'));
  v.append(h('div', { class: 'lx-back' }, h('button', { class: 'btn ghost small', onclick: () => go('#/') }, arrowBack() + ' ' + LT('lang.card.map'))),
    h('h1', {}, '🎧 ' + LT(r.arg2 === 'listening' || r.arg2 === 'speaking' ? 'lang.aspect.' + r.arg2 : 'lang.view.listen'), h('span', { class: 'tiny' }, ` · ${info(c).flag} ${info(c).label}`)),
    h('div', { class: 'row' }, flagRail(null, c, x => { UI.lang = x; UI.prefs.lang = x; save(); go('#/listen/' + x); })), wait);
  loadVoices().then(() => {
    if (route().name !== 'listen' || !wait.isConnected) return;
    wait.remove();
    const k = N.known(UI.C, UI.L, c);
    if (r.arg2 && !['listening', 'speaking'].includes(r.arg2)) { const set = LISTEN_SETS.find(s => s.id === r.arg2); if (set) return runProd(listenMake(c, set, k), { title: `${set.icon} ${set.title} · ${info(c).flag} ${info(c).label}`, back: '#/listen/' + c, lang: c }); }
    const v0 = voiceOf(c);
    v.append(h('div', { class: 'lx-callout k-key lx-devline' },
      h('div', {}, v0 ? '🔊 ' + LT('lang.listen.voice', { name: v0.name, tag: v0.lang }) : '🔇 ' + LT('lang.listen.noVoiceLane', { lang: info(c).name })),
      h('div', {}, '🎤 ' + LT(srCtor() ? 'lang.listen.srYes' : 'lang.listen.srNo')),
      h('div', {}, '🎙️ ' + LT(recordOK() ? 'lang.listen.recYes' : 'lang.listen.recNo'))),
      spToday('noListen') ? h('p', { class: 'lx-note lx-offnote' }, '🙉 ' + LT('lang.listen.choseNoListen') + ' ', h('button', { class: 'btn small', onclick: () => { setSp({ noListen: null }); render(); } }, LT('lang.listen.canListen'))) : null,
      spToday('noSpeak') ? h('p', { class: 'lx-note lx-offnote' }, '🤐 ' + LT('lang.listen.choseNoSpeak') + ' ', h('button', { class: 'btn small', onclick: () => { setSp({ noSpeak: null }); render(); } }, LT('lang.listen.canSpeak'))) : null);
    const grid = h('div', { class: 'lx-lanegrid' });
    for (const set of LISTEN_SETS) {
      if (set.only && !set.only(c)) continue;
      if ((r.arg2 === 'listening' && set.g !== 'listen') || (r.arg2 === 'speaking' && set.g !== 'speak')) continue;   // the aspects Listening and Speaking show their own lanes
      const n = listenMake(c, set, k).length;
      grid.append(h('button', { class: 'lx-lanecard', 'data-set': set.id, disabled: n ? null : true, onclick: () => go(`#/listen/${c}/${set.id}`) },
        h('span', { class: 'lx-laneicon' }, set.icon), h('b', {}, set.title), h('span', { class: 'tiny' }, set.what), h('span', { class: 'tiny lx-lanen' }, n ? LT('lang.write.ready', { n }) : !v0 && set.type !== 'speak' ? LT('lang.listen.needsVoice') : LT('lang.write.learnMore'))));
    }
    v.append(grid, h('p', { class: 'tiny' }, '⚙️ ' + LT('lang.listen.settingsHint') + ' ', h('button', { class: 'btn ghost small', onclick: () => go('#/settings') }, LT('lang.shell.settings'))));
  });
};
function speechLanes() {
  return h('div', { class: 'lx-speechlanes' }, h('h2', { class: 'lx-h2' }, '🎧 ' + LT('lang.listen.listening') + ' · 🗣️ ' + LT('lang.listen.speaking')),
    h('div', { class: 'lx-lanes' }, ...activeLangs().map(c => h('div', { class: 'lx-lanerow', 'data-lang': c },
      h('span', { class: 'lx-flag' }, info(c).flag), h('b', {}, info(c).label),
      h('button', { class: 'btn small lx-tolisten', 'data-icon': 'mic', onclick: () => go('#/listen/' + c) }, '🎧 ' + LT('lang.view.listen'))))));
}
/** ⚙️ Settings → 🎧: a voice per language, the speed, auto-play, “I can't listen / speak now” (today). */
function speechSettings() {
  const sp = spPrefs(), box = h('div', { class: 'lx-speechset' }, h('h3', { class: 'lx-h3' }, '🎧 ' + LT('lang.view.listen')));
  if (!synthOK()) box.append(h('p', { class: 'tiny' }, '🔇 ' + LT('lang.listen.noSynth')));
  for (const c of UI.C.languages) {
    const vs = SPS().voicesFor(UI.C, c), cur = (sp.voice || {})[c] || '';
    box.append(h('label', { class: 'lx-setrow' }, info(c).flag, ' ', info(c).label, ' — ' + LT('lang.listen.voiceLabel') + ' ',
      vs.length ? h('select', { 'data-lang': c, class: 'lx-voicesel', 'aria-label': LT('lang.listen.voiceFor', { lang: info(c).name }), onchange: e => setSp({ voice: { ...(spPrefs().voice || {}), [c]: e.target.value || undefined } }) },
        h('option', { value: '' }, vs[0] ? LT('lang.listen.automaticWith', { name: vs[0].name }) : LT('lang.listen.automatic')), ...vs.map(v => h('option', { value: v.name, selected: v.name === cur ? true : null }, `${v.name} · ${v.lang}`)))
        : h('span', { class: 'tiny lx-novoice' }, '🔇 ' + LT('lang.listen.noneHere', { tag: tagOf(c) }))));
  }
  const chk = (key, label, val, set) => h('label', { class: 'lx-check', 'data-key': key }, h('input', { type: 'checkbox', checked: val ? true : null, onchange: e => set(e.target.checked) }), ' ', label);
  box.append(h('label', { class: 'lx-setrow' }, LT('lang.listen.speed') + ' ', h('select', { class: 'lx-ratesel', 'aria-label': LT('lang.listen.speedLabel'), onchange: e => setSp({ rate: e.target.value }) },
      ...[['normal', LT('lang.listen.normal')], ['slow', LT('lang.listen.slow')]].map(([x, t]) => h('option', { value: x, selected: (sp.rate || 'normal') === x ? true : null }, t)))),
    chk('autoplay', LT('lang.listen.autoplay'), sp.autoplay, x => setSp({ autoplay: x })),
    chk('noListen', LT('lang.listen.noListen'), spToday('noListen'), x => setSp({ noListen: x ? today() : null })),
    chk('noSpeak', LT('lang.listen.noSpeak'), spToday('noSpeak'), x => setSp({ noSpeak: x ? today() : null })),
    h('p', { class: 'tiny' }, '🎤 ' + LT(srCtor() ? 'lang.listen.srAvail' : 'lang.listen.srNone'),
      ' ', recordOK() ? '🎙️ ' + LT('lang.listen.recNever') : ''));
  return box;
}
/** The session's step (§7.5 step 6): up to two items, in today's languages that have a voice. */
function sessionSpeechItems(plan) {
  pushCaps();
  try { return N.speechPlan(UI.C, UI.L, { day: plan.day, languages: todayLangs(), n: 2 }).map(it => ({ kind: 'item', it, lang: it.lang })); } catch (e) { console.warn(e); return []; }
}
{
  const home = VIEWS.home;
  VIEWS.home = (v, r) => { home(v, r); if (UI.scope) return; const after = v.querySelector('.lx-prodlanes'), lanes = speechLanes(); if (after) after.after(lanes); else { const map = v.querySelector('.lx-maphead') || [...v.querySelectorAll('h2')].find(x => /The map/.test(x.textContent)); map ? map.before(lanes) : v.append(lanes); } };   // i18n-ignore (found by its class)
  const settings = VIEWS.settings;
  VIEWS.settings = (v, r) => { settings(v, r); const tail = [...v.children].reverse().find(x => x.tagName === 'P'); const s = speechSettings(); tail ? tail.before(s) : v.append(s); loadVoices().then(() => { const o = v.querySelector('.lx-speechset'); if (o && !o.contains(document.activeElement)) o.replaceWith(speechSettings()); }); };
  const read = VIEWS.read;
  VIEWS.read = (v, r) => { read(v, r); if (!r.arg2) return; const c = UI.C.lang[r.arg] ? r.arg : UI.lang, reader = v.querySelector('.lx-reader'); if (reader) reader.before(h('div', { class: 'row lx-readaloud' }, h('button', { class: 'btn small lx-readall', onclick: e => readAloud(e.currentTarget, c) }, '🔊 ' + LT('lang.speech.wholeText')))); };
}
Object.assign(window.NoemaLangUI || {}, { speech: { say, loadVoices, speechCaps, pushCaps, sessionSpeechItems, LISTEN_SETS, SP, decorate } });
