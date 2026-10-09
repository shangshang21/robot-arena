import test from 'node:test';
import assert from 'node:assert/strict';
import { Arena, RULES, demoDecision } from '../engine.mjs';
const ready=()=>{const a=new Arena({paceMs:0});a.join('A');a.join('B');a.start();return a;};
const act=(a,side,action='wait',direction,reason='')=>a.submit(side,{matchId:a.matchId,round:a.round,action,direction,reason});
test('both agents must join, and a single submission never advances the round',()=>{
  const a=new Arena({paceMs:0});assert.throws(()=>a.start());a.join('A');assert.throws(()=>a.start());a.join('B');a.start();
  act(a,'A');assert.equal(a.round,1);assert.equal(a.history.length,0);act(a,'B');assert.equal(a.round,2);
});
test('simultaneous lethal shots draw, regardless of submission order',()=>{
  for(const first of ['A','B']){const a=ready();Object.assign(a.robots.A,{x:4,y:4,hp:1});Object.assign(a.robots.B,{x:5,y:4,hp:1});
    act(a,first,'shoot',first==='A'?'right':'left');act(a,first==='A'?'B':'A','shoot',first==='A'?'left':'right');
    assert.equal(a.winner,'draw');assert.equal(a.status,'finished');assert.equal(a.robots.A.hp,0);assert.equal(a.robots.B.hp,0);
  }
});
test('movement is resolved before fire, so a predicted shot can be dodged',()=>{
  const a=ready();Object.assign(a.robots.A,{x:2,y:4});Object.assign(a.robots.B,{x:5,y:4});
  act(a,'A','shoot','right');act(a,'B','move','up');assert.equal(a.robots.B.hp,3);assert.equal(a.robots.B.y,3);
});
test('cover blocks shooting and movement',()=>{
  const a=ready();Object.assign(a.robots.A,{x:5,y:4});Object.assign(a.robots.B,{x:7,y:4});
  act(a,'A','shoot','right');act(a,'B');assert.equal(a.robots.B.hp,3);assert.deepEqual(a.history[0].shots[0].block,{x:6,y:4});
  act(a,'A','move','right');act(a,'B');assert.equal(a.robots.A.x,5);
});
test('same-cell and swap collisions are symmetric',()=>{
  for(const swap of [false,true]){const a=ready();Object.assign(a.robots.A,{x:2,y:0});Object.assign(a.robots.B,{x:swap?3:4,y:0});
    act(a,'B','move','left');act(a,'A','move','right');assert.equal(a.robots.A.x,2);assert.equal(a.robots.B.x,swap?3:4);
  }
});
test('stale match, stale round, and a second changed action cannot alter the arena',()=>{
  const a=ready(),old=a.matchId;act(a,'A','move','up');assert.throws(()=>act(a,'A','move','down'));
  assert.throws(()=>a.submit('B',{matchId:old,round:0,action:'wait'}));assert.equal(a.history.length,0);
  a.reset({keepPlayers:true});a.start();assert.throws(()=>a.submit('A',{matchId:old,round:1,action:'wait'}));
});
test('idempotent retransmission does not grant another action',()=>{
  const a=ready();act(a,'A','move','up');assert.equal(act(a,'A','move','up').duplicate,true);act(a,'B');assert.equal(a.robots.A.y,3);
});
test('the second submission receipt identifies the submitted round, even if it immediately resolves',()=>{
  const a=ready();act(a,'A');const receipt=act(a,'B');assert.equal(receipt.round,1);assert.equal(a.round,2);
});
test('pause freezes pending actions until resumed',()=>{
  const a=ready();act(a,'A');a.pause();assert.throws(()=>act(a,'B'));assert.equal(a.history.length,0);a.start();act(a,'B');assert.equal(a.history.length,1);
});
test('round limit gives the stronger remaining armor the win and equal armor draws',()=>{
  for(const unequal of [true,false]){const a=ready();a.round=RULES.maxRounds;a.robots.B.hp=unequal?2:3;act(a,'A');act(a,'B');assert.equal(a.winner,unequal?'A':'draw');}
});
test('fog hides exact opponent and never leaks before/after snapshots or sealed actions',()=>{
  const a=ready();act(a,'B','move','down','SECRET DIRECTION');const view=a.snapshot('A');
  assert.equal(view.robots.B.visible,false);assert.equal(view.robots.B.x,null);assert.equal(view.lastSeenEnemy,null);
  assert.equal(JSON.stringify(view).includes('SECRET DIRECTION'),false);
  act(a,'A');const next=a.snapshot('A');assert.equal(next.lastRound.before,undefined);assert.equal(next.lastRound.after,undefined);
  assert.equal(next.lastRound.actions,undefined);assert.equal(next.lastRound.yourAction.action,'wait');
});
test('sight blocked by cover; last-seen intelligence is retained without being refreshed while hidden',()=>{
  const a=ready();Object.assign(a.robots.A,{x:3,y:0});Object.assign(a.robots.B,{x:5,y:0});
  assert.equal(a.snapshot('A').robots.B.visible,true);a.robots.B.x=11;
  const hidden=a.snapshot('A');assert.equal(hidden.robots.B.x,null);assert.equal(hidden.lastSeenEnemy.x,5);
  Object.assign(a.robots.A,{x:5,y:4});Object.assign(a.robots.B,{x:7,y:4});assert.equal(a.snapshot('A').robots.B.visible,false);
});
test('a radar pulse discloses location for one round without revealing hidden health or actions',()=>{
  const a=ready();a.round=6;act(a,'B','move','down','PRIVATE');const view=a.snapshot('A');
  assert.equal(view.radarPulse,true);assert.equal(view.robots.B.detectedBy,'radar');assert.equal(view.robots.B.x,10);
  assert.equal(view.robots.B.hp,null);assert.equal(JSON.stringify(view).includes('PRIVATE'),false);act(a,'A');
  const after=a.snapshot('A');assert.equal(after.radarPulse,false);assert.equal(after.robots.B.x,null);assert.equal(after.lastSeenEnemy.x,10);
});
test('wait_for_turn wakes on start and reset without fast polling',async()=>{
  const a=new Arena({paceMs:0});a.join('A');a.join('B');const promise=a.wait('A',{matchId:a.matchId,afterRound:0,timeoutSeconds:1});
  a.start();assert.equal((await promise).status,'running');const old=a.matchId;
  const reset=a.wait('A',{matchId:old,afterRound:1,timeoutSeconds:1});a.reset();assert.notEqual((await reset).matchId,old);
});
test('reset keeps joined identities while clearing the completed match and pending actions',()=>{
  const a=ready();a.join('A','平台 A');a.join('B','平台 B');const old=a.matchId;
  a.robots.A.hp=1;act(a,'A','shoot','up');a.intel.A={x:10,y:4,round:1};
  const state=a.reset({keepPlayers:true});
  assert.notEqual(state.matchId,old);assert.equal(state.status,'waiting');assert.equal(state.round,1);
  assert.equal(state.robots.A.name,'平台 A');assert.equal(state.robots.B.name,'平台 B');
  assert.equal(state.robots.A.ready,true);assert.equal(state.robots.B.ready,true);
  assert.equal(state.robots.A.hp,3);assert.equal(state.robots.A.shots,0);
  assert.equal(state.pending.A,false);assert.equal(state.historyLength,0);assert.equal(a.snapshot('A').lastSeenEnemy,null);
  assert.equal(a.snapshot('A').nextAction,'wait');a.start();act(a,'A');act(a,'B');assert.equal(a.round,2);
});
test('a finished player can long-wait for reset without returning finished in a polling loop',async()=>{
  const a=ready();a.round=100;act(a,'A');act(a,'B');assert.equal(a.status,'finished');
  const old=a.matchId;let settled=false;
  const waiting=a.wait('A',{matchId:old,afterRound:0,timeoutSeconds:1}).then(s=>{settled=true;return s;});
  await new Promise(r=>setImmediate(r));assert.equal(settled,false);
  a.reset({keepPlayers:true});const state=await waiting;
  assert.notEqual(state.matchId,old);assert.equal(state.status,'waiting');assert.equal(state.robots.A.ready,true);
});
test('no-damage feedback counts actual misses and clears after a hit',()=>{
  const a=ready();act(a,'A','shoot','up');act(a,'B');assert.equal(a.snapshot().roundsWithoutDamage,1);
  Object.assign(a.robots.A,{x:2,y:0});Object.assign(a.robots.B,{x:3,y:0});
  act(a,'A','shoot','right');act(a,'B');assert.equal(a.snapshot().roundsWithoutDamage,0);
});
test('the free visual demo actually produces hits and a quick terminal result',()=>{
  const a=ready();
  while(a.status==='running'){
    const state=a.snapshot();for(const side of ['A','B'])a.submit(side,{...demoDecision(state,side),matchId:state.matchId,round:state.round});
  }
  assert.ok(a.history.length<=20);assert.ok(a.robots.A.hits>0&&a.robots.B.hits>0);
  assert.equal(a.robots.A.hp,0);assert.equal(a.robots.B.hp,0);assert.equal(a.winner,'draw');
});
