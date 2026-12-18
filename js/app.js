'use strict';
// Draws the draft and runs the editor's buttons.

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    if (key === 'class') node.className = value;
    else if (key === 'style' && typeof value === 'object') Object.entries(value).forEach(([k, v]) => node.style.setProperty(k, v));
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) if (child != null && child !== false && child !== '') node.append(child.nodeType ? child : String(child));
  return node;
}
const $ = selector => document.querySelector(selector);

// Rebuilds a section only when what it shows has changed, so a refresh doesn't close a menu or clear a box mid-use.
function patch(node, key, build) {
  if (node.dataset.key === key) return;
  node.dataset.key = key;
  node.replaceChildren(...[build()].flat(Infinity).filter(Boolean));
}

const crown = () => h('span', { class: 'crown', 'aria-hidden': 'true' });

// ---------------------------------------------------------------- player stats

// The stats each player can have, in the order they're shown. CA tier comes from the sheet; the rest from Wise Old Man.
const STATS = [
  { key: 'ehb', label: 'EHB', sort: 'EHB' },
  { key: 'cmb', label: 'Cmb', sort: 'combat level', top: 'Highest' },
  { key: 'cox', label: 'CoX', sort: 'CoX KC', raid: true },
  { key: 'cm', label: 'CM', sort: 'CM CoX KC', raid: true },
  { key: 'tob', label: 'ToB', sort: 'ToB KC', raid: true },
  { key: 'hmt', label: 'HMT', sort: 'HMT KC', raid: true },
  { key: 'toa', label: 'ToA', sort: 'ToA KC', raid: true },
  { key: 'tfa', label: 'TFA', sort: 'TFA KC', raid: true },
  { key: 'slayer', label: 'Slayer', sort: 'Slayer level', top: 'Highest' },
  { key: 'clues', label: 'Clues', sort: 'Clue scrolls' },
];
const RAIDS = STATS.filter(t => t.raid);
const SORTS = [{ key: '', sort: 'Sheet order' }, { key: 'ca', sort: 'CA tier', top: 'Highest' }].concat(STATS);
const CA_SHORT = { Easy: 'Easy', Medium: 'Med', Hard: 'Hard', Elite: 'Elite', Master: 'Master', Grandmaster: 'GM' };

const statsOf = rsn => (draft && draft.stats && draft.stats[draftKey(rsn)]) || {};
const number = n => (n == null ? '–' : Math.round(n).toLocaleString('en-US'));
const statValue = (rsn, key) => {
  const s = statsOf(rsn);
  return key === 'ca' ? (s.ca ? CA_TIERS.indexOf(s.ca) + 1 : null) : (s[key] == null ? null : s[key]);
};
const anyStats = () => !!draft && Object.values(draft.stats || {}).some(s => Object.keys(s).some(k => k !== 'at' && k !== 'note'));

function caBadge(rsn) {
  const ca = statsOf(rsn).ca;
  return ca ? h('span', { class: 'ca ca-' + ca.toLowerCase(), title: ca + ' Combat Achievements' }, CA_SHORT[ca]) : '';
}

// One line of small stats under a player's name.
function statLine(rsn) {
  const s = statsOf(rsn);
  if (s.note && !STATS.some(t => s[t.key] != null)) return h('span', { class: 'stats note' }, s.note);
  return h('span', { class: 'stats' }, STATS.slice(1).map(t => h('span', {}, t.label + ' ', h('b', {}, number(s[t.key])))));
}

// ---------------------------------------------------------------- state

