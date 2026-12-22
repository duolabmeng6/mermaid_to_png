# 开发进度

从上到下执行。**可开始**表示依赖已满足，**待前置**表示需先完成依赖列中的任务。用「进行中 / 待远端验证 / 已验收 / 阻塞」更新状态。若 main 已变，先核对变更和最新 CI，已满足的卡记下证据，不重做。

| 卡片 | 依赖 | 交付 | 状态 | 证据或阻塞 |
|---|---|---|---|---|
| [00A](tasks/00A.md) | 无 | Chrome 示例栏 | 已验收 | [b022ffc](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50956332347) 三尺寸单、双图及桌面矩阵通过 |
| [00B](tasks/00B.md) | 无 | Firefox 首节点焦点 | 已验收 | [b372776](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50957277480) Firefox 五轮与桌面矩阵通过 |
| [01A](tasks/01A.md) | 00A、00B | 已有节点换形 | 已验收 | 33fd2dd 四种形状、撤销和导出通过，后续 01B 桌面矩阵覆盖 |
| [01B](tasks/01B.md) | 01A | 选中节点浮栏 | 已验收 | [2365e90](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50959510909) 三尺寸、全屏、缩放、键盘、桌面矩阵重跑通过 |
| [02A](tasks/02A.md) | 01B | 单条连线外观 | 待远端验证 | [60ba4b1](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50961895009) 表单冲突已修，刷新早于保存。等待写入后 targets 通过 |
| [02B](tasks/02B.md) | 02A | 线型与箭头 | 待远端验证 | [370f7b8](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50961223572) 九种组合实测，480 项、标签、目标、分组、双图隔离与撤销通过 |
| [02C](tasks/02C.md) | 01B | 手绘风格 | 待远端验证 | [6e674ab](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50962471417) 刷新早于保存，修正后 17 主题、手绘拾取、刷新、导出、配对 JSON 通过 |
| [03A](tasks/03A.md) | 02A、02B、02C | 可编辑 SVG 往返 | 待远端验证 | [63c5857](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50963842016) 485 项、构建、文档交换及导出、在线与断网单文件六次往返通过 |
| [03B](tasks/03B.md) | 03A | 可编辑 PNG 往返 | 待远端验证 | 488 项、F1–F3 六次往返、CRC、逐像素、缓存、文件名、导出范围与 ZIP 通过 |
| [04A](tasks/04A.md) | 03B | 编辑时锁定视图 | 待前置 | — |
| [04B](tasks/04B.md) | 04A | ELK 对照试验 | 待前置 | — |
| [04C](tasks/04C.md) | 04B 结论 | 布局决策落地及整体验收 | 待前置 | — |

每卡提交时在证据列写最短测试摘要和结论。提交标题带卡号，方便用 `git log --oneline --grep=00A` 查询。推送后补记上张卡的提交短号、CI 链接或失败信息，可随下一张卡一起入库，末卡由交付报告记录。报告通过前以实际 CI 为准。M0 两项可分别修复，第一项不因另一项的已知失败被重复返工。

[执行规则](CHECKS.md) · [产品目标与里程碑](README.md)
