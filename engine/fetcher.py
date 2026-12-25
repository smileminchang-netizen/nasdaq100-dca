"""Live data fetcher for Nasdaq-100 macro, fundamental, valuation, and sentiment data."""

from __future__ import annotations

import json
import math
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import pandas as pd
import yfinance as yf

from scoring import MarketMacro, StockMetrics

# Lightweight financial headline lexicon for fast zero-cost news sentiment
_POS_WORDS = {
    "beat", "beats", "surge", "surges", "rally", "rallies", "upgrade", "upgraded",
    "record", "growth", "strong", "outperform", "bullish", "profit", "soars",
    "raises", "boom", "expands", "breakthrough", "accelerat",
}
_NEG_WORDS = {
    "miss", "misses", "plunge", "plunges", "drop", "drops", "downgrade", "downgraded",
    "slump", "weak", "underperform", "bearish", "loss", "cuts", "layoff", "lawsuit",
    "probe", "investigation", "decline", "warning", "selloff", "tumbles", "fears",
}

_SECTOR_MAP = {
    "Technology": "Technology",
    "Communication Services": "Communication Services",
    "Consumer Cyclical": "Consumer Discretionary",
    "Consumer Defensive": "Consumer Staples",
    "Healthcare": "Healthcare",
    "Industrials": "Industrials",
    "Utilities": "Utilities",
    "Energy": "Industrials",
    "Basic Materials": "Industrials",
    "Financial Services": "Technology",
}


def _safe_float(val) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
        return None if (math.isnan(f) or math.isinf(f)) else f
    except (TypeError, ValueError):
        return None


def _compute_rsi(close: pd.Series, period: int = 14) -> Optional[float]:
    if close is None or len(close) < period + 2:
        return None
    delta = close.diff()
    gain = delta.clip(lower=0).ewm(alpha=1 / period, min_periods=period).mean()
    loss = (-delta.clip(upper=0)).ewm(alpha=1 / period, min_periods=period).mean()
    last_loss = _safe_float(loss.iloc[-1])
    last_gain = _safe_float(gain.iloc[-1])
    if last_gain is None or last_loss is None:
        return None
    if last_loss == 0:
        return 100.0
    rs = last_gain / last_loss
    return round(100.0 - (100.0 / (1.0 + rs)), 2)


