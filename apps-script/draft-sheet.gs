/**
 * Team Draft: the sheet's side.
 *
 * Paste apps-script/draft-sheet.gs (not this .src.gs file) into the draft sheet's Extensions > Apps Script, as the
 * only file. See README.md for the full steps. In short:
 *   1. Project Settings > Script properties: add ADMIN_PASSPHRASE (the admin can do everything), and optionally
 *      CAPTAIN_PASSPHRASE_1, CAPTAIN_PASSPHRASE_2, ... (team 1's captain, team 2's, and so on: a captain can draft
 *      for their own team on their turn). Type the phrases there yourself; they never go in the repo or the website.
 *      EDIT_PASSPHRASE, the old name for ADMIN_PASSPHRASE, still works.
 *   2. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 *   3. Copy the Web app URL (it ends in /exec) into sheetUrl in js/config.js.
 * After changing the code, use Deploy > Manage deployments > Edit > Version: New version, so the URL stays the same.
 *
 * Player stats come from Wise Old Man. Optional Script properties: WOM_API_KEY (raises Wise Old Man's limit from 20 to
 * 100 lookups a minute) and WOM_USER_AGENT (a contact, such as your Discord name, which Wise Old Man asks for).
 * To refresh stats every hour by itself, run setUpStatsTimer once from the Apps Script editor.
 *
 * The sheet's tabs:
 *   Players   the player pool. You fill in column A (RSN) and column B (CA tier, typed by hand: Wise Old Man doesn't
 *             track Combat Achievements). The script fills columns C to N from Wise Old Man: EHB, combat level,
 *             Slayer level, total clue scrolls, CoX, CM CoX, ToB, HMT, ToA (with Expert), TFA, when they were
 *             updated, and a note if a lookup failed.
 *   Teams     one row per team: name, color, captain. The script writes it; you can fix a name by hand.
 *   Draft     every pick in order: pick number, RSN, team, round, when.
 *   Settings  the pick order and the draft's version number.
 *   History   (hidden) what Undo steps back through.
 *
 * Anyone with the Web app URL can read the draft (doGet). Changing it (doPost) needs the admin's or a captain's phrase.
 *
 * Don't edit draft-sheet.gs directly: it's built from this file and js/rules.js by  python apps-script/build.py
 */

const TABS = { players: 'Players', teams: 'Teams', draft: 'Draft', settings: 'Settings', history: 'History' };
const HEADINGS = {
  teams: ['Team', 'Name', 'Color', 'Captain'],
  draft: ['Pick', 'RSN', 'Team', 'Team name', 'Round', 'Picked at'],
  settings: ['Setting', 'Value'],
  history: ['When', 'Change', 'Draft before (for Undo)'],
};
const WRONG_WINDOW = 600;   // seconds a wrong passphrase is remembered for, to slow down guessing
const PLAYER_HEADINGS = ['RSN', 'CA tier', 'EHB', 'Cmb', 'Slayer', 'Clues', 'CoX', 'CM CoX', 'ToB', 'HMT', 'ToA', 'TFA', 'Stats updated', 'Stats note'];
const STAT_KEYS = ['ehb', 'cmb', 'slayer', 'clues', 'cox', 'cm', 'tob', 'hmt', 'toa', 'tfa'];   // columns C to L
const AT_COL = STAT_KEYS.length + 2;   // 0-based index of Stats updated; Stats note is the one after it
const WOM_URL = 'https://api.wiseoldman.net/v2/players/';

function doGet() {
  try {
    const book = SpreadsheetApp.getActive();
    return reply(draftView(readDraft(book), readSetting(book, 'Updated')));
  } catch (err) {
    return reply({ ok: false, error: 'The draft sheet couldn\'t be read: ' + (err && err.message || err) });
  }
}

