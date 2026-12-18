'use strict';
// Talks to the draft sheet: reads the draft for everyone, and sends an editor's changes with the passphrase.

const CACHE_KEY = 'team-draft';
const PASS_KEY = 'team-draft-pass';

const sampleMode = () => !SITE.sheetUrl;

function savedDraft() {
  try {
    const copy = JSON.parse(localStorage.getItem(CACHE_KEY));
    return copy && copy.draft && Array.isArray(copy.draft.picks) ? copy : null;
  } catch { return null; }
}

function rememberDraft(draft) {
  if (sampleMode()) return;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ draft, at: Date.now() })); } catch {}
}

function checkAnswer(answer) {
  if (!answer || typeof answer !== 'object') throw new Error('the sheet sent something unexpected');
  if (Array.isArray(answer.picks) && Array.isArray(answer.teams)) return answer;
  throw new Error(answer.error || 'the sheet sent something unexpected');
}

async function readJson(response) {
  if (!response.ok) throw new Error('the sheet answered ' + response.status);
  try { return await response.json(); } catch { throw new Error('the sheet sent a page instead of the draft. Check the Web app is shared with Anyone.'); }
}

async function fetchDraft() {
  if (sampleMode()) return demoGet();
  const response = await fetch(SITE.sheetUrl, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(30000) });
  return checkAnswer(await readJson(response));
}

// Sends one change. The body is plain text, so the browser sends it straight to Apps Script without a CORS check.
async function sendChange(request) {
  if (sampleMode()) return demoPost(request);
  const response = await fetch(SITE.sheetUrl, {
    method: 'POST', credentials: 'omit', body: JSON.stringify(request), signal: AbortSignal.timeout(45000),
  });
  const answer = await readJson(response);
  if (!answer || typeof answer !== 'object') throw new Error('the sheet sent something unexpected');
  return answer;   // a wrong passphrase comes back with no draft in it
}

const Pass = {
  get() { try { return sessionStorage.getItem(PASS_KEY) || ''; } catch { return ''; } },
  set(value) { try { sessionStorage.setItem(PASS_KEY, value); } catch {} },
  clear() { try { sessionStorage.removeItem(PASS_KEY); sessionStorage.removeItem(PASS_KEY + '-role'); } catch {} },
  // Who the sheet said the phrase belongs to: { admin: true } or { captain: k }. Only decides what the page shows;
  // the sheet checks the phrase again on every change.
  role() { try { return JSON.parse(sessionStorage.getItem(PASS_KEY + '-role')) || null; } catch { return null; } },
  setRole(role) { try { sessionStorage.setItem(PASS_KEY + '-role', JSON.stringify(role)); } catch {} },
};

// Calls render(draft, status) with the saved copy, then the sheet's draft, again every refreshSeconds, and whenever
// the tab comes back into view. Returns refresh(), and pause(on) to hold refreshes while a change is being sent.
function watchDraft(render) {
  let busy = false, held = false, epoch = 0;
  const copy = savedDraft();
  if (copy && !sampleMode()) render(copy.draft, { at: copy.at, saved: true });
  async function refresh() {
    if (busy || held) return;
    busy = true;
    const started = epoch;
    try {
      const draft = await fetchDraft();
      // A change sent while this was loading has a newer draft than this one, so this one is dropped.
      if (!held && started === epoch) { render(draft, { at: Date.now() }); rememberDraft(draft); }
    } catch (error) {
      const last = savedDraft();
      if (started === epoch) render(last ? last.draft : null, { at: last && last.at, error: error.name === 'TimeoutError' ? 'the sheet took too long to answer' : error.message });
    } finally {
      busy = false;
    }
  }
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, Math.max(5, SITE.refreshSeconds) * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  return { refresh, pause(on) { held = on; epoch++; } };
}
