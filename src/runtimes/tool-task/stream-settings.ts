/* Settings › Advanced (#/me/advanced; docs/UI_MAP.md, docs/TOOL_TASKS.md §20), the owner's pick 5 A of the server runner's
   mockups (2026-12-24) with the owner's note: the group "Streamed programs" — Auto · Selkies · KasmVNC as three radio cards,
   each with a short line and an ⓘ, saved when picked ("Saved") — and "Test my connection", which opens a short test stream
   of each kind from our server and says which works (with its delay) and what Auto will use here. The value is the account's
   setting "streamMode" (src/contracts/streams.ts). Plain DOM in build/tools.js; every word through t() (engine.act.tool.adv.*). */
import { STREAM_MODES, type StreamKind, type StreamMode } from '../../contracts/streams.ts';
import type { StreamClient, StreamGateway } from '../../ports/stream.ts';
import { h } from '../dom.ts';
import { icon } from './icons.ts';
import { btn, info, spinner, type T } from './kit.ts';
import { testConnection, type ConnectionTest, type PolicyTimers, type TestResult } from './stream-policy.ts';

export interface StreamSettingsDeps {
  readonly t: T;
  readonly num: (n: number) => string;
  readonly value: () => StreamMode;
  readonly set: (v: StreamMode) => void;
  /** null where the app has no API: Test my connection says so */
  readonly gateway: StreamGateway | null;
  readonly client: ((kind: StreamKind) => Promise<StreamClient>) | null;
  readonly now: () => number;
  readonly timers?: PolicyTimers;
}

/* i18n-ignore-start */ // the streams' own names
const NAME: Readonly<Record<StreamMode, string | null>> = { auto: null, selkies: 'Selkies', kasmvnc: 'KasmVNC' };
/* i18n-ignore-end */

