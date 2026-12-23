# Compuesto · Inversión de largo plazo

Aplicación web para invertir a largo plazo en el portafolio de Berkshire Hathaway desde Colombia, con costos e impuestos reales. Sitio estático en GitHub Pages; los datos de mercado se actualizan solos cada día hábil.

## Funciones
- **Simulador (inicio):** cuánto pones al mes, por cuántos años y qué compras (BRK-B, top 5, top 10 o todo). Resultado después de costos e impuestos, con rango probable (Monte Carlo). Plegado: costos y año por año, comparador de apps, meta, retiros planeados y ajustes avanzados.
- **Portafolio:** valor en vivo, TIR, efecto acciones y efecto dólar, comparación con el S&P 500, movimientos, resumen para la declaración y respaldo.
- **Comprar y retirar:** órdenes sugeridas, costos y registro; retiro con lotes FIFO e impuestos.
- **Berkshire:** posiciones del último 13F. **Ayuda:** costos, impuestos, glosario y preguntas.

## Arquitectura
- `index.html` + `css/app.css` (sistema de diseño, temas claro y oscuro).
- `js/app.js`: arranque y enrutador por hash. `js/views/*`: una vista por sección.
- `js/core/model.js`: estado y cálculos derivados. `js/sim.js`: motor de simulación.
- `js/lib/finance.js`: funciones puras (XIRR, lotes FIFO, valoración, retiros). `store.js`: almacenamiento local validado.
- Pruebas: `npm test` (node:test, sin dependencias). El workflow no publica si fallan.

## Seguridad y privacidad
- Sin cuentas, sin servidores propios, sin rastreadores ni CDN: todo el código se sirve desde el mismo origen.
- Política de seguridad de contenido estricta (`default-src 'none'`, sin scripts ni estilos en línea), `referrer: no-referrer`.
- Los datos del usuario (simulación y movimientos) viven solo en `localStorage` de su navegador; todo lo importado se valida contra un esquema.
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
