/**
 * The diagram kit (the TypeScript cousin of tools/svgkit.py): a diagram the AI describes as items and links becomes an SVG
 * picture and its clickable regions, the picture exercises' targets. Pure: no page, no clock.
 */
import { textOf } from '../../../kernel/text.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';

export type DiagramKind = 'flow' | 'cycle' | 'hub' | 'layers' | 'tree' | 'compare';

export interface DiagramItem {
  readonly id: string;
  readonly label?: string;
  readonly note?: string;
  readonly parent?: string;
  readonly group?: number;
}

/** { id, kind, title, alt, caption, items, links: [[from, to, label]], groups: [a, b] } */
export interface DiagramSpec {
  readonly id: string;
  readonly kind: string;
  readonly title?: string;
  readonly alt?: string;
  readonly caption?: string;
  readonly items?: readonly DiagramItem[];
  readonly links?: readonly (readonly [string, string, string?])[];
  readonly groups?: readonly string[];
}

export interface Region {
  readonly id: string;
  readonly shape: 'rect';
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rx: number;
  readonly label: string | undefined;
  readonly note?: string;
}

export interface Rendered {
  readonly svg: string;
  readonly w: number;
  readonly h: number;
  readonly regions: Region[];
}

const ESC: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (s: unknown): string => (s === undefined || s === null ? '' : textOf(s)).replace(/[&<>"]/g, c => ESC[c] ?? c);
const FILL = ['#eef2ff', '#ecfdf5', '#fff7ed', '#fdf2f8', '#f0f9ff', '#fefce8', '#f5f3ff', '#f1f5f9'];
const STROKE = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#0ea5e9', '#ca8a04', '#8b5cf6', '#64748b'];
const FONT = 'Helvetica, Arial, sans-serif';

/** A label cut into at most `lines` lines of about `max` characters (the last one ends with … when cut). */
export function wrap(t: unknown, max = 18, lines = 3): string[] {
  const words = (t === undefined || t === null || t === '' ? '' : textOf(t)).split(/\s+/);
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max && cur) {
      out.push(cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) out.push(cur);
  if (out.length > lines) {
    out.length = lines;
    out[lines - 1] = (out[lines - 1] ?? '').replace(/.?$/, '…');
  }
  return out;
}

function box(x: number, y: number, w: number, h: number, label: string | undefined, i: number): string {
  const ls = wrap(label, Math.max(8, Math.floor(w / 9.2)), Math.max(1, Math.floor((h - 10) / 19)));
  const fs = ls.some(l => l.length > w / 8.6) ? 14 : 16;
  const ty = y + h / 2 - (ls.length - 1) * 9.5;
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${FILL[i % 8] ?? ''}" stroke="${STROKE[i % 8] ?? ''}" stroke-width="2.5" />` +
    ls
      .map(
        (l, k) =>
          `<text x="${x + w / 2}" y="${ty + k * 19}" font-size="${fs}" text-anchor="middle" dominant-baseline="middle" fill="#1e293b" font-family="${FONT}" font-weight="600">${esc(l)}</text>`,
      )
      .join('')
  );
}

function arrow(x1: number, y1: number, x2: number, y2: number, label?: string): string {
  const a = Math.atan2(y2 - y1, x2 - x1),
    hx = x2 - 12 * Math.cos(a),
    hy = y2 - 12 * Math.sin(a);
  const head = `<polygon points="${x2},${y2} ${hx - 6 * Math.sin(a)},${hy + 6 * Math.cos(a)} ${hx + 6 * Math.sin(a)},${hy - 6 * Math.cos(a)}" fill="#475569"/>`;
  const lab = label
    ? `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 8}" font-size="13" text-anchor="middle" fill="#334155" font-family="${FONT}" paint-order="stroke" stroke="#fff" stroke-width="4">${esc(label.slice(0, 28))}</text>`
    : '';
  return `<line x1="${x1}" y1="${y1}" x2="${hx}" y2="${hy}" stroke="#475569" stroke-width="2.2"/>${head}${lab}`;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The picture of a diagram → its SVG and regions; an unknown kind is refused with words for the AI's repair. */
export function render(spec: DiagramSpec): Result<Rendered> {
  const W = 800,
    items = spec.items ?? [],
    regs: Region[] = [];
  let body = '',
    H = 520;
  const at = new Map<string, Box>();
  const get = (id: string | undefined): Box => at.get(id ?? '') ?? { x: 0, y: 0, w: 0, h: 0 };
  const put = (it: DiagramItem, i: number, x: number, y: number, w: number, h: number): void => {
    body += box(x, y, w, h, it.label, i);
    at.set(it.id, { x, y, w, h });
    regs.push({
      id: it.id,
      shape: 'rect',
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(w),
      h: Math.round(h),
      rx: 12,
      label: it.label,
      ...(it.note ? { note: it.note } : {}),
    });
  };
  const top = spec.title ? 64 : 24;
  const k = spec.kind;
  if (k === 'flow') {
    const per = items.length <= 4 ? items.length : Math.ceil(items.length / Math.ceil(items.length / 4));
    const rows = Math.ceil(items.length / per),
      bw = Math.min(170, (W - 60 - (per - 1) * 40) / per),
      bh = 78;
    H = top + rows * (bh + 60) + 10;
    items.forEach((it, i) => {
      const r = Math.floor(i / per),
        cIdx = r % 2 ? per - 1 - (i % per) : i % per;
      put(it, i, 30 + cIdx * (bw + 40) + (W - 60 - per * bw - (per - 1) * 40) / 2, top + r * (bh + 60), bw, bh);
    });
    for (let i = 0; i + 1 < items.length; i++) {
      const a = get(items[i]?.id),
        b = get(items[i + 1]?.id);
      if (Math.abs(a.y - b.y) < 1) body += arrow(a.x < b.x ? a.x + a.w : a.x, a.y + a.h / 2, a.x < b.x ? b.x : b.x + b.w, b.y + b.h / 2);
      else body += arrow(a.x + a.w / 2, a.y + a.h, b.x + b.w / 2, b.y);
    }
  } else if (k === 'cycle' || k === 'hub') {
    const ring = k === 'hub' ? items.slice(1) : items,
      n = ring.length,
      cx = W / 2;
    H = Math.max(520, top + 420);
    const cy = top + (H - top) / 2 - 10,
      R = Math.min(210, (H - top) / 2 - 50),
      bw = 150,
      bh = 66;
    const hub = items[0];
    if (k === 'hub' && hub) put(hub, 0, cx - 90, cy - 40, 180, 80);
    ring.forEach((it, i) => {
      const t = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      put(it, i + 1, cx + R * 1.45 * Math.cos(t) - bw / 2, cy + R * Math.sin(t) - bh / 2, bw, bh);
    });
    if (k === 'cycle')
      ring.forEach((it, i) => {
        const a = get(it.id),
          b = get(ring[(i + 1) % n]?.id);
        const ac = [a.x + a.w / 2, a.y + a.h / 2] as const,
          bc = [b.x + b.w / 2, b.y + b.h / 2] as const;
        const d = Math.hypot(bc[0] - ac[0], bc[1] - ac[1]),
          ux = (bc[0] - ac[0]) / d,
          uy = (bc[1] - ac[1]) / d;
        body += arrow(ac[0] + ux * 70, ac[1] + uy * 36, bc[0] - ux * 70, bc[1] - uy * 36);
      });
    else
      ring.forEach(it => {
        const b = get(it.id),
          bc = [b.x + b.w / 2, b.y + b.h / 2] as const;
        const d = Math.hypot(bc[0] - cx, bc[1] - cy);
        body =
          `<line x1="${cx + ((bc[0] - cx) / d) * 90}" y1="${cy + ((bc[1] - cy) / d) * 40}" x2="${bc[0] - ((bc[0] - cx) / d) * 75}" y2="${bc[1] - ((bc[1] - cy) / d) * 33}" stroke="#94a3b8" stroke-width="2.5" stroke-dasharray="6 5"/>` +
          body;
      });
  } else if (k === 'layers') {
    const bh = Math.min(76, (440 - (items.length - 1) * 12) / items.length);
    H = top + items.length * (bh + 12) + 14;
    items.forEach((it, i) => {
      put(it, i, 60, top + i * (bh + 12), W - 120, bh);
    });
  } else if (k === 'tree') {
    const depth = new Map<string, number>();
    const byId = new Map(items.map(it => [it.id, it]));
    const d = (it: DiagramItem, seen = 0): number => {
      const known = depth.get(it.id);
      if (known !== undefined) return known;
      const parent = it.parent !== undefined && it.parent !== it.id ? byId.get(it.parent) : undefined;
      const v = parent && seen < 12 ? Math.min(6, d(parent, seen + 1) + 1) : 0;
      depth.set(it.id, v);
      return v;
    };
    items.forEach(it => d(it));
    const levels: DiagramItem[][] = [];
    items.forEach(it => {
      (levels[depth.get(it.id) ?? 0] ??= []).push(it);
    });
    const bh = 70;
    H = top + levels.length * (bh + 56) + 10;
    levels.forEach((lv, l) => {
      const bw = Math.min(170, (W - 40 - (lv.length - 1) * 16) / lv.length);
      const x0 = (W - (lv.length * bw + (lv.length - 1) * 16)) / 2;
      lv.forEach((it, i) => {
        put(it, items.indexOf(it), x0 + i * (bw + 16), top + l * (bh + 56), bw, bh);
      });
    });
    items.forEach(it => {
      if (it.parent !== undefined && at.has(it.parent) && it.parent !== it.id) {
        const a = get(it.parent),
          b = get(it.id);
        body += arrow(a.x + a.w / 2, a.y + a.h, b.x + b.w / 2, b.y);
      }
    });
  } else if (k === 'compare') {
    const g = spec.groups?.length === 2 ? spec.groups : ['A', 'B'];
    const cols = [items.filter(it => !it.group), items.filter(it => it.group)];
    const rows = Math.max(cols[0]?.length ?? 0, cols[1]?.length ?? 0),
      bh = 60;
    H = top + 50 + rows * (bh + 14) + 10;
    g.forEach((t, j) => {
      body += `<text x="${j ? 590 : 210}" y="${top + 18}" font-size="19" font-weight="700" text-anchor="middle" fill="${STROKE[j * 2] ?? ''}" font-family="${FONT}">${esc(t.slice(0, 34))}</text>`;
    });
    cols.forEach((col, j) => {
      col.forEach((it, i) => {
        put(it, j * 2 + (i % 2), j ? 420 : 40, top + 44 + i * (bh + 14), 340, bh);
      });
    });
    body = `<line x1="400" y1="${top}" x2="400" y2="${H - 10}" stroke="#cbd5e1" stroke-width="2"/>` + body;
  } else {
    // i18n-ignore (for the AI's repair)
    const words = `diagram "${spec.id}": unknown kind "${k}" (use flow, cycle, hub, layers, tree or compare)`;
    return err(new NoemaError('input.invalid', words, { params: { detail: words } }));
  }
  for (const [a, b, lab] of spec.links ?? []) {
    const p = at.get(a),
      q = at.get(b);
    if (!p || !q || k === 'flow' || k === 'cycle' || k === 'tree') continue;
    body += arrow(p.x + p.w / 2, p.y + p.h, q.x + q.w / 2, q.y, lab);
  }
  H = Math.round(H);
  const title = spec.title
    ? `<text x="${W / 2}" y="36" font-size="22" font-weight="700" text-anchor="middle" fill="#0f172a" font-family="${FONT}">${esc(spec.title.slice(0, 60))}</text>`
    : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>${title}${body}</svg>`;
  return ok({ svg, w: W, h: H, regions: regs });
}
