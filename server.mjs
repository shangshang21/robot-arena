import http from 'node:http';
import { readFile, writeFile, mkdir, appendFile, rename } from 'node:fs/promises';
import { resolve, dirname, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { buildConnections } from './connection.mjs';
import { Arena, demoDecision } from './engine.mjs';

const ROOT=dirname(fileURLToPath(import.meta.url)),PUBLIC=resolve(ROOT,'public');
const DATA=process.env.ARENA_DATA_DIR||(basename(dirname(ROOT))==='outputs'?resolve(ROOT,'../../work/robot-arena'):resolve(ROOT,'work'));
const PORT=Number(process.env.ARENA_PORT||8765);
if(!Number.isInteger(PORT)||PORT<1024||PORT>65535)throw Error('Invalid ARENA_PORT');
await mkdir(DATA,{recursive:true});
let previous={};
try{previous=JSON.parse(await readFile(resolve(DATA,'connection.json'),'utf8'));}catch{}
const secret=value=>typeof value==='string'&&/^[a-f0-9]{48}$/.test(value)?value:randomBytes(24).toString('hex');
const arena=new Arena(),tokens={A:secret(previous.tokens?.A),B:secret(previous.tokens?.B)};
const admin=secret(previous.control);
let roster={},rosterWrite=Promise.resolve();
try{roster=JSON.parse(await readFile(resolve(DATA,'players.json'),'utf8'));}catch{}
function restorePlayers(){
  for(const side of ['A','B'])if(roster[side]?.ready===true&&typeof roster[side].name==='string')
    Object.assign(arena.robots[side],{ready:true,name:roster[side].name.slice(0,32),lastSeen:Number(roster[side].lastSeen)||0});
}
restorePlayers();
function savePlayers(){
  roster=Object.fromEntries(['A','B'].map(side=>{const {name,ready,lastSeen}=arena.robots[side];return [side,{name,ready,lastSeen}];}));
  const data=JSON.stringify(roster,null,2);
  rosterWrite=rosterWrite.catch(()=>{}).then(async()=>{
    const file=resolve(DATA,'players.json');await writeFile(file+'.tmp',data);await rename(file+'.tmp',file);
  });return rosterWrite;
}
const clients=new Set();let demoTimer=null,shutdown=false;
const safeEqual=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const state=()=>arena.snapshot();
const broadcast=()=>{const payload=`data: ${JSON.stringify(state())}\n\n`;for(const c of clients)c.write(payload);};
arena.on('change',()=>{
  broadcast();
  const last=arena.history.at(-1);
  if(last && last.round!==arena.persistedRound){arena.persistedRound=last.round;
    appendFile(resolve(DATA,`${arena.matchId}.jsonl`),JSON.stringify(last)+'\n').catch(()=>{});}
});
function runDemo(){
  if(arena.status==='running'||arena.status==='paused')throw Error('请等当前比赛结束，或重置后再演示。');
  clearInterval(demoTimer);arena.reset({mode:'demo'});
  for(const s of ['A','B']){arena.robots[s].ready=true;arena.robots[s].name=s==='A'?'EMBER / 规则演示':'FROST / 规则演示';}
  arena.notify();
  demoTimer=setInterval(()=>{
    if(arena.mode!=='demo'||arena.status!=='running')return;
    const current=arena.snapshot();
    for(const side of ['A','B'])if(!arena.pending[side])arena.submit(side,{...demoDecision(current,side),matchId:current.matchId,round:current.round});
  },1000);
  return state();
}
async function body(req){let text='';for await(const b of req){text+=b;if(text.length>65536)throw Error('请求过大');}return JSON.parse(text||'{}');}
function respond(res,code,data){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  const host=`127.0.0.1:${PORT}`,local=`http://${host}`;
  if(req.headers.host!==host || (req.headers.origin&&req.headers.origin!==local)){respond(res,403,{error:'只允许本地场地访问'});return;}
  try{
    const url=new URL(req.url,local);
    if(req.method==='GET'&&url.pathname==='/api/state'){respond(res,200,state());return;}
    if(req.method==='GET'&&url.pathname==='/api/events'){
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});
      res.write(`data: ${JSON.stringify(state())}\n\n`);clients.add(res);req.on('close',()=>clients.delete(res));return;
    }
    if(req.method==='GET'&&url.pathname==='/api/history'){respond(res,200,{matchId:arena.matchId,history:arena.history});return;}
    if(req.method==='GET'&&url.pathname==='/api/connection'){
      if(!safeEqual(req.headers['x-arena-control'],admin)){respond(res,403,{error:'控制权限无效'});return;}
      respond(res,200,buildConnections(ROOT,DATA));return;
    }
    if(req.method==='POST'&&url.pathname==='/api/control'){
      if(!safeEqual(req.headers['x-arena-control'],admin)){respond(res,403,{error:'控制权限无效'});return;}
      const {action}=await body(req);let result;
      if(action==='start')result=arena.start();
      else if(action==='pause')result=arena.pause();
      else if(action==='reset'){
        const keepPlayers=arena.mode==='mcp';
        clearInterval(demoTimer);demoTimer=null;arena.persistedRound=0;arena.reset({mode:'mcp',keepPlayers});
        if(!keepPlayers){restorePlayers();arena.notify();}
        result=state();
      }
      else if(action==='demo')result=runDemo();
      else throw Error('未知控制操作');
      respond(res,200,result);return;
    }
    if(req.method==='POST'&&url.pathname==='/api/agent'){
      const {side,method,args={}}=await body(req);
      if(!tokens[side]||!safeEqual(req.headers.authorization,`Bearer ${tokens[side]}`)){respond(res,403,{error:'机器人身份无效'});return;}
      let result;
      if(method==='join_arena'){result=arena.join(side,args.name);await savePlayers();}
      else if(method==='observe_arena'){arena.touch(side);result=arena.snapshot(side);}
      else if(method==='act'){
        if(arena.mode!=='mcp')throw Error('当前是规则演示，请等待用户重置回 MCP 比赛。');
        result=arena.submit(side,args);
      }
      else if(method==='wait_for_turn')result=await arena.wait(side,args);
      else throw Error('机器人不能执行此操作');
      respond(res,200,result);return;
    }
    if(req.method==='GET'){
      const rel=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname).replace(/^\//,'');
      const file=resolve(PUBLIC,rel);
      if(!file.startsWith(PUBLIC+'\\')&&!file.startsWith(PUBLIC+'/')){respond(res,403,{error:'禁止访问'});return;}
      let data=await readFile(file);
      const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml'};
      if(extname(file)==='.html')data=Buffer.from(data.toString().replace('__CONTROL_TOKEN__',admin));
      res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-cache',
        'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"});res.end(data);return;
    }
    respond(res,404,{error:'不存在'});
  }catch(e){respond(res,e.code==='ENOENT'?404:400,{error:e.message});}
});
const keepalive=setInterval(()=>{for(const c of clients)c.write(': heartbeat\n\n');},15000);
server.listen(PORT,'127.0.0.1',async()=>{
  await writeFile(resolve(DATA,'connection.json'),JSON.stringify({port:PORT,tokens,control:admin,pid:process.pid},null,2));
  console.log(`Robot arena: http://127.0.0.1:${PORT}`);
  await writeFile(resolve(DATA,'server.pid'),String(process.pid));
});
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?`Port ${PORT} is already in use. Open http://127.0.0.1:${PORT} or set ARENA_PORT.`:e.message);process.exit(1);});
function close(){if(shutdown)return;shutdown=true;clearInterval(keepalive);clearInterval(demoTimer);clearTimeout(arena.timer);for(const c of clients)c.end();server.close(()=>process.exit(0));}
process.on('SIGINT',close);process.on('SIGTERM',close);
