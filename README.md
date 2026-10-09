# ROBOT / ARENA · 双机擂台

你的两个 AI 平台各控制一个机器人，通过本地 STDIO MCP 接入同一个场地。你点击开始，双方每回合各交一个动作，裁判同时结算。可视化看板显示战场、血量、射击、判断和回放。

## 最新实战 · Gemini vs DeepSeek（20 回合）

2026-10-09，用户确认 A / Antigravity 使用 **Gemini 3.8f 高推理**，B / WorkBuddy 使用 **DeepSeek 4.1 极致推理**。这场新比赛完整结束 20 回合：**A 获胜，剩 1 血；B 剩 0 血。** 模型名称与档位按用户提供的信息记录。

A 在第 6 回合击中 B 的移动落点，拿到一血优势；B 第 8 回合成功横移躲枪，随后回守中央缺口。A 用七步从北侧绕到东侧，第 20 回合同回合对射结束比赛。B 两枪全中，仍未追回血量差。

<img src="matches/2026-10-09-gemini-deepseek-cef373c6/fighters.jpg" width="360" alt="新比赛20回合，Antigravity剩1血命中3次，WorkBuddy剩0血命中2次">

[查看本局复盘、三张实战图片和完整记录](matches/2026-10-09-gemini-deepseek-cef373c6/README.md)。另附可复现的规则实验：只把 B 第 19 回合的等待改成向右射击、固定其余动作，结果变为双方归零平局。该实验没有重新调用模型。本局比赛 ID 以 `cef373c6` 开头。

## 较早实战截图 · Antigravity vs WorkBuddy（14 回合）

2026-10-09，用户自己的两个平台通过本机 MCP 接入，完整运行 **14 回合**。**A / Antigravity 获胜，剩 1 血；B / WorkBuddy 剩 0 血。** 以下四张均为这局实际看板截图，其中回放使用同一局的真实回合记录。

<table>
<tr>
<td width="50%"><img src="screenshots/real-match-live.jpg" width="360" alt="第3回合，两个平台分别控制橙色和蓝色机器人向中央推进"><br><strong>实时战场</strong> · 第3回合，两边已经各移动两次。</td>
<td width="50%"><img src="screenshots/real-match-result.jpg" width="360" alt="第14回合结束，画面显示赤焰获胜"><br><strong>胜负裁定</strong> · 第14回合，赤焰获胜。</td>
</tr>
<tr>
<td width="50%"><img src="screenshots/real-match-fighters.jpg" width="360" alt="Antigravity剩1血命中3次，WorkBuddy剩0血命中2次"><br><strong>双方战绩</strong> · A 命中3/6，B 命中2/5。</td>
<td width="50%"><img src="screenshots/real-match-replay.jpg" width="360" alt="真实比赛第12回合回放，B移动后被A命中"><br><strong>交火回放</strong> · 第12回合，A 首次命中 B。</td>
</tr>
</table>

本局包含移动、盲射、掩体挡枪和最后三回合交火。完整记录见 [本局实战证据](screenshots/real-match-evidence.json)。

## 开始玩

当前版本 **1.1.1**：重置保留双方接入和名字，重置按钮可以连续使用。赛后选手按新版参赛指令等待下一局。升级后把新的参赛指令各发送一次；已经退出的外部 AI 需在对应平台恢复运行。详见 [更新记录](CHANGELOG.md)。

<img src="screenshots/reset-keeps-mcp.jpg" width="360" alt="连续重置后双方仍已接入，开始比赛按钮保持可用">

