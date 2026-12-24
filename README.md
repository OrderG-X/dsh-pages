<div align="center">

![dsh-pages — 模型把回答做成一页，直接嵌在对话里能点能用](assets/hero.svg)

<p>
  <a href="https://github.com/OrderG-X/dsh-pages/releases"><img src="https://img.shields.io/github/v/release/OrderG-X/dsh-pages?label=release&color=4D6BFE" alt="release" /></a>
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT" />
  <a href="https://github.com/awesome-dsh-plugin/awesome-dsh-plugin"><img src="https://img.shields.io/badge/DSH-plugin-4D6BFE" alt="DSH plugin" /></a>
</p>

<p>
  <a href="README.md"><b>简体中文</b></a> ·
  <a href="README.en.md">English</a>
</p>

</div>

![提问 → 模型写页面 → 页面嵌在回复下面能点 → 右侧打开整页 → 两边勾选实时同步 → 跟着换浅色](assets/demo.gif)

让 DSH（DeepSeek Harness）的模型把回答做成一页网页：对比、清单、图表、计算器、测验……页面**直接嵌在回复下面**，能点能用，深浅色跟着 DSH 走，填过的东西重开还在。改一次存一版，旧版留着能翻；右侧栏看整页，一键导出 PNG / PDF / HTML。页面里的按钮还能把这一下回传给 AI（测验、清单、对比模板自带，手写页加个 `data-dsh-action` 就行），装了设计台的话右侧栏多一个「用设计台精修」，整页交给 [dsh-design-studio](https://github.com/OrderG-X/dsh-design-studio) 接着改。

常见的报告、对比、清单、数据看板、时间线、学习卡片、测验、流程图、思维导图、技术路线有**现成模板**：模型只写内容，插件负责排版和交互，出得快、省 token、不会写坏；模板放不下的才让模型写整页网页。

> **一句话**：DeepSeek Harness（DSH）插件，模型用 `show_page` 把回答做成一页，直接显示在对话里、能交互；10 种常用模板只写内容就行，跟随深浅色、有版本、存好自动体检、能导出；页面里的按钮能回传给 AI，整页还能交给设计台精修。
>
> **什么时候用**：「做成一页给我看」「做个房贷计算器」「三款手机对比一下」——看一页比读一段字清楚的时候。
>
> **安装**：DSH「插件」页 →「添加插件」，填 `@orderg-x/dsh-pages`（npm 包，连不上 npm 会自动换国内镜像），重启 DSH。保留原 DSH 0.1 / 0.2 / 0.3 版本范围，按 DSH 自身的版本检查规则加入整个 0.4.x（含预发布版）；不放行 0.5（含预发布版）。已在 DSH 0.3.0-rc.4、rc.5、0.4.0-alpha.1 的 macOS / Windows / Linux 网页版实测页面生成、侧栏、版本切换、两窗保存同步及 HTML / PNG 导出。其他允许安装的新版本仍需日常回归验证。DSH 版本检查包含预发布版，普通 npm peer 解析对后续补丁的预发布版（如 0.4.1-alpha.1）可能不同。
>
> **English:** a DeepSeek Harness (DSH) plugin. The model calls `show_page` to turn an answer into a web page that lives right in the chat — either by filling one of 10 built-in templates (report, compare, checklist, dashboard, timeline, flashcards, quiz, flow, mind map, roadmap: the model writes only the content) or by writing a full page, which picks up the same design automatically. Pages are interactive, following DSH's light/dark theme, versioned (edit → v2, flip back anytime), checked automatically in a headless browser after saving, opened full-size in the right sidebar, and exported to PNG / PDF / HTML. Buttons on a page can hand the action back to the AI, and the sidebar can hand the whole page to Design Studio. Install: on the DSH Plugins page, click Add plugin and enter `@orderg-x/dsh-pages`, then restart DSH.

## 安装

在 DSH「插件」页点「添加插件」，填包名：

```
@orderg-x/dsh-pages
```

这是 npm 包：按包名装时，DSH 连不上 npm 官方源会自动改用国内镜像（npmmirror），不经过 GitHub。也可以填发布包地址 `https://github.com/OrderG-X/dsh-pages/releases/latest/download/dsh-pages.tgz`，那样要能连上 GitHub。

装完**重启 DSH**（客户端代码在 DSH 启动时打包，不重启看不到页面）。DSH「插件」页里显示为「页面」。

**更新**：DSH 0.2.2 起，在「插件」页点开它，点「更新到 …」；更老的 DSH 先卸载，再按上面添加一次。新版发布后大约一天才装得到（DSH 装插件用的 pnpm 默认不装刚发布的版本）；急的话卸载后填发布包地址，不过这样装的以后不能点更新。

开发时可以直接链到本地目录：在「添加插件」里填本仓库的绝对路径，装上的是 `link:`，改了代码同样要重启。

## 用起来是什么样

1. **写的时候**：工具组里先出一张骨架卡片，「正在写页面… 已写 12 KB」。
2. **写好了**：页面直接嵌在回复下面，一出来就是内容的高度（体检时量好了，不跳）；太高先收起，点「展开」看全。长报告类模型可以选只放一张缩略图卡片。
3. **右侧栏**：点「在右侧打开」看整页；顶上能翻版本（‹ v2 / 3 ›）、导出、刷新；装了设计台时多一个「用设计台精修」；「‹ 全部页面」是做过的所有页面（带缩略图）。右侧栏「+」里也有「我的页面」入口。
4. **再改**：说「把标题改大一点」，模型带上 `page_id` 再调一次，存成 v2。对话里旧回合还是 v1，新回合是 v2。
5. **我的页面**：页面多了能搜标题；不要的点「×」再点「确定删除？」，整页挪进回收站（`~/.dsh/dsh-pages/trash/`，挪回 `pages/` 就回来了）。
6. **手机上**（配合 [dsh-mobile](https://github.com/OrderG-X/dsh-mobile)）：页面照样嵌在对话里，标题栏按钮自动变短；「在右侧打开」铺满整屏。

## 模板

![八种模板：报告、对比、清单、数据看板、时间线、学习卡片、测验、流程图](assets/templates.jpg)

![思维导图和两种技术路线：申报书式分层、按时间的泳道](assets/diagrams.jpg)

模型传 `template` 和 `data`（只写内容），插件排成一页：配色、深浅色、手机排版、交互和保存都是现成的。比让模型从头写整页网页快得多，也不会写坏；`data` 写得不对，工具会说清楚哪里不对，模型照着改。

这些模板用同一套设计：标题上方一条蓝色短线加类别小字；大数字当主角；只用一个强调色（DeepSeek 蓝），绿、红、琥珀只表示好、不好、要留意；面板是白底加细线，列表靠细线分隔。图表配色按色盲也分得清的顺序取。

模板放不下、模型自己写整页 HTML 的（计算器、小游戏、特别的版式），存的时候也塞进这套设计：标题、正文、表格、按钮、输入框不写样式就是这个样子，还有现成的颜色变量和页头、面板、大数字、输入框、开关这些类可用（工具说明里列给模型了）。这份样式放在 CSS 的 `@layer` 里，页面自己写的样式总能盖过它，不会把页面改坏。

| 模板 | 适合 | 页面里能做什么 |
| --- | --- | --- |
| `report` 报告 | 复盘、调研、总结 | 摘要、指标卡、分节（文字 / 列表 / 表格 / 提示框）、来源 |
| `compare` 对比 | 选手机、选方案 | 卡片 / 表格切换，「只看不同」，数越大（或越小）越好的自动标出最好的，推荐项高亮 |
| `checklist` 清单 / 计划 | 待办、出行、搬家 | 勾选自动保存，进度条，「只看没做的」，重置 |
| `dashboard` 数据看板 | 周报、销量、流量 | 指标卡带涨跌，柱状图 / 折线图 / 环形图（自己画，不靠外部库），鼠标移上去看数 |
| `timeline` 时间线 | 计划、历史、进度 | 已完成 / 进行中 / 没开始 |
| `flashcards` 学习卡片 | 背单词、记概念 | 点卡片翻面，「记住了」计数，只看没记住的，打乱 |
| `quiz` 测验 | 自测、出题 | 点了就判对错、给解释、算分，重做 |
| `flow` 流程图 | 审批、操作步骤 | 自动分层排版，判断分叉、跨层和往回的连线自动绕开 |
| `mindmap` 思维导图 | 梳理思路、读书笔记、知识结构 | 中心在中间、分支左右展开，放不下就只往右、手机上改竖排；点节点折叠（记住），全部展开 / 收起；也能直接给 Markdown 大纲 |
| `roadmap` 技术路线 | 申报书 / 论文 / 开题的技术路线，产品 / 项目路线图 | 两种样式：自上而下分阶段（左边阶段名、虚线框分组、层间箭头或逐条连线）；按时间的泳道（叠在一起的自动分行、里程碑、标出「现在」，时间段多了横着滑） |

文字里能用 `**加粗**`、`` `代码` ``、`[链接](https://…)`；页面上的按钮文字跟着内容的语言走（中文 / 英文）。

## 深浅色

- 卡片、右侧栏用 DSH 自己的设计变量，跟着 DSH 走。
- 页面里也跟着换，**不重载**（填了的表单、拖过的滑块都还在）：页面送出去时塞一小段脚本，在 `<html>` 上设 `data-theme="light|dark"`、`data-bs-theme`、`.dark` 和 `color-scheme`，自己写的变量、Tailwind、DaisyUI、Bootstrap 都认。
- 页面里写的 `@media (prefers-color-scheme: dark)` 也改成听 DSH 的（DSH 选了深色、系统是浅色时照样变深）。
- 模型自己写的页面带着上面那套设计的深浅色变量（`--bg` `--surface` `--fg` `--muted` `--line` `--accent` 等），用了就自动跟着切。

## 页面能存东西

沙箱里本来一碰 `localStorage` / `sessionStorage` / cookie / IndexedDB 就报错，页面整个挂掉。插件换成了能用的：

- `localStorage` 按页面存进 DSH：待办勾了几项、计算器填的数，重开 DSH、模型改出新版本都还在。每页最多存 25 万字左右。
- 对话里和右侧栏同时开着同一页：页面听 `storage` 事件的，一边改了另一边马上跟上；不听的，鼠标移回另一边时整页重载成新的（旧的那份不会把刚改的盖掉）。
- `sessionStorage` 只在这次打开里有；cookie 读出来是空的；IndexedDB 当没有。

## 页面里的操作回传给 AI

页面里的按钮不只是页面自己变一下，点的那一下还能交给 AI：

- 测验、清单、对比这几个模板自带按钮（比如答完点一下让 AI 讲讲错题），点了就在**当前会话**里带上来源标记发一条消息给模型，模型接着改这一页。
- 模型自己写的页面：给按钮加 `data-dsh-action="要发给 AI 的那句话"`，给表单加 `<form data-dsh-action="说明">`（提交时自动汇总表单项），或在真实点击事件里调 `window.dshSend('要发给 AI 的那句话')`。
- 安全防线：页面内点击后会在 DSH 父界面弹出确认条展示待发送原文，必须由用户在 DSH 界面点「确认发给 AI」才会真正发送，彻底阻断任何恶意页面脚本绕过点击自动给 AI 发指令；同时叠加来源前缀、600ms 节流、4000 字截断与一次性握手口令防刷屏。
- 发了会提示「已发给 AI」；没发出去（找不到当前会话等）也会说清楚是哪一步没成，不会闷着不吭声。

对话里嵌着的页面和右侧栏的整页都能回传。DSH 0.2.2 / 0.2.3 都有这套接口。

## 用设计台精修

右侧栏看整页时，如果这台电脑装了并启用了 [dsh-design-studio](https://github.com/OrderG-X/dsh-design-studio)，工具栏会多出「用设计台精修」：

1. 取出这一页当前这一版的整页 HTML（不带嵌进去的小脚本）；
2. 存进设计台的设计目录，再让设计台打开这一屏；
3. 马上切到右侧栏的「设计台」页签，接着在那边调版式、改字、出图。

没装设计台（或没启用）时不显示这个按钮，界面照旧。交接过程有进度提示，哪一步没成都写在提示里。

## 自动体检

存好就在本机一个看不见的 Chrome / Edge 里打开（和对话里一样的沙箱），一两秒出结果，跟工具结果一起交给模型：

- 脚本报错、库从 CDN 载不进来、被沙箱拦下的请求
- 空白页
- 对话宽度（720px）和手机宽度（390px）下横向溢出，指出是哪个元素
- 深色模式下背景还是浅色
- 照对话里的做法嵌一遍，量出嵌进去的高度；用了 100vh 又加边距、越撑越长的页面会指出来

被沙箱拦下的会说清楚该怎么改（比如「页面不能联网取数据，把数据直接写进页面」），模型照着改就行。

有问题模型会改了再调一次；没问题就不用再检查。顺手截深浅两张缩略图给「我的页面」用。没装 Chrome / Edge 时跳过体检。

## 用法

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `title` | 是 | 页面标题，短一点 |
| `template` | 二选一 | 套模板：`report` / `compare` / `checklist` / `dashboard` / `timeline` / `flashcards` / `quiz` / `flow` / `mindmap` / `roadmap`，配 `data` |
| `data` | 套模板时 | 模板的内容（JSON），各模板的字段写在工具说明里，示例见 `test/fixtures/template-samples.mjs` |
| `html` | 二选一 | 不用模板时：完整、自包含的 HTML；样式脚本写在页面里，库可以从 cdn.jsdelivr.net / cdnjs.cloudflare.com / unpkg.com 引 |
| `page_id` | 否 | 改已有页面时填上次返回的 `page_id`，存成新版本 |
| `display` | 否 | `inline`（默认，嵌在对话里）或 `card`（只放缩略图卡片，点开在右侧看） |

## 安全

- **页面关在沙箱里**：回应头带 `Content-Security-Policy: sandbox allow-scripts …`，页面跑在不透明源里，碰不到 DSH 的接口和 cookie；`connect-src 'none'`，不能 fetch / XHR / WebSocket；图片、音视频只收 `data:` / `blob:`（图标可以从三个 CDN 拉），页面没法把用户填的东西拼进图片地址发出去。脚本和样式只能从三个 CDN 拉。
- **页面自己跳走**：体检时一律拦下并告诉模型；对话里的页面跳走了会被拉回原页面。不过浏览器没法在跳转发出去之前拦住它，所以别在页面里填密码一类的东西。
- **要登录态**：页面和接口都交给 DSH 自己的 `connection` 服务验登录；老版本 DSH 没有这个服务时只收本机连接，并查 Host / Sec-Fetch-Site / Origin（防 DNS 重绑定、跨站）。
- **改东西的接口**（导出、在文件夹里显示、删页面、存页面数据）只收同源发来的 JSON；「在文件夹里显示」只认这次导出过的文件。
- **导出的本地 HTML 文件**脱离 DSH 服务端的 CSP 响应头，用浏览器直接打开时按本地网页运行（能联网、能跳走），不再有上面那层沙箱——别把导出的文件当成还在沙箱里。
- **页面存的东西**只能存进它自己那一页（哪一页由外面的对话决定，页面说了不算），只收字符串、有上限；送回页面时转义过，存进去的 `</script>` 跳不出来。小脚本塞在文档最前面，注释里写的 `<head>` 骗不了它。
- **体检用的无头浏览器**没有 DSH 的 cookie：排到空位、真要开页面时才给它一个一分钟有效、只认那一页、只收本机连接的口令；载进来的不是这一页（口令过期、页面没了）就不记结果、不存缩略图。浏览器走 `--remote-debugging-pipe`（不开端口），临时用户目录用完就删。
- **存的文件**：同一页的写入排队，还有一把跨进程的锁（DSH 桌面端和命令行同时改同一页也不会丢版本）；`meta.json` 读进来先校验，版本号只认正整数，坏掉的记录不拖垮列表。页面数据存的是「改了什么」，两个窗口（比如电脑和手机）各改各的不会互相抹掉；页面关掉时马上存。

## 存在哪

`~/.dsh/dsh-pages/pages/<page_id>/`：`meta.json`（标题、各版本、体检结果）、`v1.html`（模型给的原样 HTML）、`v1.jpg` / `v1-dark.jpg`（缩略图）、`state.json`（页面自己存的 localStorage）。删掉的在 `~/.dsh/dsh-pages/trash/`。导出的文件在「下载」里。

## 架构

```
服务端  show_page ──存一版──▶ 无头 Chrome 体检（口令载入）──▶ 结果 + page_id + 地址回给模型
路由    /dsh-pages/page?id=&v=&theme=   CSP 沙箱 · 塞深浅色 / 高度小脚本（&download=1 是干净的整页）
        /dsh-pages/api/{list,meta,thumb,export,reveal,delete,state}
客户端  turnTail 槽（回复下方嵌页面 / 缩略图卡片）· toolview 槽（写的时候的骨架卡片）· 右侧栏「页面」标签
        页面里的按钮回传给 AI（dsp-action → 当前会话）· 「用设计台精修」（探测到 dsh-design-studio 才出）
```

- `lib/index.js` —— 工具、路由、把门、导出
- `lib/design.js` —— 一套设计（颜色变量、基本样子、现成的类），模板和手写页面共用
- `lib/templates.js` —— 10 个模板：内容校验、排版、页面里的交互小脚本
- `lib/store.js` —— 存页面、版本、页面数据，删页面（同一页的写入排队）
- `lib/runtime.js` —— 塞进页面的小脚本：深浅色、报高度、外部链接新窗口开、记报错、能用的 localStorage、把页面里的按钮回传出去
- `lib/check.js` —— 体检、整页截图、存 PDF
- `lib/browser.js` —— 无头 Chrome / Edge（CDP 管道，闲置自动关）
- `lib/client.js` —— 客户端（`exports.inject` 是客户端**短服务名**）
- `cordis.patch.yml` —— bundle patch

## 测试

```sh
npm test                                          # 服务端、客户端、模板、体检（有 Chrome / Edge 时用真浏览器）
node e2e/e2e-pages.mjs [--light] # 临时安装 DSH 网页版（默认 latest），用假模型和无头 Chrome 走完整流程
```

## 已验证

通过 DSH `0.2.2-rc.5` 与 `0.2.3-alpha.3` 双版本真机启动兼容检查（安装、服务端启动、无头浏览器前端无报错），并通过 100+ 项自动化单测（含无头 Chrome 真实点击回传校验、未点击自动 `postMessage` 拦截、10 个模板深浅色/720px/390px 体检、独立回环端口 PNG/PDF 导出与 2500 万像素上限、跨进程存储锁与陈旧锁清理、客户端与设计台交接契约）。早期版本也在临时 DSH 网页版跑过 35 项端到端用例。

## 反馈

遇到问题或想要新功能，[提一个 issue](https://github.com/OrderG-X/dsh-pages/issues/new/choose)。报问题时写上 DSH 版本和插件版本，修起来最快。
