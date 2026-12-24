# OpenCandle

[English](README.md) · [العربية](README.ar.md) · [中文](README.zh-CN.md) · **Español**

_This translation may lag the English [README](README.md): the measurements, the changelog and the [documentation site](https://saferico.github.io/opencandle/) are maintained in English._

**Gráficos de velas, repetición barra a barra y trading en papel alojados por ti, en una sola página local: sin cuenta, sin clave de API y sin nada que instalar salvo Node.**

[![version](https://img.shields.io/badge/version-0.7.0-2ea44f)](CHANGELOG.md)
![license](https://img.shields.io/badge/license-MIT-2ea44f)
![node](https://img.shields.io/badge/node-%E2%89%A520-339933)
![tests](https://img.shields.io/badge/tests-249%20passing-2ea44f)
![dependencies](https://img.shields.io/badge/dependencies-0-2ea44f)
![PRs](https://img.shields.io/badge/PRs-welcome-2ea44f)

![OpenCandle en marcha: un gráfico de BTCUSDT en 1h con bandas de Bollinger, VWAP, RSI y MACD, una línea de tendencia y una zona dibujadas, y después la repetición iniciada con una compra en papel ejecutada en la barra revelada mientras se actualiza el panel de la cuenta](docs/hero.gif)

[▶ demo.mp4](docs/demo.mp4) · 24.2 s · 1280x800 · H.264 · no audio
[⚖ Comparación con las alternativas](docs/COMPARISON.md)

*Grabado de la aplicación en marcha, fotograma a fotograma, no es un montaje: indicadores activados, dibujos colocados, repetición iniciada y una orden en papel ejecutada durante la repetición.*

## Por qué existe

TradingView es excelente y casi todo el mundo empieza ahí. Pero las partes que un trader usa a diario están detrás de una cuenta, un plan de pago y el servidor de otra persona. Y lo que necesitas antes de comprar un token pequeño, el contrato que hay detrás del ticker, vive en otra pestaña y en otro producto.

OpenCandle es la versión que te quedas. Un comando levanta un servidor local, el navegador dibuja el gráfico con velas de exchanges públicos, y las comprobaciones del contrato están en la misma ventana que el gráfico con el que vas a operar. Nada sale de tu máquina salvo las peticiones de velas.

## Instalación

```bash
npx @saferico/opencandle
```

Abre <http://localhost:8787>. Un comando, sin nada que instalar antes: Node 20 o superior, sin paso de `npm install` y sin dependencias que descargar. El servidor usa solo la biblioteca estándar de Node y el front end son módulos ES nativos.

Desde un clon, el mismo servidor:

```bash
git clone https://github.com/Saferico/opencandle.git && cd opencandle && npm start
```

**¿Sin Node?** Descarga [`dist/opencandle.html`](dist/opencandle.html) (512 KB) y ábrelo con doble clic. Ese único archivo es toda la aplicación: habla con las APIs públicas de los exchanges directamente desde la página, sin servidor, sin instalación y sin cuenta.

| Variable | Por defecto | Qué hace |
| --- | --- | --- |
| `PORT` | `8787` | Puerto donde escucha el servidor |
| `HOST` | `127.0.0.1` | Dirección de escucha. Déjalo en loopback salvo que pongas tu propia autenticación delante |
| `OPENCANDLE_AUDIT_ENGINE` | sin definir | Comando para un motor local [saferico-audit-mcp](https://github.com/Saferico/saferico-audit-mcp), si tienes uno |

## Cómo se ve

| Captura | Qué muestra |
| --- | --- |
| <img src="docs/chart.png" width="420" alt="Gráfico con indicadores y dibujos"> | **El gráfico.** BTCUSDT en 1h desde Binance con SMA, EMA, bandas de Bollinger y VWAP sobre el precio, RSI y MACD en sus propios paneles, una línea de tendencia, un rayo, una zona, un movimiento medido y un nivel horizontal dibujados, una posición en papel marcada en su entrada y la lectura del cursor arriba a la izquierda. Todo se calcula en el navegador con velas públicas. |
| <img src="docs/replay.png" width="420" alt="Repetición barra a barra con el futuro oculto"> | **Repetición barra a barra.** La insignia de la cabecera dice `replay`, la línea de estado dice `bar 691 / 800` y todo lo que queda a la derecha de la última vela revelada está oculto. Se ejecutaron dos órdenes en papel en barras reveladas; el registro de la derecha muestra lado, tamaño, precio de ejecución, comisión y la barra en que ocurrió. |
| <img src="docs/paper.png" width="420" alt="Panel de cuenta en papel con una posición abierta"> | **Trading en papel.** Una cuenta virtual de 10.000 USDT por símbolo: patrimonio, efectivo, posición abierta, precio medio de entrada, P&L no realizado y realizado, comisiones y P&L neto. Las órdenes se ejecutan al último cierre visible con un 0,1% por lado. |
| <img src="docs/security.png" width="420" alt="Panel de seguridad del contrato de PEPEUSDT"> | **Panel de seguridad del token.** PEPEUSDT, veredicto `Caution` y diez comprobaciones debajo (honeypot, impuesto de compra y venta, privilegios del propietario, autoridad de emisión, mayores tenedores, liquidez bloqueada, contrato verificado, antigüedad del par, liquidez), cada fila diciendo qué fuente respondió. El veredicto se estampa también sobre el gráfico. |
| <img src="docs/split.png" width="420" alt="Cuatro paneles en una pantalla"> | **Cuatro paneles.** BTCUSDT 1h, ETHUSDT 15m, SOLUSDT 4h y BTCUSDT 1d a la vez, cada uno con sus indicadores, dibujos, alertas y cuenta en papel. El panel enfocado controla la barra de herramientas, los botones de orden y la repetición. |
| <img src="docs/script.png" width="420" alt="Un indicador propio escrito en la pestaña Script"> | **Indicadores propios.** Un script de nueve líneas, `EMA spread (9-21)`, añadido desde la pestaña Script y dibujado en su propio panel bajo el gráfico, igual que uno de serie. |
| <img src="docs/book.png" width="420" alt="Libro de órdenes con diez niveles por lado"> | **Libro de órdenes.** Diez niveles por lado con barras de tamaño, mejor compra y mejor venta y el diferencial, de la misma cadena de proveedores que las velas, actualizado cada dos segundos mientras la pestaña está abierta. |
| <img src="docs/arabic.png" width="420" alt="Toda la interfaz en árabe y de derecha a izquierda"> | **Árabe.** Un clic voltea toda la interfaz a derecha a izquierda: disposición, paneles, barra de herramientas, etiquetas de ejes y fechas. Inglés y árabe se recuerdan en el navegador. |

## Qué incluye

| | Función | Detalle |
| --- | --- | --- |
| 📈 | **Ocho tipos de gráfico** | Velas, Heikin Ashi, barras OHLC, Renko, Point & Figure, línea, área y baseline, todos en la misma línea de tiempo para que dibujos, alertas y repetición no se muevan de sitio. |
| 🧮 | **31 indicadores** | SMA, EMA, Hull MA, Bollinger, Keltner, Donchian, Ichimoku, Supertrend, Parabolic SAR y VWAP sobre el precio; RSI, MACD, ATR, Estocástico, ADX/DMI, CCI, Williams %R, OBV, MFI, Aroon, TRIX, Ultimate Oscillator, Chaikin Money Flow, ROC y Momentum en sus paneles. Cada uno con sus parámetros y color, calculados sin mirar al futuro. |
| ✏️ | **Once herramientas de dibujo** | Línea de tendencia, rayo, nivel horizontal, línea vertical, zona rectangular, retroceso de Fibonacci, movimiento medido, flecha, elipse, nota de texto y mano alzada. Guardadas por símbolo y marco temporal en el navegador. |
| ⏯️ | **Repetición por barras y por operaciones** | Recorre el histórico barra a barra con el futuro oculto, o repite las operaciones reales que el exchange todavía sirve (8.000 operaciones agregadas por carga) una a una, aplicadas a la vela en formación. |
| 💰 | **Trading en papel** | 10.000 USDT por símbolo, órdenes a mercado al último cierre visible, 0,1% por lado, una posición neta, sin apalancamiento, registro de operaciones y un reinicio que pregunta dos veces. No hay ninguna ruta en el código que pueda enviar una orden real. |
| 🛡️ | **Panel de seguridad del token** | DexScreener, GoPlus y honeypot.is consultados sobre el contrato que hay detrás del ticker, emparejado con el gráfico por precio y no solo por ticker. Cuatro veredictos posibles, y `unknown` nunca se rellena con una suposición. |
| 🖼️ | **Tarjeta para compartir** | Un clic escribe un PNG de 1200×630 del gráfico tal como está, con el veredicto impreso. |
| 📤 | **Exportación** | Dibujos en JSON, operaciones en CSV. |
| 🔔 | **Alertas de precio** | Un nivel por encima o por debajo del precio actual, dibujado en el gráfico, con aviso en pantalla y notificación de escritorio al cruzarse, en vivo o en repetición. |
| ⌨️ | **Teclado primero** | Una tecla por herramienta (`T`, `R`, `H`, `V`, `B`, `F`, `M`, `A`, `E`, `X`, `P`), `Delete` para borrar, `Esc` para cancelar, flechas para desplazar, rueda para zoom. |
| 📡 | **Actualizaciones en vivo** | Con Server-Sent Events: el servidor mantiene la conexión con el exchange y retransmite cada vela cerrada o en formación, así el navegador nunca habla con un exchange directamente. |
| 🗂️ | **Lista de seguimiento y comparación** | Los símbolos que te importan con precio en vivo y cambio en 24 h, más una capa de comparación que cambia el eje de precio a porcentaje. |

### Novedades en 0.7.0

- **Stop dinámico (trailing stop):** en el paper trading y en el backtest; sigue el mejor precio al porcentaje que elijas, nunca retrocede y solo se mueve al cerrar la vela.
- **Cuenta atrás de la vela:** el tiempo que falta para el cierre de la vela actual, bajo el precio en el eje.
- **Schiff y Schiff modificada:** dos variantes de la horquilla, que se cambian desde la lista de objetos.
- **Lista de atajos:** `?` muestra todos los atajos de teclado, generados a partir de las propias herramientas.

### Novedades en 0.6.0

- **Paneles enlazados:** hasta cuatro paneles con símbolos o temporalidades distintas comparten la hora del cursor y el zoom; mueve uno y los demás lo siguen.
- **Horquilla de Andrews y extensión de Fibonacci:** dos herramientas de tres puntos, y la horquilla puede llevar una alerta.
- **Diseño para móvil:** la barra de herramientas pasa debajo del gráfico, los paneles se apilan y los menús ocupan todo el ancho.
- **Acceso en la red local con token:** con `HOST=0.0.0.0` el servidor pide un token antes de servir nada.

### Novedades en 0.5.0

- **Alertas con la pestaña cerrada:** el servidor revisa las alertas cada minuto y las envía a Telegram, Discord, Slack o cualquier webhook HTTPS, gratis y sin cuenta.
- **Patrones de velas y niveles:** 17 patrones (envolvente, martillo, estrellas, soldados...) y soporte y resistencia automáticos a partir de giros confirmados.
- **Scripts aislados:** tus indicadores y estrategias corren en un Web Worker sin acceso a la página, al almacenamiento ni a la red, y se detienen a los 1,5 s.
- **Screener ampliado:** amplitud del mercado y mapa de correlación de hasta 20 símbolos, y **vista de todas las cuentas de papel** al precio actual.

### Novedades en 0.4.0

- **Backtests más sólidos:** walk-forward (optimiza en la primera parte del histórico y prueba la mejor configuración en el resto), Monte Carlo con 1.000 reordenaciones de las operaciones y la misma estrategia sobre los 30 pares más negociados o tu lista de una vez.
- **Alertas sobre dibujos:** cuando el precio cruza una línea horizontal, una tendencia, un canal o una zona.
- **Deshacer y rehacer** dibujos con Ctrl+Z y Ctrl+Shift+Z, y **escala logarítmica**.
- **Exportar e importar el espacio de trabajo** completo en un archivo; los scripts importados llegan desactivados.
- **Más fuentes de datos:** Bybit y Gate.io en la cadena de respaldo, e **instalable como app (PWA)**.

### Novedades en 0.3.0

- **Backtester de estrategias:** seis estrategias incluidas (cruce de medias, reversión RSI, cruce MACD, reversión Bollinger, ruptura Donchian, Supertrend) o tu propio script `signals()`, con comisión, slippage, tamaño de posición, cortos, stop loss y take profit. Una señal al cierre se ejecuta en la apertura de la barra siguiente. Beneficio neto frente a comprar y mantener, drawdown máximo, tasa de acierto, profit factor, Sharpe, curva de capital, cada operación en el gráfico, exportación CSV y un optimizador de dos parámetros.
- **Órdenes pendientes:** límite y stop, stop loss y take profit en la orden o en la posición abierta, dibujados en el gráfico y ejecutados en vivo y durante el replay.
- **Screener:** los 30 pares más negociados o tu lista, con RSI, cambio, volumen relativo, ATR, tendencia y filtros listos.
- **Indicadores nuevos:** Stochastic RSI, pivotes, ZigZag, VWMA, DEMA, TEMA y perfil de volumen con POC y área de valor.
- **Dibujos nuevos:** canal paralelo y caja de posición larga/corta con objetivo, stop y relación riesgo/beneficio.

## Números medidos

Cada cifra de abajo se midió sobre el código de este repositorio, en la máquina que se indica bajo la tabla. Nada aquí es una estimación.

| Qué | Número | Cómo se midió |
| --- | --- | --- |
| Arranque en frío del servidor | **81 ms** (mediana de 5) | `node server.js` en un proceso vacío, con el cronómetro parando cuando `/api/meta` responde `200` por primera vez |
| 1.000 velas por HTTP | **132 ms**, 84,7 KB | `GET /api/candles?symbol=BTCUSDT&interval=1h&limit=1000` desde localhost, mediana de 5 peticiones en caliente; la primera, en frío, tardó 647 ms |
| De cargar la página a gráfico dibujado | **776 ms** (mediana de 5) | Chrome sin interfaz, cronómetro desde el inicio de la navegación hasta que aparece el nombre del proveedor (`Binance · BTCUSDT`) en la cabecera, es decir, datos recibidos y gráfico dibujado |
| Los 31 indicadores sobre 1.000 velas | **3,0 ms** | una pasada de `computeIndicator` por cada indicador sobre las mismas 1.000 velas, mediana de 20 pasadas, en Node |
| Indicador más lento | **Ichimoku, 0,50 ms** | misma ejecución; después ADX/DMI con 0,46 ms y Keltner con 0,32 ms |
| Suite de pruebas | **249 pruebas, 3241 ms** | `npm test`, con el tiempo del propio ejecutor de pruebas de Node |
| Build de un solo archivo | **276.828 bytes** | `stat dist/opencandle.html` tras `npm run build` |
| Código | **6.978 líneas de JS**, 531 de CSS, 256 de HTML, 804 de pruebas | `wc -l` sobre `public/`, `lib/`, `server.js` y `build.mjs` |
| Dependencias en ejecución | **0** | `package.json` no tiene `dependencies` ni `devDependencies`; no hay paso de `npm install` |

Máquina: un vCPU Intel Xeon Platinum 8375C, 2 GB de RAM, Linux, Node 22.24.0. Las dos cifras de red dependen de que el exchange responda, no de la aplicación: en otra red serán distintas, y en una red estadounidense Binance responde `451` y la cadena pasa a OKX, Kraken o Coinbase.

## Cómo funciona

El diagrama de abajo se genera desde el árbol de módulos con `docs/gen-architecture.mjs`: los nodos son los archivos de este repositorio y las flechas son las importaciones que existen de verdad entre ellos. El mismo grafo, con el número de líneas por módulo, está en [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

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

## Arquitectura

Un proceso, sin dependencias, sin paso de compilación para el servidor. El navegador es dueño de los píxeles; el servidor, de la red.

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

Tres reglas sostienen el diseño:

1. **La ruta de los datos de mercado es trabajo del servidor.** El navegador pide velas con una sola forma y el servidor decide qué exchange público responde. Por eso la aplicación sigue funcionando desde un país donde un exchange está bloqueado, y por eso la página nunca necesita una cabecera CORS de un exchange.
2. **Las matemáticas no tocan el DOM.** Los indicadores y el libro de trading en papel son módulos normales, así que el navegador y las pruebas ejecutan exactamente el mismo código. Cada indicador devuelve `null` mientras calienta y el valor `i` solo lee valores `0..i`; una prueba comprueba que un prefijo de la serie produce valores idénticos, así que ningún indicador puede leer el futuro en silencio.
3. **El archivo único se genera, no se mantiene.** `npm run build` incrusta las mismas fuentes, así que el archivo que descargas y el servidor que ejecutas no pueden divergir.

## Lo que esto no es

Una lista honesta, porque "alternativa a TradingView" pesa más de lo que un repositorio debería cargar.

- **El panel de seguridad es una primera pasada, no una auditoría.** Cubre las cadenas que cubren las tres APIs, su frescura es la de su caché de cinco minutos, y un veredicto limpio no es una promesa. Un token sin par en DexScreener no se puede comprobar en absoluto.
- **Solo papel.** Sin claves de exchange, sin peticiones firmadas, sin órdenes reales.
- **Sin cuentas y sin sincronización en la nube.** Dibujos y cuentas en papel viven en el `localStorage` del navegador; borrar los datos del sitio los borra.
- **Cuatro paneles como máximo**, sin cursor enlazado ni zoom sincronizado entre ellos.
- **Un libro de órdenes básico, no una escalera DOM.** Diez niveles por lado, sin mapa de calor ni cinta de operaciones.
- **31 indicadores y un pequeño ejecutor de scripts, no un mercado.** Sin lenguaje tipo Pine ni biblioteca comunitaria.
- **La repetición por operaciones cubre solo el pasado reciente.** 8.000 operaciones agregadas por carga son minutos u horas según el par, no años.
- **Acciones y divisas van por el endpoint público de Yahoo**, que es extraoficial y limita por IP. El build de un solo archivo se queda en cripto, porque una página abierta desde el disco no puede leer Yahoo entre dominios.
- **Sin diseño móvil** más allá de una barra lateral plegable.

## Hoja de ruta

Nada de lo de abajo se presenta como hecho. Es el orden en que se cerrarían los huecos anteriores.

- [ ] Cursor enlazado y zoom sincronizado entre los cuatro paneles
- [ ] Canales paralelos y pitchforks en la barra de dibujo
- [ ] Un diseño móvil de verdad, no solo una barra lateral plegable
- [ ] Una exportación de dibujos que se pueda reimportar en otra máquina
- [ ] Más histórico de operaciones agregadas para la repetición, de un proveedor que lo sirva
- [ ] Autenticación opcional para quien quiera exponer el servidor en la red local

Una guía más larga — inicio rápido, un ejemplo trabajado, las preguntas frecuentes y la resolución de problemas — está en [docs/GUIDE.md](docs/GUIDE.md).

## Contribuir

La suite es el contrato:

```bash
npm test
```

249 pruebas, sin framework que instalar, alrededor de tres segundos. Si añades un indicador, añade su prueba junto a las demás y mantén la propiedad de no mirar al futuro. Si tocas un proveedor, un parser o un veredicto, hay una prueba que te dirá qué rompiste.

Reglas de la casa: cero dependencias en ejecución (solo la biblioteca estándar), sin paso de compilación para el servidor, una función por pull request, y los números de este README se vuelven a medir en el mismo pull request si cambias lo que miden. Ver [CONTRIBUTING.md](CONTRIBUTING.md).

## Comunidad

- **Issues:** <https://github.com/Saferico/opencandle/issues> es el sitio para reportar un fallo, preguntar o proponer una función. No hay Discord, ni sala de chat, ni lista de correo: este proyecto no reclama una comunidad que no tiene.
- **Seguridad:** si encuentras una forma de que la aplicación haga algo que no debería, abre un issue que describa el impacto sin un exploit funcional, y se acordará un canal privado.

## Licencia

MIT. Ver [LICENSE](LICENSE). Copyright (c) 2026 SaferICO.

---

**Antes de operar con un token, mira el contrato.** Un gráfico limpio no dice nada del código que hay detrás. [SaferICO](https://saferico.com) revisa contratos de tokens y protocolos buscando los fallos que vacían carteras.
