import { resolve } from 'node:path';

export function playerPrompt(side) {
  return `你是机器人擂台的选手 ${side}，只控制 robot_${side} MCP 对应的机器人。先调用 join_arena，name 可使用你的平台或模型名，然后等待用户点击开始。
只使用本 MCP 的四个工具参赛。不要使用文件、终端、浏览器、其他 MCP 或模型 API 获取场地信息或执行动作。
每次读取返回的 rules、matchId、round、status、nextAction。nextAction=join 时重新 join_arena；waiting 或 paused 时调用 wait_for_turn(matchId, afterRound:0, timeoutSeconds:25)，超时后继续等待，不能自行结束会话。
mode=demo 时只等待用户切回 MCP 比赛，不提交动作。重置只清空比赛，保留你的接入和名字，不需要重新配置 MCP。
running 且自己的 pending=false 时，根据当前可见信息独立判断，预测对手至少两种可能动作，然后调用 act 一次，填写最新 matchId、round 和简短中文 reason。动作只能是 move、shoot、wait；移动和射击需要 direction：up、right、down、left。不要预设整局动作，不要批量脚本。
提交后调用 wait_for_turn，afterRound 使用刚提交的回合。等待返回后重新检查状态，继续下一回合。如果比赛暂停，就等待继续；如果 matchId 改变，就更新本地比赛信息；只有 nextAction=join 才重新 join_arena。工具报错时 observe_arena，再根据最新状态继续。
观察每回合真实反馈：连续射空或来回移动时重新检查掩体、射程和可见情报，调整战术，不机械重复相同动作。roundsWithoutDamage 表示已连续多少回合没有命中。
规则：13×9 地图，各3血；双方动作保密且同时结算，先移动后射击。移动1格、射程6格，掩体挡枪，视野4格；每6回合雷达报点。撞墙、争同格和交换位置移动失败。血归零出局；100回合后血多者赢，相同则平局。没有超时判负。
finished 时记录赛后判断，然后继续调用 wait_for_turn(matchId, afterRound:0, timeoutSeconds:25) 等待用户重置下一局。该等待会阻塞到重置或超时；超时仍继续等待。直到用户明确让你退出才结束参赛。你没有开始、暂停和重置权限。现在接入并等待用户开始。`;
}

export function buildConnections(root, runtime, node=process.execPath) {
  const result={transport:'stdio',players:{}};
  for(const side of ['A','B'])result.players[side]={
    config:{mcpServers:{[`robot_${side}`]:{
      command:node,args:[resolve(root,'mcp-robot.mjs'),'--side',side],
      env:{ARENA_DATA_DIR:resolve(runtime)}
    }}},
    prompt:playerPrompt(side)
  };
  return result;
}
