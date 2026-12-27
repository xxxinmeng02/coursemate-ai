# CourseMate AI

面向用中文思考、读英文课件的留学生的课程学习助手。它依据你上传的资料回答问题，并让每个回答都能对照原文核实；再把作业、练习结果和考试日期连成一份学习计划。

## 演示

[![CourseMate AI 功能演示，点击下载完整视频](docs/assets/demo/preview.webp)](docs/assets/demo/coursemate-demo.mp4?raw=true)

上面是 27 秒的片段。[下载完整演示视频](docs/assets/demo/coursemate-demo.mp4?raw=true)（3 分 17 秒，1080p，约 32 MB，中文字幕）。

<details>
<summary>演示内容说明</summary>

界面是真实操作的录制，剪掉了等待时间，课程是项目自带的示例课程。问答是 qwen3.8-flash 真实回答的回放；作业拆解、复习资料和练习的内容由 Claude Opus 5.6 生成。网易云那一段没有收录歌曲原声，配乐是项目自带的示例旋律。

</details>

## 能做什么

| 功能 | 做法 |
| --- | --- |
| 账号 | 注册和登录，每个人只能看到自己的课程和资料 |
| 课程资料 | 上传 PDF、PPTX、TXT、MD 和字幕，查看系统实际读到的文字，失败可重试 |
| 可信问答 | 中文提问、检索英文原文、按语言和详细程度回答；逐条核对引文，资料里没有就说明没有 |
| 作业拆解 | 提取要求、评分标准和截止日期，标出没有被步骤覆盖的要求，由学生确认后才生成任务 |
| 复习资料 | 笔记、知识卡片、中英术语表，可导出 Markdown |
| 练习诊断 | 选择、判断、简答；答案在原文里找不到依据的题直接丢弃；按知识点统计正确率 |
| 学习计划 | 按截止日期、薄弱点和每天可用时间排期，说明理由，列出排不下的内容 |
| 沉浸式界面 | 五个可切换的动态背景、专注计时、完成任务点亮星星；听歌时背景变成专辑封面的动态画面 |
| 中英文界面 | 右上角一键切换，首次打开跟随浏览器语言；系统提示、学习计划和 AI 生成的内容也用所选语言 |
| 连接大模型 | 使用者选择服务、查看开通和充值教程、填写并测试自己的密钥 |
| 评测后台 | 对比检索方式和提示词版本，看失败原因、耗时和成本，管理问题案例 |

产品思路见 [产品需求文档](docs/PRD.md)，效果数据见 [评测报告](docs/EVALUATION.md)。

## 运行

需要 Docker。在仓库根目录执行：

```bash
docker compose up --build
```

打开 <http://localhost:3000>，注册一个账号，再点“打开示例课程”。首次建立索引时会下载约 240 MB 的本地检索模型，之后检索原文免费，也不需要密钥。

要使用 AI 回答、作业拆解和出题，打开“连接大模型”页面，选择千问、DeepSeek、豆包、ChatGPT、Claude 或 Gemini，按教程开通账户并填写自己的密钥。费用由服务商向密钥的主人收取。

密钥保存在使用者的浏览器里，使用 AI 功能时经后端转给所选的服务，后端不保存。

在“歌单”里粘贴网易云的歌曲、专辑或歌单链接，就能用网易云的网页播放器听歌，不用安装。想在页面里搜歌、用播放条控制，再按 [网易云音乐连接服务](tools/music-bridge/README.md) 设置。

<details>
<summary>服务器统一提供大模型，或使用其他服务</summary>

把 `services/api/.env.example` 复制为 `services/api/.env`，填写 `LLM_BASE_URL`、`LLM_API_KEY` 和 `LLM_MODEL`，再重新执行上面的命令。任何兼容 OpenAI 接口的服务都可以。

注意：填写后，没有连接自己密钥的访问者都会使用这个密钥，费用由你承担。

也可以把 `EMBEDDING_PROVIDER` 改成云端向量模型。更换后，要在资料页对“未建索引”的文件点“重试”。

</details>

## 账号和隐私

- 每个人用邮箱和密码注册。课程、资料、提问、作业、练习和计划只有自己的账号能打开；用别人的编号访问时，一律显示“不存在”。
- **第一个注册的账号是网站的管理者。** 没有账号时留下的课程会归到它名下，也只有它能打开评测后台。后台的使用情况只统计总数，不显示其他人的提问和资料。
- 密码只保存加盐的 scrypt 哈希，登录凭证保存在网页脚本读不到的 Cookie 里，30 天后过期。同一浏览器里，不同账号的大模型密钥互不共用。
- 目前不会发邮件，所以邮箱不验证，也不能自己找回密码。管理者可以重设：`docker compose exec api python -m app.accounts 邮箱`。
- 能直接读取服务器数据库和文件的人，仍然能看到其中的内容。使用 AI 功能时，问题和用到的资料内容会发送给所选的模型服务。

放到公网时，必须使用 HTTPS，设置 `COOKIE_SECURE=1`，让网页和 API 位于同一个站点，并在公布网址前先注册管理者账号。

要做成打开网址就能用的网站，按 [上线到公开网址](docs/DEPLOY.md) 操作。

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
- `tools/music-bridge`：在本机把网页的播放操作转给网易云官方工具 `ncm-cli`。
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
