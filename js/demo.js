'use strict';
// The sample draft, shown until sheetUrl is set in js/config.js. It runs the real rules (js/rules.js) in this
// browser only, so editors can try every button. Nothing is sent anywhere.

const DEMO_PASS = 'sample';            // the sample's admin passphrase
const DEMO_CAPTAIN_PASS = 'captain';   // plus the team number: captain1, captain2, ...
const DEMO_KEY = 'team-draft-sample';

const DEMO_PLAYERS = [
  'Iron Barnacle', 'Krill Bill', 'Gill Gates', 'Reef Raider', 'Finn Diesel', 'Chum Lord', 'Salty Pete', 'Anchor Annie',
  'Bait n Switch', 'Tidecaller', 'Lobster Pot', 'Swordfishy', 'Karambwanna', 'Deep Diver', 'Shell Shock',
  'Kraken Snack', 'Harpoon Hank', 'Monkfish Mo', 'Squid Vicious', 'Brine Time', 'Coral Reefer', 'Jaws Jr',
  'Net Profit', 'Sea Legs', 'Dagannoth Dad', 'Rogue Wave', 'Shrimp Daddy', 'Tuna Turner', 'Ocean Eyes',
  'Sir Pinchy', 'Plank Walker', 'Bilge Rat', 'Low Tide', 'Wet Willy', 'Ray Charles', 'Cod Father',
];

// Made-up stats, the same every time for the same name. The captains are in the pool's sheet too, as they would be.
function demoStats(names, now) {
  const stats = {};
  names.forEach(name => {
    let seed = 2166136261;
    for (const c of name) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    // A small hash of the name and k, from 0 up to max.
    const roll = (max, k) => {
      let t = (seed + Math.imul(k + 1, 0x9e3779b9)) >>> 0;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * max);
    };
    const skill = roll(100, 1) / 100;
    if (roll(14, 9) === 0) { stats[draftKey(name)] = { at: now, note: 'Not on the hiscores' }; return; }
    const kc = (max, k, min) => { const n = Math.round(roll(max, k) * skill); return n < (min || 0) ? null : n; };
    const s = {
      ehb: Math.round(80 + skill * 1100 + roll(150, 2)),
      cmb: Math.min(126, 96 + Math.round(skill * 24) + roll(7, 13)),
      slayer: Math.min(99, 70 + Math.round(skill * 25) + roll(6, 3)),
      clues: kc(2400, 14, 10),
      cox: kc(1400, 4, 25), cm: kc(250, 5, 5), tob: kc(900, 6, 25), hmt: kc(200, 7, 5), toa: kc(1600, 8, 25), tfa: kc(120, 10, 5),
      at: now,
    };
    const ca = roll(7, 11) ? CA_TIERS[Math.min(5, Math.max(1, Math.round(skill * 5 + roll(2, 12) - 0.5)))] : '';
    if (ca) s.ca = ca;
    stats[draftKey(name)] = s;
  });
  return stats;
}

function demoStart() {
  const state = draftNew(4);
  state.teams[0].captain = 'Bruce';
  state.teams[1].captain = 'Finley';
  state.teams[2].captain = 'Marlin';
  state.teams[3].captain = 'Coral';
  const players = ['Bruce', 'Finley', 'Marlin', 'Coral'].concat(DEMO_PLAYERS);
  const doc = { state, players, stats: demoStats(players, ''), version: 0, history: [], updated: '' };
  // A few rounds already picked, so the board has something on it.
  ['Krill Bill', 'Gill Gates', 'Reef Raider', 'Iron Barnacle', 'Finn Diesel', 'Anchor Annie', 'Chum Lord', 'Tidecaller', 'Salty Pete']
    .forEach(rsn => demoChange(doc, { action: 'pick', rsn }));
  return doc;
}

function demoLoad() {
  try {
    const doc = JSON.parse(localStorage.getItem(DEMO_KEY));
    if (doc && doc.state && Array.isArray(doc.history) && doc.stats) {
      // A sample saved before combat level and clues were added gets its made-up stats again.
      if (!Object.values(doc.stats).some(s => 'cmb' in s)) doc.stats = demoStats(doc.players, '');
      return doc;
    }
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
    // The sample can't ask Wise Old Man, so it just stamps its made-up stats as fresh.
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    doc.stats = demoStats(doc.players, now);
    try { localStorage.setItem(DEMO_KEY, JSON.stringify(doc)); } catch {}
    return Object.assign(demoView(doc), { statsRun: { since: now, updated: doc.players.length, left: 0, wait: 0 } });
  }
  const done = demoChange(doc, request);
  if (done.error) return Object.assign(demoView(doc), { ok: false, stale: !!done.stale, error: done.error });
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(doc)); } catch {}
  return Object.assign(demoView(doc), { done: done.summary });
}

// Starts the sample over (the Reset button in sample mode keeps the captains; this brings back the first picks too).
function demoRestart() {
  try { localStorage.removeItem(DEMO_KEY); } catch {}
}
