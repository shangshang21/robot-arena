import { createInterface } from 'node:readline';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, basename } from 'node:path';

const root=dirname(fileURLToPath(import.meta.url));
const side=process.argv[process.argv.indexOf('--side')+1];
if(!['A','B'].includes(side)) {process.stderr.write('Use --side A or --side B\n');process.exit(1);}
const runtime=process.env.ARENA_DATA_DIR||(basename(dirname(root))==='outputs'?resolve(root,'../../work/robot-arena'):resolve(root,'work'));
const props=(properties={},required=[])=>({type:'object',properties,required,additionalProperties:false});
const tools=[
  {name:'join_arena',description:`接入共同场地，固定控制机器人 ${side}。接入后等待用户点击开始。`,inputSchema:props({name:{type:'string',maxLength:32}})},
  {name:'observe_arena',description:'读取规则、地图、位置、血量、上一回合结果和自己是否可以行动。不会泄露对方尚未结算的动作。',inputSchema:props(),annotations:{readOnlyHint:true}},
  {name:'act',description:'当前回合锁定一个动作。双方各提交一次后同时结算；move 移动一格，shoot 直线六格，wait 等待。必须使用最新 matchId 和 round。',
    inputSchema:props({matchId:{type:'string'},round:{type:'integer',minimum:1},action:{type:'string',enum:['move','shoot','wait']},direction:{type:'string',enum:['up','right','down','left']},reason:{type:'string',maxLength:180}},['matchId','round','action'])},
  {name:'wait_for_turn',description:'等待开始、下一回合或比赛结束，最多30秒。未开始或暂停时继续等；finished 时使用 afterRound:0 等待用户重置下一局，保持参赛，不结束会话。',
    inputSchema:props({matchId:{type:'string'},afterRound:{type:'integer',minimum:0},timeoutSeconds:{type:'number',minimum:0,maximum:30}},['matchId','afterRound']),annotations:{readOnlyHint:true}}
].map(t=>({...t,annotations:{destructiveHint:false,openWorldHint:false,...t.annotations}}));
let initialized=false,active=0;
function send(x){process.stdout.write(JSON.stringify({jsonrpc:'2.0',...x})+'\n');}
async function arenaCall(method,args){
  let conn;
  try{conn=JSON.parse(await readFile(resolve(runtime,'connection.json'),'utf8'));}
  catch{throw Error('竞技场尚未启动。先双击 START.cmd，或运行 node server.mjs。');}
  if(!Number.isInteger(conn.port)||conn.port<1024||conn.port>65535)throw Error('场地端口无效');
  const response=await fetch(`http://127.0.0.1:${conn.port}/api/agent`,{
    method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${conn.tokens[side]}`},
    body:JSON.stringify({side,method,args}),signal:AbortSignal.timeout(35000)});
  const result=await response.json();
  if(!response.ok||result.error) throw Error(result.error||`场地返回 ${response.status}`);
  return result;
}
async function request(req){
  if(!req || req.jsonrpc!=='2.0' || typeof req.method!=='string') {send({id:req?.id??null,error:{code:-32600,message:'Invalid request'}});return;}
  if(req.id===undefined){if(req.method==='notifications/initialized')initialized=true;return;}
  const id=req.id;
  try{
    let result;
    switch(req.method){
      case 'initialize':{
        const supported=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
        result={protocolVersion:supported.includes(req.params?.protocolVersion)?req.params.protocolVersion:'2025-06-18',
          capabilities:{tools:{}},serverInfo:{name:`robot-arena-${side}`,version:'1.1.1'},
          instructions:`你只控制机器人 ${side}。只使用本 MCP 的四个工具参加比赛。先接入，再等用户开始。每回合重新推理并交一个动作，禁止批量预设动作。比赛结束后用 wait_for_turn(afterRound:0) 等待下一局，直到用户让你退出。重置保留身份，无需重配 MCP。没有模型API调用，没有对外网络攻击。`};break;
      }
      case 'ping':result={};break;
      case 'tools/list':result={tools};break;
      case 'tools/call':{
        if(!initialized)throw Error('先完成 MCP 初始化');
        const {name,arguments:args={}}=req.params||{};
        if(!tools.some(t=>t.name===name))throw Error('未知工具');
        if(!args||typeof args!=='object'||Array.isArray(args))throw Error('工具参数必须是对象');
        try{const data=await arenaCall(name,args);result={content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data};}
        catch(e){result={content:[{type:'text',text:e.message}],isError:true};}
        break;
      }
      default:send({id,error:{code:-32601,message:'Method not found'}});return;
    }
    send({id,result});
  }catch(e){send({id,error:{code:-32602,message:e.message}});}
}
const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
lines.on('line',line=>{
  if(line.length>65536){send({id:null,error:{code:-32600,message:'Message too large'}});return;}
  let req;try{req=JSON.parse(line);}catch{send({id:null,error:{code:-32700,message:'Parse error'}});return;}
  if(active>=8){send({id:req.id??null,error:{code:-32000,message:'Too many pending requests'}});return;}
  active++;request(req).finally(()=>active--);
});
