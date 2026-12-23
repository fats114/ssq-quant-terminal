# 双色球量化分析终端（SSQ Quant Terminal）

当前版本：**v1.2.0** · [CHANGELOG](CHANGELOG.md) · [使用说明](docs/使用说明.md)

一个**单文件、零依赖、纯本地**的双色球数据分析与选号辅助工具。内置 2003–2026 全部 3543 期真实开奖数据，支持上传新数据增量更新、结构化选号、回测自检、A4 一键打印。

> ⚠️ **诚实声明（本项目的第一设计原则）**
> 双色球每注中奖概率恒为 **1/17,721,088**，开奖是独立随机事件，任何历史数据都无法提高中奖概率。本工具输出的是「结构契合历史主流 + 降低撞票分奖风险」的**推荐号码，不是预测**。内置的「回测自检」模块会用历史数据当面演示这一点。

![打印版式预览](docs/print-preview.png)

## 在线使用

启用 GitHub Pages（Settings → Pages → Deploy from a branch → `main` / root）后即可通过  
`https://<你的用户名>.github.io/<仓库名>/` 访问。

## 本地使用

下载仓库中的 `index.html`，用任意现代浏览器（Chrome / Edge / Firefox）打开即可，无需安装任何环境，全程离线运行。

## 功能

| 模块 | 说明 |
|---|---|
| ① 数据管理 | 上传/粘贴最新开奖数据（仓库 JSON / CSV / 纯文本三种格式），按期号合并去重；快速录入单期；导出备份；数据只存浏览器 localStorage |
| ② 统计画像 | 红球 33 宫频次热力图、蓝球频次+遗漏、和值分布直方图、奇偶/连号/区间结构分布 |
| ③ 生成号码 | 输出 1–100 注；三种策略（均衡 / 冷号回补 / 热号追随）；可复现随机种子；复制文本 / 导出 CSV |
| ④ 回测自检 | 只用历史数据对真实开奖排序——结果如数学家预期：与抛硬币无异 |
| 🖨 A4 打印 | 一键打印投注清单：大字号彩球、双栏排版、自动分页、号码逐列对齐、倍数手写栏、合计金额 |

## 更新日志

### v1.2.0 — 2026-12-23 · 打印模板精简与对齐
- 打印单页眉移除「策略 / 随机种子 / 按本单顺序打票」一行，只保留生成时间、数据截止期与总注数
- 每注后的「和值」去掉，只保留序号与 7 个号码球
- 底部温馨提示框移除
- 每注改为固定列宽网格（序号列 9mm + 7 个号码列各 11.4mm），号码逐列严格对齐
- 更新使用说明、打印版式预览图与打印回归测试

### v1.1.1 — 2026-12-23 · 修复数据更新与快速录入
- **修复**：「更新数据」输入框（解析预览 / 合并入库）和「快速录入单期」点击无效——3 处 `mergeRows` 调用缺少 `SSQ.` 命名空间前缀，浏览器抛 `ReferenceError`
- 无日期的开奖记录在摘要中显示「日期未填」而不是「?」
- 新增单文件构建脚本 `src/build.js` 与 Headless Chrome 端到端回归测试

### v1.1.0 — 2026-12-23 · 一键 A4 打印
- 生成结果区新增「🖨 打印投注单（A4）」按钮
- A4 竖版双栏大字号彩色号码球，20 注一页、自动分页
- 页脚投注倍数手写栏与合计金额，打印时保留红蓝球颜色

### v1.0.0 — 2026-12-22 · 首个版本
- 内置 2003–2026 共 3543 期真实开奖数据
- 数据管理（JSON / CSV / 纯文本导入、按期号合并去重、localStorage 持久化、导出备份）
- 统计画像（频次 / 遗漏 / 和值 / 奇偶 / 连号 / 三区间）
- 号码生成（1–100 注、三种策略、固定随机种子、复制 / CSV）
- 回测自检模块

完整逐条变更见 [CHANGELOG.md](CHANGELOG.md)。

## 量化算法（全部可解释）

单注得分 = 六维启发式 + 撞号罚则（满分 16）：

