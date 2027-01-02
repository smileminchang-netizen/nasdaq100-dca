"""Wall Street Macro Guardrails (3 Proven Signals + Factual Macro Board),
Financial News Aggregator (15-20 articles) with Optional Gemini Free-Tier Summarization,
and Auto-Subscribing Google/Apple Calendar (.ics) Generator.

Uses ONLY Python stdlib (urllib, xml, json, concurrent.futures) so it runs seamlessly
both in GitHub Actions and locally without extra pip dependencies.
"""

from __future__ import annotations

import email.utils
import html
import json
import os
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"

# Official-pattern 2027-2028 FOMC decision dates & US CPI release dates
FOMC_DATES_BY_YEAR = {
    2027: [
        ("2027-01-27", "연준 FOMC 금리결정"),
        ("2027-03-17", "연준 FOMC 금리결정 · 점도표"),
        ("2027-04-28", "연준 FOMC 금리결정"),
        ("2027-06-16", "연준 FOMC 금리결정 · 점도표"),
        ("2027-07-28", "연준 FOMC 금리결정"),
        ("2027-09-15", "연준 FOMC 금리결정 · 점도표"),
        ("2027-10-27", "연준 FOMC 금리결정"),
        ("2027-12-08", "연준 FOMC 금리결정 · 점도표"),
    ],
    2028: [
        ("2028-01-26", "연준 FOMC 금리결정"),
        ("2028-03-15", "연준 FOMC 금리결정 · 점도표"),
        ("2028-04-26", "연준 FOMC 금리결정"),
        ("2028-06-14", "연준 FOMC 금리결정 · 점도표"),
        ("2028-07-26", "연준 FOMC 금리결정"),
        ("2028-09-20", "연준 FOMC 금리결정 · 점도표"),
        ("2028-11-01", "연준 FOMC 금리결정"),
        ("2028-12-13", "연준 FOMC 금리결정 · 점도표"),
    ],
}

# Strictly curated reputable US financial & major news outlets (domain -> clean display label)
TRUSTED_US_DOMAINS: Dict[str, str] = {
    "reuters.com": "Reuters",
    "bloomberg.com": "Bloomberg",
    "wsj.com": "WSJ",
    "cnbc.com": "CNBC",
    "barrons.com": "Barron's",
    "marketwatch.com": "MarketWatch",
    "apnews.com": "AP News",
    "ft.com": "Financial Times",
    "nytimes.com": "NYT",
    "washingtonpost.com": "Washington Post",
    "finance.yahoo.com": "Yahoo Finance",
    "investors.com": "IBD",
    "fortune.com": "Fortune",
    "forbes.com": "Forbes",
    "morningstar.com": "Morningstar",
    "cnn.com": "CNN Business",
    "axios.com": "Axios",
    "techcrunch.com": "TechCrunch",
}

TRUSTED_US_SOURCE_ALIASES: Dict[str, str] = {
    "reuters": "Reuters",
    "bloomberg": "Bloomberg",
    "bloomberg.com": "Bloomberg",
    "bloomberg news": "Bloomberg",
    "the wall street journal": "WSJ",
    "wall street journal": "WSJ",
    "wsj": "WSJ",
    "cnbc": "CNBC",
    "barron's": "Barron's",
    "barrons": "Barron's",
    "marketwatch": "MarketWatch",
    "associated press": "AP News",
    "ap news": "AP News",
    "the associated press": "AP News",
    "financial times": "Financial Times",
    "the new york times": "NYT",
    "new york times": "NYT",
    "the washington post": "Washington Post",
    "washington post": "Washington Post",
    "yahoo finance": "Yahoo Finance",
    "investor's business daily": "IBD",
    "fortune": "Fortune",
    "forbes": "Forbes",
    "morningstar": "Morningstar",
    "cnn": "CNN Business",
    "cnn business": "CNN Business",
    "axios": "Axios",
    "techcrunch": "TechCrunch",
}

_GNEWS_SITES_CORE = "site:reuters.com+OR+site:bloomberg.com+OR+site:wsj.com+OR+site:cnbc.com+OR+site:barrons.com+OR+site:marketwatch.com+OR+site:apnews.com+OR+site:ft.com+OR+site:nytimes.com"

