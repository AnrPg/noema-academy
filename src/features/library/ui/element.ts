/**
 * The base of the library's screens: a shell element (light DOM: the frame's and the classic screens' styles reach their
 * parts by class) whose host takes no box of its own, so its parts sit in the page as they always did.
 */
import { ShellElement } from '../../../ui/screens/shell/base.ts';

export class LibraryElement extends ShellElement {
  override connectedCallback(): void {
    super.connectedCallback();
    this.style.display = 'contents';
  }
  /** the first letter of a title, for a subject without an emoji */
  protected initial(s: { readonly emoji?: string | undefined; readonly title?: string | undefined }): string {
    return s.emoji || ((s.title || '?').trim()[0] ?? '?').toUpperCase();
  }
}
