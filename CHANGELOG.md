# 更新日志 / Changelog

本文件汇总 `dsh-pages` 历次正式发布记录，完整安装包与附件见 [GitHub Releases](https://github.com/OrderG-X/dsh-pages/releases)。

## [v0.4.7](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.4.7) — 兼容 DSH 0.4.1 预览版的程序化工具调用（2026-12-29）

- 修复 DSH 0.4.1-alpha.1 通过程序化工具调用创建页面成功、却不在聊天中显示的问题；保留原有直接工具调用及版本去重逻辑。
- 保留 DSH 0.4.x 兼容范围。在官方 DSH 0.4.0-rc.2 和 0.4.1-alpha.1 网页版中，macOS、Windows 两个平台均通过页面生成、内嵌显示、版本保存、重新加载、侧栏同步以及 HTML / PNG 导出测试。

Fixes page rendering in chat when DSH 0.4.1-alpha.1 creates pages through programmatic tool calls. Preserves direct tool calls and the existing compatibility range. Verified generation, inline rendering, saved state, reload, sidebar synchronization and HTML/PNG export on the exact DSH 0.4.0-rc.2 and 0.4.1-alpha.1 Web profiles on macOS and Windows.

## [v0.4.6](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.4.6) — DSH 0.4.x 兼容范围（2026-12-24）

- 保留原有 DSH 0.1、0.2、0.3 版本范围；允许 DSH `>=0.4.0-0 <0.5.0-0`。DSH 自身使用包含预发布版的版本匹配规则，因此 0.4.x 的预发布版和正式版均可通过其版本检查，0.5（含预发布版）不放行。普通 npm peer 解析不一定接受后续补丁的预发布版。
- macOS、Windows 和 Linux 已实测官方 DSH `0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-alpha.1` 网页版页面生成、右侧栏、版本切换、双窗同步及 HTML / PNG 导出。其他尚未发布的 0.4.x 版本允许安装不等于已经实测。
- 完善 E2E 的临时工作区、浏览器帧定位和导出内容断言；由官方 DSH 验证安装边界。

Preserves the previous compatibility ranges. With DSH’s own prerelease-inclusive version check, admits all 0.4.x stable and prerelease versions, but not 0.5 or its prereleases. Ordinary npm peer resolution may differ for prereleases of later patches. The exact 0.3.0-rc.4, rc.5 and 0.4.0-alpha.1 Web profiles have been tested on macOS, Windows and Linux; later admitted releases still require regression tests.

## [v0.4.5](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.4.5) — 支持从子路径打开 DSH（2026-12-19）

- DSH 放在带路径的反向代理后面时（比如 NAS 的 `/app/Harness/dsh/`），页面显示、列表、缩略图、导出和「用设计台精修」都能正常用。
- 直接用本机地址打开的不受影响。

When DSH sits behind a reverse proxy with a path prefix (for example `/app/Harness/dsh/` on a NAS), pages, the gallery, thumbnails, export and **Refine in Design Studio** now work. Opening DSH at the root is unchanged.

## [v0.4.4](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.4.4) — 兼容 DSH 0.3.x（2026-12-14）

- 保留 DSH 0.1 / 0.2 的兼容范围，从 0.3.0-rc.1 起接受 0.3.x，不自动放行 0.4。
- macOS 与 Windows 已验证 0.3.0-rc.1 和 rc.2 安装启动；rc.2 还通过了网页生成、编辑、保存与重开测试。
- 建议先更新 Pages，再升级 DSH。若已升级，可从插件管理器指定安装 `@orderg-x/dsh-pages@0.4.4`。

Supports DSH 0.3.x starting with 0.3.0-rc.1. Install and startup tested on rc.1 and rc.2 for macOS and Windows, with browser regression tests on rc.2.

## [v0.4.3](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.4.3) — 兼容 DSH 0.3.0-rc.1（2026-12-12）

- 保留现有 DSH 0.1 / 0.2 兼容范围，只增加实测通过的 0.3.0-rc.1。
- 在 macOS 和 Windows 上各通过 37 项浏览器端到端测试，覆盖页面生成、版本切换、勾选保存和侧栏同步。

Supports DSH 0.3.0-rc.1 without changing the existing compatibility ranges. Browser tests on macOS and Windows cover creation, versions, saved state and sidebar syncing.

## [v0.4.2](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.4.2) — 修复页面保存顺序，保护已有数据（2026-12-12）

- 旧保存请求晚到时，不再覆盖最后一次编辑；未确认的改动会保留供重试。
- 读取已有状态失败时，编辑和重置均保留原文件，不以空数据覆盖。
- 把 DSH 网页版端到端测试接入 CI，覆盖以上两种情况。

Pages preserves the latest edit when an older save arrives late, and refuses to overwrite existing state if it cannot read it. Browser end-to-end tests cover both cases.

## [v0.4.1](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.4.1) — 无头浏览器内核对齐与元信息规整（2026-12-05）

- 与 `dsh-video-preview` 统一 `lib/browser.js` 无头 Chromium CDP 管道内核，补齐请求取消、监听清理、名额释放与断管恢复保护及对应回归单测。
- 修正中英文 README 中过期的 E2E 命令示例，补齐 `package.json` 的 `author`/`homepage` 与根目录 `llms.txt`。

## [v0.4.0](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.4.0) — DSH 0.2.3 兼容、页面操作回传 AI 与设计台一键精修（2026-12-04）

- **DSH 0.2.2 / 0.2.3 双代兼容与独立回环渲染**：8 条主路由接入双代鉴权，后台体检与 PNG/PDF 导出改走独立回环端口（修复 0.2.3 下 401 假成功导出），校验 `__dspReady` 与页面版本，长图 PNG 自动降倍封顶 2,500 万像素。
- **页面操作回传 AI**：测验、清单、对比模板内置回传按钮，手写页支持 `data-dsh-action`（含 `<form>` 表单汇总）与 `window.dshSend()`；采用 DSH 父界面原文确认条 + 防顶替锁定 + 一次性握手口令与原生方法保护，彻底杜绝恶意页面自动给 AI 发指令。
- **用设计台精修**：检测到已启用 `dsh-design-studio` 时，右侧栏新增「用设计台精修」一键转交整页 HTML 并切至设计台页签（防连点、切会话保护）。
- **存储锁与稳定性加固**：`store.js` 先校验 `ID_RE` 再加锁、核对持有者释放、限时清理过期锁与死进程暂存目录；同步修复 `browser.js` 并发冷启与 CDP 帧上限。

## [v0.3.0](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.3.0) — 新模板：思维导图、技术路线（2026-11-14）

新增两个模板：思维导图、技术路线（模型只写结构，排版、连线、深浅色、手机适配都由插件做）。

- **思维导图 mindmap**：中心放中间、分支左右排、曲线连接，每个一级分支一种颜色；窄屏自动改成竖着缩进排。点节点折叠 / 展开，有「全部展开 / 收起」，折叠状态会记住。节点多时对话里先收起深层（第一屏就看得到中心），导出 PNG / PDF 是全展开的。模型也可以直接给 Markdown 大纲。
- **技术路线 roadmap**，两种样式，看数据自动选：
  - 申报书 / 论文式：左边阶段名，自上而下一层一层，同一层能用虚线框分组；不写连线就层和层之间画箭头，写了就逐条连线，遇到挡路的方框会绕开；线旁放不下的长说明自动改成图下面的脚注，线上只标号码。
  - 按时间的路线图：横轴是季度或月份，每条泳道一行，事项是横跨几格的条，三种状态颜色、里程碑、「现在」那一列；时间段多了能左右滑，泳道名固定在左边。
- 存 PDF：流程图、思维导图、技术路线的连线和打出来的排版对齐了；阴影不再在 PDF 里变成灰框。
- 存 PNG：横着能滑的内容（比如 12 个月的路线图）会撑宽全露出来，不再被裁掉。

Two new templates: **mind map** (two-sided layout with curved links, one colour per branch, collapsible nodes, outline layout on phones, large maps start collapsed in the chat but export fully expanded; Markdown outlines accepted) and **roadmap** (a top-down research-proposal style with stage labels, dashed groups and links that route around boxes, with long link labels moved to numbered footnotes when they don't fit, or a time-based swimlane roadmap with statuses, milestones and a "now" column). PDF export now lines up script-drawn connectors and drops shadows; PNG export widens to show horizontally scrolling content.

安装 / 更新：DSH 0.2.2 起在「插件」页点开它，点「更新到 …」；更老的 DSH 先卸载，再按包名添加一次（新版发布大约一天后才装得到）。包名 `@orderg-x/dsh-pages`。

## [v0.2.4](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.2.4) — 修：体检用的后台浏览器关掉时，不再在系统临时目录留空文件夹（2026-11-11）

- 以前每次闲置关浏览器都是直接强杀，系统临时目录里会多一个 `com.google.Chrome.XXXXXX` 空文件夹，越积越多。现在先让浏览器自己关，等不到再强杀（和设计工作台 0.16.1 一样）。
- 浏览器正在关的时候来了新页面，会等它关完再开一个新的，体检不会用到快断的浏览器。

The headless browser used for page checks and exports now asks Chrome to close itself before killing it, so it no longer leaves an empty `com.google.Chrome.XXXXXX` folder in the system temp directory each time it shuts down.

安装 / 更新：DSH 0.2.2 起在「插件」页点开它，点「更新到 …」；更老的 DSH 先卸载，再按包名添加一次（新版发布大约一天后才装得到）。包名 `@orderg-x/dsh-pages`。

## [v0.2.3](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.2.3) — DSH 插件页的详情能看到图了，也有英文说明了（2026-11-06）

- DSH 0.2.2 起，「插件」页点开插件能看详细介绍。以前这里一张图都不显示，现在介绍图、演示动画、八种模板图都能看到。
- 新增英文说明：英文界面看英文介绍。
- 说明里写上新版 DSH 怎么更新。
- 代码没有改动，已经装好的不用急着更新。

The plugin detail page in DSH 0.2.2+ now shows the images (hero, demo animation, the eight templates); before, none of them appeared. There is now an English README, shown when DSH is in English, and it explains updating with the Update button on DSH 0.2.2+. No code changes.

安装 / 更新：DSH 0.2.2 起在「插件」页点开它，点「更新到 …」；更老的 DSH 先卸载，再按包名添加一次（新版发布大约一天后才装得到）。包名 `@orderg-x/dsh-pages`。

## [v0.2.2](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.2.2) — npm 页带上「怎么更新」（2026-10-31）

- 说明里写上怎么更新：「插件」页卸载后再添加。DSH 用 pnpm 安装插件，而 pnpm 默认不装刚发布的版本，所以新版大约发布一天后，按包名才能装到；急的话填发布包地址。
- 代码没有改动，已经装好的不用更新。

The README now explains updating: uninstall on the Plugins page and add it again. A new version can be installed by package name about a day after release, because the pnpm that DSH uses skips brand-new versions by default. No code changes.

## [v0.2.1](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.2.1) — 安装说明更新（2026-10-31）

- 安装改成：DSH「插件」页 →「添加插件」，填 `@orderg-x/dsh-pages`。新版 DSH 的 `dsh plugin add` 要带 `--profile`，桌面版的 profile 又不让命令行装，以前 README 里的写法照着做会报错。
- 按包名装时，DSH 连不上 npm 官方源会自动改用国内镜像（npmmirror），不用连 GitHub。
- 代码没有改动，已经装好的不用更新。

Install instructions now say: DSH Plugins page → Add plugin → enter `@orderg-x/dsh-pages`. The old `dsh plugin add` line fails on current DSH (it needs `--profile`, and the desktop profile is app-managed). By package name, DSH falls back to the npmmirror mirror when npm is unreachable. No code changes.

## [v0.2.0](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.2.0) — 8 个模板，一套设计（2026-10-29）

![八种模板](https://raw.githubusercontent.com/OrderG-X/dsh-pages/main/assets/templates.jpg)

- **8 个模板**：报告、对比、清单 / 计划、数据看板、时间线、学习卡片、测验、流程图。模型只写内容（`template` + `data`），排版、深浅色、手机适配、勾选 / 答题 / 记住了这些交互和保存都是现成的，快而且不会写坏；`data` 写错了工具会说清楚哪里不对。
- **一套设计**：标题上方一条蓝色短线加类别小字，大数字当主角，只用一个强调色（DeepSeek 蓝），绿、红、琥珀只表示好、不好、要留意；面板白底细线；图表配色按色盲也分得清的顺序取。深浅色都有。
- **模型自己写的页面也用这套**：存的时候自动带上颜色变量、基本样子和现成的类（页头、面板、大数字、输入框、分段切换、开关、标签……），工具说明里列给模型。这份样式放在 CSS `@layer` 里，页面自己写的样式总能盖过它，不会把页面改坏。大数字一行放不下会自动缩小。

8 built-in templates (report, compare, checklist, dashboard, timeline, flashcards, quiz, flow): the model writes only the content and the plugin lays it out, with interactions and saving built in. All templates share one design (kicker + title, big-number strip, a single accent, hairline panels, a colorblind-safe chart palette, light and dark). Pages the model writes by hand now get the same design automatically, inside a CSS `@layer` so the page's own styles always win.

更新 / Update：`dsh plugin add @orderg-x/dsh-pages`，然后重启 DSH。

## [v0.1.1](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.1.1) — 两处同开时不丢改动（2026-10-28）

同一页同时开在对话里和右侧栏时更稳了（第二轮审查修的 6 条）：

- 重载前等这一页正在存的都存好；没存上的放回去再试，存好前不重载，不会载进来旧数据再把别处的改动盖掉。
- 页面狂发重载请求时，一次只重载一轮、两秒最多一次。
- storage 事件补上 `storageArea`（`e.storageArea === localStorage` 判断照样对），清空时发 `key` 为 null 的事件。
- 这一框旧了以后，用户的按键、点击先拦下再重载，不会出现页面处理了、却没存上的情况。
- storage 监听按真被调到算，撤掉了就不再当有人听。
- Windows 上浏览器冷启动慢：同时来的几次体检一起等它开好再计时。

Steadier two-view sync (chat + sidebar): reloads wait for pending saves and never load stale data, reload requests are throttled, StorageEvent now carries `storageArea` and a `key: null` clear event, input on a stale frame is held until it reloads, storage listeners count only when actually called, and concurrent checks wait for a cold-starting browser.

更新 / Update：`dsh plugin add @orderg-x/dsh-pages`，然后重启 DSH。

## [v0.1.0](https://github.com/OrderG-X/dsh-pages/releases/tag/v0.1.0) — 模型把回答做成一页，直接嵌在对话里能点能用（2026-10-28）

第一版。模型用 `show_page` 把回答做成一页网页：对比、清单、计算器、测验……

- 页面直接嵌在回复下面，能交互；深浅色跟着 DSH 走。
- 页面里的 localStorage 存在 DSH 里，重开、改出新版本都还在；对话里和右侧栏同时开着，两边实时同步。
- 改一次存一版，旧版能翻。
- 存好自动在本机看不见的 Chrome / Edge 里体检：脚本报错、横向溢出、深色没跟上，都交给模型改。
- 右侧栏看整页、看所有做过的页面；导出 PNG / PDF / HTML。
- 手机上（配合 dsh-mobile）照样能用。
- macOS、Windows 都测过。

First release. `show_page` turns an answer into a live web page right inside the chat: interactive, following DSH's light/dark theme, with saved state synced between the chat and the sidebar, versions, an automatic headless check, and PNG / PDF / HTML export.

安装 / Install: `dsh plugin add @orderg-x/dsh-pages`，然后重启 DSH。
