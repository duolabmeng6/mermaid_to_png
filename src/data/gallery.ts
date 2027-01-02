import { chineseExamples } from './chineseExamples.ts'
import { diagramExamples } from './examples.ts'

// The widest gallery fits four columns and at most three visible rows.
export const initialPreviews = 12
const samples = [
  ["常用","er","ER 图","erDiagram\n  员工 ||--o{ 报销单 : 提交\n  报销单 ||--|{ 报销明细 : 包含\n  员工 {\n    int 员工编号 PK\n    string 姓名\n  }\n  报销单 {\n    int 单据编号 PK\n    int 员工编号 FK\n  }\n  报销明细 {\n    int 单据编号 FK\n    string 费用类型\n    decimal 金额\n  }"],
  ["常用","markdown","Markdown 多图","# 订单跟踪\n\n## 订单流程\n提交后检查库存。\n\n```mermaid\nflowchart LR\n  A[提交] --> B[检查库存] --> C[发货]\n```\n\n## 订单状态\n\n```mermaid\nstateDiagram-v2\n  待支付 --> 已支付\n  已支付 --> 已发货\n  待支付 --> 已取消\n```"],
  ["常用","json","JSON 结构图","json\n{\n  \"部门\": \"研发部\",\n  \"申请人\": \"小林\",\n  \"费用\": [\n    { \"项目\": \"高铁\", \"金额\": 350 },\n    { \"项目\": \"住宿\", \"金额\": 480 }\n  ],\n  \"已提交\": true\n}"],
  ["常用","mindmap","思维导图","mindmap\n  root((旅行计划))\n    行程\n      交通\n      住宿\n    预算\n      餐饮\n      门票"],
  ["常用","state","状态图","stateDiagram-v2\n  [*] --> 草稿\n  草稿 --> 审核中\n  审核中 --> 草稿 : 退回\n  审核中 --> 已发布 : 通过\n  已发布 --> [*]"],
  ["计划与流程","journey","用户旅程图","journey\n  section 购物\n    浏览商品: 5: 用户\n    比较价格: 3: 用户\n    提交订单: 4: 用户"],
  ["计划与流程","timeline","时间线","timeline\n  2024 : 原型设计\n  2025 : 内部试用\n  2026 : 正式发布"],
  ["计划与流程","kanban","看板","kanban\n  todo[待办]\n    a[需求调研]\n  doing[进行中]\n    b[设计评审]\n  done[完成]\n    c[立项]"],
  ["计划与流程","swimlane","泳道图","swimlane-beta LR\n  subgraph 用户\n    A[提交订单]\n    D[签收]\n  end\n  subgraph 仓库\n    B[备货]\n    C[发货]\n  end\n  A --> B --> C --> D"],
  ["计划与流程","event","事件建模","eventmodeling\n  tf 01 ui 购物车\n  tf 02 cmd 提交订单\n  tf 03 evt 订单已创建"],
  ["计划与流程","fish","鱼骨图","ishikawa\n  交付延迟\n  需求\n    范围变更\n    确认较晚\n  资源\n    人力不足\n    设备故障"],
  ["计划与流程","cynefin","情境决策图","cynefin-beta\ntitle 团队决策\ncomplex\n\"产品探索\"\ncomplicated\n\"技术选型\"\nclear\n\"标准发货\"\nchaotic\n\"紧急抢修\"\nconfusion\n\"待分类\""],
  ["数据分析","pie","饼图","pie showData\n  \"研发\" : 48\n  \"设计\" : 22\n  \"运营\" : 30"],
  ["数据分析","xy","折线与柱状图","xychart-beta\n  x-axis [\"一月\", \"二月\", \"三月\", \"四月\"]\n  y-axis 0 --> 100\n  bar [35, 50, 75, 90]\n  line [40, 55, 60, 80]"],
  ["数据分析","quadrant","象限图","quadrantChart\n  x-axis 低成本 --> 高成本\n  y-axis 低价值 --> 高价值\n  方案A: [0.25, 0.75]\n  方案B: [0.8, 0.3]"],
  ["数据分析","radar","雷达图","radar-beta\n  axis a[\"价格\"], b[\"质量\"], c[\"服务\"], d[\"物流\"], e[\"口碑\"]\n  curve alpha[\"方案甲\"]{5,3,4,2,3}\n  curve beta[\"方案乙\"]{2,4,3,5,4}"],
  ["数据分析","sankey","桑基图","sankey-beta\n\n搜索,首页,40\n社交分享,首页,60\n首页,下单,65\n首页,退出,35"],
  ["数据分析","treemap","矩形树图","treemap-beta\n\"产品\"\n  \"研发\": 48\n  \"设计\": 22\n\"增长\"\n  \"运营\": 30"],
  ["数据分析","venn","韦恩图","venn-beta\n  set Web[\"网页端\"]\n  set Mobile[\"手机端\"]\n  union Web,Mobile[\"共享接口\"]"],
  ["工程与架构","git","Git 分支图","gitGraph\n  commit id: \"初始化\"\n  branch feature\n  checkout feature\n  commit id: \"新增审批\"\n  checkout main\n  merge feature"],
  ["工程与架构","arch","架构图","architecture-beta\n  service api(server)[订单接口]\n  service db(database)[数据库]\n  api:R -- L:db"],
  ["工程与架构","block","块图","block-beta\n  columns 3\n  A[\"客户端\"] B[\"服务端\"] C[\"数据库\"]\n  A --> B\n  B --> C"],
  ["工程与架构","tree","目录树","treeView-beta\n  图像工坊/\n    源码/\n      main.ts\n    使用说明.md"],
  ["工程与架构","packet","数据包图","packet-beta\n  0-7: \"类型\"\n  8-15: \"标志\"\n  16-31: \"长度\"\n  32-63: \"数据内容\""],
  ["工程与架构","requirement","需求图","requirementDiagram\n  requirement checkout {\n    id: 1\n    text: \"结账前需确认支付金额\"\n    risk: high\n    verifymethod: test\n  }\n  element payment {\n    type: \"支付服务\"\n  }\n  payment - satisfies -> checkout"],
  ["工程与架构","wardley","沃德利地图","wardley-beta\nanchor \"用户\" [0.95, 0.5]\ncomponent \"商城\" [0.7, 0.4]\ncomponent \"支付\" [0.3, 0.8]\n\"用户\" -> \"商城\"\n\"商城\" -> \"支付\""],
  ["C4 架构","c40","C4 上下文图","C4Context\n  Person(user, \"用户\")\n  System(app, \"订单系统\")\n  Rel(user, app, \"下单\")"],
  ["C4 架构","c41","C4 容器图","C4Container\n  Container(web, \"商城\", \"Vue\")\n  Container(api, \"接口\", \"Node\")\n  Rel(web, api, \"请求\")"],
  ["C4 架构","c42","C4 组件图","C4Component\n  Component(a, \"订单服务\", \"Service\")\n  Component(b, \"仓储\", \"Repository\")\n  Rel(a, b, \"保存\")"],
  ["C4 架构","c43","C4 动态图","C4Dynamic\n  Person(user, \"用户\")\n  Container(api, \"接口\", \"HTTP\")\n  Rel(user, api, \"提交订单\")"],
  ["C4 架构","c44","C4 部署图","C4Deployment\n  Deployment_Node(host, \"服务器\", \"Linux\") {\n    Container(api, \"接口\", \"Node\")\n  }"],
  ["语法图","rr0","铁路图","railroad-beta\npair = sequence(terminal(\"key\"), terminal(\"=\"), terminal(\"value\")) ;"],
  ["语法图","rr1","EBNF 语法图","railroad-ebnf-beta\nsign = \"+\" | \"-\" ;"],
  ["语法图","rr2","ABNF 语法图","railroad-abnf-beta\nflag = \"on\" / \"off\" ;"],
  ["语法图","rr3","PEG 语法图","railroad-peg-beta\nFlag <- \"on\" / \"off\" ;"],
  ["常用","note","Markdown 单图","# 登录说明\n\n验证通过后进入工作台。\n\n```mermaid\nflowchart LR\n  A[登录] --> B{验证通过} -->|是| C[工作台]\n  B -->|否| A\n```"],
]

export const gallery = [
  ...samples.slice(0, 2).map(example),
  ...diagramExamples.map(item => ({ ...item, group: '常用' })),
  ...samples.slice(2).map(example),
  ...chineseExamples,
]

function example([group, id, name, code]: string[]) {
  return { group, id, name, code }
}
