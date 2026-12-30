import { deal, act, options, chooseAction, equity } from './engine.js';

const $ = id => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const GLYPH = { s: '\u2660\uFE0E', h: '\u2665\uFE0E', d: '\u2666\uFE0E', c: '\u2663\uFE0E' };
const NAME = ['You', 'Dealer'];
const PHASES = [['preflop', 'Deal'], ['flop', 'Flop'], ['turn', 'Turn'], ['river', 'River'], ['showdown', 'Show']];
const cap = s => s[0].toUpperCase() + s.slice(1);

/* ---------- Table picture: render(view) draws one exact moment ---------- */

const slots = { 0: [], 1: [], board: [] };
for (const [key, host, n] of [[0, 'cards-0', 2], [1, 'cards-1', 2], ['board', 'board', 5]]) {
  for (let i = 0; i < n; i++) {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.innerHTML = '<div class="card"><div class="back"></div><div class="face"><span></span><b></b></div></div>';
    $(host).append(slot);
    slots[key].push(slot.firstChild);
  }
}

function setCard(el, id, shown, up, win) {
  el.classList.toggle('in', shown);
  el.classList.toggle('up', shown && up);
  el.classList.toggle('win', Boolean(win && shown && win.includes(id)));
  el.classList.toggle('dim', Boolean(win && win.length && shown && !win.includes(id)));
  const face = el.lastChild;
  // A hidden card's face stays out of the page until it is turned over.
  const known = shown && up;
  face.firstChild.textContent = known ? (id[0] === 'T' ? '10' : id[0]) : '';
  face.lastChild.textContent = known ? GLYPH[id[1]] : '';
  face.classList.toggle('red', known && 'hd'.includes(id[1]));
}

function render(v) {
  slots[0].forEach((el, i) => setCard(el, game.hands[0][i], i < v.dealt[0], true, v.win));
  slots[1].forEach((el, i) => setCard(el, game.hands[1][i], i < v.dealt[1], v.revealed, v.win));
  slots.board.forEach((el, i) => setCard(el, v.board[i], i < v.board.length, true, v.win));
  for (const p of [0, 1]) {
    $('stack-' + p).textContent = v.stacks[p];
    $('button-' + p).classList.toggle('on', v.dealer === p);
    const chips = Math.min(4, Math.ceil(v.bets[p] / 20));
    $('bet-' + p).innerHTML = v.bets[p] ? '<i class="chip"></i>'.repeat(chips) + v.bets[p] : '';
  }
  $('pot').textContent = 'Pot ' + v.pot;
  if (v.phase !== 'over') {
    const at = PHASES.findIndex(p => p[0] === v.phase);
    [...$('phases').children].forEach((li, i) => li.className = i < at ? 'past' : i === at ? 'now' : '');
  }
}
$('phases').innerHTML = PHASES.map(p => `<li>${p[1]}</li>`).join('');

/* ---------- Animation steps: one per engine event ---------- */

const EASE = 'cubic-bezier(.2,.8,.25,1)';
let speed = 1, pause = 0.4;

function describe(e) {
  const verb = { fold: 'folds', check: 'checks', call: 'calls', bet: 'bets', raise: 'raises' }[e.verb];
  switch (e.type) {
    case 'shuffle': return ['Shuffle', 450, e.fresh ? 'New chips for both players' : 'Shuffling'];
    case 'blind': return [`${NAME[e.p]}: blind ${e.amount}`, 260];
    case 'card': return [`Card to ${NAME[e.p].toLowerCase()}`, 280];
    case 'act': {
      const line = (e.p ? 'Dealer ' + verb : 'You ' + e.verb) + (e.amount ? ' ' + e.amount : '');
      return [line, 420, line];
    }
    case 'collect': return ['Chips to pot', 380];
    case 'street': return [cap(e.name), 380 + e.count * 170 + pause * 1000, cap(e.name)];
    case 'reveal': return ['Turn cards over', 700 + pause * 1000, 'Showdown'];
    case 'payout': return ['Pay winner', 700, result(e)];
  }
}