let draft = null;           // the latest draft from the sheet
let status = {};            // { at, error, saved }
const seen = new Set();     // picks already drawn, so new ones can flash
let firstDraw = true;
let lastPickCount = 0;      // picks at the last draw, to hear a new one
let lastTurn = '';          // who was on the clock at the last draw, to ring the bell for the next
const ui = {
  editor: false,            // signed in as the admin, who can do everything (the sheet checks again on every change)
  captain: -1,              // or signed in as this team's captain, who can draft for their team on their turn
  signingIn: false,         // the sign-in box is open
  sending: false,
  setup: null,              // the team setup form's working copy, while it's open
  target: 0,                // in free pick, the team players are drafted to
  message: null,            // { text, error } after a change
  search: '',
  sort: '',                 // the pool's sort: '' for the sheet's order, or a stat key
  statsRun: null,           // { since, done, left } while Update stats is running
  selected: '',             // the pool player the editor clicked, waiting for Draft
  drafted: '',              // the player this editor just drafted, whose chime already played
};

const onClock = () => (draft ? draftOnClock(draft) : null);
const pool = () => (draft ? draftPool(draft.players, draft) : []);
const teamName = i => (draft.teams[i] ? draft.teams[i].name : 'Team ' + (i + 1));
const teamStyle = i => ({ '--team': draft.teams[i] ? draft.teams[i].color : '#888' });

// ---------------------------------------------------------------- changes

async function change(request) {
  if (ui.sending) return;
  ui.sending = true;
  ui.message = null;
  watcher.pause(true);
  draw();
  try {
    const answer = await sendChange(Object.assign({ pass: Pass.get(), version: draft ? draft.version : '' }, request));
    if (answer.signedOut) {
      Pass.clear();
      setRole(null);
      ui.setup = null;
      ui.signingIn = true;
    } else if (answer.role) {
      Pass.setRole(answer.role);
      setRole(answer.role);
    }
    if (Array.isArray(answer.picks)) { draft = answer; rememberDraft(answer); status = { at: Date.now() }; }
    ui.message = answer.ok ? (answer.done ? { text: 'Saved: ' + answer.done + '.' } : null) : { text: answer.error || 'That didn\'t work.', error: true };
    if (answer.ok && request.action === 'teams') ui.setup = null;
  } catch (error) {
    ui.message = { text: 'Couldn\'t reach the sheet: ' + (error.name === 'TimeoutError' ? 'it took too long to answer' : error.message) + '. Nothing was changed.', error: true };
  } finally {
    ui.sending = false;
    watcher.pause(false);
    draw();
  }
}

async function signIn(pass) {
  if (!pass.trim() || ui.sending) return;
  Pass.set(pass.trim());
  await change({ action: 'login' });
  if (ui.editor || ui.captain >= 0) {
    ui.signingIn = false;
    ui.message = { text: ui.editor ? 'Signed in as the admin.' : 'Signed in as captain of ' + teamName(ui.captain) + '. You can draft when it\'s your turn.' };
    draw();
  }
}

function signOut() {
  Pass.clear();
  setRole(null);
  Object.assign(ui, { signingIn: false, setup: null, message: null, selected: '' });
  draw();
}

// Looks players up on Wise Old Man, a batch at a time, until every player is done.
async function updateStats() {
  if (ui.sending || ui.statsRun) return;
  ui.statsRun = { since: '', done: 0, left: 0 };
  ui.message = { text: 'Updating stats from Wise Old Man…' };
  draw();
  try {
    for (let round = 0; round < 60 && ui.statsRun && ui.editor; round++) {
      const answer = await sendChange({ action: 'stats', pass: Pass.get(), since: ui.statsRun.since });
      if (answer.signedOut) { signOut(); ui.message = { text: answer.error, error: true }; break; }
      if (Array.isArray(answer.picks)) { draft = answer; rememberDraft(answer); }
      if (!answer.ok || !answer.statsRun) { ui.message = { text: answer.error || 'The stats couldn\'t be updated.', error: true }; break; }
      const run = answer.statsRun;
      ui.statsRun.since = run.since;
      ui.statsRun.done += run.updated;
      ui.statsRun.left = run.left;
      if (!run.left) { ui.message = { text: 'Stats updated for ' + ui.statsRun.done + (ui.statsRun.done === 1 ? ' player.' : ' players.') }; break; }
      ui.message = { text: 'Updated ' + ui.statsRun.done + ', ' + run.left + ' to go' + (run.wait ? '. Wise Old Man asked for a pause, so the next batch starts in ' + run.wait + ' seconds.' : '…') };
      draw();
      if (run.wait) await new Promise(r => setTimeout(r, run.wait * 1000));
    }
  } catch (error) {
    ui.message = { text: 'Couldn\'t reach the sheet: ' + error.message + '. Stats saved so far are kept.', error: true };
  } finally {
    ui.statsRun = null;
    draw();
  }
}

