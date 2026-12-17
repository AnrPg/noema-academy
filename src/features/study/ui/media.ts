/**
 * 🎬 Videos, audio and animations in the study pages (docs/MULTIMEDIA.md): one canonical element for every item of
 * pack.multimedia — and for those the learner added — shown in the flow of the text (display "inline") or in a frame with its
 * title, its credit, its licence and a link to where it comes from (display "frame", the default).
 *
 *   YouTube, Vimeo   a still face first; the provider's player (YouTube's privacy-enhanced address, Vimeo's do-not-track) is
 *                    loaded only when the learner presses ▶, so nothing is fetched from them before; from start to end seconds
 *   video, audio     the browser's player, an embedded file or a file on the web, from start to end seconds
 *   animation        the animation player: ⏯ play / pause, ⟲ again, a speed, and for frames ◀ ▶ step by step with each
 *                    frame's caption. It plays when it comes into view and pauses when it leaves; for learners who ask the
 *                    system for less motion it waits paused. An animated SVG runs in a sandboxed frame (no access to the page)
 *                    that the controls drive by messages.
 */
import { watchUrl, youtubeEmbed, vimeoEmbed } from '../../content/domain/multimedia.ts';
import type { MultimediaItem } from '../domain/pack.ts';
import type { StudyApp } from './app.ts';
import { F, html, nothing, ref, StudyElement, tag, type TemplateResult } from './lit/base.ts';

