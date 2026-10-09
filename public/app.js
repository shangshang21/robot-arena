const $=id=>document.getElementById(id),COLORS={A:'#ffa55c',B:'#6cdeef'};
const controlToken=document.querySelector('meta[name="arena-control"]').content;
let live=null,scene=null,animationStart=0,lastAnimated='',toastTimer,noticeTimer,busy=false,replayHistory=null;
const canvas=$('board'),ctx=canvas.getContext('2d');
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const pad=n=>String(n).padStart(2,'0');
function notify(text){$('notification').textContent=text;$('notification').classList.add('visible');clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('notification').classList.remove('visible'),6500);}
async function control(action){
  if(busy)return;busy=true;
  const button=$(action);
  if(button)button.disabled=true;
  try{const r=await fetch('/api/control',{method:'POST',headers:{'Content-Type':'application/json','X-Arena-Control':controlToken},body:JSON.stringify({action})});
    const data=await r.json();if(!r.ok)throw Error(data.error);
    if(action==='demo')notify('已载入本地规则机器人。点击开始观看演示，不消耗模型额度。');
    if(action==='reset'){returnToLive();notify('比赛已重置，保留双方 MCP 接入。双方就绪后可直接开始下一局。');}
  }catch(e){notify(e.message);}finally{busy=false;if(live)updateUI(live);}
}
for(const id of ['demo','start','pause','reset'])$(id).addEventListener('click',()=>control(id));
let connectionData=null;
async function openHelp(){
  if(!$('help').open)$('help').showModal();
  try{
    const response=await fetch('/api/connection',{headers:{'X-Arena-Control':controlToken}});
    const data=await response.json();if(!response.ok)throw Error(data.error);
    connectionData=data;
    for(const side of ['A','B'])$('config-'+side).value=JSON.stringify(data.players[side].config,null,2);
    $('setup-note').textContent='两个平台各添加一套本地 STDIO MCP；添加后发送对应参赛指令。工具等待超时建议设为 40 秒以上。';
  }catch(e){connectionData=null;$('setup-note').textContent='暂时无法读取配置：'+e.message;}
  for(const side of ['A','B'])for(const kind of ['config','prompt'])$('copy-'+kind+'-'+side).disabled=!connectionData;
}
async function copySetup(side,kind){
  if(!connectionData)return;
  const value=kind==='config'?JSON.stringify(connectionData.players[side].config,null,2):connectionData.players[side].prompt;
  try{await navigator.clipboard.writeText(value);$('setup-note').textContent=`已复制 ${side} 方${kind==='config'?' MCP 配置':'参赛指令'}。`;
  }catch{
    $('config-'+side).value=value;$('config-'+side).focus();$('config-'+side).select();
    $('setup-note').textContent='内容已选中，按 Ctrl+C 复制。';
  }
}
for(const side of ['A','B'])for(const kind of ['config','prompt'])$('copy-'+kind+'-'+side).onclick=()=>copySetup(side,kind);
$('connect').onclick=openHelp;$('rules-open').onclick=openHelp;$('help-close').onclick=()=>$('help').close();
$('help').addEventListener('click',e=>{if(e.target===$('help')){const r=$('help').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('help').close();}});

