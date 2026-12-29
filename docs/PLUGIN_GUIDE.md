# 模型接入与本地后台

## 临床五区快照（v0.2）

主屏新增独立格式 `schemaVersion: "clinical-1.0"`，模板在 `examples/dashboard-template.json`。前端的导入入口同时识别原始模型结果 `1.0` 和五区快照 `clinical-1.0`。后者包含四路 signals、stage、八个 latents、trajectory、alerts 以及 source/method/provenance/clock。

`stage.probabilities` 为三个 0–1 份额或 null；未知概率不可写成零。`interval90` 为 [low, high] 或 null；必须包含点估计。轨迹数组共用 `timeMinutes`，50% 区间嵌在 90% 区间内。缺测输入和不适用的预测位置保留 null。明确写出真实方法和校准状态；模板中的 designer-authored 必须按实际来源修改。

此格式目前用于网页导入、保存、比较和导出。Python 后台的任务结果合同仍是 `1.0`，不会把临床显示快照当成求解器的原始数值结果。接入实际估计器时，可先离线导出五区快照；若需要在线返回该合同，应另行扩展后台适配器和测试。不要将界面快照提交给现有 replay 注册接口。


这个项目有两条可独立使用的路径：GitHub Pages 中的完整前端 demo，以及在你自己电脑上运行的 Python 模型后台。GitHub Pages 只托管静态网页，不会运行 Python、MPI 或三维 CFD。前端默认使用合成数据和浏览器内的教学求解器，不需要后台。

## 1. 先把现有结果放进来：最快的路径

如果你已经有 0D/1D/3D 的结果，先把它转换成项目的 JSON 结果格式，再用网页的模型导入功能导入。这一层是**结果回放**，不会自动重新执行你的求解器，也不会建立真实的双向耦合。

统一的必需字段如下：

| 字段 | 内容 |
| --- | --- |
| `schemaVersion` | 固定为 `"1.0"` |
| `id`, `name`, `description` | 模型/结果标识与纯文本说明 |
| `kind` | `0D`, `1D`, `3D`, `coupled` 之一 |
| `source` | `synthetic`, `imported`, `solver` 之一；保持真实来源 |
| `units` | `time:s`, `pressure:mmHg`, `flow:mL/s`, `volume:mL`, `cardiacOutput:L/min` |
| `provenance` | 求解器、版本、验证状态和说明 |
| `time` | 非负、严格递增的秒数组 |
| `signals` | 与时间数组等长的信号数组 |
| `parameters` | 生成这份结果时使用的参数 |
| `quality.abpMissingRanges` | 可选，缺失 ABP 的秒区间数组，例如 `[[600,720]]` |

信号键：`heartRate`, `systolicPressure`, `diastolicPressure`, `map`, `cardiacOutput`, `bloodVolume`, `bloodLoss`；`spo2` 可选。血氧饱和度使用百分数，心率使用 bpm，心输出量使用 **L/min**，界面流量使用 **mL/s**。压力统一为 mmHg；Pa 数据必须明确转换，不能仅改单位字符串。不存在的血容量/失血量估计必须使用 `null`，不能随便补零。真实局部模型应通过适配器说明哪些量由其他模块提供；界面应对缺失量显示未估计。

所有信号数组必须与 `time` 等长；当前后台上限为 20,000 个采样点和 8 MiB 请求。ABP 缺失用 `null` 和缺失区间表达，不能用零或插值冒充观测。结果格式不是模型认证：`research` 也不意味着可临床使用。

## 2. 启动真正可运行的本地后台

需要 Python 3.10+、Node.js 20+。在仓库根目录执行：

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
python -m backend
```

Windows 激活命令为 `.venv\Scripts\activate`。后台默认只监听 `127.0.0.1:8000`。浏览器打开 `http://127.0.0.1:8000/docs` 可以直接测试 API。

