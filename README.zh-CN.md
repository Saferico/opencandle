# OpenCandle

[English](README.md) · [العربية](README.ar.md) · **中文** · [Español](README.es.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Português (BR)](README.pt-BR.md)

_This translation may lag the English [README](README.md): the measurements, the changelog and the [documentation site](https://saferico.github.io/opencandle/) are maintained in English._

**自托管的 K 线图、逐根回放和模拟交易，全部在本地一个页面里：不需要账号，不需要 API 密钥，除了 Node 什么都不用装。**

[![version](https://img.shields.io/badge/version-0.7.0-2ea44f)](CHANGELOG.md)
![license](https://img.shields.io/badge/license-MIT-2ea44f)
![node](https://img.shields.io/badge/node-%E2%89%A520-339933)
![tests](https://img.shields.io/badge/tests-249%20passing-2ea44f)
![dependencies](https://img.shields.io/badge/dependencies-0-2ea44f)
![PRs](https://img.shields.io/badge/PRs-welcome-2ea44f)

![OpenCandle 正在运行：BTCUSDT 一小时图，叠加布林带、VWAP、RSI 与 MACD，画着一条趋势线和一个区间；随后启动逐根回放，在已揭示的那根 K 线上成交一笔模拟买单，模拟账户面板同步更新](docs/hero.gif)

[▶ demo.mp4](docs/demo.mp4) · 24.2 s · 1280x800 · H.264 · no audio
[⚖ 与其他方案对比](docs/COMPARISON.md)

*从运行中的应用逐帧录制，不是拼出来的：打开指标、画图、启动逐根回放、在回放中成交一笔模拟单。*

## 为什么做这个

TradingView 很好，大多数人从那里开始。但交易者每天真正在用的部分，藏在账号、付费方案和别人的服务器后面。而在买入一个小币之前你真正需要的东西——代码背后的合约——又在另一个标签页、另一个产品里。

OpenCandle 是那个留在你自己机器上的版本。一条命令启动本地服务器，浏览器用公开交易所的 K 线把图画出，合约检查和你准备交易的图表在同一个窗口里。除了取 K 线的请求本身，什么都不离开你的机器。

## 安装

```bash
npx @saferico/opencandle
```

打开 <http://localhost:8787>。一条命令，无需先装什么：Node 20 或更新，没有 `npm install` 这一步，没有任何依赖要下载。服务端只用 Node 标准库，前端是原生 ES 模块。

或者从克隆的仓库运行同一个服务端：

```bash
git clone https://github.com/Saferico/opencandle.git && cd opencandle && npm start
```

**没有 Node？** 下载 [`dist/opencandle.html`](dist/opencandle.html)（403 KB）双击打开。这一个文件就是整个应用：它从页面直接访问公开交易所接口，没有服务器、不用安装、不用账号。

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `PORT` | `8787` | 服务器监听端口 |
| `HOST` | `127.0.0.1` | 绑定地址。除非你在前面加了自己的鉴权，否则保持回环地址 |
| `OPENCANDLE_AUDIT_ENGINE` | 未设置 | 本地 [saferico-audit-mcp](https://github.com/Saferico/saferico-audit-mcp) 引擎的命令（如果你有） |

## 长什么样

| 截图 | 说明 |
| --- | --- |
| <img src="docs/chart.png" width="420" alt="带指标和画线的图表"> | **图表。** Binance 的 BTCUSDT 一小时图，价格上叠加 SMA、EMA、布林带和 VWAP，RSI 与 MACD 各自成窗，图上画着趋势线、射线、区间、测幅和水平线，一笔模拟多头在开仓价处标记，左上角是十字光标读数。这里的一切都由浏览器根据公开 K 线算出。 |
| <img src="docs/replay.png" width="420" alt="逐根回放，未来被隐藏"> | **逐根回放。** 顶部标记显示 `replay`，状态行显示 `bar 691 / 800`，最后一根已揭示 K 线右边全部隐藏。两笔模拟单在已揭示的 K 线上成交；右侧成交记录列出方向、数量、成交价、手续费和发生在第几根 K 线。 |
| <img src="docs/paper.png" width="420" alt="带持仓的模拟账户面板"> | **模拟交易。** 每个交易对一个 10,000 USDT 的虚拟账户：权益、现金、持仓、开仓均价、未实现和已实现盈亏、手续费、净盈亏。订单按最后一个可见收盘价成交，每边 0.1% 手续费。 |
| <img src="docs/security.png" width="420" alt="PEPEUSDT 的合约安全面板"> | **代币合约面板。** PEPEUSDT，结论 `Caution`，下面是十项检查（蜜罐、买卖税、所有者权限、增发权限、前十大持仓、流动性锁定、合约验证、交易对年龄、流动性），每一行都写明是哪个数据源回答的。结论也会盖在图上。 |
| <img src="docs/split.png" width="420" alt="一个屏幕四个面板"> | **四面板。** BTCUSDT 一小时、ETHUSDT 十五分钟、SOLUSDT 四小时、BTCUSDT 日线同时显示，每个面板各有自己的指标、画线、提醒和模拟账户。被选中的面板决定工具栏、下单按钮和回放作用于谁。 |
| <img src="docs/script.png" width="420" alt="在 Script 标签页写的自定义指标"> | **自定义指标。** 一段九行的脚本 `EMA spread (9-21)`，在 Script 标签页添加后画在图表下方的独立窗口里，和内置指标一模一样。 |
| <img src="docs/book.png" width="420" alt="每边十档的订单簿"> | **订单簿。** 每边十档，带数量条、最优买卖价和价差，来自与 K 线相同的公开数据源链，标签页打开时每两秒刷新一次。 |
| <img src="docs/arabic.png" width="420" alt="整个界面切换为阿拉伯语并从右到左"> | **阿拉伯语。** 一键把整个界面翻转成从右到左：布局、面板、工具栏、坐标轴标签和日期。英文和阿拉伯文都记在浏览器里。 |

## 里面有什么

| | 功能 | 细节 |
| --- | --- | --- |
| 📈 | **八种图表类型** | K 线、Heikin Ashi、OHLC 柱、Renko、点数图、线、面积、基准线，都在同一条时间轴上，画线、提醒和回放不会错位。 |
| 🧮 | **31 个指标** | 价格上的 SMA、EMA、Hull MA、布林带、Keltner、Donchian、一目均衡表、Supertrend、抛物线 SAR 和 VWAP；独立窗口里的 RSI、MACD、ATR、随机指标、ADX/DMI、CCI、Williams %R、OBV、MFI、Aroon、TRIX、终极振荡器、Chaikin 资金流、ROC 和动量。各有参数和颜色，计算不看未来。 |
| ✏️ | **十一种画线工具** | 趋势线、射线、水平线、垂直线、矩形区间、斐波那契回撤、测幅、箭头、椭圆、文字注释、手绘。按交易对和周期保存在浏览器里。 |
| ⏯️ | **K 线回放与逐笔回放** | 逐根前进、未来隐藏地走历史；或把交易所仍提供的真实成交（每次加载 8,000 笔聚合成交）一笔一笔回放，作用在正在形成的 K 线上。 |
| 💰 | **模拟交易** | 每个交易对 10,000 USDT，按最后可见收盘价市价成交，每边 0.1% 手续费，单一净持仓，无杠杆，有成交记录和需要点两次的复位。代码里没有任何能下真实订单的路径。 |
| 🛡️ | **代币合约面板** | 向 DexScreener、GoPlus 和 honeypot.is 询问代码背后的合约，用价格而不只是用代码与图表匹配。四种结论，`unknown` 永远不会被猜测填上。 |
| 🖼️ | **分享卡片** | 一键把当前图表写成 1200×630 的 PNG，结论印在上面。 |
| 📤 | **导出** | 画线导出 JSON，成交导出 CSV。 |
| 🔔 | **价格提醒** | 在当前价上方或下方设一个价位，画在图上，穿越时弹出提示和桌面通知，实时或回放中都有效。 |
| ⌨️ | **键盘优先** | 每个画线工具有一个键（`T`、`R`、`H`、`V`、`B`、`F`、`M`、`A`、`E`、`X`、`P`），`Delete` 删除，`Esc` 取消，方向键平移，滚轮缩放。 |
| 📡 | **实时更新** | 通过 Server-Sent Events：服务器持有交易所连接，把每根收盘或正在形成的 K 线转发出去，浏览器从不直接连交易所。 |
| 🗂️ | **自选与对比** | 你关心的交易对，带实时价格和 24 小时涨跌；对比叠加会把价格轴切换成百分比。 |

### 0.7.0 新功能

- **移动止损：** 模拟交易和回测都支持，按你设定的比例跟随最优价格、只进不退，并且只在 K 线收盘后才移动。
- **K 线倒计时：** 价格轴上最新价下方显示当前 K 线收盘的剩余时间。
- **Schiff 与改良 Schiff：** 音叉线的两种变体，在对象列表里切换。
- **快捷键列表：** 按 `?` 显示全部键盘快捷键，由工具定义自动生成。

### 0.6.0 新功能

- **联动窗格：** 最多 4 个不同币种或周期的窗格共享十字线时间和缩放，移动一个，其余跟到同一时间段。
- **安德鲁斯音叉线与斐波那契扩展：** 两个三点画线工具，音叉线还可以设置提醒。
- **手机布局：** 工具栏移到图表下方，窗格纵向排列，侧边面板全宽打开。
- **带令牌的局域网访问：** 用 `HOST=0.0.0.0` 启动时，服务器在返回任何内容前先要求令牌。

### 0.5.0 新功能

- **关掉标签页也能收到提醒：** 服务器每分钟检查一次，推送到 Telegram、Discord、Slack 或任意 HTTPS Webhook，免费、无需账号。
- **K 线形态与支撑阻力：** 吞没、锤子线、晨星等 17 种形态，以及由已确认的高低点自动生成的支撑和阻力位。
- **隔离运行的脚本：** 自定义指标和策略在无法访问页面、存储和网络的 Web Worker 中运行，1.5 秒后自动停止。
- **筛选器增强：** 市场宽度、最多 20 个币种的相关性热力图，以及按最新价格估值的**全部模拟账户总览**。

### 0.4.0 新功能

- **更稳健的回测：** 前推分析（在前段历史上优化，在没见过的后段上检验）、把交易重新排列 1000 次的蒙特卡洛，以及一键把同一策略跑在成交量前 30 的交易对或自选列表上。
- **画线提醒：** 价格穿过水平线、趋势线、通道或区域时提醒。
- 画线**撤销/重做**（Ctrl+Z / Ctrl+Shift+Z）和**对数坐标**。
- 整个工作区一个文件**导出/导入**，导入的脚本默认关闭。
- **更多数据源：** Bybit 和 Gate.io 加入备用链，并可**安装为应用（PWA）**。

### 0.3.0 新功能

- **策略回测：** 六个内置策略（均线交叉、RSI 均值回归、MACD 交叉、布林带回归、唐奇安突破、超级趋势），或你自己写的 `signals()` 脚本，支持手续费、滑点、仓位比例、做空、止损和止盈。收盘信号在下一根 K 线开盘成交。净收益对比买入持有、最大回撤、胜率、盈亏比、夏普比率、资金曲线、图上标出每笔交易、CSV 导出，以及两个参数的网格优化。
- **挂单：** 限价单和止损单，订单或持仓上的止损止盈，都画在图上，实时和回放中都会成交。
- **筛选器：** 成交量前 30 的交易对或你的自选列表，按 RSI、涨跌幅、量比、ATR、趋势和预设条件筛选。
- **新指标：** Stochastic RSI、枢轴点、ZigZag、VWMA、DEMA、TEMA，以及带 POC 和价值区的成交量分布。
- **新画图工具：** 平行通道，以及显示目标、止损和盈亏比的多/空仓位框。

## 实测数字

下表的每个数字都在本仓库的代码上测出，机器见表格下方。没有估计值。

| 项目 | 数字 | 测量方式 |
| --- | --- | --- |
| 服务器冷启动 | **81 毫秒**（5 次中位数） | 空进程里执行 `node server.js`，计时到 `/api/meta` 第一次返回 `200` |
| 1,000 根 K 线（HTTP） | **132 毫秒**，84.7 KB | 本机 `GET /api/candles?symbol=BTCUSDT&interval=1h&limit=1000`，5 次热请求中位数；第一次冷请求为 647 毫秒 |
| 从打开页面到图表画好 | **776 毫秒**（5 次中位数） | 无头 Chrome，从导航开始计时到顶部的数据源名称（`Binance · BTCUSDT`）出现，也就是数据已到、图已画 |
| 31 个指标跑 1,000 根 | **3.0 毫秒** | 在 Node 里对每个指标用同一批 K 线跑一遍 `computeIndicator`，20 次中位数 |
| 最慢的单个指标 | **一目均衡表 0.50 毫秒** | 同一次测量；其后是 ADX/DMI 0.46 毫秒、Keltner 0.32 毫秒 |
| 测试套件 | **249 个测试，3241 毫秒** | `npm test`，采用 Node 测试运行器自己的计时 |
| 单文件构建 | **276,828 字节** | `npm run build` 之后 `stat dist/opencandle.html` |
| 代码量 | **6,978 行 JS**、531 行 CSS、256 行 HTML、804 行测试 | `wc -l` 统计 `public/`、`lib/`、`server.js` 和 `build.mjs` |
| 运行时依赖 | **0** | `package.json` 里没有 `dependencies` 也没有 `devDependencies`，没有 `npm install` 这一步 |

机器：单核 Intel Xeon Platinum 8375C，2 GB 内存，Linux，Node 22.24.0。两个网络相关的数字取决于交易所是否应答，不取决于应用本身：换一个网络就会不同，在美国网络上 Binance 返回 `451`，数据源链会退到 OKX、Kraken 或 Coinbase。

## 工作原理

下图由 `docs/gen-architecture.mjs` 从模块树生成：节点是本仓库的文件，箭头是它们之间真实存在的引用。同一张图连同每个模块的行数在 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

```mermaid
flowchart TD
  subgraph lib["lib"]
    lib_audit_mcp_js["audit-mcp.js"]
    lib_providers_js["providers.js"]
    lib_security_js["security.js"]
  end
  subgraph public["public"]
    public_app_js["app.js"]
    public_backtest_js["backtest.js"]
    public_chart_js["chart.js"]
    public_data_js["data.js"]
    public_i18n_js["i18n.js"]
    public_indicators_js["indicators.js"]
    public_paper_js["paper.js"]
    public_screener_js["screener.js"]
    public_scripts_js["scripts.js"]
    public_sw_js["sw.js"]
    public_workspace_js["workspace.js"]
  end
  subgraph root["root"]
    build_mjs["build.mjs"]
    server_js["server.js"]
  end
  lib_security_js --> lib_audit_mcp_js
  public_app_js --> public_chart_js
  public_app_js --> public_indicators_js
  public_app_js --> public_paper_js
  public_app_js --> public_scripts_js
  public_app_js --> public_data_js
  public_app_js --> public_backtest_js
  public_app_js --> public_screener_js
  public_app_js --> public_workspace_js
  public_app_js --> public_i18n_js
  public_backtest_js --> public_indicators_js
  public_backtest_js --> public_scripts_js
  public_chart_js --> public_indicators_js
  public_data_js --> lib_providers_js
  public_data_js --> lib_security_js
  public_screener_js --> public_indicators_js
  public_scripts_js --> public_indicators_js
  server_js --> lib_security_js
  server_js --> lib_providers_js
```

## 架构

一个进程，没有依赖，服务器不需要构建步骤。浏览器负责像素，服务器负责网络。

```
server.js              HTTP server, static files, candle proxy, SSE live relay
├── lib/providers.js   Binance → OKX → Kraken → Coinbase adapters, symbol search, Yahoo for stocks
├── lib/security.js    DexScreener + GoPlus + honeypot.is checks, five-minute cache, verdict
└── lib/audit-mcp.js   optional local saferico-audit-mcp engine over stdio, never downloaded

public/index.html      the whole UI
├── public/chart.js    canvas engine: candles, panes, axes, crosshair, drawings
├── public/indicators.js  31 indicators, pure functions, shared with the tests
├── public/paper.js    paper-trading ledger, no DOM, shared with the tests
├── public/scripts.js  the custom-indicator runner and its examples
├── public/data.js     one data shape over the server proxy or a direct exchange call
├── public/i18n.js     English and Arabic strings
└── public/app.js      state, data loading, tools, replay, paper trading, book, alerts, split

build.mjs              bundles the above into dist/opencandle.html for the no-Node case
test/                  node --test suites over indicators, ledger, providers, security, scripts
```

三条规则撑住这个设计：

1. **行情数据路径是服务器的职责。** 浏览器用一种形状请求 K 线，服务器决定哪家公开交易所来答。所以在一个交易所被封锁的国家它照样能用，页面也永远不需要交易所的 CORS 头。
2. **计算部分不碰 DOM。** 指标和模拟账本是普通模块，浏览器和测试跑的是同一份代码。每个指标在预热期返回 `null`，第 `i` 个值只读 `0..i`；有测试断言序列前缀产生相同的值，所以没有指标能偷偷读未来。
3. **单文件是生成的，不是维护的。** `npm run build` 把同样的源码内联进去，你下载的文件和你跑的服务不可能分叉。

## 这不是什么

一份诚实的清单，因为「TradingView 替代品」这个词比一个仓库该承担的更重。

- **合约面板只是第一遍筛查，不是审计。** 它只覆盖这三个接口覆盖的链，新鲜度等于五分钟缓存，干净的结论不是承诺。在 DexScreener 上没有交易对的代币根本无法检查。
- **只有模拟。** 没有交易所密钥，没有签名请求，没有真实订单。
- **没有账号，没有云同步。** 画线和模拟账户都在浏览器的 `localStorage` 里，清站点数据就没了。
- **最多四个面板**，面板之间没有联动十字光标，也没有同步缩放。
- **简单的订单簿，不是 DOM ladder。** 每边十档，没有热力图，没有逐笔成交带。
- **31 个指标加一个小脚本运行器，不是市场。** 没有类 Pine 语言，没有社区库。
- **逐笔回放只覆盖最近的过去。** 每次加载 8,000 笔聚合成交，按交易对是几分钟到几小时，不是几年。
- **股票和外汇走 Yahoo 的公开接口**，那是非官方接口，按 IP 限流。单文件版本只支持加密货币，因为从磁盘打开的页面不能跨域读 Yahoo。
- **除了可折叠侧栏，没有移动端布局。**

## 路线图

下面没有任何一项声称已完成。这是上面那些缺口被补上的顺序。

- [ ] 四个面板之间的联动十字光标和同步缩放
- [ ] 工具栏里的平行通道与 pitchfork
- [ ] 真正的移动端布局，而不只是可折叠侧栏
- [ ] 可以在另一台机器上重新导入的画线导出
- [ ] 更长的逐笔回放历史，来自能提供它的数据源
- [ ] 想把服务器绑到局域网地址的人可用的可选鉴权

更长的指南——快速开始、一个完整示例、常见问题和故障排查——在 [docs/GUIDE.md](docs/GUIDE.md)。

## 参与贡献

测试套件就是契约：

```bash
npm test
```

249 个测试，不用装框架，大约三秒。加一个指标就把它旁边的测试一起加上，并保持不看未来的性质。改了数据源、解析器或结论逻辑，会有测试告诉你弄坏了什么。

规矩：运行时零依赖（只用标准库），服务器不要构建步骤，一个 pull request 一个功能；如果你改动了某个数字所测的东西，就在同一个 pull request 里重新测量这个 README 里的数字。见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 社区

- **问题：** <https://github.com/Saferico/opencandle/issues> 是报 bug、提问和提需求的地方。没有 Discord、没有聊天室、没有邮件列表：这个项目不声称拥有它没有的社区。
- **安全：** 如果你找到让应用做出不该做的事的方法，开一个 issue 描述影响、不要放可用的利用代码，之后会安排私下沟通渠道。

## 许可证

MIT。见 [LICENSE](LICENSE)。版权所有 (c) 2026 SaferICO。

---

**交易任何代币之前，先看合约。** 一张干净的图对背后的代码一无所知。[SaferICO](https://saferico.com) 审查代币与协议合约中那些掏空钱包的缺陷。
