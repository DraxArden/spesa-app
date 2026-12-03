/* Il gattino di casa: ogni tanto sbuca, si stiracchia, rincorre una mela o dà zampate alle icone. */
'use strict';
(() => {
  const FUR = '#FFFDF8', LINE = '#3B2E28', DARK = '#4A3B35', BROWN = '#C08552', PINK = '#F2A7A0';
  const W = 110, SC = W / 120; // il disegno è in un riquadro 120×90

  const leg = (cls, x, far) => `<g class="leg ${cls}" style="transform-origin:${x}px 57px">
      <rect x="${x - 4.5}" y="53" width="9" height="29" rx="4.5" fill="${far ? '#EDE5DC' : FUR}" stroke="${LINE}" stroke-width="2.2"/>
      <path d="M${x - 4} 79.5h8" stroke="${far ? '#D9CEC4' : '#EFE6DD'}" stroke-width="2" stroke-linecap="round"/></g>`;

  const SVG = `<svg viewBox="0 0 120 90" width="${W}" height="${Math.round(90 * SC)}" aria-hidden="true">
    <defs>
      <clipPath id="cat-body"><ellipse cx="56" cy="55" rx="29" ry="16"/></clipPath>
      <clipPath id="cat-head"><circle cx="90" cy="38" r="16"/></clipPath>
    </defs>
    ${leg('bf a', 36, true)}
    <g class="upper">
      ${leg('ff b', 78, true)}
      <g class="tail">
        <path d="M31 50C16 48 9 34 16 21" fill="none" stroke="${LINE}" stroke-width="11" stroke-linecap="round"/>
        <path d="M31 50C16 48 9 34 16 21" fill="none" stroke="${FUR}" stroke-width="6.6" stroke-linecap="round"/>
        <path d="M14.2 28.5C14.6 25.5 15.2 23 16 21" fill="none" stroke="${BROWN}" stroke-width="6.6" stroke-linecap="round"/>
      </g>
      <g class="bodyall">
        <ellipse cx="56" cy="55" rx="29" ry="16" fill="${FUR}"/>
        <g clip-path="url(#cat-body)">
          <ellipse cx="51" cy="41" rx="15" ry="9" fill="${BROWN}"/>
          <ellipse cx="31" cy="56" rx="9" ry="12" fill="${DARK}"/>
          <ellipse cx="66" cy="44" rx="6" ry="4" fill="${DARK}"/>
        </g>
        <ellipse cx="56" cy="55" rx="29" ry="16" fill="none" stroke="${LINE}" stroke-width="2.5"/>
      </g>
      ${leg('bn b', 44, false)}
      ${leg('fn a', 72, false)}
      <g class="head" style="transform-origin:84px 48px">
        <path d="M76 31 79 13 89 24Z" fill="${DARK}" stroke="${LINE}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M92 24 102 12 104 31Z" fill="${BROWN}" stroke="${LINE}" stroke-width="2.2" stroke-linejoin="round" class="ear"/>
        <path d="M95.5 23.5 101 17 101.8 27Z" fill="${PINK}"/>
        <circle cx="90" cy="38" r="16" fill="${FUR}"/>
        <g clip-path="url(#cat-head)"><ellipse cx="80" cy="31" rx="9" ry="10" fill="${DARK}"/><ellipse cx="102" cy="27" rx="6" ry="5" fill="${BROWN}"/></g>
        <circle cx="90" cy="38" r="16" fill="none" stroke="${LINE}" stroke-width="2.5"/>
        <g class="eyes">
          <ellipse cx="86" cy="37" rx="2.6" ry="3.4" fill="${LINE}"/><circle cx="86.9" cy="35.8" r=".9" fill="#fff"/>
          <ellipse cx="97" cy="37" rx="2.6" ry="3.4" fill="${LINE}"/><circle cx="97.9" cy="35.8" r=".9" fill="#fff"/>
        </g>
        <g class="shut" fill="none" stroke="${LINE}" stroke-width="1.6" stroke-linecap="round"><path d="M83.5 37.5q2.5 2 5 0M94.5 37.5q2.5 2 5 0"/></g>
        <circle cx="83" cy="43" r="2.4" fill="${PINK}" opacity=".45"/><circle cx="100" cy="43" r="2.4" fill="${PINK}" opacity=".45"/>
        <path d="M90.3 41.6h3.6l-1.8 2.1Z" fill="${PINK}" stroke="${PINK}" stroke-width=".8" stroke-linejoin="round"/>
        <path class="mouth" d="M92.1 43.8q-1.4 2-3 1M92.1 43.8q1.4 2 3 1" fill="none" stroke="${LINE}" stroke-width="1.2" stroke-linecap="round"/>
        <ellipse class="yawn" cx="92.1" cy="46.5" rx="2.6" ry="3.2" fill="#8C3B3B" stroke="${LINE}" stroke-width="1"/>
        <g stroke="${LINE}" stroke-width=".9" stroke-linecap="round" opacity=".7"><path d="M98 43.5l12-2M98 45l12 1.5M85 43.5l-10-1.5M85 45l-10 1.5"/></g>
      </g>
    </g>
  </svg>`;

  const APPLE = `<svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><path d="M16 9c-3-3-11-2.5-11 6 0 6.5 5 12 8 12 1.6 0 2-.8 3-.8s1.4.8 3 .8c3 0 8-5.5 8-12 0-8.5-8-9-11-6z" fill="#D93B30" stroke="#7A1F18" stroke-width="1.6"/><path d="M16 9c0-3 1-5 3-6" fill="none" stroke="#5A3A1E" stroke-width="2" stroke-linecap="round"/><path d="M18 6c2-3 6-3 7-1-2 2-5 2-7 1z" fill="#3E9B4F"/><ellipse cx="11" cy="14" rx="2" ry="3" fill="#fff" opacity=".45"/></svg>`;

  const css = document.createElement('style');
  css.textContent = `
  #cat-layer{position:fixed;inset:0;pointer-events:none;z-index:8;overflow:hidden}
  .kitty{position:absolute;left:0;top:0;pointer-events:auto;cursor:pointer;width:${W}px;filter:drop-shadow(0 3px 2px rgba(60,40,30,.18))}
  .kitty svg{display:block;transition:transform .2s}
  .kitty.left svg{transform:scaleX(-1)}
  .kitty .leg,.kitty .upper,.kitty .tail,.kitty .head,.kitty .bodyall{transform-box:view-box}
  .kitty .tail{transform-origin:31px 50px;animation:k-tail 2.2s ease-in-out infinite}
  .kitty .eyes{transform-box:fill-box;transform-origin:center;animation:k-blink 4.5s infinite}
  .kitty .shut,.kitty .yawn{display:none}
  .kitty .upper{transform-origin:36px 58px;transition:transform .9s cubic-bezier(.4,0,.2,1)}
  .kitty.walk .leg.a{animation:k-legA .5s ease-in-out infinite}
  .kitty.walk .leg.b{animation:k-legB .5s ease-in-out infinite}
  .kitty.walk .bodyall,.kitty.walk .head{animation:k-bob .25s ease-in-out infinite alternate}
  .kitty.run .leg.a{animation:k-legA .26s linear infinite}
  .kitty.run .leg.b{animation:k-legB .26s linear infinite}
  .kitty.run .upper{transform:rotate(-4deg)}
  .kitty.stretch .upper{transform:rotate(17deg)}
  .kitty.stretch .leg.fn,.kitty.stretch .leg.ff{transition:transform .9s;transform:rotate(-62deg)}
  .kitty.stretch .tail{animation:none;transform:rotate(-25deg);transition:transform .9s}
  .kitty.stretch .eyes,.kitty.stretch .mouth{display:none}
  .kitty.stretch .shut,.kitty.stretch .yawn{display:inline}
  .kitty.bat .leg.fn{animation:k-bat .5s ease-in-out infinite}
  .kitty.bat .head{transform:rotate(-8deg)}
  .kitty.happy .eyes{display:none}.kitty.happy .shut{display:inline}
  .kitty.happy .ear{animation:k-ear .3s 2}
  @keyframes k-legA{0%,100%{transform:rotate(22deg)}50%{transform:rotate(-22deg)}}
  @keyframes k-legB{0%,100%{transform:rotate(-22deg)}50%{transform:rotate(22deg)}}
  @keyframes k-bob{to{transform:translateY(-1.6px)}}
  @keyframes k-tail{0%,100%{transform:rotate(-7deg)}50%{transform:rotate(12deg)}}
  @keyframes k-blink{0%,93%,100%{transform:scaleY(1)}96%{transform:scaleY(.1)}}
  @keyframes k-bat{0%,100%{transform:rotate(0)}45%{transform:rotate(-112deg)}60%{transform:rotate(-98deg)}}
  @keyframes k-ear{50%{transform:rotate(-12deg)}}
  .kitty .ear{transform-box:fill-box;transform-origin:20% 90%}
  .k-bubble{position:absolute;background:#fff;color:#3B2E28;font:800 14px Nunito,sans-serif;padding:5px 11px;border-radius:14px;box-shadow:0 3px 10px rgba(0,0,0,.15);white-space:nowrap;animation:slidein .25s}
  .k-apple{position:absolute;left:0;top:0;width:26px;height:26px}
  .cat-hit{animation:cat-hit .45s ease}
  @keyframes cat-hit{25%{transform:rotate(-14deg) scale(1.08)}55%{transform:rotate(10deg)}80%{transform:rotate(-4deg)}}`;
  document.head.appendChild(css);

  const layer = document.createElement('div');
  layer.id = 'cat-layer';
  document.body.appendChild(layer);

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);
  let busy = false;
  const H = Math.round(90 * SC);

  function makeCat() {
    const el = document.createElement('div');
    el.className = 'kitty';
    el.innerHTML = SVG;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', 'Il gattino di casa');
    el.addEventListener('click', (e) => { e.stopPropagation(); meow(el); });
    layer.appendChild(el);
    return el;
  }
  const place = (el, x, y) => { el.style.transform = `translate(${x}px,${y}px)`; el._x = x; el._y = y; };
  async function move(el, x, y, speed = 110, easing = 'linear') {
    const d = Math.hypot(x - el._x, y - el._y);
    const a = el.animate([{ transform: `translate(${el._x}px,${el._y}px)` }, { transform: `translate(${x}px,${y}px)` }], { duration: Math.max(200, (d / speed) * 1000), easing, fill: 'forwards' });
    await a.finished;
    place(el, x, y);
    a.cancel();
  }
  function meow(el) {
    const b = document.createElement('div');
    b.className = 'k-bubble';
    b.textContent = ['miao!', 'mrrr…', 'prrr ♥', 'miao?'][Math.floor(Math.random() * 4)];
    const r = el.getBoundingClientRect();
    b.style.left = Math.max(8, Math.min(innerWidth - 80, r.left + r.width / 2 - 25)) + 'px';
    b.style.top = Math.max(8, r.top - 30) + 'px';
    layer.appendChild(b);
    el.classList.add('happy');
    setTimeout(() => { b.remove(); el.classList.remove('happy'); }, 1400);
  }
  const groundY = () => innerHeight - H - (document.querySelector('.pillnav, .bottom-actions') ? 96 : 24);

  // 1. sbuca dal bordo in basso, si guarda intorno e torna giù
  async function peek() {
    const el = makeCat();
    const left = Math.random() < 0.5;
    if (left) el.classList.add('left');
    const x = left ? rnd(innerWidth - W - 20, innerWidth - W + 10) : rnd(-10, 20);
    place(el, x, innerHeight + 4);
    await move(el, x, innerHeight - 52 * SC, 60, 'ease-out');
    await wait(1200);
    el.classList.toggle('left');
    await wait(1000);
    el.classList.toggle('left');
    await wait(900);
    await move(el, x, innerHeight + 4, 90, 'ease-in');
    el.remove();
  }

  // 2. entra camminando, si stiracchia con uno sbadiglio, se ne va
  async function stretch() {
    const el = makeCat();
    const y = groundY();
    const fromLeft = Math.random() < 0.5;
    if (!fromLeft) el.classList.add('left');
    const start = fromLeft ? -W : innerWidth;
    const stop = fromLeft ? rnd(innerWidth * 0.15, innerWidth * 0.45) : rnd(innerWidth * 0.3, innerWidth * 0.6);
    place(el, start, y);
    el.classList.add('walk');
    await move(el, stop, y, 75);
    el.classList.remove('walk');
    await wait(700);
    el.classList.add('stretch');
    await wait(2600);
    el.classList.remove('stretch');
    await wait(1000);
    el.classList.add('walk');
    await move(el, fromLeft ? innerWidth + 10 : -W - 10, y, 85);
    el.remove();
  }

  // 3. una mela rotola via e lui la rincorre
  async function apple() {
    const y = groundY();
    const ap = document.createElement('div');
    ap.className = 'k-apple';
    ap.innerHTML = APPLE;
    layer.appendChild(ap);
    const ay = y + 82 * SC - 25;
    const dur = 2800;
    const roll = ap.animate([
      { transform: `translate(-40px,${ay}px) rotate(0)` },
      { transform: `translate(${innerWidth * 0.35}px,${ay - 14}px) rotate(300deg)`, offset: 0.35 },
      { transform: `translate(${innerWidth * 0.55}px,${ay}px) rotate(480deg)`, offset: 0.55 },
      { transform: `translate(${innerWidth + 40}px,${ay}px) rotate(900deg)` },
    ], { duration: dur, easing: 'linear', fill: 'forwards' });
    await wait(650);
    const el = makeCat();
    place(el, -W - 10, y);
    el.classList.add('run');
    await move(el, innerWidth + 20, y, (innerWidth + W + 30) / (dur / 1000) * 1.05);
    await roll.finished;
    ap.remove();
    el.remove();
  }

  // 4. si avvicina a un'icona e le dà qualche zampata
  async function bat() {
    const cands = [...document.querySelectorAll('.pillnav button, .add-row .btn, .hero .hbtn, .chip, .bottom-actions .btn, .icon-btn')]
      .filter((b) => { const r = b.getBoundingClientRect(); return r.width && r.left > 70 && r.top > 60 && r.bottom < innerHeight - 10 && r.top < innerHeight; });
    if (!cands.length) return stretch();
    const t = cands[Math.floor(Math.random() * cands.length)];
    const r = t.getBoundingClientRect();
    const tipX = 98 * SC, tipY = 49 * SC;
    const x = r.left - tipX + 2, y = r.top + r.height / 2 - tipY;
    const el = makeCat();
    place(el, -W - 10, y);
    el.classList.add('walk');
    await move(el, x, y, 120);
    el.classList.remove('walk');
    await wait(500);
    el.classList.add('bat');
    for (let k = 0; k < 3; k++) {
      await wait(230);
      t.classList.remove('cat-hit'); void t.offsetWidth; t.classList.add('cat-hit');
      await wait(270);
    }
    el.classList.remove('bat');
    t.classList.remove('cat-hit');
    await wait(600);
    meow(el);
    await wait(900);
    el.classList.add('left', 'walk');
    await move(el, -W - 20, y, 130);
    el.remove();
  }

  const ACTS = { peek, stretch, apple, bat };
  const enabled = () => !(typeof S !== 'undefined' && S.settings && S.settings.cat === false) && !matchMedia('(prefers-reduced-motion: reduce)').matches;

  async function run(name) {
    if (busy) return;
    busy = true;
    try { await (ACTS[name] || ACTS[pick()])(); } catch { /* niente */ }
    layer.querySelectorAll('.kitty,.k-apple').forEach((n) => n.remove());
    busy = false;
  }
  function pick() {
    const r = Math.random();
    return r < 0.28 ? 'peek' : r < 0.52 ? 'stretch' : r < 0.74 ? 'apple' : 'bat';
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
