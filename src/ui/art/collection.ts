/**
 * The collection on Progress: one item per completed chapter, the brightest are this week's, each on its own spot (never one on
 * top of another). Each character has its own scene (a bookcase, a treasure pile, a pond…) and its own cap.
 */
import { pick } from './pick.ts';
import { ITEMS } from './items.ts';
import type { CollCtx, CollDraw, ItemDraw, Spot } from './types.ts';

/* i18n-ignore-start — pictures only */
// the largest scale (up to 1.8×) whose spots still hold n items
const fit = <P>(spots: (sc: number) => P[], n: number): [P[], number] => {
  for (const sc of [1.8, 1.6, 1.4, 1.2]) {
    const p = spots(sc);
    if (p.length >= n) return [p, sc];
  }
  return [spots(1), 1];
};
// rows on shelves, from the bottom one up, left to right: [spots, the shelves' y]
const shelves = (
  x0: number,
  x1: number,
  yTop: number,
  yBot: number,
  w: number,
  hgt: number,
  gap: number,
  n: number,
): [Spot[], number, number[]] => {
  let ys: number[] = [];
  const [pts, sc] = fit(sc => {
    const out: Spot[] = [];
    ys = [];
    for (let y = yBot; y - hgt * sc >= yTop; y -= hgt * sc + gap) {
      ys.push(y);
      const per = Math.floor((x1 - x0) / (w * sc));
      for (let k = 0; k < per; k++)
        out.push([+(x0 + (k + 0.5) * w * sc + (x1 - x0 - per * w * sc) / 2).toFixed(1), +(y - (hgt * sc) / 2).toFixed(1)]);
    }
    return out;
  }, n);
  return [pts, sc, ys.slice()];
};
// spots on elliptical orbits around (cx, cy), the inner orbit first: [spots, the orbits]
const orbits = (
  cx: number,
  cy: number,
  rx0: number,
  ry0: number,
  drx: number,
  dry: number,
  rxMax: number,
  ryMax: number,
  step: number,
  n: number,
  rnd: () => number,
): [Spot[], number, Spot[]] => {
  let rs: Spot[] = [];
  const [pts, sc] = fit(sc => {
    const out: Spot[] = [];
    rs = [];
    for (let k = 0; ; k++) {
      const rx = rx0 + (k + 0.5) * drx * sc,
        ry = ry0 + (k + 0.5) * dry * sc;
      if (rx + 9 * sc > rxMax || ry + 9 * sc > ryMax) break;
      rs.push([rx, ry]);
      const per = Math.floor((Math.PI * (rx + ry)) / (step * sc)),
        off = rnd(),
        ring: Spot[] = [];
      for (let j = 0; j < per; j++) {
        const a = ((j + off) / per) * 2 * Math.PI;
        ring.push([+(cx + Math.cos(a) * rx).toFixed(1), +(cy + Math.sin(a) * ry).toFixed(1)]);
      }
      // spread the first items of an orbit evenly around it
      const order: number[] = [];
      for (let s = per; s >= 1 && order.length < per; s = Math.floor(s / 2))
        for (let j = 0; j < per; j += s) if (!order.includes(j)) order.push(j);
      for (let j = 0; j < per; j++) if (!order.includes(j)) order.push(j);
      out.push(...order.map(j => ring[j]!));
    }
    return out;
  }, n);
  return [pts, sc, rs.slice()];
};

