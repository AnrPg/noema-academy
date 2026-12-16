/**
 * 🎬 Media the learner adds to a lesson or an exercise (docs/MULTIMEDIA.md §6): "Add a video or media" (the section's ⋮, an
 * exercise's 🎬) opens a small dialog — a link (YouTube, Vimeo, an https video or audio file) or a file of their own (a
 * video, a recording, an animated GIF or SVG, a picture), its title and note, where it goes (after a block of the section or
 * at its end) and how (inline or in a frame). The items are shown with the pack's own media, with an "Added by you" badge
 * and ✕. The list is the account's a:usermedia:<subject> (StudyHost.learnerMedia, synced); a file goes with the subject's
 * files (this device, then the private cloud folder), never with a shared copy of the subject.
 */
import { parseLink } from '../../content/domain/multimedia.ts';
import {
  addLearner,
  asItem,
  fileKey,
  kindOfFile,
  learnerItems,
  LEARNER_FILE_MAX,
  parseLearnerStore,
  removeLearner,
  type LearnerMedia,
  type LearnerPlace,
  type LearnerStore,
} from '../domain/learner-media.ts';
import type { Block, Section } from '../domain/pack.ts';
import type { StudyApp } from './app.ts';
import { html, nothing, StudyElement, tag, type TemplateResult } from './lit/base.ts';
import { StudyMedia } from './media.ts';

const FNS = new WeakMap<StudyApp, Set<() => void>>();
const fns = (app: StudyApp): Set<() => void> => {
  let s = FNS.get(app);
  if (!s) {
    s = new Set();
    FNS.set(app, s);
    app.host.learnerMedia?.onChange(() => {
      for (const f of s ?? []) f();
    });
  }
  return s;
};
/** is adding media possible here (the host keeps it) */
export const canAddMedia = (app: StudyApp): boolean => !!app.host.learnerMedia;
function store(app: StudyApp): LearnerStore {
  return parseLearnerStore(app.host.learnerMedia?.read() ?? null);
}
function save(app: StudyApp, st: LearnerStore): void {
  app.host.learnerMedia?.write(JSON.stringify(st));
  for (const f of fns(app)) f();
}
/** the learner's items at a place: a section's (after a block, or at its end: after = ''), an exercise's */
export function learnerAt(
  app: StudyApp,
  p: { readonly sec?: string; readonly after?: string; readonly ex?: string },
  bids?: readonly string[],
): LearnerMedia[] {
  return learnerItems(store(app)).filter(m => {
    if (p.ex) return m.at.ex === p.ex;
    if (m.at.sec !== p.sec) return false;
    if (p.after === '') return !m.at.after || !(bids ?? []).includes(m.at.after);
    return m.at.after === p.after;
  });
}
/** listens to changes of the learner's media → stop */
export function onLearnerMedia(app: StudyApp, fn: () => void): () => void {
  fns(app).add(fn);
  return () => fns(app).delete(fn);
}

