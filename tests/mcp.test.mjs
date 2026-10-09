import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
const root=fileURLToPath(new URL('..',import.meta.url));
function client(config){
  const process=spawn(config.command,config.args,{env:{...globalThis.process.env,...config.env},stdio:['pipe','pipe','pipe']});
  let id=0;const pending=new Map();let noise='';process.stderr.on('data',x=>noise+=x);
  createInterface({input:process.stdout}).on('line',line=>{const response=JSON.parse(line);const p=pending.get(response.id);if(p){clearTimeout(p.timer);pending.delete(response.id);p.resolve(response);}});
  const rpc=(method,params)=>new Promise((resolve,reject)=>{
    const reqId=++id,timer=setTimeout(()=>reject(Error(`MCP timed out: ${method} ${noise}`)),5000);pending.set(reqId,{resolve,timer});
    process.stdin.write(JSON.stringify({jsonrpc:'2.0',id:reqId,method,params})+'\n');
  });
  return {process,rpc,notify:(method)=>process.stdin.write(JSON.stringify({jsonrpc:'2.0',method})+'\n'),
    call:async(name,args={})=>(await rpc('tools/call',{name,arguments:args})).result};
}
test('two independent stdio MCPs share one field, preserve identity, and obey user start',async(t)=>{
  const data=await mkdtemp(join(tmpdir(),'robot-arena-test-'));
  const reservation=http.createServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));
  const spawnServer=()=>spawn(process.execPath,[resolve(root,'server.mjs')],{env:{...process.env,ARENA_DATA_DIR:data,ARENA_PORT:String(port)},stdio:['ignore','pipe','pipe']});
  let server=spawnServer();
  const base=`http://127.0.0.1:${port}`;let a,b;
  t.after(async()=>{a?.process.kill();b?.process.kill();server.kill();await new Promise(r=>setTimeout(r,100));await rm(data,{recursive:true,force:true});});
  for(let i=0;i<100;i++){try{const r=await fetch(base+'/api/state');if(r.ok)break;}catch{}await new Promise(r=>setTimeout(r,30));}
  const html=await(await fetch(base)).text(),token=html.match(/name="arena-control" content="([^"]+)"/)[1];
  const ctrl=action=>fetch(base+'/api/control',{method:'POST',headers:{'Content-Type':'application/json','X-Arena-Control':token},body:JSON.stringify({action})});
  assert.equal((await ctrl('start')).status,400);
  assert.equal((await ctrl('connect')).status,400,'arena cannot launch model sessions');
  assert.equal((await fetch(base+'/api/connection')).status,403);
  const setup=await(await fetch(base+'/api/connection',{headers:{'X-Arena-Control':token}})).json();
  assert.equal(setup.transport,'stdio');
  assert.deepEqual(Object.keys(setup.players.A.config.mcpServers),['robot_A']);
  assert.deepEqual(Object.keys(setup.players.B.config.mcpServers),['robot_B']);
  assert.equal(setup.players.A.config.mcpServers.robot_A.env.ARENA_DATA_DIR,data);
  assert.match(setup.players.A.prompt,/robot_A/);assert.match(setup.players.B.prompt,/robot_B/);
  assert.equal(JSON.stringify(setup).includes('tokens'),false,'export has no credentials');
  a=client(setup.players.A.config.mcpServers.robot_A);b=client(setup.players.B.config.mcpServers.robot_B);
  for(const c of [a,b]){const hello=await c.rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'test',version:'1'}});assert.equal(hello.result.protocolVersion,'2025-06-18');c.notify('notifications/initialized');
    const list=await c.rpc('tools/list');assert.deepEqual(list.result.tools.map(t=>t.name),['join_arena','observe_arena','act','wait_for_turn']);}
  assert.equal((await a.call('join_arena',{name:'平台 A'})).structuredContent.you,'A');assert.equal((await b.call('join_arena',{name:'平台 B'})).structuredContent.you,'B');
  let s=(await a.call('observe_arena')).structuredContent;assert.equal(s.status,'waiting');assert.equal(s.robots.B.x,null);
  assert.equal((await a.call('act',{matchId:s.matchId,round:1,action:'wait'})).isError,true);
  assert.equal((await ctrl('start')).status,200);
  const args={matchId:s.matchId,round:1,action:'wait'};
  assert.equal((await a.call('act',args)).structuredContent.accepted,true);assert.equal((await b.call('act',args)).structuredContent.accepted,true);
  s=(await a.call('wait_for_turn',{matchId:s.matchId,afterRound:1,timeoutSeconds:1})).structuredContent;assert.equal(s.round,2);
  assert.equal(s.lastRound.before,undefined);assert.equal((await a.rpc('tools/call',{name:'start',arguments:{}})).error.code,-32602);
  const conn=JSON.parse(await readFile(join(data,'connection.json'),'utf8'));
  const stolen=await fetch(base+'/api/agent',{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${conn.tokens.A}`},body:JSON.stringify({side:'B',method:'join_arena'})});assert.equal(stolen.status,403);
  assert.equal((await fetch(base+'/api/state',{headers:{Origin:'https://unrelated.example'}})).status,403);
  assert.equal((await fetch(base+'/api/control',{method:'POST',body:JSON.stringify({action:'start'})})).status,403);
  assert.equal((await ctrl('reset')).status,200);
  const reset=(await a.call('observe_arena')).structuredContent;
  assert.notEqual(reset.matchId,s.matchId);assert.equal(reset.nextAction,'wait');
  assert.equal(reset.robots.A.name,'平台 A');assert.equal(reset.robots.A.ready,true);assert.equal(reset.robots.B.ready,true);
  const waiting=[a,b].map(c=>c.call('wait_for_turn',{matchId:reset.matchId,afterRound:0,timeoutSeconds:1}));
  assert.equal((await ctrl('start')).status,200,'start next match without rejoining');
  for(const result of await Promise.all(waiting))assert.equal(result.structuredContent.status,'running');
  const nextArgs={matchId:reset.matchId,round:1,action:'wait'};
  await a.call('act',nextArgs);await b.call('act',nextArgs);
  assert.equal((await a.call('wait_for_turn',{matchId:reset.matchId,afterRound:1,timeoutSeconds:1})).structuredContent.round,2);
  await ctrl('reset');assert.equal((await ctrl('demo')).status,200);
  const demo=(await a.call('observe_arena')).structuredContent;assert.equal(demo.mode,'demo');assert.equal(demo.nextAction,'wait');
  assert.equal((await a.call('act',{matchId:demo.matchId,round:1,action:'wait'})).isError,true);
  await ctrl('reset');
  const restored=(await a.call('observe_arena')).structuredContent;
  assert.equal(restored.robots.A.name,'平台 A');assert.equal(restored.robots.B.name,'平台 B');
  assert.equal(restored.robots.A.ready,true);assert.equal(restored.robots.B.ready,true);
  await new Promise(r=>{server.once('exit',r);server.kill();});server=spawnServer();
  for(let i=0;i<100;i++){try{const r=await fetch(base+'/api/state');if(r.ok)break;}catch{}await new Promise(r=>setTimeout(r,30));}
  const resumed=(await a.call('observe_arena')).structuredContent;
  assert.equal(resumed.robots.A.name,'平台 A');assert.equal(resumed.robots.A.ready,true);
  assert.equal((await b.call('observe_arena')).structuredContent.robots.B.name,'平台 B');
  const resumedConn=JSON.parse(await readFile(join(data,'connection.json'),'utf8'));
  assert.deepEqual(resumedConn.tokens,conn.tokens,'MCP identities survive service restart');
  assert.equal((await ctrl('start')).status,200,'existing control permission survives restart');
});