内置 `demo` 适配器通过固定的 `backend/run_demo.mjs` 调用前端同一个 `src/engine.js`。命令、导入路径和程序由仓库固定，用户提交的 JSON 只作为标准输入传递，不会作为代码执行。这避免了前后端使用两套不一致的模拟数值。

本地前端可以在另一个终端运行：

```bash
python -m http.server 8080 --bind 127.0.0.1
```

然后打开 `http://127.0.0.1:8080`，后台地址填 `http://127.0.0.1:8000`。默认允许的前端来源为 localhost/127.0.0.1 的 8080 和 5173 端口。

此后台没有用户账户、访问权限或生产级审计。它是本地研究适配器演示；不要把这个启动命令改成公网监听后直接存放真实患者数据。多人服务器需要另建身份验证、授权、数据库、审计及合规部署。

## 3. 从 GitHub Pages 连接自己电脑的后台

先把确切的 GitHub Pages **origin** 加入允许列表。origin 只有协议和主机，不含仓库路径：

```bash
HEMOTWIN_ALLOWED_ORIGINS='https://zhbalex.github.io,http://127.0.0.1:8080' python -m backend
```

浏览器可能根据本地网络访问策略要求授权，某些浏览器也可能阻止 HTTPS 网页访问本地 HTTP 服务。出现这种情况时使用上面的本地前端地址进行联调；不要关闭浏览器安全机制。

其他人的电脑无法通过你的 `127.0.0.1` 连接到你电脑上的服务。这条路径适合模型作者自己演示。团队共享后台应使用受保护的 HTTPS 服务，前端不保存 API 密钥。

## 4. 注册一个新的 demo 配置

示例清单 `backend/example-model.json` 已准备好：

```bash
curl -X POST http://127.0.0.1:8000/api/models \
  -H 'Content-Type: application/json' \
  --data-binary @backend/example-model.json
```

清单结构：

```json
{
  "id": "my-demo-v1",
  "name": "My model example",
  "version": "1.0.0",
  "kind": "coupled",
  "description": "Educational synthetic forward model.",
  "adapter": "demo",
  "defaultParameters": {
    "scenarioId": "hemorrhage",
    "durationMinutes": 30,
    "bleedRateMlMin": 40
  }
}
```

内置情景为 `stable`、`hemorrhage`、`dropout`、`source-control`。`demo` 只接受 `kind:coupled`，其中三维显示仍然是教学几何，而非 CFD。清单中的名称不会改变求解器的物理能力。注册新版本时使用新的 ID；重复 ID 返回 409，避免无意覆盖。

参数范围：时长 1–60 min，基础心率 45–140 bpm，初始血容量 2000–8000 mL，失血速率 0–150 mL/min，阻力及顺应性倍率 0.5–2，`sourceControlMinute` 0–60 min 或 null。进入演示模型适用域之外时求解器会截断，不提供貌似合理的外推。

注册结果保存在 `backend/data/models.json`。每次写入先写临时文件，再原子替换；进程重启后仍保留。这个目录已在 `.gitignore` 中，避免把本地结果随源代码上传。

## 5. 启动计算并拿到结果

```bash
curl -X POST http://127.0.0.1:8000/api/jobs \
  -H 'Content-Type: application/json' \
  -d '{"modelId":"demo-circulation","parameters":{"scenarioId":"stable","durationMinutes":2}}'
```

返回 HTTP 202，例如：

```json
{"id":"JOB_ID","status":"queued","pollUrl":"/api/jobs/JOB_ID"}
```

查询：

```bash
curl http://127.0.0.1:8000/api/jobs/JOB_ID
```

状态顺序为 `queued → running → succeeded`，异常则进入 `failed`。成功时 `result` 是统一结果格式，失败时 `result:null` 且 `error` 给出错误；界面不能把失败替换成合成的成功结果。`progress` 只是等待、开始和完成三个粗粒度状态，不是 CFD 求解进度预测。

