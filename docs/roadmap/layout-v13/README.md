# Mermaid 13 排版对照试验

最新结论和实际操作步骤见[统一排版与性能验收](RESULTS.md)。下文保留历史实验和复测方法。历史实验使用原版或修改后的分层算法，未计入后续的相同排版复用和逐图配置优化。

## 统一引擎前的复测

对照组使用升级前最后的 `5a3136e` 和统一引擎前的 `1033635`。同一浏览器、同一字体和相同的五张图，单位为毫秒。各项取重复渲染中位数。最后一列表示给第三个分支增加子节点后，出边顺序仍与源码一致的次数。

| 模式 | 审批 | 平行边 | 跨组 | 26 节点 | 101 节点 | 估算交叉数，依次 | 顺序 |
|---|---:|---:|---:|---:|---:|---|---:|
| 11 Dagre |39.9|39.9|58.1|128.2|305.9|0 / 0 / 2 / 11 / 34|48/48|
| 13 原生分层 |1.9|1.5|2.5|3.4|11.2|0 / 0 / 1 / 1 / 1|44/48|
| 13 工坊分层（原默认）|3.6|2.8|3.2|8.9|12.2|0 / 0 / 1 / 21 / 7|48/48|
| 13 ELK |19.9|9.5|36.6|69.3|87.6|0 / 0 / 1 / 1 / 7|32/48|

分支测试覆盖四个方向、三分支的六种排列、有无回边。20 个 SVG 的节点数和边数全部吻合，未测出节点框重叠和文字裁切，均可解码为非空 PNG。101 节点新页面首次渲染中位数依次为 623.2、255.9、308.5 和 1408.2 毫秒。

原生分层最快。旧工坊版保住了交互顺序，但在两端相连的十二分支样例上代价明显。选择分层引擎，保留必要的顺序约束，同时检查约束造成的交叉。ELK 比旧默认慢，切换回原默认的加速倍数只适用于原本使用 ELK 的图。

## 统一后的分层排版

引擎已在分层阶段统计交叉。存在交叉时保留其优化结果，避免对交错分支再强制排序。其余情况继续按出边顺序排放同级节点及路径中间点。去重改用集合，避免对宽分支反复查找。没有增加第二次排版。

| 指标 | 审批 | 平行边 | 跨组 | 26 节点 | 101 节点 |
|---|---:|---:|---:|---:|---:|
| 首次渲染中位数（毫秒） |263.1|228.0|237.6|208.5|303.5|
| 重复渲染中位数（毫秒） |4.9|2.1|5.8|8.1|9.4|
| 估算交叉数 |0|0|1|1|1|

48 组操作在新增前后均符合声明顺序。5 张图的节点、连线数量和 PNG 编码均通过检查，未检测到节点重叠或文字裁切。交叉统计基于路线采样，复杂图仍可能有交叉。五项热渲染中位数之和从旧默认的 30.7 毫秒变为 30.3 毫秒，小图差异受运行波动影响。相对于原来选 ELK 的 222.9 毫秒，吞吐约为 7.36 倍。以上数字不含编辑器操作时间。

## 早期试验记录

本试验比较当时的 Mermaid 11.17.2 的 Dagre、Mermaid 13.0.0 原生 `layered` 和 13.0.0 的 ELK 插件。三者均按同一组 [F4 样例](../../../scripts/layout-lab/f4.json)、同一浏览器与字体运行。这里记录的是未应用 Mermaid 13 排序实验补丁时的结果。

| 样例 | 节点 / 连线 | 估计交叉数 Dagre / layered / ELK | 热渲染中位数 ms Dagre / layered / ELK |
|---|---:|---:|---:|
|01|5 / 5|0 / 0 / 0|65.5 / 4.4 / 25.8|
|02|4 / 5|0 / 0 / 0|44.0 / 3.0 / 18.2|
|03|6 / 9|2 / 1 / 1|74.1 / 5.2 / 75.7|
|04|26 / 39|11 / 1 / 1|171.0 / 6.8 / 150.5|
|05|101 / 103|34 / 1 / 7|446.0 / 21.0 / 141.8|

各组的三个引擎输出都保留了输入中的节点数和连线数。几何采样未发现节点框重叠或文字框超出画布。交叉是按路径采样所得的估计，不排除相切、文字遮挡等情况。测试使用开发模式，部分时间与兼容性测试重叠，也没有分析性能瓶颈；这些耗时只能说明本次样例中的观察，不能据此断言某个引擎在产品里普遍更快。

查看同尺寸截图：[跨组样例 Dagre](dagre112.png)、[layered](layered132.png)、[ELK](elk132.png)；[101 节点 Dagre](dagre114.png)、[layered](layered134.png)、[ELK](elk134.png)。[原始时间](timing.json)和[几何结果](geometry.json)包含全部样例。

## 兼容性发现

- Mermaid 13 移除了项目使用的 `mermaidAPI`，流程图、脑图及其他图的 SVG 结构也发生变化，不能只更新版本号。
- 原生 `layered` 在多父节点汇合样例中可能改变原有兄弟节点顺序。ELK 在带返回线的节点新增样例中也改变了原先验证过的顺序。升级时必须继续覆盖这些交互。
- 手绘画风和 ELK 在 Mermaid 13 中需要单独注册插件。工坊保留了手绘插件，删除了[旧版的引擎选择控件](controls.png)。当前操作见[升级说明](UPGRADE.md)。

## 测试方法

