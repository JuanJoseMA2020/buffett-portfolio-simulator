#!/usr/bin/env python3
"""
Actualiza data/portfolio.json con fuentes públicas (sin API keys):

  1. SEC EDGAR  -> último 13F-HR de Berkshire Hathaway (CIK 0001067983) y el anterior,
                   para obtener posiciones y cambios trimestrales.
  2. OpenFIGI   -> mapeo CUSIP -> ticker (fallback: company_tickers.json de la SEC por nombre).
  3. Yahoo Finance chart API (fallback: Stooq) -> precios mensuales ajustados 10 años,
                   dividendos, CAGR, volatilidad.
  4. open.er-api.com -> tipos de cambio USD -> COP/EUR/MXN/...

Solo usa la librería estándar de Python. Pensado para correr en GitHub Actions.
"""
from __future__ import annotations

import csv
import io
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "portfolio.json"
OVERRIDES = ROOT / "data" / "ticker_overrides.json"

CIK = "0001067983"
CIK_INT = "1067983"
# La SEC exige un User-Agent descriptivo. Puedes definir SEC_USER_AGENT como secret del repo.
# La SEC exige un User-Agent con nombre y correo de contacto (si no, responde 403).
# Puedes definir SEC_USER_AGENT como secret del repo, p. ej. "TuNombre tu@correo.com".
SEC_UA = os.environ.get("SEC_USER_AGENT") or (
    "BuffettPortfolioSimulator github-actions-bot@users.noreply.github.com")
BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
BENCHMARKS = ["SPY", "BRK-B"]
FX_CODES = ["COP", "EUR", "MXN", "CLP", "PEN", "ARS", "BRL", "GBP"]


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def http(url, *, ua=None, data=None, headers=None, retries=4, timeout=30):
    h = {"User-Agent": ua or SEC_UA, "Accept-Encoding": "identity", "Accept": "application/json, text/xml, */*"}
    if headers:
        h.update(headers)
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, data=data, headers=h)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            last = e
            if e.code in (404, 400, 403):
                raise
            wait = 2 ** i * (6 if e.code == 429 else 1.5)
            log(f"  HTTP {e.code} en {url} -> reintento en {wait:.0f}s")
            time.sleep(wait)
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 ** i)
    raise RuntimeError(f"Fallo al descargar {url}: {last}")


def pick_sec_ua():
    """Prueba formatos de User-Agent contra la SEC y registra la respuesta (diagnóstico de 403)."""
    global SEC_UA
    repo = os.environ.get("GITHUB_REPOSITORY", "local/buffett-portfolio-simulator")
    owner = repo.split("/")[0]
    cands = [c for c in [
        os.environ.get("SEC_USER_AGENT"),
        f"BuffettPortfolioSimulator {owner}@users.noreply.github.com",
        f"{owner} BuffettPortfolioSimulator/1.0 (+https://github.com/{repo}) {owner}@users.noreply.github.com",
        "BuffettPortfolioSimulator github-actions-bot@users.noreply.github.com",
    ] if c]
    url = f"https://data.sec.gov/submissions/CIK{CIK}.json"
    for ua in cands:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": ua, "Accept-Encoding": "identity"})
            with urllib.request.urlopen(req, timeout=30) as r:
                r.read(64)
                log(f"  SEC OK con UA #{cands.index(ua) + 1}")
                SEC_UA = ua
                return True
        except urllib.error.HTTPError as e:
            body = e.read()[:300].decode("utf-8", "replace").replace("\n", " ")
            log(f"  SEC {e.code} con UA #{cands.index(ua) + 1}: {re.sub(r'<[^>]+>', ' ', body)[:200]}")
        except Exception as e:  # noqa: BLE001
            log(f"  SEC error con UA #{cands.index(ua) + 1}: {e}")
        time.sleep(1.5)
    return False


def http_json(url, **kw):
    return json.loads(http(url, **kw).decode("utf-8"))


