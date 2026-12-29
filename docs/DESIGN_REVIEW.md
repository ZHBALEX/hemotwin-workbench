# 仪表盘设计审查：报告图 1 与 PILOT 界面

## 1. 依据与实现范围

本次重构依据用户提供的《Progress Report》图 1（第 4 页），恢复其五个面板的顺序、字段和缺失信号状态。报告将图中数值定义为示意值。界面数据位于 [`src/clinical-data.js`](../src/clinical-data.js)，使用独立的 `clinical-1.0` 格式；原有求解器结果仍使用 `1.0` 格式。

公开仓库只包含重新编写的界面、显式声明来源的数据和代码；不包含原报告 PDF、报告页面截图、签名或 PILOT 私有截图。

## 2. 图 1 五面板与字段映射

| 图 1 面板 | 界面内容 | `clinical-1.0` 字段 | 来源与显示规则 |
| --- | --- | --- | --- |
| 生理信号条 | HR、ABP、SpO₂、RR，波形与单位 | `signals[].id/label/unit/value/displayValue/status/waveform/range/color` | 默认值 HR 118 bpm、SpO₂ 95%、RR 24/min；ABP 为 `null`、显示 `--`。波形采样为设计者编写，不能解释为监测仪原始记录。 |
| 阶段指示 | MONITORING、三个阶段占比、ATLS 标签、失血量与区间 | `stage.label/probabilities/withheld/reason/rule/atls/bloodLossPercent/interval90` | 默认阶段占比 34/46/20%；没有一项超过示意显示规则 50%，因此保留 MONITORING，不给出单一阶段。ATLS II–III 是报告示意标签，不自动等同于代偿阶段。 |
| 八项隐状态 | 估计值、单位、区间、可辨识性提示 | `latents[].id/label/unit/estimate/interval90/domain/tone/identifiability/intervalMethod` | 保留八项位置；灰色氧债行提示可辨识性弱或尚未建立。缺失数值为 `null`，不转为零。 |
| 轨迹 | 过去 10 分钟、未来 20 分钟，中心轨迹与 50%/90% 标签带 | `trajectory.timeMinutes/history/median/lower50/upper50/lower90/upper90/missingRangesMinutes/reference/bandKind/method` | 采样、65 mmHg 参考线及带宽为设计者编写；缺失历史保留间隙。百分比标签不证明覆盖率或贝叶斯可信度。 |
| 持续警报 | 时间、严重程度、类别、消息 | `alerts[].time/level/category/message/status`；`clock` | 默认 14:02:31 动脉压信号丢失、14:02:40 阶段暂缓并加宽示意区间；用于展示数据质量如何影响界面。 |

所有面板共享 `id`、`title`、`source`、`method` 与 `provenance`。来源说明使用 `provenance.label/reference/notes`，不能套用模型结果格式中的 `solver/version` 字段。`provenance.reproducedFields` 与 `authoredFields` 区分报告可读内容和设计补充内容。

### 八项状态的默认参考值

| 状态 ID | 图 1 点值 | 本演示显示区间 | 区间来源 |
| --- | --- | --- | --- |
| `bloodLoss` | 30% | 16–44% | 报告可读取 |
| `strokeVolume` | 48 mL | 30–66 mL | 设计者补充 |
| `cardiacOutput` | 5.4 L/min | 3.6–7.2 L/min | 设计者补充 |
| `reserve` | 0.35 | 0.12–0.60 | 设计者补充 |
| `svr` | 1650 dyn·s/cm⁵ | 1150–2150 dyn·s/cm⁵ | 设计者补充 |
| `perfusionIndex` | 0.62 | 0.31–0.84 | 设计者补充 |
| `oxygenDelivery` | 700 mL/min | 450–950 mL/min | 设计者补充 |
| `oxygenDebt` | 21 mL/kg | 1–60 mL/kg | 设计者补充；可辨识性弱／尚未建立 |

除失血量外，原图另外七个区间的数值端点无法读取，因此本演示没有声称复原其原始端点。`intervalLevel: 0.90`、`bandLevels: [0.50, 0.90]` 是界面标签；对应来源为 `designer-authored`、`calibrated: false`。

## 3. 保留参考值与纠正计算的边界

报告图 1 同时给出 HR 118 bpm、SV 48 mL、CO 5.4 L/min。但定义关系为：

`CO [L/min] = HR [bpm] × SV [mL] / 1000 = 5.664 L/min`。

`report-dropout` 作为静态图 1 参考快照保留原值 5.4，并在来源说明中明确指出不一致。该快照不作为 ODE 的计算输出，也不用于证明守恒或模型精度。

