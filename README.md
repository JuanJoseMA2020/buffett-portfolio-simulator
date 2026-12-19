# Simulador de portafolio Buffett

Sitio estático (GitHub Pages) que simula un plan de **ahorro constante (% del ingreso)** invertido en las acciones que tiene **Berkshire Hathaway** según su último formulario **13F** ante la SEC. El horizonte por defecto es de 8 años y todos los parámetros se pueden cambiar.

## Qué hace
Una plataforma personal y simple para tener un frente de inversión con las acciones de Warren Buffett:
- **Inicio:** cuánto podrías tener (ya con comisiones, giros e impuestos), escenarios bueno, normal y malo, próxima fecha de compra, costos y comparación con comprar solo BRK-B.
- **Comprar:** cuánto transferir y qué acciones comprar (monto y fracciones). Tiene en cuenta lo que ya tienes. Con un botón lo registras.
- **Bitácora:** diario de decisiones. Cada compra guarda tu estado de ánimo y tu razón. La página te muestra cómo te fue según cómo te sentías, y suma logros y los movimientos de Buffett.
- **¿Voy bien?:** plan contra realidad, racha de compras a tiempo, compras saltadas y alertas.
- **Laboratorio:** crisis, pausas por miedo y ahorro extra, con lo que costaría entrar en pánico.
- **Metas:** cuánto ahorrar para llegar a una meta, o en cuánto tiempo llegas con el plan actual.
- **Ingreso pasivo:** dividendos y regla del 4 % frente a tus gastos.
- **Mi cartera:** tus acciones, ganancia y peso real comparado con el plan, historial de compras y respaldo descargable.
- **Buffett:** su portafolio actual y qué compró o vendió el último trimestre.
- **Mi plan:** ingreso, % de ahorro, años, estrategia y frecuencia. Ajustes avanzados opcionales.
- **Mi plan → ¿Con qué app vas a comprar?:** compara Trii, XTB, Hapi e Interactive Brokers con tu aporte mensual y muestra las tres mejores con un **puntaje de afinidad** (0–100). El puntaje mezcla el costo real para tu monto, la solidez/regulación y la facilidad desde Colombia; entre más dinero, más pesa la solidez. Las tarifas están en `BROKERS` de `js/sim.js` (revisadas dic-2026; las marcadas `est` son estimadas). También hay «Otra app» con costos a mano.
- **Retiros parciales:** fechas y montos limpios dentro del horizonte; calcula venta bruta, impuesto a apartar (costo promedio), cambio y cobro de la app, y los muestra en la línea de tiempo de Inicio. Afectan la proyección y los escenarios.
- **Aporte:** monto fijo al mes (por defecto 120.000 COP, solo BRK-B, cada mes) o un % del ingreso.
- **Guía:** qué app usar según tu monto, cómo empezar, costos e impuestos en Colombia, explicados en simple.

Incluye un resumen para la declaración de renta (patrimonio al 31 de diciembre y costo fiscal en pesos) y se puede instalar como app (PWA, funciona sin conexión).

Los datos personales se guardan solo en el navegador (localStorage). Al cambiar archivos de la app, sube la versión de `CACHE` en `sw.js`.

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
