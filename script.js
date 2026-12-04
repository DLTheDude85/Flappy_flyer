/* =====================================================================
   FLAPPY FLYER — script.js
   ---------------------------------------------------------------------
   What this file does (top to bottom):
     1. Settings + small helpers (storage, sound, vibration)
     2. Game state (the flyer, the gates, the score)
     3. Physics: one call to step(dt) moves everything forward in time
     4. Drawing the sky on the <canvas>
     5. Input: tap / click / keyboard
     6. Overlay card, HUD, scoreboard, buttons, and start-up

   Coordinates: the sky is a fixed "logical" size of 360 x 560 units.
   The canvas is scaled to fit the screen, so the same numbers work on
   a phone and on a desktop.

   How the game works: gravity pulls the flyer down all the time; each
   tap/press gives it a little upward push ("flap"). Gates (pairs of
   pillars with a gap) scroll toward you. Fly through the gap to score a
   point. Touch a pillar or the ground and the run is over.
   ===================================================================== */
(() => {
  'use strict';

  /* ---------------------------------------------------------------
     1. SETTINGS
     --------------------------------------------------------------- */
  const W = 360, H = 560;            // logical sky size
  const GROUND = 70;                 // height of the ground strip at the bottom
  const FLOOR = H - GROUND;          // y where the ground starts
  const FX = 96;                     // the flyer's fixed x position (the world scrolls past it)
  const FR = 11;                     // flyer hit-circle radius (a little smaller than it looks = forgiving)
  const GRAVITY = 1500;              // downward pull (units/second²)
  const FLAP_V = -430;               // upward speed given by one flap
  const MAX_FALL = 720;              // terminal falling speed
  const PILLAR_W = 58;               // gate pillar width
  const GAP_MARGIN = 54;             // keeps every gap this far from the ceiling and the ground
  const MAX_GAP_SHIFT = 190;         // how far the next gap may be above/below the last one (keeps every gate reachable)

  // Difficulty: gap = the opening you fly through, speed = how fast gates come (units/second),
  // spacing = distance between gates.
  const DIFFS = {
    easy:   { gap: 180, speed: 130, spacing: 220, label: 'Easy' },
    normal: { gap: 155, speed: 150, spacing: 210, label: 'Normal' },
    hard:   { gap: 135, speed: 175, spacing: 200, label: 'Hard' }
  };

  // Medals shown on the game-over card.
  const MEDALS = [[50, '🥇 Gold'], [25, '🥈 Silver'], [10, '🥉 Bronze']];

  // The sky changes colour every 10 points: day → sunset → mint night.
  const THEMES = [
    { top: '#1b3a7a', bottom: '#0e1b3d', pillar: '#4f8cff', cap: '#8fb4ff' },
    { top: '#5a2a66', bottom: '#1c1033', pillar: '#ff6b9a', cap: '#ffa3c2' },
    { top: '#124650', bottom: '#08202a', pillar: '#2ea87a', cap: '#5ee6a8' }
  ];
  const COL = { plane: '#ffffff', planeShade: '#c9d6f5', ground: '#1a2542', stripe: '#24335c', text: '#e8eefc' };

  /* ---------------------------------------------------------------
     Tiny helpers
     --------------------------------------------------------------- */
  const $ = id => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = (a, b) => a + Math.random() * (b - a);

  // Safe localStorage wrapper: private browsing or blocked storage must never break the game.
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  };

  // Build a DOM element in one line: el('div','cls','text').
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  /* ---------------------------------------------------------------
     SOUND — made with the Web Audio API (no sound files needed).
     The AudioContext is created lazily on the first tap/click, because
     browsers only allow audio after a user gesture.
     --------------------------------------------------------------- */
  let actx = null;
  let soundOn = true;
  function audio() {
    if (!actx) {
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
    }
    if (actx && actx.state === 'suspended') actx.resume();
    return actx;
  }
  // Play one short beep: freq (Hz), dur (s), options for wave type, volume, delay and pitch slide.
  function tone(freq, dur, o = {}) {
    if (!soundOn) return;
    const a = audio(); if (!a) return;
    const t0 = a.currentTime + (o.delay || 0);
    const osc = a.createOscillator(), g = a.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.08, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(a.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }
  const sfx = {
    flap()  { tone(380, 0.09, { type: 'triangle', vol: 0.08, slide: 620 }); },          // quick rising "whoop"
    point() { tone(880, 0.08, { type: 'sine', vol: 0.09 }); tone(1180, 0.1, { type: 'sine', vol: 0.09, delay: 0.07 }); },
    crash() { tone(220, 0.3, { type: 'sawtooth', vol: 0.09, slide: 60 }); },
    best()  { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.14, { type: 'triangle', delay: i * 0.1, vol: 0.1 })); }
  };
  // Short vibration on phones that support it (ignored elsewhere).
  const buzz = ms => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* ignore */ } };
  // Unlock audio on the very first touch/click.
  document.addEventListener('pointerdown', () => audio(), { once: true });

  /* ---------------------------------------------------------------
     Saved data: your choices (difficulty, sound) and the scoreboard.
     Best scores are kept separately for each difficulty.
     --------------------------------------------------------------- */
  const prefs = Object.assign({ diff: 'normal', sound: true }, store.get('flyer-prefs', {}));
  const data  = Object.assign({ best: {}, games: 0, gates: 0 }, store.get('flyer-data', {}));
  if (!DIFFS[prefs.diff]) prefs.diff = 'normal';
  if (!data.best || typeof data.best !== 'object') data.best = {};     // protects against odd saved data
  for (const k of Object.keys(DIFFS)) data.best[k] = Number(data.best[k]) || 0;
  soundOn = prefs.sound !== false;
  const savePrefs = () => store.set('flyer-prefs', prefs);
  const saveData  = () => store.set('flyer-data', data);
  const diff = () => DIFFS[prefs.diff];

  /* ---------------------------------------------------------------
     2. GAME STATE
     status: 'ready' (menu card) · 'wait' (hovering, waiting for your first tap) · 'playing'
             'paused' · 'dying' (crashed, falling to the ground) · 'over' (result card shown)
     --------------------------------------------------------------- */
  const S = {
    status: 'ready',
    score: 0,
    y: FLOOR / 2, vy: 0,        // the flyer's height and vertical speed
    gates: [],                  // each: {x, gapY (centre of the gap), passed}
    clouds: [],                 // background decoration: {x, y, s}
    parts: [],                  // feather/spark particles
    groundX: 0,                 // scroll position of the ground stripes
    t: 0,                       // running clock (for the gentle hover bob)
    shake: 0,
    overAt: 0,                  // seconds since the crash (we wait a moment before showing the card)
    lastGapY: FLOOR / 2,        // where the previous gap was (to keep the next one reachable)
    pausedFrom: 'playing',
    newBest: false
  };

  /* ---------------------------------------------------------------
     3. PHYSICS
     --------------------------------------------------------------- */
  // Create a new gate off the right edge of the screen.
  function addGate(x) {
    const g = diff().gap;
    const lo = GAP_MARGIN + g / 2, hi = FLOOR - GAP_MARGIN - g / 2;
    // Pick a random gap position, but not too far from the previous one.
    const gapY = clamp(rnd(S.lastGapY - MAX_GAP_SHIFT, S.lastGapY + MAX_GAP_SHIFT), lo, hi);
    S.lastGapY = gapY;
    S.gates.push({ x, gapY, passed: false });
  }

  // Burst of little feathers/sparks at (x,y).
  function burst(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, Math.PI * 2), sp = rnd(40, 220);
      S.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rnd(0.3, 0.7), max: 0.7, color });
    }
  }

  // One flap: set the upward speed (this replaces the current speed, so every flap feels the same).
  function flap() {
    if (S.status === 'wait') { S.status = 'playing'; updateButtons(); startLoop(); }
    if (S.status !== 'playing') return;
    S.vy = FLAP_V;
    sfx.flap(); buzz(6);
    burst(FX - 8, S.y + 6, 3, '#ffffff');
  }

  // Does the flyer's circle touch this rectangle?
  function circleHitsRect(cx, cy, r, rx, ry, rw, rh) {
    const nx = clamp(cx, rx, rx + rw), ny = clamp(cy, ry, ry + rh);
    return (cx - nx) * (cx - nx) + (cy - ny) * (cy - ny) < r * r;
  }

  // Crash: stop scrolling, let the flyer tumble to the ground, and show the result when it lands.
  function crash() {
    if (S.status !== 'playing') return;
    S.status = 'dying';
    S.overAt = 0;
    S.vy = Math.min(S.vy, -120);                    // a little bounce up before falling
    S.shake = 0.3;
    sfx.crash(); buzz(60);
    burst(FX, S.y, 18, '#ffffff');
    updateButtons();
  }

  // Advance the game by dt seconds. Called ~60 times per second while something is moving.
  function step(dt) {
    S.t += dt;
    const sp = diff().speed;

    if (S.status === 'wait') {                       // gentle hover before the first tap
      S.y = FLOOR / 2 + Math.sin(S.t * 4) * 8;
      S.vy = 0;
      return;
    }

    // Gravity and movement (also applies while 'dying' so the flyer falls).
    if (S.status === 'playing' || S.status === 'dying') {
      S.vy = Math.min(MAX_FALL, S.vy + GRAVITY * dt);
      S.y += S.vy * dt;
      if (S.y < FR) { S.y = FR; if (S.vy < 0) S.vy = 0; }                          // the ceiling just stops you
    }

    if (S.status === 'dying') {
      if (S.y >= FLOOR - FR) { S.y = FLOOR - FR; S.vy = 0; }
      S.overAt += dt;
      if (S.y >= FLOOR - FR && S.overAt > 0.45) showOver();                         // landed (and a short pause)
      return;
    }
    if (S.status !== 'playing') return;

    // World scrolls left.
    S.groundX = (S.groundX + sp * dt) % 28;
    for (const c of S.clouds) { c.x -= c.s * dt; if (c.x < -60) { c.x = W + 40; c.y = rnd(30, FLOOR - 160); } }
    for (const g of S.gates) g.x -= sp * dt;
    // Remove gates that left the screen; add new ones when there's room.
    while (S.gates.length && S.gates[0].x + PILLAR_W < -10) S.gates.shift();
    const last = S.gates[S.gates.length - 1];
    if (!last || last.x <= W - diff().spacing) addGate((last ? last.x : W) + diff().spacing);

    // Score + collisions.
    const half = diff().gap / 2;
    for (const g of S.gates) {
      if (!g.passed && g.x + PILLAR_W < FX - FR) {            // the flyer is fully past this gate
        g.passed = true; S.score++; data.gates++;
        sfx.point();
        updateHud();
      }
      if (circleHitsRect(FX, S.y, FR, g.x, 0, PILLAR_W, g.gapY - half) ||
          circleHitsRect(FX, S.y, FR, g.x, g.gapY + half, PILLAR_W, FLOOR - (g.gapY + half))) { crash(); return; }
    }
    if (S.y + FR >= FLOOR) { S.y = FLOOR - FR; crash(); }       // hit the ground
  }

  // Particles and screen shake keep animating in every state (cheap).
  function stepFx(dt) {
    for (let i = S.parts.length - 1; i >= 0; i--) {
      const p = S.parts[i];
      p.life -= dt; p.vy += 400 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.life <= 0) S.parts.splice(i, 1);
    }
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt);
  }

  /* ---------------------------------------------------------------
     4. DRAWING
     The canvas is resized to fit its wrapper, and scaled by devicePixelRatio
     so lines stay crisp on retina/phone screens. In tests (no canvas support) ctx is null and we skip drawing.
     --------------------------------------------------------------- */
  const canvas = $('board');
  const ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  let scale = 1;       // canvas pixels per logical unit

  function resize() {
    const wrap = $('boardWrap');
    const cssW = wrap.clientWidth || 360;
    const cssH = Math.round(cssW * H / W);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.style.height = cssH + 'px';
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    scale = canvas.width / W;
    draw();
  }

  // Filled rounded rectangle helper (uses the current fillStyle).
  function roundRect(x, y, w, h, r) {
    if (h <= 0 || w <= 0) return;
    r = Math.min(r, h / 2, w / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fill();
  }

  // The paper-plane flyer, tilted by how fast it is rising/falling.
  function drawFlyer() {
    ctx.save();
    ctx.translate(FX, S.y);
    ctx.rotate(clamp(S.vy * 0.0016, -0.5, 1.1));
    ctx.fillStyle = COL.plane;                       // main wing
    ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-13, -11); ctx.lineTo(-7, 0); ctx.lineTo(-13, 11); ctx.closePath(); ctx.fill();
    ctx.fillStyle = COL.planeShade;                  // lower fold, a bit darker for depth
    ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-7, 0); ctx.lineTo(-13, 11); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function draw() {
    if (!ctx) return;
    const th = THEMES[Math.floor(S.score / 10) % THEMES.length];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = th.bottom; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (S.shake > 0) ctx.translate(rnd(-3, 3) * (S.shake / 0.3), rnd(-3, 3) * (S.shake / 0.3));

    // Sky gradient.
    const g = ctx.createLinearGradient(0, 0, 0, FLOOR);
    g.addColorStop(0, th.top); g.addColorStop(1, th.bottom);
    ctx.fillStyle = g; ctx.fillRect(-10, -10, W + 20, FLOOR + 10);

    // Soft clouds (slow, pale blobs).
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    for (const c of S.clouds) { ctx.beginPath(); ctx.ellipse(c.x, c.y, 34, 12, 0, 0, Math.PI * 2); ctx.ellipse(c.x + 20, c.y - 8, 22, 10, 0, 0, Math.PI * 2); ctx.fill(); }

    // Gates: a top pillar and a bottom pillar with a rounded cap facing the gap.
    const half = diff().gap / 2;
    for (const gt of S.gates) {
      const topH = gt.gapY - half, botY = gt.gapY + half;
      ctx.fillStyle = th.pillar;
      roundRect(gt.x, -20, PILLAR_W, topH + 20, 8);
      roundRect(gt.x, botY, PILLAR_W, FLOOR - botY + 20, 8);
      ctx.fillStyle = th.cap;                                    // lighter caps at the gap edges
      roundRect(gt.x - 4, topH - 14, PILLAR_W + 8, 14, 6);
      roundRect(gt.x - 4, botY, PILLAR_W + 8, 14, 6);
    }

    // Ground with moving stripes (they scroll to show speed).
    ctx.fillStyle = COL.ground; ctx.fillRect(-10, FLOOR, W + 20, GROUND + 10);
    ctx.fillStyle = COL.stripe;
    for (let x = -28 - S.groundX; x < W + 28; x += 28) {
      ctx.beginPath(); ctx.moveTo(x, FLOOR); ctx.lineTo(x + 14, FLOOR); ctx.lineTo(x + 6, FLOOR + 12); ctx.lineTo(x - 8, FLOOR + 12); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = th.cap; ctx.fillRect(-10, FLOOR, W + 20, 3);

    drawFlyer();

    // Particles.
    for (const p of S.parts) {
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.color; ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;

    // Big score at the top while playing; a hint while waiting.
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (S.status === 'playing' || S.status === 'dying') {
      ctx.font = '800 54px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(String(S.score), W / 2, 70);
    } else if (S.status === 'wait') {
      ctx.font = '700 18px system-ui, sans-serif'; ctx.fillStyle = COL.text;
      ctx.fillText('Tap, click or press Space to flap', W / 2, FLOOR / 2 + 80);
    }
  }

  /* ---------------------------------------------------------------
     Animation loop. It only runs while something is moving, so the page uses no battery on a menu or when paused.
     --------------------------------------------------------------- */
  let raf = 0, lastT = 0;
  function frame(t) {
    raf = 0;
    const dt = Math.min(0.033, (t - lastT) / 1000 || 0);   // cap dt so a lag spike can't teleport the flyer
    lastT = t;
    if (S.status === 'wait' || S.status === 'playing' || S.status === 'dying') step(dt);
    stepFx(dt);
    draw();
    if (S.status === 'wait' || S.status === 'playing' || S.status === 'dying' || S.parts.length || S.shake > 0) raf = requestAnimationFrame(frame);
  }
  function startLoop() {
    if (raf || !window.requestAnimationFrame) return;
    lastT = performance.now();
    raf = requestAnimationFrame(frame);
  }

  /* ---------------------------------------------------------------
     5. INPUT
     --------------------------------------------------------------- */
  // Tap or click on the sky = flap. (pointerdown reacts instantly, with no 300ms mobile delay.)
  canvas.addEventListener('pointerdown', e => { e.preventDefault(); flap(); });

  // Keyboard: Space, ↑ or W flap. P pauses. Enter starts from the menu.
  document.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    // Space on a focused button should just press that button (avoids acting twice).
    if (k === ' ' && e.target.tagName === 'BUTTON') return;
    if (k === ' ' || k === 'arrowup' || k === 'w') {
      e.preventDefault();
      if (e.repeat) return;                                  // holding the key doesn't auto-flap
      if (S.status === 'ready') startGame(); else flap();
      return;
    }
    if (k === 'p') { e.preventDefault(); togglePause(); return; }
    if (k === 'enter' && S.status === 'ready') startGame();
  });
  // Pause automatically if the tab is hidden, so a phone call never ends a good run.
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });

  /* ---------------------------------------------------------------
     6. OVERLAY, HUD, SCOREBOARD, BUTTONS
     --------------------------------------------------------------- */
  const overlay = $('overlay');
  function hideOverlay() { overlay.hidden = true; overlay.textContent = ''; }
  // Show a card over the sky. buttons: [{label, fn, alt}]
  function showOverlay(title, lines, buttons) {
    overlay.textContent = '';
    overlay.appendChild(el('h3', '', title));
    lines.forEach(l => overlay.appendChild(el('p', '', l)));
    const row = el('div', 'row');
    buttons.forEach(b => {
      const btn = el('button', 'btn' + (b.alt ? ' alt' : ''), b.label);
      btn.addEventListener('click', b.fn);
      row.appendChild(btn);
    });
    overlay.appendChild(row);
    overlay.hidden = false;
  }

  function showReady() {
    const chips = el('div', 'chips');
    [diff().label, 'Gap ' + diff().gap].forEach(t => chips.appendChild(el('span', '', t)));
    showOverlay('Ready?', ['Tap to flap. Fly through the gaps between the pillars — don’t touch anything!'], [{ label: 'Start', fn: startGame }]);
    overlay.insertBefore(chips, overlay.querySelector('p'));
  }
  function showPaused() {
    showOverlay('Paused', ['Take a breath — your flyer is waiting.'], [
      { label: 'Resume', fn: resumeGame },
      { label: 'Restart', fn: () => newGame(false), alt: true }
    ]);
  }
  // Result card after a crash: score, medal, and whether it's a new best.
  function showOver() {
    S.status = 'over';
    data.games++;
    S.newBest = S.score > data.best[prefs.diff];
    if (S.newBest) { data.best[prefs.diff] = S.score; sfx.best(); }
    saveData();
    const medal = (MEDALS.find(m => S.score >= m[0]) || [0, ''])[1];
    updateHud(); updateStats(); updateButtons();
    showOverlay(S.score === 0 ? 'Oops!' : 'Nice flying!', [
      'Score: ' + S.score + (S.newBest && S.score > 0 ? ' — new best! 🎉' : ''),
      'Best (' + diff().label + '): ' + data.best[prefs.diff],
      medal ? 'Medal: ' + medal : 'Score 10 for a bronze medal.'
    ], [{ label: 'Play again', fn: () => newGame(true) }]);
  }

  // Top tiles: score, best for this difficulty, difficulty name.
  function updateHud() {
    $('score').textContent = S.score;
    $('best').textContent = Math.max(data.best[prefs.diff], 0);
    $('mode').textContent = diff().label;
  }
  // Saved scoreboard tiles.
  function updateStats() {
    const box = $('stats'); box.textContent = '';
    [['Best (' + diff().label + ')', data.best[prefs.diff]], ['Runs', data.games], ['Gates passed', data.gates]].forEach(([label, val]) => {
      const t = el('div', 'stat'); t.appendChild(el('span', '', label)); t.appendChild(el('b', '', String(val))); box.appendChild(t);
    });
  }
  // Button labels and the pressed state of the pickers.
  function updateButtons() {
    const labels = { ready: 'Start', wait: 'Flap!', playing: 'Pause', dying: 'Pause', paused: 'Resume', over: 'Start' };
    $('startBtn').textContent = labels[S.status] || 'Start';
    $('hintText').textContent = 'Tap or click the sky, or press Space / ↑ / W, to flap. Fly through the gaps. P = pause.';
    $('soundBtn').setAttribute('aria-pressed', String(soundOn));
    $('soundBtn').textContent = soundOn ? '🔊 Sound' : '🔇 Muted';
    document.querySelectorAll('#diffSeg button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.diff === prefs.diff)));
  }

  /* ---------------------------------------------------------------
     Game flow
     --------------------------------------------------------------- */
  // Reset everything. If autoStart is true, go straight to the hovering "tap to start" state; otherwise show the Ready card.
  function newGame(autoStart) {
    S.score = 0; S.vy = 0; S.y = FLOOR / 2;
    S.gates.length = 0; S.parts.length = 0; S.shake = 0; S.groundX = 0; S.t = 0; S.newBest = false;
    S.lastGapY = FLOOR / 2;
    // Scatter a few background clouds.
    S.clouds = [0, 1, 2, 3, 4].map(i => ({ x: rnd(0, W), y: rnd(30, FLOOR - 160), s: 10 + i * 4 }));
    // The first gate appears a little way off so you have time to get ready.
    addGate(W + 40);
    S.status = 'ready';
    updateHud(); updateButtons(); draw();
    if (autoStart) startGame(); else showReady();
  }
  function startGame() {
    audio();
    hideOverlay();
    S.status = 'wait';
    updateButtons(); draw(); startLoop();
  }
  function pauseGame() {
    if (S.status !== 'playing' && S.status !== 'wait') return;
    S.pausedFrom = S.status;
    S.status = 'paused';
    updateButtons(); showPaused(); draw();
  }
  function resumeGame() {
    if (S.status !== 'paused') return;
    S.status = S.pausedFrom || 'playing';
    hideOverlay(); updateButtons(); startLoop();
  }
  function togglePause() {
    if (S.status === 'paused') resumeGame();
    else pauseGame();
  }

  /* ---------------------------------------------------------------
     Button wiring
     --------------------------------------------------------------- */
  $('startBtn').addEventListener('click', () => {
    if (S.status === 'ready') startGame();
    else if (S.status === 'over') newGame(true);
    else if (S.status === 'wait') flap();
    else if (S.status === 'dying') { /* ignore: the result card appears in a moment */ }
    else togglePause();
  });
  $('newBtn').addEventListener('click', () => newGame(false));
  $('soundBtn').addEventListener('click', () => {
    soundOn = !soundOn; prefs.sound = soundOn; savePrefs(); updateButtons();
    if (soundOn) sfx.point();
  });
  // Difficulty picker: changing it restarts the game (gaps and speed would no longer match).
  $('diffSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    prefs.diff = b.dataset.diff; savePrefs(); newGame(false);
  });
  // Reset scoreboard (asks first so a stray tap can't wipe your record).
  $('resetScores').addEventListener('click', () => {
    if (!window.confirm('Reset your best scores, runs and gates passed?')) return;
    for (const k of Object.keys(DIFFS)) data.best[k] = 0;
    data.games = data.gates = 0; saveData(); updateStats(); updateHud();
  });
  window.addEventListener('resize', resize);

  /* ---------------------------------------------------------------
     START-UP
     --------------------------------------------------------------- */
  updateStats();
  newGame(false);
  resize();
})();
