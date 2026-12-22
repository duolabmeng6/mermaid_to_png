# 04B · 流程图布局试验

**决定保留 Dagre。** ELK 三组复杂图的估计交叉合计由 49 降到 9，边数一致，未测到新增节点框重叠、文字超出画布或 SVG 输出失败。代价是冷启动更慢，实验产物触发了现有 500 kB 分块限制（chunk-KOCW2XDZ-CcMiGRDq.js）。离线 HTML 由 5,261,920 增至 10,141,067 字节，两引擎在断网后都能输出五组 SVG。保留现有预算和三份补丁，04C 应走未准入路线，生产端不注册 ELK。

以下按 Dagre / ELK 列出中位耗时、交叉数和 SVG 字节数。基线列为不含实验入口的 Dagre。两次 Dagre 测量的组间热耗时中位数为 74.8 和 85.2 ms，差 13.9%，单轮未证明可满足 10% 门槛。两次未使用相同进程并发交叉测量，不将全部差异归因于加载器。

| 组 | 冷 ms | 基线热 ms | 热 ms | 交叉 | 边数 | SVG 字节 | 同尺寸预览 |
|---|---|---|---|---|---|---|---|
| 01 | 339.8 / 1318.8 | 52.3 | 85.2 / 111 | 0 / 0 | 5 | 19912 / 19359 | [Dagre](dagre0.png) · [ELK](elk0.png) |
| 02 | 338.9 / 1325.3 | 41.6 | 57.7 / 80.1 | 0 / 0 | 5 | 20075 / 19592 | [Dagre](dagre1.png) · [ELK](elk1.png) |
| 03 | 521.6 / 1406.3 | 74.8 | 81.3 / 135.1 | 2 / 1 | 9 | 25826 / 24356 | [Dagre](dagre2.png) · [ELK](elk2.png) |
| 04 | 560.9 / 1447.8 | 156 | 153 / 287.5 | 13 / 1 | 39 | 62229 / 50888 | [Dagre](dagre3.png) · [ELK](elk3.png) |
| 05 | 957.1 / 2274.6 | 363 | 412.2 / 867.4 | 34 / 7 | 103 | 164794 / 138896 | [Dagre](dagre4.png) · [ELK](elk4.png) |

## 视图锁定补测

运行生产预览后设置 STUDIO_URL，执行 `node scripts/layout-lab/anchor.mjs`。F4-05 居中 N12、125% 全屏，新增 10 次，每次等待两帧。3840×2160 输入中和确认后位移均依次为 0.2 px 和九次 0.4 px。2560×1080 下前六次无约束，后四次为显示输入框临时移动 24.4、84.4、145.4、205.4 px，不计入达标样本，确认后均回到 0.4 px 以内。

## 范围和复现

生产基线为 `9c6ac07`。只在独立副本安装 `@mermaid-js/layout-elk@0.2.3`（MIT，peer Mermaid ^11.0.2），实际使用 elkjs 0.9.3（EPL-2.0）。保留 Mermaid 11.17.2、Dagre 7.0.14 和 parser 1.2.1 三份补丁。试验没有改变产品依赖。

在包含本报告的版本中运行以下命令。先设置 STUDIO_EXECUTABLE 指向已安装的 Chromium。首个终端的生产构建预期被分块预算拒绝，保留错误信息后单独执行离线构建。

```sh
lab=$(mktemp -d)
git archive 9c6ac07 | tar -x -C "$lab"
cp -R scripts/layout-lab "$lab/scripts/"
cd "$lab"
pnpm install --frozen-lockfile
pnpm add -D -E @mermaid-js/layout-elk@0.2.3
node scripts/layout-lab/prepare.mjs
pnpm exec vite build
node scripts/build-offline.mjs
python3 -m http.server 4320 --bind 127.0.0.1 --directory dist &
pnpm exec vite --host 127.0.0.1 --port 4319 --strictPort
```

第二个终端在原仓库运行。只用本试验刚生成的 SVG 做几何分析。

```sh
out=$(mktemp -d)
node scripts/layout-lab/run.mjs "$out"
node scripts/layout-lab/measure.mjs "$out"
```

Chromium 156.0.8078.79，Linux，Noto Sans CJK SC，1440×900，100%，靛蓝主题。五组输入见 [f4.json](../../../scripts/layout-lab/f4.json)。方向采用源码值。Mermaid 默认注册 Dagre，试验显式注册 elk.layered 加载器并包裹实际 render 函数，每次核对调用次数。初始测试页请求列表检查不含 ELK，未通过构建的生产页不作推断。

[时间原始值](timing.json) 以毫秒计。Vite 开发服务，直接调用产品内部 renderDiagram，绕开 SVG 缓存。冷测从页面模块就绪起计首次绘图，含延迟加载，不含浏览器启动与页面导航。每组每引擎新建三个独立上下文。热测每组预热两次再测七次，按中位数比较。base 使用未加加载器的原函数，dagre 使用有试验入口但未开启 ELK 的函数。分批顺序采集会受机器负载影响。offline 是单文件从回环 HTTP 装入后断网逐图验证，未测试 file 协议。

[几何原始值](geometry.json) 按 SVG 用户坐标每段至多 2 单位采样，排除节点框内交点和共线段。同一对边距离不足 2 的交点合并。sharedPairs 另计疑似共线重叠的边对。overlaps 为与先前节点框相交的节点数，clipped 为文字框超出画布数。该方法为近似值，不能排除局部相切、组标题遮挡或字形内部裁切。图像统一以 1440×900 居中展示。
