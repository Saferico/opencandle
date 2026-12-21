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
    public_chart_js["chart.js"]
    public_data_js["data.js"]
    public_i18n_js["i18n.js"]
    public_indicators_js["indicators.js"]
    public_paper_js["paper.js"]
    public_scripts_js["scripts.js"]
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
  public_app_js --> public_i18n_js
  public_data_js --> lib_providers_js
  public_data_js --> lib_security_js
  public_scripts_js --> public_indicators_js
  server_js --> lib_security_js
  server_js --> lib_providers_js
```

## Modules

| File | Lines | Imports from this repository |
| --- | ---: | --- |
| `build.mjs` | 95 | — |
| `lib/audit-mcp.js` | 199 | — |
| `lib/providers.js` | 634 | — |
| `lib/security.js` | 488 | `lib/audit-mcp.js` |
| `public/app.js` | 2432 | `public/chart.js`<br>`public/indicators.js`<br>`public/paper.js`<br>`public/scripts.js`<br>`public/data.js`<br>`public/i18n.js` |
| `public/chart.js` | 1532 | — |
| `public/data.js` | 157 | `lib/providers.js`<br>`lib/security.js` |
| `public/i18n.js` | 153 | — |
| `public/indicators.js` | 741 | — |
| `public/paper.js` | 157 | — |
| `public/scripts.js` | 117 | `public/indicators.js` |
| `server.js` | 273 | `lib/security.js`<br>`lib/providers.js` |

12 modules, 6,978 lines of JavaScript outside `test/`, `dist/`, `docs/`, `bench/` and `examples/`.

Generated 2026-12-21.