def _compute_1y_dca_backtest(closes_3y: pd.Series) -> Dict[str, float]:
    """Compare Fixed Monthly DCA (1.0x) vs Smart Signal DCA (0.5x~2.0x + cash reserve) over last 12 months."""
    if closes_3y is None or len(closes_3y) < 260:
        return {}
    try:
        # 12 monthly buy checkpoints over the last ~252 trading days
        total_len = len(closes_3y)
        start_idx = max(120, total_len - 252)
        step = max(1, (total_len - 1 - start_idx) // 11)
        buy_indices = [min(total_len - 1, start_idx + i * step) for i in range(12)]
        final_price = float(closes_3y.iloc[-1])
        if final_price <= 0:
            return {}

        monthly_budget = 1000.0
        fixed_shares = 0.0
        fixed_invested = 0.0

        smart_shares = 0.0
        smart_invested = 0.0
        reserve = 0.0

        for idx in buy_indices:
            px = float(closes_3y.iloc[idx])
            if px <= 0:
                continue
            # Fixed 1.0x DCA
            fixed_shares += monthly_budget / px
            fixed_invested += monthly_budget

            # Historical signal at checkpoint: trailing 52w drawdown + RSI(14)
            win = closes_3y.iloc[max(0, idx - 252) : idx + 1]
            hi = float(win.max()) if len(win) else px
            dd = (px - hi) / hi if hi > 0 else 0.0
            rsi = _compute_rsi(win.tail(40), 14) or 50.0

            # Smart multiplier mirroring our DCA rules (buy more on fear/pullback, save cash on overheated highs)
            if dd <= -0.20 and rsi <= 42:
                mult = 2.0
            elif dd <= -0.10 or rsi <= 38:
                mult = 1.5
            elif dd > -0.02 and rsi >= 65:
                mult = 0.5
            else:
                mult = 1.0

            desired = monthly_budget * mult
            avail = monthly_budget + reserve
            spend = min(desired, avail)
            reserve = max(0.0, avail - spend)
            smart_shares += spend / px
            smart_invested += spend

        # Total portfolio value includes any unspent cash reserve for fair comparison
        fixed_val = fixed_shares * final_price
        smart_val = smart_shares * final_price + reserve
        total_cash_committed = monthly_budget * len(buy_indices)

        fixed_ret = ((fixed_val - fixed_invested) / fixed_invested) * 100.0 if fixed_invested > 0 else 0.0
        smart_ret = ((smart_val - total_cash_committed) / total_cash_committed) * 100.0 if total_cash_committed > 0 else 0.0

        fixed_avg = fixed_invested / fixed_shares if fixed_shares > 0 else final_price
        smart_avg = smart_invested / smart_shares if smart_shares > 0 else final_price
        avg_cost_diff = ((smart_avg - fixed_avg) / fixed_avg) * 100.0 if fixed_avg > 0 else 0.0

        return {
            "fixed_dca_return_pct": round(fixed_ret, 1),
            "smart_dca_return_pct": round(smart_ret, 1),
            "alpha_pct": round(smart_ret - fixed_ret, 1),
            "avg_cost_diff_pct": round(avg_cost_diff, 2),
        }
    except Exception:
        return {}


def _fetch_insider_summary(tk: yf.Ticker) -> Tuple[int, int, str]:
    """Count insider buy vs sell transactions over the last 6 months (Stocksera style)."""
    buys = 0
    sells = 0
    try:
        df = tk.insider_transactions
        if df is None or df.empty:
            return 0, 0, "중립"
        cutoff = pd.Timestamp.now() - pd.Timedelta(days=185)
        for _, row in df.head(40).iterrows():
            dt_val = row.get("Start Date")
            if dt_val is not None:
                try:
                    dt = pd.Timestamp(dt_val).tz_localize(None)
                    if dt < cutoff:
                        continue
                except Exception:
                    pass
            txt = str(row.get("Text") or row.get("Transaction") or "").lower()
            if "purchase" in txt or "buy" in txt:
                buys += 1
            elif "sale" in txt or "sell" in txt:
                sells += 1
    except Exception:
        return 0, 0, "중립"

    if buys > 0 and buys >= sells:
        sig = "내부자 매수 우위"
    elif buys > 0:
        sig = "매수·매도 혼재"
    elif sells >= 5:
        sig = "내부자 매도 집중"
    elif sells > 0:
        sig = "일부 차익 실현"
    else:
        sig = "중립"
    return buys, sells, sig


def _fetch_cnn_fear_greed() -> Optional[float]:
    url = "https://production.dataviz.cnn.io/index/fearandgreed/graphdata"
    try:
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
                ),
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        score = data.get("fear_and_greed", {}).get("score")
        return _safe_float(score)
    except Exception:
        return None


def fetch_market_macro() -> MarketMacro:
    """Fetch VXN, QQQ 200-day MA gap, and CNN Fear & Greed Index."""
    vxn_val = 20.0
    qqq_gap = 0.0

    try:
        vxn_hist = yf.Ticker("^VXN").history(period="1mo")
        if not vxn_hist.empty:
            v = _safe_float(vxn_hist["Close"].dropna().iloc[-1])
            if v is not None:
                vxn_val = round(v, 2)
    except Exception:
        pass

    try:
        qqq_hist = yf.Ticker("QQQ").history(period="1y")
        closes = qqq_hist["Close"].dropna()
        if len(closes) >= 200:
            last_p = float(closes.iloc[-1])
            ma200 = float(closes.tail(200).mean())
            if ma200 > 0:
                qqq_gap = round((last_p - ma200) / ma200, 4)
    except Exception:
        pass

    fg = _fetch_cnn_fear_greed()
    if fg is None:
        # Graceful fallback estimated from VXN if CNN endpoint blocks request
        fg = round(max(5.0, min(95.0, 95.0 - (vxn_val - 12.0) * 3.5)), 1)
    else:
        fg = round(fg, 1)

    return MarketMacro(
        vxn=vxn_val,
        cnn_fear_greed=fg,
        qqq_ma200_gap=qqq_gap,
        as_of=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    )


def _get_row(df: pd.DataFrame, candidates: List[str]) -> Optional[pd.Series]:
    if df is None or df.empty:
        return None
    for name in candidates:
        if name in df.index:
            return df.loc[name].dropna()
    return None