// Clicking a pool player picks them out and shows a Draft button under them. Clicking them again lets go.
function selectPlayer(rsn) {
  if (!canDraft() || ui.sending) return;
  ui.selected = ui.selected === rsn ? '' : rsn;
  if (ui.selected) Sound.play('bubble');
  drawPool();
}

function pickPlayer(rsn) {
  if (!canDraft() || ui.sending) return;
  // A captain whose turn comes next hears only the bell when the pick lands, so no chime for them here.
  const next = draftOnClock({ teams: draft.teams, order: draft.order, picks: { length: draft.picks.length + 1 } });
  if (!next || next.team !== ui.captain) Sound.play('chime');
  ui.selected = '';
  ui.drafted = rsn;
  change({ action: 'pick', rsn, team: onClock() ? '' : ui.target });
}

// ---------------------------------------------------------------- drawing

function draw() {
  document.body.classList.toggle('editing', ui.editor);
  document.body.classList.toggle('sending', ui.sending);
  drawStatus();
  if (!draft) {
    patch($('#clock'), 'loading', () => h('p', { class: 'loading' }, status.error ? 'The draft couldn\'t be loaded.' : 'Loading the draft…'));
    return;
  }
  if (ui.target >= draft.teams.length) ui.target = 0;
  drawClock();
  drawEditor();
  drawPool();
  drawTeams();
  drawLog();
  playSounds();
  draft.picks.forEach(p => seen.add(draftKey(p.rsn)));
  firstDraw = false;
}

// Who hears what: everyone hears the chime when a player is drafted. The captain whose turn it now is hears only
// the bell instead. The editor who clicked Draft already heard the chime then, so it isn't played again.
function playSounds() {
  const clock = onClock();
  const turn = clock ? draft.picks.length + ':' + clock.team : '';
  const last = draft.picks[draft.picks.length - 1];
  const drafted = draft.picks.length === lastPickCount + 1;
  const myTurn = !!clock && clock.team === ui.captain && turn !== lastTurn;
  if (!firstDraw) {
    if (myTurn) Sound.play('bell');
    else if (drafted && !(ui.drafted && last && draftKey(last.rsn) === draftKey(ui.drafted))) Sound.play('chime');
  }
  if (drafted || !ui.sending) ui.drafted = '';
  lastPickCount = draft.picks.length;
  lastTurn = turn;
}

// Who this tab is signed in as: the admin, a team's captain, or nobody (role null).
function setRole(role) {
  ui.editor = !!(role && role.admin);
  ui.captain = role && Number.isInteger(role.captain) ? role.captain : -1;
}

// The admin can always draft; a captain only when their team is on the clock.
function canDraft() {
  if (ui.editor) return true;
  const clock = draft && onClock();
  return ui.captain >= 0 && !!clock && clock.team === ui.captain;
}