# ----------------------------------------------------------------------------- SEC 13F
def list_13f_filings():
    sub = http_json(f"https://data.sec.gov/submissions/CIK{CIK}.json")
    r = sub["filings"]["recent"]
    out = []
    for form, acc, fdate, rdate in zip(r["form"], r["accessionNumber"], r["filingDate"], r["reportDate"]):
        if form == "13F-HR":
            out.append({"accession": acc, "filing_date": fdate, "report_date": rdate})
    out.sort(key=lambda x: (x["report_date"], x["filing_date"]), reverse=True)
    # una presentación por trimestre (la más reciente)
    seen, uniq = set(), []
    for f in out:
        if f["report_date"] not in seen:
            seen.add(f["report_date"])
            uniq.append(f)
    return uniq


def parse_info_table(xml_bytes):
    root = ET.fromstring(xml_bytes)

    def strip(tag):
        return tag.split("}", 1)[-1]

    rows = []
    for el in root.iter():
        if strip(el.tag) != "infoTable":
            continue
        d = {}
        for c in el.iter():
            t = strip(c.tag)
            if c.text and c.text.strip():
                d[t] = c.text.strip()
        rows.append(d)
    return rows


def fetch_13f(filing):
    acc_nodash = filing["accession"].replace("-", "")
    base = f"https://www.sec.gov/Archives/edgar/data/{CIK_INT}/{acc_nodash}"
    idx = http_json(f"{base}/index.json")
    xmls = [it["name"] for it in idx["directory"]["item"] if it["name"].lower().endswith(".xml")]
    candidates = [n for n in xmls if "primary_doc" not in n.lower()] or xmls
    rows = None
    for name in candidates:
        try:
            parsed = parse_info_table(http(f"{base}/{name}"))
        except ET.ParseError:
            continue
        if parsed:
            rows = parsed
            break
        time.sleep(0.2)
    if not rows:
        raise RuntimeError(f"No se encontró la tabla de información en {base}")

    # Desde 2023 la SEC exige el valor en dólares (antes en miles).
    value_mult = 1 if filing["report_date"] >= "2022-12-31" else 1000
    agg = {}
    for r in rows:
        if r.get("putCall"):
            continue
        cusip = r.get("cusip", "").upper()
        if not cusip:
            continue
        a = agg.setdefault(cusip, {
            "cusip": cusip,
            "issuer": r.get("nameOfIssuer", "").strip(),
            "class": r.get("titleOfClass", "").strip(),
            "value_usd": 0.0,
            "shares": 0.0,
        })
        a["value_usd"] += float(r.get("value", 0) or 0) * value_mult
        if r.get("sshPrnamtType", "SH") == "SH":
            a["shares"] += float(r.get("sshPrnamt", 0) or 0)
    return list(agg.values())


# ----------------------------------------------------------------------------- CUSIP -> ticker
def load_overrides():
    if OVERRIDES.exists():
        return {k.upper(): v for k, v in json.loads(OVERRIDES.read_text()).items() if not k.startswith("_")}
    return {}


def openfigi_map(cusips):
    result = {}
    for i in range(0, len(cusips), 10):  # sin API key: máx. 10 jobs por request, 25 req/min
        chunk = cusips[i:i + 10]
        body = json.dumps([{"idType": "ID_CUSIP", "idValue": c, "exchCode": "US"} for c in chunk]).encode()
        try:
            resp = json.loads(http("https://api.openfigi.com/v3/mapping", ua=BROWSER_UA, data=body,
                                   headers={"Content-Type": "application/json"}).decode())
        except Exception as e:  # noqa: BLE001
            log(f"  OpenFIGI falló: {e}")
            break
        for c, item in zip(chunk, resp):
            data = item.get("data") or []
            eq = [d for d in data if d.get("marketSector") == "Equity" and d.get("ticker")] or data
            if eq and eq[0].get("ticker"):
                result[c] = eq[0]["ticker"].replace("/", "-").replace(".", "-").upper()
        time.sleep(2.6)
    return result


def norm_name(s):
    s = s.upper().replace("&", " AND ")
    s = re.sub(r"[^A-Z0-9 ]", " ", s)
    stop = {"INC", "CORP", "CORPORATION", "CO", "COMPANY", "LTD", "PLC", "THE", "COM", "NEW", "DEL", "HLDGS",
            "HOLDINGS", "GROUP", "SA", "NV", "AG", "CL", "CLASS", "A", "B", "C", "SHS", "LP"}
    return " ".join(w for w in s.split() if w not in stop)


