# Architecture

Generated from the module tree by `node docs/gen-architecture.mjs`.
The nodes and the arrows below are the files in this repository and the imports that exist between them; nothing here is drawn by hand.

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

## Modules

| File | Lines | Imports from this repository |
| --- | ---: | --- |
| `build.mjs` | 107 | — |
| `lib/audit-mcp.js` | 221 | — |
| `lib/providers.js` | 803 | — |
| `lib/security.js` | 518 | `lib/audit-mcp.js` |
| `public/app.js` | 3349 | `public/chart.js`<br>`public/indicators.js`<br>`public/paper.js`<br>`public/scripts.js`<br>`public/data.js`<br>`public/backtest.js`<br>`public/screener.js`<br>`public/workspace.js`<br>`public/i18n.js` |
| `public/backtest.js` | 573 | `public/indicators.js`<br>`public/scripts.js` |
| `public/chart.js` | 1869 | `public/indicators.js` |
| `public/data.js` | 176 | `lib/providers.js`<br>`lib/security.js` |
| `public/i18n.js` | 157 | — |
| `public/indicators.js` | 1099 | — |
| `public/paper.js` | 445 | — |
| `public/screener.js` | 122 | `public/indicators.js` |
| `public/scripts.js` | 117 | `public/indicators.js` |
| `public/sw.js` | 52 | — |
| `public/workspace.js` | 45 | — |
| `server.js` | 329 | `lib/security.js`<br>`lib/providers.js` |

16 modules, 9,982 lines of JavaScript outside `test/`, `dist/`, `docs/`, `bench/` and `examples/`.

Generated 2026-12-22.
