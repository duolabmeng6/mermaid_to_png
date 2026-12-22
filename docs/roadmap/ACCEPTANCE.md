# Mermaid 图像工坊 · M0–M4 验收报告

[打开线上版](https://my.rongyiapi.com/mermaid_to_png/) · [下载离线版](https://my.rongyiapi.com/mermaid_to_png/mermaid-studio.zip) · [逐卡记录](STATUS.md) · [提交记录](https://github.com/duolabmeng6/mermaid_to_png/commits/main/) · [发布和桌面验证](https://github.com/duolabmeng6/mermaid_to_png/actions)

|阶段|交付与验收重点|主要提交|
|---|---|---|
|M0|1280 宽度下多图示例入口可用，Firefox 弹窗关闭后键盘操作连续验证 5 次|b022ffc、b372776|
|M1|流程图四种基本形状和节点工具栏。用 Alt+F10 进入，Esc 退出，多选时禁用换形|33fd2dd、2365e90|
|M2|单条线颜色、粗细、恢复默认，三种线型与三种箭头组合。17 个主题验证手绘切换，复杂连线不能安全修改时禁用操作|d4a03a7、370f7b8、6e674ab|
|M3|按需在 SVG 和 PNG 中附带单图源码。F1–F3 两种格式在线及离线共 12 组，导入为副本，保留原图|63c5857、d1e67ad、61d585e|
|M4|锁定倍率与编辑锚点。五组 F4 在三种窗口尺寸间轮换，对比跟随代码、横版、竖版，验证取消、应用与源码不变|9c6ac07、3dcf7e1、b498856、[04C 提交](https://github.com/duolabmeng6/mermaid_to_png/commits/main/src/components/DirectionPreview.vue)|

## 建议先验收这一条路径

1. 打开 [F1](CASES.md)，保留原文档，另建一份相同内容。选 B 换判断形状，改浅蓝色，将驳回线改虚线。
2. 切手绘，锁定视图，到「图片排版 设置 → 比较方向」选择横版。先按 Esc 检查未改变，再应用。检查第二张图源码。
3. 按[离线说明](../offline-webdav.md#可编辑图片)下载两种可编辑图片。分别在独立浏览器加载离线版后断网导入，确认手绘和横版，改文字并撤销，再检查原文档。

本地生产构建、类型检查及 52 个文件的 488 项测试通过。上面路径用 Chromium 的 [F1 脚本](../../scripts/roadmap-demo.mjs) 验证，离线 HTML 经本地 HTTP 加载后断网。直接打开独立 HTML、Windows Edge 和 Firefox 的覆盖范围见[持续集成配置](../../.github/workflows/verify.yml)。WebDAV 使用测试服务，未访问个人同步盘。

## 边界和未采用方案

- 锁定能保持倍率。101 节点在宽视口十次操作最大偏移 0.4 CSS 像素。空间不足时会临时移动画布让输入框可见，结束后恢复锚点。
- [双引擎对照与截图](layout/README.md)显示 ELK 估计交叉数从 49 降到 9，但超出 500 kB 分块预算，离线 HTML 由 5.26 MB 增到 10.14 MB。按 04C 备选路线保留 Dagre，仅比较方向，生产依赖及许可清单不变。
- 图片只恢复当前图，无法代替整份 Markdown 备份。分享可编辑图片会披露源码。