# Direct official US publisher RSS feeds (pure markets/economy/tech) + US Google News site-filtered feeds
NEWS_FEEDS: List[Tuple[str, str, Optional[str]]] = [
    # Direct official RSS feeds (preferred: direct publisher article links)
    ("macro", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258", "CNBC"),
    ("market", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664", "CNBC"),
    ("tech", "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19854910", "CNBC"),
    ("market", "https://feeds.content.dowjones.io/public/rss/mw_marketpulse", "MarketWatch"),
    ("macro", "https://feeds.content.dowjones.io/public/rss/RSSMarketsMain", "WSJ"),
    ("tech", "https://feeds.content.dowjones.io/public/rss/RSSWSJD", "WSJ"),
    ("macro", "https://rss.nytimes.com/services/xml/rss/nyt/Economy.xml", "NYT"),
    # US Google News RSS strictly filtered to top-tier US outlets (captures Reuters, Bloomberg, Barron's, AP, FT)
    ("macro", f"https://news.google.com/rss/search?q=(Federal+Reserve+OR+FOMC+OR+CPI+OR+inflation+OR+interest+rates)+({_GNEWS_SITES_CORE})&hl=en-US&gl=US&ceid=US:en", None),
    ("tech", f"https://news.google.com/rss/search?q=(Nasdaq+OR+Nvidia+OR+Apple+OR+Microsoft+OR+semiconductor+OR+AI+stocks)+({_GNEWS_SITES_CORE})&hl=en-US&gl=US&ceid=US:en", None),
    ("fx", f"https://news.google.com/rss/search?q=(Treasury+yield+OR+10-year+yield+OR+US+dollar+OR+bond+market+OR+tariffs)+({_GNEWS_SITES_CORE})&hl=en-US&gl=US&ceid=US:en", None),
    ("market", f"https://news.google.com/rss/search?q=(S%26P+500+OR+Wall+Street+OR+ETF+OR+dividend+OR+stock+market)+({_GNEWS_SITES_CORE})&hl=en-US&gl=US&ceid=US:en", None),
]

_LIFESTYLE_FLUFF_RE = re.compile(
    r"\b(my husband|my wife|my brother|my sister|my mother|my father|my parents|my son|my daughter|"
    r"forever home|inheritance|dolly parton|divorce|wedding|dream .* job|how to land|dating|recipe|"
    r"horoscope|celebrity|vacation|road trip|college kids|prada|wikipedia edits|millennial governors|"
    r"air taxis|tourists|somalia|humanlike rights)\b",
    re.IGNORECASE,
)

_FINANCE_RELEVANCE_RE = re.compile(
    r"\b(fed|federal reserve|fomc|cpi|pce|inflation|interest rate|rates|yield|treasury|bond|"
    r"stock|stocks|s&p|nasdaq|dow|etf|dividend|nvidia|tesla|apple|microsoft|alphabet|google|"
    r"amazon|meta|broadcom|semiconductor|chip|ai|bank|oil|gold|dollar|tariff|tariffs|earnings|"
    r"wall street|market|markets|economy|economic|recession|gdp|jobs|payroll|ipo|repo|"
    r"central bank|investor|investors|bull|bear|rally|selloff|sell-off|deliveries|revenue|profit)\b",
    re.IGNORECASE,
)


def _http_get_text(url: str, timeout: int = 12) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def _fetch_yahoo_closes(symbol: str, range_str: str = "6mo") -> List[float]:
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(symbol)}?range={range_str}&interval=1d"
    raw = json.loads(_http_get_text(url, timeout=10))
    res = (raw.get("chart") or {}).get("result") or []
    if not res:
        return []
    closes = (((res[0].get("indicators") or {}).get("quote") or [{}])[0].get("close")) or []
    return [float(c) for c in closes if c is not None and c > 0]


def _pct_change(series: List[float], lookback: int = 21) -> Optional[float]:
    if len(series) < 2:
        return None
    idx = max(0, len(series) - 1 - lookback)
    base = series[idx]
    if base <= 0:
        return None
    return round(((series[-1] / base) - 1.0) * 100.0, 2)


def _ratio_series(a: List[float], b: List[float]) -> List[float]:
    n = min(len(a), len(b))
    if n < 2:
        return []
    return [a[-n + i] / b[-n + i] for i in range(n) if b[-n + i] > 0]


def fetch_wallstreet_macro(
    macro_dict: Dict, fx_band_5y: Dict, stocks_list: List[Dict]
) -> Dict:
    """Fetch Wall Street macro series & compute ONLY the 3 empirically grounded guardrails
    plus a transparent factual macro board (never mixed into arbitrary scores).
    """
    symbols = ["^VIX", "^VIX3M", "HYG", "IEF", "^TNX", "^IRX", "DX-Y.NYB", "CL=F", "HG=F", "GLD", "SOXX", "QQQ", "IWM", "SCHD"]
    series_map: Dict[str, List[float]] = {}

    with ThreadPoolExecutor(max_workers=8) as pool:
        futs = {pool.submit(_fetch_yahoo_closes, sym, "6mo"): sym for sym in symbols}
        for fut in as_completed(futs):
            sym = futs[fut]
            try:
                series_map[sym] = fut.result()
            except Exception:
                series_map[sym] = []

    def last(sym: str) -> Optional[float]:
        arr = series_map.get(sym) or []
        return round(arr[-1], 3) if arr else None

    vix = last("^VIX")
    vix3m = last("^VIX3M")
    vix_ratio = round(vix / vix3m, 3) if (vix and vix3m and vix3m > 0) else None

    hyg_ief = _ratio_series(series_map.get("HYG", []), series_map.get("IEF", []))
    hyg_ief_ma50_gap = None
    hyg_ief_1m = _pct_change(hyg_ief, 21)
    if len(hyg_ief) >= 20:
        ma_win = hyg_ief[-min(50, len(hyg_ief)):]
        ma50 = sum(ma_win) / len(ma_win)
        if ma50 > 0:
            hyg_ief_ma50_gap = round(((hyg_ief[-1] / ma50) - 1.0) * 100.0, 2)

    us10y = last("^TNX")
    us3m = last("^IRX")
    spread_10y3m = round(us10y - us3m, 2) if (us10y is not None and us3m is not None) else None
    us10y_1m_bp = None
    tnx_arr = series_map.get("^TNX") or []
    if len(tnx_arr) >= 22:
        us10y_1m_bp = round((tnx_arr[-1] - tnx_arr[-22]) * 100)

    dxy = last("DX-Y.NYB")
    dxy_1m = _pct_change(series_map.get("DX-Y.NYB", []), 21)
    wti = last("CL=F")
    wti_1m = _pct_change(series_map.get("CL=F", []), 21)

    cu_au = _ratio_series(series_map.get("HG=F", []), series_map.get("GLD", []))
    cu_au_1m = _pct_change(cu_au, 21)
    soxx_qqq = _ratio_series(series_map.get("SOXX", []), series_map.get("QQQ", []))
    soxx_qqq_1m = _pct_change(soxx_qqq, 21)
    iwm_qqq = _ratio_series(series_map.get("IWM", []), series_map.get("QQQ", []))
    iwm_qqq_1m = _pct_change(iwm_qqq, 21)
    qqq_schd = _ratio_series(series_map.get("QQQ", []), series_map.get("SCHD", []))
    qqq_schd_3m = _pct_change(qqq_schd, 63)

    # Nasdaq-100 internal breadth (stocks above 1M positive or drawdown > -10%)
    valid_stocks = [s for s in (stocks_list or []) if isinstance(s, dict)]
    n100_healthy = sum(1 for s in valid_stocks if ((s.get("raw_metrics") or {}).get("drawdown_52w_pct") or -50) > -15)
    breadth_pct = round((n100_healthy / len(valid_stocks)) * 100, 1) if valid_stocks else None

    # ------------------------------------------------------------------
    # 3 Proven Guardrails (Transparent fixed criteria — zero black-box soup)
    # ------------------------------------------------------------------
    vxn = float(macro_dict.get("vxn") or 20.0)
    qqq_gap = float(macro_dict.get("qqq_ma200_gap") or 0.0)  # decimal e.g. +0.08
    qqq_gap_pct = round(qqq_gap * 100.0, 1)

    # 1) QLD Leverage Guard (Leverage for the Long Run: QQQ 200MA + VXN)
    if qqq_gap < 0 and vxn >= 30:
        qld_status = "red"
        qld_badge = "방어"
        qld_msg = "QQQ 200일선 아래 + 고변동성 — QLD 추격 매수는 쉬고 현금·QQQM 위주로 보세요."
    elif qqq_gap < 0 or vxn >= 24:
        qld_status = "yellow"
        qld_badge = "주의"
        qld_msg = "변동성이 다소 높거나 200일선 부근 — QLD는 무리하지 말고 천천히 분할하세요."
    else:
        qld_status = "green"
        qld_badge = "정상"
        qld_msg = "QQQ 200일선 위 · 변동성 안정 — QQQM·QLD 계획대로 적립하기 좋아요."

    # 2) Market Stress Guard (VIX/VIX3M > 1.0 inversion + HYG/IEF 50MA breakdown)
    vix_inv = vix_ratio is not None and vix_ratio >= 1.0
    credit_weak = hyg_ief_ma50_gap is not None and hyg_ief_ma50_gap <= -1.5
    if vix_inv and credit_weak:
        stress_status = "red"
        stress_badge = "패닉·경색"
        stress_msg = "단기 공포 역전 + 회사채 약세 — DC·ISA 파킹 유지, 급락 시에만 천천히 분할하세요."
    elif vix_inv or credit_weak:
        stress_status = "yellow"
        stress_badge = "경계"
        stress_msg = "단기 변동성이나 신용 경계 신호 — 목돈 한 번에 넣지 말고 분할을 지키세요."
    else:
        stress_status = "green"
        stress_badge = "안정"
        stress_msg = "변동성 구조 · 회사채 모두 안정 — 정해둔 분할 일정대로 진행해도 무방해요."

    # 3) USD/KRW 5Y Percentile Guard
    fx_cur = float((fx_band_5y or {}).get("current") or 1350.0)
    fx_pct = float((fx_band_5y or {}).get("percentile_5y") if (fx_band_5y or {}).get("percentile_5y") is not None else 50.0)
    if fx_pct >= 80:
        fx_status = "red"
        fx_badge = "고환율"
        fx_msg = "5년 상위 20% 고환율 — 달러 환전은 아끼고 원화 ISA·연금 계좌부터 채우는 게 유리해요."
    elif fx_pct <= 20:
        fx_status = "green"
        fx_badge = "저환율"
        fx_msg = "5년 하위 20% 저환율 — 해외 직투용 달러를 미리 조금씩 환전해 두기 좋아요."
    else:
        fx_status = "yellow"
        fx_badge = "평균권"
        fx_msg = "5년 평균 환율대 — 평소 계획대로 나눠서 환전하면 됩니다."

    guardrails = [
        {
            "id": "qld",
            "title": "QLD 레버리지 가드",
            "status": qld_status,
            "badge": qld_badge,
            "metric": f"QQQ 200MA {qqq_gap_pct:+.1f}% · VXN {vxn:.1f}",
            "message": qld_msg,
            "basis": "QQQ 200일선 + VXN (Leverage for the Long Run 기준)",
        },
        {
            "id": "stress",
            "title": "시장 스트레스 · 신용",
            "status": stress_status,
            "badge": stress_badge,
            "metric": (
                f"VIX/3M {vix_ratio:.2f}" if vix_ratio is not None else "VIX/3M -"
            ) + (
                f" · HYG/IEF {hyg_ief_ma50_gap:+.1f}%" if hyg_ief_ma50_gap is not None else ""
            ),
            "message": stress_msg,
            "basis": "VIX 기간구조 역전(1.0+) + 하이일드 채권 50일선",
        },
        {
            "id": "fx",
            "title": "원/달러 환율 위치",
            "status": fx_status,
            "badge": fx_badge,
            "metric": f"₩{round(fx_cur):,} (5년 {round(fx_pct)}% 위치)",
            "message": fx_msg,
            "basis": "최근 5년 원/달러 상대 백분위",
        },
    ]

    # Factual Wall Street Macro Board (Pure data — NEVER mixed into guardrail judgments)
    fact_indicators = [
        {
            "name": "미국 10년물 금리",
            "value": f"{us10y:.2f}%" if us10y is not None else "-",
            "delta": f"1M {us10y_1m_bp:+d}bp" if us10y_1m_bp is not None else "-",
            "tone": "neutral",
        },
        {
            "name": "장단기 금리차 (10Y-3M)",
            "value": f"{spread_10y3m:+.2f}%p" if spread_10y3m is not None else "-",
            "delta": "정상" if (spread_10y3m is not None and spread_10y3m >= 0) else "역전",
            "tone": "neutral",
        },
        {
            "name": "달러인덱스 (DXY)",
            "value": f"{dxy:.1f}" if dxy is not None else "-",
            "delta": f"1M {dxy_1m:+.1f}%" if dxy_1m is not None else "-",
            "tone": "neutral",
        },
        {
            "name": "국제유가 (WTI)",
            "value": f"${wti:.1f}" if wti is not None else "-",
            "delta": f"1M {wti_1m:+.1f}%" if wti_1m is not None else "-",
            "tone": "neutral",
        },
        {
            "name": "구리 / 금 비율",
            "value": f"1M {cu_au_1m:+.1f}%" if cu_au_1m is not None else "-",
            "delta": "경기 선호" if (cu_au_1m is not None and cu_au_1m >= 0) else "안전 선호",
            "tone": "neutral",
        },
        {
            "name": "반도체 선행 (SOXX/QQQ)",
            "value": f"1M {soxx_qqq_1m:+.1f}%" if soxx_qqq_1m is not None else "-",
            "delta": "반도체 강세" if (soxx_qqq_1m is not None and soxx_qqq_1m >= 0) else "반도체 약세",
            "tone": "neutral",
        },
        {
            "name": "중소형주 (IWM/QQQ)",
            "value": f"1M {iwm_qqq_1m:+.1f}%" if iwm_qqq_1m is not None else "-",
            "delta": "확산장" if (iwm_qqq_1m is not None and iwm_qqq_1m >= 0) else "빅테크 쏠림",
            "tone": "neutral",
        },
        {
            "name": "성장 vs 배당 (QQQ/SCHD)",
            "value": f"3M {qqq_schd_3m:+.1f}%" if qqq_schd_3m is not None else "-",
            "delta": "성장 우위" if (qqq_schd_3m is not None and qqq_schd_3m >= 0) else "배당 우위",
            "tone": "neutral",
        },
        {
            "name": "나스닥100 건강 종목 비율",
            "value": f"{breadth_pct:.0f}%" if breadth_pct is not None else "-",
            "delta": f"고점대비 -15% 이내",
            "tone": "neutral",
        },
    ]

    return {
        "guardrails": guardrails,
        "fact_indicators": fact_indicators,
        "raw": {
            "vix": vix,
            "vix3m": vix3m,
            "vix_vix3m_ratio": vix_ratio,
            "hyg_ief_ma50_gap_pct": hyg_ief_ma50_gap,
            "hyg_ief_1m_pct": hyg_ief_1m,
            "us10y_pct": us10y,
            "us3m_pct": us3m,
            "spread_10y3m": spread_10y3m,
            "dxy": dxy,
            "wti_oil": wti,
            "breadth_pct": breadth_pct,
        },
    }


def _strip_html(raw: str) -> str:
    txt = html.unescape(raw or "")
    txt = re.sub(r"<[^>]+>", " ", txt)
    txt = re.sub(r"\s+", " ", txt).strip()
    return txt


def _extract_host(url: str) -> str:
    try:
        host = (urllib.parse.urlparse(url).hostname or "").lower()
        return host[4:] if host.startswith("www.") else host
    except Exception:
        return ""


def _match_trusted_us_source(
    source_name: str, source_url: str, link: str, forced_source: Optional[str] = None
) -> Optional[str]:
    """Return canonical US outlet display name ONLY if article belongs to a trusted US outlet."""
    if forced_source:
        return forced_source

    for candidate_url in (source_url, link):
        host = _extract_host(candidate_url)
        if not host or host.endswith("news.google.com"):
            continue
        for dom, label in TRUSTED_US_DOMAINS.items():
            if host == dom or host.endswith(f".{dom}"):
                return label

    norm_src = re.sub(r"\s+", " ", (source_name or "").strip()).lower()
    if norm_src in TRUSTED_US_SOURCE_ALIASES:
        return TRUSTED_US_SOURCE_ALIASES[norm_src]

    return None


def _has_korean(text: str) -> bool:
    return bool(re.search(r"[가-힣]", text or ""))


def _clean_complete_snippet(desc: str, max_len: int = 240) -> str:
    """Trim English/Korean description cleanly at sentence or word boundary (never mid-word)."""
    txt = re.sub(r"\s+", " ", (desc or "")).strip()
    if len(txt) <= max_len:
        return txt
    cut = txt[:max_len]
    # Prefer ending at a full sentence punctuation within the latter half
    for punct in (". ", "! ", "? ", "다. ", "요. "):
        idx = cut.rfind(punct)
        if idx >= int(max_len * 0.45):
            return cut[: idx + len(punct) - 1].strip()
    # Otherwise cut cleanly at last whitespace
    sp = cut.rfind(" ")
    if sp >= int(max_len * 0.5):
        return cut[:sp].rstrip(" ,;:-") + "…"
    return cut.rstrip(" ,;:-") + "…"


def _translate_google_gtx(text: str, timeout: int = 12) -> str:
    url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ko&dt=t"
    body = urllib.parse.urlencode({"q": text[:1800]}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={"User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded;charset=utf-8"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
    data = json.loads(raw)
    if isinstance(data, list) and data and isinstance(data[0], list):
        out = "".join(
            str(seg[0]) for seg in data[0] if isinstance(seg, list) and seg and seg[0]
        ).strip()
        if out and _has_korean(out):
            return out
    return ""


def _translate_google_mobile(text: str, timeout: int = 12) -> str:
    url = f"https://translate.google.com/m?sl=en&tl=ko&q={urllib.parse.quote(text[:1500])}"
    page = _http_get_text(url, timeout=timeout)
    m = re.search(r'<div[^>]*class="result-container"[^>]*>(.*?)</div>', page, re.DOTALL | re.IGNORECASE)
    if m:
        raw = html.unescape(m.group(1))
        raw = re.sub(r"<br\s*/?>", "\n", raw, flags=re.IGNORECASE)
        raw = re.sub(r"<[^>]+>", "", raw)
        out = "\n".join(re.sub(r"[ \t]+", " ", ln).strip() for ln in raw.splitlines() if ln.strip()).strip()
        if out and _has_korean(out):
            return out
    return ""


def _translate_mymemory(text: str, timeout: int = 10) -> str:
    url = (
        "https://api.mymemory.translated.net/get"
        f"?q={urllib.parse.quote(text[:460])}&langpair=en|ko&de=nasdaq100-dca@users.noreply.github.com"
    )
    raw = _http_get_text(url, timeout=timeout)
    data = json.loads(raw)
    out = str(((data.get("responseData") or {}).get("translatedText")) or "").strip()
    if out and _has_korean(out) and "MYMEMORY WARNING" not in out.upper():
        return out
    return ""


def _translate_lingva(text: str, timeout: int = 10) -> str:
    q = urllib.parse.quote(text[:460], safe="")
    for host in ("https://lingva.ml", "https://lingva.lunar.icu"):
        try:
            raw = _http_get_text(f"{host}/api/v1/en/ko/{q}", timeout=timeout)
            data = json.loads(raw)
            out = str(data.get("translation") or "").strip()
            if out and _has_korean(out):
                return out
        except Exception:
            continue
    return ""


def _translate_en_to_ko_free(text: str) -> str:
    """Translate English text to Korean using multi-provider fallback (MyMemory 50k/day -> Lingva -> Google)."""
    clean = re.sub(r"\s+", " ", (text or "")).strip()
    if not clean or _has_korean(clean):
        return clean
    for fn in (_translate_mymemory, _translate_lingva, _translate_google_gtx, _translate_google_mobile):
        try:
            res = fn(clean)
            if res and _has_korean(res):
                return re.sub(r"\s+", " ", res).strip()
        except Exception:
            continue
    return clean


def _translate_batch_lines(lines: List[str]) -> List[str]:
    """Translate a batch of English lines to Korean using Google batched chunks first, falling back cleanly to MyMemory/Lingva."""
    if not lines:
        return []

    chunks: List[Tuple[int, List[str]]] = []
    cur: List[str] = []
    cur_len = 0
    start_idx = 0
    for i, ln in enumerate(lines):
        item = re.sub(r"\s+", " ", (ln or "")).strip()
        if cur and cur_len + len(item) + 1 > 1100:
            chunks.append((start_idx, cur))
            cur = [item]
            cur_len = len(item)
            start_idx = i
        else:
            cur.append(item)
            cur_len += len(item) + 1
    if cur:
        chunks.append((start_idx, cur))

    results = list(lines)
    google_blocked = False
    pending_single: List[Tuple[int, str]] = []
    for base_idx, chunk in chunks:
        joined = "\n".join(chunk)
        translated_block = ""
        if not google_blocked:
            for fn in (_translate_google_gtx, _translate_google_mobile):
                try:
                    cand = fn(joined)
                    if cand and _has_korean(cand):
                        parts = [p.strip() for p in cand.splitlines() if p.strip()]
                        if len(parts) == len(chunk):
                            translated_block = cand
                            for offset, p in enumerate(parts):
                                results[base_idx + offset] = p
                            break
                except Exception as exc:
                    print(f"      [Briefing] {fn.__name__} batch error: {exc}")
                    continue
            if not translated_block:
                google_blocked = True
        if not translated_block:
            for offset, item in enumerate(chunk):
                if item and not _has_korean(item):
                    pending_single.append((base_idx + offset, item))

    if pending_single:
        with ThreadPoolExecutor(max_workers=4) as ex:
            futs = {ex.submit(_translate_en_to_ko_free, txt): idx for idx, txt in pending_single}
            for fut in as_completed(futs):
                idx = futs[fut]
                try:
                    ko = fut.result()
                    if ko:
                        results[idx] = ko
                except Exception:
                    pass
    return results


_BODY_NOISE_RE = re.compile(
    r"(cookie|subscribe|subscription|sign up|newsletter|all rights reserved|copyright\s*©|"
    r"privacy policy|terms of use|terms of service|got a confidential news tip|watch live|"
    r"download the .* app|follow us on|share this article|read more:|related:|"
    r"advertisement|already a subscriber|create a free account|log in to|register now|"
    r"data is a real-time snapshot|global business and financial news|stock quotes, and market data)",
    re.IGNORECASE,
)


def _split_long_paragraph_en(text: str, max_len: int = 380) -> List[str]:
    clean = re.sub(r"\s+", " ", (text or "")).strip()
    if not clean:
        return []
    if len(clean) <= max_len:
        return [clean]
    # Split cleanly by sentences into <=max_len chunks
    sentences = re.split(r"(?<=[.!?])\s+", clean)
    out: List[str] = []
    cur = ""
    for sent in sentences:
        if cur and len(cur) + len(sent) + 1 > max_len:
            out.append(cur)
            cur = sent[:max_len]
        else:
            cur = f"{cur} {sent}".strip() if cur else sent[:max_len]
    if cur:
        out.append(cur)
    return out


def _extract_article_paragraphs_en(url: str, timeout: int = 8) -> List[str]:
    """Fetch a direct US publisher article page and extract up to 6 clean English body paragraphs."""
    host = _extract_host(url)
    if not host or "news.google.com" in host:
        return []
    try:
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": UA,
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.9",
            },
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            ctype = (resp.headers.get("Content-Type") or "").lower()
            if "html" not in ctype and "xml" not in ctype:
                return []
            page = resp.read(1_200_000).decode("utf-8", errors="replace")
    except Exception:
        return []

    raw_paras: List[str] = []

    # 0) CNBC-specific Key Points + ArticleBody groups (high-value open US finance articles)
    if "cnbc.com" in host:
        kp_m = re.search(r'class="[^"]*RenderKeyPoints-list[^"]*"[^>]*>(.*?)</ul>', page, re.DOTALL | re.IGNORECASE)
        if kp_m:
            for lm in re.finditer(r"<li\b[^>]*>(.*?)</li>", kp_m.group(1), re.DOTALL | re.IGNORECASE):
                txt = _strip_html(lm.group(1))
                if 25 <= len(txt) <= 360 and not _BODY_NOISE_RE.search(txt):
                    raw_paras.append(f"• {txt}")
        ab_idx = page.find("ArticleBody-articleBody")
        if ab_idx > 0:
            ab_slice = page[ab_idx : ab_idx + 120_000]
            # Stop before footer/related/sidebar sections if present
            for stop_marker in ("RelatedContent-", "PageFooter-", "Outbrain-", "Taboola-"):
                s_idx = ab_slice.find(stop_marker)
                if s_idx > 300:
                    ab_slice = ab_slice[:s_idx]
            ab_slice = re.sub(r"<(script|style|nav|footer|aside|figcaption|noscript)\b[^>]*>.*?</\1>", " ", ab_slice, flags=re.DOTALL | re.IGNORECASE)
            for pm in re.finditer(r"<p\b[^>]*>(.*?)</p>", ab_slice, re.DOTALL | re.IGNORECASE):
                txt = _strip_html(pm.group(1))
                if len(txt) < 50 or len(txt) > 1200 or _BODY_NOISE_RE.search(txt):
                    continue
                raw_paras.extend(_split_long_paragraph_en(txt, 380))
                if len(raw_paras) >= 7:
                    break

    # 1) Try JSON-LD articleBody (often full clean prose on AP, MarketWatch, etc.)
    if len(raw_paras) < 3:
        for m in re.finditer(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', page, re.DOTALL | re.IGNORECASE):
            try:
                blob = json.loads(m.group(1).strip())
            except Exception:
                continue
            nodes = blob if isinstance(blob, list) else [blob]
            for node in nodes:
                if not isinstance(node, dict):
                    continue
                graph = node.get("@graph") if isinstance(node.get("@graph"), list) else [node]
                for item in graph:
                    if not isinstance(item, dict):
                        continue
                    body = item.get("articleBody")
                    if isinstance(body, str) and len(body.strip()) > 120:
                        for part in re.split(r"\n{2,}|\r\n\r\n", body.strip()):
                            cleaned = _strip_html(part)
                            if len(cleaned) >= 45 and not _BODY_NOISE_RE.search(cleaned):
                                raw_paras.extend(_split_long_paragraph_en(cleaned, 380))
                        if len(raw_paras) >= 3:
                            break
                if len(raw_paras) >= 3:
                    break
            if len(raw_paras) >= 3:
                break

    # 2) Fallback: extract <p> tags inside <article> or <main>
    if len(raw_paras) < 2:
        scope = page
        for pat in (
            r"<article\b[^>]*>(.*)</article>",
            r"<main\b[^>]*>(.*)</main>",
        ):
            m = re.search(pat, page, re.DOTALL | re.IGNORECASE)
            if m and len(m.group(1)) > 200:
                scope = m.group(1)[:150_000]
                break
        scope = re.sub(r"<(script|style|nav|footer|aside|header|figcaption|noscript)\b[^>]*>.*?</\1>", " ", scope, flags=re.DOTALL | re.IGNORECASE)
        for pm in re.finditer(r"<p\b[^>]*>(.*?)</p>", scope, re.DOTALL | re.IGNORECASE):
            txt = _strip_html(pm.group(1))
            if len(txt) < 55 or len(txt) > 1200:
                continue
            if _BODY_NOISE_RE.search(txt):
                continue
            raw_paras.extend(_split_long_paragraph_en(txt, 380))
            if len(raw_paras) >= 7:
                break

    # 3) Fallback: og:description / meta description
    if not raw_paras:
        for pat in (
            r'<meta[^>]+property=["\']og:description["\'][^>]+content=["\']([^"\']+)["\']',
            r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:description["\']',
            r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']+)["\']',
        ):
            m = re.search(pat, page, re.IGNORECASE)
            if m:
                txt = _strip_html(m.group(1))
                if len(txt) >= 40 and not _BODY_NOISE_RE.search(txt):
                    raw_paras.append(_clean_complete_snippet(txt, 380))
                    break

    # Deduplicate paragraphs while preserving order, cap at 7 paragraphs
    dedup: List[str] = []
    seen = set()
    for p in raw_paras:
        key = re.sub(r"[^a-zA-Z0-9]", "", p)[:40].lower()
        if not key or key in seen:
            continue
        seen.add(key)
        dedup.append(p)
        if len(dedup) >= 7:
            break
    return dedup


def _enrich_articles_body_ko(articles: List[Dict]) -> None:
    """Fetch & translate up to 6 Korean body paragraphs per direct article for the in-app/Safari Korean reader."""
    if not articles:
        return

    direct_idxs = [i for i, a in enumerate(articles) if a.get("is_direct")]
    if not direct_idxs:
        return

    extracted: Dict[int, List[str]] = {}
    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(_extract_article_paragraphs_en, articles[i]["link"]): i for i in direct_idxs}
        for fut in as_completed(futs):
            idx = futs[fut]
            try:
                paras = fut.result() or []
                if paras:
                    extracted[idx] = paras
            except Exception:
                pass

    if not extracted:
        return

    flat_lines: List[str] = []
    slices: List[Tuple[int, int, int]] = []
    for idx in sorted(extracted.keys()):
        paras = extracted[idx]
        start = len(flat_lines)
        flat_lines.extend(paras)
        slices.append((idx, start, len(flat_lines)))

    ko_lines = _translate_batch_lines(flat_lines)
    rich_cnt = 0
    for idx, start, end in slices:
        ko_paras = [p.strip() for p in ko_lines[start:end] if p and _has_korean(p)]
        if ko_paras:
            articles[idx]["body_ko"] = ko_paras
            rich_cnt += 1
            if not articles[idx].get("summary"):
                articles[idx]["summary"] = _clean_complete_snippet(ko_paras[0], 115)

    print(f"      [Briefing] Built Korean translated article bodies for {rich_cnt}/{len(articles)} articles.")


def _translate_articles_fallback_ko(articles: List[Dict]) -> None:
    """Ensure every article has a Korean title and clean Korean 1-line summary even without GEMINI_API_KEY."""
    if not articles:
        return

    need_title_idxs = [i for i, a in enumerate(articles) if not _has_korean(a.get("title") or "")]
    if need_title_idxs:
        src_titles = [articles[i].get("title_en") or articles[i].get("title") or "" for i in need_title_idxs]
        ko_titles = _translate_batch_lines(src_titles)
        for idx, ko_t in zip(need_title_idxs, ko_titles):
            if _has_korean(ko_t):
                articles[idx]["title"] = ko_t

    need_sum_idxs = [
        i for i, a in enumerate(articles)
        if (a.get("snippet") or a.get("summary")) and not _has_korean(a.get("summary") or "")
    ]
    if need_sum_idxs:
        src_sums = [articles[i].get("snippet") or articles[i].get("summary") or "" for i in need_sum_idxs]
        ko_sums = _translate_batch_lines(src_sums)
        for idx, ko_s in zip(need_sum_idxs, ko_sums):
            if _has_korean(ko_s):
                norm_t = re.sub(r"[^0-9a-zA-Z가-힣]", "", articles[idx]["title"])[:18]
                norm_s = re.sub(r"[^0-9a-zA-Z가-힣]", "", ko_s)[:18]
                if norm_t and norm_s and norm_t == norm_s and len(ko_s) <= len(articles[idx]["title"]) + 15:
                    articles[idx]["summary"] = ""
                else:
                    articles[idx]["summary"] = _clean_complete_snippet(ko_s, 115)

    ko_cnt = sum(1 for a in articles if _has_korean(a.get("title") or ""))
    print(f"      [Briefing] Translated {ko_cnt}/{len(articles)} US news headlines to Korean.")


def _fetch_rss_items(
    category: str, url: str, forced_source: Optional[str] = None, limit: int = 10
) -> List[Dict]:
    items: List[Dict] = []
    try:
        xml_text = _http_get_text(url, timeout=12)
        root = ET.fromstring(xml_text)
        for el in root.findall(".//item")[: limit * 3]:
            raw_title = _strip_html(el.findtext("title") or "")
            link = (el.findtext("link") or "").strip()
            pub_raw = (el.findtext("pubDate") or "").strip()
            src_el = el.find("source")
            source = (src_el.text or "").strip() if src_el is not None and src_el.text else ""
            source_url = (src_el.attrib.get("url") or "").strip() if src_el is not None else ""
            desc = _strip_html(el.findtext("description") or "")

            # Google News titles often end with " - Publisher"
            title = raw_title
            if " - " in raw_title and not source:
                parts = raw_title.rsplit(" - ", 1)
                title = parts[0].strip()
                source = parts[1].strip()
            elif source and raw_title.endswith(f" - {source}"):
                title = raw_title[: -(len(source) + 3)].strip()

            canonical_source = _match_trusted_us_source(source, source_url, link, forced_source)
            if not canonical_source:
                continue
            if _LIFESTYLE_FLUFF_RE.search(f"{title} {desc[:160]}"):
                continue

            # Clean redundant title repeat in Google News description
            if desc.startswith(title):
                desc = desc[len(title):].strip(" -·")
            if source and desc.endswith(source):
                desc = desc[: -len(source)].strip(" -·")
            if canonical_source and desc.endswith(canonical_source):
                desc = desc[: -len(canonical_source)].strip(" -·")

            pub_iso = ""
            pub_ts = 0.0
            try:
                dt = email.utils.parsedate_to_datetime(pub_raw)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                pub_ts = dt.timestamp()
                pub_iso = dt.astimezone(timezone(timedelta(hours=9))).strftime("%m/%d %H:%M")
            except Exception:
                pass

            if title and link and link.startswith(("http://", "https://")):
                is_direct = "news.google.com" not in _extract_host(link)
                clean_snip = _clean_complete_snippet(desc, 220) if len(desc) > 20 else ""
                is_fin = bool(_FINANCE_RELEVANCE_RE.search(f"{title} {clean_snip}"))
                items.append(
                    {
                        "category": category,
                        "title": title,
                        "title_en": title,
                        "source": canonical_source,
                        "published": pub_iso,
                        "ts": pub_ts,
                        "is_direct": is_direct,
                        "is_fin": is_fin,
                        "link": link,
                        "snippet": clean_snip,
                        "summary": _clean_complete_snippet(clean_snip, 110) if clean_snip else "",
                    }
                )
                if len(items) >= limit:
                    break
    except Exception:
        pass
    return items


def _summarize_news_with_gemini(articles: List[Dict], guardrails: List[Dict]) -> Tuple[List[str], bool]:
    """Use Gemini Free-Tier API (GEMINI_API_KEY) ONLY to translate & summarize fetched real US news articles.
    Never invents facts or overrides fixed guardrails.
    """
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key or not articles:
        return [], False

    compact_input = [
        {"idx": i, "cat": a["category"], "source": a["source"], "title": a["title"], "snippet": a.get("snippet", "")}
        for i, a in enumerate(articles[:18])
    ]
    guard_line = " | ".join(f"{g['title']}: {g['badge']}({g['metric']})" for g in guardrails)

    prompt = (
        "너는 한국 개인투자자를 위한 간결한 미국 경제 뉴스 번역·요약기야.\n"
        "아래 제공된 미국 공신력 언론사(Reuters, Bloomberg, WSJ, CNBC 등)의 실제 영문 기사 목록만 근거로 번역·요약해.\n"
        "목록에 없는 사실이나 수치는 절대 지어내지 마. 어투는 짧고 자연스러운 한국어 헤드라인체로 작성해.\n"
        f"참고 시장 수치: {guard_line}\n"
        f"기사 목록(JSON): {json.dumps(compact_input, ensure_ascii=False)}\n\n"
        "반드시 아래 JSON 형식만 출력해 (마크다운 코드블록 없이 순수 JSON):\n"
        '{"digest_3lines": ["시황 요약 1줄", "시황 요약 2줄", "시황 요약 3줄"], '
        '"item_summaries": [{"idx": 0, "title_ko": "자연스러운 한국어 제목 번역", "summary": "기사 핵심 1줄 요약 (48자 이내)"}]}'
    )

    body = json.dumps(
        {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "temperature": 0.2,
                "responseMimeType": "application/json",
            },
        }
    ).encode("utf-8")

    for model in ("gemini-2.5-flash", "gemini-2.0-flash"):
        try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={urllib.parse.quote(api_key)}"
            req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=25) as resp:
                res = json.loads(resp.read().decode("utf-8"))
            text = (
                (((res.get("candidates") or [{}])[0].get("content") or {}).get("parts") or [{}])[0].get("text")
                or ""
            ).strip()
            text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text).strip()
            parsed = json.loads(text)
            digest = [str(x).strip() for x in (parsed.get("digest_3lines") or []) if str(x).strip()][:3]
            for s in parsed.get("item_summaries") or []:
                idx = s.get("idx")
                title_ko = str(s.get("title_ko") or "").strip()
                sm = str(s.get("summary") or "").strip()
                if isinstance(idx, int) and 0 <= idx < len(articles):
                    if title_ko:
                        articles[idx]["title"] = title_ko
                    if sm:
                        articles[idx]["summary"] = sm
            if digest:
                return digest, True
        except Exception:
            continue

    return [], False


