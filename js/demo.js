'use strict';
// The sample draft, shown until sheetUrl is set in js/config.js. It runs the real rules (js/rules.js) in this
// browser only, so editors can try every button. Nothing is sent anywhere.

const DEMO_PASS = 'sample';            // the sample's admin passphrase
const DEMO_CAPTAIN_PASS = 'captain';   // plus the team number: captain1, captain2, ...
const DEMO_KEY = 'team-draft-signups';   // a new key, so an old saved sample doesn't hide the sign-ups

// The Pirate Hunt sign-ups so far. Where someone gave two accounts, the first one is listed.
const DEMO_PLAYERS = [
  'davvn', 'xShakey', 'Dirt Leg', 'girthy fr', 'fegenerate', 'X a1r r1ck x', 'Tiring', 'BenSqueezy 0911',
  '2koreds', 'Groupkilla22', 'DLR1', 'Charlevoix', 'Smoke nScape', 'DummyDom', 'IronDiaries', 'soft plum',
  'Rezzzz', 'other guy', 'provo soak', 'im ass', 'iHydroxityv2', 'Astroferrous', 'ki wii', 'dailyfanmann',
];

// Four teams with no captains yet and nobody picked. Stats stay blank: they're real players, and only the
// sheet script can look them up on Wise Old Man.
function demoStart() {
  return { state: draftNew(4), players: DEMO_PLAYERS.slice(), stats: {}, version: 0, history: [], updated: '' };
}

function demoLoad() {
  try {
    const doc = JSON.parse(localStorage.getItem(DEMO_KEY));
    if (doc && doc.state && Array.isArray(doc.history) && doc.stats) return doc;
  } catch {}
  return demoStart();
}

function demoChange(doc, request) {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const cur = { state: doc.state, players: doc.players, version: doc.version, undo: doc.history[doc.history.length - 1] || null };
  const done = draftServe(cur, request, now);
  if (done.error) return done;
  doc.state = done.save.state;
  doc.version = done.save.version;
  doc.updated = now;
  if (done.save.pop) doc.history.pop();
  if (done.save.push) doc.history = doc.history.concat([done.save.push]).slice(-DRAFT.keepHistory);
  return done;
}

const demoView = doc => draftView({ state: doc.state, players: doc.players, stats: doc.stats, version: doc.version, undo: doc.history[doc.history.length - 1] || null }, doc.updated);

// Answers like the sheet script would.
function demoGet() { return demoView(demoLoad()); }

function demoPost(request) {
  const doc = demoLoad();
  const given = String(request.pass || '').trim();
  const captain = given.startsWith(DEMO_CAPTAIN_PASS) ? Number(given.slice(DEMO_CAPTAIN_PASS.length)) - 1 : -1;
  const role = given === DEMO_PASS ? { admin: true } : Number.isInteger(captain) && captain >= 0 && captain < DRAFT.maxTeams ? { captain } : null;
  if (!role) return { ok: false, signedOut: true, error: 'That passphrase isn\'t right.' };
  if (!role.admin) {
    const allowed = draftAsCaptain(doc.state, request, role.captain);
    if (allowed.error) return Object.assign(demoView(doc), { ok: false, signedOut: !!allowed.signedOut, error: allowed.error });
    request = allowed.request;
  }
  return Object.assign(demoAct(doc, request, role), { role });
}

function demoAct(doc, request, role) {
  if (request.action === 'login') return demoView(doc);
  if (request.action === 'stats' && !role.admin) return Object.assign(demoView(doc), { ok: false, error: 'Only the admin can do that.' });
  if (request.action === 'stats') {
    return Object.assign(demoView(doc), { ok: false, error: 'Stats come from Wise Old Man once the draft sheet is connected (sheetUrl in js/config.js).' });
  }
  const done = demoChange(doc, request);
  if (done.error) return Object.assign(demoView(doc), { ok: false, stale: !!done.stale, error: done.error });
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(doc)); } catch {}
  return Object.assign(demoView(doc), { done: done.summary });
}

// Starts the sample over: the sign-ups back in the pool and the teams as they first were.
function demoRestart() {
  try { localStorage.removeItem(DEMO_KEY); } catch {}
}
