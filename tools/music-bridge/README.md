# 网易云音乐连接服务

让 CourseMate 的播放器搜索和播放网易云音乐，并把专辑封面变成动态背景。

网易云开放平台目前不向个人开发者开放网页接口，只提供官方命令行工具 `ncm-cli`。所以这里用一个只在本机运行的小服务，把网页上的操作转给 `ncm-cli`，声音由它调用 mpv 播放。

它要直接在电脑上运行，不能放进 Docker，因为容器放不出声音。

## 第一次使用

1. 安装 [Node.js](https://nodejs.org/) 20 或更新版本。
2. 安装播放器 mpv。装好后重新打开终端，执行 `mpv --version` 能看到版本号就可以了。
   - Windows：在普通权限的 PowerShell 里执行 `winget install --id mpv-player.mpv-CI.MSVC -e`。管理员窗口会被拒绝，这时从 [mpv 官方发布页](https://github.com/mpv-player/mpv/releases) 下载 `x86_64-pc-windows-msvc` 压缩包，解压后把文件夹加入 PATH。
   - macOS：执行 `brew install mpv`。
3. 安装官方工具：`npm install -g @music163/ncm-cli`
4. 执行 `ncm-cli configure`，填写开放平台“应用管理”里的 App ID 和 Private Key。它们只保存在你的电脑上，不要发给别人，也不要写进项目。
5. 执行 `ncm-cli login`，用手机上的网易云音乐扫码。

## 每次使用

在项目文件夹里执行，并保持这个窗口打开：

```bash
node tools/music-bridge/server.mjs
```

然后打开 CourseMate，点“歌单”，再点“连接网易云音乐”。

## 限制

- 有些歌因为版权不能播放，会员也一样。能播放的歌排在前面。每天的调用次数以开放平台的应用详情为准。
- 声音不经过网页，所以播放网易云时背景按固定的节奏起伏，不跟鼓点。播放示例旋律和自己的文件时会跟着声音变化。
- 目前支持搜索和每日推荐，还不能读取你收藏的歌单。

## 安全

服务只监听 `127.0.0.1`，只接受来自 `http://localhost:3000` 和 `http://127.0.0.1:3000` 的网页请求。换了网页地址时，用环境变量 `MUSIC_BRIDGE_ORIGINS` 设置，多个地址用逗号隔开。

测试：在这个文件夹里执行 `node --test`。