function result(e) {
  const article = /^(Pair|Straight|Flush|Full|Royal)/.test(e.hand) ? 'a ' : '';
  const how = e.hand ? ` with ${article}${e.hand.toLowerCase()}` : '';
  if (e.winners.length === 2) return `Split pot${how}`;
  return e.winners[0] === 0 ? `You win ${e.amount}${how}` : `Dealer wins ${e.amount}${how}`;
}

let live = [], wake = new Set(), skipping = false;

function wait(ms) {
  if (skipping || ms <= 0) return Promise.resolve();
  return new Promise(done => {
    const end = () => { clearTimeout(timer); wake.delete(end); done(); };
    const timer = setTimeout(end, ms);
    wake.add(end);
  });
}

function move(el, frames, ms, delay = 0) {
  if (skipping || calm.matches) return;
  const a = el.animate(frames, { duration: ms, delay, easing: EASE, fill: 'backwards' });
  live.push(a);
  a.onfinish = a.oncancel = () => { live = live.filter(x => x !== a); };
}

function offset(from, to) {
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  return `translate(${a.x + a.width / 2 - b.x - b.width / 2}px,${a.y + a.height / 2 - b.y - b.height / 2}px)`;
}

const fly = (el, up, ms, delay) => {
  const end = up ? 'rotateY(180deg)' : 'rotateY(0deg)';
  move(el, [{ transform: offset($('deck'), el.parentNode) + ' rotateY(0deg)' },
    { transform: 'translate(0px,0px) ' + end }], ms, delay);
  tick('card');
};

async function perform(e, ms) {
  const k = 1 / speed;
  if (e.type === 'shuffle') {
    render(e.view);
    move($('deck'), [{ transform: 'none' }, { transform: 'translateX(-14px) rotate(-7deg)' }, { transform: 'translateX(10px) rotate(5deg)' }, { transform: 'none' }], ms);
    return wait(ms);
  }
  if (e.type === 'card') {
    render(e.view);
    fly(slots[e.p][e.i], e.p === 0, ms);
    return wait(ms);
  }
  if (e.type === 'blind' || (e.type === 'act' && e.amount)) {
    render(e.view);
    move($('bet-' + e.p), [{ transform: offset($('stack-' + e.p), $('bet-' + e.p)) }, { transform: 'none' }], ms * .8);
    tick('chip');
    return wait(ms);
  }
  if (e.type === 'act' && e.verb === 'fold') {
    for (const c of slots[e.p]) move(c.parentNode, [{ transform: 'none', opacity: 1 }, { transform: offset($('deck'), c.parentNode) + ' scale(.6)', opacity: 0 }], ms);
    return wait(ms);
  }
  if (e.type === 'collect') {
    for (const p of [0, 1]) move($('bet-' + p), [{ transform: 'none' }, { transform: offset($('pot'), $('bet-' + p)), opacity: .3 }], ms);
    tick('chip');
    await wait(ms);
    return render(e.view);
  }
  if (e.type === 'street') {
    await wait(pause * 1000 * k);
    render(e.view);
    for (let i = 0; i < e.count; i++) {
      fly(slots.board[e.from + i], true, 380 * k, i * 170 * k); // waits on the deck until its turn
    }
    return wait((380 + e.count * 170) * k);
  }
  if (e.type === 'reveal') {
    await wait(pause * 1000 * k);
    render(e.view);
    for (const c of slots[1]) move(c, [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }], 500 * k);
    tick('card');
    return wait(700 * k);
  }
  render(e.view);
  if (e.type === 'payout') {
    for (const w of e.winners) move($('stack-' + w), [{ transform: 'scale(1)' }, { transform: 'scale(1.5)' }, { transform: 'scale(1)' }], ms);
    tick('win');
  }
  return wait(ms);
}

