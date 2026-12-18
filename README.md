<div align="center">

# FreeTune Desktop

**你喜欢音乐，我喜欢你~**

一个只做播放与界面的桌面音乐播放器「空壳」  
音源由插件提供 · Electron · React 19 · TypeScript · Windows

[![Release](https://img.shields.io/github/v/release/oynana8023/freetune-desktop?style=flat-square&label=release)](https://github.com/oynana8023/freetune-desktop/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-2F8F7F?style=flat-square)](#下载安装)
[![Stack](https://img.shields.io/badge/Electron%2038-React%2019-TypeScript-2F8F7F?style=flat-square)](#开发)
[![Sources](https://img.shields.io/badge/音源订阅-Gitee%20仓库-2F8F7F?style=flat-square)](https://gitee.com/star_en/freetune-music-sources)

</div>

> **先说清楚：FreeTune 是一个空壳。**
> 本仓库和安装包**不内置任何音乐平台的接口、曲库或音源**。第一次打开时，它没有搜索、没有榜单、也没有歌；需要你在「插件中心」添加音源订阅（或安装单个音源插件）之后，搜索、播放、歌词、评论、MV、榜单等能力才会出现。
>
> 也诚实地说：播放、歌词、歌单、评论、MV、换肤都是音乐播放器的常规能力，我们没有把常规功能包装成“原创”。我们只是把壳做好——播放与界面留在本地，音源的选择权交回给你和插件开发者。

---

## 界面预览

*播放页 · 晨雾主题（默认浅色）：封面、逐行歌词、演职员、歌手写真与接下来播放*

![播放页 · 晨雾](docs/screenshots/04-player-light.jpg)

| | |
|:--:|:--:|
| ![发现 · 晨雾](docs/screenshots/01-discover-light.jpg) **发现 · 晨雾** | ![免费听 · 晨雾](docs/screenshots/02-free-light.jpg) **免费听 · 晨雾** |
| ![歌词页 · 晨雾](docs/screenshots/05-lyrics-light.jpg) **歌词页（沉浸歌词）· 晨雾** | ![搜索 · 多音源聚合](docs/screenshots/03-search-light.jpg) **搜索 · 多音源聚合** |
| ![发现 · 墨夜](docs/screenshots/08-discover-dark.jpg) **发现 · 墨夜** | ![免费听 · 墨夜](docs/screenshots/09-free-dark.jpg) **免费听 · 墨夜** |
| ![播放页 · 墨夜](docs/screenshots/10-player-dark.jpg) **播放页 · 墨夜** | ![歌词页 · 墨夜](docs/screenshots/11-lyrics-dark.jpg) **歌词页（沉浸歌词）· 墨夜** |
| ![发现 · 自定义背景](docs/screenshots/13-wallpaper-discover.jpg) **发现 · 自定义背景皮肤** | ![免费听 · 自定义背景](docs/screenshots/14-wallpaper-free.jpg) **免费听 · 自定义背景皮肤** |
| ![播放页 · 自定义背景](docs/screenshots/15-wallpaper-player.jpg) **播放页 · 自定义背景皮肤** | ![歌词页 · 自定义背景](docs/screenshots/16-wallpaper-lyrics.jpg) **歌词页 · 自定义背景皮肤** |
| ![外观 · 晨雾](docs/screenshots/06-appearance-light.jpg) **外观 · 主题配色与自定义皮肤** | ![外观 · 背景皮肤](docs/screenshots/12-wallpaper-appearance.jpg) **外观 · 背景图自动取色与调节** |

*插件中心 · 4 个音源已就绪（订阅清单 v1.9.6）*

![插件中心](docs/screenshots/07-plugins-light.jpg)

> 预览图使用干净的演示配置截取，无个人数据；播放的是免费可播曲目《海屿你》。界面中的榜单、歌单、搜索结果是已安装音源插件通过公开接口返回的实时内容。

---

## 空壳与音源的分工

| 空壳负责（本仓库） | 音源插件负责（订阅仓库） |
|---|---|
| 播放器内核、播放队列、本地音乐库与本地歌词 | 搜索歌曲 / 专辑 / 歌手 / 歌单 / MV |
| 播放舞台、沉浸歌词、歌词抽屉、桌面歌词 | 获取可播放地址与音质档位 |
| 搜索页、免费听、发现页等界面与交互 | 歌词与翻译、评论、歌手写真、榜单、歌单、专辑详情 |
| 主题皮肤、背景图、字体与外观偏好 | 扫码 / Cookie 登录与账号真实权益 |
| 插件运行时、插件中心、订阅与更新 | 分享链接 / 歌单 / 专辑链接导入 |

插件声明了哪些能力，界面才显示对应入口；没声明的能力直接隐藏，不占位、不报错。

---

## 功能一览

### 音源插件

- 支持**订阅仓库**（协议 v2 / schema 2，自动生成 `sha256` 清单）、**单文件插件**与本地插件安装；插件中心可启用 / 停用、检查更新、查看详情与卸载。
- **多音源聚合搜索**：默认同时搜索已安装的全部音源，按「歌名 + 歌手」去重并标注来源与 VIP 标记，支持「仅看免费可播」；部分音源失败时会提示并可重试，也可切换单个音源查看专辑 / 歌手 / 歌单 / MV。
- **歌曲设置**集中管理：歌曲换源、音质档位、歌词源、歌手写真源、歌词偏移 / 字号 / 颜色 / 译文，播放页与迷你播放栏一致。
- 付费 / VIP / 数字专辑等受限曲目会明确提示原因并可一键换源，不做任何破解或权限绕过；音质“拿哪档回哪档”，按服务端实际返回如实标注。

### 播放与音乐库

- 常规播放控制：播放 / 暂停、上下一首、快进快退、随机、循环、音量；播放队列支持移除、下一首播放与拖拽排序；进度续播、睡眠定时（含播完当前这首）、听歌统计。
- 全局快捷键与舞台键盘快捷键（Space 播放暂停、方向键快进快退 / 切歌 / 音量、M 静音、L 歌词抽屉、Q 队列等；全局快捷键 Ctrl+Alt+Space 播放 / 暂停、Ctrl+Alt+M 显示主窗口），设置页有速查表。
- 托盘与系统媒体会话同步当前曲目与播放状态；全局快捷键可在后台控制播放。
- **本地音乐**：选择文件夹递归扫描 MP3 / WAV / FLAC / MP4 等，读取标题、歌手、专辑、时长与内嵌封面；自动读取同目录同名 `.lrc` 与 `cover.jpg` 等封面；歌单支持 M3U / JSON 导入导出。

### 舞台、歌词与外观

- **播放舞台**：封面雾面背景、逐行歌词、演职员信息、歌手写真、接下来播放与「评论 / MV / 桌面歌词 / 沉浸歌词 / 歌曲设置」工具条（静置 3 秒自动淡出）。
- **沉浸歌词页**与**歌词抽屉**；**桌面歌词**悬浮窗：置顶、锁定穿透、字号 / 透明度 / 对齐 / 粗细 / 译文 / 偏移可调。
- **两套原生主题**：「晨雾」浅色（中性面 + 单一强调色 `#2F8F7F`）与「墨夜」深色；支持自定义皮肤、从图片生成「自定义皮肤 / 全局背景」（自动取色、透明度与朦胧度可调），皮肤可导出 / 导入 `.skin`。
- 界面字体与歌词字体、界面缩放、动效偏好、显示译文等均可在外观页设置；弹层具备键盘焦点圈定与 Esc 关闭。

### 本地优先与隐私

- 设置、音乐库、歌单、历史与登录凭据只保存在本机数据目录，不上传、不收集、不做统计上报。安装版默认使用程序旁的 `FreeTuneData/`，开发态可用环境变量 `FREETUNE_DATA_DIR` 指定目录。
- 登录凭据（Cookie / token）由你本人在插件登录流程中产生，只发给对应的音乐平台源站；凭据落盘经系统加密存储（safeStorage），日志与诊断统一脱敏输出。
- 订阅地址仅允许 HTTPS（本机回环地址除外），每个插件文件必须提供并校验 `sha256`；插件在独立宿主进程中以 vm 沙箱 + Node 权限模型运行，仅可读取应用目录，禁止写文件、拉起子进程或读取用户数据。
- 覆盖安装（不先卸载）会保留已有设置、主题、登录与已装插件；升级不会清空 `FreeTuneData/`。

---

## 下载安装

到 [Releases](https://github.com/oynana8023/freetune-desktop/releases/latest) 下载最新版本（Windows 10 / 11 x64）：

| 文件 | 说明 |
|---|---|
| `FreeTune-<版本>-setup.exe` | 安装版（NSIS 向导），推荐；覆盖安装保留原有数据 |
| `FreeTune-<版本>-portable.exe` | 便携版，单文件运行 |
| `FreeTune-<版本>-win.zip` | 免安装压缩包，解压后运行 `FreeTune.exe` |

> 安装包目前未做代码签名，Windows SmartScreen 可能提示“已保护你的电脑”，点「更多信息 → 仍要运行」即可。  
> 如果「检查更新」因网络无法直连 GitHub 下载域名而超时，可直接到 Releases 手动下载新安装包覆盖安装，`FreeTuneData/` 中的设置与登录会保留。

当前版本：**v0.4.15**（变更见 [CHANGELOG.md](CHANGELOG.md)）。

---

## 快速开始：先把音源装上

1. 打开 FreeTune，进入左侧 **插件中心**。
2. 点击「一键使用推荐订阅」，或在「添加订阅」中填入本项目的配套音源订阅仓库：

   ```
   https://gitee.com/star_en/freetune-music-sources
   ```

3. 清单解析完成后安装 / 启用需要的音源。仓库当前维护 4 个真实音源：酷狗概念版、酷狗、网易云、QQ 音乐（能力与版本见音源仓库 README）。
4. 回到「发现」「免费听」「搜索」即可使用；需要登录才能使用的能力（如概念版评论 / 部分音质），在插件中心对应音源卡片里按提示登录。
5. 音源仓库更新后在插件中心点「检查更新」重新导入即可，无需更新桌面端。

也支持**从链接安装**单个 `.js` 插件（粘贴 `plugins/xxx.js` 的 raw 直链）。

> 「免费听」页优先列出插件标注为免费可播的曲目，实际可播仍以各音乐平台当时的权限为准；遇到受限曲目会提示换一首或换源。发现页推荐、榜单与封面均来自第三方平台公开接口，可能随源站调整而波动。

---

## 为 FreeTune 做音源

音源不写死在 App 里：任何人只要按协议写一个 CommonJS 单文件插件，导出 `platform`、`version`、`name` 与 `search`、`getMediaSource`、`getLyric`、`getMusicComments`、`getMusicMVs` / `getVideoUrl`、`getTopLists` / `getTopListDetail` 等方法，就可以在 FreeTune 中安装和使用。桌面端运行时内置 `axios`、`crypto-js`、`big-integer`、`qs`（移动端沙箱白名单另含更多模块）。

- 开发教程与接口清单：[音源插件开发指南](https://gitee.com/star_en/freetune-music-sources/blob/master/docs/音源插件开发指南.md)
- 接入约定与字段铁律：[CONTRIBUTING.md](https://gitee.com/star_en/freetune-music-sources/blob/master/CONTRIBUTING.md)
- 发布与本地校验：在音源仓库运行 `npm run check`（静态校验）、`npm run build`（重建 `manifest.json` 的 `sha256` / `size` / `version`）。

**合规红线**：只接公开或官方免费接口；不破解 VIP / 付费 / 版权保护；不伪造凭据；不收集用户数据；登录凭据只发源站。

---

## 配套项目

| 项目 | 说明 |
|---|---|
| [FreeTune 音源订阅仓库](https://gitee.com/star_en/freetune-music-sources)（Gitee） | 本桌面端与移动端共用的音源插件仓库：4 个真实音源、订阅清单、校验与构建工具、外接音源开发指南 |
| [FreeTune-pro](https://github.com/oynana8023/FreeTune-pro)（GitHub） | 移动端兄弟项目：Android 本地音乐播放器（React Native 新架构），音源订阅在同仓库 `sources` 分支，与桌面端使用同一套音源插件 |

---

## 开发

要求 Node.js 20+。音频、封面与 MV 走主进程本地代理 / 缓存协议（`ft-media` / `ft-cover`），支持 http 与 https 音源。

```bash
npm install
npm run dev        # electron-vite 开发模式
npm run build      # 构建应用
npm run typecheck  # TypeScript 类型检查
npm test           # @freetune/hub 单测
npm run lint       # ESLint
npm run e2e        # Playwright 桌面端端到端测试
```

Windows 安装包由 [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml) 构建并上传到 Releases。

```text
apps/desktop/          Electron 应用（main / preload / renderer，含 e2e、图标与 NSIS 安装脚本）
packages/hub/          @freetune/hub 共享契约核心（错误码 / 身份 / 能力 / 合并 / 取流决策）
docs/screenshots/      本文档使用的界面截图
```

### 设计原则

- **默认主题「晨雾」**：干净清爽治愈，浅色中性面 + 单一强调色 `#2F8F7F`；「墨夜」提供深色对应。
- **去 AI 感红线**：无渐变文字、无彩光、无 emoji 图标、无粒子；4px 网格；强调色每屏不超过 3 处。
- **本地优先**：数据与凭据只留本机；覆盖安装保留 `FreeTuneData/`。
- **合约优先**：错误分类优先按 `error.code` / `error.type`，文案匹配只作无 code 老插件的兜底。
- **能力驱动 UI**：插件声明什么才显示什么，缺失能力不占位。
- **天气**：Open-Meteo 免 key；首次启动询问定位授权，拒绝后默认城市为重庆，可在设置中手动修改城市。

---

## 合规与免责声明

- 本仓库提供的只是播放器空壳与界面，**不包含、不托管、不分发任何音频、封面、歌词或 MV 内容**。
- 所有音乐数据均来自已安装的音源插件及其访问的第三方平台公开接口，版权归各音乐平台与原作者所有。
- 只接公开 / 官方免费音质接口；付费 / VIP / 数字专辑统一报错提示，不做破解、不绕过版权保护或风控；音质档位按服务端实际返回如实标注。
- 登录凭据由用户本人账号登录产生，只发送给对应源站，只保存在本机；不收集、不上传任何用户行为数据。
- 第三方接口可能随时变更、限流或失效，相关能力以实际可用为准；本项目仅供个人学习与自有账号使用，使用产生的任何后果由使用者自行承担，与作者无关。

**许可证**：MIT（见 `package.json`）。
