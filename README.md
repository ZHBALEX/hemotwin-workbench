# HemoTwin

[在线界面](https://zhbalex.github.io/hemotwin-workbench/?v=0.2.1) · [设计对照](docs/DESIGN_REVIEW.md) · [模型接入](docs/PLUGIN_GUIDE.md) · [数值说明](docs/NUMERICS.md)

心血管数字孪生的研究界面原型。主屏按用户提供的进度报告 Figure 1 排列，控件、字体和科研图表样式参考 [PILOT](https://github.com/ZHBALEX/PILOT/blob/main/docs/STYLE.md)。

## 主屏

五个区域在桌面和横向平板视图中同时显示：

1. **生理信号**：HR、ABP、SpO₂、RR。动脉压丢失用斜纹表示。
2. **失血阶段**：阶段状态、三类概率、暂缓判定原因、ATLS 参考标签和失血比例。
3. **潜在状态**：失血比例、每搏量、心输出量、代偿储备、全身血管阻力、组织灌注指数、氧输送、氧债。保留点值和 90% 区间。
4. **MAP 轨迹**：过去 10 分钟、未来 20 分钟、50%/90% 区间带、缺测区和可调整的显示参考线。
5. **持续警报**：事件类别、内容、时间戳；可查看完整记录。

默认“图 1 · 动脉压信号丢失”是设计参考快照。可选择稳定、失血进展、停止失血和信号恢复示例。播放只动画化示意波形，快照点值不会被伪装成新实时推断。

点击指标名称可查看定义和来源。双击 MAP 图或点击“坐标”可调整显示范围；SVG 按钮导出该图。顶部提供导入、保存和导出，次级页签提供模型工作台、病例、后台及运行记录。

## 两种数据路径

### 临床界面快照：`clinical-1.0`

[examples/dashboard-template.json](examples/dashboard-template.json) 包含全部五区字段。可以在网页下载模板、粘贴 JSON 或拖放导入。其结构独立于原始求解器时序：

```text
schemaVersion, id, title, source, method, provenance, clock
signals[4]       四路输入及示意波形/质量
stage            阶段份额、判定状态、ATLS参考、失血比例
latents[8]       点估计、区间、单位、定义与显示范围
trajectory       相对时间、历史、中位线、50/90%边界、缺测段
alerts           类别、级别、内容、时间
```

导入检查包括单位、概率份额总和、区间包含点值、带宽嵌套、空值和缺失波形。来源和校准说明由文件作者提供；格式通过不代表模型已经验证。

### 数值模型结果：`1.0`

原有 [examples/model-template.json](examples/model-template.json) 用于 0D/1D/3D 求解器的时序输出。导入后，主屏显示可提供的量，并保留缺失字段的位置。没有阶段模型、呼吸模型或不确定性输出时，这些位置显示“未提供”；浏览器不会用任意公式补造。

“模型工作台”保留实际运行的两腔室 0D 教学 ODE、1D 解析波形示意和 3D 血管几何视图。修改参数后旧视图变淡并提示重新计算；滑条旁可输入精确数值。0D 使用 RK4 和血量守恒检查。1D 尚未解完整网络 PDE，3D 尚未执行 CFD；当前不是双向多尺度联立求解。

## 来源与一致性

报告明确说明图内数值是示意。默认参考快照保留原图 HR 118、SpO₂ 95、RR 24、34/46/20% 阶段份额和八项点值。原图只明确给出了失血区间 16–44%；其他区间端点、波形和预测样本在本项目中明确记为设计者编写。

原图的 HR 118 × SV 48 / 1000 = 5.664 L/min，与所列 CO 5.4 不一致。参考快照保留这些数值以便对照；其他示例及数值计算维持联动关系。默认 65 mmHg 线也是新增的显示示例，原图没有规定其数值。

该项目没有临床有效性声明。原始签字报告与患者数据未收录在仓库中。

## 本地运行

前端没有安装依赖。Python 3：

```bash
python -m http.server 8080 --bind 127.0.0.1
```

打开 `http://127.0.0.1:8080`。

可选后台需 Python 3.10+，内置教学引擎需 Node.js 20+：

```bash
python -m pip install -r backend/requirements.txt
python -m backend
```

在“导入／后台”连接 `http://127.0.0.1:8000`。后台包含模型注册、持久化清单、可信适配器和异步任务。已算好的结果也可注册为 replay：

```bash
python -m backend.import_result examples/hemorrhage.json --id lab-example
```

GitHub Pages 仅托管前端。Python/CFD 进程需要独立服务；iPad 的 `127.0.0.1` 指 iPad 本身。跨设备服务需受控 HTTPS 地址及精确 CORS 配置。

## 检查

```bash
node --test tests/*.test.mjs
python -m pip install -r backend/requirements-dev.txt
python -m unittest discover -s tests -p 'test_backend.py' -v
node scripts/build.mjs
```

覆盖数值守恒、信号缺口、数据合同、设计参考值、区间一致性、后台注册和任务失败等行为。软件测试不替代模型与临床验证。

## 文件位置

| 文件 | 职责 |
|---|---|
| `src/app.js` | 页面、状态、交互、导入与后台连接 |
| `src/clinical-data.js` | 报告参考快照、其他示例、实际模型映射与校验 |
| `src/clinical-ui.js` | 五区主屏、区间条、信号与 MAP 图 |
| `src/clinical-details.js` | 指标定义与来源说明 |
| `src/clinical.css` | PILOT 风格及响应式五区布局 |
| `src/engine.js` | 0D 教学数值模型 |
| `backend/` | 可选的本地求解器服务 |
| `docs/` | 设计、数值、接入与验证记录 |