// Plays the steps in order. Skipping only drops the waiting: the last view is always drawn.
async function play(events) {
  skipping = false;
  $('skip').disabled = false;
  const steps = events.map(e => ({ e, d: describe(e) }));
  const from = $('queue').children.length;
  $('queue').insertAdjacentHTML('beforeend', steps.map(({ d }) => `<li><span>${d[0]}</span><span>${(d[1] / speed / 1000).toFixed(1)}s</span></li>`).join(''));
  for (const [i, { e, d }] of steps.entries()) {
    const li = $('queue').children[from + i];
    const ms = d[1] / speed;
    li.style.setProperty('--ms', ms + 'ms');
    li.classList.add('go');
    $('queue').scrollTop = (from + i - 5) * 28;
    if (d[2]) $('say').textContent = d[2];
    await perform(e, ms);
    li.classList.add('done');
  }
  render(events.at(-1).view);
  skipping = false;
  $('skip').disabled = true;
}

$('skip').onclick = () => {
  skipping = true;
  for (const a of live.slice()) a.finish();
  for (const end of [...wake]) end();
};

/* ---------- Game loop ---------- */

let game = null, busy = true;

function controls() {
  const mine = game.toAct === 0 && !busy, over = game.phase === 'over' && !busy;
  for (const id of ['fold', 'call', 'raise']) $(id).hidden = game.phase === 'over' && !busy;
  $('next').hidden = !over;
  $('table').querySelector('.us').classList.toggle('turn', mine);
  $('table').querySelector('.them').classList.toggle('turn', game.toAct === 1);
  $('s-act').textContent = game.toAct === null ? 'Nobody' : NAME[game.toAct];
  const o = mine ? options(game) : null;
  $('fold').disabled = !o || !o.toCall;
  $('call').disabled = !o;
  $('raise').disabled = !o || !o.raise;
  if (o) {
    $('call').textContent = o.toCall ? 'Call ' + o.toCall : 'Check';
    $('raise').textContent = (o.opening ? 'Bet ' : 'Raise ') + (o.raise || '');
    $('say').textContent = o.toCall ? `Your turn, ${o.toCall} to call` : 'Your turn';
  }
  if (game.phase !== 'over') $('s-odds').textContent = Math.round(equity(game.hands[0], game.board, 300) * 100) + '%';
}

async function run(step) {
  busy = true;
  const hadFocus = document.activeElement?.closest('.moves');
  game = step.state;
  $('queue').textContent = '';
  controls();
  await play(step.events);
  while (game.toAct === 1) {
    controls();
    await wait(450 / speed);
    step = act(game, chooseAction(game));
    game = step.state;
    await play(step.events);
  }
  busy = false;
  controls();
  if (hadFocus) (game.phase === 'over' ? $('next') : $('call')).focus({ preventScroll: true });
}

for (const id of ['fold', 'call', 'raise']) $(id).onclick = () => { if (!busy && game.toAct === 0) run(act(game, id)); };
$('next').onclick = () => { if (!busy) run(deal(game)); };

$('speed').oninput = e => { speed = Number(e.target.value); $('speed-out').textContent = speed + 'x'; };
$('pause').oninput = e => { pause = Number(e.target.value); $('pause-out').textContent = pause.toFixed(1) + 's'; };

/* ---------- Sound, made in the browser and off until asked for ---------- */

let audio = null, loud = false;
$('sound').onclick = () => {
  loud = !loud;
  audio ||= new AudioContext();
  audio.resume();
  $('sound').setAttribute('aria-pressed', loud);
  $('sound').textContent = loud ? 'Sound on' : 'Sound off';
  tick('chip');
};

function tick(kind) {
  if (!loud || skipping) return;
  const t = audio.currentTime, gain = audio.createGain();
  gain.connect(audio.destination);
  if (kind === 'card') {
    const n = audio.sampleRate * .07, buf = audio.createBuffer(1, n, audio.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
    const src = audio.createBufferSource(), hp = audio.createBiquadFilter();
    src.buffer = buf; hp.type = 'highpass'; hp.frequency.value = 1800;
    gain.gain.value = .25;
    src.connect(hp).connect(gain); src.start(t);
    return;
  }
  (kind === 'win' ? [523, 659, 784] : [2100, 2600]).forEach((f, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), at = t + i * (kind === 'win' ? .11 : .05);
    o.frequency.value = f; o.type = 'triangle';
    g.gain.setValueAtTime(.0001, at);
    g.gain.exponentialRampToValueAtTime(.12, at + .008);
    g.gain.exponentialRampToValueAtTime(.0001, at + (kind === 'win' ? .3 : .06));
    o.connect(g).connect(gain); o.start(at); o.stop(at + .35);
  });
}