function drawStatus() {
  const bits = [];
  if (!sampleMode() && status.error) {
    bits.push(h('span', { class: 'error' }, 'Couldn\'t refresh: ' + status.error + '.'));
    if (status.at) bits.push(h('span', {}, 'Showing the copy from ' + new Date(status.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.'));
  }
  // Signed in, the sound button sits next to Sign out instead.
  if (!ui.editor && ui.captain < 0 && draft) {
    bits.push(h('button', { type: 'button', class: 'linkish', 'aria-expanded': String(ui.signingIn),
      onclick: () => { ui.signingIn = !ui.signingIn; draw(); if (ui.signingIn) setTimeout(() => $('#pass') && $('#pass').focus()); } }, 'Sign in'));
    bits.push(soundButton());
  }
  patch($('.status'), JSON.stringify([bits.map(b => b.textContent), ui.signingIn, Sound.on]), () => bits);
}

// The speaker button: sounds for picks and turns, off until clicked.
function soundButton() {
  return h('button', { type: 'button', class: 'btn sound' + (Sound.on ? ' on' : ''), 'aria-pressed': String(Sound.on),
    'aria-label': 'Sound', title: Sound.on ? 'Sound is on. Click to mute.' : 'Sound is off. Click to turn it on.',
    onclick: () => { Sound.toggle(); draw(); } });
}

// Who picks after the team on the clock, for the next few picks.
function upNext(count) {
  const out = [];
  for (let k = 1; k <= count; k++) {
    const later = draftOnClock({ teams: draft.teams, order: draft.order, picks: { length: draft.picks.length + k } });
    if (later) out.push(later.team);
  }
  return out;
}

function drawClock() {
  const clock = onClock(), left = pool().length, last = draft.picks[draft.picks.length - 1];
  const key = JSON.stringify([draft.teams, draft.order, draft.picks.length, left, last, ui.editor, ui.target]);
  patch($('#clock'), key, () => {
    const lastLine = last ? h('p', { class: 'last' }, 'Last pick: ', h('b', {}, last.rsn), ' to ', h('span', { class: 'team-text', style: teamStyle(last.team) }, teamName(last.team))) : '';
    if (!left && draft.picks.length) {
      return [h('p', { class: 'eyebrow' }, DRAFT.orders[draft.order] + ' draft'), h('h2', { class: 'done' }, 'Draft complete'), lastLine];
    }
    if (!clock) {
      return [
        h('p', { class: 'eyebrow' }, 'Free pick'),
        ui.editor
          ? h('label', { class: 'target' }, h('span', {}, 'Drafting to'),
            h('select', { onchange: e => { ui.target = Number(e.target.value); draw(); }, style: teamStyle(ui.target) },
              draft.teams.map((t, k) => h('option', { value: k, selected: k === ui.target }, t.name))))
          : h('h2', {}, 'Any team can pick'),
        h('p', { class: 'left' }, left + (left === 1 ? ' player' : ' players') + ' left'),
        lastLine,
      ];
    }
    const next = upNext(3);
    return [
      h('p', { class: 'eyebrow' }, DRAFT.orders[draft.order] + ' · Round ' + clock.round + ' · Pick ' + clock.pick),
      h('h2', {}, h('span', { class: 'on' }, 'On the clock: '), h('span', { class: 'team-text', style: teamStyle(clock.team) }, teamName(clock.team))),
      next.length ? h('p', { class: 'next' }, 'Then: ', next.map((t, k) => [k ? ', ' : '', h('span', { class: 'team-text', style: teamStyle(t) }, teamName(t))])) : '',
      h('p', { class: 'left' }, left + (left === 1 ? ' player' : ' players') + ' left'),
      lastLine,
    ];
  });
}

function drawEditor() {
  const panel = $('#editor');
  panel.hidden = !ui.editor && ui.captain < 0 && !ui.signingIn;
  if (panel.hidden) { panel.dataset.key = ''; return; }
  if (!ui.editor && ui.captain < 0) {
    patch(panel, 'signin' + (ui.message ? ui.message.text : '') + ui.sending, () => {
      const input = h('input', { id: 'pass', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Passphrase', 'aria-label': 'Admin or captain passphrase' });
      return h('form', { class: 'signin', onsubmit: e => { e.preventDefault(); signIn(input.value); } },
        h('h2', {}, 'Sign in'),
        h('p', {}, 'Captains sign in with their team\'s passphrase to draft on their turn, and hear a bell when it comes. The admin can do everything. Everyone else can watch: the page refreshes by itself.'),
        h('div', { class: 'row' }, input, h('button', { type: 'submit', class: 'btn', disabled: ui.sending }, ui.sending ? 'Checking…' : 'Sign in')),
        sampleMode() ? h('p', { class: 'demo-note' }, 'In the sample draft, the admin\'s passphrase is "' + DEMO_PASS + '", and captains\' are "' + DEMO_CAPTAIN_PASS + '1", "' + DEMO_CAPTAIN_PASS + '2" and so on, by team number.') : '',
        message());
    });
    return;
  }
  if (!ui.editor) {
    // A captain: who they are, and Sign out. What they can do is in the pool.
    patch(panel, JSON.stringify(['captain', ui.captain, draft.teams[ui.captain], ui.message, Sound.on]), () => [
      h('div', { class: 'toolbar' },
        h('span', { class: 'who', style: teamStyle(ui.captain) }, 'Captain of ', h('span', { class: 'team-text' }, teamName(ui.captain))),
        h('span', { class: 'session' }, soundButton(), h('button', { type: 'button', class: 'btn', onclick: signOut }, 'Sign out'))),
      message(),
    ]);
    return;
  }
  if (ui.setup) {
    // Built once when the form opens; drawSetup redraws it when a team is added or removed.
    if (panel.dataset.key !== 'setup') { panel.dataset.key = 'setup'; drawSetup(); }
    return;
  }
  const key = JSON.stringify([draft.undo, draft.order, draft.picks.length, ui.sending, ui.message, !!ui.statsRun, Sound.on]);
  patch(panel, key, () => [
    h('div', { class: 'toolbar' },
      h('span', { class: 'who' }, 'Admin'),
      h('button', { type: 'button', class: 'btn', disabled: ui.sending || !draft.undo, title: draft.undo ? 'Undo: ' + draft.undo : 'Nothing to undo',
        onclick: () => change({ action: 'undo' }) }, 'Undo'),
      h('label', { class: 'order' }, h('span', {}, 'Pick order'),
        h('select', { disabled: ui.sending, onchange: e => change({ action: 'order', order: e.target.value }) },
          Object.entries(DRAFT.orders).map(([k, name]) => h('option', { value: k, selected: k === draft.order }, name)))),
      h('button', { type: 'button', class: 'btn', disabled: ui.sending, onclick: openSetup }, 'Teams'),
      h('button', { type: 'button', class: 'btn', disabled: ui.sending || !!ui.statsRun, title: 'Look every player up on Wise Old Man', onclick: updateStats }, ui.statsRun ? 'Updating…' : 'Update stats'),
      h('button', { type: 'button', class: 'btn danger', disabled: ui.sending || !draft.picks.length, onclick: () => {
        if (confirm('Send all ' + draft.picks.length + ' drafted players back to the pool? Teams and captains stay. Undo can bring the picks back.')) change({ action: 'reset' });
      } }, 'Reset draft'),
      sampleMode() ? h('button', { type: 'button', class: 'btn', disabled: ui.sending, onclick: () => { demoRestart(); ui.message = { text: 'Sample draft started over.' }; watcher.refresh(); } }, 'Restart sample') : '',
      h('span', { class: 'session' }, soundButton(), h('button', { type: 'button', class: 'btn', onclick: signOut }, 'Sign out'))),
    draft.undo ? h('p', { class: 'undo-hint' }, 'Undo will reverse: ' + draft.undo) : '',
    message(),
  ]);
}

function message() {
  if (ui.sending) return h('p', { class: 'message' }, 'Saving…');
  if (!ui.message) return '';
  return h('p', { class: 'message' + (ui.message.error ? ' error' : ''), role: ui.message.error ? 'alert' : 'status' }, ui.message.text);
}

function openSetup() {
  ui.setup = draft.teams.map(t => Object.assign({}, t));
  ui.message = null;
  draw();
}

function drawSetup() {
  const panel = $('#editor');
  const teams = ui.setup;
  const resize = count => {
    count = Math.max(DRAFT.minTeams, Math.min(DRAFT.maxTeams, count));
    while (teams.length < count) teams.push(Object.assign({}, draft.teams[teams.length] || draftDefaultTeam(teams.length)));
    teams.length = count;
    drawSetup();
  };
  const losing = draft.picks.filter(p => p.team >= teams.length).length;
  panel.replaceChildren(h('form', { class: 'setup', onsubmit: e => {
    e.preventDefault();
    if (losing && !confirm(losing + (losing === 1 ? ' player is' : ' players are') + ' on teams you\'re removing. They\'ll go back to the pool. Carry on?')) return;
    change({ action: 'teams', teams });
  } },
    h('h2', {}, 'Teams'),
    h('div', { class: 'count' },
      h('span', {}, 'Number of teams'),
      h('button', { type: 'button', class: 'btn small', 'aria-label': 'One fewer team', disabled: teams.length <= DRAFT.minTeams, onclick: () => resize(teams.length - 1) }, '−'),
      h('b', { 'aria-live': 'polite' }, teams.length),
      h('button', { type: 'button', class: 'btn small', 'aria-label': 'One more team', disabled: teams.length >= DRAFT.maxTeams, onclick: () => resize(teams.length + 1) }, '+')),
    h('div', { class: 'setup-rows' },
      h('div', { class: 'setup-head', 'aria-hidden': 'true' }, h('span', {}, 'Color'), h('span', {}, 'Team name'), h('span', {}, 'Captain (RSN)')),
      teams.map((t, k) => h('div', { class: 'setup-row' },
        h('input', { type: 'color', value: t.color, 'aria-label': 'Team ' + (k + 1) + ' color', oninput: e => { t.color = e.target.value; } }),
        h('input', { type: 'text', value: t.name, maxlength: DRAFT.maxTeamName, 'aria-label': 'Team ' + (k + 1) + ' name', oninput: e => { t.name = e.target.value; } }),
        h('input', { type: 'text', value: t.captain, maxlength: DRAFT.maxRsn, placeholder: 'No captain', 'aria-label': 'Team ' + (k + 1) + ' captain', spellcheck: 'false', oninput: e => { t.captain = e.target.value; } })))),
    losing ? h('p', { class: 'message error' }, losing + (losing === 1 ? ' drafted player goes' : ' drafted players go') + ' back to the pool if you save.') : '',
    h('p', { class: 'hint' }, 'A captain sits on their team from the start and isn\'t in the pool.'),
    h('div', { class: 'row' },
      h('button', { type: 'submit', class: 'btn', disabled: ui.sending }, ui.sending ? 'Saving…' : 'Save teams'),
      h('button', { type: 'button', class: 'btn', disabled: ui.sending, onclick: () => { ui.setup = null; ui.message = null; draw(); } }, 'Cancel')),
    message()));
}

function drawPool() {
  const players = pool(), clock = onClock();
  const box = $('#pool');
  if (!box.dataset.ready) {
    box.dataset.ready = '1';
    box.replaceChildren(
      h('div', { class: 'pool-head' }, h('h2', {}, 'Player pool ', h('span', { class: 'count' })),
        h('div', { class: 'pool-tools' },
          h('input', { type: 'search', placeholder: 'Find a player', 'aria-label': 'Find a player', spellcheck: 'false',
            oninput: e => { ui.search = e.target.value; drawPool(); } }),
          h('select', { class: 'sort', 'aria-label': 'Sort the pool', onchange: e => { ui.sort = e.target.value; drawPool(); } },
            SORTS.map(t => h('option', { value: t.key }, t.key ? (t.top || 'Most') + ' ' + t.sort : t.sort))))),
      h('p', { class: 'pool-hint' }),
      h('ul', { class: 'players' }));
  }
  box.querySelector('.count').textContent = '(' + players.length + ')';
  const drafting = canDraft();
  const hint = ui.editor ? 'Click a player, then Draft to add them to ' + teamName(clock ? clock.team : ui.target) + '.'
    : ui.captain < 0 ? '' : drafting ? 'Your turn: click a player, then Draft.' : 'You can draft for ' + teamName(ui.captain) + ' when it\'s your turn.';
  if (ui.selected && !players.includes(ui.selected)) ui.selected = '';
  box.querySelector('.pool-hint').textContent = hint;
  const wanted = draftKey(ui.search);
  let shown = wanted ? players.filter(p => draftKey(p).includes(wanted)) : players;
  if (ui.sort) {
    // Highest first; players without the stat go last, in the sheet's order.
    shown = shown.map((rsn, k) => ({ rsn, k, v: statValue(rsn, ui.sort) }))
      .sort((a, b) => (b.v == null ? -1 : b.v) - (a.v == null ? -1 : a.v) || a.k - b.k).map(p => p.rsn);
  }
  const team = clock ? clock.team : ui.target;
  const withStats = anyStats();
  box.classList.toggle('with-stats', withStats);
  if (!drafting) ui.selected = '';
  patch(box.querySelector('.players'), JSON.stringify([shown, drafting, ui.sending, ui.selected, team, draft.teams[team], withStats && shown.map(statsOf)]), () => {
    if (!draft.players.length) return h('li', { class: 'empty' }, 'No players yet. Add RSNs to the Players tab of the sheet.');
    if (!players.length) return h('li', { class: 'empty' }, 'Everyone has been drafted.');
    if (!shown.length) return h('li', { class: 'empty' }, 'No player matches "' + ui.search + '".');
    const inside = rsn => [
      h('span', { class: 'top' }, h('span', { class: 'rsn' }, rsn), caBadge(rsn),
        withStats ? h('span', { class: 'ehb', title: 'Efficient hours bossed' }, number(statsOf(rsn).ehb), h('small', {}, ' EHB')) : ''),
      withStats ? statLine(rsn) : ''];
    return shown.map(rsn => h('li', {}, drafting
      ? [h('button', { type: 'button', class: 'player' + (ui.selected === rsn ? ' selected' : ''), 'aria-pressed': String(ui.selected === rsn),
          disabled: ui.sending, style: teamStyle(team), onclick: () => selectPlayer(rsn) }, inside(rsn)),
        ui.selected === rsn ? h('button', { type: 'button', class: 'btn draft', disabled: ui.sending, style: teamStyle(team), onclick: () => pickPlayer(rsn) },
          'Draft to ' + teamName(team)) : '']
      : h('span', { class: 'player' }, inside(rsn))));
  });
}

function drawTeams() {
  const clock = onClock();
  const withStats = anyStats();
  // A team member: name, CA tier and EHB on one line, their other stats under it.
  const member = (rsn, extra) => h('div', { class: 'member' },
    h('div', { class: 'top' }, h('span', { class: 'rsn', title: rsn }, rsn), caBadge(rsn),
      withStats ? h('span', { class: 'ehb', title: 'Efficient hours bossed' }, number(statsOf(rsn).ehb), h('small', {}, ' EHB')) : '', extra || ''),
    withStats ? statLine(rsn) : '');
  const key = JSON.stringify([draft.teams, draft.picks, ui.editor, ui.sending, clock && clock.team, draft.order, withStats && draft.stats]);
  patch($('#teams'), key, () => draft.teams.map((t, k) => {
    const picks = draft.picks.map((p, n) => Object.assign({ n: n + 1 }, p)).filter(p => p.team === k);
    const size = picks.length + (t.captain ? 1 : 0);
    const members = (t.captain ? [t.captain] : []).concat(picks.map(p => p.rsn));
    return h('section', { class: 'panel team' + (clock && clock.team === k ? ' up' : ''), style: teamStyle(k), 'aria-label': t.name },
      h('header', {}, h('h3', {}, t.name), h('span', { class: 'size' }, size + (size === 1 ? ' player' : ' players'))),
      h('ol', {},
        t.captain ? h('li', { class: 'captain' }, h('span', { class: 'n' }, crown()), member(t.captain, !withStats && h('span', { class: 'tag' }, 'Captain'))) : '',
        picks.map(p => h('li', { class: !firstDraw && !seen.has(draftKey(p.rsn)) ? 'fresh' : '' },
          h('span', { class: 'n' }, '#' + p.n), member(p.rsn),
          ui.editor ? h('select', { class: 'move', disabled: ui.sending, 'aria-label': 'Move ' + p.rsn, onchange: e => {
            const to = e.target.value;
            if (to === 'pool') change({ action: 'unpick', rsn: p.rsn });
            else if (to !== '') change({ action: 'move', rsn: p.rsn, team: Number(to) });
          } }, h('option', { value: '' }, 'Move'),
            draft.teams.map((o, j) => (j === k ? '' : h('option', { value: j }, 'To ' + o.name))),
            h('option', { value: 'pool' }, 'Back to pool')) : '')),
        !picks.length && !t.captain ? h('li', { class: 'empty' }, 'No players yet') : ''),
      withStats && members.length ? teamTotals(members) : '');
  }));
}

// A team's averages, GM count, clue and raid totals, so everyone can see how balanced the teams are.
function teamTotals(members) {
  const all = members.map(statsOf);
  const sum = key => (all.some(s => s[key] != null) ? all.reduce((n, s) => n + (s[key] || 0), 0) : null);
  const avg = key => {
    const has = all.filter(s => s[key] != null);
    return has.length ? sum(key) / has.length : null;
  };
  const ca = all.filter(s => s.ca);
  const caAvg = ca.length ? CA_TIERS[Math.round(ca.reduce((n, s) => n + CA_TIERS.indexOf(s.ca), 0) / ca.length)] : '';
  return h('footer', { class: 'totals' },
    h('p', {}, h('span', {}, 'Total EHB ', h('b', {}, number(sum('ehb')))), caAvg ? h('span', {}, 'Avg CA ', h('b', {}, caAvg)) : '',
      h('span', { title: 'Grandmaster Combat Achievements' }, 'GMs ', h('b', {}, number(all.filter(s => s.ca === 'Grandmaster').length)))),
    h('p', { class: 'raids' }, h('span', {}, 'Avg Cmb ', h('b', {}, number(avg('cmb')))),
      RAIDS.map(t => h('span', {}, t.label + ' ', h('b', {}, number(sum(t.key))))),
      h('span', {}, 'Avg Slayer ', h('b', {}, number(avg('slayer')))), h('span', {}, 'Clues ', h('b', {}, number(sum('clues'))))));
}

function drawLog() {
  const key = JSON.stringify([draft.picks, draft.teams.map(t => [t.name, t.color])]);
  patch($('#log'), key, () => [
    h('h2', {}, 'Pick order'),
    draft.picks.length
      ? h('ol', { class: 'log' }, draft.picks.map((p, k) => h('li', { style: teamStyle(p.team) },
        h('span', { class: 'n' }, k + 1), h('span', { class: 'rsn' }, p.rsn), h('span', { class: 'team-text' }, teamName(p.team)))))
      : h('p', { class: 'empty' }, 'No picks yet.'),
  ]);
}

// ---------------------------------------------------------------- start

document.title = SITE.title;
$('.masthead h1').textContent = SITE.title;
$('.tagline').textContent = SITE.tagline;
if (Pass.get()) setRole(Pass.role());
const watcher = watchDraft((fresh, info) => {
  if (fresh) draft = fresh;
  status = info;
  draw();
});
// A tab with a phrase but no role yet (signed in before captains existed) asks the sheet who it is.
if (Pass.get() && !Pass.role()) change({ action: 'login' });