const ICON: Readonly<Record<MultimediaItem['kind'], string>> = {
  youtube: '▶️',
  vimeo: '▶️',
  video: '🎬',
  audio: '🎧',
  animation: '🎞️',
  image: '🖼️',
};
const SITE: Readonly<Record<string, string>> = { youtube: 'YouTube', vimeo: 'Vimeo' };
const clock = (s: number): string => `${String(Math.floor(s / 60))}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface MediaOptions {
  readonly display?: 'inline' | 'frame';
  readonly caption?: string;
  /** the learner's own item: ✕ takes it away */
  readonly onRemove?: () => void;
  /** a label over the frame ("Added by you") */
  readonly badge?: string;
}

/** 🎬 one video, audio or animation (or a note that it is missing) */
export class StudyMedia extends StudyElement {
  readonly #app: StudyApp;
  readonly #m: MultimediaItem | null;
  readonly #o: MediaOptions;
  #live = false;
  /** a Vimeo clip with an end: its player reports the time by messages and is paused there (YouTube's embed takes end=) */
  #vimeoEnd: ((e: MessageEvent) => void) | null = null;
  constructor(app: StudyApp, m: MultimediaItem | null, o: MediaOptions = {}) {
    super();
    this.#app = app;
    this.#m = m;
    this.#o = o;
    const display = o.display ?? m?.display ?? 'frame';
    this.className = `mm mm-${display} mm-${m?.kind ?? 'none'}`;
  }

  #player(m: MultimediaItem): unknown {
    const app = this.#app;
    if (m.kind === 'animation') return new StudyAnimation(app, m).redraw();
    if (m.kind === 'image') return html`<img class="mm-img" src=${m.data ?? m.stream ?? ''} alt=${m.alt ?? m.title} />`;
    if (m.kind === 'youtube' || m.kind === 'vimeo') {
      const site = SITE[m.kind] ?? '';
      if (this.#live) {
        const src =
          m.kind === 'youtube' && m.yt
            ? youtubeEmbed(m.yt, { start: m.start ?? null, end: m.end ?? null, autoplay: true })
            : vimeoEmbed(m.vimeo ?? '', { start: m.start ?? null, autoplay: true });
        return html`<div class="mm-ratio">
          <iframe
            src=${src}
            title=${m.title}
            loading="lazy"
            referrerpolicy="strict-origin-when-cross-origin"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowfullscreen
            ${ref(e => {
              if (e instanceof HTMLIFrameElement && m.kind === 'vimeo' && m.end) this.#watchVimeo(e, m.end);
            })}
          ></iframe>
        </div>`;
      }
      const span = m.end
        ? app.L('mm_span', { from: clock(m.start ?? 0), to: clock(m.end) })
        : m.start
          ? app.L('mm_from', { from: clock(m.start) })
          : '';
      return html`<button
        type="button"
        class="mm-ratio mm-face"
        style=${m.poster ? `background-image:url("${m.poster}")` : ''}
        aria-label=${app.L('mm_playOn', { title: m.title, site })}
        @click=${() => {
          this.#live = true;
          this.redraw();
        }}
      >
        <span class="mm-big">▶</span>
        <span class="mm-facetx"><b>${m.title}</b><small>${[site, span].filter(Boolean).join(' · ')}</small></span>
        <small class="mm-privacy">${app.L('mm_loadsFrom', { site })}</small>
      </button>`;
    }
    const src = m.data ?? m.stream ?? '';
    const seek = (e: Event): void => {
      const v = e.currentTarget as HTMLMediaElement;
      if (m.start && v.currentTime < m.start) v.currentTime = m.start;
    };
    const stop = (e: Event): void => {
      const v = e.currentTarget as HTMLMediaElement;
      if (m.end && v.currentTime >= m.end && !v.paused) v.pause();
    };
    if (m.kind === 'audio') return html`<audio controls preload="metadata" src=${src} @loadedmetadata=${seek} @timeupdate=${stop}></audio>`;
    return html`<video
      controls
      playsinline
      preload="metadata"
      src=${src}
      poster=${m.poster ?? nothing}
      @loadedmetadata=${seek}
      @timeupdate=${stop}
    ></video>`;
  }

  #watchVimeo(frame: HTMLIFrameElement, end: number): void {
    if (this.#vimeoEnd) return;
    const send = (msg: Record<string, unknown>): void => {
      frame.contentWindow?.postMessage(JSON.stringify(msg), 'https://player.vimeo.com');
    };
    this.#vimeoEnd = (e: MessageEvent): void => {
      if (e.source !== frame.contentWindow || e.origin !== 'https://player.vimeo.com') return;
      let d: { event?: string; data?: { seconds?: number } } = {};
      try {
        d = (typeof e.data === 'string' ? JSON.parse(e.data) : e.data) as typeof d;
      } catch {
        return;
      }
      if (d.event === 'ready') send({ method: 'addEventListener', value: 'timeupdate' });
      else if (d.event === 'timeupdate' && (d.data?.seconds ?? 0) >= end) send({ method: 'pause' });
    };
    addEventListener('message', this.#vimeoEnd);
    frame.addEventListener('load', () => {
      send({ method: 'addEventListener', value: 'timeupdate' });
    });
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.#vimeoEnd) removeEventListener('message', this.#vimeoEnd);
    this.#vimeoEnd = null;
  }

  override render(): TemplateResult {
    const app = this.#app,
      m = this.#m;
    if (!m) return html`<div class="mm-missing">🎬 ${app.L('mm_missing')}</div>`;
    const display = this.#o.display ?? m.display ?? 'frame';
    const caption = this.#o.caption ?? m.caption;
    const link = watchUrl(m as unknown as Readonly<Record<string, unknown>>);
    const site = SITE[m.kind];
    const credit = html`<div class="mm-credit">
      ${m.credit ? html`<span>${m.credit}</span>` : nothing}${m.license ? html`<span>${m.license}</span>` : nothing}${
        link && !link.startsWith('data:')
          ? html`<a href=${link} target="_blank" rel="noopener noreferrer"
              >${site ? app.L('mm_openOn', { site }) : app.L('mm_source')} ↗</a
            >`
          : nothing
      }
    </div>`;
    const remove = this.#o.onRemove
      ? html`<button
          type="button"
          class="mm-x"
          title=${app.L('mm_remove')}
          aria-label=${app.L('mm_remove')}
          @click=${() => {
            this.#o.onRemove?.();
          }}
        >
          ✕
        </button>`
      : nothing;
    if (display === 'inline')
      return html`${this.#player(m)}
        <div class="mm-line">
          <span class="mm-ic" aria-hidden="true">${ICON[m.kind]}</span><span class="mm-t">${m.title}</span>${
            caption ? html`<span class="mm-cap">${F(caption)}</span>` : nothing
          }${credit}${remove}
        </div>`;
    return html`<figure class="mm-box">
      <header class="mm-hd">
        <span class="mm-ic" aria-hidden="true">${ICON[m.kind]}</span><b class="mm-t">${m.title}</b>${
          this.#o.badge ? html`<span class="mm-badge">${this.#o.badge}</span>` : nothing
        }${remove}
      </header>
      ${this.#player(m)} ${caption ? html`<figcaption class="caption">${F(caption)}</figcaption>` : nothing} ${credit}
    </figure>`;
  }
}
tag('study-media', StudyMedia);

/* ---------- the animation player ---------- */
type AnimSource = 'frames' | 'svg' | 'video' | 'img';
const sourceOf = (m: MultimediaItem): AnimSource =>
  m.frames?.length
    ? 'frames'
    : /^data:image\/svg\+xml/.test(m.data ?? '')
      ? 'svg'
      : /^data:video\//.test(m.data ?? '') || /^video\//.test(m.mime ?? '')
        ? 'video'
        : 'img';
/** the text of an SVG data: URI */
function svgText(uri: string): string {
  const comma = uri.indexOf(',');
  const head = uri.slice(0, comma),
    body = uri.slice(comma + 1);
  if (!head.endsWith(';base64')) return decodeURIComponent(body);
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
/** the sandboxed page of an animated SVG: the controls drive its SMIL and CSS animations by messages */
function svgDoc(svg: string): string {
  const ctl = `(function(){var s=document.querySelector('svg');function A(){return document.getAnimations?document.getAnimations():[]}
addEventListener('message',function(e){var d=e.data||{};if(!s)return;
if(d.cmd==='pause'){s.pauseAnimations&&s.pauseAnimations();A().forEach(function(a){a.pause()})}
else if(d.cmd==='play'){s.unpauseAnimations&&s.unpauseAnimations();A().forEach(function(a){a.play()})}
else if(d.cmd==='restart'){s.setCurrentTime&&s.setCurrentTime(0);A().forEach(function(a){a.currentTime=0})}
else if(d.cmd==='speed'){A().forEach(function(a){a.playbackRate=+d.v||1})}});})();`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}body{display:grid;place-items:center}svg{width:100%;height:100%}</style></head><body>${svg.replace(/<\?xml[^>]*>/, '')}<script>${ctl}</script></body></html>`;
}
/** the shape of an SVG (its viewBox or width/height), for the frame's height */
function svgRatio(svg: string): number {
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(svg);
  const w = Number(vb?.[1] ?? /\bwidth\s*=\s*["']([\d.]+)/.exec(svg)?.[1] ?? 16),
    h = Number(vb?.[2] ?? /\bheight\s*=\s*["']([\d.]+)/.exec(svg)?.[1] ?? 9);
  return w > 0 && h > 0 ? w / h : 16 / 9;
}

/** 🎞️ an animation: play / pause, again, speed, steps */
export class StudyAnimation extends StudyElement {
  readonly #app: StudyApp;
  readonly #m: MultimediaItem;
  readonly #src: AnimSource;
  #playing = false;
  #speed = 1;
  #k = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #seen: IntersectionObserver | null = null;
  #userPaused = false;
  #frame: HTMLIFrameElement | null = null;
  #video: HTMLVideoElement | null = null;
  #img: HTMLImageElement | null = null;
  #svg: string | null = null;
  /** an animated picture (GIF, WebP, APNG) is paused by showing its current frame, drawn once */
  #frozen = false;
  constructor(app: StudyApp, m: MultimediaItem) {
    super();
    this.#app = app;
    this.#m = m;
    this.#src = sourceOf(m);
    this.className = 'mm-anim';
    if (this.#src === 'svg') this.#svg = svgText(m.data ?? '');
  }
  override connectedCallback(): void {
    super.connectedCallback();
    if (reducedMotion() || typeof IntersectionObserver !== 'function') return; // waits for ▶
    this.#seen = new IntersectionObserver(
      es => {
        const on = es.some(e => e.isIntersecting && e.intersectionRatio >= 0.5);
        if (on && !this.#playing && !this.#userPaused) this.#play();
        else if (!on && this.#playing) this.#pause();
      },
      { threshold: [0, 0.5] },
    );
    this.#seen.observe(this);
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#seen?.disconnect();
    this.#seen = null;
    this.#pause();
  }
  #post(cmd: string, v?: number): void {
    this.#frame?.contentWindow?.postMessage({ cmd, v }, '*');
  }
  #play(): void {
    this.#playing = true;
    const n = this.#m.frames?.length ?? 0;
    if (this.#src === 'frames') {
      if (this.#k >= n - 1) this.#k = 0;
      this.#tick();
    } else if (this.#src === 'svg') this.#post('play');
    else if (this.#src === 'video') void this.#video?.play().catch(() => undefined);
    else if (this.#img && (this.#frozen || !this.#img.getAttribute('src'))) {
      this.#frozen = false;
      this.#img.src = this.#m.data ?? '';
    }
    this.redraw();
  }
  #pause(): void {
    this.#playing = false;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    if (this.#src === 'svg') this.#post('pause');
    else if (this.#src === 'video') this.#video?.pause();
    else if (this.#src === 'img') this.#freeze();
    if (this.isConnected) this.redraw();
  }
  #freeze(): void {
    const img = this.#img;
    if (!img || this.#frozen || !img.getAttribute('src')) return;
    this.#frozen = true;
    try {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      img.src = c.toDataURL();
    } catch {
      img.removeAttribute('src'); // a picture that cannot be drawn: hidden until ▶
    }
  }
  #restart(): void {
    this.#k = 0;
    if (this.#src === 'svg') this.#post('restart');
    else if (this.#src === 'video' && this.#video) this.#video.currentTime = this.#m.start ?? 0;
    else if (this.#src === 'img' && this.#img) {
      const s = this.#m.data ?? '';
      this.#frozen = false;
      this.#img.src = '';
      this.#img.src = s;
    }
    if (!this.#playing) this.#play();
    else if (this.#src === 'frames') this.#tick();
    this.redraw();
  }
  #tick(): void {
    if (this.#timer) clearTimeout(this.#timer);
    const fr = this.#m.frames ?? [];
    const f = fr[this.#k];
    this.#timer = setTimeout(
      () => {
        if (!this.#playing) return;
        if (this.#k < fr.length - 1) this.#k++;
        else if (this.#m.loop) this.#k = 0;
        else {
          this.#playing = false;
          this.redraw();
          return;
        }
        this.redraw();
        this.#tick();
      },
      (f?.ms ?? 1600) / this.#speed,
    );
  }
  #step(d: number): void {
    const n = this.#m.frames?.length ?? 0;
    this.#userPaused = true;
    this.#pause();
    this.#k = Math.max(0, Math.min(n - 1, this.#k + d));
    this.redraw();
  }
  #setSpeed(v: number): void {
    this.#speed = v;
    if (this.#src === 'svg') this.#post('speed', v);
    else if (this.#src === 'video' && this.#video) this.#video.playbackRate = v;
    else if (this.#src === 'frames' && this.#playing) this.#tick();
    this.redraw();
  }

  #stage(): unknown {
    const m = this.#m;
    switch (this.#src) {
      case 'frames': {
        const f = m.frames?.[this.#k];
        return html`<div class="mm-frames">
          <img src=${f?.data ?? ''} alt=${m.alt ?? m.title} />
          ${f?.caption ? html`<div class="mm-step" aria-live="polite">${F(f.caption)}</div>` : nothing}
        </div>`;
      }
      case 'svg':
        return html`<iframe
          class="mm-svg"
          sandbox="allow-scripts"
          title=${m.title}
          style=${`aspect-ratio:${String(svgRatio(this.#svg ?? ''))}`}
          srcdoc=${svgDoc(this.#svg ?? '')}
          ${ref(e => {
            if (e instanceof HTMLIFrameElement && e !== this.#frame) {
              this.#frame = e;
              e.addEventListener('load', () => {
                this.#post(this.#playing ? 'play' : 'pause');
                if (this.#speed !== 1) this.#post('speed', this.#speed);
              });
            }
          })}
        ></iframe>`;
      case 'video': {
        // a clip (start/end): played from start, back to start at its end (loop) or stopped there
        const from = m.start ?? 0,
          clip = !!m.end || from > 0; // the browser's own loop goes back to 0: a clip loops here, back to its start
        return html`<video
          muted
          playsinline
          ?loop=${m.loop !== false && !clip}
          preload="metadata"
          src=${m.data ?? ''}
          aria-label=${m.alt ?? m.title}
          @loadedmetadata=${(e: Event) => {
            if (from) (e.currentTarget as HTMLVideoElement).currentTime = from;
          }}
          @timeupdate=${(e: Event) => {
            const v = e.currentTarget as HTMLVideoElement;
            if (!m.end || v.currentTime < m.end) return;
            if (m.loop !== false) v.currentTime = from;
            else {
              v.pause();
              this.#playing = false;
              this.redraw();
            }
          }}
          @ended=${(e: Event) => {
            const v = e.currentTarget as HTMLVideoElement;
            if (clip && m.loop !== false) {
              v.currentTime = from;
              void v.play().catch(() => undefined);
              return;
            }
            this.#playing = false;
            this.redraw();
          }}
          ${ref(e => {
            if (e instanceof HTMLVideoElement) this.#video = e;
          })}
        ></video>`;
      }
      default:
        return html`<img
          class="mm-gif"
          alt=${m.alt ?? m.title}
          ${ref(e => {
            if (e instanceof HTMLImageElement) this.#img = e;
          })}
        />`;
    }
  }

  override render(): TemplateResult {
    const app = this.#app,
      m = this.#m;
    const n = m.frames?.length ?? 0;
    return html`<div class="mm-stage">${this.#stage()}</div>
      <div class="mm-ctl" role="group" aria-label=${app.L('mm_animation')}>
        <button
          type="button"
          class="btn small mm-pp"
          aria-pressed=${String(this.#playing)}
          @click=${() => {
            if (this.#playing) {
              this.#userPaused = true;
              this.#pause();
            } else {
              this.#userPaused = false;
              this.#play();
            }
          }}
        >
          ${this.#playing ? `⏸ ${app.L('mm_pause')}` : `▶ ${app.L('mm_play')}`}
        </button>
        <button
          type="button"
          class="btn small ghost"
          title=${app.L('mm_again')}
          @click=${() => {
            this.#restart();
          }}
        >
          ⟲
        </button>
        ${
          this.#src === 'frames'
            ? html`<button
                  type="button"
                  class="btn small ghost"
                  ?disabled=${this.#k === 0}
                  aria-label=${app.L('mm_prev')}
                  @click=${() => {
                    this.#step(-1);
                  }}
                >
                  ◀</button
                ><span class="mm-count">${app.L('mm_stepOf', { n: this.#k + 1, of: n })}</span
                ><button
                  type="button"
                  class="btn small ghost"
                  ?disabled=${this.#k >= n - 1}
                  aria-label=${app.L('mm_next')}
                  @click=${() => {
                    this.#step(1);
                  }}
                >
                  ▶
                </button>`
            : nothing
        }
        ${
          this.#src !== 'img'
            ? html`<label class="mm-speed"
                >${app.L('mm_speed')}
                <select
                  @change=${(e: Event) => {
                    this.#setSpeed(Number((e.currentTarget as HTMLSelectElement).value) || 1);
                  }}
                >
                  ${[0.5, 1, 2].map(v => html`<option value=${String(v)} ?selected=${v === this.#speed}>${`${String(v)}×`}</option>`)}
                </select></label
              >`
            : nothing
        }
      </div>`;
  }
}
tag('study-animation', StudyAnimation);

/** a media or animation block of the pack, drawn */
export function multimediaBlock(
  app: StudyApp,
  mm: Readonly<Record<string, MultimediaItem>>,
  b: Readonly<Record<string, unknown>>,
): HTMLElement {
  const m = typeof b['media'] === 'string' ? (mm[b['media']] ?? null) : null;
  const display = b['display'] === 'inline' || b['display'] === 'frame' ? b['display'] : undefined;
  const caption = typeof b['caption'] === 'string' ? b['caption'] : undefined;
  return new StudyMedia(app, m, { ...(display ? { display } : {}), ...(caption ? { caption } : {}) }).redraw();
}