def _score_news_headlines(news_items: List[Dict]) -> Optional[float]:
    if not news_items:
        return None
    scores: List[float] = []
    for item in news_items[:12]:
        title = ""
        if isinstance(item, dict):
            title = item.get("title") or item.get("content", {}).get("title") or ""
        words = set(re.findall(r"[a-z]+", title.lower()))
        pos = sum(1 for w in words if w in _POS_WORDS)
        neg = sum(1 for w in words if w in _NEG_WORDS)
        if pos + neg > 0:
            scores.append((pos - neg) / (pos + neg))
    if not scores:
        return 0.0
    # Dampen slightly to counteract natural upward bias in financial headlines
    return round(0.75 * (sum(scores) / len(scores)), 3)


def _compute_3y_median_pe(hist_3y: pd.DataFrame, inc: pd.DataFrame) -> Optional[float]:
    """Compute true historical 3-year median trailing P/E from annual EPS + 3y prices."""
    eps_row = _get_row(inc, ["Diluted EPS", "Basic EPS"])
    if eps_row is None or hist_3y is None or hist_3y.empty:
        return None
    closes = hist_3y["Close"].dropna()
    if closes.empty:
        return None
    # Normalize index timezone for lookup
    idx_naive = closes.index.tz_localize(None) if closes.index.tz is not None else closes.index
    closes_naive = pd.Series(closes.values, index=idx_naive)

    pes: List[float] = []
    for dt, eps_val in eps_row.items():
        eps = _safe_float(eps_val)
        if eps is None or eps <= 0:
            continue
        dt_ts = pd.Timestamp(dt).tz_localize(None)
        # Find nearest trading day within +-15 days of fiscal period end
        nearby = closes_naive[
            (closes_naive.index >= dt_ts - pd.Timedelta(days=15))
            & (closes_naive.index <= dt_ts + pd.Timedelta(days=15))
        ]
        if nearby.empty:
            continue
        px = _safe_float(nearby.iloc[-1])
        if px and px > 0:
            pe = px / eps
            if 3.0 <= pe <= 250.0:
                pes.append(pe)

    if len(pes) < 2:
        return None
    pes.sort()
    mid = len(pes) // 2
    median_pe = pes[mid] if len(pes) % 2 == 1 else 0.5 * (pes[mid - 1] + pes[mid])
    return round(median_pe, 2)


def _df_to_bars(df: pd.DataFrame, max_bars: int) -> List[Dict]:
    """Convert an OHLCV DataFrame to compact TradingView bar dicts with MA20/50/200."""
    if df is None or df.empty:
        return []
    work = df[["Open", "High", "Low", "Close", "Volume"]].dropna(subset=["Close"]).copy()
    if work.empty:
        return []
    work["ma20"] = work["Close"].rolling(20).mean()
    work["ma50"] = work["Close"].rolling(50).mean()
    work["ma200"] = work["Close"].rolling(200).mean()

    tail = work.tail(max_bars)
    bars: List[Dict] = []
    prev_c: Optional[float] = None
    for dt, row in tail.iterrows():
        o = _safe_float(row["Open"])
        h = _safe_float(row["High"])
        l = _safe_float(row["Low"])
        c = _safe_float(row["Close"])
        v = _safe_float(row["Volume"]) or 0.0
        if c is None or c <= 0:
            continue
        o = o if (o and o > 0) else c
        h = h if (h and h > 0) else max(o, c)
        l = l if (l and l > 0) else min(o, c)
        chg = round(((c - prev_c) / prev_c) * 100.0, 2) if (prev_c and prev_c > 0) else 0.0
        prev_c = c
        item: Dict = {
            "t": pd.Timestamp(dt).strftime("%Y-%m-%d"),
            "o": round(o, 2),
            "h": round(h, 2),
            "l": round(l, 2),
            "c": round(c, 2),
            "v": int(v),
            "p": chg,
        }
        m20 = _safe_float(row["ma20"])
        m50 = _safe_float(row["ma50"])
        m200 = _safe_float(row["ma200"])
        if m20 is not None:
            item["m20"] = round(m20, 2)
        if m50 is not None:
            item["m50"] = round(m50, 2)
        if m200 is not None:
            item["m200"] = round(m200, 2)
        bars.append(item)
    return bars


