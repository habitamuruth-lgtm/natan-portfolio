// Heads-up fixed-limit Texas hold'em. Pure game logic: no DOM, no timers.
// Every transition returns { state, events }. Each event carries a `view`,
// the exact picture the table must show once that step has finished playing.

export const SMALL = 10;
export const BIG = 20;
export const START = 1000;
const MAX_BETS = 4;
const STREETS = { preflop: ['flop', 3], flop: ['turn', 1], turn: ['river', 1] };

export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';

export function newDeck() {
  const deck = [];
  for (const s of SUITS) for (const r of RANKS) deck.push(r + s);
  return deck;
}

export function shuffle(cards, rng = Math.random) {
  const a = cards.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ---------- Hand evaluation ---------- */

const NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight',
  'Flush', 'Full house', 'Four of a kind', 'Straight flush'];

function score5(cards) {
  const v = cards.map(c => RANKS.indexOf(c[0]) + 2).sort((a, b) => b - a);
  const count = new Map();
  for (const x of v) count.set(x, (count.get(x) || 0) + 1);
  const groups = [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const shape = groups.map(g => g[1]).join('');
  const order = groups.map(g => g[0]);
  const flush = cards.every(c => c[1] === cards[0][1]);
  let high = 0;
  if (groups.length === 5) {
    if (v[0] - v[4] === 4) high = v[0];
    else if (v[0] === 14 && v[1] === 5) high = 5; // A-2-3-4-5
  }
  if (high && flush) return [8, high];
  if (shape === '41') return [7, ...order];
  if (shape === '32') return [6, ...order];
  if (flush) return [5, ...v];
  if (high) return [4, high];
  if (shape === '311') return [3, ...order];
  if (shape === '221') return [2, ...order];
  if (shape === '2111') return [1, ...order];
  return [0, ...v];
}

export function compare(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

export function evaluate(cards) {
  let best = null;
  const n = cards.length;
  for (let a = 0; a < n - 4; a++)
    for (let b = a + 1; b < n - 3; b++)
      for (let c = b + 1; c < n - 2; c++)
        for (let d = c + 1; d < n - 1; d++)
          for (let e = d + 1; e < n; e++) {
            const five = [cards[a], cards[b], cards[c], cards[d], cards[e]];
            const score = score5(five);
            if (!best || compare(score, best.score) > 0) best = { score, cards: five };
          }
  best.name = best.score[0] === 8 && best.score[1] === 14 ? 'Royal flush' : NAMES[best.score[0]];
  return best;
}

// Chance of winning against one unknown hand. Uses only cards the player can see.
export function equity(hand, board, rounds = 160, rng = Math.random) {
  const seen = new Set([...hand, ...board]);
  const rest = newDeck().filter(c => !seen.has(c));
  let won = 0;
  for (let i = 0; i < rounds; i++) {
    const need = 2 + 5 - board.length;
    for (let k = 0; k < need; k++) {
      const j = k + Math.floor(rng() * (rest.length - k));
      [rest[k], rest[j]] = [rest[j], rest[k]];
    }
    const full = [...board, ...rest.slice(2, need)];
    const r = compare(evaluate([...hand, ...full]).score, evaluate([rest[0], rest[1], ...full]).score);
    won += r > 0 ? 1 : r === 0 ? 0.5 : 0;
  }
  return won / rounds;
}

/* ---------- Game state ---------- */

function view(s, extra = {}) {
  return {
    phase: s.phase, pot: s.pot, stacks: s.stacks.slice(), bets: s.bets.slice(),
    board: s.board.slice(), dealer: s.dealer, dealt: s.dealt.slice(),
    revealed: s.revealed, win: null, ...extra
  };
}

export function deal(prev, rng = Math.random) {
  const broke = !prev || prev.stacks.some(x => x < BIG);
  const s = {
    phase: 'preflop', deck: shuffle(newDeck(), rng), hands: [[], []], board: [],
    stacks: broke ? [START, START] : prev.stacks.slice(),
    bets: [0, 0], pot: 0, dealer: prev ? 1 - prev.dealer : 0, toAct: null,
    raises: 1, acted: [false, false], dealt: [0, 0], revealed: false, result: null
  };
  const events = [];
  const push = (type, data) => events.push({ type, ...data, view: view(s) });
  push('shuffle', { fresh: Boolean(prev && broke) });

  const small = s.dealer, big = 1 - s.dealer;
  for (const [p, amount] of [[small, SMALL], [big, BIG]]) {
    pay(s, p, amount);
    push('blind', { p, amount });
  }
  for (let i = 0; i < 2; i++) for (const p of [big, small]) {
    s.hands[p].push(s.deck.pop());
    s.dealt[p]++;
    push('card', { p, i });
  }
  s.toAct = small;
  if (s.stacks[small] === 0) closeRound(s, push, events);
  return { state: s, events };
}

function pay(s, p, amount) {
  const paid = Math.min(amount, s.stacks[p]);
  s.stacks[p] -= paid;
  s.bets[p] += paid;
  return paid;
}

export function options(s) {
  if (s.toAct === null) return null;
  const p = s.toAct, o = 1 - p;
  const toCall = Math.max(0, s.bets[o] - s.bets[p]);
  const unit = s.phase === 'turn' || s.phase === 'river' ? BIG * 2 : BIG;
  const canRaise = s.raises < MAX_BETS && s.stacks[p] > toCall && s.stacks[o] > 0;
  return {
    toCall: Math.min(toCall, s.stacks[p]),
    raise: canRaise ? Math.min(toCall + unit, s.stacks[p], toCall + s.stacks[o]) : 0,
    opening: s.bets[o] === 0 && s.bets[p] === 0
  };
}

export function act(prev, type) {
  const legal = options(prev);
  if (!legal) throw new Error('No player to act');
  if (type === 'raise' && !legal.raise) throw new Error('Raise is not allowed');
  if (!['fold', 'call', 'raise'].includes(type)) throw new Error('Unknown action: ' + type);

  const s = structuredClone(prev);
  const events = [];
  const push = (t, data) => events.push({ type: t, ...data, view: view(s, data?.shot) });
  const p = s.toAct, o = 1 - p;

  if (type === 'fold') {
    push('act', { p, verb: 'fold', amount: 0 });
    collect(s, push);
    award(s, push, [o], null);
    return { state: s, events };
  }

  const verb = type === 'raise' ? (legal.opening ? 'bet' : 'raise') : legal.toCall ? 'call' : 'check';
  const amount = pay(s, p, type === 'raise' ? legal.raise : legal.toCall);
  s.acted[p] = true;
  if (type === 'raise') { s.raises++; s.acted[o] = false; }
  push('act', { p, verb, amount });

  const allIn = s.stacks[p] === 0 || s.stacks[o] === 0;
  if (s.acted[o] || (allIn && s.bets[o] >= s.bets[p])) closeRound(s, push);
  else s.toAct = o;
  return { state: s, events };
}

function collect(s, push) {
  const gap = s.bets[0] - s.bets[1];
  if (gap) { // an unmatched part of a bet goes back to its owner
    const p = gap > 0 ? 0 : 1;
    s.bets[p] -= Math.abs(gap);
    s.stacks[p] += Math.abs(gap);
  }
  const total = s.bets[0] + s.bets[1];
  if (!total) return;
  s.pot += total;
  s.bets = [0, 0];
  push('collect', { amount: total });
}

function closeRound(s, push) {
  collect(s, push);
  s.raises = 0;
  s.acted = [false, false];
  do {
    if (s.phase === 'river') return showdown(s, push);
    const [name, n] = STREETS[s.phase];
    s.phase = name;
    const from = s.board.length;
    for (let i = 0; i < n; i++) s.board.push(s.deck.pop());
    push('street', { name, from, count: n });
  } while (s.stacks.includes(0));
  s.toAct = 1 - s.dealer;
}

function showdown(s, push) {
  s.phase = 'showdown';
  s.revealed = true;
  const best = s.hands.map(h => evaluate([...h, ...s.board]));
  push('reveal', { names: best.map(b => b.name) });
  const c = compare(best[0].score, best[1].score);
  award(s, push, c > 0 ? [0] : c < 0 ? [1] : [0, 1], best);
}

function award(s, push, winners, best) {
  const amount = s.pot;
  for (const w of winners) s.stacks[w] += amount / winners.length;
  s.pot = 0;
  s.phase = 'over';
  s.toAct = null;
  s.result = { winners, amount, hand: best ? best[winners[0]].name : null };
  push('payout', {
    winners, amount, hand: s.result.hand,
    shot: { win: best ? winners.flatMap(w => best[w].cards) : [] }
  });
}

/* ---------- Opponent: sees only its own hand and the board ---------- */

export function chooseAction(s, rng = Math.random) {
  const o = options(s);
  const e = equity(s.hands[s.toAct], s.board, 160, rng);
  const r = rng();
  if (!o.toCall) return o.raise && (e > 0.6 || r < 0.1) ? 'raise' : 'call';
  const pot = s.pot + s.bets[0] + s.bets[1];
  const price = o.toCall / (pot + o.toCall);
  if (o.raise && (e > 0.74 || r < 0.04)) return 'raise';
  return e + 0.04 >= price && e > 0.3 ? 'call' : 'fold';
}