Linux，Chromium 156.0.8078.79，1440×900，Noto Sans CJK SC。Vite 开发服务直接调用 Mermaid 的 `initialize` 和 `render`，两轮预热后测五次取中位数，冷测每组在三个新页面各运行一次。它测的是引擎和 SVG 生成，不包含完整编辑器交互。ELK 装载器被计数包装，以确认确实调用了 ELK。渲染未开启手绘插件。

几何脚本每条路径按最多 2 个 SVG 坐标单位的间距采样，排除节点框内交点并合并同一对边附近的交点。它不能替代人工检查。图片由浏览器按统一窗口尺寸生成。

## 重现

从仓库根目录创建两个空的隔离目录，使用保留旧依赖的 Git 提交重现统一引擎前的数据。以下操作使用 pnpm，不修改当前仓库的依赖和补丁。

```bash
lab="$PWD/../mermaid-layout-study"
mkdir -p "$lab/v11" "$lab/v13"
git archive 5a3136e | tar -x -C "$lab/v11"
git archive 1033635 | tar -x -C "$lab/v13"
cp scripts/layout-v13/bench.html "$lab/v11/layout-bench.html"
cp scripts/layout-v13/bench.html "$lab/v13/layout-bench.html"
cp scripts/layout-v13/bench11.js "$lab/v11/layout-bench.js"
cp scripts/layout-v13/bench13.js "$lab/v13/layout-bench.js"
(cd "$lab/v11" && pnpm install --frozen-lockfile)
(cd "$lab/v13" && pnpm install --frozen-lockfile)
```

需要重现统一后的结果时，在另一个空目录按上述步骤准备相同版本，并在启动服务前替换实验目录内的分层补丁。仅实验目录安装历史插件，读取结果中的 `studio13` 项。

```bash
cp patches/@mermaid-js__core@13.0.0.patch "$lab/v13/patches/"
(cd "$lab/v13" && pnpm install --no-frozen-lockfile)
```

分别从仓库根目录启动两个开发服务。

```bash
cd ../mermaid-layout-study/v11 && pnpm dev --host 127.0.0.1 --port 5428 --strictPort
```

```bash
cd ../mermaid-layout-study/v13 && pnpm dev --host 127.0.0.1 --port 5429 --strictPort
```

第三个终端从仓库根目录运行，将 Chromium 路径替换为本机的路径。

```bash
lab="$PWD/../mermaid-layout-study"
export STUDIO_EXECUTABLE=/usr/bin/chromium
node scripts/layout-v13/benchmark.mjs "$lab/results"
node scripts/layout-v13/measure.mjs "$lab/results"
ORDER_ONLY=1 node scripts/layout-v13/benchmark.mjs "$lab/results"
```

### 复测工坊实际使用的排版实现

保留前面两个原始对照目录及其服务，不替换旧版补丁。在当前工作目录执行 `pnpm install --frozen-lockfile`，另开终端启动 `pnpm dev --host 127.0.0.1 --port 5430 --strictPort`。测试页面直接调用 [drawSvg](../../../src/utils/mermaidEngine.ts)，会使用当前的顺序规则和上一次排版缓存。编辑器的整图缓存不参与计时。

以下五轮每次轮换第一个执行的方案。每个方案在每个位置各出现一次。先取各轮内的中位数，再对五轮取中位数。热渲染为相同源码重复绘图，首次渲染为新页面第一次调用。加载测试页面的时间不计入首次渲染。

```bash
set -e
lab="$PWD/../mermaid-layout-study"
export STUDIO_EXECUTABLE=/usr/bin/chromium
export STUDIO_CURRENT_URL=http://127.0.0.1:5430/scripts/layout-v13/current.html
for first in dagre11 layered13 studio13 elk13 current13; do
  export STUDIO_FIRST_ENGINE="$first"
  out="$lab/round-$first"
  node scripts/layout-v13/benchmark.mjs "$out"
  node scripts/layout-v13/measure.mjs "$out"
  ORDER_ONLY=1 node scripts/layout-v13/benchmark.mjs "$out"
done
```

每轮的 `timing.json`、`geometry.json` 和 `order.json` 分别记录原始耗时、几何检查与分支顺序。对比节点、边和交叉数时使用相同的浏览器、字体和视口。上述服务仅用于本地对照，发布包不包含历史引擎。

### 连续改图

继续使用 5429 端口的 `1033635` 对照和 5430 端口的当前版本，保持上面的环境变量。运行以下命令，每一轮交替两个版本的先后顺序。

```bash
node scripts/layout-v13/edits.mjs "$lab/changed-source"
```

五张图各执行改颜色、等宽改名、长短文字交替和新增子节点。每种操作先预热两次，再计时十次。共六轮，原始毫秒数存入 `edits.json`。每次渲染后都检查节点数量以及新颜色或新文字。统计的是生成 SVG 的时间，不含界面挂载、检查和浏览器绘制。

也可以一次比较全部五种方案。保持 5428、5429 和 5430 三个测试服务运行，执行下面的命令。

```bash
node scripts/layout-v13/edits.mjs "$lab/changed-source" --all
```

结果写入 `all-edits.json`。五轮依次轮换起始方案，每种方案在每个位置出现一次。每个方案计时 1,000 次，先对同一图、同一操作的十次耗时取中位数，再取五轮中位数，最后相加得到每种操作在五张图上的总耗时。两版对照的六轮数据仍单独保存在 `edits.json`。