def fetch_and_summarize_news(guardrails: List[Dict], limit: int = 18) -> Dict:
    raw_items: List[Dict] = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = [pool.submit(_fetch_rss_items, cat, url, forced, 10) for cat, url, forced in NEWS_FEEDS]
        for fut in as_completed(futs):
            raw_items.extend(fut.result())

    # Prefer financial relevance + direct publisher links during deduplication
    raw_items.sort(key=lambda x: (1 if x.get("is_fin") else 0, 1 if x.get("is_direct") else 0, x.get("ts", 0)), reverse=True)
    dedup_pool: Dict[str, Dict] = {}
    for it in raw_items:
        norm = re.sub(r"[^0-9a-zA-Z]", "", it["title"])[:28].lower()
        if not norm:
            continue
        prev = dedup_pool.get(norm)
        if prev is None:
            dedup_pool[norm] = it
        elif it.get("is_direct") and not prev.get("is_direct"):
            dedup_pool[norm] = it

    unique_items = sorted(
        dedup_pool.values(),
        key=lambda x: (1 if x.get("is_fin") else 0, x.get("ts", 0)),
        reverse=True,
    )

    # Ensure balanced coverage across all 4 categories (macro, tech, fx, market)
    selected: List[Dict] = []
    selected_ids = set()
    for cat in ("macro", "tech", "fx", "market"):
        cat_items = [x for x in unique_items if x["category"] == cat][:4]
        for it in cat_items:
            key = id(it)
            if key not in selected_ids:
                selected_ids.add(key)
                selected.append(it)
    for it in unique_items:
        if len(selected) >= limit:
            break
        if id(it) not in selected_ids:
            selected_ids.add(id(it))
            selected.append(it)

    selected.sort(key=lambda x: x.get("ts", 0), reverse=True)
    deduped = selected[:limit]

    digest_3lines, ai_powered = _summarize_news_with_gemini(deduped, guardrails)

    # Guarantee Korean headlines & clean summaries even when GEMINI_API_KEY is not configured
    _translate_articles_fallback_ko(deduped)

    # Fetch & pre-translate article body paragraphs so Korean Safari reader works in Korea with zero region lock
    _enrich_articles_body_ko(deduped)

    if not digest_3lines:
        cat_ko = {"macro": "금리·연준", "tech": "나스닥·AI", "fx": "환율·채권", "market": "증시"}
        picks: List[str] = []
        used_cats = set()
        for a in deduped:
            if a["category"] not in used_cats and _has_korean(a.get("title") or ""):
                used_cats.add(a["category"])
                picks.append(f"[{cat_ko.get(a['category'], '시황')}] {a['source']} — {a['title']}")
                if len(picks) >= 3:
                    break
        digest_3lines = picks or [f"{g['title']} {g['badge']} ({g['metric']})" for g in guardrails[:3]]

    # Remove internal sort keys before serializing
    clean_articles = [
        {
            "category": a["category"],
            "title": a["title"],
            "title_en": a.get("title_en") if a.get("title_en") != a["title"] else "",
            "summary": a.get("summary") or "",
            "body_ko": a.get("body_ko") or [],
            "source": a["source"],
            "published": a["published"],
            "link": a["link"],
        }
        for a in deduped
    ]

    return {
        "ai_powered": ai_powered,
        "digest_3lines": digest_3lines,
        "articles": clean_articles,
    }


