# Simulador de portafolio Buffett

Sitio estático (GitHub Pages) que simula un plan de **ahorro constante (% del ingreso)** invertido en las acciones que tiene **Berkshire Hathaway** según su último formulario **13F** ante la SEC. El horizonte por defecto es de 8 años y todos los parámetros se pueden cambiar.

## Qué hace
Una plataforma personal y simple para tener un frente de inversión con las acciones de Warren Buffett:
- **Inicio:** cuánto podrías tener (ya con comisiones, giros e impuestos), escenarios bueno, normal y malo, próxima fecha de compra, costos y comparación con comprar solo BRK-B.
- **Comprar:** cuánto transferir y qué acciones comprar (monto y fracciones). Tiene en cuenta lo que ya tienes. Con un botón lo registras.
- **Mi cartera:** tus acciones, ganancia y peso real comparado con el plan, historial de compras y respaldo descargable.
- **Buffett:** su portafolio actual y qué compró o vendió el último trimestre.
- **Mi plan:** ingreso, % de ahorro, años, estrategia y frecuencia. Ajustes avanzados opcionales.
- **Guía:** la app recomendada (Interactive Brokers), cómo empezar, costos e impuestos en Colombia, explicados en simple.

Los datos personales se guardan solo en el navegador (localStorage).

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