/** draws the group into box → what to call when the page goes */
export function mountStreamSettings(box: HTMLElement, d: StreamSettingsDeps): () => void {
  const { t } = d;
  const doc = box.ownerDocument;
  const timers: PolicyTimers = d.timers ?? {
    setTimeout: (f, ms) => setTimeout(f, ms),
    clearTimeout: x => {
      clearTimeout(x as ReturnType<typeof setTimeout>);
    },
  };
  let saved = false;
  let testing: { cancel(): void } | null = null;
  let result: ConnectionTest | null = null;
  let testError = '';
  const hidden = h('div', { class: 'tt-testbox', 'aria-hidden': 'true' });
  const opts = h('div', { class: 'tt-opts', role: 'radiogroup', 'aria-labelledby': 'tt-adv-h', 'aria-describedby': 'tt-adv-d' });
  const savedEl = h('p', { class: 'tt-saveok', role: 'status' });
  const testArea = h('div', { class: 'tt-testarea' });
  const LINE: Readonly<Record<StreamMode, readonly [string, string]>> = {
    auto: ['engine.act.tool.adv.autoLine', 'engine.act.tool.adv.autoTip'],
    selkies: ['engine.act.tool.adv.selkiesLine', 'engine.act.tool.adv.selkiesTip'],
    kasmvnc: ['engine.act.tool.adv.kasmvncLine', 'engine.act.tool.adv.kasmvncTip'],
  };
  const words = (m: StreamMode): { name: string; line: string; tip: string } => ({
    name: NAME[m] ?? t('engine.act.tool.adv.auto'),
    line: t(LINE[m][0]),
    tip: t(LINE[m][1]),
  });
  const drawOpts = (): void => {
    const cur = d.value();
    opts.replaceChildren(
      ...STREAM_MODES.map(m => {
        const w = words(m);
        const on = m === cur;
        const o = h(
          'div',
          { class: 'tt-opt' + (on ? ' on' : ''), role: 'radio', 'aria-checked': String(on), tabindex: on ? '0' : '-1', 'data-v': m },
          h('span', { class: 'tt-radio', 'aria-hidden': 'true' }),
          h(
            'span',
            { class: 'tt-optx' },
            h('b', {}, w.name),
            m === 'auto' ? h('span', { class: 'tt-rec' }, t('engine.act.tool.adv.recommended')) : '',
            h('small', {}, w.line),
          ),
          info(w.tip),
        );
        o.setAttribute('aria-label', `${w.name}${m === 'auto' ? ` (${t('engine.act.tool.adv.recommended')})` : ''}. ${w.line}`);
        o.addEventListener('click', e => {
          if (e.target instanceof Element && e.target.closest('.tt-infob')) return;
          pick(m);
        });
        o.addEventListener('keydown', e => {
          const i = STREAM_MODES.indexOf(m);
          const go = (j: number): void => {
            const next = STREAM_MODES[(j + STREAM_MODES.length) % STREAM_MODES.length];
            if (next) pick(next);
          };
          if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
            e.preventDefault();
            go(i + 1);
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
            e.preventDefault();
            go(i - 1);
          } else if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            pick(m);
          }
        });
        return o;
      }),
    );
  };
  const pick = (m: StreamMode): void => {
    const was = d.value();
    if (m !== was) d.set(m);
    saved = true;
    drawOpts();
    opts.querySelector<HTMLElement>(`[data-v="${m}"]`)?.focus();
    drawSaved();
    drawTest();
  };
  const drawSaved = (): void => {
    savedEl.replaceChildren(...(saved ? [icon(doc, 'check'), t('engine.act.tool.adv.saved')] : []));
  };
  const line = (kind: StreamKind, r: TestResult): HTMLElement => {
    const name = NAME[kind] ?? kind;
    const ok = r.ok;
    const text = ok
      ? r.delayMs !== null
        ? t('engine.act.tool.adv.works', { name, ms: d.num(r.delayMs) })
        : t('engine.act.tool.adv.worksNoDelay', { name })
      : t('engine.act.tool.adv.blocked', { name });
    return h(
      'li',
      { class: ok ? 'ok' : 'bad', 'data-k': `test-${kind}` },
      h('span', { class: 'tt-dot' }, icon(doc, ok ? 'check' : 'close')),
      h('span', {}, text),
    );
  };
  const drawTest = (): void => {
    const b = btn(t('engine.act.tool.adv.test'), { cls: '', tip: t('engine.act.tool.adv.testTip') });
    b.dataset.k = 'test';
    if (testing) {
      b.setAttribute('aria-disabled', 'true');
      b.replaceChildren(spinner(), t('engine.act.tool.adv.testing'));
    }
    b.addEventListener('click', () => {
      void runTest();
    });
    const out: HTMLElement[] = [];
    if (testError) out.push(h('p', { class: 'tt-err', role: 'alert' }, testError));
    if (result && !testing) {
      const cur = d.value();
      const verdict = !result.auto
        ? t('engine.act.tool.adv.none')
        : cur === 'selkies' && !result.selkies.ok
          ? t('engine.act.tool.adv.forcedBlocked', { name: 'Selkies' })
          : cur === 'kasmvnc' && !result.kasmvnc.ok
            ? t('engine.act.tool.adv.forcedBlocked', { name: 'KasmVNC' })
            : t('engine.act.tool.adv.autoUses', { name: NAME[result.auto] ?? result.auto });
      out.push(
        h(
          'div',
          { class: 'tt-tests', role: 'status' },
          h('ul', {}, line('selkies', result.selkies), line('kasmvnc', result.kasmvnc)),
          h('p', { class: 'tt-ctx', 'data-k': 'test-verdict' }, verdict),
        ),
      );
    }
    testArea.replaceChildren(h('div', { class: 'tt-acts' }, b), ...out);
  };
  async function runTest(): Promise<void> {
    if (testing) return;
    result = null;
    testError = '';
    if (!d.gateway?.test || !d.client) {
      testError = t('engine.act.tool.adv.noServer');
      drawTest();
      return;
    }
    const r = testConnection({
      gateway: d.gateway,
      client: d.client,
      timers,
      now: d.now,
      box: hidden,
      viewOnly: true,
      label: t('engine.act.tool.adv.test'),
    });
    testing = r;
    drawTest();
    const v = await r.done;
    if (testing !== r) return;
    testing = null;
    // the server opens no desktops (NOEMA_RUNNER_DESKTOPS off): say so, not "blocked" twice (review 2 S11)
    const off = [v.selkies, v.kasmvnc].some(x => !x.ok && x.rule === 'workspace.desktops');
    result = off ? null : v;
    if (off) testError = t('engine.act.tool.desk.off');
    drawTest();
    testArea.querySelector<HTMLElement>('[data-k=test]')?.focus();
  }

  box.replaceChildren(
    h(
      'section',
      { class: 'tt-advgroup' },
      h('h2', { class: 'tt-sech', id: 'tt-adv-h' }, t('engine.act.tool.adv.streams')),
      h('p', { class: 'tt-ctx', id: 'tt-adv-d' }, t('engine.act.tool.adv.streamsSub')),
      opts,
      savedEl,
      testArea,
      hidden,
    ),
  );
  drawOpts();
  drawSaved();
  drawTest();
  return () => {
    testing?.cancel();
    testing = null;
  };
}
