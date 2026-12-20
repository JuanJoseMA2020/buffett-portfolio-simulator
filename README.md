# Compuesto · Inversión de largo plazo

Aplicación web para invertir a largo plazo en el portafolio de Berkshire Hathaway desde Colombia, con costos e impuestos reales. Sitio estático en GitHub Pages; los datos de mercado se actualizan solos cada día hábil.

## Funciones
- **Resumen:** valor del portafolio, proyección con rango probable (Monte Carlo), próxima compra con su costo y avisos (nuevo 13F, compra pendiente, concentración, datos desactualizados).
- **Operar → Comprar:** desglose en cascada de cada compra (cambio de moneda, depósito, comisión), punto de equilibrio, costo de entrar y salir, órdenes sugeridas y registro con los valores reales.
- **Operar → Retirar:** cuánto vender para recibir un monto limpio, con lotes FIFO, ganancia ocasional (≥ 2 años) vs. renta ordinaria (< 2 años) y costos de salida.
- **Portafolio:** TIR (anualizada solo con ≥ 1 año), ganancia separada en efecto acciones y efecto dólar, comparación contra el S&P 500 con los mismos flujos, caída máxima, desvío de pesos, movimientos, resumen para la declaración y respaldo JSON/CSV.
- **Plan:** aporte fijo o % del ingreso, estrategia, selector de app con puntaje de afinidad, frecuencia, meta, retiros planeados y proyección año a año con todos los costos.
- **Deudas y punto de partida:** plan en 4 pasos (fondo inicial, deudas caras por avalancha o bola de nieve, fondo completo, invertir), conversión de tasas (E.A., M.V., N.A.M.V.) y fecha de inicio.
- **Pruebas de estrés, Portafolio Berkshire, Bitácora y Guía.**

## Arquitectura
- `index.html` + `css/app.css` (sistema de diseño, temas claro y oscuro).
- `js/app.js`: arranque y enrutador por hash. `js/views/*`: una vista por sección.
- `js/core/model.js`: estado y cálculos derivados. `js/sim.js`: motor de simulación.
- `js/lib/finance.js`: funciones puras (XIRR, lotes FIFO, valoración, retiros, plan de deudas). `store.js`: almacenamiento local validado.
- Pruebas: `npm test` (node:test, sin dependencias). El workflow no publica si fallan.

## Seguridad y privacidad
- Sin cuentas, sin servidores propios, sin rastreadores ni CDN: todo el código se sirve desde el mismo origen.
- Política de seguridad de contenido estricta (`default-src 'none'`, sin scripts ni estilos en línea), `referrer: no-referrer`.
- Los datos del usuario (plan, movimientos, deudas, notas) viven solo en `localStorage` de su navegador; todo lo importado se valida contra un esquema.
- Nunca pide credenciales de bróker ni de banco. No hay datos personales en el código.
- Acciones de GitHub fijadas por SHA y actualizadas con Dependabot; secretos solo como GitHub Secrets.
- CSV exportado protegido contra inyección de fórmulas.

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
npm test                        # pruebas del motor financiero
python scripts/update_data.py   # requiere acceso a internet
python -m http.server           # abrir http://localhost:8000
```
