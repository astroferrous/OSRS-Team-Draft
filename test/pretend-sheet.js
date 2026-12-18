'use strict';
// A pretend Google Sheet and Apps Script services, so the real apps-script/draft-sheet.gs can run in a browser.
// Used by test/index.html (automated checks) and test/site.html (the site against the pretend sheet).

const PRETEND_PASS = 'pretend passphrase';

// Like Sheets, a cell that isn't plain text turns things like 12-34 into a date, and text starting with = into a formula.
function PretendTab(name, saved) {
  this.name = name;
  this.d = saved ? saved.d : [];
  this.text = new Set(saved ? saved.text : []);
  this.hidden = saved ? saved.hidden : false;
  this.colors = saved ? saved.colors || {} : {};
  this.formulaWritten = false;
}
PretendTab.prototype = {
  cell(r, c) { const v = (this.d[r - 1] || [])[c - 1]; return v == null ? '' : v; },
  getLastRow() { let n = this.d.length; while (n > 0 && !(this.d[n - 1] || []).some(v => v !== '' && v != null)) n--; return n; },
  setFrozenRows() {},
  isSheetHidden() { return this.hidden; },
  hideSheet() { this.hidden = true; },
  deleteRow(r) { this.d.splice(r - 1, 1); },
  deleteRows(r, n) { this.d.splice(r - 1, n); },
  getRange(r0, c0, nr = 1, nc = 1) {
    const s = this;
    const each = fn => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) fn(r0 + i, c0 + j, i, j); };
    const range = {
      getDisplayValues() {
        return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => String(s.cell(r0 + i, c0 + j))));
      },
      setValues(values) {
        if (values.length !== nr || values.some(row => row.length !== nc)) throw new Error('setValues: the data has ' + values.length + ' rows but the range has ' + nr);
        each((r, c, i, j) => {
          let x = values[i][j];
          while (s.d.length < r) s.d.push([]);
          if (typeof x === 'string' && x.startsWith('=')) s.formulaWritten = true;
          if (typeof x === 'string' && /^\d+[:\-/]\d/.test(x) && !s.text.has(r + ',' + c)) x = 'CONVERTED ' + x;
          s.d[r - 1][c - 1] = x;
        });
        return range;
      },
      setValue(v) { return range.setValues([[v]]); },
      setNumberFormat(f) { each((r, c) => s.text[f === '@' ? 'add' : 'delete'](r + ',' + c)); return range; },
      clearContent() { each((r, c) => { if (s.d[r - 1]) s.d[r - 1][c - 1] = ''; }); return range; },
      setBackground(color) { each((r, c) => { s.colors[r + ',' + c] = color; }); return range; },
      setBackgrounds(colors) { each((r, c, i, j) => { s.colors[r + ',' + c] = colors[i][j]; }); return range; },
      setFontWeight() { return range; },
    };
    return range;
  },
  toJSON() { return { d: this.d, text: [...this.text], hidden: this.hidden, colors: this.colors }; },
};

// A spreadsheet. With a storage key it's kept in localStorage, so every tab of the browser shares it.
function pretendBook(storageKey) {
  let tabs = {};
  const load = () => {
    tabs = {};
    if (!storageKey) return;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey)) || {};
      Object.keys(saved).forEach(n => { tabs[n] = new PretendTab(n, saved[n]); });
    } catch {}
  };
  load();
  return {
    tabs: () => tabs,
    load,
    save() { if (storageKey) localStorage.setItem(storageKey, JSON.stringify(tabs)); },
    getSheetByName: n => tabs[n] || null,
    insertSheet: n => (tabs[n] = new PretendTab(n)),
    // Types RSNs (and optionally CA tiers, as [rsn, tier]) into the Players tab, the way a host would.
    setPlayers(names) {
      const t = tabs.Players || (tabs.Players = new PretendTab('Players'));
      t.d = [['RSN', 'CA tier']].concat(names.map(n => (Array.isArray(n) ? n.slice() : [n, ''])));
    },
  };
}