def _export_chart_json(ticker: str, hist_full: pd.DataFrame, charts_dir: Optional[Path]) -> None:
    """Export Daily(2Y), Weekly(5Y), Monthly(15Y), and Yearly(All) OHLCV + MA bars."""
    if charts_dir is None or hist_full is None or hist_full.empty:
        return
    try:
        base = hist_full[["Open", "High", "Low", "Close", "Volume"]].dropna(subset=["Close"]).copy()
        if base.empty:
            return
        if base.index.tz is not None:
            base.index = base.index.tz_localize(None)

        agg = {"Open": "first", "High": "max", "Low": "min", "Close": "last", "Volume": "sum"}
        df_w = base.resample("W-FRI").agg(agg).dropna(subset=["Close"])
        df_m = base.resample("ME").agg(agg).dropna(subset=["Close"])
        df_y = base.resample("YE").agg(agg).dropna(subset=["Close"])

        bars_d = _df_to_bars(base, 504)
        bars_w = _df_to_bars(df_w, 260)
        bars_m = _df_to_bars(df_m, 180)
        bars_y = _df_to_bars(df_y, 40)

        if bars_d:
            charts_dir.mkdir(parents=True, exist_ok=True)
            out = charts_dir / f"{ticker}.json"
            out.write_text(
                json.dumps(
                    {
                        "ticker": ticker,
                        "d": bars_d,
                        "w": bars_w,
                        "m": bars_m,
                        "y": bars_y,
                    },
                    separators=(",", ":"),
                ),
                encoding="utf-8",
            )
    except Exception:
        pass


