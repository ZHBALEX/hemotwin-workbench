# HemoTwin Workbench

**一个可点击、可运行、可接入模型的心血管研究演示工作台。**

[打开在线演示](https://zhbalex.github.io/hemotwin-workbench/) · [模型接入指南](docs/PLUGIN_GUIDE.md) · [数值模型说明](docs/NUMERICS.md) · [科学设计审查](docs/SCIENTIFIC_REVIEW.md)

HemoTwin 将心血管模型输出转成可供研究者与临床团队讨论的工作流程：选择虚拟病例、检查信号与轨迹、调整模型参数、导入结果、提交后台任务、保存和比较计算。界面支持 English / 中文，适配电脑、平板和手机。

**这是科研与界面演示原型，未建立临床性能。** 本项目未获得实验室原始求解器与患者数据。内置计算来自新编写的透明教学模型；不用于患者诊断、休克分类或治疗选择。项目没有收录原始签字报告。

## 先体验这条流程

1. 在 **Scenario library / 虚拟病例** 中选择病例。
2. 在 **Overview / 监测总览** 拖动时间轴或点击播放；选择“信号中断”即可看到保留的动脉压缺口。
3. 在 **Multiscale studio / 多尺度工作台** 修改失血输入、心率、阻力或顺应性，点击 **Run simulation**。切换 0D、1D、3D 页签。
4. 先后保存两次运行，在 **Run history / 运行记录** 比较相同模拟时刻的结果。
5. 通过 **Model registry / 模型管理** 下载 JSON 模板、拖放或粘贴结果包，或连接 Python 后台。
6. 导出 JSON / CSV，或通过打印功能保存当前页面 PDF。

## 已实现的模块

| 模块 | 当前实现 | 解释边界 |
|---|---|---|
| 0D | 两个顺应性储容腔室、设定泵规律和外部血量损失；RK4 积分与守恒核对 | 教学模型，非原始实验室求解器，也非失血量反演 |
| 1D | 压力波形的解析延迟与衰减演示 | 未求解完整非线性血管网络 PDE |
| 3D | 程序血管表面网格、拖动旋转、缩放、示意粒子/色彩 | 非患者解剖重建，非 Navier–Stokes / CFD 结果 |
| 病例 | 稳定、进行性失血、信号中断、12 分钟停止失血 | 全部合成；停止失血不自动恢复已损失血量 |
| 模型接入 | 单位/长度/时间/有限数检查、来源说明、null 缺测 | 导入是结果回放，来源声明不等于独立验证 |
| 后台 | 模型注册、持久化清单、可信适配器、异步任务与失败状态 | 本地演示服务；无生产级多用户认证 |

原始需求中的 0D/1D 面向全循环与脉搏传播。3D 是本次新增的空间研究模块。三个视图互通不等于物理上的双向耦合；当前明确标为单向示意链。

## 本地启动

前端零构建依赖，无需 npm install。使用 Python 3 的静态服务器：

```bash
python -m http.server 8080 --bind 127.0.0.1
```

打开 `http://127.0.0.1:8080`。请通过 HTTP 打开，直接双击 HTML 的 `file://` 模式可能阻止 ES module 加载。

可选后台（Python 3.10+、Node.js 20+）：

```bash
python -m pip install -r backend/requirements.txt
python -m backend
```

随后在模型管理页连接 `http://127.0.0.1:8000`。接口文档在 `http://127.0.0.1:8000/docs`。内置 `demo-circulation` 实际调用同一个 JavaScript 引擎；`replay` 适配器重放已有结果。

GitHub Pages 只托管静态前端，不能托管 Python 或 CFD 进程。默认本地服务只监听当前电脑。在 iPad 上，`127.0.0.1` 指 iPad 本身，不是你的电脑。跨设备运行需提供受控的 HTTPS 后台并配置精确 CORS 来源；实际部署还需要认证、访问控制和运行资源管理。参见 [后台指南](docs/PLUGIN_GUIDE.md)。

## 如何插入自己的模型

### 路线 A：先导入已经算好的结果

下载 `examples/model-template.json`，填入统一格式的时序数据。将压力转换为 mmHg、血量为 mL、时间为 s、流量为 mL/s，心输出量为 L/min。无法提供的值保留 `null`，不要编造。记录真实的求解器名称、版本、来源和验证状态，然后在网页拖放导入。

这种方式适合将已有 MATLAB、Python、Fortran、SimVascular 或自研 CFD 输出快速展示出来。原生求解器文件需要先经过适配器转换，网页不直接执行上传的代码。

### 路线 B：把计算任务接到后台

在 `backend/adapters.py` 添加可信适配器，将标准参数转换成求解器输入，再将输出转换成结果合同。通过模型注册接口添加清单，然后从网页提交任务。示例命令：

```bash
python -m backend.import_result examples/hemorrhage.json --id lab-example
```

接口和具体适配器实现见 [PLUGIN_GUIDE.md](docs/PLUGIN_GUIDE.md)。

真实 0D/1D/3D 联立求解还需要定义空间端口、压力参考、流量方向、时间交换、区域分工和含储容项的守恒残差；不能仅靠统一 JSON 宣称完成。

## 数据与不确定性

- 内置“失血量”是已知情景输入，不是从 HR / BP 反演出的结果。
- ECG、ABP、PPG 波形是从汇总状态构造的示意，不是医疗设备记录。
- 缺失 ABP 保留为空；不会补零或跨缺口连线。
- 没有已校准的休克概率、自动 ATLS 分级、50% / 90% 可信区间或氧债估计。
- MAP 65 / 75 mmHg 只用于演示显示规则，不构成临床处置阈值。
- 本地快照保存在当前浏览器，不是多用户数据库或临床审计系统。

## 验证与构建

```bash
node --test tests/engine.test.mjs
python -m pip install -r backend/requirements-dev.txt
python -m unittest discover -s tests -p 'test_backend.py' -v
node scripts/build.mjs
```

软件检查覆盖零失血平衡、血量守恒、事件时刻、信号缺失、非法输入、结果格式、后台模型与任务处理。通过这些检查不等于生理或临床验证。静态构建输出到 `dist/`，只包含网页资源与合成示例。

GitHub Pages 可选择 **Settings → Pages → Deploy from a branch → main / (root)**。此项目不依赖 CDN 或在线字体；网页脚本和几何均随仓库提供。

## 项目结构

```text
index.html             网页入口
src/                   UI、图表、数值模型、数据合同和 3D 视图
examples/              合成病例和结果模板
backend/               FastAPI、可信模型适配器、任务服务
scripts/build.mjs      静态站点打包
tests/                 数值与接口功能验证
docs/                  数学说明、接入说明和科学设计评审
```

## 下一步接真实研究模型

先选一份实验室已有的 0D 输出作为固定基准，核对单位、符号、参数、输出和重复运行一致性；然后接 1D 输出；最后按实际问题接入局部 3D 结果或在线 CFD 服务。分别开展数值验证、独立生理验证和临床界面评审，并在明确用途下评估可信度。参考资料见 [科学设计审查](docs/SCIENTIFIC_REVIEW.md)。
