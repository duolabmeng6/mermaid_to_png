# 开发进度

从上到下执行。**可开始**表示依赖已满足，**待前置**表示需先完成依赖列中的任务。用「进行中 / 待远端验证 / 已验收 / 阻塞」更新状态。若 main 已变，先核对变更和最新 CI，已满足的卡记下证据，不重做。

| 卡片 | 依赖 | 交付 | 状态 | 证据或阻塞 |
|---|---|---|---|---|
| [00A](tasks/00A.md) | 无 | Chrome 示例栏 | 已验收 | [b022ffc](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50956332347) 三尺寸单、双图及桌面矩阵通过 |
| [00B](tasks/00B.md) | 无 | Firefox 首节点焦点 | 已验收 | [b372776](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50957277480) Firefox 五轮与桌面矩阵通过 |
| [01A](tasks/01A.md) | 00A、00B | 已有节点换形 | 已验收 | 33fd2dd 四种形状、撤销和导出通过，后续 01B 桌面矩阵覆盖 |
| [01B](tasks/01B.md) | 01A | 选中节点浮栏 | 已验收 | [2365e90](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50959510909) 三尺寸、全屏、缩放、键盘、桌面矩阵重跑通过 |
| [02A](tasks/02A.md) | 01B | 单条连线外观 | 已验收 | [6fac3ec](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50963807425) 表单与刷新回归修复后桌面矩阵通过 |
| [02B](tasks/02B.md) | 02A | 线型与箭头 | 已验收 | 370f7b8 九种组合、标签、分组与双图隔离通过，6fac3ec 矩阵通过 |
| [02C](tasks/02C.md) | 01B | 手绘风格 | 已验收 | 6e674ab 手绘与 17 主题、导出及配对通过，6fac3ec 矩阵通过 |
| [03A](tasks/03A.md) | 02A、02B、02C | 可编辑 SVG 往返 | 已验收 | [61d585e](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50965596727) 63c5857 六次往返与 Windows CRLF 修正后矩阵通过 |
| [03B](tasks/03B.md) | 03A | 可编辑 PNG 往返 | 已验收 | d1e67ad 488 项、六次往返、CRC、像素、缓存和 ZIP 通过，61d585e 矩阵通过 |
| [04A](tasks/04A.md) | 03B | 编辑时锁定视图 | 已验收 | [b498856](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50967593250) 9c6ac07 锁定不改倍率，独立验证全屏切换。F4-01 宽视口十次 Chromium ≤0.5 px、Firefox 0 px。F4-05 N12 ≤0.4 px |
| [04B](tasks/04B.md) | 04A | ELK 对照试验 | 已验收 | [隔离报告](layout/README.md) 复杂组交叉 49→9，ELK 分块超限，保留 Dagre。15 项与分组浏览器测试通过 |
| [04C](tasks/04C.md) | 04B 结论 | 布局决策落地及整体验收 | 已验收 | [交付报告](ACCEPTANCE.md) 488 项、构建、F4 五组比较、F1 双格式离线导回通过；[桌面矩阵](https://github.com/duolabmeng6/mermaid_to_png/actions/runs/50969015606)通过 |

## 后续：Mermaid 13 布局升级

[引擎与日常操作复测](layout-v13/RESULTS.md)已完成。流程图统一使用 Mermaid 13 分层排版（`layered`），在线版与离线版保留相同的方向、疏密、手绘和脑图选项。旧文档兼容范围与操作步骤见[升级说明](layout-v13/UPGRADE.md)。Mermaid 11 时的 04B/04C 结论保留为历史记录。

每卡提交时在证据列写最短测试摘要和结论。提交标题带卡号，方便用 `git log --oneline --grep=00A` 查询。推送后补记上张卡的提交短号、CI 链接或失败信息，可随下一张卡一起入库，末卡由交付报告记录。报告通过前以实际 CI 为准。M0 两项可分别修复，第一项不因另一项的已知失败被重复返工。

[执行规则](CHECKS.md) · [产品目标与里程碑](README.md)