def _ics_escape(s: str) -> str:
    return (
        str(s or "")
        .replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\n", "\\n")
    )


def generate_calendar_ics(payload: Dict, out_ics_path: Path) -> List[Dict]:
    """Generate auto-subscribing RFC 5545 calendar.ics for Google Calendar & Apple Calendar (iPhone)
    covering 2027-2028 FOMC/CPI + user's personal account milestones + upcoming earnings/dividends.
    """
    today = date.today()
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//N100 Terminal//Investment Calendar//KO",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:내 투자 일정 (N100)",
        "X-WR-TIMEZONE:Asia/Seoul",
    ]

    def add_allday_event(
        uid: str,
        dt_str: str,
        summary: str,
        desc: str,
        rrule: str = "",
        alarm_days_before: int = 1,
    ) -> None:
        try:
            d0 = datetime.strptime(dt_str[:10], "%Y-%m-%d").date()
        except Exception:
            return
        d1 = d0 + timedelta(days=1)
        lines.extend(
            [
                "BEGIN:VEVENT",
                f"UID:{uid}@nasdaq100-dca",
                f"DTSTAMP:{stamp}",
                f"DTSTART;VALUE=DATE:{d0.strftime('%Y%m%d')}",
                f"DTEND;VALUE=DATE:{d1.strftime('%Y%m%d')}",
                f"SUMMARY:{_ics_escape(summary)}",
                f"DESCRIPTION:{_ics_escape(desc)}",
            ]
        )
        if rrule:
            lines.append(f"RRULE:{rrule}")
        if alarm_days_before > 0:
            lines.extend(
                [
                    "BEGIN:VALARM",
                    "ACTION:DISPLAY",
                    f"TRIGGER:-P{alarm_days_before}D",
                    f"DESCRIPTION:{_ics_escape(summary)}",
                    "END:VALARM",
                ]
            )
        lines.append("END:VEVENT")

    # 1) Personal Account Milestones (recurring + fixed)
    add_allday_event(
        "acct-hanwha-irp",
        "2027-01-25",
        "[한화생명 IRP] 월 40만 자동이체일",
        "본인 20만 + 회사 매칭 20만 자동 적립일 (매월 25일 반복)",
        rrule="FREQ=MONTHLY;BYMONTHDAY=25",
        alarm_days_before=1,
    )
    add_allday_event(
        "acct-namu-isa-maturity",
        "2027-02-05",
        "[나무증권 ISA] 의무가입 3년 만기일",
        "의무가입 종료일 · 순이익 200만 비과세 및 연금전환(3,000만) 검토",
        alarm_days_before=7,
    )
    add_allday_event(
        "acct-cgt-250m",
        "2027-12-10",
        "[해외직투] 양도세 250만 비과세 익절 체크",
        "연말 미국주식 양도차익 250만 원 비과세 공제 익절/재매수 점검",
        rrule="FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=10",
        alarm_days_before=3,
    )

    # 2) Full 2027-2028 FOMC & US CPI Schedule
    macro_list: List[Dict] = []
    for yr in (2027, 2028):
        for dt_str, label in FOMC_DATES_BY_YEAR.get(yr, []):
            add_allday_event(
                f"fomc-{dt_str}",
                dt_str,
                f"[미국] {label}",
                "연준 기준금리 결정 발표 (목돈 분할매수 전 변동성 체크)",
                alarm_days_before=1,
            )
            macro_list.append({"date": dt_str, "badge": "FOMC", "title": label, "sub": "기준금리 결정"})
        for m in range(1, 13):
            dt_str = f"{yr}-{m:02d}-13"
            label = f"미국 {m}월 CPI 발표"
            add_allday_event(
                f"cpi-{dt_str}",
                dt_str,
                f"[미국] {label}",
                "미국 소비자물가지수 발표 (인플레이션 · 금리 영향)",
                alarm_days_before=1,
            )
            macro_list.append({"date": dt_str, "badge": "CPI", "title": label, "sub": "소비자물가지수"})

    # 3) Upcoming Big-Tech Earnings & SCHD Ex-Dividend (within 95 days)
    core_earn_tickers = {"NVDA", "AAPL", "MSFT", "GOOGL", "AMZN", "META", "TSLA", "AVGO"}
    for s in payload.get("stocks") or []:
        tk = s.get("ticker")
        ed = s.get("earnings_date")
        if tk in core_earn_tickers and ed:
            try:
                ed_dt = datetime.strptime(ed[:10], "%Y-%m-%d").date()
                if -2 <= (ed_dt - today).days <= 95:
                    add_allday_event(
                        f"earn-{tk}-{ed[:10]}",
                        ed[:10],
                        f"[실적] {tk} 실적 발표",
                        f"{s.get('name', tk)} 분기 실적 발표 예정",
                        alarm_days_before=1,
                    )
            except Exception:
                pass

    schd_ex = (payload.get("schd") or {}).get("next_ex_div_est")
    if schd_ex and re.match(r"^\d{4}-\d{2}-\d{2}", str(schd_ex)):
        add_allday_event(
            f"div-schd-{schd_ex[:10]}",
            schd_ex[:10],
            "[배당락] SCHD 분기 배당락일",
            "SCHD 예상 배당락일 (배당 수령 시 전일까지 매수 필요)",
            alarm_days_before=2,
        )

    lines.append("END:VCALENDAR")
    out_ics_path.parent.mkdir(parents=True, exist_ok=True)
    out_ics_path.write_text("\r\n".join(lines) + "\r\n", encoding="utf-8")
    return macro_list


def build_daily_briefing(payload: Dict, ics_path: Path) -> Dict:
    """Build complete Briefing bundle (3 proven guardrails + factual macro board + 15-20 news + ICS)."""
    ws = fetch_wallstreet_macro(
        payload.get("macro") or {},
        payload.get("fx_band_5y") or {},
        payload.get("stocks") or [],
    )
    news_bundle = fetch_and_summarize_news(ws["guardrails"], limit=18)
    generate_calendar_ics(payload, ics_path)

    return {
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "guardrails": ws["guardrails"],
        "fact_indicators": ws["fact_indicators"],
        "raw_macro": ws["raw"],
        "ai_powered": news_bundle["ai_powered"],
        "digest_3lines": news_bundle["digest_3lines"],
        "news": news_bundle["articles"],
        "calendar_ics_url": "https://smileminchang-netizen.github.io/nasdaq100-dca/data/calendar.ics",
    }