1. **和值带**：落在历史 P25–P75 内得 3 分
2. **奇偶比**：等于历史模态（3奇3偶）得 3 分
3. **三区间**：2-2-2 得 3 分，各区 1–3 得 2 分
4. **连号对数**：等于历史模态（1 对）得 3 分
5. **冷红混入**：含低频红球得 1–2 分（避挤）
6. **冷蓝**：蓝球遗漏越大分越高（避挤）
7. **罚则**：与最近 800 期任一历史开奖重合 ≥5 球，扣 4 分

生成器 = 策略加权蒙特卡洛采样 → 打分 → 去重 + 模式多样性 + 蓝球封顶。**任何得分都不代表更高的中奖概率。**

## 数据来源与更新

- 内置数据：[wangdaodao/DoubleColorBall](https://github.com/wangdaodao/DoubleColorBall)（2003–2026，每个开奖日自动更新），并与广东福彩官网数据交叉校验。
- 开奖号码属于客观事实；再分发时请注明出处。
- **软件内每周更新**：下载该仓库对应年份的 `data/YYYY.json` → 本工具「① 数据管理」上传/粘贴 → 解析预览 → 合并入库。用户数据只保存在自己的浏览器 localStorage，本项目不收集任何数据。

## 项目结构

```
.
├── index.html            # 构建产物（GitHub Pages 入口）
├── README.md
├── CHANGELOG.md
├── LICENSE
├── package.json
├── src/
│   ├── app_template.html # 界面模板（含 /*__CORE_JS__*/ 与 /*__SSQ_DATA__*/ 两个注入点）
│   ├── core.js           # 纯逻辑核心：解析 / 统计 / 打分 / 生成 / 回测
│   └── build.js          # 构建脚本：注入核心与数据 → index.html
├── data/
│   └── ssq_dataset.txt   # 内置数据集（3543 期，行式：期号|六红|蓝|日期）
├── tests/
│   ├── test_core.js      # 核心算法回归（纯 Node）
│   ├── verify_html.js    # 构建产物完整性与内置数据校验
│   ├── browser_test.js   # Chrome 端到端：数据更新 / 快速录入 / 持久化
│   └── test_print.js     # Chrome 打印模板回归：内容清理 + 列对齐 + A4 单页
└── docs/
    ├── 使用说明.md
    └── print-preview.png
```

## 开发、测试与构建

依赖：Node.js ≥ 22（浏览器测试使用内置 `WebSocket`）与本机 Chrome 或 Edge（或设置 `CHROME_PATH`）。

```bash
node src/build.js             # 重新构建 index.html
node tests/test_core.js       # 核心算法回归
node tests/verify_html.js     # 构建产物校验
node tests/browser_test.js    # 端到端测试（需浏览器）
node tests/test_print.js      # 打印模板测试（需浏览器）
# 或使用 npm 脚本
npm run build && npm test
```

## 版本管理

- **版本号**：遵循 [Semantic Versioning 2.0.0](https://semver.org/lang/zh-CN/) —— `MAJOR` 破坏性变更（数据结构 / 核心 API 不兼容）、`MINOR` 向下兼容的新功能、`PATCH` 向下兼容的缺陷修复。
- **分支模型**：`main` 始终可发布；GitHub Pages 直接托管根目录 `index.html`。
- **标签**：每个发布版本打附注标签 `vX.Y.Z`（已有：`v1.0.0`、`v1.1.0`、`v1.1.1`、`v1.2.0`）。
- **变更记录**：每次发版在 [CHANGELOG.md](CHANGELOG.md) 顶部记录；版本说明同步写入本 README「更新日志」。
- **发版流程**：

```bash
# 1. 修改源码后构建并跑测试
node src/build.js && node tests/test_core.js && node tests/verify_html.js

# 2. 同步版本号：package.json 的 version、CHANGELOG.md、README.md

# 3. 提交、打标签、推送
git add -A
git commit -m "release: v1.2.1"
git tag -a v1.2.1 -m "v1.2.1"
git push origin main --follow-tags
```

- 推送到 GitHub 后，可在仓库的 **Releases** 页面基于标签生成 Release Notes；GitHub Pages 会自动更新在线版本。

## 许可证

[MIT](LICENSE)

## 免责声明

本项目仅供数据分析学习与娱乐用途，不构成任何购彩建议与投资建议。请理性购彩，量力而行——彩票是娱乐，不是投资。
