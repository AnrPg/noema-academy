#!/usr/bin/env node
/* The picture exercises of a chapter as the learner sees them before answering, for the visual blind solve (Q5d,
   references/steps/blind_solve.md, docs/VISUAL.md §5 rule 9):
     node visual_render.js SUBJECT_DIR OUT_DIR [chNN ...]
   → OUT_DIR/<exercise id>.png (the question, the picture with its masks on and each place to fill numbered in the order of
   the targets, the label chips or each place's own options) and OUT_DIR/index.json [{id, type, png, slots: {"1": region id,
   …}, masked: number of masks}]. Nothing of the key is drawn: no regions
   beyond the masks, no answer, no cue. Solve each picture from what it shows, THEN open the key and record the result in
   review/chNN.json "visual". Needs Playwright (Chromium). */
'use strict';
const fs = require('fs'),
  path = require('path');
const [sdir, out, ...only] = process.argv.slice(2);
if (!sdir || !out) {
  console.log('usage: node visual_render.js SUBJECT_DIR OUT_DIR [chNN ...]');
  process.exit(1);
}
let playwright;
try {
  playwright = require('playwright');
} catch {
  console.log('✗ Playwright is needed (npm i playwright)');
  process.exit(2);
}
const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const reg = JSON.parse(fs.readFileSync(path.join(sdir, 'media', 'media.json'), 'utf8'));
const media = Object.fromEntries((reg.items || []).map(it => [it.id, it]));
const chDir = path.join(sdir, 'chapters');
const chapters = fs
  .readdirSync(chDir)
  .filter(f => /^ch\d+\.json$/.test(f) && (!only.length || only.includes(f.replace('.json', ''))))
  .sort()
  .map(f => JSON.parse(fs.readFileSync(path.join(chDir, f), 'utf8')));

/** the same rules as src/features/content/domain/visual.ts: the answers, and what is covered while answering */
const answersOf = (e, regs) =>
  e.type === 'img_hotspot' || e.type === 'img_sequence' ? [e.answer ?? []].flat() : Array.isArray(e.targets) ? e.targets : regs.map(r => r.id);