function updateUI(s){
  const complete=s.robots.A.ready&&s.robots.B.ready;
  const labels={waiting:complete?'双方已就绪':'等待接入',running:'比赛进行中',paused:'比赛已暂停',finished:s.winner==='draw'?'本局平局':`机器人 ${s.winner} 获胜`};
  $('phase').textContent=replayHistory?`回放第 ${s.round} 回合`:labels[s.status];
  let detail=s.status==='waiting'?(complete?'点击开始，由你发出第一道指令':'先接入两个 AI，再开始比赛'):
    s.status==='running'?(s.roundsWithoutDamage>=8?`已连续 ${s.roundsWithoutDamage} 回合无命中，裁判仍正常推进`:'等待双方提交动作，再同时结算'):s.status==='paused'?'现场已冻结，点击继续恢复比赛':`${s.endReason} · 重置保留双方接入`;
  $('phase-detail').textContent=replayHistory?'正在查看历史动作；点击返回实时战场继续观战':detail;
  $('phase-dot').className='state-dot'+(s.status==='running'?' live':'');
  $('start').disabled=busy||!complete||s.status==='running'||s.status==='finished'||!!replayHistory;
  $('start').innerHTML=`<span class="play-icon">▶</span> ${s.status==='paused'?'继续比赛':'开始比赛'}`;
  $('pause').disabled=busy||s.status!=='running'||!!replayHistory;
  $('reset').disabled=busy||!!replayHistory;
  $('connect').disabled=false;
  $('connect').innerHTML='MCP 接入配置 <span>↗</span>';
  $('demo').disabled=busy||!['waiting','finished'].includes(s.status)||!!replayHistory;
  $('mode').textContent=replayHistory?'比赛回放':s.mode==='demo'?'规则机器人演示':s.radarPulse?'雷达脉冲 · 坐标公布':'MCP · 有限视野';
  $('mode').className='mode-badge'+(s.mode==='demo'?' demo':'');
  $('round').textContent=s.status==='waiting'?'—':pad(s.round);
  for(const side of ['A','B']){
    const r=s.robots[side];
    const nameParts=r.name.split('/');$('name-'+side).replaceChildren(document.createTextNode(nameParts[0].trim()));
    if(nameParts[1]){const small=document.createElement('span');small.textContent=nameParts[1].trim();$('name-'+side).append(small);}
    $('hp-'+side).innerHTML=`${r.hp} <small>/ 3</small>`;
    [...$('health-'+side).children].forEach((el,i)=>el.classList.toggle('empty',i>=r.hp));
    $('pos-'+side).textContent=`${pad(r.x)}, ${pad(r.y)}`;$('stats-'+side).textContent=`${r.hits} / ${r.shots}`;
    let conn=r.ready?'已接入':'未接入';
    $('link-'+side).textContent=conn;$('link-'+side).className='link-state'+(r.ready?' ready':'');
    const d=$('decision-'+side);
    d.className='decision-state'+(s.status==='running'?(s.pending[side]?' submitted':' thinking'):'');
    d.querySelector('span').textContent=s.status==='finished'?(r.hp===0?'本局归零，保持接入':'本局结束，保持接入'):s.status==='paused'?'等待继续比赛':s.status==='running'?(s.pending[side]?'动作已锁定，等待结算':`等待 ${side} 提交动作`):r.ready?'已就绪，等待你开始':'等待机器人接入';
    $('thought-'+side).textContent=r.thought||'接入后，这里会显示机器人每回合的判断。';
    $('sync-'+side).className=s.pending[side]?'active':'';
  }
  const submitted=['A','B'].filter(x=>s.pending[x]);
  $('turn-status').textContent=replayHistory?'历史回合，双方动作已结算':s.status==='running'?(submitted.length===2?'双方已提交，即将结算':submitted.length?`${submitted[0]} 已提交，等待另一方`:'等待双方提交动作'):s.status==='finished'?'比赛结束':complete?'双方准备完毕':'双方尚未接入';
  const overlay=$('overlay');overlay.className='arena-overlay'+(s.status==='running'?' hidden':'')+(s.winner==='A'?' win-a':s.winner==='B'?' win-b':'');
  $('overlay-kicker').textContent={waiting:'STANDING BY',running:'LIVE',paused:'TIME OUT',finished:s.winner==='draw'?'DRAW':'MATCH COMPLETE'}[s.status];
  $('overlay-title').textContent={waiting:complete?'双方已就绪':'擂台已就绪',running:'',paused:'比赛暂停',finished:s.winner==='draw'?'势均力敌':`${s.winner==='A'?'赤焰':'凛霜'}获胜`}[s.status];
  $('overlay-body').textContent=s.status==='finished'?`${s.endReason} · ${s.historyLength} 回合 · 重置后可再战`:s.status==='paused'?'机器人会等待你的继续指令。':complete?'双方保持接入，点击开始比赛。':'接入双方，然后由你开始。';
  $('replay').disabled=!s.historyLength;
}
function addRecord(rec){
  if(!rec)return;const feed=$('feed');feed.querySelector('.empty-feed')?.remove();
  for(const e of rec.events){
    const row=document.createElement('div');row.className='feed-row '+e.type;
    const values=[['feed-round',pad(rec.round)],['feed-side '+e.side,e.side==='A'?'A / EMBER':'B / FROST'],['feed-text',e.text],['feed-tag',{move:'MOVE',blocked:'BLOCKED',wait:'WAIT',hit:'HIT −1',miss:'MISS'}[e.type]]];
    for(const [cls,value]of values){const span=document.createElement('span');span.className=cls;span.textContent=value;row.append(span);}feed.prepend(row);
  }
  while(feed.children.length>160)feed.lastChild.remove();
}
let lastRecordKey='',matchKey='';
function receive(s){
  if(matchKey!==s.matchId){matchKey=s.matchId;lastRecordKey='';$('feed').replaceChildren();
    const empty=document.createElement('div');empty.className='empty-feed';empty.innerHTML='<span>01</span><p>第一声枪响，还在等待你的指令。</p>';$('feed').append(empty);
    if(replayHistory)returnToLive();
  }
  live=s;
  const key=s.lastRound?`${s.matchId}:${s.lastRound.round}`:'';
  if(key&&key!==lastRecordKey){lastRecordKey=key;addRecord(s.lastRound);
    if(!replayHistory){animationStart=performance.now();lastAnimated=key;const hits=s.lastRound.events.filter(e=>e.type==='hit');
      $('round-toast').textContent=hits.length?hits.map(e=>`${e.side} 命中`).join(' · '):`回合 ${pad(s.lastRound.round)} 已结算`;
      $('round-toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('round-toast').classList.remove('show'),1800);
      if(hits.length&&!reduced){$('battlefield').classList.remove('hit');requestAnimationFrame(()=>$('battlefield').classList.add('hit'));}
    }
  }
  if(!replayHistory){scene=s;updateUI(s);}
}
let loadedOnce=false;
const stream=new EventSource('/api/events');
stream.onmessage=async e=>{
  receive(JSON.parse(e.data));$('connection-status').innerHTML='<i></i> 本机场地已连接';
  if(!loadedOnce){loadedOnce=true;try{const h=await (await fetch('/api/history')).json();if(h.matchId===live.matchId&&h.history.length){$('feed').replaceChildren();for(const rec of h.history)addRecord(rec);}}catch{}}
};
stream.onerror=()=>{$('connection-status').textContent='场地断开，正在重连…';};

// Procedural rendering keeps every position, health bar and firing trace tied to actual game state.
function rounded(c,x,y,w,h,r,fill,stroke){c.beginPath();c.roundRect(x,y,w,h,r);if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.stroke();}}
function robot(c,x,y,size,side,facing,hp,time){
  const color=COLORS[side];c.save();c.translate(x,y);c.scale(size/56,size/56);
  const idle=hp>0&&!reduced?Math.sin(time*.002+(side==='A'?0:2))*.4:0;c.translate(0,idle);
  c.fillStyle='#0009';c.beginPath();c.ellipse(0,19,26,13,0,0,Math.PI*2);c.fill();
  if(hp>0){c.shadowColor=color;c.shadowBlur=12;c.strokeStyle=color+'55';c.lineWidth=1;c.beginPath();c.ellipse(0,9,28,18,0,0,Math.PI*2);c.stroke();c.shadowBlur=0;}
  rounded(c,-23,-4,12,25,3,'#192430','#465972');rounded(c,11,-4,12,25,3,'#192430','#465972');
  for(let j=0;j<4;j++){c.fillStyle='#506176';c.fillRect(-21,j*5-1,8,1);c.fillRect(13,j*5-1,8,1);}
  const body=c.createLinearGradient(0,-19,0,17);body.addColorStop(0,'#526479');body.addColorStop(.35,'#263545');body.addColorStop(1,'#15212f');
  rounded(c,-17,-17,34,33,5,body,'#6a8099');
  rounded(c,-13,-10,26,22,3,'#152030','#314a60');
  c.fillStyle=hp>0?color:'#536071';c.shadowColor=color;c.shadowBlur=hp>0?8:0;c.fillRect(-9,-8,18,3);c.shadowBlur=0;
  rounded(c,-5,-2,10,10,2,'#314a60','#58738d');c.fillStyle=hp>0?color:'#536071';c.fillRect(-2,1,4,4);
  c.fillStyle='#71849b';c.fillRect(-13,13,6,2);c.fillRect(7,13,6,2);
  c.save();const ang={right:0,down:Math.PI/2,left:Math.PI,up:-Math.PI/2}[facing]||0;c.rotate(ang);
  rounded(c,6,-4,23,8,2,'#39495d','#71869f');c.fillStyle=hp>0?color:'#536071';c.fillRect(23,-2,5,4);c.restore();
  c.strokeStyle='#0d1521';c.lineWidth=1;c.beginPath();c.moveTo(-16,-16);c.lineTo(-10,-11);c.moveTo(16,-16);c.lineTo(10,-11);c.stroke();
  if(hp===0){c.strokeStyle='#87919f';c.lineWidth=2;c.beginPath();c.moveTo(-10,-8);c.lineTo(8,9);c.moveTo(8,-8);c.lineTo(-10,9);c.stroke();}
  c.restore();
}
function portrait(side){const c=$('portrait-'+side).getContext('2d'),w=320,h=260,color=COLORS[side];c.clearRect(0,0,w,h);
  c.strokeStyle='#36435733';c.lineWidth=1;for(let i=30;i<w;i+=32){c.beginPath();c.moveTo(i,0);c.lineTo(i,h);c.stroke();}for(let i=30;i<h;i+=32){c.beginPath();c.moveTo(0,i);c.lineTo(w,i);c.stroke();}
  c.strokeStyle=color+'33';c.beginPath();c.ellipse(160,228,88,17,0,0,Math.PI*2);c.stroke();
  c.save();c.translate(160,134);
  const steel=c.createLinearGradient(-60,-80,70,100);steel.addColorStop(0,'#8192a4');steel.addColorStop(.28,'#344353');steel.addColorStop(.72,'#192431');steel.addColorStop(1,'#516173');
  rounded(c,-42,42,26,52,5,steel,'#55697f');rounded(c,16,42,26,52,5,steel,'#55697f');rounded(c,-50,86,38,14,3,'#263442','#50667d');rounded(c,13,86,38,14,3,'#263442','#50667d');
  rounded(c,-78,-18,35,61,7,steel,'#627990');rounded(c,43,-18,35,61,7,steel,'#627990');
  rounded(c,-50,-28,100,87,12,steel,'#6a829a');
  rounded(c,-34,-9,68,48,7,'#152335','#3b5974');
  c.strokeStyle=color;c.lineWidth=2;c.beginPath();c.moveTo(-27,0);c.lineTo(-14,13);c.lineTo(14,13);c.lineTo(27,0);c.stroke();
  c.shadowColor=color;c.shadowBlur=20;c.fillStyle=color;c.beginPath();c.arc(0,20,8,0,Math.PI*2);c.fill();c.shadowBlur=0;
  rounded(c,-29,-78,58,51,9,steel,'#8fa3b7');rounded(c,-24,-60,48,15,3,'#0d1824','#354b63');
  c.shadowColor=color;c.shadowBlur=15;rounded(c,-20,-57,40,7,2,color);c.shadowBlur=0;
  c.fillStyle=color;c.fillRect(-71,-8,5,17);c.fillRect(66,-8,5,17);
  c.fillStyle='#b9c9d7';for(const x of [-43,40])for(const y of [-16,42]){c.beginPath();c.arc(x,y,2,0,Math.PI*2);c.fill();}
  rounded(c,57,16,27,28,5,'#243447','#65819b');c.fillStyle=color;c.fillRect(65,23,12,12);
  c.restore();}