function doPost(e) {
  let request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply({ ok: false, error: 'That request couldn\'t be read.' });
  }
  try {
    return reply(handle(SpreadsheetApp.getActive(), request));
  } catch (err) {
    return reply({ ok: false, error: 'The draft sheet script failed: ' + (err && err.message || err) });
  }
}

function reply(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

function handle(book, request) {
  const props = PropertiesService.getScriptProperties();
  const admin = String(props.getProperty('ADMIN_PASSPHRASE') || props.getProperty('EDIT_PASSPHRASE') || '').trim();
  if (!admin) return { ok: false, error: 'The draft has no admin passphrase yet. Add ADMIN_PASSPHRASE in the script\'s Script properties.' };
  const role = whoIs(request.pass, admin, props);
  if (!role) {
    // Each wrong guess in the last 10 minutes adds a second to the wait (up to 10), before the lock is taken,
    // so guessing is slow but the admin and captains, who know their phrases, are never held up.
    const cache = CacheService.getScriptCache();
    const wrong = Number(cache.get('wrong') || 0) + 1;
    cache.put('wrong', String(wrong), WRONG_WINDOW);
    Utilities.sleep(Math.min(10, wrong) * 1000);
    return { ok: false, signedOut: true, error: 'That passphrase isn\'t right.' };
  }
  const answer = act(book, request, role);
  if (!answer.signedOut) answer.role = role;
  return answer;
}

// { admin: true }, { captain: k } for team k's CAPTAIN_PASSPHRASE_(k+1), or null. The admin's phrase wins a tie.
function whoIs(given, admin, props) {
  if (samePhrase(given, admin)) return { admin: true };
  for (let k = 0; k < DRAFT.maxTeams; k++) {
    const phrase = String(props.getProperty('CAPTAIN_PASSPHRASE_' + (k + 1)) || '').trim();
    if (phrase && samePhrase(given, phrase)) return { captain: k };
  }
  return null;
}

function act(book, request, role) {
  if (request.action === 'stats') {
    if (!role.admin) return Object.assign(draftView(readDraft(book), readSetting(book, 'Updated')), { ok: false, error: 'Only the admin can do that.' });
    // Looks players up on Wise Old Man for up to 20 seconds, without holding up the draft, and says how many are left.
    const since = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(String(request.since)) ? String(request.since) : stamp(new Date());
    const run = updateStats(book, since, 20000);
    if (run.error) return Object.assign(draftView(readDraft(book), readSetting(book, 'Updated')), { ok: false, error: run.error });
    return Object.assign(draftView(readDraft(book), readSetting(book, 'Updated')), { statsRun: Object.assign({ since: since }, run) });
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'The draft is busy. Try again in a moment.' };
  try {
    const cur = readDraft(book);
    if (!role.admin) {
      // Checked under the lock, against the draft as it is now, so a captain can't pick out of turn.
      const allowed = draftAsCaptain(cur.state, request, role.captain);
      if (allowed.error) return Object.assign(draftView(cur, readSetting(book, 'Updated')), { ok: false, signedOut: !!allowed.signedOut, error: allowed.error });
      request = allowed.request;
    }
    if (request.action === 'login') return draftView(cur, readSetting(book, 'Updated'));
    const now = stamp(new Date());
    const done = draftServe(cur, request, now);
    if (done.error) {
      return Object.assign(draftView(cur, readSetting(book, 'Updated')), { ok: false, stale: !!done.stale, error: done.error });
    }
    writeDraft(book, done.save, now);
    SpreadsheetApp.flush();
    return Object.assign(draftView(readDraft(book), now), { done: done.summary });
  } finally {
    lock.releaseLock();
  }
}

// The same phrase, ignoring spaces at the ends. Compares every character so a near miss takes as long as a far one.
function samePhrase(given, phrase) {
  const a = String(given == null ? '' : given).trim();
  let diff = a.length ^ phrase.length;
  for (let i = 0; i < phrase.length; i++) diff |= (a.charCodeAt(i) || 0) ^ phrase.charCodeAt(i);
  return diff === 0;
}

// ------------------------------------------------------------------ reading

// { state, players, version, undo } from the tabs. Missing tabs read as a fresh draft.
function readDraft(book) {
  const playerRows = cells(book.getSheetByName(TABS.players), PLAYER_HEADINGS.length);
  const players = playerRows.map(function (r) { return r[0].trim(); }).filter(String);
  const stats = {};
  playerRows.forEach(function (r) {
    const key = draftKey(r[0]);
    if (!key || stats[key]) return;
    const s = {};
    const ca = draftCaTier(r[1]);
    if (ca) s.ca = ca;
    STAT_KEYS.forEach(function (k, i) {
      const n = Number(String(r[i + 2]).replace(/,/g, '').trim());
      if (String(r[i + 2]).trim() !== '' && isFinite(n)) s[k] = n;
    });
    if (r[AT_COL]) s.at = r[AT_COL];
    if (r[AT_COL + 1]) s.note = r[AT_COL + 1];
    stats[key] = s;
  });
  const teamRows = cells(book.getSheetByName(TABS.teams), HEADINGS.teams.length);
  const fresh = draftNew(4);
  const teams = teamRows.filter(function (r) { return r[1].trim(); }).slice(0, DRAFT.maxTeams).map(function (r, k) {
    const color = r[2].trim().toLowerCase();
    return { name: r[1].trim(), color: /^#[0-9a-f]{6}$/.test(color) ? color : draftDefaultTeam(k).color, captain: r[3].trim() };
  });
  const state = { teams: teams.length >= DRAFT.minTeams ? teams : fresh.teams, order: 'snake', picks: [] };
  const order = readSetting(book, 'Pick order');
  Object.keys(DRAFT.orders).forEach(function (k) { if (draftKey(DRAFT.orders[k]) === draftKey(order)) state.order = k; });
  // A pick's team is the number in the Team column, so renaming a team by hand doesn't break the draft.
  cells(book.getSheetByName(TABS.draft), HEADINGS.draft.length).forEach(function (r) {
    const team = Number(r[2]) - 1;
    if (r[1].trim() && team >= 0 && team < state.teams.length) state.picks.push({ rsn: r[1].trim(), team: team, at: r[5] });
  });
  const history = book.getSheetByName(TABS.history);
  let undo = null;
  if (history && history.getLastRow() > 1) {
    const last = history.getRange(history.getLastRow(), 1, 1, 3).getDisplayValues()[0];
    try { undo = { summary: last[1], state: JSON.parse(last[2]) }; } catch (err) { undo = null; }
  }
  return { state: state, players: players, stats: stats, version: Number(readSetting(book, 'Version')) || 0, undo: undo };
}

// The rows under the heading, as text.
function cells(tab, width) {
  if (!tab || tab.getLastRow() < 2) return [];
  return tab.getRange(2, 1, tab.getLastRow() - 1, width).getDisplayValues();
}

function readSetting(book, name) {
  const row = cells(book.getSheetByName(TABS.settings), 2).find(function (r) { return r[0].trim() === name; });
  return row ? row[1] : '';
}

// ------------------------------------------------------------------ writing

function writeDraft(book, save, now) {
  const state = save.state;
  const teams = tab(book, TABS.teams, HEADINGS.teams);
  replaceRows(teams, HEADINGS.teams.length, state.teams.map(function (t, k) { return [String(k + 1), t.name, t.color, t.captain]; }));
  if (state.teams.length) teams.getRange(2, 3, state.teams.length, 1).setBackgrounds(state.teams.map(function (t) { return [t.color]; }));

  replaceRows(tab(book, TABS.draft, HEADINGS.draft), HEADINGS.draft.length, state.picks.map(function (p, k) {
    return [String(k + 1), p.rsn, String(p.team + 1), state.teams[p.team].name, String(draftRound(state, k)), p.at || ''];
  }));

  replaceRows(tab(book, TABS.settings, HEADINGS.settings), 2, [
    ['Pick order', DRAFT.orders[state.order]],
    ['Version', String(save.version)],
    ['Updated', now],
  ]);

  const history = tab(book, TABS.history, HEADINGS.history);
  if (!history.isSheetHidden()) history.hideSheet();
  if (save.pop && history.getLastRow() > 1) history.deleteRow(history.getLastRow());
  if (save.push) {
    const r = history.getLastRow() + 1;
    history.getRange(r, 1, 1, 3).setNumberFormat('@').setValues([[now, save.push.summary, JSON.stringify(save.push.state)]]);
    if (history.getLastRow() - 1 > DRAFT.keepHistory) history.deleteRows(2, history.getLastRow() - 1 - DRAFT.keepHistory);
  }
}

// Clears the rows under the heading and writes these instead, as plain text so Sheets doesn't turn a name like
// 10-4 into a date.
function replaceRows(sheet, width, rows) {
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, width).clearContent().setBackground(null);
  if (rows.length) sheet.getRange(2, 1, rows.length, width).setNumberFormat('@').setValues(rows);
}

function tab(book, name, headings) {
  let sheet = book.getSheetByName(name);
  if (!sheet) {
    sheet = book.insertSheet(name);
    sheet.getRange(1, 1, 1, headings.length).setValues([headings]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function stamp(date) {
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

// ------------------------------------------------------------------ player stats from Wise Old Man

// Run this once from the Apps Script editor (select it, then Run) to refresh stats every hour by itself.
function setUpStatsTimer() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'refreshStatsHourly') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('refreshStatsHourly').timeBased().everyHours(1).create();
}

function refreshStatsHourly() {
  updateStats(SpreadsheetApp.getActive(), stamp(new Date(Date.now() - 50 * 60 * 1000)), 4.5 * 60 * 1000);
}

// Looks up every player whose stats are older than since (or missing), for up to budget milliseconds. Captains and
// drafted players count too, even if they aren't on the Players tab. Never looked up goes first, then lookups that
// got no stats last time, then the oldest.
// Returns { updated, left, wait }, where wait is how many seconds Wise Old Man asked us to pause, or { error }.
function updateStats(book, since, budget) {
  const tab = book.getSheetByName(TABS.players);
  const cur = readDraft(book);
  const rows = tab ? cells(tab, PLAYER_HEADINGS.length) : [];
  cur.state.teams.forEach(function (t) { if (t.captain) rows.push([t.captain]); });
  cur.state.picks.forEach(function (p) { rows.push([p.rsn]); });
  if (!rows.length) return { error: 'The Players tab has no players yet.' };
  const props = PropertiesService.getScriptProperties();
  const key = String(props.getProperty('WOM_API_KEY') || '').trim();
  const agent = String(props.getProperty('WOM_USER_AGENT') || '').trim() || 'OSRS-Team-Draft';
  const seen = {};
  const rank = function (r) {
    if (!r[AT_COL]) return 0;
    const s = cur.stats[draftKey(r[0])] || {};
    return Object.keys(s).some(function (k) { return k !== 'at' && k !== 'note' && k !== 'ca'; }) ? 2 : 1;
  };
  const due = rows.filter(function (r) {
    const k = draftKey(r[0]);
    if (!k || seen[k]) return false;
    seen[k] = true;
    return !r[AT_COL] || r[AT_COL] < since;
  }).map(function (r) { return { rsn: String(r[0]).trim(), rank: rank(r), at: r[AT_COL] || '' }; })
    .sort(function (a, b) { return a.rank - b.rank || (a.at < b.at ? -1 : a.at > b.at ? 1 : 0); })
    .map(function (d) { return d.rsn; });
  const start = Date.now(), found = [];
  let wait = 0;
  for (let i = 0; i < due.length && Date.now() - start < budget; i++) {
    const got = womLookup(due[i], key, agent);
    if (got.wait) { wait = got.wait; break; }
    found.push({ rsn: due[i], got: got });
    if (i < due.length - 1) Utilities.sleep(key ? 700 : 3100);   // stays under Wise Old Man's per-minute limit
  }
  if (found.length) {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) return { error: 'The draft is busy. Try again in a moment.' };
    try {
      writeStats(tab || book.insertSheet(TABS.players), found, stamp(new Date()));
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }
  return { updated: found.length, left: due.length - found.length, wait: wait };
}

// Writes each lookup into its player's row (found again by RSN, in case rows moved), leaving A and B alone.
// A captain or drafted player with no row gets one added at the bottom, so their stats have somewhere to go.
// Every player looked up gets a new Stats updated time, even when the lookup failed, so a run always moves on.
function writeStats(tab, found, now) {
  const head = tab.getRange(1, 1, 1, PLAYER_HEADINGS.length).getDisplayValues()[0];
  if (!head[0]) tab.getRange(1, 1).setValue(PLAYER_HEADINGS[0]);
  if (!head[1]) tab.getRange(1, 2).setValue(PLAYER_HEADINGS[1]);
  tab.getRange(1, 3, 1, PLAYER_HEADINGS.length - 2).setValues([PLAYER_HEADINGS.slice(2)]).setFontWeight('bold');
  const names = cells(tab, 1).map(function (r) { return draftKey(r[0]); });
  found.forEach(function (f) {
    let at = names.indexOf(draftKey(f.rsn));
    if (at < 0) {
      at = Math.max(names.length, tab.getLastRow() - 1);
      tab.getRange(at + 2, 1).setNumberFormat('@').setValue(f.rsn);
      names[at] = draftKey(f.rsn);
    }
    if (!f.got.keep) {   // a lookup that failed for a while keeps the stats from last time
      const s = f.got.stats || {};
      const row = STAT_KEYS.map(function (k) { return s[k] == null ? '' : s[k]; });
      tab.getRange(at + 2, 3, 1, row.length).setValues([row]);
    }
    tab.getRange(at + 2, AT_COL + 1, 1, 2).setNumberFormat('@').setValues([[now, f.got.note || '']]);
  });
}

// One player's stats: { stats }, { note } when Wise Old Man can't give them, or { wait } when it asks us to slow down.
// A player Wise Old Man doesn't track yet is added to it, which reads their hiscores.
function womLookup(rsn, key, agent) {
  const ask = function (method) {
    const headers = { 'User-Agent': agent };
    if (key) headers['x-api-key'] = key;
    return UrlFetchApp.fetch(WOM_URL + encodeURIComponent(rsn), { method: method, headers: headers, muteHttpExceptions: true });
  };
  let res;
  try {
    res = ask('get');
    if (res.getResponseCode() === 404) res = ask('post');
  } catch (err) {
    return { note: 'Couldn\'t reach Wise Old Man', keep: true };
  }
  const code = res.getResponseCode();
  if (code === 429) {
    const h = res.getHeaders();
    return { wait: Math.max(5, Math.min(120, Number(h['Retry-After'] || h['retry-after']) || 60)) };
  }
  if (code === 400) return { note: 'Not on the hiscores' };
  if (code === 403) return { note: 'Wise Old Man won\'t track this player' };
  if (code !== 200 && code !== 201) return { note: 'Wise Old Man answered ' + code, keep: true };
  let player;
  try { player = JSON.parse(res.getContentText()); } catch (err) { return { note: 'Wise Old Man sent something unexpected', keep: true }; }
  const data = player.latestSnapshot && player.latestSnapshot.data;
  if (!data) return { note: 'No hiscores data yet' };
  // Hiscores only list kill counts above a minimum, so an unlisted one is blank, not 0.
  const kc = function (boss) {
    const b = data.bosses && data.bosses[boss];
    return b && b.kills >= 0 ? b.kills : null;
  };
  const both = function (a, b) { return a == null && b == null ? null : (a || 0) + (b || 0); };
  const slayer = data.skills && data.skills.slayer;
  const clues = data.activities && data.activities.clue_scrolls_all;
  return { stats: {
    ehb: Math.round(Number(player.ehb) || 0),
    cmb: Number(player.combatLevel) > 0 ? Number(player.combatLevel) : null,
    slayer: slayer && slayer.level > 0 ? slayer.level : null,
    clues: clues && clues.score >= 0 ? clues.score : null,
    cox: kc('chambers_of_xeric'),
    cm: kc('chambers_of_xeric_challenge_mode'),
    tob: kc('theatre_of_blood'),
    hmt: kc('theatre_of_blood_hard_mode'),
    toa: both(kc('tombs_of_amascut'), kc('tombs_of_amascut_expert')),
    tfa: kc('the_fractured_archive'),
  } };
}

// ------------------------------------------------------------------ the draft rules, copied from js/rules.js

// The draft rules. The website and the sheet script both run this file: apps-script/build.py copies it into
// apps-script/draft-sheet.gs, so the sample draft, the test page and the real sheet all follow the same rules.
// Keep it to plain JavaScript that Apps Script understands (no ?. or ??, no modules, no browser objects).

const DRAFT = {
  minTeams: 2,
  maxTeams: 12,
  maxTeamName: 24,
  maxRsn: 12,
  keepHistory: 200,   // how many changes Undo can step back through
  orders: { snake: 'Snake', round: 'Round robin', free: 'Free pick' },
  names: ['Hammerheads', 'Great Whites', 'Tiger Sharks', 'Makos', 'Bull Sharks', 'Threshers',
    'Blue Sharks', 'Reef Sharks', 'Lemon Sharks', 'Nurse Sharks', 'Whale Sharks', 'Wobbegongs'],
  colors: ['#d2353a', '#3f7fd6', '#4caf50', '#e0a83a', '#9b59b6', '#3fb8b0',
    '#e67e22', '#e84f9c', '#8bc34a', '#b0bec5', '#a1663f', '#ffd54f'],
};

// RSNs ignore case, and spaces, underscores and hyphens count as the same character, like they do in game.
function draftKey(value) {
  return String(value == null ? '' : value).trim().toLowerCase().replace(/[\s_\-]+/g, ' ');
}

// Text typed by an editor: no control characters, no leading characters a sheet would read as a formula.
function draftText(value, max) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, '').replace(/^[=+@\s]+/, '').trim().slice(0, max);
}

function draftDefaultTeam(k) {
  return { name: DRAFT.names[k] || 'Team ' + (k + 1), color: DRAFT.colors[k % DRAFT.colors.length], captain: '' };
}

function draftNew(count) {
  const teams = [];
  for (let k = 0; k < (count || 4); k++) teams.push(draftDefaultTeam(k));
  return { teams: teams, order: 'snake', picks: [] };
}

// Whose pick it is: { team, round, pick }, all counted from 1 except team (an index). Null in free pick.
function draftOnClock(state) {
  const n = state.teams.length, k = state.picks.length;
  if (state.order === 'free' || !n) return null;
  const round = Math.floor(k / n), pos = k % n;
  return { team: state.order === 'snake' && round % 2 ? n - 1 - pos : pos, round: round + 1, pick: k + 1 };
}

// The round each pick was made in, by its place in the draft.
function draftRound(state, index) {
  return Math.floor(index / Math.max(1, state.teams.length)) + 1;
}

// Players still to be drafted, in the sheet's order: not picked, not a captain, and each name once.
function draftPool(players, state) {
  const taken = {};
  state.picks.forEach(function (p) { taken[draftKey(p.rsn)] = true; });
  state.teams.forEach(function (t) { if (t.captain) taken[draftKey(t.captain)] = true; });
  return players.filter(function (name) {
    const k = draftKey(name);
    if (!k || taken[k]) return false;
    taken[k] = true;
    return true;
  });
}

// Applies one editor change. Returns { state, summary } or { error }. The state passed in is never changed.
// Actions: pick { rsn, team }, move { rsn, team }, unpick { rsn }, reset, teams { teams }, order { order }.
// In snake and round robin a pick goes to the team on the clock; in free pick it goes to the team asked for.
function draftApply(state, request, players, now) {
  const next = JSON.parse(JSON.stringify(state));
  const fail = function (error) { return { error: error }; };
  const teamAt = function (t) {
    const i = Number(t);
    return t !== '' && t != null && Math.floor(i) === i && i >= 0 && i < next.teams.length ? i : -1;
  };
  const pickOf = function (rsn) {
    return next.picks.findIndex(function (p) { return draftKey(p.rsn) === draftKey(rsn); });
  };
  const captainOf = function (rsn) {
    return next.teams.findIndex(function (t) { return t.captain && draftKey(t.captain) === draftKey(rsn); });
  };
  const named = function (i) { return next.teams[i].name; };

  switch (request.action) {
    case 'pick': {
      const name = players.find(function (p) { return draftKey(p) === draftKey(request.rsn); });
      if (!name) return fail('"' + draftText(request.rsn, 40) + '" isn\'t in the player pool.');
      const had = pickOf(name);
      if (had >= 0) return fail(next.picks[had].rsn + ' is already on ' + named(next.picks[had].team) + '.');
      if (captainOf(name) >= 0) return fail(name + ' is the captain of ' + named(captainOf(name)) + '.');
      const clock = draftOnClock(next);
      const team = clock ? clock.team : teamAt(request.team);
      if (team < 0) return fail('Choose a team to draft to.');
      next.picks.push({ rsn: name, team: team, at: now || '' });
      return { state: next, summary: name + ' to ' + named(team) };
    }
    case 'move': {
      const i = pickOf(request.rsn), team = teamAt(request.team);
      if (i < 0) return fail('"' + draftText(request.rsn, 40) + '" isn\'t on a team.');
      if (team < 0) return fail('That team doesn\'t exist any more.');
      if (next.picks[i].team === team) return fail(next.picks[i].rsn + ' is already on ' + named(team) + '.');
      next.picks[i].team = team;
      return { state: next, summary: next.picks[i].rsn + ' moved to ' + named(team) };
    }
    case 'unpick': {
      const i = pickOf(request.rsn);
      if (i < 0) return fail('"' + draftText(request.rsn, 40) + '" isn\'t on a team.');
      const gone = next.picks.splice(i, 1)[0];
      return { state: next, summary: gone.rsn + ' back to the pool' };
    }
    case 'reset': {
      if (!next.picks.length) return fail('Nobody has been drafted yet.');
      next.picks = [];
      return { state: next, summary: 'Draft reset' };
    }
    case 'order': {
      if (!DRAFT.orders[request.order]) return fail('Unknown pick order.');
      if (next.order === request.order) return fail('The pick order is already ' + DRAFT.orders[request.order] + '.');
      next.order = request.order;
      return { state: next, summary: 'Pick order set to ' + DRAFT.orders[request.order] };
    }
    case 'teams': {
      const asked = Array.isArray(request.teams) ? request.teams : [];
      if (asked.length < DRAFT.minTeams || asked.length > DRAFT.maxTeams) {
        return fail('Choose between ' + DRAFT.minTeams + ' and ' + DRAFT.maxTeams + ' teams.');
      }
      const seen = {};
      const teams = asked.map(function (t, k) {
        const fallback = next.teams[k] || draftDefaultTeam(k);
        const color = String(t && t.color || '').trim().toLowerCase();
        return {
          name: draftText(t && t.name, DRAFT.maxTeamName) || fallback.name,
          color: /^#[0-9a-f]{6}$/.test(color) ? color : fallback.color,
          captain: draftText(t && t.captain, DRAFT.maxRsn),
        };
      });
      for (let k = 0; k < teams.length; k++) {
        const c = teams[k].captain, key = draftKey(c);
        if (!c) continue;
        if (seen[key]) return fail(c + ' can\'t captain two teams.');
        seen[key] = true;
        const i = pickOf(c);
        if (i >= 0) return fail(next.picks[i].rsn + ' is drafted to ' + named(next.picks[i].team) + '. Send them back to the pool before making them a captain.');
      }
      const dropped = next.picks.filter(function (p) { return p.team >= teams.length; }).length;
      next.picks = next.picks.filter(function (p) { return p.team < teams.length; });
      next.teams = teams;
      return { state: next, summary: teams.length + ' teams set up' + (dropped ? ', ' + dropped + ' back to the pool' : '') };
    }
    default:
      return fail('Unknown change.');
  }
}

// Combat Achievement tiers, lowest first. CA tiers are typed into the sheet by hand, so this reads the usual spellings.
const CA_TIERS = ['Easy', 'Medium', 'Hard', 'Elite', 'Master', 'Grandmaster'];
function draftCaTier(value) {
  const k = String(value == null ? '' : value).toLowerCase().replace(/[^a-z]/g, '');
  if (!k) return '';
  if (k === 'gm' || k.indexOf('grand') === 0) return 'Grandmaster';
  for (let i = 0; i < CA_TIERS.length; i++) if (k.indexOf(CA_TIERS[i].toLowerCase()) === 0) return CA_TIERS[i];
  return '';
}

// Handles an editor's request against the saved draft. cur is { state, players, version, undo }, where undo is
// the last change ({ summary, state } before it) or null. Returns { error, stale } or { summary, save }, where
// save is { state, version } plus push (a change to remember for Undo) or pop (Undo used the last one).
// The passphrase is checked before this, by whoever calls it.
function draftServe(cur, request, now) {
  if (request.version != null && request.version !== '' && Number(request.version) !== Number(cur.version)) {
    return { stale: true, error: 'Someone else changed the draft first. This is the latest; check it and try again.' };
  }
  if (request.action === 'undo') {
    if (!cur.undo) return { error: 'There\'s nothing to undo.' };
    return { summary: 'Undid: ' + cur.undo.summary, save: { state: cur.undo.state, version: cur.version + 1, pop: true } };
  }
  const done = draftApply(cur.state, request, cur.players, now);
  if (done.error) return { error: done.error };
  return { summary: done.summary, save: { state: done.state, version: cur.version + 1, push: { summary: done.summary, state: cur.state } } };
}

// What a captain may do: draft a player to their own team, only when their team is on the clock. Everything else is
// the admin's. Returns { request } (the pick, sent to their team) or { error }.
function draftAsCaptain(state, request, team) {
  if (team >= state.teams.length) return { error: 'That captain\'s team isn\'t in the draft.', signedOut: true };
  if (request.action === 'login') return { request: request };
  if (request.action !== 'pick') return { error: 'Only the admin can do that.' };
  const clock = draftOnClock(state);
  if (!clock) return { error: 'In free pick, the admin drafts for every team.' };
  if (clock.team !== team) return { error: 'It isn\'t your turn yet: ' + state.teams[clock.team].name + ' are picking.' };
  return { request: { action: 'pick', rsn: request.rsn, team: '', version: request.version } };
}

// What everyone sees.
function draftView(cur, updated) {
  return {
    ok: true,
    players: cur.players,
    teams: cur.state.teams,
    order: cur.state.order,
    picks: cur.state.picks.map(function (p) { return { rsn: p.rsn, team: p.team }; }),
    version: cur.version,
    updated: updated || '',
    undo: cur.undo ? cur.undo.summary : '',
    stats: cur.stats || {},   // { [draftKey(rsn)]: { ca, ehb, slayer, cox, cm, tob, hmt, toa, tfa, at, note } }
  };
}