def _fetch_single_stock(
    ticker: str, charts_dir: Optional[Path] = None
) -> Optional[Tuple[StockMetrics, float]]:
    """Fetch all required metrics for one ticker. Returns (StockMetrics, avg_dollar_vol)."""
    try:
        tk = yf.Ticker(ticker)
        hist_full = tk.history(period="max")
        if hist_full is None or hist_full.empty or len(hist_full) < 30:
            return None
        _export_chart_json(ticker, hist_full, charts_dir)
        hist_3y = hist_full.tail(756)
        hist = hist_full.tail(252)

        closes = hist["Close"].dropna()
        vols = hist["Volume"].dropna()
        price = _safe_float(closes.iloc[-1])
        if price is None or price <= 0:
            return None

        high_52w = _safe_float(closes.max())
        low_52w = _safe_float(closes.min())
        prev_close = _safe_float(closes.iloc[-2]) if len(closes) >= 2 else price
        day_change_pct = round(((price - prev_close) / prev_close) * 100.0, 2) if prev_close else 0.0
        drawdown_52w = round((price - high_52w) / high_52w, 4) if high_52w else 0.0
        rsi_14 = _compute_rsi(closes, 14)

        # Compact 26-point 1-year sparkline for smooth mobile SVG chart
        step = max(1, len(closes) // 25)
        sampled = list(closes.iloc[::step])
        if len(sampled) == 0 or float(sampled[-1]) != price:
            sampled.append(price)
        sparkline_1y = [round(float(v), 2) for v in sampled[-26:]]

        ret_1m = None
        if len(closes) >= 22:
            prev_1m = _safe_float(closes.iloc[-22])
            if prev_1m and prev_1m > 0:
                ret_1m = round((price - prev_1m) / prev_1m, 4)

        avg_dollar_vol = 0.0
        if len(vols) >= 20:
            avg_dollar_vol = float((closes.tail(20) * vols.tail(20)).mean())

        info = tk.info or {}
        name = info.get("shortName") or info.get("longName") or ticker
        raw_sector = info.get("sector", "Technology")
        industry = (info.get("industry") or "").lower()
        sector = (
            "Semiconductors"
            if "semiconductor" in industry
            else _SECTOR_MAP.get(raw_sector, "Technology")
        )

        # Income statement & cash flow (annual + quarterly)
        inc = tk.income_stmt
        q_inc = tk.quarterly_income_stmt
        cf = tk.cashflow
        bs = tk.balance_sheet

        # Quarterly YoY revenue growth for last 2 quarters (Red Flag check)
        rev_yoy_q1 = rev_yoy_q2 = None
        q_rev = _get_row(q_inc, ["Total Revenue", "Operating Revenue"])
        if q_rev is not None and len(q_rev) >= 6:
            r0, r4 = _safe_float(q_rev.iloc[0]), _safe_float(q_rev.iloc[4])
            r1, r5 = _safe_float(q_rev.iloc[1]), _safe_float(q_rev.iloc[5])
            if r0 is not None and r4 and r4 > 0:
                rev_yoy_q1 = (r0 - r4) / r4
            if r1 is not None and r5 and r5 > 0:
                rev_yoy_q2 = (r1 - r5) / r5

        # Annual revenue & operating income growth + 3y avg OPM
        rev_growth = _safe_float(info.get("revenueGrowth"))
        oi_growth = None
        opm = _safe_float(info.get("operatingMargins"))
        opm_3y_avg = None
        reinvestment_ratio = None
        roic = None
        interest_cov = None
        net_debt_ebitda = None
        ttm_ocf = _safe_float(info.get("operatingCashflow"))
        fcf_margin = None

        a_rev = _get_row(inc, ["Total Revenue", "Operating Revenue"])
        a_oi = _get_row(inc, ["Operating Income", "EBIT"])
        a_rd = _get_row(inc, ["Research And Development"])
        a_int = _get_row(inc, ["Interest Expense", "Interest Expense Non Operating"])
        a_ebitda = _get_row(inc, ["EBITDA", "Normalized EBITDA"])

        latest_rev = _safe_float(a_rev.iloc[0]) if (a_rev is not None and len(a_rev) >= 1) else None
        if rev_growth is None and a_rev is not None and len(a_rev) >= 2:
            r0, r1 = _safe_float(a_rev.iloc[0]), _safe_float(a_rev.iloc[1])
            if r0 is not None and r1 and r1 > 0:
                rev_growth = (r0 - r1) / r1

        if a_oi is not None and len(a_oi) >= 2:
            o0, o1 = _safe_float(a_oi.iloc[0]), _safe_float(a_oi.iloc[1])
            if o0 is not None and o1 and abs(o1) > 1e6:
                oi_growth = (o0 - o1) / abs(o1)

        if a_rev is not None and a_oi is not None:
            common = a_rev.index.intersection(a_oi.index)[:3]
            margins = []
            for dt in common:
                rv, ov = _safe_float(a_rev[dt]), _safe_float(a_oi[dt])
                if rv and rv > 0 and ov is not None:
                    margins.append(ov / rv)
            if margins:
                opm_3y_avg = sum(margins) / len(margins)
                if opm is None:
                    opm = margins[0]

        # CapEx, OCF, FCF
        a_capex = _get_row(cf, ["Capital Expenditure", "Purchase Of PPE"])
        a_ocf = _get_row(cf, ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"])
        a_fcf = _get_row(cf, ["Free Cash Flow"])

        capex_abs = abs(_safe_float(a_capex.iloc[0]) or 0.0) if (a_capex is not None and len(a_capex) >= 1) else 0.0
        rd_val = max(0.0, _safe_float(a_rd.iloc[0]) or 0.0) if (a_rd is not None and len(a_rd) >= 1) else 0.0
        if latest_rev and latest_rev > 0:
            if capex_abs > 0 or rd_val > 0:
                reinvestment_ratio = round((capex_abs + rd_val) / latest_rev, 4)

        if ttm_ocf is None and a_ocf is not None and len(a_ocf) >= 1:
            ttm_ocf = _safe_float(a_ocf.iloc[0])

        fcf_val = _safe_float(info.get("freeCashflow"))
        if fcf_val is None and a_fcf is not None and len(a_fcf) >= 1:
            fcf_val = _safe_float(a_fcf.iloc[0])
        if fcf_val is not None and latest_rev and latest_rev > 0:
            fcf_margin = round(fcf_val / latest_rev, 4)

        # ROIC & leverage from balance sheet
        total_debt = _safe_float(info.get("totalDebt"))
        total_cash = _safe_float(info.get("totalCash"))
        a_eq = _get_row(bs, ["Stockholders Equity", "Total Equity Gross Minority Interest"])
        equity = _safe_float(a_eq.iloc[0]) if (a_eq is not None and len(a_eq) >= 1) else None
        latest_oi = _safe_float(a_oi.iloc[0]) if (a_oi is not None and len(a_oi) >= 1) else None

        if latest_oi is not None and equity is not None:
            invested_cap = equity + (total_debt or 0.0) - (total_cash or 0.0)
            if invested_cap > 1e7:
                nopat = latest_oi * 0.79  # 21% US statutory tax rate approximation
                roic = round(nopat / invested_cap, 4)

        if latest_oi is not None and a_int is not None and len(a_int) >= 1:
            int_exp = abs(_safe_float(a_int.iloc[0]) or 0.0)
            if int_exp > 1e5:
                interest_cov = round(latest_oi / int_exp, 2)

        ebitda_val = _safe_float(info.get("ebitda"))
        if ebitda_val is None and a_ebitda is not None and len(a_ebitda) >= 1:
            ebitda_val = _safe_float(a_ebitda.iloc[0])
        if total_debt is not None and ebitda_val and ebitda_val > 1e6:
            net_debt = total_debt - (total_cash or 0.0)
            net_debt_ebitda = round(net_debt / ebitda_val, 2)

        # Valuation (apples-to-apples: trailing PE vs true 3-year historical median PE)
        forward_pe = _safe_float(info.get("forwardPE"))
        trailing_pe = _safe_float(info.get("trailingPE"))
        peg_ratio = _safe_float(info.get("pegRatio")) or _safe_float(info.get("trailingPegRatio"))

        pe_3y_median = _compute_3y_median_pe(hist_3y, inc)
        # Use trailing_pe when comparing against historical trailing PE median;
        # fall back to forward_pe if trailing_pe is missing or no 3y median exists
        valuation_pe = trailing_pe if (pe_3y_median is not None and trailing_pe and trailing_pe > 0) else forward_pe
        if valuation_pe is None:
            valuation_pe = trailing_pe

        # Analyst buy ratio
        analyst_buy_ratio = None
        try:
            rec = tk.recommendations_summary
            if rec is not None and not rec.empty:
                row0 = rec.iloc[0]
                sb = _safe_float(row0.get("strongBuy")) or 0.0
                b = _safe_float(row0.get("buy")) or 0.0
                h = _safe_float(row0.get("hold")) or 0.0
                sl = _safe_float(row0.get("sell")) or 0.0
                ss = _safe_float(row0.get("strongSell")) or 0.0
                tot = sb + b + h + sl + ss
                if tot > 0:
                    analyst_buy_ratio = round((sb + b) / tot, 3)
        except Exception:
            pass

        # News sentiment
        news_sent = None
        try:
            news_sent = _score_news_headlines(tk.news or [])
        except Exception:
            pass

        # Proxy for short-term attention when Google Trends is disabled:
        # 5-day volume vs 60-day volume ratio
        trends_proxy = None
        if len(vols) >= 60:
            v5 = float(vols.tail(5).mean())
            v60 = float(vols.tail(60).mean())
            if v60 > 0:
                trends_proxy = round(v5 / v60, 2)

        market_cap = _safe_float(info.get("marketCap"))
        market_cap_b = round(market_cap / 1e9, 1) if market_cap else None
        target_mean = _safe_float(info.get("targetMeanPrice"))

        div_yield_pct = 0.0
        raw_dy = _safe_float(info.get("dividendYield"))
        if raw_dy is not None and raw_dy > 0:
            # yfinance sometimes returns 0.72 (already %) or 0.0072 (fraction)
            div_yield_pct = round(raw_dy if raw_dy > 0.2 else raw_dy * 100.0, 2)

        earnings_date_str = None
        try:
            cal = tk.calendar
            if isinstance(cal, dict) and cal.get("Earnings Date"):
                ed = cal["Earnings Date"]
                first_ed = ed[0] if isinstance(ed, (list, tuple)) and ed else ed
                earnings_date_str = pd.Timestamp(first_ed).strftime("%Y-%m-%d")
        except Exception:
            pass

        short_pct = _safe_float(info.get("shortPercentOfFloat"))
        if short_pct is not None:
            short_pct = round(short_pct * 100.0 if short_pct < 1.0 else short_pct, 2)

        in_buys, in_sells, in_sig = _fetch_insider_summary(tk)
        bt_1y = _compute_1y_dca_backtest(hist_3y["Close"].dropna())

        metrics = StockMetrics(
            ticker=ticker,
            name=name,
            sector=sector,
            price=price,
            rev_yoy_q1=rev_yoy_q1,
            rev_yoy_q2=rev_yoy_q2,
            ttm_ocf=ttm_ocf,
            opm_3y_avg=opm_3y_avg,
            interest_coverage=interest_cov,
            net_debt_to_ebitda=net_debt_ebitda,
            revenue_growth_yoy=rev_growth,
            operating_income_growth_yoy=oi_growth,
            operating_margin=opm,
            fcf_margin=fcf_margin,
            reinvestment_ratio=reinvestment_ratio,
            roic=roic,
            drawdown_52w=drawdown_52w,
            forward_pe=valuation_pe,
            pe_3y_median=pe_3y_median,
            peg_ratio=peg_ratio,
            analyst_buy_ratio=analyst_buy_ratio,
            dollar_volume_rank=None,  # Filled across universe below
            rsi_14=rsi_14,
            trends_ratio=trends_proxy,
            return_1m=ret_1m,
            news_sentiment=news_sent,
            day_change_pct=day_change_pct,
            high_52w=high_52w,
            low_52w=low_52w,
            market_cap_b=market_cap_b,
            target_mean_price=target_mean,
            dividend_yield_pct=div_yield_pct,
            earnings_date=earnings_date_str,
            sparkline_1y=sparkline_1y,
            short_pct_float=short_pct,
            insider_buys_6m=in_buys,
            insider_sells_6m=in_sells,
            insider_signal=in_sig,
            backtest_1y=bt_1y,
        )
        return metrics, avg_dollar_vol
    except Exception:
        return None


def fetch_stocks_universe(
    tickers: List[str], max_workers: int = 8, charts_dir: Optional[Path] = None
) -> List[StockMetrics]:
    """Concurrently fetch metrics for all tickers and compute dollar-volume ranks."""
    raw_results: List[Tuple[StockMetrics, float]] = []
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        futures = {pool.submit(_fetch_single_stock, t, charts_dir): t for t in tickers}
        for fut in as_completed(futures):
            res = fut.result()
            if res is not None:
                raw_results.append(res)

    if not raw_results:
        return []

    # Compute 0.0~1.0 liquidity rank across fetched universe
    vols_sorted = sorted(dv for _, dv in raw_results)
    n = len(vols_sorted)
    stocks: List[StockMetrics] = []
    for metrics, dv in raw_results:
        if n > 1:
            rank = sum(1 for v in vols_sorted if v < dv) / (n - 1)
            metrics.dollar_volume_rank = round(rank, 3)
        else:
            metrics.dollar_volume_rank = 0.5
        stocks.append(metrics)

    return stocks


def fetch_schd_dividend_info() -> Dict:
    """Fetch live SCHD price, trailing 12M dividends (last 4 quarters), and USD/KRW rate."""
    usd_krw = 1400.0
    try:
        fx = yf.Ticker("KRW=X").history(period="5d")
        if fx is not None and not fx.empty:
            rate = _safe_float(fx["Close"].dropna().iloc[-1])
            if rate and 900.0 <= rate <= 2500.0:
                usd_krw = round(rate, 2)
    except Exception:
        pass

    price = 0.0
    payouts: List[Dict] = []
    annual_div = 0.0
    div_yield = 0.0
    split_note = ""

    try:
        tk = yf.Ticker("SCHD")
        hist = tk.history(period="5d")
        if hist is not None and not hist.empty:
            p = _safe_float(hist["Close"].dropna().iloc[-1])
            if p and p > 0:
                price = round(p, 2)

        divs = tk.dividends
        if divs is not None and not divs.empty:
            # Take last 4 quarterly payouts (trailing 12 months)
            recent = divs.tail(4)
            for dt, amt in recent.items():
                a = _safe_float(amt)
                if a is not None and a > 0:
                    payouts.append(
                        {
                            "date": pd.Timestamp(dt).strftime("%Y-%m-%d"),
                            "amount": round(a, 4),
                        }
                    )
            annual_div = round(sum(p["amount"] for p in payouts), 4)

        if price > 0 and annual_div > 0:
            div_yield = round((annual_div / price) * 100.0, 2)
    except Exception:
        pass

    monthly_div = round(annual_div / 12.0, 4)
    quarterly_avg = round(annual_div / len(payouts), 4) if payouts else 0.0

    return {
        "ticker": "SCHD",
        "name": "Schwab U.S. Dividend Equity ETF",
        "price": price,
        "usd_krw": usd_krw,
        "annual_dividend_per_share": annual_div,
        "quarterly_avg_per_share": quarterly_avg,
        "monthly_dividend_per_share": monthly_div,
        "dividend_yield_pct": div_yield,
        "us_withholding_tax_rate": 0.15,
        "recent_payouts": list(reversed(payouts)),
        "as_of": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


CORE_ETFS = [
    ("QQQ", "나스닥 100 대표 ETF"),
    ("QQQM", "나스닥 100 저보수 적립형"),
    ("VOO", "S&P 500 미국 시장 전체"),
    ("SCHD", "미국 배당성장 100선"),
    ("SOXX", "미국 반도체 핵심 ETF"),
]


def _fetch_single_etf(
    ticker: str, label: str, fear_100: float, charts_dir: Optional[Path] = None
) -> Optional[Dict]:
    """Fetch price, drawdown, 200MA gap, RSI, yield, and DCA signal for an ETF."""
    from scoring import piecewise_linear

    try:
        tk = yf.Ticker(ticker)
        hist_full = tk.history(period="max")
        if hist_full is None or hist_full.empty or len(hist_full) < 30:
            return None
        _export_chart_json(ticker, hist_full, charts_dir)
        hist = hist_full.tail(252)

        closes = hist["Close"].dropna()
        price = _safe_float(closes.iloc[-1])
        prev_price = _safe_float(closes.iloc[-2]) if len(closes) >= 2 else price
        if not price or price <= 0:
            return None

        day_change_pct = round(((price - prev_price) / prev_price) * 100.0, 2) if prev_price else 0.0
        high_52w = _safe_float(closes.max()) or price
        drawdown_52w = round((price - high_52w) / high_52w, 4)

        ma200_gap = 0.0
        if len(closes) >= 200:
            ma200 = float(closes.tail(200).mean())
            if ma200 > 0:
                ma200_gap = round((price - ma200) / ma200, 4)

        rsi_14 = _compute_rsi(closes, 14) or 50.0

        # Trailing 12M dividend yield from actual dividend payouts
        div_yield = 0.0
        try:
            divs = tk.dividends
            if divs is not None and not divs.empty:
                cutoff = pd.Timestamp.now(tz=divs.index.tz) - pd.Timedelta(days=366)
                ttm_div = float(divs[divs.index >= cutoff].sum())
                if ttm_div > 0:
                    div_yield = round((ttm_div / price) * 100.0, 2)
        except Exception:
            pass

        # ETF DCA score (0~100): Pullback (40) + Fear (30) + RSI/MA200 cooling (30)
        dd_score = piecewise_linear(
            min(0.0, drawdown_52w), [(-0.25, 40.0), (-0.15, 30.0), (-0.08, 20.0), (-0.02, 8.0), (0.0, 4.0)]
        )
        fear_score = 30.0 * (fear_100 / 100.0)
        rsi_score = piecewise_linear(rsi_14, [(28.0, 18.0), (45.0, 11.0), (55.0, 8.0), (72.0, 0.0)])
        ma_score = piecewise_linear(ma200_gap, [(-0.10, 12.0), (0.0, 7.0), (0.15, 0.0)])
        total = round(dd_score + fear_score + rsi_score + ma_score, 1)

        if total >= 78:
            mult, sig, emoji = 2.0, "강력 매수 추천", "🔥"
        elif total >= 62:
            mult, sig, emoji = 1.5, "매수 추천", "🟢"
        elif total >= 40:
            mult, sig, emoji = 1.0, "보통", "⚪"
        else:
            mult, sig, emoji = 0.5, "관망", "🟡"

        step = max(1, len(closes) // 25)
        sampled = list(closes.iloc[::step])
        if not sampled or float(sampled[-1]) != price:
            sampled.append(price)
        sparkline = [round(float(v), 2) for v in sampled[-26:]]

        return {
            "ticker": ticker,
            "label": label,
            "price": round(price, 2),
            "day_change_pct": day_change_pct,
            "high_52w": round(high_52w, 2),
            "low_52w": round(_safe_float(closes.min()) or price, 2),
            "drawdown_52w": drawdown_52w,
            "ma200_gap": ma200_gap,
            "rsi_14": round(rsi_14, 1),
            "dividend_yield_pct": div_yield,
            "dca_score": total,
            "multiplier": mult,
            "signal": sig,
            "signal_emoji": emoji,
            "sparkline_1y": sparkline,
        }
    except Exception:
        return None


def fetch_etf_summaries(
    macro: MarketMacro, charts_dir: Optional[Path] = None
) -> List[Dict]:
    """Fetch live summaries for core DCA ETFs (QQQ, QQQM, VOO, SCHD, SOXX)."""
    from scoring import score_market_fear

    fear_raw, _ = score_market_fear(macro)
    fear_100 = round((fear_raw / 20.0) * 100.0, 1)

    results: Dict[str, Dict] = {}
    with ThreadPoolExecutor(max_workers=5) as pool:
        futures = {
            pool.submit(_fetch_single_etf, tk, lbl, fear_100, charts_dir): tk
            for tk, lbl in CORE_ETFS
        }
        for fut in as_completed(futures):
            res = fut.result()
            if res is not None:
                results[res["ticker"]] = res

    return [results[tk] for tk, _ in CORE_ETFS if tk in results]


