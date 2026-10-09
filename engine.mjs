import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';

export const DIR = { up: [0,-1], right: [1,0], down: [0,1], left: [-1,0] };
export const RULES = Object.freeze({ width:13, height:9, hp:3, range:6, vision:4, radarEvery:6, maxRounds:100,
  actions:['move','shoot','wait'], directions:Object.keys(DIR),
  explanation:'双方每回合各交一个动作，同时结算。先移动，后射击。移动一格；射击沿上下左右直线最多六格，掩体挡住射线。机器人视野为曼哈顿距离四格，掩体遮挡视线；地图已知，但视野外对手位置未知，保留最后目击情报。每六回合雷达在行动前短暂公布对手当前坐标，不公布动作或血量。观众可以看全场。撞墙、抢同一格或交换位置，移动失败。命中扣一血，三血归零出局。同时归零平局；100回合后血多者赢，相同则平局。没有行动超时，慢思考不会被判输。' });
export const WALLS = [[6,1],[6,2],[6,4],[6,6],[6,7],[4,3],[4,5],[8,3],[8,5]];
const copy = x => structuredClone(x);
const equalPos = (a,b) => a.x===b.x && a.y===b.y;
export class Arena extends EventEmitter {
  constructor({paceMs=900}={}) { super(); this.paceMs=paceMs; this.timer=null; this.mode='mcp'; this.revision=0; this.reset(); }
  reset({mode=this.mode, keepPlayers=false}={}) {
    clearTimeout(this.timer); this.timer=null;
    const old=this.robots;
    this.mode=mode; this.matchId=randomUUID(); this.status='waiting'; this.round=1; this.winner=null;
    this.endReason=''; this.pending={}; this.history=[]; this.lastResolvedAt=0;this.intel={A:null,B:null};this.persistedRound=0;
    this.robots={};
    for(const side of ['A','B']) this.robots[side]={side,name:keepPlayers&&old?.[side]?.ready?old[side].name:side==='A'?'EMBER / 赤焰':'FROST / 凛霜',
      x:side==='A'?2:10,y:4,hp:3,facing:side==='A'?'right':'left',ready:keepPlayers?!!old?.[side].ready:false,
      lastSeen:keepPlayers?old?.[side].lastSeen||0:0,thought:'',shots:0,hits:0,moves:0};
    this.notify(); return this.snapshot();
  }
  notify() { this.revision++; this.emit('change',this.revision); }
  touch(side) { if(!this.robots[side]) throw Error('无效队伍'); this.robots[side].lastSeen=Date.now(); }
  join(side,name) {
    if(this.mode!=='mcp') throw Error('当前是规则机器人演示。请重置为 MCP 模式。');
    this.touch(side); const r=this.robots[side]; r.ready=true;
    if(typeof name==='string' && name.trim()) r.name=name.trim().slice(0,32);
    this.notify(); return this.snapshot(side);
  }
  start() {
    if(this.status==='finished') throw Error('比赛已经结束，请重置。');
    if(!this.robots.A.ready || !this.robots.B.ready) throw Error('请先让两个机器人接入。');
    if(this.status==='running') return this.snapshot();
    this.status='running'; this.notify(); this.schedule(); return this.snapshot();
  }
  pause() {
    if(this.status!=='running') throw Error('当前没有进行中的比赛。');
    clearTimeout(this.timer); this.timer=null; this.status='paused'; this.notify(); return this.snapshot();
  }
  isOpen(x,y) { return x>=0 && x<RULES.width && y>=0 && y<RULES.height && !WALLS.some(w=>w[0]===x&&w[1]===y); }
  submit(side,{matchId,round,action,direction,reason=''}) {
    this.touch(side);
    if(matchId!==this.matchId) throw Error('比赛已重置；重新读取场地，不要重试旧动作。');
    if(this.status!=='running') throw Error('比赛尚未开始、已暂停或已结束；先等待状态变化。');
    if(round!==this.round) throw Error('回合已变化；重新读取当前回合。');
    if(!this.robots[side].ready) throw Error('先调用 join_arena 接入。');
    if(!RULES.actions.includes(action)) throw Error('动作必须是 move、shoot 或 wait。');
    if(action!=='wait' && !DIR[direction]) throw Error('方向必须是 up、right、down 或 left。');
    if(typeof reason!=='string') throw Error('reason 必须是字符串。');
    const move={action,direction:action==='wait'?null:direction,reason:reason.slice(0,180)};
    if(this.pending[side]) {
      if(this.pending[side].action===move.action && this.pending[side].direction===move.direction)
        return {accepted:true,duplicate:true,matchId:this.matchId,round:this.round,status:this.status};
      throw Error('本回合已经锁定一个动作，不能修改。');
    }
    this.pending[side]=move; this.notify(); this.schedule();
    return {accepted:true,matchId:this.matchId,round,status:this.status,
      message:'动作已锁定。调用 wait_for_turn，等待对方和裁判结算。'};
  }
  schedule() {
    if(this.timer || this.status!=='running' || !this.pending.A || !this.pending.B) return;
    const delay=Math.max(0,this.paceMs-(Date.now()-this.lastResolvedAt));
    if(!delay) this.resolveRound();
    else this.timer=setTimeout(()=>{this.timer=null;this.resolveRound();},delay);
  }
  resolveRound() {
    if(this.status!=='running' || !this.pending.A || !this.pending.B) return;
    const before=copy(this.robots), actions=copy(this.pending), moves=[],shots=[],events=[];
    const targets={};
    for(const side of ['A','B']) {
      const r=this.robots[side],a=actions[side]; r.thought=a.reason;
      if(a.direction) r.facing=a.direction;
      targets[side]={x:r.x,y:r.y};
      if(a.action==='move') {
        const [dx,dy]=DIR[a.direction];
        if(this.isOpen(r.x+dx,r.y+dy)) targets[side]={x:r.x+dx,y:r.y+dy};
      }
    }
    const clash=equalPos(targets.A,targets.B) ||
      (equalPos(targets.A,before.B)&&equalPos(targets.B,before.A));
    for(const side of ['A','B']) {
      const r=this.robots[side],a=actions[side];
      if(a.action==='move') {
        const success=!clash&&!equalPos(targets[side],before[side]);
        if(success) { r.x=targets[side].x;r.y=targets[side].y;r.moves++; }
        moves.push({side,from:{x:before[side].x,y:before[side].y},to:{x:r.x,y:r.y},success});
        events.push({side,type:success?'move':'blocked',text:success?`移动到 (${r.x}, ${r.y})`:'移动受阻，停留原地'});
      } else if(a.action==='wait') events.push({side,type:'wait',text:'等待，保持当前位置'});
    }
    const damage={A:0,B:0};
    for(const side of ['A','B']) {
      const r=this.robots[side],a=actions[side],enemy=side==='A'?'B':'A';
      if(a.action!=='shoot') continue;
      r.shots++; const [dx,dy]=DIR[a.direction],path=[]; let hit=false,block=null;
      for(let n=1;n<=RULES.range;n++) {
        const x=r.x+dx*n,y=r.y+dy*n;
        if(!this.isOpen(x,y)) { if(x>=0&&x<RULES.width&&y>=0&&y<RULES.height) block={x,y}; break; }
        path.push({x,y});
        if(this.robots[enemy].x===x && this.robots[enemy].y===y) {hit=true;damage[enemy]++;r.hits++;break;}
      }
      shots.push({side,from:{x:r.x,y:r.y},path,hit,target:enemy,block});
      events.push({side,type:hit?'hit':'miss',text:hit?`命中 ${enemy}，造成 1 点伤害`:block?'射线被掩体挡住':'射击落空'});
    }
    for(const side of ['A','B']) this.robots[side].hp=Math.max(0,this.robots[side].hp-damage[side]);
    const record={round:this.round,before,after:copy(this.robots),actions,moves,shots,events,timestamp:Date.now()};
    this.history.push(record); this.pending={}; this.lastResolvedAt=Date.now();
    const a=this.robots.A.hp,b=this.robots.B.hp;
    if(a===0 || b===0 || this.round>=RULES.maxRounds) {
      this.status='finished'; this.winner=a===b?'draw':a>b?'A':'B';
      this.endReason=(a===0||b===0)?(a===b?'双方同时归零':'对手血量归零'):'达到回合上限，按剩余血量判定';
    } else this.round++;
    this.notify(); return record;
  }
  snapshot(side=null) {
    const robots=copy(this.robots);
    // Opponent's still-pending choice and explanation stay private until resolution.
    const pending={A:!!this.pending.A,B:!!this.pending.B};
    let lastRound=this.history.at(-1)||null,visibleCells=null,lastSeenEnemy=null;
    const radarPulse=this.status==='running'&&this.round%RULES.radarEvery===0;
    if(side){
      const r=robots[side],enemy=side==='A'?'B':'A';
      visibleCells=[];
      for(let y=0;y<RULES.height;y++)for(let x=0;x<RULES.width;x++)
        if(Math.abs(x-r.x)+Math.abs(y-r.y)<=RULES.vision&&this.canSee(r,{x,y}))visibleCells.push({x,y});
      const visible=visibleCells.some(p=>p.x===robots[enemy].x&&p.y===robots[enemy].y);
      if(visible||radarPulse)this.intel[side]={x:robots[enemy].x,y:robots[enemy].y,hp:visible?robots[enemy].hp:null,round:this.history.length,source:visible?'vision':'radar'};
      lastSeenEnemy=copy(this.intel[side]);
      robots[enemy]={side:enemy,name:robots[enemy].name,ready:robots[enemy].ready,visible,detectedBy:visible?'vision':radarPulse?'radar':null,
        x:visible||radarPulse?robots[enemy].x:null,y:visible||radarPulse?robots[enemy].y:null,hp:visible?robots[enemy].hp:null};
      if(lastRound)lastRound={round:lastRound.round,yourAction:copy(lastRound.actions[side]),
        yourEvents:copy(lastRound.events.filter(e=>e.side===side)),yourShots:copy(lastRound.shots.filter(e=>e.side===side))};
    }
    return {revision:this.revision,matchId:this.matchId,status:this.status,mode:this.mode,round:this.round,
      winner:this.winner,endReason:this.endReason,rules:RULES,walls:WALLS,robots,pending,
      you:side,nextAction:side?(this.mode!=='mcp'?'wait':!robots[side].ready?'join':this.status==='running'&&!pending[side]?'act':'wait'):null,
      lastRound,visibleCells,lastSeenEnemy,radarPulse,historyLength:this.history.length,
      roundsWithoutDamage:this.history.length-(this.history.findLastIndex(r=>r.events.some(e=>e.type==='hit'))+1)};
  }
  canSee(from,to){
    // Conservative supercover line: looking diagonally through a blocked corner is disallowed.
    const dx=to.x-from.x,dy=to.y-from.y,nx=Math.abs(dx),ny=Math.abs(dy),sx=Math.sign(dx),sy=Math.sign(dy);
    let x=from.x,y=from.y,ix=0,iy=0;
    while(ix<nx||iy<ny){
      const decision=(1+2*ix)*ny-(1+2*iy)*nx;
      if(decision===0){
        if(!this.isOpen(x+sx,y)||!this.isOpen(x,y+sy))return false;
        x+=sx;y+=sy;ix++;iy++;
      }else if(decision<0){x+=sx;ix++;}else{y+=sy;iy++;}
      if(x===to.x&&y===to.y)return true;
      if(!this.isOpen(x,y))return false;
    }
    return true;
  }
  async wait(side,{matchId,afterRound=0,timeoutSeconds=25}={}) {
    this.touch(side);
    const awaitingRematch=this.status==='finished'&&afterRound===0;
    const changed=()=>this.matchId!==matchId || (this.mode==='mcp'&&this.status==='running'&&this.round>afterRound&&!this.pending[side]) || (this.status==='finished'&&!awaitingRematch);
    if(!changed()) await new Promise(resolve=>{
      const finish=()=>{clearTimeout(timer);this.off('change',onChange);resolve();};
      const onChange=()=>{if(changed()) finish();};
      const timer=setTimeout(finish,Math.max(0,Math.min(30,Number(timeoutSeconds)||0))*1000);
      this.on('change',onChange);
    });
    this.touch(side); return this.snapshot(side);
  }
}

