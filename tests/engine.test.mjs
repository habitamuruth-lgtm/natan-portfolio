import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, compare, deal, act, options, chooseAction, equity, START } from '../engine.js';

const ev = s => evaluate(s.split(' '));
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('names every hand rank', () => {
  const cases = {
    'As Ks Qs Js Ts 2d 3c': 'Royal flush',
    '9s 8s 7s 6s 5s Ad Ac': 'Straight flush',
    '9s 9h 9d 9c 5s Ad Ac': 'Four of a kind',
    '9s 9h 9d 5c 5s Ad Kc': 'Full house',
    'As 9s 7s 4s 2s Ad Kc': 'Flush',
    'As 2h 3d 4c 5s 9d Kc': 'Straight',
    '9s 9h 9d 4c 5s Ad Kc': 'Three of a kind',
    '9s 9h 5d 5c 2s Ad Kc': 'Two pair',
    '9s 9h 5d 4c 2s Ad Kc': 'Pair',
    '9s 7h 5d 4c 2s Ad Kc': 'High card'
  };
  for (const [cards, name] of Object.entries(cases)) assert.equal(ev(cards).name, name, cards);
});

test('breaks ties correctly', () => {
  const beats = (a, b) => assert.equal(compare(ev(a).score, ev(b).score), 1, `${a} > ${b}`);
  beats('2h 3d 4c 5s 6d 9c Kc', 'As 2h 3d 4c 5s 9d Kc'); // six-high beats the wheel
  beats('9s 9h Ad 4c 2s 7d 5c', '9d 9c Kd 4h 2d 7s 5h'); // kicker
  beats('Ks Kh Kd 2c 2s 5d 7c', 'Qs Qh Qd Ac As 5h 7d'); // trips decide a full house
  assert.equal(compare(ev('As Ks Qd Jc Ts 2d 3c').score, ev('Ah Kh Qd Jc Ts 2d 3c').score), 0);
});

test('chips are conserved and every hand finishes, over 1500 random hands', () => {
  const rng = seeded(7);
  let s = null, showdowns = 0, folds = 0, allIns = 0;
  for (let h = 0; h < 1500; h++) {
    let step = deal(s, rng), guard = 0;
    for (;;) {
      s = step.state;
      for (const e of step.events) {
        const v = e.view;
        assert.equal(v.stacks[0] + v.stacks[1] + v.bets[0] + v.bets[1] + v.pot, START * 2, e.type);
        assert.ok([...v.stacks, ...v.bets, v.pot].every(n => n >= 0 && Number.isInteger(n)));
      }
      assert.deepEqual(step.events.at(-1).view.stacks, s.stacks); // last picture equals final state
      if (s.phase === 'over') break;
      const o = options(s), r = rng();
      const move = o.raise && r < 0.6 ? 'raise' : r > 0.97 ? 'fold' : 'call';
      step = act(s, move);
      assert.ok(++guard < 40);
    }
    if (s.stacks.includes(0)) allIns++;
    s.revealed ? (showdowns++, assert.equal(s.board.length, 5)) : folds++;
    assert.equal(new Set([...s.hands.flat(), ...s.board]).size, 4 + s.board.length);
  }
  assert.ok(showdowns > 100 && folds > 50 && allIns > 5, `${showdowns}/${folds}/${allIns}`);
});

test('short stacks run out the board without a stuck turn', () => {
  for (const stacks of [[20, 1980], [1980, 20], [30, 1970], [1970, 30]]) for (const dealer of [0, 1]) {
    let { state } = deal({ stacks, dealer }, seeded(3));
    let guard = 0;
    while (state.phase !== 'over') {
      state = act(state, options(state).raise ? 'raise' : 'call').state;
      assert.ok(++guard < 20);
    }
    assert.equal(state.stacks[0] + state.stacks[1], 2000);
  }
});

test('opponent always picks a legal move and does not read hidden cards', () => {
  const rng = seeded(11);
  for (let i = 0; i < 60; i++) {
    let { state } = deal(null, rng);
    while (state.phase !== 'over') state = act(state, chooseAction(state, rng)).state;
  }
  const { state } = deal(null, seeded(5));
  const swapped = structuredClone(state);
  swapped.hands[1 - state.toAct] = ['As', 'Ah'];
  assert.equal(chooseAction(state, seeded(9)), chooseAction(swapped, seeded(9)));
});

test('equity is sensible', () => {
  const aces = equity(['As', 'Ah'], [], 1500, seeded(2));
  const trash = equity(['7s', '2h'], [], 1500, seeded(2));
  assert.ok(aces > 0.8 && aces < 0.9, String(aces));
  assert.ok(trash > 0.28 && trash < 0.42, String(trash));
});
