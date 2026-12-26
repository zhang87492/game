# 任务：《第二次超级机器人大战》安卓竖屏 PWA 重制版 —— 阶段六（验收、审查、修 bug）

## 项目现状
- 工程目录：`d:\git\zhp\game\srw2`（Git 仓库，分支 master）
- 技术栈：TypeScript + Vite + HTML5 Canvas 2D + vite-plugin-pwa，零运行时依赖
- 已完成提交：
  - `dd023cc` 工程骨架、PWA、设计系统、26 话数据目录、Seam 1 测试
  - `bbee629` 寻路/战斗/精神/变形/母舰引擎、敌军 AI、26 话事件状态机、三层存档、Seam 2~4 测试
  - `783b632` 彩色 Canvas 地图渲染、切屏战斗演出、离线音效、竖屏单手 UI、Seam 5 测试
- 当前验证结果：`tsc --noEmit` 0 错误；`vitest run` 5 个文件 171 项全部通过；`vite build` 成功，PWA 预缓存 385 项（约 2.7 MB）
- **尚未做**：真实浏览器竖屏实测、双轴代码审查、按审查结果修 bug

## 原始需求来源（审查时以此为准）
- 交接文档：`C:\Users\zhang\AppData\Local\Temp\handoff-srw2-2026-12-25.md`
- 开发计划：`C:\Users\zhang\.gemini\antigravity\brain\593e0089-8be4-4877-9539-0def8eb15e8a\implementation_plan.md`
- 已确认的用户决策：
  - 默认**官方标准译名**（高达/阿姆罗、魔神Z/兜甲儿、塞巴斯塔/安藤正树），设置里可即时切换为**童年 FC 经典译名**（刚达/大卫、金Z/加代、巴斯塔/安东）
  - 默认按通关逐话解锁，同时保留“**解锁全 26 话自由选关**”开关
  - 复用 srw2js 的机体图标/立绘、机师头像和音效（约 2.3 MB，不含 BGM），地图为现代彩色 Canvas 绘制，UI 为全新竖屏单手布局
  - 100% 离线 PWA；即时自动存档 + 6 个手动档位 + JSON 导出/导入

## 目录结构
- `src/data/`：`catalog.ts`（数据查询接口）、`names.ts`（双译名字典 + `translateDialogue`）、`generated/`（**由脚本生成，不要手改**）
- `src/engine/`：纯逻辑、无 DOM（`pathfinding`、`combat`、`spirit`、`transform`、`carrier`、`ai`、`events`、`battleEngine`、`saveStore`、`stats`、`spawn`，统一由 `index.ts` 导出）
- `src/render/`：`mapRenderer`、`terrainTiles`、`battleDirector`、`imageCache`、`soundManager`
- `src/ui/`：`appController`（主控与演出队列）、`titleView`、`tacticalHud`、`commandSheet`、`forecastModal`、`dialogOverlay`、`saveSettingsModal`、`icons`、`dom`、`presentation`
- `src/styles/`：`tokens.css`（暗/亮主题语义变量）、`layout.css`
- `tests/`：`seam1_data` ~ `seam5_ui_flow` 五个测试文件 + `engineFixtures.ts`
- `raw_ref/srw2js_data/`、`raw_ref/srw2js_src/`：原版 srw2js 数据和源码，**只读参考**（公式以它为准）

## 关键约定（改代码前必须知道）
- 坐标：`stage.grid[x][y]` 按列存储，外圈一格为 0 号墙；出生点等于原始 `[x0, y0] + 1`；`moveRobot` 的 x/y 和第 21 话 `AllRobotsPositionYMore`（值 28）本身已是带边框坐标，**不再 +1**
- 敌方等级 = 原始值 + 1。敌军在 `aiActivationTurn < 当前回合` 时按期出击，接近、受击和前线清空可提前触发，详见 GAMEPLAY.md。
- 机体 ID 以 `raw_ref/srw2js_data/robots.js` 为准：126=高达，129=G装甲，140~142=ν高达，9=精神力高达
- 素材回退：`robots/1/0.png` 是有效图标（高达）；机师 0、1、19、78、86、87 没有头像，回退到 `img/undefined.png`
- 武器：164=修理装置；66=脉冲波（地图炮，移动后可用）；射程字节 ≥128 时取 `& 0x0f` 解码（230→6，231→7，241→1）；射程 >1 的武器相邻一格是盲区
- 母舰判定为 `pilotId === 54`；盖塔 8/9/10 三名机师共享经验值，各自 SP 独立

## 常用命令（在 `d:\git\zhp\game\srw2` 下执行）
- `npm run generate-data`：从 raw_ref 重新生成 `src/data/generated/*`
- `npm run typecheck`、`npm test`、`npm run build`
- 预览：`npx vite preview --host 127.0.0.1 --port 4173 --strictPort`（目前已在后台运行，地址 http://127.0.0.1:4173/）

## 待办
1. **竖屏浏览器实测**（375×812 与 412×915）：
   - 标题页无横向溢出，按钮高度 ≥ 48px
   - 设置：译名切换、明暗主题切换即时生效
   - 选关：默认只开放第 1 话，打开自由选关开关后 26 话全部可点
   - 第 1 话：剧情对话可逐句推进和跳过；四段竖屏布局完整显示；`下一台` 能选中下一台未行动机体；盖塔 1 能变形为 2/3 并切换机师和武器；精神面板可用；移动后能 `撤回`；`待命` 和 `结束回合` 能走完敌方回合
   - 存档：存入手动档位 1 并读取；JSON 导出再导入
   - 第 21 话：要塞地形正常渲染，并显示南端撤离（Y ≥ 28）的胜利条件
   - 检查控制台报错，以及流程卡死的情况（对话关不掉、回合结束不了、敌方回合不结束）
2. **双轴代码审查**（对照提交 `dd023cc..783b632`）：
   - Standards：无向后兼容冗余；模块边界（engine 不碰 DOM）；不用 Emoji 当图标；触控区 ≥ 48px；暗/亮主题都用语义 token；安全区与减少动效支持
   - Spec：对照上面的需求来源，逐项列出缺失、范围蔓延、实现有误的地方
3. **按严重程度修复**发现的问题，并为修复补上测试（只在已有的 Seam 测试接缝处加，不测内部实现）
4. 重新执行 `npm run typecheck`、`npm test`、`npm run build`，全部通过后再 `git commit`

## 约束
- 只允许修改 `d:\git\zhp\game\srw2` 内的 `src/**`、`tests/**`，必要时可改 `scripts/generateRawData.mjs`（改完要重跑 generate-data）
- 不要改 `public/assets/**`、`raw_ref/**`、`d:\git\zhp\game\game1`
- 不保留向后兼容层，选最简单的实现
- 允许 `git commit`；**禁止 `svn commit`**
- 需求、路径或环境不清楚时，先问再动手
