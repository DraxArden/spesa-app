/* Il gattino di casa, in pixel art: ogni tanto sbuca, si stiracchia, rincorre una mela o un gomitolo,
   dà zampate alle icone o si fa un pisolino. I fotogrammi sono in img/gattino.png (celle 64×48). */
'use strict';
(() => {
  const SHEET = 'img/gattino.png', CELLS = 18, CW = 64, CH = 48, SC = 2;
  const W = CW * SC, H = CH * SC;          // 128×96 sullo schermo
  const GROUND = 45 * SC;                  // le zampe poggiano qui (dall'alto della cella)
  const PAW = { x: 48 * SC, y: 33.5 * SC }; // punta della zampa nel fotogramma della zampata
  const F = { walk: [0, 1, 2, 3], run: [4, 5], stand: 6, blink: 7, stretch: 8, raise: 9, swipe: 10, happy: 11, sleep: [12, 13, 14, 15], apple: 16, yarn: 17 };

  const css = document.createElement('style');
  css.textContent = `
  #cat-layer{position:fixed;inset:0;pointer-events:none;z-index:8;overflow:hidden}
  .kitty,.k-toy{position:absolute;left:0;top:0;width:${W}px;height:${H}px}
  .kitty{pointer-events:auto;cursor:pointer;transition:opacity .6s}
  .k-spr{width:100%;height:100%;background:url(${SHEET}) 0 0/${CELLS * W}px ${H}px no-repeat;image-rendering:pixelated;image-rendering:crisp-edges}
  .kitty.left .k-spr{transform:scaleX(-1)}
  .k-toy .k-spr{transform-origin:${32 * SC}px ${39 * SC}px}
  .k-bubble{position:absolute;background:#fff;color:#3B2E28;font:800 14px Nunito,sans-serif;padding:5px 11px;border-radius:12px;box-shadow:0 3px 0 rgba(60,40,30,.2);white-space:nowrap;animation:slidein .25s}
  .cat-hit{animation:cat-hit .45s ease}
  @keyframes cat-hit{25%{transform:rotate(-14deg) scale(1.08)}55%{transform:rotate(10deg)}80%{transform:rotate(-4deg)}}`;
  document.head.appendChild(css);
  new Image().src = SHEET; // precarica

  const layer = document.createElement('div');
  layer.id = 'cat-layer';
  document.body.appendChild(layer);

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);
  let busy = false;

  const show = (spr, i) => { spr.style.backgroundPosition = `${-i * W}px 0`; };
  function play(el, frames, fps) {
    clearInterval(el._t);
    el._anim = [frames, fps];
    const list = Array.isArray(frames) ? frames : [frames];
    let k = 0;
    show(el._spr, list[0]);
    if (list.length > 1) el._t = setInterval(() => { k = (k + 1) % list.length; show(el._spr, list[k]); }, 1000 / fps);
  }
  const STAND = [6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 7, 6, 7, 6, 6, 6];

  function makeCat() {
    const el = document.createElement('div');
    el.className = 'kitty';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', 'Il gattino di casa');
    el._spr = document.createElement('div');
    el._spr.className = 'k-spr';
    el.appendChild(el._spr);
    el.addEventListener('click', (e) => { e.stopPropagation(); meow(el); });
    layer.appendChild(el);
    return el;
  }
  const place = (el, x, y) => { el.style.transform = `translate(${x}px,${y}px)`; el._x = x; el._y = y; };
  async function move(el, x, y, speed = 110, easing = 'linear') {
    const d = Math.hypot(x - el._x, y - el._y);
    const a = el.animate([{ transform: `translate(${el._x}px,${el._y}px)` }, { transform: `translate(${x}px,${y}px)` }],
      { duration: Math.max(200, (d / speed) * 1000), easing, fill: 'forwards' });
    await a.finished;
    place(el, x, y);
    a.cancel();
  }
  function meow(el) {
    const b = document.createElement('div');
    b.className = 'k-bubble';
    b.textContent = el._sleeping ? 'zzz… miao' : ['miao!', 'mrrr…', 'prrr ♥', 'miao?'][Math.floor(Math.random() * 4)];
    const r = el.getBoundingClientRect();
    b.style.left = Math.max(8, Math.min(innerWidth - 90, r.left + r.width / 2 - 30)) + 'px';
    b.style.top = Math.max(8, r.top + 2) + 'px';
    layer.appendChild(b);
    const prev = el._anim;
    if (!el._sleeping) play(el, F.happy);
    setTimeout(() => { b.remove(); if (!el._sleeping && el.isConnected && prev) play(el, ...prev); }, 1300);
  }
  // riga su cui cammina: sopra la barra in basso, se c'è
  const groundTop = () => innerHeight - GROUND - (document.querySelector('.pillnav, .bottom-actions') ? 92 : 20);
  const done = (el) => { clearInterval(el._t); el.remove(); };

  // 1. sbuca dal bordo in basso, si guarda intorno e torna giù
  async function peek() {
    const el = makeCat();
    const right = Math.random() < 0.5;
    if (right) el.classList.add('left'); // sul lato destro guarda verso il centro
    const x = right ? innerWidth - W + rnd(0, 20) : rnd(-20, 0);
    play(el, STAND, 8);
    place(el, x, innerHeight + 4);
    await move(el, x, innerHeight - 31 * SC, 70, 'ease-out');
    await wait(1300);
    el.classList.toggle('left');
    await wait(1000);
    el.classList.toggle('left');
    await wait(900);
    await move(el, x, innerHeight + 4, 100, 'ease-in');
    done(el);
  }

  // 2. entra camminando, si stiracchia sbadigliando, se ne va
  async function stretch() {
    const el = makeCat();
    const y = groundTop();
    const fromLeft = Math.random() < 0.5;
    if (!fromLeft) el.classList.add('left');
    const stop = fromLeft ? rnd(innerWidth * 0.1, innerWidth * 0.4) : rnd(innerWidth * 0.25, innerWidth * 0.55);
    place(el, fromLeft ? -W : innerWidth, y);
    play(el, F.walk, 7);
    await move(el, stop, y, 70);
    play(el, STAND, 8);
    await wait(900);
    play(el, F.stretch);
    await wait(2400);
    play(el, STAND, 8);
    await wait(1100);
    play(el, F.walk, 7);
    await move(el, fromLeft ? innerWidth + 10 : -W - 10, y, 80);
    done(el);
  }

  // 3. una mela o un gomitolo rotola via e lui lo rincorre
  async function chase() {
    const y = groundTop();
    const toy = document.createElement('div');
    toy.className = 'k-toy';
    const spr = document.createElement('div');
    spr.className = 'k-spr';
    show(spr, Math.random() < 0.5 ? F.apple : F.yarn);
    toy.appendChild(spr);
    layer.appendChild(toy);
    const dur = 2900;
    const roll = toy.animate([
      { transform: `translate(${-W / 2}px,${y}px)` },
      { transform: `translate(${innerWidth * 0.3}px,${y - 18}px)`, offset: 0.3 },
      { transform: `translate(${innerWidth * 0.5}px,${y}px)`, offset: 0.5 },
      { transform: `translate(${innerWidth * 0.65}px,${y - 7}px)`, offset: 0.62 },
      { transform: `translate(${innerWidth * 0.78}px,${y}px)`, offset: 0.74 },
      { transform: `translate(${innerWidth}px,${y}px)` },
    ], { duration: dur, easing: 'linear', fill: 'forwards' });
    const spin = spr.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(900deg)' }], { duration: dur, fill: 'forwards' });
    await wait(700);
    const el = makeCat();
    place(el, -W, y);
    play(el, F.run, 9);
    await move(el, innerWidth + 20, y, (innerWidth + W + 20) / (dur / 1000) * 1.08);
    await roll.finished;
    spin.cancel();
    toy.remove();
    done(el);
  }

  // 4. si avvicina a un'icona e le dà qualche zampata
  async function bat() {
    const cands = [...document.querySelectorAll('.pillnav button, .add-row .btn, .hero .hbtn, .chip, .bottom-actions .btn, .icon-btn')]
      .filter((b) => { const r = b.getBoundingClientRect(); return r.width && r.left > 90 && r.top > 70 && r.bottom < innerHeight - 10; });
    if (!cands.length) return stretch();
    const t = cands[Math.floor(Math.random() * cands.length)];
    const r = t.getBoundingClientRect();
    const x = r.left - PAW.x + 3, y = r.top + r.height / 2 - PAW.y;
    const el = makeCat();
    place(el, -W, y);
    play(el, F.walk, 7);
    await move(el, x, y, 110);
    play(el, STAND, 8);
    await wait(600);
    for (let k = 0; k < 3; k++) {
      play(el, F.raise); await wait(170);
      play(el, F.swipe);
      t.classList.remove('cat-hit'); void t.offsetWidth; t.classList.add('cat-hit');
      await wait(260);
      play(el, F.stand); await wait(160);
    }
    t.classList.remove('cat-hit');
    play(el, STAND, 8);
    await wait(500);
    meow(el);
    await wait(1400);
    el.classList.add('left');
    play(el, F.walk, 8);
    await move(el, -W - 10, y, 130);
    done(el);
  }

  // 5. si fa un pisolino in un angolo
  async function nap() {
    const el = makeCat();
    el._sleeping = true;
    el.style.opacity = '0';
    if (Math.random() < 0.5) el.classList.add('left');
    place(el, rnd(0, innerWidth - W), groundTop());
    play(el, F.sleep, 1.6);
    await wait(50);
    el.style.opacity = '1';
    await wait(9000);
    el.style.opacity = '0';
    await wait(700);
    done(el);
  }

  const ACTS = { peek, stretch, chase, apple: chase, bat, nap };
  const enabled = () => !(typeof S !== 'undefined' && S.settings && S.settings.cat === false) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  function pick() {
    const r = Math.random();
    return r < 0.22 ? 'peek' : r < 0.42 ? 'stretch' : r < 0.62 ? 'chase' : r < 0.84 ? 'bat' : 'nap';
  }
  async function run(name) {
    if (busy) return;
    busy = true;
    try { await (ACTS[name] || ACTS[pick()])(); } catch { /* niente */ }
    layer.querySelectorAll('.kitty,.k-toy').forEach((n) => { clearInterval(n._t); n.remove(); });
    busy = false;
  }
  function loop() {
    setTimeout(() => {
      const modalOpen = !document.getElementById('modal').hidden;
      if (enabled() && document.visibilityState === 'visible' && !modalOpen) run();
      loop();
    }, rnd(55000, 140000));
  }
  window.kitty = run; // usato dal pulsante "Chiamalo adesso" nelle impostazioni
  setTimeout(() => { if (enabled() && document.visibilityState === 'visible') run(); loop(); }, rnd(15000, 30000));
})();
