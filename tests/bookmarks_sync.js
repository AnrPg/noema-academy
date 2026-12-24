/* 🔖 🎬 Bookmarks and the media a learner adds, synced as one row per entry (cloud/supabase.sql §17c, engine/cloud.js entry
   tables, docs/BOOKMARKS.md §4, docs/MULTIMEDIA.md §6) — two devices of one account against the mock Supabase.
   Usage: node tests/bookmarks_sync.js <prepared-repo-dir> (with its website built: tests/run_e2e.sh) */
const { chromium } = require(process.env.PW || 'playwright');
const path = require('path');
const { start } = require('./mock_supabase');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 10000) => { const end = Date.now() + ms; for (;;) { const v = await f().catch(() => null); if (v || Date.now() > end) return v; await wait(150); } };

(async () => {
  const PORT = 54341;
  const cfg = `window.NOEMA_CONFIG = { appName: 'noema-academy', supabaseUrl: 'http://localhost:${PORT}', supabaseKey: 'sb_publishable_test', autoBackupMinutes: 0, askSubjectOnStart: true, onboarding: false, shell: false };`;
  const srv = await start({ port: PORT, staticDir: path.join(ROOT, 'dist', 'site'), configOverride: cfg });   // the website (tools/build.py site), as tests/e2e.js
  const browser = await chromium.launch();
  const E = [];
  // one device at a time (NoemaCore.sync.lease): the other one saves nothing until "Use here", as in tests/e2e.js
  const useHere = async p => { if (await p.evaluate(() => NoemaCore.sync.lease.state === 'mine')) return; const b = await until(() => p.$('.noema-inuse button:has-text("Use here")'), 8000); if (b) { await b.click(); await wait(1200); } };
  const device = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
    p.on('pageerror', e => E.push('PAGEERROR ' + e.message));
    await p.goto(`http://localhost:${PORT}/`); await wait(900);
    await p.click('text=Sign in / create a cloud account'); await wait(300);
    return p;
  };
  try {
    const A = await device();
    await A.click('text=No account yet? Create one'); await wait(200);
    await A.fill('input[placeholder="Display name"]', 'Two Devices'); await A.fill('input[type=email]', 'two@example.com'); await A.fill('input[type=password]', 'secret123');
    await A.click('button:has-text("Create account")');
    await until(() => A.$$eval('.noema-chip', c => c.length >= 2));
    await A.click('.noema-chip:has-text("Databricks")'); await wait(1500);
    const uid = Object.keys(srv.state.users)[0];

    // a bookmark made in the study page → its own row, not a key/value row
    await A.evaluate(() => { location.hash = '#/s/ch01-s01'; }); await until(() => A.$('study-bm .bmbtn'));
    await A.click('study-bm .bmbtn'); await wait(400); await A.keyboard.press('Escape');
    await A.evaluate(() => NoemaCloud.push(Noema.account.id));
    const rows1 = srv.bookmarks(uid);
    ok(Object.values(rows1).length === 1 && Object.values(rows1)[0].kind === 'section' && !(srv.state.kv[uid] || {})['a:bookmarks'], 'a bookmark kept in a section is one row of noema_bookmarks; no a:bookmarks key/value row');
    const b1 = Object.keys(rows1)[0];

    // a second one, and a change of the first: only those rows change
    const T0 = Date.now(), t = n => new Date(T0 + n * 1000).toISOString();   // one clock for every stamp of the test
    await A.evaluate(({ b1, at, at2 }) => {
      const k = Noema.kv.accountKey('bookmarks'), st = JSON.parse(Noema.kv.get(k));
      st[b1] = { ...st[b1], note: 'first note', upd: at };
      st.bx = { id: 'bx', kind: 'chapter', sj: 'databricks', h: '#/ch/ch01', title: 'Chapter 1', key: 'chapter:ch01', at: at2, upd: at2 };
      Noema.kv.set(k, JSON.stringify(st));
      return NoemaCloud.push(Noema.account.id);
    }, { b1, at: t(1), at2: t(2) });
    ok(srv.bookmarks(uid)[b1]?.note === 'first note' && srv.bookmarks(uid).bx?.title === 'Chapter 1', 'a change of one bookmark and a new one: each sent as its own row');

    // the media a learner adds: one row per subject × item
    await A.evaluate(at => { Noema.kv.set(Noema.kv.accountKey('usermedia:databricks'), JSON.stringify({ m1: { id: 'm1', kind: 'youtube', title: 'A video', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', yt: 'dQw4w9WgXcQ', display: 'frame', at: { sec: 'ch01-s01' }, added: at, upd: at } })); return NoemaCloud.push(Noema.account.id); }, t(3));
    ok(srv.usermedia(uid, 'databricks').m1?.yt === 'dQw4w9WgXcQ' && !(srv.state.kv[uid] || {})['a:usermedia:databricks'], 'a video a learner adds is one row of noema_user_media (subject × item)');

    // a second device signs in: it gets them from the rows
    const B = await device();
    await B.fill('input[type=email]', 'two@example.com'); await B.fill('input[type=password]', 'secret123'); await B.click('button:has-text("Sign in")'); await wait(1500);
    await useHere(B);
    await B.evaluate(() => NoemaCloud.pull(Noema.account.id));
    const onB = await B.evaluate(() => [JSON.parse(Noema.kv.get(Noema.kv.accountKey('bookmarks')) || '{}'), JSON.parse(Noema.kv.get(Noema.kv.accountKey('usermedia:databricks')) || '{}')]);
    ok(onB[0][b1]?.note === 'first note' && onB[0].bx && onB[1].m1, 'the other device has both bookmarks and the video after a pull');

    // B removes one (a stamped tombstone); A, offline, changes it with an older stamp: the removal stands
    await B.evaluate(({ at }) => { const k = Noema.kv.accountKey('bookmarks'), st = JSON.parse(Noema.kv.get(k)); st.bx = { id: 'bx', del: true, upd: at }; Noema.kv.set(k, JSON.stringify(st)); return NoemaCloud.push(Noema.account.id); }, { at: t(10) });
    await useHere(A);
    await A.evaluate(({ at }) => { const k = Noema.kv.accountKey('bookmarks'), st = JSON.parse(Noema.kv.get(k)); st.bx = { ...st.bx, note: 'stale', upd: at }; Noema.kv.set(k, JSON.stringify(st)); return NoemaCloud.push(Noema.account.id); }, { at: t(5) });
    ok(srv.bookmarks(uid).bx?.del === true, 'a removal on one device is a tombstone row; an older change from the other device does not bring it back');
    await A.evaluate(() => NoemaCloud.pull(Noema.account.id));
    ok(await A.evaluate(() => JSON.parse(Noema.kv.get(Noema.kv.accountKey('bookmarks'))).bx?.del === true), 'the first device takes the removal in at its next pull');

    // B edits the first one later; A pulls it
    await useHere(B);
    await B.evaluate(({ b1, at }) => { const k = Noema.kv.accountKey('bookmarks'), st = JSON.parse(Noema.kv.get(k)); st[b1] = { ...st[b1], note: 'from B', upd: at }; Noema.kv.set(k, JSON.stringify(st)); return NoemaCloud.push(Noema.account.id); }, { b1, at: t(20) });
    await useHere(A);
    await A.evaluate(() => NoemaCloud.pull(Noema.account.id));
    ok(await A.evaluate(b => JSON.parse(Noema.kv.get(Noema.kv.accountKey('bookmarks')))[b].note, b1) === 'from B', 'a later change on the other device arrives');
    // a device that has not yet moved to the tables (its first pull of noema_bookmarks) with a copy newer than the row: the copy wins
    await A.evaluate(({ b1, at }) => {
      const acc = Noema.account.id, key = 'noema1:' + acc + ':a:bookmarks', st = JSON.parse(NoemaCore.storage.kv.get(key));
      st[b1] = { ...st[b1], note: 'offline, newer', upd: at };
      NoemaCore.storage.kv.set(key, JSON.stringify(st));   // as an older version of the app left it, nothing queued
      const rk = 'noema1:' + acc + ':meta:rowsync', rs = JSON.parse(NoemaCore.storage.kv.get(rk) || '{}');
      delete (rs.tables || {}).bookmarks; NoemaCore.storage.kv.set(rk, JSON.stringify(rs));
    }, { b1, at: t(30) });
    await A.evaluate(() => NoemaCloud.pull(Noema.account.id).then(() => NoemaCloud.push(Noema.account.id)));
    ok(srv.bookmarks(uid)[b1]?.note === 'offline, newer' && (await A.evaluate(b => JSON.parse(Noema.kv.get(Noema.kv.accountKey('bookmarks')))[b].note, b1)) === 'offline, newer',
      'the first pull of the table keeps a copy here that is newer than the row, and sends it');
    // a tombstone compacted away on a device removes its row
    await A.evaluate(() => { const k = Noema.kv.accountKey('bookmarks'), st = JSON.parse(Noema.kv.get(k)); delete st.bx; Noema.kv.set(k, JSON.stringify(st)); return NoemaCloud.push(Noema.account.id); });
    ok(!('bx' in srv.bookmarks(uid)) && Object.keys(srv.bookmarks(uid)).length === 1, 'an old tombstone compacted away on a device: its row goes too');
    // a tombstone compacted on one device while the other restored the bookmark since: the newer row stays
    await A.evaluate(({ at }) => { const k = Noema.kv.accountKey('bookmarks'), st = JSON.parse(Noema.kv.get(k)); st.by = { id: 'by', del: true, upd: at }; Noema.kv.set(k, JSON.stringify(st)); return NoemaCloud.push(Noema.account.id); }, { at: t(40) });
    srv.entries.noema_bookmarks.find(r => r.bookmark_id === 'by').meta = { id: 'by', kind: 'chapter', sj: 'databricks', h: '#/ch/ch02', title: 'Restored', key: 'chapter:ch02', at: t(41), upd: t(41) };   // the other device, meanwhile
    await A.evaluate(() => { const k = Noema.kv.accountKey('bookmarks'), st = JSON.parse(Noema.kv.get(k)); delete st.by; Noema.kv.set(k, JSON.stringify(st)); return NoemaCloud.push(Noema.account.id); });
    ok(srv.bookmarks(uid).by?.title === 'Restored', 'removing a compacted tombstone deletes only that version: a bookmark restored since on another device stays');
    await A.evaluate(() => NoemaCloud.pull(Noema.account.id));
    ok(await A.evaluate(() => JSON.parse(Noema.kv.get(Noema.kv.accountKey('bookmarks'))).by?.title) === 'Restored', '…and comes back to this device at its next pull');
    // more rows than one answer holds (1000): every page is read
    for (let i = 0; i < 1005; i++) srv.entries.noema_bookmarks.push({ user_id: uid, bookmark_id: 'p' + String(i).padStart(4, '0'), meta: { id: 'p' + i, del: true, upd: t(50) }, updated_at: new Date().toISOString() });
    await A.evaluate(() => NoemaCloud.pull(Noema.account.id));
    ok(await A.evaluate(() => Object.keys(JSON.parse(Noema.kv.get(Noema.kv.accountKey('bookmarks')))).filter(k => k.startsWith('p')).length) === 1005, 'a pull reads every page of a table with more than 1000 rows');
    ok(!E.length, 'no page errors' + (E.length ? ': ' + E.slice(0, 3).join(' | ') : ''));
  } catch (e) { console.log(e); fails++; }
  await browser.close(); srv.close?.();
  console.log(fails ? `\n${fails} check(s) failed` : '\nall bookmark and learner-media sync checks passed');
  process.exit(fails ? 1 : 0);
})();