function coveredOf(e, regs) {
  if (e.type === 'img_hotspot') return e.maskLabels ? regs.map(r => r.id) : [];
  if (e.type === 'img_sequence') return [];
  if (e.type === 'img_reveal') return regs.filter(r => !(e.start || []).includes(r.id)).map(r => r.id);
  return e.type === 'img_occlusion' || e.mask !== false ? answersOf(e, regs) : [];
}
/** the tiles of an img_reveal with a grid, as the learner's widget makes them (study/ui/exercise/picture/types.ts gridTiles) */
function gridTiles(e, W, H) {
  if (!e.grid) return null;
  const [c, rr] = e.grid,
    out = [];
  for (let j = 0; j < rr; j++) for (let i = 0; i < c; i++) out.push({ id: `t${j * c + i}`, shape: 'rect', x: (i * W) / c, y: (j * H) / rr, w: W / c, h: H / rr, rx: 0 });
  return out;
}
/** a mask over a covered part (2 picture units of padding, as in the app) */
function mask(r) {
  const fill = 'fill="#d9dce3" stroke="#8a90a0" stroke-width="2" stroke-dasharray="6 4"',
    p = 2;
  if (r.shape === 'circle') return `<circle cx="${r.cx}" cy="${r.cy}" r="${r.r + p}" ${fill}/>`;
  if (r.shape === 'poly') return `<polygon points="${r.points.map(q => q.join(',')).join(' ')}" ${fill}/>`;
  return `<rect x="${r.x - p}" y="${r.y - p}" width="${r.w + 2 * p}" height="${r.h + 2 * p}" rx="${r.rx ?? 6}" ${fill}/>`;
}
/** the numbered marker of an answer place, at its anchor (default: its centre) */
function marker(r, n) {
  let cx, cy;
  if (r.shape === 'circle') ((cx = r.cx), (cy = r.cy));
  else if (r.shape === 'poly') {
    cx = r.points.reduce((a, q) => a + q[0], 0) / r.points.length;
    cy = r.points.reduce((a, q) => a + q[1], 0) / r.points.length;
  } else ((cx = r.x + r.w / 2), (cy = r.y + r.h / 2));
  const [ax, ay] = r.anchor || [cx, cy];
  return `<circle cx="${ax}" cy="${ay}" r="15" fill="#b03a2e"/><text x="${ax}" y="${ay}" fill="#fff" font-size="16" font-weight="700" text-anchor="middle" dominant-baseline="central" font-family="sans-serif">${n}</text>`;
}
const WHAT = {
  img_drag: 'Drag each label onto its numbered place.',
  img_select: 'Pick the label of each numbered place.',
  img_label: 'Type the name of each numbered part.',
  img_occlusion: 'Recall what each numbered covered part is.',
  img_hotspot: 'Tap the place(s) on the picture.',
  img_sequence: 'Tap the parts in the right order.',
  img_reveal: 'Answer from the uncovered tiles.',
};

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await playwright.chromium.launch();
  const page = await browser.newPage({ viewport: { width: 860, height: 900 } });
  const index = [];
  for (const ch of chapters)
    for (const e of ch.exercises || []) {
      if (!String(e.type).startsWith('img_')) continue;
      const m = media[e.media];
      if (!m) {
        console.log(`✗ ${e.id}: media ${e.media} not in media.json`);
        continue;
      }
      const f = path.join(sdir, 'media', m.file);
      const ext = path.extname(f).toLowerCase();
      const data = `data:${MIME[ext] || 'image/png'};base64,${fs.readFileSync(f).toString('base64')}`;
      const size = m.w && m.h ? [m.w, m.h] : await page.evaluate(
        src => new Promise(ok => { const i = new Image(); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.onerror = () => ok([800, 600]); i.src = src; }),
        data,
      );
      const [W, H] = size;
      const regs = (e.type === 'img_reveal' && gridTiles(e, W, H)) || (Array.isArray(e.regions) ? e.regions : m.regions || []);
      const byId = Object.fromEntries(regs.map(r => [r.id, r]));
      const cov = new Set(coveredOf(e, regs));
      // the places to fill are numbered in the order of the exercise's targets, masked or not (mask: false)
      const fill = ['img_drag', 'img_label', 'img_select', 'img_occlusion'].includes(e.type) ? answersOf(e, regs).filter(id => byId[id]) : [];
      const slots = {};
      fill.forEach((id, k) => (slots[String(k + 1)] = id));
      const masks = regs.filter(r => cov.has(r.id)).map(mask).join('') + fill.map((id, k) => marker(byId[id], k + 1)).join('');
      // what the learner picks from: the shared bank (drag, select), each place's own options (select), the options (reveal)
      const bank = [...fill.map(id => byId[id].label).filter(Boolean), ...(e.distractors || [])].sort((a, b) => a.localeCompare(b));
      const chip = c => `<span style="border:1px solid #ccc;border-radius:16px;padding:4px 12px">${esc(c)}</span>`;
      const row = cs => `<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">${cs.map(chip).join('')}</div>`;
      let picks = '';
      if (e.type === 'img_drag') picks = row(bank);
      if (e.type === 'img_select')
        picks = fill.map((id, k) => `<div style="margin-top:8px"><b>${k + 1}</b> ${row(byId[id].options || bank)}</div>`).join('');
      if (e.type === 'img_reveal') picks = row(e.options || []);
      const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;font:16px system-ui,sans-serif;background:#fff">
<div id="card" style="padding:18px;width:820px">
<div style="color:#666;font-size:13px">${esc(e.id)} · ${esc(e.type)} — ${esc(WHAT[e.type] || '')}</div>
<div style="font-size:18px;font-weight:600;margin:8px 0 12px">${esc(e.q)}</div>
<div style="position:relative;width:100%"><img src="${data}" style="width:100%;display:block">
<svg viewBox="0 0 ${W} ${H}" style="position:absolute;inset:0;width:100%;height:100%">${masks}</svg></div>
${picks}
</div></body>`;
      await page.setContent(html, { waitUntil: 'load' });
      const png = path.join(out, `${e.id}.png`);
      await page.locator('#card').screenshot({ path: png });
      index.push({ id: e.id, type: e.type, png: path.basename(png), slots, masked: cov.size });
      console.log(`✓ ${e.id} → ${path.basename(png)}`);
    }
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index, null, 1));
  await browser.close();
  console.log(`${index.length} picture exercise(s) rendered in ${out}. Look at each one and solve it from the picture alone, then record review/chNN.json "visual".`);
})();
