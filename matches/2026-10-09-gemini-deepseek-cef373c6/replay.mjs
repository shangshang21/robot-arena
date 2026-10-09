import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Arena, RULES, WALLS } from '../../engine.mjs';

const evidence = JSON.parse(await readFile(new URL('./evidence.json', import.meta.url), 'utf8'));
const expectedAlternate = JSON.parse(await readFile(new URL('./counterfactual.json', import.meta.url), 'utf8'));
assert.deepEqual(RULES, evidence.rules, 'Arena rules differ from the recorded match');
assert.deepEqual(WALLS, evidence.walls, 'Arena map differs from the recorded match');
assert.equal(evidence.history.length, 20);

function play({ changeRound19 = false } = {}) {
  const arena = new Arena({ paceMs: 0 });
  arena.join('A');
  arena.join('B');
  arena.start();
  for (const row of evidence.history) {
    for (const side of ['A', 'B']) {
      const action = changeRound19 && row.round === 19 && side === 'B'
        ? { action: 'shoot', direction: 'right', reason: 'Counterfactual: fire on the approach lane instead of waiting.' }
        : row.actions[side];
      arena.submit(side, { ...action, matchId: arena.matchId, round: row.round });
    }
  }
  return arena;
}

// Ignore generated timestamps, connection metadata and names; compare game behavior.
function behavior(row) {
  const players = state => Object.fromEntries(['A', 'B'].map(side => [side,
    Object.fromEntries(['x', 'y', 'hp', 'facing', 'shots', 'hits', 'moves']
      .map(key => [key, state[side][key]]))]));
  return { round: row.round, actions: row.actions, before: players(row.before),
    after: players(row.after), moves: row.moves, shots: row.shots, events: row.events };
}

const original = play();
assert.deepEqual(original.history.map(behavior), evidence.history.map(behavior), 'Original replay differs from recorded behavior');
assert.equal(original.winner, 'A');
assert.equal(original.robots.A.hp, 1);
assert.equal(original.robots.B.hp, 0);

const alternate = play({ changeRound19: true });
assert.deepEqual(alternate.history.slice(0, 18).map(behavior), original.history.slice(0, 18).map(behavior));
assert.deepEqual(behavior(alternate.history[18]), behavior(expectedAlternate.round19));
assert.deepEqual(behavior(alternate.history[19]), behavior(expectedAlternate.round20));
assert.equal(alternate.winner, 'draw');
assert.equal(alternate.robots.A.hp, 0);
assert.equal(alternate.robots.B.hp, 0);
assert.equal(alternate.history.length, 20);

console.log(JSON.stringify({
  matchId: evidence.matchId,
  original: { winner: original.winner, hpA: original.robots.A.hp, hpB: original.robots.B.hp, verifiedRounds: original.history.length },
  experiment: { label: expectedAlternate.label, change: expectedAlternate.change,
    winner: alternate.winner, hpA: alternate.robots.A.hp, hpB: alternate.robots.B.hp, verifiedRounds: alternate.history.length },
}, null, 2));
