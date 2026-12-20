#!/usr/bin/env python3
"""Cotizaciones intradía (casi en vivo) para la app.

Lee los tickers de data/portfolio.json y consulta el último precio en Tiingo (datos de IEX)
en una sola petición. Escribe data/quotes.json. Si algo falla, no escribe nada y la app
sigue usando el cierre diario. Requiere el secret TIINGO_API_KEY.
"""
import json
import math
import os
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEY = os.environ.get("TIINGO_API_KEY", "").strip()


def main():
    if not KEY:
        print("Sin TIINGO_API_KEY: no se actualizan cotizaciones.")
        return 0
    with open(os.path.join(ROOT, "data", "portfolio.json"), encoding="utf-8") as f:
        data = json.load(f)
    tickers = {h["ticker"] for h in data.get("holdings", []) if h.get("ticker") and h.get("market")}
    tickers |= set((data.get("benchmarks") or {}).keys()) | {"BRK-B", "SPY"}
    tickers = sorted(t for t in tickers if t.replace("-", "").replace(".", "").isalnum() and len(t) <= 10)
    url = "https://api.tiingo.com/iex/?" + urllib.parse.urlencode({"tickers": ",".join(t.lower() for t in tickers)})
    req = urllib.request.Request(url, headers={"Authorization": f"Token {KEY}", "Content-Type": "application/json", "User-Agent": "compuesto-quotes/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        rows = json.loads(r.read().decode())
    quotes = {}
    for q in rows if isinstance(rows, list) else []:
        t = str(q.get("ticker", "")).upper()
        price = q.get("tngoLast") or q.get("last")
        prev = q.get("prevClose")
        ts = q.get("lastSaleTimestamp") or q.get("timestamp")
        if t in tickers and isinstance(price, (int, float)) and math.isfinite(price) and price > 0:
            quotes[t] = {
                "price": round(float(price), 4),
                "prev": round(float(prev), 4) if isinstance(prev, (int, float)) and prev > 0 else None,
                "ts": str(ts)[:40] if ts else None,
            }
    if not quotes:
        print("Respuesta sin cotizaciones válidas; no se escribe nada.")
        return 0
    out = {"updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "source": "Tiingo (IEX)", "quotes": quotes}
    with open(os.path.join(ROOT, "data", "quotes.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"{len(quotes)} cotizaciones guardadas.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # noqa: BLE001
        print(f"No se pudieron actualizar cotizaciones: {e}")
        sys.exit(0)
