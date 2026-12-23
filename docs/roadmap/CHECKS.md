# 一张卡怎么做完

## 开始

1. 在仓库根目录查看 `git status -sb`、`git log -3 --oneline`、`git fetch origin main`、`git rev-list --left-right --count HEAD...origin/main`。落后且工作区干净时用 `git merge --ff-only origin/main`。有分叉、其他人的改动或推送竞争时先保留现场，禁止强推、清空工作区或覆盖未提交文件。
2. Node 24，pnpm 11.11.0。首次或锁文件变化时执行 `pnpm install --frozen-lockfile`。不可换 npm。按[工作区配置](../../pnpm-workspace.yaml)保留 Mermaid 13 的 `core`、`diagram-eventmodeling` 和 `diagram-sankey` 三份补丁。只改文档无需重装。
3. 读[进度](STATUS.md)选卡，先记录失败用例。改动范围按卡片限定，必要时连同小型测试一起交付。只在临时环境测试，使用合成数据、模拟 AI 和临时 WebDAV，禁止读写真实用户目录或提交密钥、截图中的隐私信息。
4. 路径均相对仓库根。卡中省略目录的 Vue 文件在 `src/components/`，工具函数在 `src/utils/`，组合函数在 `src/composables/`。浏览器脚本从根目录调用，例如 `node scripts/targets.mjs`。文件名后标「新增」的测试需要本卡编写。

## 本地最小验证

开发时在终端 A 运行，端口占用时换空闲端口并同步改 B 的地址。

```sh
pnpm dev --host 127.0.0.1 --port 5173 --strictPort
```

终端 B（以下为 Bash）。有系统 Chrome 时用默认通道，只有 Chromium 时可对单次命令设置 `STUDIO_EXECUTABLE=/usr/bin/chromium`。Firefox 使用 Playwright 匹配的浏览器，首次需要时执行 `pnpm exec playwright-core install firefox`，不要把 Chromium 路径带到 Firefox。

```sh
export STUDIO_URL=http://127.0.0.1:5173/
# 示例，按卡片换测试文件
pnpm exec vitest run src/utils/editFlowchartNode.test.ts
node scripts/preview-text.mjs
STUDIO_BROWSER=firefox node scripts/blank-canvas.mjs
```

## 每卡交付

- 卡内专项先过，接着 `pnpm test`、`pnpm build`、`git diff --check`。build 含类型检查、网站和离线单文件。以真实结果为准，不抄历史测试数。UI 变更在 1280×720、1440×900、1920×1080 抽查，并覆盖键盘、全屏、撤销和异常路径。
- 每个里程碑结束及渲染、导出、数据格式改动时，构建后再跑生产预览和离线验证。Chrome CI 使用下方带子目录的地址。性能脚本或 `preview-source.mjs` 若通过 `/src/` 导入模块，需在开发服务跑。不要只在开发模式验证生产问题。

```sh
# 终端 A，可与 dev 并存
pnpm preview --host 127.0.0.1 --port 4173 --strictPort
# 终端 B，命令内设置变量，不影响下一次开发测试
STUDIO_URL=http://127.0.0.1:4173/mermaid_to_png/ pnpm test:browser
node scripts/library.mjs --offline
```

- 以 [package.json](../../package.json) 与 [verify.yml](../../.github/workflows/verify.yml) 为准。基线 `test:browser` 未串入 `preview-text.mjs`、`preview-source.mjs`、`json-diagram.mjs`，相关改动单独运行。新增的浏览器回归应接入相应测试入口。改动排序不变量时复核 `python3 scripts/prove.py`（需 z3-solver）。
- 定位失败要给出步骤、期望、实际、环境。现有失败可对照同环境的原始提交，报告原始失败和本次差异，不能降级断言、只加延时、关掉矩阵或把没执行写成通过。M0 允许按卡独立修复已记录的另一项失败，M0 结束前矩阵必须全绿。
- 测试通过后仅暂存本卡文件、测试与进度。检查 `git diff --cached --check`、`git diff --cached --stat`，用 `git commit -m "fix(editor): [00A] …"` 这类带编号的标题。每个完整功能独立 `git push origin HEAD:main`，核对 `git rev-parse HEAD` 和 `git ls-remote origin refs/heads/main`。推送失败时保留提交，报告原因，别写已发布。
- 按提交号查询 `gh run list --repo duolabmeng6/mermaid_to_png --commit "$(git rev-parse HEAD)"`。Pages 绿灯只证明部署，桌面矩阵另查。核实本卡后再接下一卡。连续两次同因失败时先缩成最小复现，记录卡号与阻塞，优先处理不依赖它的卡。

**交接格式**　卡号 / 能做什么 / 验收步骤 / 测试结果和未覆盖环境 / 提交短号、推送与 CI / 下一卡。