// A pretend Wise Old Man. Every name gets made-up stats from a hash of the name, except:
//   wom.untracked   names WOM doesn't track yet (GET 404, then POST 201 adds them)
//   wom.unknown     names not on the hiscores (GET 404, POST 400)
//   wom.limit       after this many requests, answers 429 with Retry-After: 30
function pretendWom() {
  const wom = { requests: [], untracked: new Set(), unknown: new Set(), limit: Infinity, down: false };
  wom.statsFor = name => {
    let seed = 0;
    for (const c of name.toLowerCase()) seed = (seed * 33 + c.charCodeAt(0)) >>> 0;
    const n = (k, max) => (((seed >>> k) ^ Math.imul(seed, k + 7)) >>> 0) % max;
    const boss = kills => ({ kills, rank: kills < 0 ? -1 : 1000, ehb: 0 });
    return {
      ehb: 100 + n(1, 900) + 0.4,
      combatLevel: 90 + n(9, 37),
      latestSnapshot: { data: {
        skills: { slayer: { level: 70 + n(2, 30) } },
        activities: { clue_scrolls_all: { score: n(10, 4) ? n(10, 1500) : -1, rank: 1000 } },
        bosses: {
          chambers_of_xeric: boss(n(3, 800)), chambers_of_xeric_challenge_mode: boss(n(4, 3) ? n(4, 90) : -1),
          theatre_of_blood: boss(n(5, 600)), theatre_of_blood_hard_mode: boss(-1),
          tombs_of_amascut: boss(n(6, 500)), tombs_of_amascut_expert: boss(n(7, 200)), the_fractured_archive: boss(n(8, 60)),
        },
      } },
    };
  };
  wom.fetch = (url, options) => {
    const name = decodeURIComponent(url.split('/players/')[1]);
    const method = (options.method || 'get').toLowerCase();
    wom.requests.push({ url, method, headers: options.headers || {} });
    const answer = (code, body, headers) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body || {}), getHeaders: () => headers || {} });
    if (wom.down) throw new Error('Address unavailable');
    if (wom.requests.length > wom.limit) return answer(429, { message: 'Too many requests' }, { 'Retry-After': '30' });
    if (wom.unknown.has(name)) return method === 'post' ? answer(400, { message: 'Failed to load hiscores' }) : answer(404, {});
    if (wom.untracked.has(name)) {
      if (method === 'get') return answer(404, { message: 'Player not found.' });
      wom.untracked.delete(name);
      return answer(201, wom.statsFor(name));
    }
    return answer(200, wom.statsFor(name));
  };
  return wom;
}

// Loads the real draft-sheet.gs with pretend Google services. Returns { doGet, doPost, handle, env }.
async function loadSheetScript(book, scriptUrl, props) {
  const env = {
    sleeps: [],
    cache: {},
    props: Object.assign({ EDIT_PASSPHRASE: PRETEND_PASS }, props),
    wom: pretendWom(),
    triggers: [],
  };
  const services = {
    SpreadsheetApp: { getActive: () => book, flush() {} },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in env.props ? env.props[k] : null) }) },
    CacheService: { getScriptCache: () => ({ get: k => (k in env.cache ? env.cache[k] : null), put(k, v) { env.cache[k] = v; } }) },
    Utilities: {
      sleep(ms) { env.sleeps.push(ms); },
      formatDate: d => d.toISOString().slice(0, 19).replace('T', ' '),
    },
    Session: { getScriptTimeZone: () => 'UTC' },
    UrlFetchApp: { fetch: (url, options) => env.wom.fetch(url, options) },
    ScriptApp: {
      getProjectTriggers: () => env.triggers.slice(),
      deleteTrigger(t) { env.triggers = env.triggers.filter(x => x !== t); },
      newTrigger(fn) {
        const t = { fn, getHandlerFunction: () => fn };
        const chain = { timeBased: () => chain, everyHours(n) { t.hours = n; return chain; }, create() { env.triggers.push(t); return t; } };
        return chain;
      },
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ text, setMimeType() { return this; } }) },
  };
  const source = await (await window.fetch(scriptUrl + '?v=' + Date.now(), { cache: 'no-store' })).text();
  const names = Object.keys(services);
  const made = new Function(...names, source + '\nreturn { doGet, doPost, handle, updateStats, setUpStatsTimer, refreshStatsHourly };')(...names.map(n => services[n]));
  return Object.assign(made, { env, source });
}

// Runs a request the way a deployed Web app would and gives back the JSON.
function callGet(script) { return JSON.parse(script.doGet().text); }
function callPost(script, request) { return JSON.parse(script.doPost({ postData: { contents: JSON.stringify(request) } }).text); }
