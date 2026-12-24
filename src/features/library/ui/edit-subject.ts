/**
 * ✏️ Edit a subject (a classic dialog): the learner's own name and description (the pack is not changed), back to the
 * pack's words, hide it, and for a subject of their own: delete it, share it.
 */
import { html, nothing, type TemplateResult } from 'lit';
import { isOwn } from '../domain/subjects.ts';
import type { SubjectEntry } from '../domain/model.ts';
import { LibraryElement } from './element.ts';
import { overlayHead } from './overlay-head.ts';

export interface EditSubjectPort {
  readonly subject: SubjectEntry;
  /** the learner has their own words for it now */
  readonly overridden: boolean;
  save(title: string, description: string): void;
  restore(): void;
  hide(): void;
  /** asks first; → whether it was deleted */
  remove(): Promise<void>;
  share(): void;
  close(): void;
}

export class NoemaEditSubject extends LibraryElement {
  static override properties = {
    ...LibraryElement.properties,
    port: { attribute: false },
  };
  declare port: EditSubjectPort | undefined;

  override firstUpdated(): void {
    setTimeout(() => {
      this.renderRoot.querySelector<HTMLInputElement>('input.noema-input')?.focus();
    }, 150);
  }

  override render(): TemplateResult {
    const P = this.port;
    if (!P) return html``;
    const s = P.subject,
      own = isOwn(s),
      title = s.title ?? s.id;
    const save = (): void => {
      const t = this.renderRoot.querySelector<HTMLInputElement>('input.noema-input'),
        d = this.renderRoot.querySelector<HTMLTextAreaElement>('textarea.noema-input');
      if (!t || !d) return;
      if (!t.value.trim()) {
        t.focus();
        return;
      }
      P.save(t.value, d.value);
    };
    return html`${overlayHead(`${s.emoji || '📘'} ${this.t('loader.edit.title', { title })}`, s.origin === 'library' ? this.t('loader.edit.libraryNote') : this.t('loader.edit.ownNote'))}
      <div class="noema-form">
        <label class="cg-field"
          >${this.t('loader.edit.name')}<input
            class="noema-input"
            .value=${title}
            maxlength="90"
            aria-label=${this.t('loader.edit.name')} /></label
        ><label class="cg-field"
          >${this.t('loader.edit.desc')}<textarea
            class="noema-input"
            rows="3"
            maxlength="400"
            placeholder=${this.t('loader.edit.descPlaceholder')}
            aria-label=${this.t('loader.edit.desc')}
            .value=${s.description || ''}
          ></textarea>
        </label>
        <div class="row">
          <button class="btn primary" @click=${save}>${this.t('loader.edit.save')}</button>${
            P.overridden
              ? html`<button
                  class="btn small ghost"
                  @click=${(): void => {
                    P.restore();
                  }}
                >
                  ${'↩ ' + this.t('loader.edit.restore')}
                </button>`
              : nothing
          }
        </div>
      </div>
      <div class="nx-sec">
        <h4>${'🙈 ' + this.t('loader.edit.removeTitle')}</h4>
        <p class="tiny">${this.t('loader.edit.removeText')}</p>
        <button
          class="btn small"
          @click=${(): void => {
            P.hide();
          }}
        >
          ${'🙈 ' + this.t('loader.edit.hide')}
        </button>
      </div>
      ${
        own
          ? html`<div class="nx-sec">
                <h4>${'🗑 ' + this.t('loader.edit.deleteTitle')}</h4>
                <p class="tiny">${this.t('loader.edit.deleteText')}</p>
                <button
                  class="btn small danger"
                  @click=${(): void => {
                    void P.remove();
                  }}
                >
                  ${'🗑 ' + this.t('loader.edit.deleteBtn')}
                </button>
              </div>
              <div class="row">
                <button
                  class="btn small"
                  @click=${(): void => {
                    P.share();
                  }}
                >
                  ${'🔗 ' + this.t('loader.edit.share')}
                </button>
              </div>`
          : nothing
      }
      <div class="row noema-ovfoot">
        <button
          class="btn small"
          @click=${(): void => {
            P.close();
          }}
        >
          ${this.t('loader.close')}
        </button>
      </div>`;
  }
}
