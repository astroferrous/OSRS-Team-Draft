'use strict';
// The sample draft, shown until sheetUrl is set in js/config.js. It runs the real rules (js/rules.js) in this
// browser only, so editors can try every button. Nothing is sent anywhere.

const DEMO_PASS = 'sample';
const DEMO_KEY = 'team-draft-sample';

const DEMO_PLAYERS = [
  'Iron Barnacle', 'Krill Bill', 'Gill Gates', 'Reef Raider', 'Finn Diesel', 'Chum Lord', 'Salty Pete', 'Anchor Annie',
  'Bait n Switch', 'Tidecaller', 'Lobster Pot', 'Swordfishy', 'Karambwanna', 'Deep Diver', 'Shell Shock',
  'Kraken Snack', 'Harpoon Hank', 'Monkfish Mo', 'Squid Vicious', 'Brine Time', 'Coral Reefer', 'Jaws Jr',
  'Net Profit', 'Sea Legs', 'Dagannoth Dad', 'Rogue Wave', 'Shrimp Daddy', 'Tuna Turner', 'Ocean Eyes',
  'Sir Pinchy', 'Plank Walker', 'Bilge Rat', 'Low Tide', 'Wet Willy', 'Ray Charles', 'Cod Father',
];

function demoStart() {
  const state = draftNew(4);
  state.teams[0].captain = 'Bruce';
  state.teams[1].captain = 'Finley';
  state.teams[2].captain = 'Marlin';
  state.teams[3].captain = 'Coral';
  const doc = { state, players: DEMO_PLAYERS.slice(), version: 0, history: [], updated: '' };
  // A few rounds already picked, so the board has something on it.
  ['Krill Bill', 'Gill Gates', 'Reef Raider', 'Iron Barnacle', 'Finn Diesel', 'Anchor Annie', 'Chum Lord', 'Tidecaller', 'Salty Pete']
    .forEach(rsn => demoChange(doc, { action: 'pick', rsn }));
  return doc;
}

function demoLoad() {
  try {
    const doc = JSON.parse(localStorage.getItem(DEMO_KEY));
    if (doc && doc.state && Array.isArray(doc.history)) return doc;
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

const demoView = doc => draftView({ state: doc.state, players: doc.players, version: doc.version, undo: doc.history[doc.history.length - 1] || null }, doc.updated);

// Answers like the sheet script would.
function demoGet() { return demoView(demoLoad()); }

function demoPost(request) {
  const doc = demoLoad();
  if (String(request.pass || '').trim() !== DEMO_PASS) return { ok: false, signedOut: true, error: 'That passphrase isn\'t right.' };
  if (request.action === 'login') return demoView(doc);
  const done = demoChange(doc, request);
  if (done.error) return Object.assign(demoView(doc), { ok: false, stale: !!done.stale, error: done.error });
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(doc)); } catch {}
  return Object.assign(demoView(doc), { done: done.summary });
}

// Starts the sample over (the Reset button in sample mode keeps the captains; this brings back the first picks too).
function demoRestart() {
  try { localStorage.removeItem(DEMO_KEY); } catch {}
}
