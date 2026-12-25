"""Nasdaq-100 constituent ticker list with live fetch + built-in fallback."""

from __future__ import annotations

import re
import urllib.request
from typing import List

# Built-in Nasdaq-100 fallback list (alphabetical, 100 tickers)
FALLBACK_NASDAQ_100: List[str] = [
    "AAPL", "ABNB", "ADBE", "ADI", "ADP", "ADSK", "AEP", "AMAT", "AMD", "AMGN",
    "AMZN", "ANSS", "APP", "ARM", "ASML", "AVGO", "AXON", "AZN", "BIIB", "BKNG",
    "BKR", "CCEP", "CDNS", "CDW", "CEG", "CHTR", "CMCSA", "COST", "CPRT", "CRWD",
    "CSCO", "CSGP", "CSX", "CTAS", "CTSH", "DASH", "DDOG", "DXCM", "EA", "EXC",
    "FANG", "FAST", "FTNT", "GEHC", "GFS", "GILD", "GOOG", "GOOGL", "HON", "IDXX",
    "INTC", "INTU", "ISRG", "KDP", "KHC", "KLAC", "LIN", "LRCX", "LULU", "MAR",
    "MCHP", "MDB", "MDLZ", "MELI", "META", "MNST", "MRVL", "MSFT", "MSTR", "MU",
    "NFLX", "NVDA", "NXPI", "ODFL", "ON", "ORLY", "PANW", "PAYX", "PCAR", "PDD",
    "PEP", "PLTR", "PYPL", "QCOM", "REGN", "ROP", "ROST", "SBUX", "SNPS", "TEAM",
    "TMUS", "TSLA", "TTD", "TTWO", "TXN", "VRSK", "VRTX", "WBD", "WDAY", "XEL",
    "ZS",
]


def fetch_nasdaq_100_tickers() -> List[str]:
    """Try fetching the latest Nasdaq-100 list from Wikipedia; fall back to built-in list."""
    url = "https://en.wikipedia.org/wiki/Nasdaq-100"
    try:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "Nasdaq100DCABot/1.0 (personal-use)"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            html = resp.read().decode("utf-8", errors="ignore")
        # Locate the constituents table by id="constituents"
        match = re.search(r'<table[^>]*id="constituents"[^>]*>(.*?)</table>', html, re.S)
        if not match:
            return list(FALLBACK_NASDAQ_100)
        table_html = match.group(1)
        rows = re.findall(r"<tr[^>]*>(.*?)</tr>", table_html, re.S)
        tickers: List[str] = []
        for row in rows[1:]:
            cells = re.findall(r"<td[^>]*>(.*?)</td>", row, re.S)
            if not cells:
                continue
            # Ticker is typically in column 0 or 1
            for col_idx in (0, 1):
                if col_idx < len(cells):
                    text = re.sub(r"<[^>]+>", "", cells[col_idx]).strip()
                    if re.fullmatch(r"[A-Z]{1,5}(\.[A-Z])?", text):
                        tickers.append(text.replace(".", "-"))
                        break
        # Deduplicate preserving order
        seen = set()
        unique = [t for t in tickers if not (t in seen or seen.add(t))]
        if 95 <= len(unique) <= 105:
            return unique
    except Exception:
        pass
    return list(FALLBACK_NASDAQ_100)