/** 🎬 one of the learner's items: its file read from the device (or the cloud) first */
export class StudyLearnerMedia extends StudyElement {
  readonly #app: StudyApp;
  readonly #m: LearnerMedia;
  #url: string | null = null;
  #state: 'wait' | 'ok' | 'gone' = 'wait';
  constructor(app: StudyApp, m: LearnerMedia) {
    super();
    this.#app = app;
    this.#m = m;
    this.className = 'mm-mine';
    if (!m.file) this.#state = 'ok';
    else void this.#load();
  }
  async #load(): Promise<void> {
    const blob = await this.#app.host.learnerMedia?.getFile(fileKey(this.#m.id)).catch(() => null);
    if (blob) {
      const svg = blob.type === 'image/svg+xml' || /\.svg$/i.test(this.#m.file?.name ?? '');
      // an SVG as a data: URI, so that the animation player can sandbox it and drive it (pause, speed)
      this.#url = svg ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(await blob.text()) : URL.createObjectURL(blob);
      this.#state = 'ok';
    } else this.#state = 'gone';
    this.redraw();
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    // the address stays valid while the element may come back (a redraw of the page moves it); free() lets it go
  }
  /** the item was removed or changed: its file's address is let go (the browser can drop the file from memory) */
  free(): void {
    if (this.#url?.startsWith('blob:')) URL.revokeObjectURL(this.#url);
    this.#url = null;
  }
  override render(): TemplateResult {
    const app = this.#app,
      m = this.#m;
    if (this.#state === 'wait') return html`<div class="mm-missing">⏳ ${m.title}</div>`;
    if (this.#state === 'gone')
      return html`<div class="mm-missing">
        🎬 ${app.L('mm_fileGone', { name: m.file?.name ?? m.title })}
        <button type="button" class="btn small ghost" @click=${() => void removeMine(app, m)}>${app.L('mm_remove')}</button>
      </div>`;
    return html`${new StudyMedia(app, asItem(m, this.#url ?? undefined), {
      display: m.display,
      badge: app.L('mm_mine'),
      onRemove: () => void removeMine(app, m),
    }).redraw()}`;
  }
}
tag('study-learner-media', StudyLearnerMedia);

async function removeMine(app: StudyApp, m: LearnerMedia): Promise<void> {
  if (!(await app.host.frame.confirm(app.L('mm_removeQ', { title: m.title })))) return;
  save(app, removeLearner(store(app), m.id, new Date(app.clock.now()).toISOString()));
  if (m.file) await app.host.learnerMedia?.removeFile(fileKey(m.id)).catch(() => undefined);
  app.toast(`🎬 ${app.L('mm_removed')}`, 2500);
}

const MADE = new WeakMap<StudyApp, Map<string, HTMLElement>>();
/** the learner's items of a place, drawn (each made once: a redraw of the page moves it, its file is not read again) */
export function learnerMediaEls(app: StudyApp, list: readonly LearnerMedia[]): HTMLElement[] {
  let made = MADE.get(app);
  if (!made) {
    made = new Map();
    MADE.set(app, made);
  }
  const live = new Set(learnerItems(store(app)).map(m => `${m.id}|${m.upd}`));
  for (const [k, el] of made) {
    // removed, changed (a newer copy is drawn instead) or of another subject: let it go
    if (!live.has(k)) {
      if (el instanceof StudyLearnerMedia) el.free();
      made.delete(k);
    }
  }
  return list.map(m => {
    const k = `${m.id}|${m.upd}`;
    let el = made.get(k);
    if (!el) {
      el = new StudyLearnerMedia(app, m).redraw();
      made.set(k, el);
    }
    return el;
  });
}

/* ---------- the dialog ---------- */
const plain = (t: string): string =>
  t
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
/** a block's few words, for "after: …" */
function blockLabel(b: Block): string {
  const t = plain(b.title ?? b.label ?? b.caption ?? b.text ?? (b.items ?? []).map(x => (typeof x === 'string' ? x : '')).join(' '));
  return (t || b.t).slice(0, 60);
}

class StudyAddMedia extends StudyElement {
  readonly #app: StudyApp;
  readonly #close: () => void;
  readonly #place: { readonly sec?: Section; readonly bids?: readonly string[]; readonly ex?: string; readonly after?: string };
  #mode: 'link' | 'file' = 'link';
  #url = '';
  #file: File | null = null;
  #title = '';
  #note = '';
  #after: string;
  #display: 'inline' | 'frame' = 'frame';
  #err = '';
  #busy = false;
  constructor(app: StudyApp, close: () => void, place: StudyAddMedia['place']) {
    super();
    this.#app = app;
    this.#close = close;
    this.#place = place;
    this.#after = place.after ?? '';
    this.className = 'mm-add';
  }
  get place(): { readonly sec?: Section; readonly bids?: readonly string[]; readonly ex?: string; readonly after?: string } {
    return this.#place;
  }
  async #save(): Promise<void> {
    const app = this.#app;
    this.#err = '';
    const now = new Date(app.clock.now()).toISOString();
    const id = 'm' + app.clock.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
    const at: LearnerPlace = this.#place.ex
      ? { ex: this.#place.ex }
      : { sec: this.#place.sec?.id ?? '', ...(this.#after ? { after: this.#after } : {}) };
    let m: LearnerMedia;
    if (this.#mode === 'link') {
      const p = parseLink(this.#url);
      if (!p) {
        this.#err = app.L('mm_badLink');
        this.redraw();
        return;
      }
      m = {
        id,
        kind: p.kind,
        title:
          this.#title.trim() || (p.kind === 'youtube' ? 'YouTube' : p.kind === 'vimeo' ? 'Vimeo' : this.#url.split('/').pop() || this.#url),
        url: p.yt ? `https://www.youtube.com/watch?v=${p.yt}` : this.#url.trim(), // youtu.be/… and http:// links are kept as the https page
        ...(p.yt ? { yt: p.yt } : {}),
        ...(p.vimeo ? { vimeo: p.vimeo } : {}),
        ...(p.stream ? { stream: p.stream } : {}),
        ...(p.start ? { start: p.start } : {}),
        ...(this.#note.trim() ? { note: this.#note.trim() } : {}),
        display: this.#display,
        at,
        added: now,
        upd: now,
      };
    } else {
      const f = this.#file;
      const kind = f ? kindOfFile(f.type, f.name) : null;
      if (!f || !kind) {
        this.#err = app.L('mm_badFile');
        this.redraw();
        return;
      }
      if (f.size > LEARNER_FILE_MAX) {
        this.#err = app.L('mm_tooBig', { mb: Math.round(LEARNER_FILE_MAX / 1048576) });
        this.redraw();
        return;
      }
      this.#busy = true;
      this.redraw();
      try {
        await app.host.learnerMedia?.putFile(fileKey(id), f);
      } catch (e) {
        this.#busy = false;
        this.#err = app.errText(e);
        this.redraw();
        return;
      }
      m = {
        id,
        kind,
        title: this.#title.trim() || f.name,
        file: { name: f.name, type: f.type, size: f.size },
        ...(this.#note.trim() ? { note: this.#note.trim() } : {}),
        display: this.#display,
        at,
        added: now,
        upd: now,
      };
    }
    save(app, addLearner(store(app), m));
    this.#close();
    app.toast(`🎬 ${app.L('mm_added')}`, 2500);
  }
  override render(): TemplateResult {
    const app = this.#app,
      sec = this.#place.sec,
      bids = this.#place.bids ?? [];
    const tab = (k: 'link' | 'file', label: string): TemplateResult =>
      html`<button
        type="button"
        role="tab"
        class=${'btn small' + (this.#mode === k ? ' primary' : ' ghost')}
        aria-selected=${String(this.#mode === k)}
        @click=${() => {
          this.#mode = k;
          this.#err = '';
          this.redraw();
        }}
      >
        ${label}
      </button>`;
    return html`<h3>🎬 ${app.L('mm_addTitle')}</h3>
      <p class="tiny">${app.L('mm_addSub')}</p>
      <div class="row" role="tablist">${tab('link', `🔗 ${app.L('mm_link')}`)} ${tab('file', `📁 ${app.L('mm_file')}`)}</div>
      ${
        this.#mode === 'link'
          ? html`<label class="mm-f"
              >${app.L('mm_linkLabel')}
              <input
                type="url"
                inputmode="url"
                placeholder="https://www.youtube.com/watch?v=…"
                .value=${this.#url}
                @input=${(e: Event) => {
                  this.#url = (e.currentTarget as HTMLInputElement).value;
                }}
            /></label>`
          : html`<label class="mm-f"
              >${app.L('mm_fileLabel')}
              <input
                type="file"
                accept="video/*,audio/*,image/*,.svg"
                @change=${(e: Event) => {
                  this.#file = (e.currentTarget as HTMLInputElement).files?.[0] ?? null;
                  if (this.#file && !this.#title) this.#title = this.#file.name.replace(/\.[a-z0-9]+$/i, '');
                  this.redraw();
                }}
            /></label>`
      }
      <label class="mm-f"
        >${app.L('mm_titleLabel')}
        <input
          type="text"
          maxlength="200"
          .value=${this.#title}
          @input=${(e: Event) => {
            this.#title = (e.currentTarget as HTMLInputElement).value;
          }}
      /></label>
      <label class="mm-f"
        >${app.L('mm_noteLabel')}
        <textarea
          rows="2"
          maxlength="1000"
          .value=${this.#note}
          @input=${(e: Event) => {
            this.#note = (e.currentTarget as HTMLTextAreaElement).value;
          }}
        ></textarea>
      </label>
      ${
        sec
          ? html`<label class="mm-f"
              >${app.L('mm_where')}
              <select
                @change=${(e: Event) => {
                  this.#after = (e.currentTarget as HTMLSelectElement).value;
                }}
              >
                <option value="" ?selected=${!this.#after}>${app.L('mm_atEnd')}</option>
                ${sec.blocks.map((b, i) => {
                  const bid = bids[i] ?? '';
                  return html`<option value=${bid} ?selected=${this.#after === bid}>${app.L('mm_after', { what: blockLabel(b) })}</option>`;
                })}
              </select></label
            >`
          : nothing
      }
      <fieldset class="mm-f mm-disp">
        <legend>${app.L('mm_display')}</legend>
        ${(['frame', 'inline'] as const).map(
          d =>
            html`<label
              ><input
                type="radio"
                name="mm-disp"
                .checked=${this.#display === d}
                @change=${() => {
                  this.#display = d;
                }}
              />
              ${app.L(d === 'frame' ? 'mm_inFrame' : 'mm_inline')}</label
            >`,
        )}
      </fieldset>
      ${this.#err ? html`<p class="mm-err" role="alert">⚠️ ${this.#err}</p>` : nothing}
      <div class="row" style="justify-content:flex-end;margin-top:12px">
        <button
          type="button"
          class="btn ghost"
          @click=${() => {
            this.#close();
          }}
        >
          ${app.t('engine.core.cancel')}
        </button>
        <button type="button" class="btn primary" ?disabled=${this.#busy} @click=${() => void this.#save()}>
          ${this.#busy ? '⏳' : '＋'} ${app.L('mm_add')}
        </button>
      </div>`;
  }
}
tag('study-add-media', StudyAddMedia);

/** opens "Add a video or media" for a section (after a block, or at its end) or an exercise */
export function addMediaDialog(
  app: StudyApp,
  place: { readonly sec?: Section; readonly bids?: readonly string[]; readonly ex?: string; readonly after?: string },
): void {
  app.host.frame.modal((box, close) => {
    box.append(new StudyAddMedia(app, close, place).redraw());
  });
}
