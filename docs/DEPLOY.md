# 上线到公开网址

使用者只需要打开网址。Docker 只在服务器上运行，自己的电脑可以关机。

## 用什么

| 部分 | 放在哪里 | 免费额度 |
| --- | --- | --- |
| 网页、后端和检索模型（一个镜像） | 魔搭创空间，Docker 类型 | 2 核 16 GB（平台可能调整） |
| 账号、课程、文字和向量 | Neon PostgreSQL，新加坡 | 1 GB 存储，每月 100 CU 小时，5 GB 流量 |
| 上传的原文件 | 创空间的 `/mnt/workspace` | 随创空间提供 |

选择理由（2026-12-26 核对）：

- 检索模型运行时约占 720 MB，整个容器约 740 MB。Render 免费档只有 512 MB，放不下，而且免费数据库 30 天后到期。
- Hugging Face 现在要付费订阅（每月 9 美元）才能新建 Docker 空间，Google Cloud Run 要绑定银行卡。
- 使用平台自带的网址，不需要自己买域名。如果以后绑定自己的域名并放在内地服务器上，必须先做 ICP 备案；放在香港或海外的服务器不需要备案，但内地访问速度没有保证。

## 第一次上线

1. **数据库**：在 [Neon](https://neon.com) 注册，新建项目，区域选 Singapore。点 Connect，关闭 Connection pooling，复制 `postgresql://` 开头的连接串。它等同于密码，不要发给别人，也不要写进仓库。
2. **镜像**：合并到 `main` 后，GitHub Actions 会自动构建。第一次构建完成后，打开仓库主页右侧的 Packages，进入 `coursemate-ai` 的 Package settings，把 Visibility 改成 Public。镜像里只有代码和模型，没有密钥和资料。
3. **创空间**：
   1. 在[魔搭](https://www.modelscope.cn)注册，绑定阿里云账号并完成实名认证。Docker 创空间要求这一步，只能本人操作。
   2. 新建创空间，选“编程式创建”，类型选 Docker，资源选免费的 2 核 16 GB，先选“非公开”。
   3. 上传 [`deploy/modelscope`](../deploy/modelscope) 里的两个文件。
   4. 在设置里添加密钥 `DATABASE_URL`，填第 1 步的连接串，然后点上线。
4. **占住管理员账号**：打开网址后立刻注册。新数据库里第一个注册的账号会成为网站管理员。
   如果提示“这个网站不能使用 CourseMate 的接口”，在设置里添加变量 `EXTRA_CORS_ORIGINS`，填网站的完整地址（`https://` 开头，结尾不带斜杠），再重新上线。
5. 用另一个账号确认看不到自己的课程，再把创空间改成公开。

分享形如 `https://用户名-空间名.ms.show` 的服务地址，不要分享 `modelscope.cn/studios/…` 页面。后者把网站嵌在别的网页里，浏览器会拦住登录状态。

## 更新

合并到 `main` 后等 Actions 构建完成，再到创空间设置里点重新部署。

## 需要知道的限制

- 一段时间没人访问会休眠，下一次打开要等一会儿，通常是几分钟内。
- 给创空间改名、转移或删除，会丢失 `/mnt/workspace` 里的原文件。数据库不受影响，但“查看原文”会打不开。
- 每个账号最多保存 30 份资料，单份资料最多 1500 个文字片段，超过的会显示处理失败，可以拆成几份再上传。网站管理员不受份数限制。用 `MAX_DOCUMENTS_PER_USER` 和 `MAX_CHUNKS_PER_DOCUMENT` 调整。
- 只能运行一个实例，因为后台任务和登录限制记在内存里。
- 网易云音乐连接服务只在自己的电脑上运行，不包含在镜像里，所以线上不会用到你的网易云账号。
- 使用者填写的大模型密钥仍然只保存在他们自己的浏览器里。

## 在本机试运行同一个镜像

```bash
docker build -f deploy/Dockerfile -t coursemate .
docker run -p 7860:7860 -e DATABASE_URL="postgresql://…" coursemate
```

镜像不依赖魔搭。任何能运行 Docker、内存有 2 GB 的服务器都可以用，端口由 `PORT` 决定，原文件目录由 `STORAGE_DIR` 决定。
