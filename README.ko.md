# OpenCandle

[English](README.md) · [العربية](README.ar.md) · [中文](README.zh-CN.md) · [Español](README.es.md) · [日本語](README.ja.md) · **한국어** · [Português (BR)](README.pt-BR.md)

_This translation may lag the English [README](README.md): the measurements, the changelog and the [documentation site](https://saferico.github.io/opencandle/) are maintained in English._

**셀프 호스팅 캔들 차트, 바 리플레이, 페이퍼 트레이딩을 하나의 로컬 페이지에. 계정 없음, API 키 없음, Node 말고 설치할 것 없음.**

[![version](https://img.shields.io/badge/version-0.7.0-2ea44f)](CHANGELOG.md)
![license](https://img.shields.io/badge/license-MIT-2ea44f)
![node](https://img.shields.io/badge/node-%E2%89%A520-339933)
![tests](https://img.shields.io/badge/tests-249%20passing-2ea44f)
![dependencies](https://img.shields.io/badge/dependencies-0-2ea44f)
![PRs](https://img.shields.io/badge/PRs-welcome-2ea44f)

![OpenCandle 실행 화면: BTCUSDT 1시간 차트에 볼린저 밴드, VWAP, RSI, MACD, 추세선과 존이 그려져 있고, 바 리플레이를 시작해 공개된 봉에서 페이퍼 매수가 체결되며 페이퍼 계좌 패널이 갱신됩니다](docs/hero.gif)

[▶ demo.mp4](docs/demo.mp4) · 24.2 s · 1280x800 · H.264 · no audio
[⚖ 대안과의 비교](docs/COMPARISON.md)

*모형이 아니라 실행 중인 앱에서 프레임 단위로 녹화했습니다: 지표를 켜고, 그리기를 놓고, 바 리플레이를 시작하고, 리플레이 중에 페이퍼 주문을 체결시켰습니다.*

## 왜 이것이 있는가

TradingView는 훌륭하고 대부분 거기서 시작합니다. 하지만 트레이더가 매일 쓰는 부분은 계정과 요금제와 남의 서버 뒤에 있습니다. 그리고 작은 토큰을 사기 전에 필요한 것, 즉 티커 뒤의 컨트랙트는 다른 탭, 다른 제품 안에 있습니다.

OpenCandle은 손에 남는 버전입니다. 명령 하나로 로컬 서버가 뜨고, 브라우저가 공개 거래소의 캔들로 차트를 그리고, 그 토큰의 컨트랙트 검사가 곧 거래할 차트와 같은 창에 놓입니다. 기계 밖으로 나가는 것은 캔들 요청뿐입니다.

## 설치

```bash
npx @saferico/opencandle
```

<http://localhost:8787>을 엽니다. 명령 하나면 되고 먼저 설치할 것은 없습니다: Node 20 이상, `npm install` 단계 없음, 내려받을 의존성 없음. 서버는 Node 표준 라이브러리만 쓰고, 프런트엔드는 순수 ES 모듈입니다.

클론에서 같은 서버를 실행하려면:

```bash
git clone https://github.com/Saferico/opencandle.git && cd opencandle && npm start
```

**Node가 없다면** [`dist/opencandle.html`](dist/opencandle.html)(512 KB)을 내려받아 더블클릭하세요. 그 한 파일이 앱 전체입니다: 공개 거래소 API와 직접 통신하며 서버도 설치도 계정도 필요 없습니다.

| 변수 | 기본값 | 하는 일 |
| --- | --- | --- |
| `PORT` | `8787` | 서버가 듣는 포트 |
| `HOST` | `127.0.0.1` | 바인드 주소. 직접 인증을 앞에 두지 않는 한 루프백에 두세요 |
| `OPENCANDLE_AUDIT_ENGINE` | 미설정 | 로컬 [saferico-audit-mcp](https://github.com/Saferico/saferico-audit-mcp) 바이너리가 있을 때 그 명령 |

## 어떻게 보이는가

| 스크린샷 | 보여 주는 것 |
| --- | --- |
| <img src="docs/chart.png" width="420" alt="오버레이, 지표, 그리기가 있는 차트"> | **차트.** Binance의 BTCUSDT 1시간에 SMA, EMA, 볼린저 밴드, VWAP을 가격에 겹치고, RSI와 MACD를 별도 페인에, 추세선, 레이, 존, 메저드 무브, 수평 레벨을 그리고, 롱 페이퍼 포지션을 진입가에 표시하며, 왼쪽 위에 크로스헤어 판독값을 냅니다. 여기 있는 모든 것은 브라우저에서 공개 캔들로 계산합니다. |
| <img src="docs/replay.png" width="420" alt="미래를 가린 바 리플레이와 트레이드 로그"> | **바 리플레이.** 헤더 배지가 `replay`, 상태 줄이 `bar 691 / 800`, 마지막으로 공개된 봉 오른쪽은 모두 가려져 있습니다. 공개된 봉에서 페이퍼 주문 두 건이 체결됐고, 오른쪽 트레이드 로그가 방향, 수량, 체결가, 수수료, 그 봉을 보여 줍니다. |
| <img src="docs/paper.png" width="420" alt="보유 포지션이 있는 페이퍼 계좌 패널"> | **페이퍼 트레이딩.** 심볼마다 가상 10,000 USDT: 순자산, 현금, 보유 포지션, 평균 진입가, 미실현·실현 손익, 낸 수수료, 순손익. 주문은 마지막으로 보이는 종가에 체결되고 편도 0.1% 수수료가 붙습니다. |
| <img src="docs/security.png" width="420" alt="주의 판정을 보여 주는 PEPEUSDT 토큰 안전성 패널"> | **토큰 안전성 패널.** PEPEUSDT, 판정 `Caution`, 그 아래 10개 검사(허니팟, 매수·매도 세금, 소유자 권한, 민트 권한, 상위 보유자, LP 락, 컨트랙트 검증, 페어 경과 시간, 유동성)가 있고 각 행이 응답한 출처를 밝힙니다. 패널은 판정을 차트 자체에도 찍습니다. |
| <img src="docs/split.png" width="420" alt="한 화면에 네 개의 페인"> | **네 페인.** BTCUSDT 1시간, ETHUSDT 15분, SOLUSDT 4시간, BTCUSDT 일봉을 동시에. 각자 지표, 그리기, 알림, 페이퍼 계좌를 가집니다. 포커스된 페인이 도구 레일, 주문 버튼, 리플레이를 움직입니다. |
| <img src="docs/script.png" width="420" alt="스크립트 탭에서 쓴 사용자 지표"> | **사용자 지표.** 아홉 줄 스크립트 `EMA spread (9-21)`을 스크립트 탭에서 추가해, 내장 지표와 똑같이 차트 아래 자기 페인에 그립니다. |
| <img src="docs/book.png" width="420" alt="한쪽 열 단계의 호가창"> | **호가창.** 한쪽 10단, 수량 막대, 최우선 매수·매도 호가와 스프레드. 캔들과 같은 공개 제공자 체인에서 받아, 탭이 열려 있는 동안 2초마다 갱신합니다. |
| <img src="docs/arabic.png" width="420" alt="아랍어로 오른쪽에서 왼쪽으로 뒤집힌 전체 화면"> | **아랍어.** 클릭 한 번에 화면 전체가 오른쪽에서 왼쪽으로 뒤집힙니다: 레이아웃, 패널, 도구 레일, 축 레이블, 날짜. 영어와 아랍어 모두 브라우저에 기억됩니다. |

## 무엇이 들어 있나

| | 기능 | 세부 |
| --- | --- | --- |
| 📈 | **여덟 가지 차트** | 캔들, 하이킨 아시, OHLC 바, 렌코, 포인트 앤 피겨, 라인, 영역, 베이스라인. 모두 같은 시간축이라 그리기, 알림, 리플레이가 그대로 남습니다. |
| 🧮 | **31개 지표** | 가격에 SMA, EMA, Hull MA, 볼린저, 켈트너, 돈치안, 일목균형표, 슈퍼트렌드, 파라볼릭 SAR, VWAP. 별도 페인에 RSI, MACD, ATR, 스토캐스틱, ADX/DMI, CCI, 윌리엄스 %R, OBV, MFI, 아룬, TRIX, 얼티미트 오실레이터, 채이킨 머니 플로, ROC, 모멘텀. 각자 파라미터와 색을 가지며 미래를 보지 않고 계산합니다. |
| ✏️ | **열한 가지 그리기 도구** | 추세선, 레이, 수평 레벨, 수직선, 사각 존, 피보나치 되돌림, 메저드 무브, 화살표, 타원, 텍스트 메모, 자유곡선. 심볼과 시간대별로 브라우저에 저장합니다. |
| ⏯️ | **바와 틱 리플레이** | 미래를 가린 채 한 봉씩 넘기거나, 거래소가 아직 제공하는 실제 체결(한 번에 8,000건 집계 거래)을 하나씩 형성 중인 봉에 적용해 재생합니다. |
| 💰 | **페이퍼 트레이딩** | 심볼마다 10,000 USDT, 마지막으로 보이는 종가의 시장가, 편도 0.1% 수수료, 순포지션 하나, 레버리지 없음, 트레이드 로그, 두 번 확인하는 리셋. 실제 주문을 낼 코드 경로는 없습니다. |
| 🛡️ | **토큰 안전성 패널** | DexScreener, GoPlus, honeypot.is에 티커 뒤의 컨트랙트를 묻고, 티커만이 아니라 가격으로 차트에 맞춥니다. 판정은 네 가지이며 `unknown`을 추측으로 채우지 않습니다. |
| 🖼️ | **공유 카드** | 클릭 한 번에 그 시점의 차트를 판정이 찍힌 1200×630 PNG로 씁니다. |
| 📤 | **내보내기** | 그리기는 JSON, 트레이드는 CSV. |
| 🔔 | **가격 알림** | 현재가 위나 아래 레벨을 차트에 그리고, 넘으면 토스트와 데스크톱 알림. 라이브에서도 리플레이 중에도 동작합니다. |
| ⌨️ | **키보드 우선** | 그리기 도구마다 키 하나(`T`, `R`, `H`, `V`, `B`, `F`, `M`, `A`, `E`, `X`, `P`), `Delete`로 삭제, `Esc`로 취소, 화살표로 이동, 휠로 확대. |
| 📡 | **라이브 갱신** | Server-Sent Events: 서버가 거래소 소켓을 들고 확정봉과 형성 중인 봉을 중계하므로, 브라우저가 거래소와 직접 통신하지 않습니다. |
| 🗂️ | **관심 목록과 비교** | 관심 심볼의 현재가와 24시간 변화, 그리고 가격축을 퍼센트로 바꾸는 비교 오버레이. |

### 0.7.0 새 기능

- **트레일링 스톱:** 모의 거래와 백테스트 모두에서, 정한 비율로 최고가를 따라가고 뒤로 물러나지 않으며 봉이 마감된 뒤에만 움직입니다.
- **봉 마감 카운트다운:** 가격 축의 현재가 아래에 지금 봉이 닫힐 때까지 남은 시간.
- **쉬프와 수정 쉬프:** 피치포크의 두 가지 변형, 객체 목록에서 바꿀 수 있습니다.
- **단축키 목록:** `?`를 누르면 모든 키보드 단축키가 나오며, 도구 정의에서 바로 만들어집니다.

### 0.6.0 새 기능

- **연동된 패널:** 종목이나 시간 단위가 다른 최대 4개 패널이 십자선 시각과 확대 범위를 공유합니다. 하나를 움직이면 나머지가 같은 구간으로 따라옵니다.
- **앤드루스 피치포크와 피보나치 확장:** 세 점으로 그리는 도구 두 개, 피치포크에는 알림도 걸 수 있습니다.
- **모바일 레이아웃:** 도구 막대는 차트 아래로, 패널은 세로로 쌓이고, 사이드 패널은 화면 전체 너비로 열립니다.
- **토큰으로 보호되는 LAN 접속:** `HOST=0.0.0.0`으로 실행하면 서버가 무엇이든 보내기 전에 토큰을 요구합니다.

### 0.5.0 새 기능

- **탭을 닫아도 오는 알림:** 서버가 1분마다 확인해서 Telegram, Discord, Slack 또는 HTTPS 웹훅으로 보냅니다. 무료, 계정 불필요.
- **캔들 패턴과 지지/저항:** 장악형, 망치형, 샛별형 등 17개 패턴과 확정된 고점·저점에서 자동으로 찾은 지지·저항선.
- **격리된 스크립트:** 사용자 지표와 전략은 페이지·저장소·네트워크에 접근할 수 없는 Web Worker에서 실행되고 1.5초 후 멈춥니다.
- **스크리너 강화:** 시장 등락 현황과 최대 20개 종목 상관관계 히트맵, 현재가로 평가한 **모든 모의 계좌 보기**.

### 0.4.0 새 기능

- **더 견고한 백테스트:** 워크포워드(앞부분으로 최적화하고 보지 않은 뒷부분으로 검증), 거래를 1,000번 섞는 몬테카를로, 같은 전략을 거래량 상위 30개 페어나 관심 목록에 한 번에 적용.
- **그림 알림:** 가격이 수평선, 추세선, 채널, 구간을 지날 때.
- 그림 **실행 취소/다시 실행**(Ctrl+Z / Ctrl+Shift+Z)과 **로그 스케일**.
- 작업 공간 전체를 한 파일로 **내보내기/가져오기**. 가져온 스크립트는 꺼진 상태로 들어옵니다.
- **데이터 소스 추가:** Bybit와 Gate.io를 대체 경로에 추가, **앱으로 설치(PWA)**.

### 0.3.0 새 기능

- **전략 백테스터:** 내장 전략 6개(이동평균 교차, RSI 역추세, MACD 교차, 볼린저 역추세, 돈치안 돌파, 슈퍼트렌드) 또는 직접 쓴 `signals()` 스크립트. 수수료, 슬리피지, 포지션 크기, 공매도, 손절, 익절 지원. 종가 신호는 다음 봉 시가에 체결됩니다. 순이익 대 바이앤홀드, 최대 낙폭, 승률, 프로핏 팩터, 샤프 지수, 자산 곡선, 차트 위 모든 거래, CSV 내보내기, 두 파라미터 그리드 최적화.
- **대기 주문:** 지정가·스톱 주문, 주문 또는 보유 포지션의 손절·익절. 차트에 표시되며 실시간과 리플레이 중 모두 체결됩니다.
- **스크리너:** 거래량 상위 30개 페어 또는 관심 목록을 RSI, 변동률, 거래량 배수, ATR, 추세와 준비된 필터로 거릅니다.
- **새 지표:** Stochastic RSI, 피벗, ZigZag, VWMA, DEMA, TEMA, POC와 가치 영역이 있는 볼륨 프로파일.
- **새 그리기 도구:** 평행 채널, 목표·손절·손익비를 보여주는 롱/숏 포지션 박스.

## 실측 수치

아래 모든 수치는 이 저장소의 코드에서, 표 아래 적은 기계에서 측정했습니다. 추정치는 없습니다.

| 항목 | 수치 | 측정 방법 |
| --- | --- | --- |
| 서버 콜드 스타트 | **81 ms** (5회 중앙값) | 빈 프로세스에서 `node server.js`를 띄우고 `/api/meta`가 처음 `200`을 돌려줄 때 타이머를 멈춤 |
| HTTP로 받은 1,000개 캔들 | **132 ms**, 84.7 KB | 로컬호스트에서 `GET /api/candles?symbol=BTCUSDT&interval=1h&limit=1000`, 데운 상태 5회 중앙값. 첫 콜드 요청은 647 ms였습니다 |
| 페이지 로드에서 차트 그려짐까지 | **776 ms** (5회 중앙값) | 헤드리스 Chrome, 내비게이션 시작부터 헤더에 제공자 라벨(`Binance · BTCUSDT`)이 나타날 때까지. 데이터가 도착해 차트가 그려진 상태입니다 |
| 31개 지표 전부, 1,000봉 | **3.0 ms** | 같은 1,000봉에 모든 지표의 `computeIndicator`를 한 번, 20회 중앙값, Node에서 |
| 가장 느린 단일 지표 | **일목균형표, 0.50 ms** | 같은 실행. 다음이 ADX/DMI 0.46 ms, 켈트너 0.32 ms |
| 테스트 묶음 | **249개 테스트, 3241 ms** | `npm test`, Node 테스트 러너 자체 측정 |
| 단일 파일 빌드 | **276,828바이트** | `npm run build`가 만든 `dist/opencandle.html`을 `stat` |
| 코드 | **JS 6,978줄**, CSS 531줄, HTML 256줄, 테스트 804줄 | `public/`, `lib/`, `server.js`, `build.mjs`에 `wc -l`. 테스트는 따로 셈 |
| 실행 시 의존성 | **0** | `package.json`에 `dependencies`도 `devDependencies`도 없습니다. `npm install` 단계가 없습니다 |

기계: Intel Xeon Platinum 8375C 1 vCPU, 메모리 2 GB, Linux, Node 22.24.0. 네트워크와 관련된 두 수치는 앱이 아니라 거래소 응답에 달려 있습니다. 다른 네트워크에서는 달라지고, 미국 네트워크에서는 Binance가 `451`을 돌려주며 제공자 체인이 OKX, Kraken, Coinbase로 넘어갑니다.

## 동작 방식

아래 그림은 `docs/gen-architecture.mjs`가 모듈 트리에서 생성한 것입니다. 노드는 이 저장소의 파일이고 화살표는 그들 사이에 실제로 있는 import입니다. 모듈별 줄 수가 담긴 같은 그래프는 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)에 있습니다.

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

## 구조

프로세스 하나, 의존성 없음, 서버 빌드 단계 없음. 픽셀은 브라우저가, 네트워크는 서버가 맡습니다.

```
server.js              HTTP 서버, 정적 파일, 캔들 프록시, SSE 라이브 중계
├── lib/providers.js   Binance → OKX → Kraken → Coinbase 어댑터, 심볼 검색, 주식은 Yahoo
├── lib/security.js    DexScreener + GoPlus + honeypot.is 검사, 5분 캐시, 판정
└── lib/audit-mcp.js   선택적 로컬 saferico-audit-mcp 엔진을 stdio로. 내려받지는 않습니다

public/index.html      UI 전체
├── public/chart.js    캔버스 엔진: 캔들, 페인, 축, 크로스헤어, 그리기
├── public/indicators.js  31개 지표, 순수 함수, 테스트와 공유
├── public/paper.js    페이퍼 트레이딩 장부, DOM 없음, 테스트와 공유
├── public/scripts.js  사용자 지표 실행기와 그 예
├── public/data.js     서버 프록시든 거래소 직결이든 같은 모양의 데이터
├── public/i18n.js     영어와 아랍어 문자열
└── public/app.js      상태, 데이터 로딩, 도구, 리플레이, 페이퍼 트레이딩, 호가창, 알림, 분할

build.mjs              위를 dist/opencandle.html로 묶음 (Node가 없을 때용)
test/                  지표, 장부, 제공자, 안전성, 스크립트의 node --test
```

설계를 떠받치는 세 가지 규칙:

1. **시장 데이터 경로는 서버의 일.** 브라우저는 하나의 모양으로 캔들을 요청하고, 어느 공개 거래소가 답할지는 서버가 정합니다. 그래서 거래소가 막힌 나라에서도 앱이 동작하고, 페이지가 거래소의 CORS 헤더를 필요로 하지 않습니다.
2. **계산에 DOM을 들이지 않음.** 지표와 페이퍼 장부는 순수 모듈이라 브라우저와 테스트가 정확히 같은 코드를 돌립니다. 모든 지표는 워밍업 동안 `null`을 돌려주고 값 `i`는 `0..i`만 읽습니다. 계열의 앞부분에서 같은 값이 나오는 것을 테스트가 확인하므로 미래를 읽는 지표가 끼어들 수 없습니다.
3. **단일 파일은 생성물이고 관리 대상이 아님.** `npm run build`가 같은 소스를 인라인하므로 내려받는 파일과 돌리는 서버가 어긋날 수 없습니다.

## 이것이 아닌 것

정직한 목록입니다. "TradingView 대안"이라는 말은 저장소 하나에 너무 무겁기 때문입니다.

- **안전성 패널은 첫걸음이고 감사가 아닙니다.** 세 API가 다루는 체인만 대상으로 하고, 신선도는 5분 캐시까지입니다. 깨끗한 판정은 약속이 아닙니다. DexScreener에 페어가 없는 토큰은 아예 검사할 수 없습니다.
- **페이퍼 전용.** 거래소 키도, 서명된 요청도, 실제 주문도 없습니다.
- **계정도 클라우드 동기화도 없습니다.** 그리기와 페이퍼 계좌는 브라우저 `localStorage`에 있고, 사이트 데이터를 지우면 함께 지워집니다.
- **페인은 최대 네 개**이고, 페인 사이 크로스헤어 연동도 동기화 확대도 없습니다.
- **호가창은 기본형이고 DOM 래더가 아닙니다.** 한쪽 10단, 히트맵 없음, 테이프 없음.
- **31개 지표와 작은 스크립트 실행기이고 마켓플레이스가 아닙니다.** Pine 같은 언어도, 커뮤니티 라이브러리도 없습니다.
- **틱 리플레이는 최근 과거만.** 한 번에 8,000건 집계 거래는 페어에 따라 몇 분에서 몇 시간이고, 몇 년이 아닙니다.
- **주식과 FX는 Yahoo 공개 엔드포인트 경유**이며 비공식이고 IP별로 제한됩니다. 단일 파일 빌드는 암호화폐 전용입니다. 디스크에서 연 페이지는 Yahoo를 교차 출처로 읽을 수 없기 때문입니다.
- **모바일 레이아웃은** 접히는 사이드바 이상이 없습니다.

## 로드맵

아래 어느 것도 완료라고 주장하지 않습니다. 위의 빈틈을 메우는 순서입니다.

- [ ] 네 페인 사이 크로스헤어 연동과 동기화 확대
- [ ] 그리기 레일에 평행 채널과 피치포크
- [ ] 접히는 사이드바만이 아닌 모바일 레이아웃
- [ ] 다른 기계에서 다시 가져올 수 있는 그리기 내보내기
- [ ] 틱 리플레이를 위한 더 긴 집계 거래 이력을 주는 제공자
- [ ] 서버를 LAN 주소에 묶고 싶은 사람을 위한 선택적 인증

더 긴 안내서(빠른 시작, 실제 예, FAQ, 문제 해결)는 [docs/GUIDE.md](docs/GUIDE.md)에 있습니다.

## 기여

테스트 묶음이 계약입니다:

```bash
npm test
```

249개 테스트, 설치할 프레임워크 없음, 약 3초. 지표를 더하면 다른 테스트 옆에 테스트를 두고 미래를 보지 않는 성질을 유지하세요. 제공자, 파서, 판정을 건드리면 무엇을 깨뜨렸는지 알려 주는 테스트가 있습니다.

집안 규칙: 실행 시 의존성 0(표준 라이브러리만), 서버 빌드 단계 없음, pull request 하나에 기능 하나, 그리고 이 README의 수치는 그 수치가 재는 것을 바꾼 같은 pull request에서 다시 재기. [CONTRIBUTING.md](CONTRIBUTING.md)도 보세요.

## 커뮤니티

- **Issues:** <https://github.com/Saferico/opencandle/issues>가 버그, 질문, 제안의 자리입니다. Discord도, 채팅방도, 메일링 리스트도 없습니다. 이 프로젝트는 가지지 않은 커뮤니티를 주장하지 않습니다.
- **보안:** 앱이 하지 말아야 할 일을 하게 만드는 방법을 찾으면, 동작하는 공격 코드 없이 영향을 적은 이슈를 열어 주세요. 비공개 창구를 마련합니다.

## 라이선스

MIT. [LICENSE](LICENSE)를 보세요. Copyright (c) 2026 SaferICO.

---

**토큰을 거래하기 전에 컨트랙트를 확인하세요.** 깨끗한 차트는 그 뒤의 코드에 대해 아무 말도 하지 않습니다. [SaferICO](https://saferico.com)는 지갑을 비우는 결함에 대해 토큰과 프로토콜 컨트랙트를 검토합니다.
