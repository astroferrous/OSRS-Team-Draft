'use strict';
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
