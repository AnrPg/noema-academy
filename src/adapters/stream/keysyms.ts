/**
 * A key of the page (KeyboardEvent.key and .code) → its X11 keysym, as the streamed desktop's X server reads keys (Selkies'
 * data channel "kd,<keysym>" / "ku,<keysym>"). Latin-1 characters are their own code; other characters 0x01000000 + their code
 * point (the X11 Unicode keysyms); the named keys from X11's keysymdef.h.
 */
/* i18n-ignore-start */ // key names of the DOM, not words
const NAMED: Readonly<Record<string, number>> = {
  Backspace: 0xff08,
  Tab: 0xff09,
  Enter: 0xff0d,
  Pause: 0xff13,
  ScrollLock: 0xff14,
  Escape: 0xff1b,
  Home: 0xff50,
  ArrowLeft: 0xff51,
  ArrowUp: 0xff52,
  ArrowRight: 0xff53,
  ArrowDown: 0xff54,
  PageUp: 0xff55,
  PageDown: 0xff56,
  End: 0xff57,
  Insert: 0xff63,
  ContextMenu: 0xff67,
  NumLock: 0xff7f,
  CapsLock: 0xffe5,
  Delete: 0xffff,
};
/** keys told apart by their side (KeyboardEvent.code) */
const BY_CODE: Readonly<Record<string, number>> = {
  ShiftLeft: 0xffe1,
  ShiftRight: 0xffe2,
  ControlLeft: 0xffe3,
  ControlRight: 0xffe4,
  AltLeft: 0xffe9,
  AltRight: 0xffea,
  MetaLeft: 0xffeb,
  MetaRight: 0xffec,
  OSLeft: 0xffeb,
  OSRight: 0xffec,
};
/* i18n-ignore-end */

export function keysym(key: string, code: string): number | null {
  const side = BY_CODE[code];
  if (side !== undefined) return side;
  const named = NAMED[key];
  if (named !== undefined) return named;
  const f = /^F([1-9]|1[0-9]|2[0-4])$/.exec(key);
  if (f) return 0xffbd + Number(f[1]);
  if (key === 'Shift') return 0xffe1;
  if (key === 'Control') return 0xffe3;
  if (key === 'Alt') return 0xffe9;
  if (key === 'Meta') return 0xffeb;
  const cp = Array.from(key);
  if (cp.length !== 1) return null;
  const c = key.codePointAt(0) ?? 0;
  if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff)) return c;
  return 0x01000000 + c;
}