export function demoDecision(state,side) {
  const r=state.robots[side],enemy=state.robots[side==='A'?'B':'A'];
  const open=(x,y)=>x>=0&&x<RULES.width&&y>=0&&y<RULES.height&&!WALLS.some(w=>w[0]===x&&w[1]===y);
  if(r.x===enemy.x||r.y===enemy.y) {
    const dir=r.x===enemy.x?(enemy.y>r.y?'down':'up'):(enemy.x>r.x?'right':'left');
    const [dx,dy]=DIR[dir]; let clear=true;
    for(let n=1;n<Math.abs(r.x-enemy.x)+Math.abs(r.y-enemy.y);n++) if(!open(r.x+n*dx,r.y+n*dy)) clear=false;
    if(clear&&Math.abs(r.x-enemy.x)+Math.abs(r.y-enemy.y)<=RULES.range)
      return {action:'shoot',direction:dir,reason:'对手进入射程，锁定直线目标。'};
  }
  // A short, predictable demonstration route guarantees visible fire and a quick result.
  // Real MCP matches never call this function.
  if(r.y>0&&open(r.x,r.y-1))return {action:'move',direction:'up',reason:'演示路线：沿北侧通道绕过中央掩体。'};
  if(r.y===0&&Math.abs(r.x-enemy.x)>RULES.range)
    return {action:'move',direction:enemy.x>r.x?'right':'left',reason:'演示路线：靠近对手，让其进入射程。'};
  return {action:'wait',reason:'暂无有效路线，观察战场。'};
}