const DRAWN: Readonly<Record<string, CollDraw>> = {
  owl: (N, c) => {
    let out = '<rect x="30" y="14" width="240" height="200" rx="6" fill="var(--t1)"/>';
    let i = 0;
    for (let s = 0; s < 4; s++) {
      const base = 60 + s * 48;
      out += `<rect x="30" y="${base}" width="240" height="5" fill="var(--t1i)" opacity=".35"/>`;
      let x = 38;
      while (x < 258 && i < N) {
        const w = 9 + Math.round(c.rnd() * 4),
          hh = 28 + Math.round(c.rnd() * 12);
        out += `<rect x="${x}" y="${base - hh}" width="${w}" height="${hh}" rx="1.5" fill="${c.col(i)}" opacity="${c.op(i)}"/>`;
        x += w + 2;
        i++;
      }
    }
    return out;
  },
  knight: (N, c) => {
    let out = `<rect x="20" y="40" width="260" height="170" fill="var(--t1)"/><path d="M20 40 ${Array.from({ length: 13 }, () => 'h10 v-12 h10 v12').join(' ')}" fill="var(--t1)"/>`;
    let i = 0;
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 16; k++, i++) {
        if (i >= N) return out;
        const x = 32 + k * 15.5,
          y = 58 + r * 38;
        out += `<path d="M${x} ${y} h10 v20 l-5 -5 l-5 5z" fill="${c.col(i)}" opacity="${c.op(i)}"/>`;
      }
    return out;
  },
  piglet: (N, c) => {
    let out = `<path d="M30 92 L150 24 L270 92Z" fill="none" stroke="var(--ink3)" stroke-dasharray="5 5"/>`;
    let i = 0;
    for (let r = 0; r < 8; r++)
      for (let k = 0; k < 10; k++) {
        const off = r % 2 ? 11 : 0,
          x = 36 + k * 23 + off,
          y = 192 - r * 13;
        if (x > 262) continue;
        out +=
          i < N
            ? `<rect x="${x}" y="${y}" width="21" height="11" rx="1.5" fill="${c.isNew(i) ? 'var(--t2i)' : 'var(--t1i)'}" opacity="${c.op(i)}"/>`
            : `<rect x="${x}" y="${y}" width="21" height="11" rx="1.5" fill="none" stroke="var(--ink3)" stroke-opacity=".5" stroke-dasharray="3 3"/>`;
        i++;
      }
    return out + '<rect x="134" y="166" width="30" height="37" rx="3" fill="var(--paper)" stroke="var(--ink3)" stroke-opacity=".5"/>';
  },
  candy: (N, c) => {
    let out = `<rect x="66" y="92" width="168" height="120" rx="6" fill="var(--t4)"/><path d="M50 98 L150 26 L250 98Z" fill="var(--t4)"/><path d="M50 98 ${Array.from({ length: 10 }, () => 'q10 12 20 0').join(' ')}" fill="none" stroke="var(--paper)" stroke-width="5" stroke-linecap="round"/><path d="M132 212 v-36 a18 18 0 0 1 36 0 v36z" fill="var(--paper)" opacity=".7"/>`;
    const pts: Spot[] = [];
    for (let r = 0; r < 7; r++)
      for (let k = 0; k < 9; k++) {
        const x = 80 + k * 17.5 + (r % 2 ? 8 : 0),
          y = 114 + r * 14;
        if (x > 222 || (x > 124 && x < 176 && y > 166)) continue;
        pts.push([x, y]);
      }
    for (let r = 0; r < 3; r++) for (let k = 0; k <= 2 * r + 2; k++) pts.push([150 + (k - r - 1) * 17, 52 + r * 15]);
    pts.slice(0, N).forEach(([x, y], i) => {
      out += c.item(x, y, ((i * 41) % 60) - 30, c.col(i), c.op(i));
    });
    return out;
  },
  jack: (N, c) => {
    let out = `<g fill="var(--t4)"><ellipse cx="150" cy="22" rx="70" ry="14"/><ellipse cx="124" cy="14" rx="30" ry="13"/><ellipse cx="178" cy="12" rx="26" ry="12"/></g>`;
    const sx = (t: number): number => 150 + 42 * Math.sin(t * Math.PI * 3),
      sy = (t: number): number => 222 - 196 * t;
    out += `<path d="M${Array.from({ length: 41 }, (_, k) => `${sx(k / 40).toFixed(1)} ${sy(k / 40).toFixed(1)}`).join(' L')}" stroke="var(--t1i)" stroke-opacity=".45" stroke-width="5" fill="none" stroke-linecap="round"/>`;
    const M = Math.max(N, 24);
    for (let i = 0; i < N; i++) {
      const t = (i + 0.5) / M,
        side = i % 2 ? 1 : -1;
      out += c.item(+(sx(t) + side * (9 + (i % 3) * 3)).toFixed(1), +sy(t).toFixed(1), side > 0 ? 70 : 20, c.col(i), c.op(i));
    }
    return out;
  },
  puss: (N, c) => {
    let out = '';
    const R = [74, 92, 110, 128],
      per = Math.max(16, Math.ceil(N / 4)); // all above the hat
    for (let i = 0; i < N; i++) {
      const r = R[i % 4]!,
        a = ((-168 + (Math.floor(i / 4) + (i % 4) * 0.25) * (156 / per)) * Math.PI) / 180;
      out += c.item(
        +(150 + Math.cos(a) * r).toFixed(1),
        +(150 + Math.sin(a) * r * 0.8).toFixed(1),
        Math.round((a * 180) / Math.PI + 90),
        c.col(i),
        c.op(i),
      );
    }
    return (
      out +
      `<path d="M98 158 Q100 104 150 100 Q200 104 202 158Z" fill="var(--t1)"/><rect x="99" y="140" width="102" height="10" fill="var(--t2i)" opacity=".5"/><ellipse cx="150" cy="168" rx="132" ry="24" fill="var(--t1)"/><ellipse cx="150" cy="164" rx="60" ry="9" fill="var(--t1i)" opacity=".18"/>`
    );
  },
  robot: (N, c) => {
    let out = `<rect x="18" y="18" width="264" height="194" rx="12" fill="var(--t4)"/><g stroke="var(--t4i)" stroke-opacity=".25" stroke-width="2" fill="none"><path d="M18 60 H80 V30 M282 100 H220 V200 M110 212 V170 H190 M18 160 H60 V200"/></g>`;
    const cols = 10;
    for (let k = 0; k < c.cap; k++) {
      const x = 42 + (k % cols) * 24,
        y = 40 + Math.floor(k / cols) * 24,
        have = k < N;
      out += have
        ? c.item(x, y, 0, c.col(k), c.op(k))
        : `<rect x="${x - 4}" y="${y - 4}" width="8" height="8" rx="1" fill="none" stroke="var(--ink3)" stroke-opacity=".4" stroke-dasharray="2 2"/>`;
    }
    return out;
  },
  prism: (N, c) => {
    const s = 22,
      R = 4,
      tri: { pts: Spot[]; d: number }[] = [];
    const h = (s * Math.sqrt(3)) / 2,
      cx = 150,
      cy = 115;
    for (let r = -R; r < R; r++)
      for (let q = -2 * R; q <= 2 * R; q++) {
        const up = (q + r) % 2 === 0,
          x = cx + (q * s) / 2,
          y = cy + r * h;
        const pts: [Spot, Spot, Spot] = up
          ? [
              [x, y],
              [x + s / 2, y + h],
              [x - s / 2, y + h],
            ]
          : [
              [x - s / 2, y],
              [x + s / 2, y],
              [x, y + h],
            ];
        const mx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3 - cx,
          my = (pts[0][1] + pts[1][1] + pts[2][1]) / 3 - cy;
        if (Math.hypot(mx, my) < R * h * 0.98) tri.push({ pts, d: Math.hypot(mx, my) + (Math.atan2(my, mx) + 4) * 0.01 });
      }
    tri.sort((a, b) => a.d - b.d);
    return tri
      .map(
        (t, i) =>
          `<path d="M${t.pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L')}Z" ${i < N ? `fill="${c.col(i)}" fill-opacity="${c.op(i)}" stroke="var(--paper)" stroke-width="1.2"` : 'fill="none" stroke="var(--ink3)" stroke-opacity=".25"'}/>`,
      )
      .join('');
  },
  bear: (N, c) =>
    '<path d="M62 150L80 92H220L238 150Z" fill="var(--t3)" opacity=".55"/><path d="M80 92H220" stroke="var(--t3i)" stroke-opacity=".4" stroke-width="3"/>' +
    '<rect x="58" y="148" width="184" height="62" rx="9" fill="var(--t3)"/><path d="M58 164H242" stroke="var(--t3i)" stroke-opacity=".5" stroke-width="3"/><path d="M84 148V210M216 148V210" stroke="var(--t3i)" stroke-opacity=".35" stroke-width="5"/><rect x="141" y="158" width="18" height="22" rx="3" fill="var(--t2i)" opacity=".6"/><circle cx="150" cy="167" r="2.6" fill="var(--t3)"/>' +
    c.pile(150, 139, 92, 128, N),
  fruit: (N, c) =>
    '<path d="M34 134Q150 262 266 134Z" fill="var(--t2)"/><path d="M34 134H266" stroke="var(--t2i)" stroke-opacity=".4" stroke-width="4" stroke-linecap="round"/><ellipse cx="150" cy="214" rx="44" ry="6" fill="var(--t2i)" opacity=".25"/>' +
    c.pile(150, 124, 112, 118, N),
  berry: (N, c) =>
    '<path d="M64 124Q150 -4 236 124" stroke="var(--t2i)" stroke-opacity=".35" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M44 124h212l-20 84h-172z" fill="var(--t1)"/><path d="M52 144h196M56 164h188M60 184h180" stroke="var(--t1i)" stroke-opacity=".3" stroke-width="2.5"/><path d="M44 124h212" stroke="var(--t1i)" stroke-opacity=".45" stroke-width="4" stroke-linecap="round"/>' +
    c.pile(150, 114, 104, 108, N),
  hood: (N, c) =>
    '<path d="M76 142q74 -96 148 0" stroke="var(--t3i)" stroke-opacity=".45" stroke-width="6" fill="none"/><path d="M64 142h172l-18 66h-136z" fill="var(--t3)"/><path d="M74 160h152M78 178h144M82 196h136" stroke="var(--t3i)" stroke-opacity=".35" stroke-width="2"/><path d="M64 142h172" stroke="var(--t3i)" stroke-opacity=".5" stroke-width="4" stroke-linecap="round"/>' +
    c.pile(150, 132, 90, 122, N),
  dragon: (N, c) =>
    '<path d="M22 210Q150 -36 278 210Z" fill="var(--t2)"/><ellipse cx="150" cy="208" rx="132" ry="16" fill="var(--t2i)" opacity=".18"/>' +
    c.pile(150, 196, 114, 112, N),
  axo: (N, c) =>
    '<path d="M40 218Q150 168 260 218Z" fill="var(--t3)"/><g stroke="var(--t2i)" stroke-width="7" fill="none" stroke-linecap="round" opacity=".3"><path d="M150 212V128M150 168L120 138M150 152L182 120M120 138L106 108M182 120L196 94"/></g>' +
    c.pile(150, 200, 116, 150, N, 12),
  frog: (N, c) =>
    '<ellipse cx="150" cy="134" rx="140" ry="82" fill="var(--t4)"/><ellipse cx="150" cy="134" rx="140" ry="82" fill="none" stroke="var(--t4i)" stroke-opacity=".25" stroke-width="3"/>' +
    c.scatter(150, 134, 122, 66, N, 17),
  alien: (N, c) => {
    const R = [
        [46, 26],
        [76, 42],
        [106, 58],
        [136, 74],
      ] as const,
      pts: Spot[] = [];
    const out =
      '<circle cx="150" cy="115" r="16" fill="var(--t4)" stroke="var(--t4i)" stroke-opacity=".4"/>' +
      R.map(([rx, ry]) => `<ellipse cx="150" cy="115" rx="${rx}" ry="${ry}" fill="none" stroke="var(--ink3)" stroke-opacity=".35"/>`).join(
        '',
      );
    R.forEach(([rx, ry], r) => {
      const per = Math.floor((Math.PI * (rx + ry)) / 14);
      for (let j = 0; j < per; j++) {
        const a = ((j + r * 0.37) / per) * 6.283;
        pts.push([+(150 + Math.cos(a) * rx).toFixed(1), +(115 + Math.sin(a) * ry).toFixed(1)]);
      }
    });
    return out + c.place(c.shuffle(pts), N, 0);
  },
  eagle: (N, c) => {
    let out = `<circle cx="150" cy="115" r="106" fill="var(--t1)"/>${[35, 70].map(r => `<circle cx="150" cy="115" r="${r}" fill="none" stroke="var(--t1i)" stroke-opacity=".18"/>`).join('')}<path d="M44 115 H256 M150 9 V221" stroke="var(--t1i)" stroke-opacity=".18"/>`;
    const pts = c.shuffle(c.grid((x, y) => (x - 150) ** 2 + (y - 115) ** 2 <= 96 * 96, 150, 19, 211, 96, 12)).slice(0, N);
    const nw = pts.filter((_, i) => c.isNew(i)).sort((a, b) => a[0] - b[0]);
    if (nw.length > 1)
      out += `<path d="M${nw.map(p => p.join(' ')).join(' L')}" fill="none" stroke="var(--t2i)" stroke-opacity=".5" stroke-width="1.2"/>`;
    return out + pts.map(([x, y], i) => c.item(x, y, 0, c.isNew(i) ? 'var(--t2i)' : 'var(--t1i)', c.isNew(i) ? 0.95 : 0.45, i)).join('');
  },
  wolf: (N, c) => {
    const TR: readonly (readonly [Spot, Spot, Spot])[] = [
      [
        [20, 212],
        [110, 70],
        [196, 212],
      ],
      [
        [110, 212],
        [196, 34],
        [284, 212],
      ],
      [
        [64, 212],
        [150, 120],
        [236, 212],
      ],
    ];
    const inT = ([A, B, C]: readonly [Spot, Spot, Spot], x: number, y: number): boolean => {
      const d = (p: Spot, q: Spot, r: Spot): number => (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1]),
        P: Spot = [x, y],
        s1 = d(P, A, B),
        s2 = d(P, B, C),
        s3 = d(P, C, A);
      return !((s1 < 0 || s2 < 0 || s3 < 0) && (s1 > 0 || s2 > 0 || s3 > 0));
    };
    const out =
      TR.map(
        (t, k) =>
          `<path d="M${t.map(p => p.join(' ')).join(' L')}Z" fill="${['var(--t1)', 'var(--t4)', 'var(--t1)'][k]!}" opacity="${[0.8, 1, 0.9][k]!}"/>`,
      ).join('') +
      '<path d="M196 34 L212 62 L202 58 L196 66 L188 58 L180 62Z M110 70 L124 94 L114 90 L106 96 L98 92Z" fill="var(--paper)"/>';
    return (
      out +
      c.place(
        c.shuffle(
          c.grid(
            (x, y) => y < 204 && TR.some(t => inT(t, x - 3, y - 7) && inT(t, x - 3, y + 7) && inT(t, x + 6, y - 3)),
            150,
            40,
            204,
            130,
            14,
          ),
        ),
        N,
        0,
      )
    );
  },
  heron: (N, c) => {
    let out = '<ellipse cx="150" cy="206" rx="136" ry="16" fill="var(--t1)"/>';
    const xs = c.shuffle(Array.from({ length: 31 }, (_, k) => 30 + k * 8));
    for (let i = 0; i < Math.min(N, xs.length); i++) {
      const x = xs[i]!,
        top = +(70 + c.rnd() * 110).toFixed(1),
        lean = +((c.rnd() - 0.5) * 3).toFixed(1);
      out += `<g opacity="${c.op(i)}"><path d="M${x} 204 Q${x} ${(204 + top) / 2} ${x + lean} ${top}" stroke="var(--ink3)" stroke-width="1.1" fill="none"/><rect x="${x + lean - 2}" y="${top - 8}" width="4" height="9" rx="2" fill="${c.col(i)}"/></g>`;
    }
    return out;
  },
  _: (N, c) =>
    '<rect x="140" y="140" width="20" height="80" rx="8" fill="var(--deco2)" stroke="var(--t2i)" stroke-width="1" opacity=".9"/><ellipse cx="150" cy="105" rx="122" ry="84" fill="var(--t1)"/>' +
    c.scatter(150, 105, 110, 72, N, 15) +
    '<ellipse cx="150" cy="222" rx="70" ry="6" fill="var(--line)"/>',
  // a leather-bound book per chapter, standing on the shelves of his bookcase
  litM: (N, c) => {
    const [pts, sc, ys] = shelves(52, 248, 22, 206, 11.6, 16.4, 8, N);
    return (
      '<rect x="40" y="12" width="220" height="204" rx="4" fill="var(--t2)"/><rect x="40" y="12" width="220" height="204" rx="4" fill="none" stroke="var(--t2i)" stroke-opacity=".35" stroke-width="3"/>' +
      ys.map(y => `<rect x="44" y="${y}" width="212" height="4" fill="var(--t2i)" opacity=".35"/>`).join('') +
      c.place(pts, N, 0, sc)
    );
  },
  // a quill per chapter, fanned out around her inkwell
  litF: (N, c) => {
    const [pts, sc] = fit(sc => {
      const out: [number, number, number][] = [];
      for (let k = 0; ; k++) {
        const r = 40 + (k + 0.5) * 25 * sc;
        if (r + 12 * sc > 140) break;
        const per = Math.floor((Math.PI * r * 1.15 * 0.86) / (10 * sc)),
          ring: [number, number, number][] = [];
        for (let j = 0; j < per; j++) {
          const t = Math.PI * (-0.07 - (0.86 * (j + 0.5)) / per);
          ring.push([150 + Math.cos(t) * r, 204 + Math.sin(t) * r * 1.3, Math.atan2(Math.sin(t) * 1.3, Math.cos(t))]);
        }
        ring.sort((p, q) => Math.abs(p[2] + Math.PI / 2) - Math.abs(q[2] + Math.PI / 2));
        out.push(...ring);
      }
      return out;
    }, N);
    const q = pts
      .slice(0, N)
      .map(([x, y, a], i) => {
        const g = c.item(+x.toFixed(1), +y.toFixed(1), Math.round((a * 180) / Math.PI) + 52, c.col(i), c.op(i), i);
        return sc === 1
          ? g
          : `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${sc}) translate(${(-x).toFixed(1)} ${(-y).toFixed(1)})">${g}</g>`;
      })
      .join('');
    return (
      q +
      '<ellipse cx="150" cy="218" rx="64" ry="6" fill="var(--line)"/><path d="M124 216Q120 192 134 186H166Q180 192 176 216Z" fill="var(--ink2)" opacity=".8"/><rect x="139" y="176" width="22" height="11" rx="2" fill="var(--ink2)"/><ellipse cx="150" cy="177" rx="11" ry="2.6" fill="var(--ink)"/><path d="M131 200Q150 194 169 200" stroke="var(--paper)" stroke-opacity=".3" stroke-width="2" fill="none"/>'
    );
  },
  // a microchip per chapter, on his motherboard (the first ones in the middle)
  techM: (N, c) => {
    const [pts, sc] = fit(sc => {
      const d = 20 * sc,
        out: Spot[] = [];
      for (let y = 36; y <= 196; y += d) for (let x = 34; x <= 266; x += d) out.push([x, y]);
      const mx = out.reduce((s, p) => s + p[0], 0) / out.length,
        my = out.reduce((s, p) => s + p[1], 0) / out.length;
      return out
        .map(([x, y]): Spot => [+(x - mx + 150).toFixed(1), +(y - my + 115).toFixed(1)])
        .sort((p, q) => Math.hypot(p[0] - 150, (p[1] - 115) * 1.4) - Math.hypot(q[0] - 150, (q[1] - 115) * 1.4) || p[0] - q[0]);
    }, N);
    return (
      '<rect x="16" y="16" width="268" height="198" rx="10" fill="var(--t1)"/><g stroke="var(--t1i)" stroke-opacity=".22" stroke-width="2" fill="none"><path d="M16 50H60V24M284 90H244V206M100 214V196H200M16 170H46V208M190 16V30H250"/></g>' +
      '<g fill="var(--t1i)" opacity=".25"><circle cx="28" cy="28" r="4"/><circle cx="272" cy="28" r="4"/><circle cx="28" cy="202" r="4"/><circle cx="272" cy="202" r="4"/></g>' +
      c.place(pts, N, 0, sc)
    );
  },
  // a rubber debugging duck per chapter, floating in her bathtub
  techF: (N, c) => {
    const inTub = (x: number, y: number): boolean => y >= 108 && y <= 198 && Math.abs(x - 150) <= 116 - Math.max(0, y - 164) * 1.1;
    const [pts, sc] = fit(sc => c.grid(inTub, 150, 108, 198, 124, 17 * sc), N);
    return (
      '<path d="M20 100H280Q280 214 196 214H104Q20 214 20 100Z" fill="var(--t4)"/><path d="M14 100H286" stroke="var(--t4i)" stroke-opacity=".45" stroke-width="7" stroke-linecap="round"/><path d="M70 214l-8 10M230 214l8 10" stroke="var(--t4i)" stroke-opacity=".45" stroke-width="5" stroke-linecap="round"/>' +
      '<g stroke="var(--paper)" stroke-opacity=".5" stroke-width="1.6" fill="none"><path d="M40 122q10 -4 20 0t20 0M200 150q10 -4 20 0t20 0M90 178q10 -4 20 0t20 0"/></g>' +
      c.place(c.shuffle(pts.slice(0, Math.max(N, Math.min(pts.length, N + 6)))), N, 0, sc)
    );
  },
  // an atom per chapter, on the orbits around his desk and blackboard
  physM: (N, c) => {
    const [pts, sc, rs] = orbits(150, 115, 50, 33, 22, 17.5, 146, 112, 17, N, c.rnd);
    return (
      rs
        .map(
          ([rx, ry]) =>
            `<ellipse cx="150" cy="115" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="none" stroke="var(--ink3)" stroke-opacity=".3"/>`,
        )
        .join('') +
      '<rect x="124" y="93" width="52" height="30" rx="2" fill="var(--t1i)" opacity=".8"/><path d="M130 103h12M130 110h20M156 103l6 6M162 103l-6 6M131 117h30" stroke="var(--paper)" stroke-opacity=".75" stroke-width="1.3" stroke-linecap="round"/><rect x="116" y="126" width="68" height="5" rx="2" fill="var(--t2i)" opacity=".6"/><path d="M122 131v8M178 131v8" stroke="var(--t2i)" stroke-opacity=".6" stroke-width="3"/>' +
      c.place(pts, N, 0, sc)
    );
  },
  // a ringed planet per chapter, around her sun
  physF: (N, c) => {
    const [pts, sc, rs] = orbits(150, 115, 30, 20, 23, 16.5, 146, 112, 18.6, N, c.rnd);
    return (
      rs
        .map(
          ([rx, ry]) =>
            `<ellipse cx="150" cy="115" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="none" stroke="var(--ink3)" stroke-opacity=".3"/>`,
        )
        .join('') +
      '<circle cx="150" cy="115" r="17" fill="var(--t2)"/><circle cx="150" cy="115" r="17" fill="none" stroke="var(--t2i)" stroke-opacity=".45" stroke-width="2"/><circle cx="150" cy="115" r="21" fill="none" stroke="var(--t2i)" stroke-opacity=".18" stroke-width="3"/>' +
      c.place(pts, N, 0, sc)
    );
  },
  // a coloured flask per chapter, on the shelves of his lab bench
  bioM: (N, c) => {
    const [pts, sc, ys] = shelves(34, 266, 22, 198, 15, 16.6, 9, N);
    return (
      '<rect x="22" y="198" width="256" height="12" rx="2" fill="var(--t1i)" opacity=".55"/><path d="M34 210v12M266 210v12" stroke="var(--t1i)" stroke-opacity=".55" stroke-width="5"/>' +
      ys
        .slice(1)
        .map(y => `<path d="M30 ${y}H270" stroke="var(--ink3)" stroke-opacity=".45" stroke-width="2.4"/>`)
        .join('') +
      c.place(pts, N, 0, sc)
    );
  },
  // a molecule per chapter, in the compartments of her model kit
  bioF: (N, c) => {
    let cells: number[] = [];
    const [pts, sc] = fit(sc => {
      const w = 20 * sc,
        hh = 16 * sc,
        cols = Math.floor(244 / w),
        rows = Math.floor(160 / hh),
        x0 = 150 - (cols * w) / 2,
        y0 = 44 + (160 - rows * hh) / 2,
        out: Spot[] = [];
      cells = [x0, y0, w, hh, cols, rows];
      for (let r = 0; r < rows; r++)
        for (let k = 0; k < cols; k++) out.push([+(x0 + (k + 0.5) * w).toFixed(1), +(y0 + (r + 0.5) * hh).toFixed(1)]);
      return out;
    }, N);
    const [x0, y0, w, hh, cols, rows] = cells as [number, number, number, number, number, number];
    let out =
      '<path d="M30 40L44 16H256L270 40Z" fill="var(--t1)" opacity=".6"/><rect x="22" y="38" width="256" height="172" rx="8" fill="var(--t1)"/><g stroke="var(--t1i)" stroke-opacity=".2" stroke-width="1.2">';
    for (let k = 1; k < cols; k++) out += `<path d="M${(x0 + k * w).toFixed(1)} ${y0.toFixed(1)}V${(y0 + rows * hh).toFixed(1)}"/>`;
    for (let r = 1; r < rows; r++) out += `<path d="M${x0.toFixed(1)} ${(y0 + r * hh).toFixed(1)}H${(x0 + cols * w).toFixed(1)}"/>`;
    return out + '</g>' + c.place(pts, N, 0, sc);
  },
  // a postage stamp per chapter, in her album (the left page first)
  hydra: (N, c) => {
    let rows: [number, number, number][] = [];
    const [pts, sc] = fit(sc => {
      const w = 17 * sc,
        hh = 19 * sc,
        out: Spot[] = [];
      rows = [];
      for (const [a, b] of [
        [26, 146],
        [154, 274],
      ] as const) {
        const cols = Math.floor((b - a) / w),
          x0 = a + (b - a - cols * w) / 2;
        for (let y = 30; y + hh <= 210; y += hh + 1) {
          rows.push([a, b, y + hh]);
          for (let k = 0; k < cols; k++) out.push([+(x0 + (k + 0.5) * w).toFixed(1), +(y + hh / 2).toFixed(1)]);
        }
      }
      return out;
    }, N);
    return (
      '<path d="M150 26Q96 14 22 22V214Q96 206 150 218Q204 206 278 214V22Q204 14 150 26Z" fill="var(--t4)"/><path d="M150 26V218" stroke="var(--t4i)" stroke-opacity=".35" stroke-width="2"/>' +
      rows.map(([a, b, y]) => `<path d="M${a} ${(y + 1).toFixed(1)}H${b}" stroke="var(--t4i)" stroke-opacity=".18"/>`).join('') +
      c.place(pts, N, 0, sc)
    );
  },
};
const CAP: Readonly<Record<string, number>> = {
  ...{ owl: 80, knight: 64, piglet: 80, candy: 70, _: 140 },
  ...{ robot: 70, prism: 96 },
  ...{ puss: 64, jack: 28, heron: 31, _: 90 },
  ...{ litM: 100, litF: 100, techM: 100, techF: 72, physM: 100, physF: 90, bioM: 100, bioF: 100, hydra: 100 },
};