portrait('A');portrait('B');
let boardW=0,boardH=0;
function resize(){const r=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio,2);boardW=r.width;boardH=r.height;canvas.width=Math.round(r.width*dpr);canvas.height=Math.round(r.height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);}
new ResizeObserver(resize).observe(canvas);
function render(time){requestAnimationFrame(render);if(!scene||!boardW)return;
  const c=ctx,w=boardW,h=boardH,s=scene;
  c.clearRect(0,0,w,h);
  const cell=Math.min((w-54)/13,(h-45)/9),ox=(w-cell*13)/2,oy=(h-cell*9)/2+5;
  const center=p=>({x:ox+(p.x+.5)*cell,y:oy+(p.y+.5)*cell});
  c.strokeStyle='#2b3b5090';c.lineWidth=1;rounded(c,ox-1,oy-1,cell*13+2,cell*9+2,2,null,'#354960');
  for(let y=0;y<9;y++)for(let x=0;x<13;x++){
    const gx=ox+x*cell,gy=oy+y*cell;const tint=((x+y)%2===0)?'#162231':'#14202e';
    c.fillStyle=tint;c.fillRect(gx+1,gy+1,cell-2,cell-2);c.strokeStyle='#293d5350';c.strokeRect(gx+.5,gy+.5,cell,cell);
    c.fillStyle='#6c88a229';c.fillRect(gx+5,gy+5,2,2);
  }
  c.font=`${Math.max(8,cell*.21)}px Consolas,monospace`;c.textAlign='center';c.textBaseline='middle';c.fillStyle='#5c748f';
  for(let x=0;x<13;x++)c.fillText(pad(x),ox+(x+.5)*cell,oy-13);
  for(let y=0;y<9;y++){c.fillText(pad(y),ox-15,oy+(y+.5)*cell);c.fillText(pad(y),ox+cell*13+15,oy+(y+.5)*cell);}
  const last=s.lastRound,progress=reduced?1:Math.min(1,(time-animationStart)/480),ease=1-Math.pow(1-progress,3),age=time-animationStart;
  if($('ranges').checked)for(const side of ['A','B']){
    const r=s.robots[side];if(r.hp<=0)continue;
    for(const [dx,dy]of [[0,-1],[1,0],[0,1],[-1,0]])for(let n=1;n<=6;n++){
      const x=r.x+dx*n,y=r.y+dy*n;if(x<0||x>=13||y<0||y>=9||s.walls.some(p=>p[0]===x&&p[1]===y))break;
      c.fillStyle=COLORS[side]+'0c';c.fillRect(ox+x*cell+2,oy+y*cell+2,cell-4,cell-4);
    }
  }
  for(const [x,y]of s.walls){const xx=ox+x*cell,yy=oy+y*cell;
    c.fillStyle='#0005';c.fillRect(xx+5,yy+8,cell-5,cell-7);
    const g=c.createLinearGradient(0,yy,0,yy+cell);g.addColorStop(0,'#455a72');g.addColorStop(1,'#26384c');
    rounded(c,xx+4,yy+3,cell-8,cell-8,3,g,'#5a6f85');c.fillStyle='#60738a';c.fillRect(xx+7,yy+5,cell-14,2);
    c.strokeStyle='#1c2a3b';c.lineWidth=1;c.beginPath();c.moveTo(xx+7,yy+cell*.65);c.lineTo(xx+cell-7,yy+cell*.65);c.stroke();
    c.fillStyle='#a7b3bf70';for(let i=0;i<3;i++)c.fillRect(xx+cell*.23+i*cell*.17,yy+cell*.75,cell*.09,cell*.07);
  }
  if(s.radarPulse){const p=center({x:6,y:4});c.strokeStyle='#8be1be44';c.lineWidth=1;
    const radius=(time%2400)/2400*Math.max(w,h)*.55;c.beginPath();c.arc(p.x,p.y,radius,0,Math.PI*2);c.stroke();}
  for(const side of ['A','B']){
    const r=s.robots[side],from=last?.before?.[side],p={x:r.x,y:r.y};
    if(from&&age<600){p.x=from.x+(r.x-from.x)*ease;p.y=from.y+(r.y-from.y)*ease;}
    const pt=center(p);robot(c,pt.x,pt.y,cell*.81,side,r.facing,r.hp,time);
    c.font=`bold ${Math.max(8,cell*.2)}px Consolas,monospace`;c.fillStyle=COLORS[side];c.textAlign='center';c.fillText(side,pt.x,pt.y-cell*.38);
    const bx=pt.x-cell*.24,by=pt.y+cell*.36;for(let i=0;i<3;i++){c.fillStyle=i<r.hp?COLORS[side]:'#40526a';c.fillRect(bx+i*cell*.17,by,cell*.12,Math.max(2,cell*.035));}
  }
  if(last&&age>=300&&age<1800){const alpha=Math.max(0,1-(age-700)/1100);c.save();c.globalAlpha=alpha;
    for(const shot of last.shots||[]){
      const from=center(shot.from),end=center(shot.path.at(-1)||shot.from);c.strokeStyle=COLORS[shot.side];c.shadowColor=COLORS[shot.side];c.shadowBlur=14;c.lineWidth=2;
      c.beginPath();c.moveTo(from.x,from.y);c.lineTo(end.x,end.y);c.stroke();c.shadowBlur=0;
      if(shot.hit){c.strokeStyle=COLORS[shot.side];c.lineWidth=1.5;c.beginPath();c.arc(end.x,end.y,cell*.25+Math.min(age,700)/700*cell*.3,0,Math.PI*2);c.stroke();
        for(let i=0;i<8;i++){const a=i*Math.PI/4+age*.002,len=cell*(.1+Math.min(age,700)/700*.35);c.fillStyle=COLORS[shot.side];c.fillRect(end.x+Math.cos(a)*len,end.y+Math.sin(a)*len,2,2);}
        c.font=`bold ${Math.max(10,cell*.32)}px Consolas,monospace`;c.textAlign='center';c.fillStyle='#fff1d5';c.fillText('−1',end.x,end.y-cell*.58-Math.min(age,700)*.02);
      }
    }c.restore();
  }
}
requestAnimationFrame(render);

