'use strict';
// Draft sounds, made in the browser with Web Audio (no sound files). Off until someone turns them on: browsers only
// play sound after a click on the page, so the Sound button doubles as that click.

const Sound = (() => {
  const KEY = 'team-draft-sound';
  let ctx = null, out = null;
  let on = false;
  try { on = localStorage.getItem(KEY) === 'on'; } catch {}

  function ready() {
    if (!on) return false;
    if (!ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      ctx = new Ctx();
      out = ctx.createGain();
      out.gain.value = 0.5;
      out.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return true;
  }
  // A saved "on" from last visit needs one click on the page before the browser lets it play.
  document.addEventListener('pointerdown', () => { if (on) ready(); }, { once: true });

  // One note: frequency f, starting `at` seconds from now, fading out over dur.
  function tone(f, at, dur, type, peak, attack) {
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
    return { o, t };
  }

  const sounds = {
    // A ship's bell: a few out-of-tune partials with a long fade.
    bell(at) {
      [[1, 0.3, 2.2], [2.01, 0.12, 1.4], [2.76, 0.1, 1], [5.4, 0.05, 0.5]].forEach(([m, peak, dur]) => tone(660 * m, at, dur, 'sine', peak, 0.003));
    },
    // Four rising notes: C, E, G, high C.
    fanfare(at) {
      [[0, 0, 0.13], [4, 0.13, 0.13], [7, 0.26, 0.13], [12, 0.39, 0.5]].forEach(([n, d, len]) => {
        const f = 523.25 * Math.pow(2, n / 12);
        tone(f, at + d, len + 0.05, 'square', 0.09, 0.01);
        tone(f / 2, at + d, len + 0.05, 'triangle', 0.12, 0.01);
      });
    },
    // A quick upward blip, three semitones up from the base pitch.
    bubble(at) {
      const up = Math.pow(2, 3 / 12), { o, t } = tone(400 * up, at, 0.12, 'sine', 0.35, 0.005);
      o.frequency.exponentialRampToValueAtTime(1300 * up, t + 0.09);
    },
  };

  return {
    get on() { return on; },
    toggle() {
      on = !on;
      try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch {}
      if (on && ready()) sounds.bubble(0);   // a little blip, so you know it works
    },
    // Plays a sound by name, `at` seconds from now.
    play(name, at = 0) { if (ready()) sounds[name](at); },
  };
})();
