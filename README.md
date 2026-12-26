# CourseMate AI

面向用中文思考、读英文课件的留学生的课程学习助手。它依据你上传的资料回答问题，并让每个回答都能对照原文核实；再把作业、练习结果和考试日期连成一份学习计划。

## 能做什么

| 功能 | 做法 |
| --- | --- |
| 课程资料 | 上传 PDF、PPTX、TXT、MD 和字幕，查看系统实际读到的文字，失败可重试 |
| 可信问答 | 中文提问、检索英文原文、按语言和详细程度回答；逐条核对引文，资料里没有就说明没有 |
| 作业拆解 | 提取要求、评分标准和截止日期，标出没有被步骤覆盖的要求，由学生确认后才生成任务 |
| 复习资料 | 笔记、知识卡片、中英术语表，可导出 Markdown |
| 练习诊断 | 选择、判断、简答；答案在原文里找不到依据的题直接丢弃；按知识点统计正确率 |
| 学习计划 | 按截止日期、薄弱点和每天可用时间排期，说明理由，列出排不下的内容 |
| 评测后台 | 对比检索方式和提示词版本，看失败原因、耗时和成本，管理问题案例 |

产品思路见 [产品需求文档](docs/PRD.md)，效果数据见 [评测报告](docs/EVALUATION.md)。

## 运行

需要 Docker。在仓库根目录执行：

```bash
docker compose up --build
```

打开 <http://localhost:3000>，点“打开示例课程”。不做任何配置也能运行，但只能按英文关键词查找原文。

要使用 AI 回答，把 `services/api/.env.example` 复制为 `services/api/.env`，填写下面三项后重新执行上面的命令：

```env
LLM_BASE_URL=   # 任何兼容 OpenAI 接口的服务地址
LLM_API_KEY=
LLM_MODEL=
```

默认的向量模型是阿里云百炼的 `text-embedding-v4`，与上面共用地址和密钥。换用其他服务时，在 `.env` 里改 `EMBEDDING_` 开头的几项。也可以用免费的本地模型：设置 `EMBEDDING_PROVIDER=local`，把 `EMBEDDING_MODEL` 留空，再执行 `LOCAL_EMBEDDINGS=1 docker compose up --build`（PowerShell 先执行 `$env:LOCAL_EMBEDDINGS=1`）。

配置向量模型后，在资料页对“未建索引”的文件点“重试”。

> 目前没有登录功能，只适合在自己的电脑上使用，不要直接放到公网。上传的内容会发送给你配置的模型服务。

## 技术结构

```mermaid
flowchart LR
  Web[Next.js 界面] --> API[FastAPI]
  API --> Parse[解析和分段]
  Parse --> DB[(PostgreSQL + pgvector)]
  API --> Rewrite[中文问题改写成英文]
  Rewrite --> Search[关键词 + 语义检索]
  DB --> Search
  Search --> LLM[大模型生成 JSON]
  LLM --> Check[逐条核对引文]
  Check --> API
  Eval[评测] --> Rewrite
```

- `apps/web`：界面。
- `services/api/app`：`qa.py` 问答，`evidence.py` 引文核对，`hybrid.py` 检索，`study.py` 作业、笔记和练习，`planner.py` 排期，`evaluation.py` 评测。
- `services/api/app/prompts`：按版本保存的提示词。
- `services/api/demo`：自编的示例课程和 34 道评测题。

## 开发和测试

分别启动的方法见 [后端说明](services/api/README.md) 和 [前端说明](apps/web/README.md)。

```bash
cd services/api && pip install -r requirements.txt -r requirements-dev.txt && python -m pytest
cd apps/web && npm ci && npm test && npm run test:e2e
```

设置 `TEST_POSTGRES_URL` 后会同时运行 PostgreSQL 集成测试。

## 开发经过

1.0（课程管理、资料解析、向量检索和检索评测）由 [xxxinmeng02](https://github.com/xxxinmeng02) 和 [TJgreentea](https://github.com/TJgreentea) 合作完成。2.0 由 xxxinmeng02 继续推进，开发中使用了 AI 编程工具。早期设计记录保留在 `docs/` 中。