def sec_name_map():
    try:
        data = http_json("https://www.sec.gov/files/company_tickers.json")
    except Exception as e:  # noqa: BLE001
        log(f"  company_tickers.json falló: {e}")
        return {}
    m = {}
    for v in data.values():
        m.setdefault(norm_name(v["title"]), v["ticker"].replace(".", "-").replace("/", "-").upper())
    return m


def resolve_tickers(holdings):
    overrides = load_overrides()
    need = [h["cusip"] for h in holdings if h["cusip"] not in overrides]
    figi = openfigi_map(need) if need else {}
    names = None
    for h in holdings:
        c = h["cusip"]
        if c in overrides:
            h["ticker"], h["ticker_source"] = overrides[c], "override"
        elif c in figi:
            h["ticker"], h["ticker_source"] = figi[c], "openfigi"
        else:
            if names is None:
                names = sec_name_map()
            t = names.get(norm_name(h["issuer"]))
            h["ticker"], h["ticker_source"] = (t, "sec-name") if t else (None, None)


# ----------------------------------------------------------------------------- precios
TIINGO_KEY = os.environ.get("TIINGO_API_KEY", "").strip()


def tiingo_monthly(ticker):
    """Tiingo (API pública documentada, plan gratuito con llave): precios mensuales ajustados + dividendos."""
    if not TIINGO_KEY:
        raise RuntimeError("sin TIINGO_API_KEY")
    today = datetime.now(timezone.utc)
    url = (f"https://api.tiingo.com/tiingo/daily/{ticker.lower()}/prices"
           f"?startDate={today.year - 10}-{today.month:02d}-01&resampleFreq=monthly")
    rows = json.loads(http(url, ua=SEC_UA, retries=2,
                           headers={"Authorization": f"Token {TIINGO_KEY}", "Content-Type": "application/json"}).decode())
    series, divs = [], []
    for r in rows:
        if r.get("adjClose") is None or r.get("close") is None:
            continue
        series.append([r["date"][:7], float(r["adjClose"]), float(r["close"])])
        if r.get("divCash"):
            divs.append((datetime.strptime(r["date"][:10], "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp(), float(r["divCash"])))
    if not series:
        raise RuntimeError("Tiingo sin datos")
    return {"series": series, "dividends": divs, "price": series[-1][2], "name": None, "source": "tiingo"}


def yahoo_monthly(ticker):
    url = (f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}"
           f"?range=10y&interval=1mo&events=div%2Csplit&includeAdjustedClose=true")
    j = json.loads(http(url, ua=BROWSER_UA, retries=1).decode())
    res = j["chart"]["result"][0]
    ts = res.get("timestamp") or []
    q = res["indicators"]
    adj = (q.get("adjclose") or [{}])[0].get("adjclose") or q["quote"][0]["close"]
    close = q["quote"][0]["close"]
    series = []
    for t, a, c in zip(ts, adj, close):
        if a is None or c is None:
            continue
        d = datetime.fromtimestamp(t, tz=timezone.utc).strftime("%Y-%m")
        if series and series[-1][0] == d:
            series[-1] = [d, a, c]
        else:
            series.append([d, a, c])
    divs = []
    for v in ((res.get("events") or {}).get("dividends") or {}).values():
        divs.append((v["date"], v["amount"]))
    price = res["meta"].get("regularMarketPrice") or (series[-1][2] if series else None)
    return {"series": series, "dividends": divs, "price": price,
            "name": res["meta"].get("longName") or res["meta"].get("shortName"), "source": "yahoo"}


def stooq_monthly(ticker):
    sym = ticker.lower().replace("-", ".") if "-" in ticker else ticker.lower()
    raw = http(f"https://stooq.com/q/d/l/?s={sym}.us&i=m", ua=BROWSER_UA, retries=1).decode()
    rows = list(csv.DictReader(io.StringIO(raw)))
    if not rows or "Close" not in rows[0]:
        raise RuntimeError("Stooq sin datos")
    series = [[r["Date"][:7], float(r["Close"]), float(r["Close"])] for r in rows if r.get("Close")]
    series = series[-121:]
    return {"series": series, "dividends": [], "price": series[-1][2], "name": None, "source": "stooq (sin dividendos)"}


def stats(px):
    s = px["series"]
    out = {"price": px["price"], "source": px["source"]}
    if len(s) < 13:
        return out
    adj = [x[1] for x in s]

    def cagr(months):
        if len(adj) <= months:
            return None
        a, b = adj[-1 - months], adj[-1]
        return (b / a) ** (12 / months) - 1 if a > 0 else None

    out["cagr_1y"] = cagr(12)
    out["cagr_3y"] = cagr(36)
    out["cagr_5y"] = cagr(60)
    out["cagr_10y"] = cagr(len(adj) - 1) if len(adj) >= 110 else None
    out["years_of_data"] = round((len(adj) - 1) / 12, 1)
    rets = [math.log(adj[i] / adj[i - 1]) for i in range(1, len(adj)) if adj[i - 1] > 0]
    if len(rets) > 2:
        m = sum(rets) / len(rets)
        out["vol_annual"] = math.sqrt(sum((r - m) ** 2 for r in rets) / (len(rets) - 1) * 12)
    now = time.time()
    ttm = sum(a for t, a in px["dividends"] if now - t <= 366 * 86400)
    out["div_yield"] = (ttm / px["price"]) if px["price"] else 0.0
    out["div_ttm"] = ttm
    return out


SOURCE_FAILS = {}  # fallos consecutivos por fuente (corta-circuito)


def fetch_prices(ticker):
    for fn in (tiingo_monthly, yahoo_monthly, stooq_monthly):
        name = fn.__name__
        if SOURCE_FAILS.get(name, 0) >= 3:
            continue
        try:
            px = fn(ticker)
            if px["series"]:
                SOURCE_FAILS[name] = 0
                return px
        except Exception as e:  # noqa: BLE001
            SOURCE_FAILS[name] = SOURCE_FAILS.get(name, 0) + 1
            log(f"  {name}({ticker}) falló: {str(e)[:160]}")
            if SOURCE_FAILS[name] == 3:
                log(f"  -> {name} desactivada en esta ejecución (3 fallos seguidos)")
    return None


# ----------------------------------------------------------------------------- FX
def fetch_fx():
    try:
        j = http_json("https://open.er-api.com/v6/latest/USD", ua=BROWSER_UA)
        if j.get("result") == "success":
            return {"base": "USD", "rates": {k: j["rates"][k] for k in FX_CODES if k in j["rates"]},
                    "as_of": j.get("time_last_update_utc"), "source": "open.er-api.com"}
    except Exception as e:  # noqa: BLE001
        log(f"  FX falló: {e}")
    return None


# ----------------------------------------------------------------------------- main
def load_sec():
    pick_sec_ua()
    filings = list_13f_filings()
    if not filings:
        raise RuntimeError("No hay 13F-HR")
    latest, prior = filings[0], (filings[1] if len(filings) > 1 else None)
    log(f"   último: {latest}")
    holdings = fetch_13f(latest)
    time.sleep(0.3)
    prior_map = {}
    if prior:
        try:
            prior_map = {h["cusip"]: h for h in fetch_13f(prior)}
        except Exception as e:  # noqa: BLE001
            log(f"   13F anterior falló: {e}")

    total = sum(h["value_usd"] for h in holdings)
    for h in holdings:
        h["weight"] = h["value_usd"] / total if total else 0
        p = prior_map.get(h["cusip"])
        if not prior_map:
            h["change"] = None
        elif not p:
            h["change"], h["shares_prev"] = "NUEVA", 0
        else:
            h["shares_prev"] = p["shares"]
            diff = h["shares"] - p["shares"]
            h["change"] = "SIN CAMBIO" if abs(diff) < 1 else ("AUMENTÓ" if diff > 0 else "REDUJO")
            h["change_pct"] = diff / p["shares"] if p["shares"] else None
    cur = {h["cusip"] for h in holdings}
    exited = [{"cusip": c, "issuer": p["issuer"], "shares_prev": p["shares"], "value_prev_usd": p["value_usd"]}
              for c, p in prior_map.items() if c not in cur]
    holdings.sort(key=lambda h: h["value_usd"], reverse=True)
    return latest, prior, holdings, exited


def main():
    previous = json.loads(OUT.read_text()) if OUT.exists() else None

    log("1) SEC EDGAR: listando 13F-HR…")
    sec_ok = True
    try:
        latest, prior, holdings, exited = load_sec()
    except Exception as e:  # noqa: BLE001
        if not previous:
            raise
        sec_ok = False
        log(f"   SEC no disponible ({e}); se reutilizan las posiciones del 13F anterior y se actualizan precios.")
        latest = {k: v for k, v in previous["filing"].items() if k not in ("url", "previous")}
        prior = previous["filing"].get("previous")
        holdings = [{k: v for k, v in h.items() if k != "market"} for h in previous["holdings"]]
        exited = previous.get("exited", [])
    total = sum(h["value_usd"] for h in holdings)

    if sec_ok:
        log("2) Resolviendo tickers…")
        resolve_tickers(holdings)

    log("3) Precios…")
    prices = {}
    tickers = sorted({h["ticker"] for h in holdings if h.get("ticker")} | set(BENCHMARKS))
    for t in tickers:
        px = fetch_prices(t)
        if px:
            prices[t] = px
        time.sleep(0.4)

    # Datos previos por ticker: si una fuente falla hoy (p. ej. límite de Tiingo), se reutilizan.
    prev_market = {h["ticker"]: h["market"] for h in (previous or {}).get("holdings", []) if h.get("ticker") and h.get("market")}
    prev_market.update((previous or {}).get("benchmarks", {}))
    prev_series = (previous or {}).get("series", {})
    stale = []

    for h in holdings:
        px = prices.get(h.get("ticker"))
        h["market"] = stats(px) if px else None
        if not px and h.get("ticker") in prev_market:
            h["market"] = {**prev_market[h["ticker"]], "stale": True}
            stale.append(h["ticker"])
        if px and not h.get("name"):
            h["name"] = px.get("name")
    benchmarks = {b: stats(prices[b]) for b in BENCHMARKS if b in prices}
    for b in BENCHMARKS:
        if b not in benchmarks and b in prev_market:
            benchmarks[b] = {**prev_market[b], "stale": True}
            stale.append(b)
    series = {t: [[d, round(a, 4), round(c, 4)] for d, a, c in px["series"]] for t, px in prices.items()}
    for t in stale:
        if t not in series and t in prev_series:
            series[t] = prev_series[t]
    if stale:
        log(f"   Reutilizando datos anteriores para: {stale}")

    log("4) FX…")
    fx = fetch_fx() or (previous or {}).get("fx")

    data = {
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "filing": {**latest, "url": f"https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={CIK}&type=13F-HR",
                   "previous": prior},
        "total_value_usd": total,
        "holdings": holdings,
        "exited": exited,
        "benchmarks": benchmarks,
        "series": series,
        "fx": fx,
        "sources": [
            "SEC EDGAR (13F-HR de Berkshire Hathaway, CIK 0001067983)",
            "OpenFIGI (CUSIP→ticker) / SEC company_tickers.json",
            "Tiingo (precios ajustados y dividendos; respaldo: Yahoo Finance, Stooq)",
            "open.er-api.com (tipos de cambio)",
        ],
    }
    missing = [h["issuer"] for h in holdings if not h.get("market")]
    if missing:
        log(f"   Sin precios para: {missing}")
    with_ticker = [h for h in holdings if h.get("ticker")]
    priced = sum(1 for h in with_ticker if h.get("market"))
    if priced < max(3, int(len(with_ticker) * 0.9)):
        raise SystemExit(f"Solo {priced}/{len(with_ticker)} posiciones con precio; no se sobrescribe el archivo.")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    log(f"OK -> {OUT} ({len(holdings)} posiciones, {len(prices)} series)")


if __name__ == "__main__":
    main()