const item = (m: string, x: number, y: number, rot: number, fill: string, op: number, k?: number): string =>
  pick(ITEMS, m)(x, y, rot, fill, op, k);

/** the collection picture: N items (capped), NEW of them from this week */
export function collection(m: string, N = 0, NEW = 0): string {
  let seed = 11;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cap = (CAP[m] || CAP['_']) as number;
  N = Math.max(0, Math.min(N, cap));
  NEW = Math.min(NEW, N);
  const isNew = (i: number): boolean => i >= N - NEW;
  const col = (i: number): string => (isNew(i) ? 'var(--t2i)' : ['var(--t1i)', 'var(--t4i)', 'var(--t3i)'][i % 3]!);
  const op = (i: number): number => (isNew(i) ? 1 : 0.7);
  const it: ItemDraw = (x, y, rot, f, o, k) => item(m, x, y, rot, f, o, k);
  const shuffle = <T>(a: T[]): T[] => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    return a;
  };
  // the spots of a honeycomb of spacing d (centred on cx, rows from y1 up to y0) that lie inside the shape: items on them never overlap
  const grid = (inside: (x: number, y: number) => boolean, cx: number, y0: number, y1: number, half: number, d: number): Spot[] => {
    const out: Spot[] = [],
      hh = (d * Math.sqrt(3)) / 2,
      K = Math.ceil(half / d) + 1;
    for (let y = y1, r = 0; y >= y0 - 0.01; y -= hh, r++)
      for (let k = -K; k <= K; k++) {
        const x = cx + (k + (r % 2) / 2) * d;
        if (inside(x, y)) out.push([+x.toFixed(1), +y.toFixed(1)]);
      }
    return out;
  };
  const place = (pts: readonly Spot[], n: number, jit = 0, sc = 1): string =>
    pts
      .slice(0, n)
      .map(([x, y], i) => {
        x = +(x + (rnd() - 0.5) * 2 * jit).toFixed(1);
        y = +(y + (rnd() - 0.5) * 2 * jit).toFixed(1);
        const g = it(x, y, Math.round(rnd() * 180), m === 'hedge' ? (isNew(i) ? 'var(--t2i)' : 'var(--t1i)') : col(i), op(i), i);
        return sc === 1 ? g : `<g transform="translate(${x} ${y}) scale(${sc}) translate(${-x} ${-y})">${g}</g>`;
      })
      .join('');
  const inEll =
    (cx: number, cy: number, rx: number, ry: number) =>
    (x: number, y: number): boolean =>
      ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  // few items are drawn bigger: the largest scale (up to 1.8×) whose honeycomb still has room for them (scattered ones: for twice as many)
  const sized = (spots: (sc: number) => Spot[], n: number, room: number): [Spot[], number] => {
    for (const sc of [1.8, 1.6, 1.4, 1.2]) {
      const pts = spots(sc);
      if (pts.length >= n * room) return [pts, sc];
    }
    return [spots(1), 1];
  };
  // a pile on the line y = base: the bottom row first, from the middle outwards, then upwards (a mound)
  const pile = (cx: number, base: number, rx: number, ry: number, n: number, d = 16): string => {
    const [pts, sc] = sized(
      sc => grid(inEll(cx, base - 7.5 * (sc - 1), rx, ry), cx, base - 7.5 * (sc - 1) - ry, base - 7.5 * (sc - 1), rx, d * sc),
      n,
      1,
    );
    const b = base - 7.5 * (sc - 1);
    return place(
      pts.sort((p, q) => Math.hypot((p[0] - cx) / rx, (p[1] - b) / ry) - Math.hypot((q[0] - cx) / rx, (q[1] - b) / ry) || p[0] - q[0]),
      n,
      Math.max(0, (d - 15) / 2) * sc,
      sc,
    );
  };
  const scatter = (cx: number, cy: number, rx: number, ry: number, n: number, d = 15): string => {
    const [pts, sc] = sized(sc => grid(inEll(cx, cy, rx - 7 * (sc - 1), ry - 7 * (sc - 1)), cx, cy - ry, cy + ry, rx, d * sc), n, 2);
    return place(shuffle(pts), n, Math.max(0, (d - 14) / 2) * sc, sc);
  };
  const ctx: CollCtx = { rnd, dome: scatter, pile, scatter, grid, shuffle, place, item: it, col, op, isNew, cap };
  return pick(DRAWN, m)(N, ctx);
}
/* i18n-ignore-end */
