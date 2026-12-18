/* noema-lite — the pack check: its exercise types and blocks are the contract's, the contract is checked first, and what a
   contract cannot say (ids, sections, pictures, the quantity rules, the languages) is checked after it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBalance } from './balance.ts';
import { checkExercise } from './exercise.ts';
import { checkGame, checkKits, checkModels, engineKinds, engineSpread, engineUses, gameUses } from './activities/registry.ts';
import { sha256Hex } from '../../../kernel/bytes.ts';
import { BLOCKS, checkPack, TYPES } from './pack.ts';
import { QUALITY } from './rules.ts';
import { ruleGate } from './switches.ts';

// the rules as they work when they are on (switches.ts RULE_SWITCHES; paused for now at the owner's request: switches.test.ts)
ruleGate.glossary = true;
ruleGate.minigames = true;
import { DIFFICULTY_MIX } from '../../../contracts/rules/levels.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const chapterSchema = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/contracts/schemas/noema.chapter.v1.schema.json'), 'utf8')) as {
  $defs: { exerciseType: { enum: string[] }; block: { properties: { t: { enum: string[] } } } };
};
const noActivities = () => ({ errors: [], warnings: [] });

test("the exercise types and blocks are the contract's", () => {
  assert.deepEqual([...TYPES].sort(), [...chapterSchema.$defs.exerciseType.enum].sort());
  assert.deepEqual([...BLOCKS].sort(), [...chapterSchema.$defs.block.properties.t.enum].sort());
  assert.deepEqual([...TYPES].sort(), [...QUALITY.vocab.types].sort(), 'the quality vocabulary knows every type');
});

test('checkExercise: the contract first, then what it cannot say', () => {
  assert.deepEqual(checkExercise({ id: 'ch01-e001', type: 'tf', section: 'ch01-s01', q: 'Q?', answer: 'yes' }, {}), [
    'ch01-e001: answer: must be true or false',
  ]);
  const mcq = { id: 'ch01-e002', type: 'mcq', section: 'ch01-s01', q: 'Q?', options: ['a', 'b'], answer: 3, explain: 'x' };
  assert.deepEqual(checkExercise(mcq, {}), ['ch01-e002: "answer" must be the index of an option']);
  const tree = {
    id: 'ch01-e003',
    type: 'tree',
    section: 'ch01-s01',
    q: 'Q?',
    start: 'a',
    nodes: {
      a: {
        q: 'A?',
        options: [
          { text: 'go', ok: true, fb: 'f', to: 'b' },
          { text: 'stop', ok: false, fb: 'no' },
        ],
      },
      b: {
        q: 'B?',
        options: [
          { text: 'back', ok: true, fb: 'f', to: 'a' },
          { text: 'stop', ok: false, fb: 'no' },
        ],
      },
    },
  };
  assert.ok(checkExercise(tree, {}).includes('ch01-e003: the right path of the tree loops or leads nowhere'));
});

test("checkExercise: a cloze's anyOrder groups name blanks of its text, each once", () => {
  const z = { id: 'ch01-e004', type: 'cloze', section: 'ch01-s01', q: 'Fill', text: '[[a]] + [[b]] + [[c]]', explain: 'x' };
  assert.deepEqual(checkExercise({ ...z, anyOrder: [[0, 1, 2]] }, {}), []);
  assert.deepEqual(checkExercise({ ...z, anyOrder: [[0, 1], [2]] }, {}).length > 0, true);
  assert.ok(checkExercise({ ...z, anyOrder: [[0, 3]] }, {}).some(m => m.includes('no blank 3')));
  assert.ok(
    checkExercise(
      {
        ...z,
        anyOrder: [
          [0, 1],
          [1, 2],
        ],
      },
      {},
    ).some(m => m.includes('more than one group')),
  );
  assert.ok(checkExercise({ ...z, anyOrder: 'all' }, {}).length > 0);
});

test('DIFFICULTY_MIX is the quality rule mix.difficulty', () => {
  const mix = QUALITY.checks.find(c => c.id === 'mix.difficulty');
  assert.deepEqual({ target: mix?.target, tol: mix?.tol }, { target: DIFFICULTY_MIX.target, tol: DIFFICULTY_MIX.tol });
});

test('checkPack: ids, sections and pictures; balance errors only when the pack asks for them', () => {
  const ex = (i: number, extra: object = {}) => ({
    id: `ch01-e${String(i).padStart(3, '0')}`,
    type: 'tf',
    section: 'ch01-s01',
    difficulty: 1,
    q: 'Q?',
    answer: true,
    explain: 'x',
    ...extra,
  });
  const pack = (authoring?: object) => ({
    format: 'noema-pack',
    subject: { id: 'demo-x', title: 'Demo', ...(authoring ? { authoring } : {}) },
    chapters: [
      {
        id: 'ch01',
        sections: [{ id: 'ch01-s01', title: 'S', blocks: [{ t: 'figure', media: 'nope' }] }],
        exercises: [ex(1), ex(1), ex(2, { section: 'ch09-s01' })],
      },
    ],
    media: {},
  });
  const r = checkPack(pack(), 'demo-y', {}, noActivities);
  assert.ok(r.errors.includes('subject.id is "demo-x" but you uploaded it as "demo-y"'));
  assert.ok(r.errors.includes('duplicate exercise ch01-e001'));
  assert.ok(r.errors.includes('ch01-e002: section ch09-s01 not found in its chapter'));
  assert.ok(r.errors.includes('ch01-s01: figure media "nope" not in pack.media'));
  assert.ok(
    !r.errors.some(e => e.includes('[balance')) && r.warnings.some(w => w.includes('[balance.type] mcq')),
    'no authoring.minPerKind: warnings',
  );
  assert.ok(
    checkPack(pack({ minPerKind: 3 }), null, {}, noActivities).errors.some(e => e.includes('[balance.type] mcq')),
    'minPerKind 3: errors',
  );
  assert.ok(!checkPack(pack({ minPerKind: 0 }), null, {}, noActivities).warnings.some(e => e.includes('[balance')), 'minPerKind 0: off');
  assert.deepEqual(r.counts, { chapters: 1, sections: 1, exercises: 3, visual: 0, media: 0 });
  assert.deepEqual(checkPack([], null, {}, noActivities).errors, ['not a JSON object']);
});

test('checkBalance: a missing exercise is named with its rule, value, have and need', () => {
  const ch = { id: 'ch01', sections: [], exercises: [1, 2].map(i => ({ id: `e${i}`, type: 'odd', difficulty: 1, tags: ['concept'] })) };
  const odd = checkBalance(ch, {}).find(i => i.value === 'odd');
  assert.deepEqual(odd && { rule: odd.rule, have: odd.have, need: odd.need }, { rule: 'balance.type', have: 2, need: 3 });
  assert.ok(checkBalance(ch, {}, { min: 2 }).every(i => i.value !== 'odd'));
  assert.ok(checkBalance(ch, { features: { code: true } }).some(i => i.value === 'spotbug'));
});

test('pack.engines: a heterogeneous mix of engines in every pack, counted per use', () => {
  const sim = (engine?: string) => ({ runtime: 'sim-spec@1', spec: engine ? { engine } : {} });
  const items: Record<string, unknown> = {
    f: sim(),
    o: sim('ode@1'),
    app: { runtime: 'html-app@1', engines: ['prob@1', 'graph@1'] },
    py: { runtime: 'py-module@1' },
    h5p: { runtime: 'h5p@1' },
    g: sim('geom@1'),
    t: sim('timeline@1'),
  };
  const pack = (used: string[], o: Record<string, unknown> = {}) => ({
    builtAt: '2026-11-22T00:00:00Z',
    subject: { id: 'x', authoring: { rules: 3, by: 'claude' } },
    activities: { items: Object.entries(items).map(([id, a]) => ({ id, ...(a as object) })) }, // a list, as make_pack.py writes it
    chapters: [
      {
        id: 'ch01',
        sections: [{ id: 'ch01-s01', blocks: used.slice(1).map(a => ({ t: 'interactive', activity: a })) }],
        exercises: used.length ? [{ id: 'ch01-e001', type: 'sim', section: 'ch01-s01', activity: used[0] }] : [],
      },
    ],
    ...o,
  });
  const issues = (p: unknown, req = false) => {
    const r = checkPack(p, null, { requireQuality: req }, noActivities);
    return { E: r.errors.filter(m => m.includes('[pack.engines]')), W: r.warnings.filter(m => m.includes('[pack.engines]')) };
  };
  // a mini-app on two engines is one use of each; the unused activities (g, t) do not count
  assert.deepEqual(engineUses(pack(['f', 'o', 'app', 'py', 'h5p'])), {
    'formula@1': 1,
    'ode@1': 1,
    'prob@1': 1,
    'graph@1': 1,
    'py-module@1': 1,
    'h5p@1': 1,
  });
  assert.deepEqual(engineKinds(pack(['f', 'o'])), ['formula@1', 'ode@1']);
  // an object keyed by id (what a runtime keeps) is counted the same
  assert.deepEqual(engineKinds({ ...pack(['f', 'o']), activities: { items } }), ['formula@1', 'ode@1']);
  // six kinds pass, but 5 is the floor, not the target: a warning asks for 8 or more
  const six = issues(pack(['f', 'o', 'app', 'py', 'h5p']));
  assert.equal(six.E.length, 0);
  assert.equal(six.W.length, 1);
  assert.match(six.W[0] ?? '', /6 kinds of engine .*5 is the floor, not the target — aim for 8 or more/);
  assert.deepEqual(issues(pack(['f', 'f', 'o', 'o', 'app', 'py', 'h5p', 'g', 't'])), { E: [], W: [] });
  // too few kinds
  const few = issues(pack(['f', 'o', 'h5p']));
  assert.equal(few.E.length, 1);
  assert.match(few.E[0] ?? '', /3 kinds of engine, at least 5 \(the floor; aim for 8 or more\)/);
  // five kinds, but one engine nearly everywhere and the other four as token uses: refused
  const one = issues(pack([...Array<string>(16).fill('o'), 'f', 'app', 'py']));
  assert.equal(one.E.length, 1);
  assert.match(one.E[0] ?? '', /ode@1 has 80 % of the uses, at most 35 %/);
  assert.match(one.E[0] ?? '', /spread over 1\.\d kinds in effect, at least 4/);
  assert.match(one.E[0] ?? '', /Read the full list of engines/);
  assert.deepEqual(engineSpread({ a: 1, b: 1, c: 1, d: 1, e: 1 }), { kinds: 5, total: 5, top: ['a', 0.2], effective: 5 });
  // older Claude-made packs and learner-made packs: a warning
  assert.equal(issues(pack(['f'], { builtAt: '2026-11-01T00:00:00Z' })).W.length, 1);
  assert.equal(issues(pack(['f'], { subject: { id: 'x', authoring: { rules: 3, by: 'learner' } } })).W.length, 1);
  // the connector: no builtAt counts as new, whoever made it
  assert.equal(issues(pack([], { builtAt: undefined, subject: { id: 'x', authoring: { rules: 3, by: 'learner' } } }), true).E.length, 1);
});

test('game kits and approved models of minigames (docs/INTERACTIVE_GAMEKIT.md)', () => {
  const kitHtml =
    '<canvas id="w"></canvas><script>const g=NoemaGame.create(document.getElementById("w"));const P=NoemaGame.physics(g);g.on("drag",()=>{});g.start()</script>';
  const item = (extra: Record<string, unknown> = {}) => ({
    runtime: 'html-app@1',
    capabilities: ['result'],
    strings: { en: { goal: 'Keep the beam level', idea: 'Mass times distance' } },
    html: kitHtml,
    kits: ['game', 'physics2d'],
    game: { goal: 'goal', teaches: 'idea', play: ['place', 'balance'], world: '2d', levels: 3 },
    ...extra,
  });
  // the kit's loop and input count as the game's; the kits the bundle uses are listed
  assert.deepEqual(checkGame(item()), []);
  assert.deepEqual(checkKits(item()), []);
  assert.match(checkKits(item({ kits: ['game'] })).join(' '), /uses the game kit "physics2d": list it in "kits"/);
  assert.match(checkKits(item({ kits: undefined })).join(' '), /uses the game kit "game"/);
  assert.match(checkKits(item({ kits: ['game', 'physics2d', 'unity'] })).join(' '), /"unity" is not a game kit/);
  assert.match(checkKits({ runtime: 'sim-spec@1', kits: ['game'] }).join(' '), /only a mini-app/);
  // without the kit, its loop is no loop: the bundle must animate and listen itself
  assert.match(checkGame(item({ kits: [] })).join(' '), /nothing in the world acts on its own/);
  // a 3d world on the kit three passes without its own getContext('webgl')
  const three =
    '<canvas id="w"></canvas><script>const W=NoemaGame.three(document.getElementById("w"));W.game.on("tap",()=>{});W.game.start()</script>';
  assert.deepEqual(
    checkGame(
      item({ html: three, kits: ['game', 'three'], game: { goal: 'goal', teaches: 'idea', play: ['build'], world: '3d', levels: 2 } }),
    ),
    [],
  );
  // a physics kit is a kind of engine of its own (rule pack.engines)
  const kinds = engineKinds({
    activities: { items: [{ id: 'a', ...item() }] },
    chapters: [{ id: 'ch01', sections: [{ id: 'ch01-s01', blocks: [{ t: 'interactive', activity: 'a' }] }] }],
  });
  assert.ok(JSON.stringify(kinds).includes('kit:physics2d'), JSON.stringify(kinds));

  // models: a .glb the learner approved in exactly this version
  const glb = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 12, 0, 0, 0]),
    b64 = Buffer.from(glb).toString('base64'),
    sum = sha256Hex(glb);
  const model = (m: Record<string, unknown> = {}) => ({
    glb: b64,
    sha256: sum,
    bytes: 12,
    version: 2,
    what: 'a pump',
    approved: { version: 2, sha256: sum, at: '2026-11-29T10:00:00Z', by: 'learner' },
    ...m,
  });
  const html3 = three + '<script>W.model("pump")</script>';
  assert.deepEqual(checkModels(item({ html: html3, models: { pump: model() } })), []);
  assert.match(
    checkModels(item({ html: html3, models: { pump: model({ approved: undefined }) } })).join(' '),
    /draft the learner has not approved/,
  );
  assert.match(
    checkModels(item({ html: html3, models: { pump: model({ approved: { version: 1, sha256: sum, at: 'x', by: 'learner' } }) } })).join(
      ' ',
    ),
    /version 2 is a draft/,
  );
  assert.match(checkModels(item({ html: html3, models: { pump: model({ sha256: 'f'.repeat(64) }) } })).join(' '), /sha256 does not match/);
  assert.match(
    checkModels(item({ html: html3, models: { pump: model({ glb: Buffer.from('not a glb!!!').toString('base64'), bytes: 12 }) } })).join(
      ' ',
    ),
    /not a binary glTF/,
  );
  assert.match(checkModels(item({ html: html3 })).join(' '), /loads the model "pump": list it in "models"/);
  assert.match(checkModels({ runtime: 'sim-spec@1', models: { pump: model() } }).join(' '), /only a mini-app/);
});

test('pack.games: educational minigames, not knob-and-plot explorers', () => {
  const html =
    '<canvas id="w"></canvas><script>const c=document.getElementById("w");c.addEventListener("pointerdown",()=>{});function f(){requestAnimationFrame(f)}f()</script>';
  const game = (extra: Record<string, unknown> = {}) => ({
    runtime: 'html-app@1',
    engines: ['ode@1'],
    capabilities: ['result'],
    strings: { en: { goal: 'Land the probe in orbit', idea: 'Orbits are falling sideways' } },
    html,
    game: { goal: 'goal', teaches: 'idea', play: ['aim', 'launch'], world: '2d', levels: 3 },
    ...extra,
  });
  assert.deepEqual(checkGame(game()), []);
  // what the learner does is play in the world, never a slider
  assert.match(
    checkGame(game({ game: { goal: 'goal', teaches: 'idea', play: ['slide'], world: '2d', levels: 3 } })).join(' '),
    /moving a slider is not play/,
  );
  // a goal that is not in the string tables, a world that is neither 2d nor 3d, no levels
  const bad = checkGame(game({ game: { goal: 'nope', teaches: 'idea', play: ['aim'], world: 'flat' } })).join(' | ');
  assert.match(bad, /game\.goal: the string nope is not in the string tables/);
  assert.match(bad, /game\.world must be 2d or 3d/);
  assert.match(bad, /game\.levels is a whole number 1–30/);
  // a bundle with no world, nothing that acts and no input is not a game; a 3d world needs WebGL; the score is reported
  const still = checkGame(game({ html: '<div></div>', capabilities: [] })).join(' | ');
  assert.match(still, /draws no world/);
  assert.match(still, /nothing in the world acts on its own/);
  assert.match(still, /does not answer the learner directly/);
  assert.match(still, /capabilities must include "result"/);
  assert.match(checkGame(game({ game: { goal: 'goal', teaches: 'idea', play: ['steer'], world: '3d', levels: 2 } })).join(' '), /WebGL/);
  // only a mini-app is a minigame
  assert.match(checkGame({ runtime: 'sim-spec@1', game: {} }).join(' '), /only a mini-app/);

  const items: Record<string, unknown> = {
    g: game(),
    h: game({ engines: undefined }),
    plot: { runtime: 'sim-spec@1', spec: {} },
  };
  const pack = (ch1: string[], ch2: string[] = [], o: Record<string, unknown> = {}) => ({
    builtAt: '2026-11-30T00:00:00Z',
    subject: { id: 'x', authoring: { rules: 3, by: 'claude' } },
    activities: { items: Object.entries(items).map(([id, a]) => ({ id, ...(a as object) })) },
    chapters: [ch1, ch2].map((u, i) => ({
      id: `ch0${String(i + 1)}`,
      sections: [{ id: `ch0${String(i + 1)}-s01`, blocks: u.map(a => ({ t: 'interactive', activity: a })) }],
      exercises: [],
    })),
    ...o,
  });
  const issues = (p: unknown) => {
    const r = checkPack(p, null, {}, noActivities);
    return { E: r.errors.filter(m => m.includes('[pack.games]')), W: r.warnings.filter(m => m.includes('[pack.games]')) };
  };
  assert.deepEqual(gameUses(pack(['g', 'plot'], ['g'])), {
    total: 3,
    games: 2,
    chapters: [
      { id: 'ch01', total: 2, games: 1 },
      { id: 'ch02', total: 1, games: 1 },
    ],
  });
  // a game in every chapter with an activity, explorers beside it: passes (no share of games to reach)
  assert.deepEqual(issues(pack(['g', 'plot', 'plot'], ['g'])).E, []);
  // a chapter with plots only: refused for a pack Claude built since the rule
  const plots = issues(pack(['g', 'plot'], ['plot']));
  assert.equal(plots.E.length, 1);
  assert.match(plots.E[0] ?? '', /no minigame in ch02 \(or say why none fits in its map\.noGame\)/);
  // older packs: a warning only (activities made before the rule keep working)
  assert.equal(issues(pack(['plot'], [], { builtAt: '2026-11-20T00:00:00Z' })).W.filter(m => m.includes('no minigame in ch01')).length, 1);
  // since 2026-12-16 every chapter needs a game (or a reason in map.noGame) and at least 2 activities
  const late = { builtAt: '2026-12-20T00:00:00Z' };
  const bareCh = issues(pack(['g', 'plot'], [], late)).E.join(' ');
  assert.match(bareCh, /no minigame in ch02/);
  assert.match(bareCh, /too few activities \(uses\/needed\): ch02 0\/2/);
  const why = pack(['g', 'plot'], ['plot', 'plot'], late);
  assert.match(issues(why).E.join(' '), /no minigame in ch02/);
  (why.chapters[1] as Record<string, unknown>).map = { noGame: 'a list of dates to remember: nothing here acts or moves' };
  assert.deepEqual(issues(why).E, []);
  // a game that lists no engine is warned: an engine should drive the world
  assert.match(issues(pack(['h'])).W.join(' '), /the minigame h lists no engine/);
});