任务使用两个工作线程。最多同时排队/运行 16 个，保留最近 32 个任务，状态与结果在内存中，重启后清空。模型清单持久保存。每个任务记录提交时的模型版本和参数快照；删除清单不改变已提交任务的内容。对于需要数小时、多机、MPI 或 GPU 的真实求解，下一步应接入专用任务队列与计算服务，不能将这个线程池当成 HPC 调度系统。

API 一览：

| 请求 | 用途 |
| --- | --- |
| `GET /api/health` | 连接状态、接口版本、适配器和持久化说明 |
| `GET /api/adapters` | 服务器实际安装的适配器及支持维度 |
| `GET /api/models` | 模型列表；不反复传送大型回放数据 |
| `POST /api/models` | 注册新的清单或回放结果 |
| `DELETE /api/models/{id}` | 删除本地清单 |
| `POST /api/jobs` | 提交计算/回放 |
| `GET /api/jobs` | 任务摘要列表 |
| `GET /api/jobs/{id}` | 查询状态与最终结果 |

## 6. 把已有结果注册到后台

假设 `my_results.json` 已符合统一格式：

```bash
python -m backend.import_result my_results.json \
  --id lab0d-case01 \
  --name 'Lab 0D example 01' \
  --version 1.0.0
```

这个命令会先在本地校验，再向后台注册 `replay` 适配器。回放保持原结果及来源说明，不会改变你的数据，也不接受参数覆盖；要对新参数重新求解，需接入下面的真实求解器适配器。

## 7. 接入你们实验室真正的 0D、1D、3D 模型

最少只需要改两个地方：

1. 新增受信任的 Python 适配器函数，例如 `backend/lab0d_adapter.py`。
2. 在 `backend/adapters.py` 的 `ADAPTERS` 显式注册它。

适配器签名如下，下面的 `your_lab_solver` 与 `normalize_to_hemotwin` 是需由模型作者替换的接口名：

```python
from .contracts import validate_result
from your_lab_solver import run

def lab0d_adapter(manifest, parameters):
    raw = run(parameters)
    normalized = normalize_to_hemotwin(raw)
    return validate_result(normalized)
```

在固定的注册表中加入：

```python
from .lab0d_adapter import lab0d_adapter

ADAPTERS['lab0d'] = Adapter(
    lab0d_adapter,
    'Laboratory 0D solver; validation status documented per result',
    ('0D',)
)
```

重启后台后，网页/JSON 清单可以使用 `adapter:"lab0d"`。新增求解器参数时，在 `backend/contracts.py` 的参数模型中明确添加名称、类型、单位与范围，再同步前端表单。不能通过清单指定 shell 命令、Python 源码、模块路径或任意脚本；清单是模型配置，受信任程序必须由开发者审查后安装。

0D、1D、3D 应分别先验证，之后再实现耦合适配器。真正的耦合至少需要确定：

- 连接端口、面积与法向；流量正负号和压力参考。
- 各模块内部单位与界面单位转换。
- 接口上交换的压力/流量变量及边界条件，避免同一端口同时过度约束。
- 时间步长、交换频率、插值规则及稳定性。
- 质量守恒残差、界面压力一致性和迭代收敛标准。
- 断开、超时和不收敛时的明确失败状态。

在这些验证完成前，“0D → 1D → 3D”的显示连接只能称为演示数据流程，不能声称实时双向多尺度耦合已经实现。

## 8. 验证后台是否接好

```bash
python -m pip install -r backend/requirements-dev.txt
python -m unittest discover -s tests -p 'test_backend.py' -v
```

测试覆盖：注册与重启持久化、回放数据保真、错误单位/长度/时间/非有限数拒绝、未知适配器与命令注入字段拒绝、重复 ID、回放参数修改拒绝、来源限制、任务失败状态，以及真正执行共享 JavaScript 引擎。测试证明这些软件功能可工作，不证明模型能用于患者诊疗。

参考：[GitHub Pages 官方说明](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages)、[FastAPI CORS 文档](https://fastapi.tiangolo.com/tutorial/cors/)。
