# OpenCandle

[English](README.md) · [العربية](README.ar.md) · [中文](README.zh-CN.md) · [Español](README.es.md) · **日本語** · [한국어](README.ko.md) · [Português (BR)](README.pt-BR.md)

_This translation may lag the English [README](README.md): the measurements, the changelog and the [documentation site](https://saferico.github.io/opencandle/) are maintained in English._

**セルフホストのローソク足チャート、バーリプレイ、ペーパートレードを 1 つのローカルページに。アカウントなし、API キーなし、Node 以外にインストールするものはありません。**

[![version](https://img.shields.io/badge/version-0.5.0-2ea44f)](CHANGELOG.md)
![license](https://img.shields.io/badge/license-MIT-2ea44f)
![node](https://img.shields.io/badge/node-%E2%89%A520-339933)
![tests](https://img.shields.io/badge/tests-223%20passing-2ea44f)
![dependencies](https://img.shields.io/badge/dependencies-0-2ea44f)
![PRs](https://img.shields.io/badge/PRs-welcome-2ea44f)

![OpenCandle の実行中の画面：BTCUSDT 1 時間足にボリンジャーバンド、VWAP、RSI、MACD、トレンドラインとゾーンが描かれ、バーリプレイを開始して公開されたバーでペーパー買いが約定し、ペーパー口座パネルが更新される](docs/hero.gif)

[▶ demo.mp4](docs/demo.mp4) · 24.2 s · 1280x800 · H.264 · no audio
[⚖ 代替案との比較](docs/COMPARISON.md)

*モックアップではなく、実行中のアプリから 1 フレームずつ録画しました：インジケーターを入れ、描画を置き、バーリプレイを開始し、リプレイ中にペーパー注文を約定させています。*

## なぜこれがあるのか

TradingView は優れていて、多くの人はそこで始めます。しかしトレーダーが毎日使う部分は、アカウントとプランと他人のサーバーの向こう側にあります。そして小さなトークンを買う前に必要なもの、つまりティッカーの裏のコントラクトは、別のタブ、別の製品の奥にあります。

OpenCandle は手元に残る版です。コマンド 1 つでローカルサーバーが起動し、ブラウザが公開取引所のローソク足からチャートを描き、そのトークンのコントラクト検査が、これから取引するチャートと同じウィンドウに並びます。マシンの外に出るのはローソク足のリクエストだけです。

## インストール

```bash
npx @saferico/opencandle
```

<http://localhost:8787> を開きます。コマンド 1 つで、先に何かを入れる必要はありません：Node 20 以上、`npm install` の手順なし、ダウンロードする依存なし。サーバーは Node の標準ライブラリだけを使い、フロントエンドは素の ES モジュールです。

クローンから同じサーバーを動かす場合：

```bash
git clone https://github.com/Saferico/opencandle.git && cd opencandle && npm start
```

**Node がない場合** [`dist/opencandle.html`](dist/opencandle.html)（403 KB）をダウンロードしてダブルクリックしてください。その 1 ファイルがアプリの全部です：公開取引所の API と直接話し、サーバーもインストールもアカウントも要りません。

| 変数 | 既定値 | 何をするか |
| --- | --- | --- |
| `PORT` | `8787` | サーバーが待ち受けるポート |
| `HOST` | `127.0.0.1` | バインド先。独自の認証を前に置く場合以外はループバックのままに |
| `OPENCANDLE_AUDIT_ENGINE` | 未設定 | ローカルの [saferico-audit-mcp](https://github.com/Saferico/saferico-audit-mcp) バイナリがある場合のそのコマンド |

## どんな見た目か

| スクリーンショット | 示しているもの |
| --- | --- |
| <img src="docs/chart.png" width="420" alt="オーバーレイ、インジケーター、描画のあるチャート"> | **チャート。** Binance の BTCUSDT 1 時間足に SMA、EMA、ボリンジャーバンド、VWAP を価格に重ね、RSI と MACD を別ペインに、トレンドライン、レイ、ゾーン、メジャードムーブ、水平レベルを描き、ロングのペーパーポジションを建値に印し、左上にクロスヘアの読み取りを出しています。ここにあるものはすべてブラウザで公開ローソク足から計算しています。 |
| <img src="docs/replay.png" width="420" alt="未来を隠したバーリプレイとトレードログ"> | **バーリプレイ。** ヘッダーのバッジが `replay`、状態行が `bar 691 / 800`、最後に公開された足より右はすべて隠れています。公開されたバーで 2 件のペーパー注文が約定し、右のトレードログが売買方向、数量、約定価格、手数料、そのバーを示します。 |
| <img src="docs/paper.png" width="420" alt="建玉のあるペーパー口座パネル"> | **ペーパートレード。** 銘柄ごとに仮想 10,000 USDT：純資産、現金、建玉、平均建値、含み損益と実現損益、支払った手数料、純損益。注文は最後に見えている終値で約定し、片道 0.1% の手数料がかかります。 |
| <img src="docs/security.png" width="420" alt="注意の判定を示す PEPEUSDT のトークン安全性パネル"> | **トークン安全性パネル。** PEPEUSDT、判定は `Caution`、その下に 10 項目の検査（ハニーポット、買い/売り税、所有者権限、ミント権限、上位保有者、LP ロック、コントラクト検証、ペアの経過時間、流動性）があり、各行が答えた提供元を名指しします。パネルは判定をチャート自体にも押します。 |
| <img src="docs/split.png" width="420" alt="1 画面に 4 つのペイン"> | **4 ペイン。** BTCUSDT 1 時間足、ETHUSDT 15 分足、SOLUSDT 4 時間足、BTCUSDT 日足を同時に。それぞれが自分のインジケーター、描画、アラート、ペーパー口座を持ちます。フォーカスしたペインがツールレール、注文ボタン、リプレイを動かします。 |
| <img src="docs/script.png" width="420" alt="スクリプトタブで書いたカスタムインジケーター"> | **カスタムインジケーター。** 9 行のスクリプト `EMA spread (9-21)` をスクリプトタブから追加し、組み込みと同じようにチャート下の自前ペインに描いています。 |
| <img src="docs/book.png" width="420" alt="片側 10 段の板情報"> | **板情報。** 片側 10 段、数量バー、最良買い気配と最良売り気配とスプレッド。ローソク足と同じ公開提供元の連鎖から取り、タブを開いている間は 2 秒ごとに更新します。 |
| <img src="docs/arabic.png" width="420" alt="アラビア語で右から左に反転した画面全体"> | **アラビア語。** ワンクリックで画面全体が右から左に反転します：レイアウト、パネル、ツールレール、軸ラベル、日付。英語とアラビア語はどちらもブラウザに記憶されます。 |

## 中身

| | 機能 | 詳細 |
| --- | --- | --- |
| 📈 | **8 種類のチャート** | ローソク足、平均足、OHLC バー、練行足、ポイント＆フィギュア、ライン、エリア、ベースライン。すべて同じ時間軸なので、描画もアラートもリプレイもそのまま残ります。 |
| 🧮 | **31 のインジケーター** | 価格に SMA、EMA、Hull MA、ボリンジャー、ケルトナー、ドンチャン、一目均衡表、スーパートレンド、パラボリック SAR、VWAP。別ペインに RSI、MACD、ATR、ストキャスティクス、ADX/DMI、CCI、ウィリアムズ %R、OBV、MFI、アルーン、TRIX、アルティメットオシレーター、チャイキン・マネーフロー、ROC、モメンタム。それぞれにパラメータと色があり、先読みなしで計算します。 |
| ✏️ | **11 の描画ツール** | トレンドライン、レイ、水平レベル、垂直線、矩形ゾーン、フィボナッチ・リトレースメント、メジャードムーブ、矢印、楕円、テキストメモ、フリーハンド。銘柄と時間足ごとにブラウザへ保存します。 |
| ⏯️ | **バーとティックのリプレイ** | 未来を隠して 1 本ずつ進めるか、取引所がまだ配信している実際の約定（1 回の読み込みで 8,000 件の集約取引）を 1 件ずつ、形成中の足に適用して再生します。 |
| 💰 | **ペーパートレード** | 銘柄ごとに 10,000 USDT、最後に見えている終値での成行注文、片道 0.1% の手数料、純建玉 1 つ、レバレッジなし、トレードログ、2 回確認するリセット。本物の注文を出すコード経路はありません。 |
| 🛡️ | **トークン安全性パネル** | DexScreener、GoPlus、honeypot.is にティッカーの裏のコントラクトを尋ね、ティッカーだけでなく価格でチャートに突き合わせます。判定は 4 種類で、`unknown` を推測で埋めることはありません。 |
| 🖼️ | **共有カード** | ワンクリックで、その時点のチャートを判定付きの 1200×630 PNG として書き出します。 |
| 📤 | **エクスポート** | 描画は JSON、トレードは CSV。 |
| 🔔 | **価格アラート** | 現在値の上か下のレベルをチャートに描き、超えたらトーストとデスクトップ通知。ライブでもリプレイ中でも動きます。 |
| ⌨️ | **キーボード優先** | 描画ツールごとに 1 キー（`T`、`R`、`H`、`V`、`B`、`F`、`M`、`A`、`E`、`X`、`P`）、`Delete` で削除、`Esc` で取り消し、矢印で移動、ホイールで拡大。 |
| 📡 | **ライブ更新** | Server-Sent Events：サーバーが取引所のソケットを保持し、確定した足と形成中の足を中継するので、ブラウザが取引所と直接話すことはありません。 |
| 🗂️ | **ウォッチリストと比較** | 気になる銘柄の現在値と 24 時間変化、さらに価格軸をパーセントに切り替える比較オーバーレイ。 |

### 0.5.0 の新機能

- **タブを閉じても届くアラート:** サーバーが毎分チェックし、Telegram、Discord、Slack、任意の HTTPS Webhook に送信。無料、アカウント不要。
- **ローソク足パターンと水平線:** 包み足、ハンマー、明けの明星など 17 パターンと、確定したスイングから自動で引くサポート/レジスタンス。
- **隔離されたスクリプト:** 自作の指標や戦略はページ・ストレージ・ネットワークに触れない Web Worker で動き、1.5 秒で停止。
- **スクリーナーの強化:** 市場の騰落状況と最大 20 銘柄の相関ヒートマップ、**全ペーパー口座の一覧**（現在価格で評価）。

### 0.4.0 の新機能

- **より堅牢なバックテスト:** ウォークフォワード（前半で最適化し、見ていない後半で検証）、取引を 1,000 回並べ替えるモンテカルロ、同じ戦略を取引量上位 30 ペアやウォッチリストに一括適用。
- **描画へのアラート:** 水平線、トレンドライン、チャネル、ゾーンを価格が横切ったとき。
- 描画の**元に戻す/やり直し**（Ctrl+Z / Ctrl+Shift+Z）と**対数スケール**。
- ワークスペース全体を 1 ファイルで**書き出し/読み込み**。読み込んだスクリプトは無効の状態で入ります。
- **データ元の追加:** Bybit と Gate.io をフォールバックに追加。**アプリとしてインストール（PWA）**。

### 0.3.0 の新機能

- **戦略バックテスト:** 内蔵 6 戦略（移動平均クロス、RSI 逆張り、MACD クロス、ボリンジャー逆張り、ドンチャン・ブレイクアウト、スーパートレンド）または自作の `signals()` スクリプト。手数料、スリッページ、ポジションサイズ、ショート、損切り、利確に対応。終値のシグナルは次の足の始値で約定。純利益とバイ＆ホールドの比較、最大ドローダウン、勝率、プロフィットファクター、シャープレシオ、資産曲線、チャート上の全トレード、CSV 出力、2 パラメータのグリッド最適化。
- **待機注文:** 指値・逆指値、注文または保有ポジションへの損切り・利確。チャートに表示され、ライブでもリプレイ中でも約定。
- **スクリーナー:** 取引量上位 30 ペアまたはウォッチリストを RSI、騰落率、出来高倍率、ATR、トレンドとプリセット条件で絞り込み。
- **新しい指標:** Stochastic RSI、ピボット、ZigZag、VWMA、DEMA、TEMA、POC とバリューエリア付きの価格帯別出来高。
- **新しい描画ツール:** 平行チャネル、目標・損切り・リスクリワードを示すロング/ショートのポジションボックス。

## 実測値

下のすべての数値は、このリポジトリのコード上で、表の下に書いたマシンで測ったものです。推定値はありません。

| 項目 | 数値 | 測り方 |
| --- | --- | --- |
| サーバーのコールドスタート | **81 ms**（5 回の中央値） | 空のプロセスで `node server.js` を起動し、`/api/meta` が最初に `200` を返した時点でタイマーを止めた |
| HTTP 経由の 1,000 本のローソク足 | **132 ms**、84.7 KB | ローカルホストから `GET /api/candles?symbol=BTCUSDT&interval=1h&limit=1000`、温まった状態で 5 回の中央値。最初のコールド要求は 647 ms でした |
| ページ読み込みからチャート描画まで | **776 ms**（5 回の中央値） | ヘッドレス Chrome、ナビゲーション開始からヘッダーに提供元ラベル（`Binance · BTCUSDT`）が出るまでを計測。データが届いてチャートが描かれた状態です |
| 31 のインジケーターすべて、1,000 本 | **3.0 ms** | 同じ 1,000 本に対して全インジケーターの `computeIndicator` を 1 回、20 回の中央値、Node 上 |
| 最も遅い単一インジケーター | **一目均衡表、0.50 ms** | 同じ実行。次が ADX/DMI の 0.46 ms、ケルトナーの 0.32 ms |
| テストスイート | **223 テスト、3097 ms** | `npm test`、Node テストランナー自身の計測 |
| 単一ファイルのビルド | **276,828 バイト** | `npm run build` が生成した `dist/opencandle.html` を `stat` |
| コード | **JS 6,978 行**、CSS 531 行、HTML 256 行、テスト 804 行 | `public/`、`lib/`、`server.js`、`build.mjs` に `wc -l`。テストは別に数えた |
| 実行時依存 | **0** | `package.json` に `dependencies` も `devDependencies` もありません。`npm install` の手順はありません |

マシン：Intel Xeon Platinum 8375C の 1 vCPU、メモリ 2 GB、Linux、Node 22.24.0。ネットワークに関わる 2 つの数値はアプリではなく取引所の応答に依存します。別のネットワークでは違う値になり、米国のネットワークでは Binance が `451` を返し、提供元の連鎖が OKX、Kraken、Coinbase に切り替わります。

## 仕組み

下の図は `docs/gen-architecture.mjs` がモジュールツリーから生成したものです。ノードはこのリポジトリのファイル、矢印はそれらの間に実際にある import です。モジュールごとの行数を含む同じ図は [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) にあります。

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

## アーキテクチャ

1 プロセス、依存なし、サーバーにビルド手順なし。ピクセルはブラウザが持ち、ネットワークはサーバーが持ちます。

```
server.js              HTTP サーバー、静的ファイル、ローソク足プロキシ、SSE ライブ中継
├── lib/providers.js   Binance → OKX → Kraken → Coinbase のアダプタ、銘柄検索、株は Yahoo
├── lib/security.js    DexScreener + GoPlus + honeypot.is の検査、5 分キャッシュ、判定
└── lib/audit-mcp.js   任意のローカル saferico-audit-mcp エンジンを stdio 越しに。ダウンロードはしません

public/index.html      UI の全体
├── public/chart.js    キャンバスエンジン：ローソク足、ペイン、軸、クロスヘア、描画
├── public/indicators.js  31 のインジケーター、純粋関数、テストと共有
├── public/paper.js    ペーパートレードの台帳、DOM なし、テストと共有
├── public/scripts.js  カスタムインジケーターの実行器とその例
├── public/data.js     サーバープロキシか取引所直結のどちらでも同じ形のデータ
├── public/i18n.js     英語とアラビア語の文字列
└── public/app.js      状態、データ読み込み、ツール、リプレイ、ペーパートレード、板、アラート、分割

build.mjs              上を dist/opencandle.html にまとめる（Node がない場合用）
test/                  インジケーター、台帳、提供元、安全性、スクリプトの node --test
```

設計を支える 3 つのルール：

1. **市場データの経路はサーバーの仕事。** ブラウザは 1 つの形でローソク足を求め、どの公開取引所が答えるかはサーバーが決めます。だから取引所が遮断された国でもアプリは動き、ページが取引所の CORS ヘッダーを必要とすることもありません。
2. **計算に DOM を持ち込まない。** インジケーターとペーパー台帳は素のモジュールなので、ブラウザとテストがまったく同じコードを走らせます。どのインジケーターもウォームアップ中は `null` を返し、値 `i` は `0..i` しか読まない。系列の前半から同じ値が出ることをテストが確認するので、未来を読むインジケーターは混入できません。
3. **単一ファイルは生成物で、保守対象ではない。** `npm run build` が同じソースをインライン化するので、ダウンロードするファイルと動かすサーバーがずれることはありません。

## これは何ではないか

正直な一覧です。「TradingView の代替」という言葉は 1 つのリポジトリには重すぎるからです。

- **安全性パネルは最初の一歩で、監査ではありません。** 3 つの API が扱うチェーンだけを対象にし、鮮度は 5 分のキャッシュまでです。きれいな判定は約束ではありません。DexScreener にペアがないトークンはまったく検査できません。
- **ペーパーのみ。** 取引所の鍵も、署名付きリクエストも、本物の注文もありません。
- **アカウントもクラウド同期もありません。** 描画とペーパー口座はブラウザの `localStorage` にあり、サイトデータを消せば消えます。
- **ペインは最大 4 つ**で、ペイン間のクロスヘア連動も同期ズームもありません。
- **板は基本のもので、DOM ラダーではありません。** 片側 10 段、ヒートマップなし、テープなし。
- **31 のインジケーターと小さなスクリプト実行器で、マーケットプレイスではありません。** Pine のような言語も、コミュニティのライブラリもありません。
- **ティックリプレイは最近の過去だけ。** 1 回の読み込みで 8,000 件の集約取引は、通貨ペアにより数分から数時間分で、数年分ではありません。
- **株と FX は Yahoo の公開エンドポイント経由**で、非公式で IP ごとに制限があります。単一ファイル版は暗号資産専用です。ディスクから開いたページは Yahoo をクロスオリジンで読めないからです。
- **モバイル向けレイアウトは**折りたたみサイドバー以上のものはありません。

## ロードマップ

下のどれも完了したとは主張していません。上のギャップを埋める順序です。

- [ ] 4 ペイン間のクロスヘア連動と同期ズーム
- [ ] 描画レールに平行チャネルとピッチフォーク
- [ ] 折りたたみサイドバーだけでないモバイルレイアウト
- [ ] 別のマシンで再インポートできる描画のエクスポート
- [ ] ティックリプレイ向けの、より長い集約取引履歴を配信する提供元
- [ ] サーバーを LAN アドレスに束ねたい人のための任意の認証

より詳しいガイド（クイックスタート、実例、FAQ、トラブルシューティング）は [docs/GUIDE.md](docs/GUIDE.md) にあります。

## コントリビュート

テストスイートが契約です：

```bash
npm test
```

223 テスト、導入するフレームワークなし、およそ 3 秒。インジケーターを足すなら他のテストの隣にテストを置き、先読みしない性質を保ってください。提供元、パーサー、判定に触れたら、何を壊したかを教えるテストがあります。

ハウスルール：実行時依存ゼロ（標準ライブラリのみ）、サーバーにビルド手順なし、1 機能 1 pull request、そしてこの README の数値は、その数値が測っているものを変えた同じ pull request で測り直すこと。[CONTRIBUTING.md](CONTRIBUTING.md) も参照。

## コミュニティ

- **Issues：** <https://github.com/Saferico/opencandle/issues> がバグ報告、質問、提案の場所です。Discord もチャットルームもメーリングリストもありません。このプロジェクトは持っていないコミュニティを主張しません。
- **セキュリティ：** アプリにすべきでないことをさせる方法を見つけたら、動くエクスプロイトを含めずに影響を書いた issue を開いてください。非公開の窓口を用意します。

## ライセンス

MIT。[LICENSE](LICENSE) を参照。Copyright (c) 2026 SaferICO.

---

**トークンを取引する前に、コントラクトを確認してください。** きれいなチャートはその裏のコードについて何も語りません。[SaferICO](https://saferico.com) はウォレットを空にする欠陥について、トークンとプロトコルのコントラクトをレビューします。