| 快照 | HR | SV | CO | 处理 |
| --- | --- | --- | --- | --- |
| `report-dropout` | 118 | 48 | 5.4 | 仅保留报告布局参考中的原值并披露差异 |
| `signal-restored` | 118 | 48 | 5.664 | 按 HR × SV / 1000 一致计算 |
| `stable` | 78 | 70 | 5.46 | 一致 |
| `progression` | 124 | 43 | 5.332 | 一致 |
| `source-control` | 105 | 52 | 5.46 | 一致 |

运行中的 0D 教学模型独立计算 CO，与 HR 和 SV 保持相同关系。ABP 恢复示例是另行编写的快照；其完整历史及缩窄区间不代表从先前缺失观测中恢复数据，也不代表完成了统计推断更新。

## 4. PILOT 实际参考与视觉决策

已只读检查用户仓库 [`ZHBALEX/PILOT`](https://github.com/ZHBALEX/PILOT)，而非凭项目名称推测风格。参考文件为：

| 已检查文件 | 观察到的模式 | 本原型采用的对应方式 |
| --- | --- | --- |
| [`docs/STYLE.md`](https://github.com/ZHBALEX/PILOT/blob/main/docs/STYLE.md) | 白底、细边框、论文图风格；避免装饰性网格与平滑 | 白灰工作区、紧凑图形、信息直接标注；保留数据缺口 |
| [`web/journal.css`](https://github.com/ZHBALEX/PILOT/blob/main/web/journal.css) | `#fff` 背景、`#202020` 文字、`#777` 次要文字、`#ddd` 边界；蓝 `#0C4E9B` 与红 `#C72228`；UI 使用 Arial/微软雅黑，科学标签使用 Times New Roman/STIX | 轻量边界、节制的蓝红强调、衬线数字与普通界面字体；取消装饰性阴影和营销式大标题 |
| [`web/index.html`](https://github.com/ZHBALEX/PILOT/blob/main/web/index.html) | 顶栏、视图标签、导入／保存入口、主图与检查器；执行操作直接可见 | 紧凑顶部工具栏、清楚的页面入口、主仪表盘优先；模型注册页先显示导入和连接 |
| [`web/picar-case.css`](https://github.com/ZHBALEX/PILOT/blob/main/web/picar-case.css) | 中心图形、右侧参数检查器、对齐的轨迹图和精细控件 | 图形与相关参数就近放置，数值与单位对齐，次级页面使用表格与短说明 |
| `image-1.png` | 已实际查看 SingleFish 压力场界面：中央大图、右侧控制、底部曲线 | 确认信息密度和科研软件观感；只吸收排版模式，不复制私有图像 |

PILOT 自身的约 54 px 顶栏、44 px 标签栏、176 px 左库和 258 px 检查器是参考观测，不要求在本项目机械复刻。主仪表盘的空间分配由报告五面板决定。信号条保留报告的监护图配色；网站其余区域遵循 PILOT 的白灰科研工作区。

## 5. 数据接入与记录

- **界面快照 `clinical-1.0`：** 可直接导入五面板数据，包括提供者明确声明的概率、区间、方法与来源。导入后显示这些字段，不替提供者确认其统计有效性。
- **模型结果 `1.0`：** 保留时序、单位、参数、求解器来源和缺失区间。`adaptModelResult()` 只把实际可提供的输出映射到仪表盘。
- **当前 ODE 映射：** 提供可用的 HR、压力、SpO₂、失血量、SV、CO、SVR；无阶段概率、ATLS、置信区间、储备、灌注指数或氧相关模型时，对应位置为空。图 1 示例值不会移植到 ODE 结果。
- **后台：** 模型注册与作业接口仍使用原有模型结果格式；界面 JSON 导入不改变后台契约，也不执行上传代码。
- **记录：** 浏览器历史允许 `{id,name,date,dashboard}` 和 `{id,name,date,result}` 两类记录；类型、来源、时间和单位可辨，保存与比较共用入口。

模板、来源说明和接入操作位于“模型与数据”与“使用指南”。完整适配器步骤见 [PLUGIN_GUIDE.md](PLUGIN_GUIDE.md)，ODE 方程见 [NUMERICS.md](NUMERICS.md)。

## 6. 尚未建立的证据

本次重构提供可交互的界面参考、明确来源的数据契约与教学计算。没有声称建立患者级生理验证、参数可辨识性、概率校准、区间覆盖率或临床性能。软件导入和数值检查只支持所检查的实现行为；不能替代这些研究证据。
