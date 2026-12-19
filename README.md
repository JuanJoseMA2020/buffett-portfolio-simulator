# Simulador de portafolio Buffett

Sitio estático (GitHub Pages) que simula un plan de **ahorro constante (% del ingreso)** invertido en las acciones que tiene **Berkshire Hathaway** según su último formulario **13F** ante la SEC. El horizonte por defecto es de 8 años y todos los parámetros se pueden cambiar.

## Qué hace
- **Parámetros:** moneda (USD, COP, EUR, MXN…), ingreso mensual, % de ahorro, crecimiento del ingreso, capital inicial, horizonte, meta, estrategia (réplica 13F, Top N ponderado o con pesos iguales, pesos personalizados, solo BRK‑B), rebalanceo, fuente de rentabilidad (CAGR a 10, 5 o 3 años, o una tasa fija) combinada con un retorno ancla, comisiones, costo anual, retención sobre dividendos, reinversión, inflación y devaluación.
- **Resultados:** KPIs, evolución del patrimonio con banda Monte Carlo P10–P90 (volatilidad tomada de la covarianza histórica), valor real, TIR, backtest histórico contra SPY y BRK‑B, tabla de *mis activos al final* (acciones, valor y dividendos por ticker), proyección año a año y portafolio 13F con los cambios del último trimestre.
- **Mis activos actuales:** registro local (localStorage) valorizado a precio de mercado. Se puede sumar al capital inicial.
- Exportación a CSV, enlace con parámetros, modo oscuro.

## Datos (APIs públicas)
El workflow `.github/workflows/update-and-deploy.yml` corre cada día hábil a las 22:23 UTC y ejecuta `scripts/update_data.py`:

| Dato | Fuente |
|---|---|
| Posiciones 13F (actual y anterior) | SEC EDGAR, `data.sec.gov` (CIK 0001067983) |
| CUSIP → ticker | OpenFIGI (alternativa: `company_tickers.json` de la SEC) |
| Precios mensuales ajustados y dividendos | Tiingo (llave gratuita, secret `TIINGO_API_KEY`); respaldo: Yahoo Finance |
| Tipos de cambio | open.er-api.com |

Si una fuente falla, el sitio se publica igual con los últimos datos válidos.

**Secrets necesarios** (Settings → Secrets and variables → Actions):
- `TIINGO_API_KEY`: llave gratuita de https://www.tiingo.com (Yahoo bloquea las IPs de GitHub Actions).
- `SEC_USER_AGENT` con tu nombre y correo (p. ej. `TuNombre tu@correo.com`). La SEC lo exige y sin él responde 403.
Si algún CUSIP queda mal mapeado, corrígelo en `data/ticker_overrides.json`.

## Limitaciones
El 13F excluye las empresas privadas de Berkshire, sus posiciones fuera de EE. UU. y las confidenciales, y llega con unos 45 días de rezago. Las rentabilidades pasadas no garantizan las futuras. Es una herramienta educativa, no una recomendación de inversión.

## Local
```bash
python scripts/update_data.py   # requiere acceso a internet
python -m http.server
```