/* ---------- Review desk ---------- */

const LENSES = [
  {
    tab: 'Behavioral science', title: 'Folding teaches the player nothing',
    see: 'When you fold, the hand ends at once. You never learn whether the choice was good.',
    why: 'People repeat choices that get clear feedback. Without it, a careful fold feels like a plain loss, and losses tend to weigh more than equal gains.',
    fix: 'After a fold, show the win chance the player had when they made the choice. Praise the decision, not the result, and never hint that a win was close.',
    go: 'Play a hand and fold'
  },
  {
    tab: 'Neuroscience', title: 'The river card needs a short breath before it',
    see: 'With the reveal pause at zero, the last card lands like every other step.',
    why: 'The brain responds to the prediction of a reward as well as the reward itself. A short pause gives the player time to predict. A long one turns into plain waiting.',
    fix: 'Start near half a second and playtest from there. Keep earlier streets quicker, so the longest pause belongs to the card that decides the hand.',
    go: 'Try it with a 1 second pause', set: 1
  },
  {
    tab: 'Experience design', title: 'One change at a time keeps the table trustworthy',
    see: 'Bets move, then the pot updates, then the next card appears. No two of these happen together.',
    why: 'Players can follow only a few changes at once. If chips and cards move together, they may miss why the pot changed and start to doubt the game.',
    fix: 'Keep this order. Let experienced players raise the speed, and make sure skipping always lands on the same final picture.',
    go: 'Try it at triple speed', fast: 3
  }
];
$('tabs').innerHTML = LENSES.map((l, i) => `<button type="button" role="tab" id="tab-${i}" aria-controls="note">${l.tab}</button>`).join('');

function showLens(n, focus) {
  const l = LENSES[n];
  LENSES.forEach((_, i) => {
    $('tab-' + i).setAttribute('aria-selected', i === n);
    $('tab-' + i).tabIndex = i === n ? 0 : -1;
  });
  $('note').setAttribute('aria-labelledby', 'tab-' + n);
  $('note').innerHTML = `<h3>${l.title}</h3><div><h4>What I see</h4><p>${l.see}</p></div><div><h4>Why it matters</h4><p>${l.why}</p></div><div><h4>What to improve</h4><p>${l.fix}</p></div><button type="button" id="try">${l.go}</button>`;
  $('try').onclick = () => {
    for (const [id, value] of [['pause', l.set], ['speed', l.fast]]) if (value) {
      $(id).value = value;
      $(id).dispatchEvent(new Event('input'));
    }
    $('home').querySelector('.stage').scrollIntoView();
    $('table').focus({ preventScroll: true });
  };
  if (focus) $('tab-' + n).focus();
}
$('tabs').onclick = e => { const b = e.target.closest('button'); if (b) showLens(Number(b.id.slice(4))); };
$('tabs').onkeydown = e => {
  const now = Number(document.activeElement.id.slice(4));
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (step) { e.preventDefault(); showLens((now + step + LENSES.length) % LENSES.length, true); }
};
showLens(0);

/* ---------- Skills and contact ---------- */

const SKILLS = [
  ['Build', GLYPH.s, ['Unity3D', 'C#', 'Express.JS', 'Product lifecycle management', 'Process improvement']],
  ['Game psychology', GLYPH.h, ['Behavioral science', 'Neuroscience', 'Experience design', 'Player engagement', 'Written design reviews']],
  ['AI', GLYPH.d, ['Artificial intelligence', 'AIML', 'Natural language processing']]
];
$('hands').innerHTML = SKILLS.map(([name, mark, list]) =>
  `<article class="hand"><h3>${name}</h3><ol>${list.map(s => `<li>${s}</li>`).join('')}</ol><i aria-hidden="true">${mark}</i></article>`).join('');

$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText('+1 (346) 863-1887');
    $('copy').textContent = 'Copied';
  } catch { $('copy').textContent = 'Copy failed'; }
  setTimeout(() => { $('copy').textContent = 'Copy number'; }, 1800);
};

run(deal(null));