$('replay').onclick=async()=>{
  try{const data=await (await fetch('/api/history')).json();if(!data.history.length)return;
    replayHistory=data.history;$('replay-range').max=String(data.history.length);$('replay-range').value=String(data.history.length);
    $('replay-dialog').show();showReplay(data.history.length-1);
  }catch(e){notify('暂时无法加载回放：'+e.message);}
};
function showReplay(index){const rec=replayHistory[index];scene={...live,robots:rec.after,lastRound:rec,round:rec.round,status:'running',pending:{A:false,B:false},radarPulse:false,historyLength:rec.round};animationStart=performance.now();updateUI(scene);
  $('replay-title').textContent=`ROUND ${pad(rec.round)} / ${pad(replayHistory.length)}`;
  $('replay-record').replaceChildren();
  for(const side of ['A','B']){const p=document.createElement('p');p.textContent=`${side}：${rec.actions[side].reason||rec.actions[side].action}`;p.style.color=COLORS[side];$('replay-record').append(p);}
  for(const ev of rec.events){const p=document.createElement('p');p.textContent=`${ev.side} · ${ev.text}`;$('replay-record').append(p);}
}
$('replay-range').oninput=e=>showReplay(Number(e.target.value)-1);
function returnToLive(){replayHistory=null;$('replay-dialog').close();if(live){scene=live;updateUI(live);}animationStart=-10000;}
$('replay-close').onclick=returnToLive;$('replay-return').onclick=returnToLive;$('replay-dialog').addEventListener('cancel',returnToLive);