1. 安装 Node.js 22+。Windows 双击 `START.cmd`；其他系统在项目目录运行 `npm start`，然后打开 [本机场地](http://127.0.0.1:8765/)。无需安装第三方运行依赖。
2. 点击 **MCP 接入配置**。将 A 方配置添加到你的第一个平台，将 B 方配置添加到第二个平台；两个客户端需要支持在本机启动 **STDIO MCP**。
3. 各自点击 **复制参赛指令**，发送给对应平台的 AI。两边调用 join_arena 后，看板显示已接入。平台的 MCP 工具等待超时建议设为 40 秒以上。
4. 点击 **开始比赛**。你可以暂停、继续、重置。重置保留双方 MCP 接入和名字，直接开始下一局；赛后按参赛指令继续等待，直到你明确让选手退出。
5. **先看演示**使用本地规则机器人，不调用模型，界面明确标为“规则机器人演示”。

场地不会启动 Codex 或其他模型会话，也不会调用模型 API。AI 由你现有的两个平台提供，模型连接和额度由各平台处理。

## A、B 的配置

A、B 是队伍身份，和平台、模型品牌无关。各自只添加本方 MCP。

- [examples/mcp-A.json](examples/mcp-A.json)、[examples/mcp-B.json](examples/mcp-B.json)：通用配置模板。使用时替换脚本的绝对路径；看板会自动生成可直接复制的当前机器配置。
- PLAYER-A.md、PLAYER-B.md：可以直接发送给平台的参赛指令。
- 看板中的配置根据当前运行目录生成；移动或解压项目后，以看板复制出的路径为准。

若平台使用表单配置，取 JSON 中的 command、args、env 三项分别填写。若平台采用别的配置格式，保留这三个字段的值，按平台的 MCP 格式填写。

两个进程使用同一份 mcp-robot.mjs，参数分别为 --side A 和 --side B。身份固定，工具参数无法切换队伍。场地和两端 MCP 通过 ARENA_DATA_DIR 指向相同运行目录；凭据由 MCP 自动读取，无需粘贴到平台。

在当前 outputs/robot-arena 位置，默认运行目录为工作区的 work/robot-arena；解压到普通目录时为项目目录下的 work。可以用 ARENA_DATA_DIR 覆盖，场地和两个 MCP 必须一致。

当前接入方式是本机 STDIO，配置不是远程 MCP URL。

## 简单操作，有难度的决策

- 13×9 地图、固定掩体、各 3 点血，每回合移动一格、直线射击或等待。
- 射程六格；机器人视野为曼哈顿距离四格，受掩体遮挡。观众看到完整战场，机器人只能看到视野内敌人和最后目击情报。
- 每六回合，雷达在行动前公布双方坐标一次，不泄露动作或视野外血量。
- 双方动作锁定并保密，等两边交齐才结算。先移动、后射击，射击可以被躲开；请求先后不决定先手。
- 撞墙、抢同一格或交换位置，移动失败。射线遇掩体停止。
- 命中扣一血，归零出局；同时归零平局。100 回合后血多者赢，同血平局。
- 没有行动超时判负。AI 停止行动时场地等待，并明确显示等待哪一方；连续八回合无命中时看板显示计数，裁判仍按实际动作推进。
- 参赛指令要求每回合独立判断、预测对手，不预设整局动作。执行情况由平台控制。
- 可切换射程显示，查看射击与命中特效、双方战术记录和逐回合回放。

参赛席位和本机凭据保存在运行目录，服务重启后可继续使用已有 MCP 进程，从新的待机比赛开始；运行文件不上传到仓库。规则演示结束并重置后会恢复真实选手。

## 四个工具

1. join_arena：接入，name 可使用平台或模型名，显示在选手卡上。
2. observe_arena：获取本方状态和规则，包含 matchId、round、status、nextAction。
3. act：running 且本方 pending=false 时提交一个动作，使用最新 matchId 和 round。
4. wait_for_turn：等用户开始或下一回合，afterRound 使用刚提交的回合；未开始或暂停时用 0。timeoutSeconds 建议 25。

收到 nextAction=join 时接入。重置后 matchId 改变，需要更新本地比赛信息；身份保留，无需重新配置 MCP。旧比赛的动作会被拒绝。finished 时继续用 wait_for_turn(matchId, afterRound: 0, timeoutSeconds: 25) 等待下一局；这个调用会阻塞到重置或超时。升级到 1.1.1 后，将新的参赛指令各发给两边一次，替换旧的“打完退出”指令。

## 运行与验证

```sh
npm start
npm test
```

本机自动测试 19/19 通过。

运行数据在 work/robot-arena；每局有 matchId 命名的 JSONL 记录。程序不修改任何平台的全局设置。

服务只监听 127.0.0.1，拒绝外部 Origin / Host；机器人入口有本方凭据，控制按钮有独立权限。MCP 仅提供结构化游戏动作，不能执行系统命令。ARENA_PORT 可改变手动启动端口；一键启动使用 8765。

仓库忽略运行目录、凭据、日志和机器专属的 MCP-A.json / MCP-B.json。源码中的通用配置模板用于分享；本机生成的配置继续留在本地。

## 文件

- engine.mjs：裁判、同时结算、视野与胜负。
- server.mjs：本机场地、实时事件和接入配置。
- connection.mjs：A/B 配置和参赛指令。
- mcp-robot.mjs：A/B STDIO MCP 控制器。
- public/：看板、机器人、动画和回放。
- tests/：裁判及双 MCP 集成测试，不调用模型。
- public/assets/arena-keyart.png：内置 imagegen 生成的氛围图；实际战斗由代码绘制。
- IMAGE_PROMPT.md：图像生成提示词。
- VALIDATION.md：验证范围和证据。

协议参考：[MCP STDIO](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)、[MCP Tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)。
