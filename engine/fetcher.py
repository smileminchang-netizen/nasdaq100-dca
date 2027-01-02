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
    "Energy": "Energy",
    "Basic Materials": "Industrials",
    "Financial Services": "Financials",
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
    """Export Daily(5Y), Weekly(5Y), Monthly(15Y), and Yearly(All) OHLCV + MA bars."""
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

        bars_d = _df_to_bars(base, 1265)
        bars_w = _df_to_bars(df_w, 265)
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


def _extract_dividend_profile(
    tk: yf.Ticker, price: float
) -> Tuple[float, float, List[int], Optional[str]]:
    """Return (annual_div_per_share, yield_pct, sorted_pay_months, last_ex_div_date)."""
    try:
        divs = tk.dividends
        if divs is None or divs.empty:
            return 0.0, 0.0, [], None
        idx_naive = divs.index.tz_localize(None) if divs.index.tz is not None else divs.index
        s = pd.Series(divs.values, index=idx_naive)
        s = s[s > 0]
        if s.empty:
            return 0.0, 0.0, [], None

        cutoff = pd.Timestamp.now() - pd.Timedelta(days=370)
        recent = s[s.index >= cutoff]
        if recent.empty:
            return 0.0, 0.0, [], pd.Timestamp(s.index[-1]).strftime("%Y-%m-%d")

        annual_div = round(float(recent.sum()), 4)
        yield_pct = round((annual_div / price) * 100.0, 2) if (price > 0 and annual_div > 0) else 0.0
        pay_months = sorted({int(pd.Timestamp(dt).month) for dt in recent.index})
        last_ex = pd.Timestamp(recent.index[-1]).strftime("%Y-%m-%d")
        return annual_div, yield_pct, pay_months, last_ex
    except Exception:
        return 0.0, 0.0, [], None


def _compute_yield_5y_band(hist_full: pd.DataFrame, divs: pd.Series) -> Dict:
    """Compute historical 5-year trailing dividend yield band & 5Y dividend CAGR."""
    result: Dict = {
        "yield_5y_min": None,
        "yield_5y_median": None,
        "yield_5y_max": None,
        "yield_5y_percentile": None,
        "div_cagr_5y_pct": None,
        "next_ex_div_est": None,
    }
    try:
        if hist_full is None or hist_full.empty or divs is None or divs.empty:
            return result
        closes = hist_full["Close"].dropna()
        c_idx = closes.index.tz_localize(None) if closes.index.tz is not None else closes.index
        closes_n = pd.Series(closes.values, index=c_idx)

        d_idx = divs.index.tz_localize(None) if divs.index.tz is not None else divs.index
        divs_n = pd.Series(divs.values, index=d_idx)
        divs_n = divs_n[divs_n > 0]
        if divs_n.empty or closes_n.empty:
            return result

        # Estimate next ex-dividend date from median cadence of last 4 payouts
        if len(divs_n) >= 2:
            tail_dates = list(divs_n.index[-5:])
            gaps = [(tail_dates[i] - tail_dates[i - 1]).days for i in range(1, len(tail_dates))]
            med_gap = sorted(gaps)[len(gaps) // 2]
            next_dt = tail_dates[-1] + pd.Timedelta(days=med_gap)
            today = pd.Timestamp.now().normalize()
            while next_dt < today:
                next_dt += pd.Timedelta(days=max(25, med_gap))
            result["next_ex_div_est"] = next_dt.strftime("%Y-%m-%d")

        # 5-year dividend CAGR using trailing 12M sums 5 years apart (or 3-5y available)
        now_dt = closes_n.index[-1]
        ttm_now = float(divs_n[(divs_n.index > now_dt - pd.Timedelta(days=370)) & (divs_n.index <= now_dt)].sum())
        for yrs in (5, 4, 3):
            past_end = now_dt - pd.Timedelta(days=365 * yrs)
            ttm_past = float(
                divs_n[(divs_n.index > past_end - pd.Timedelta(days=370)) & (divs_n.index <= past_end)].sum()
            )
            if ttm_now > 0 and ttm_past > 0:
                cagr = ((ttm_now / ttm_past) ** (1.0 / yrs) - 1.0) * 100.0
                if -30.0 <= cagr <= 50.0:
                    result["div_cagr_5y_pct"] = round(cagr, 2)
                    break

        # Sample month-end prices over last 5 years (only where full 12M dividend history exists)
        first_div_full = divs_n.index[0] + pd.Timedelta(days=365)
        start_5y = max(now_dt - pd.Timedelta(days=365 * 5), first_div_full)
        monthly_px = closes_n[closes_n.index >= start_5y].resample("ME").last().dropna()
        yields: List[float] = []
        for dt, px in monthly_px.items():
            px_f = _safe_float(px)
            if not px_f or px_f <= 0:
                continue
            ttm_d = float(divs_n[(divs_n.index > dt - pd.Timedelta(days=370)) & (divs_n.index <= dt)].sum())
            if ttm_d > 0:
                y_pct = (ttm_d / px_f) * 100.0
                if 0.1 <= y_pct <= 25.0:
                    yields.append(y_pct)

        if len(yields) >= 12:
            ys = sorted(yields)
            mid = len(ys) // 2
            med = ys[mid] if len(ys) % 2 == 1 else 0.5 * (ys[mid - 1] + ys[mid])
            cur_y = yields[-1]
            pct_rank = sum(1 for v in ys if v <= cur_y) / len(ys) * 100.0
            result["yield_5y_min"] = round(ys[0], 2)
            result["yield_5y_median"] = round(med, 2)
            result["yield_5y_max"] = round(ys[-1], 2)
            result["yield_5y_percentile"] = round(pct_rank, 1)
    except Exception:
        pass
    return result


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

        annual_div_ps, actual_dy, div_pay_months, last_ex_div = _extract_dividend_profile(tk, price)
        if actual_dy > 0:
            div_yield_pct = actual_dy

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
            annual_dividend_per_share=annual_div_ps,
            dividend_pay_months=div_pay_months,
            ex_dividend_date=last_ex_div,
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
    """Fetch live SCHD price, trailing 12M dividends, 5Y yield band, CAGR & USD/KRW rate."""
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
    pay_months: List[int] = [3, 6, 9, 12]
    band: Dict = {}

    try:
        tk = yf.Ticker("SCHD")
        hist_full = tk.history(period="6y")
        if hist_full is not None and not hist_full.empty:
            p = _safe_float(hist_full["Close"].dropna().iloc[-1])
            if p and p > 0:
                price = round(p, 2)

        divs = tk.dividends
        if divs is not None and not divs.empty:
            recent = divs.tail(4)
            months_seen = set()
            for dt, amt in recent.items():
                a = _safe_float(amt)
                if a is not None and a > 0:
                    ts = pd.Timestamp(dt)
                    months_seen.add(int(ts.month))
                    payouts.append(
                        {
                            "date": ts.strftime("%Y-%m-%d"),
                            "amount": round(a, 4),
                        }
                    )
            if months_seen:
                pay_months = sorted(months_seen)
            annual_div = round(sum(p["amount"] for p in payouts), 4)
            band = _compute_yield_5y_band(hist_full, divs)

        if price > 0 and annual_div > 0:
            div_yield = round((annual_div / price) * 100.0, 2)
    except Exception:
        pass

    monthly_div = round(annual_div / 12.0, 4)
    quarterly_avg = round(annual_div / len(payouts), 4) if payouts else 0.0

    pct = band.get("yield_5y_percentile")
    if pct is None:
        val_zone = "적정 구간"
    elif pct >= 70:
        val_zone = "역사적 저평가 (고배당 매력)"
    elif pct <= 30:
        val_zone = "역사적 고평가 (저배당 구간)"
    else:
        val_zone = "5년 적정 구간"

    return {
        "ticker": "SCHD",
        "name": "Schwab U.S. Dividend Equity ETF",
        "price": price,
        "usd_krw": usd_krw,
        "annual_dividend_per_share": annual_div,
        "quarterly_avg_per_share": quarterly_avg,
        "monthly_dividend_per_share": monthly_div,
        "dividend_yield_pct": div_yield,
        "pay_months": pay_months,
        "us_withholding_tax_rate": 0.15,
        "recent_payouts": list(reversed(payouts)),
        "yield_5y_min": band.get("yield_5y_min"),
        "yield_5y_median": band.get("yield_5y_median"),
        "yield_5y_max": band.get("yield_5y_max"),
        "yield_5y_percentile": pct,
        "valuation_zone": val_zone,
        "div_cagr_5y_pct": band.get("div_cagr_5y_pct"),
        "next_ex_div_est": band.get("next_ex_div_est"),
        "as_of": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


# (ticker, Korean label, category, expense_ratio_pct, asset_role)
CORE_ETFS = [
    # 지수 · 성장 (index)
    ("QQQ", "나스닥 100 대표 ETF", "index", 0.20, "growth"),
    ("QQQM", "나스닥 100 저보수 적립형", "index", 0.15, "growth"),
    ("QLD", "나스닥 100 2배 레버리지", "index", 0.95, "growth"),
    ("VOO", "S&P 500 저보수 대표", "index", 0.03, "growth"),
    ("SPY", "S&P 500 최대 유동성", "index", 0.09, "growth"),
    ("VTI", "미국 전체 주식시장", "index", 0.03, "growth"),
    ("VUG", "미국 대형 성장주", "index", 0.04, "growth"),
    # 배당 · 인컴 (dividend)
    ("SCHD", "미국 배당성장 100선", "dividend", 0.06, "dividend"),
    ("VIG", "10년+ 배당성장 우량주", "dividend", 0.06, "dividend"),
    ("DGRO", "미국 배당성장 분산", "dividend", 0.08, "dividend"),
    ("VYM", "미국 고배당 대형주", "dividend", 0.06, "dividend"),
    ("JEPI", "S&P 500 커버드콜 월배당", "dividend", 0.35, "dividend"),
    ("JEPQ", "나스닥 100 커버드콜 월배당", "dividend", 0.35, "dividend"),
    # 섹터 · 테마 (sector)
    ("SOXX", "미국 반도체 핵심 ETF", "sector", 0.35, "growth"),
    ("SMH", "글로벌 반도체 집중 ETF", "sector", 0.35, "growth"),
    ("XLK", "미국 빅테크 · IT 섹터", "sector", 0.09, "growth"),
    # 채권 · 안전자산 (defensive)
    ("TLT", "미국 20년+ 장기국채", "defensive", 0.15, "defensive"),
    ("SGOV", "미국 초단기국채 (현금파킹)", "defensive", 0.09, "defensive"),
    ("GLD", "국제 금 현물 ETF", "defensive", 0.40, "defensive"),
]


def _fetch_single_etf(
    ticker: str,
    label: str,
    category: str,
    expense_ratio_pct: float,
    asset_role: str,
    fear_100: float,
    charts_dir: Optional[Path] = None,
) -> Optional[Dict]:
    """Fetch price, trend, dividend profile, 1Y backtest & 5-tier DCA score for an ETF."""
    from scoring import score_etf_metrics

    try:
        tk = yf.Ticker(ticker)
        hist_full = tk.history(period="max")
        if hist_full is None or hist_full.empty or len(hist_full) < 30:
            return None
        _export_chart_json(ticker, hist_full, charts_dir)
        hist_3y = hist_full.tail(756)
        hist = hist_full.tail(252)

        closes = hist["Close"].dropna()
        price = _safe_float(closes.iloc[-1])
        prev_price = _safe_float(closes.iloc[-2]) if len(closes) >= 2 else price
        if not price or price <= 0:
            return None

        day_change_pct = round(((price - prev_price) / prev_price) * 100.0, 2) if prev_price else 0.0
        high_52w = _safe_float(closes.max()) or price
        low_52w = _safe_float(closes.min()) or price
        drawdown_52w = round((price - high_52w) / high_52w, 4)

        ma50_gap = 0.0
        if len(closes) >= 50:
            ma50 = float(closes.tail(50).mean())
            if ma50 > 0:
                ma50_gap = round((price - ma50) / ma50, 4)

        ma200_gap = 0.0
        if len(closes) >= 200:
            ma200 = float(closes.tail(200).mean())
            if ma200 > 0:
                ma200_gap = round((price - ma200) / ma200, 4)

        ret_1m = None
        if len(closes) >= 22:
            p1m = _safe_float(closes.iloc[-22])
            if p1m and p1m > 0:
                ret_1m = round((price - p1m) / p1m, 4)

        ret_1y = None
        if len(closes) >= 200:
            p1y = _safe_float(closes.iloc[0])
            if p1y and p1y > 0:
                ret_1y = round((price - p1y) / p1y, 4)

        rsi_14 = _compute_rsi(closes, 14) or 50.0
        annual_div_ps, div_yield, div_pay_months, last_ex_div = _extract_dividend_profile(tk, price)

        yield_5y_median = None
        if category == "dividend":
            band = _compute_yield_5y_band(hist_full, tk.dividends)
            yield_5y_median = band.get("yield_5y_median")

        scored = score_etf_metrics(
            ticker=ticker,
            label=label,
            category=category,
            price=price,
            drawdown_52w=drawdown_52w,
            ma50_gap=ma50_gap,
            ma200_gap=ma200_gap,
            rsi_14=rsi_14,
            fear_100=fear_100,
            dividend_yield_pct=div_yield,
            expense_ratio_pct=expense_ratio_pct,
            return_1m=ret_1m,
            return_1y=ret_1y,
            yield_5y_median=yield_5y_median,
        )

        bt_1y = _compute_1y_dca_backtest(hist_3y["Close"].dropna())

        step = max(1, len(closes) // 25)
        sampled = list(closes.iloc[::step])
        if not sampled or float(sampled[-1]) != price:
            sampled.append(price)
        sparkline = [round(float(v), 2) for v in sampled[-26:]]

        return {
            "ticker": ticker,
            "label": label,
            "category": category,
            "asset_role": asset_role,
            "expense_ratio_pct": expense_ratio_pct,
            "price": round(price, 2),
            "day_change_pct": day_change_pct,
            "high_52w": round(high_52w, 2),
            "low_52w": round(low_52w, 2),
            "drawdown_52w": drawdown_52w,
            "ma50_gap": ma50_gap,
            "ma200_gap": ma200_gap,
            "return_1m_pct": round(ret_1m * 100.0, 2) if ret_1m is not None else None,
            "return_1y_pct": round(ret_1y * 100.0, 2) if ret_1y is not None else None,
            "rsi_14": round(rsi_14, 1),
            "dividend_yield_pct": div_yield,
            "annual_dividend_per_share": annual_div_ps,
            "dividend_pay_months": div_pay_months,
            "ex_dividend_date": last_ex_div,
            "yield_5y_median": yield_5y_median,
            "dca_score": scored["dca_score"],
            "multiplier": scored["multiplier"],
            "signal": scored["signal"],
            "signal_emoji": scored["signal_emoji"],
            "breakdown": scored["breakdown"],
            "summary_reasons": scored["summary_reasons"],
            "bull_points": scored["bull_points"],
            "bear_points": scored["bear_points"],
            "backtest_1y": bt_1y,
            "sparkline_1y": sparkline,
        }
    except Exception:
        return None


def fetch_etf_summaries(
    macro: MarketMacro, charts_dir: Optional[Path] = None
) -> List[Dict]:
    """Fetch live summaries for 18 representative US ETFs across 4 categories."""
    from scoring import score_market_fear

    fear_raw, _ = score_market_fear(macro)
    fear_100 = round((fear_raw / 20.0) * 100.0, 1)

    results: Dict[str, Dict] = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {
            pool.submit(_fetch_single_etf, tk, lbl, cat, exp, role, fear_100, charts_dir): tk
            for tk, lbl, cat, exp, role in CORE_ETFS
        }
        for fut in as_completed(futures):
            res = fut.result()
            if res is not None:
                results[res["ticker"]] = res

    return [results[tk] for tk, _, _, _, _ in CORE_ETFS if tk in results]


# ---------------------------------------------------------------------------
# Korean Stocks & Domestic-Listed ETFs (KRX / KRW Native)
# ---------------------------------------------------------------------------

# (yahoo_symbol, krx_code, Korean name, kind, asset_role, description)
KOREAN_ASSETS = [
    ("458730.KS", "458730", "TIGER 미국배당다우존스", "etf", "dividend", "한국판 SCHD 월배당 · 연금/ISA 핵심"),
    ("360750.KS", "360750", "TIGER 미국S&P500", "etf", "growth", "국내 상장 S&P 500 대표 ETF"),
    ("133690.KS", "133690", "TIGER 미국나스닥100", "etf", "growth", "국내 상장 미국 나스닥 100 대표"),
    ("379800.KS", "379800", "KODEX 미국S&P500", "etf", "growth", "저보수 연금·ISA S&P 500 ETF"),
    ("379810.KS", "379810", "KODEX 미국나스닥100", "etf", "growth", "저보수 연금·ISA 나스닥 100 ETF"),
    ("446720.KS", "446720", "SOL 미국배당다우존스", "etf", "dividend", "월배당 미국 배당성장 ETF"),
    ("465580.KS", "465580", "ACE 미국빅테크TOP7 Plus", "etf", "growth", "미국 빅테크 M7 집중 성장 ETF"),
    ("441680.KS", "441680", "TIGER 미국나스닥100커버드콜", "etf", "dividend", "한국판 JEPQ 월배당 커버드콜"),
    ("005930.KS", "005930", "삼성전자", "stock", "growth", "국내 시총 1위 반도체 · 전자"),
    ("000660.KS", "000660", "SK하이닉스", "stock", "growth", "국내 AI 메모리 반도체 대표주"),
    ("0167A0.KS", "0167A0", "SOL AI반도체TOP2플러스", "etf", "growth", "삼성전자 · SK하이닉스 TOP2 집중 ETF"),
    ("0051G0.KS", "0051G0", "SOL 미국원자력SMR", "etf", "growth", "미국 원자력 · SMR 테마 ETF"),
]


def _fetch_naver_krx_basic(code: str) -> Optional[Tuple[float, float]]:
    """Fetch freshest KRW price & day_change_pct from Naver Finance mobile API."""
    url = f"https://m.stock.naver.com/api/stock/{code}/basic"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        raw_px = str(data.get("closePrice") or "").replace(",", "").strip()
        raw_pct = str(data.get("fluctuationsRatio") or "0").replace(",", "").strip()
        px = _safe_float(raw_px)
        pct = _safe_float(raw_pct)
        if px and px > 0:
            return round(px, 0), round(pct or 0.0, 2)
    except Exception:
        pass
    return None


def _fetch_single_korean_asset(
    yf_sym: str,
    code: str,
    name: str,
    kind: str,
    asset_role: str,
    desc: str,
    fear_100: float,
    charts_dir: Optional[Path] = None,
) -> Optional[Dict]:
    """Fetch KRW OHLCV, daily change, trend, dividend yield & DCA signal for one KRX ticker."""
    from scoring import score_etf_metrics

    try:
        tk = yf.Ticker(yf_sym)
        hist_full = tk.history(period="max")
        if hist_full is None or hist_full.empty:
            return None
        _export_chart_json(code, hist_full, charts_dir)
        hist = hist_full.tail(252)

        closes = hist["Close"].dropna()
        if closes.empty:
            return None
        price_krw = _safe_float(closes.iloc[-1])
        prev_krw = _safe_float(closes.iloc[-2]) if len(closes) >= 2 else price_krw
        if not price_krw or price_krw <= 0:
            return None

        day_change_pct = round(((price_krw - prev_krw) / prev_krw) * 100.0, 2) if prev_krw else 0.0

        # Prefer Naver Finance live/closing price when available (faster KRX close sync)
        nv = _fetch_naver_krx_basic(code)
        if nv:
            price_krw, day_change_pct = nv

        high_52w = max(_safe_float(closes.max()) or price_krw, price_krw)
        low_52w = min(_safe_float(closes.min()) or price_krw, price_krw)
        drawdown_52w = round((price_krw - high_52w) / high_52w, 4) if high_52w > 0 else 0.0

        ma50_gap = 0.0
        if len(closes) >= 50:
            ma50 = float(closes.tail(50).mean())
            if ma50 > 0:
                ma50_gap = round((price_krw - ma50) / ma50, 4)

        ma200_gap = 0.0
        if len(closes) >= 200:
            ma200 = float(closes.tail(200).mean())
            if ma200 > 0:
                ma200_gap = round((price_krw - ma200) / ma200, 4)

        rsi_14 = _compute_rsi(closes, 14) or 50.0
        ann_div_krw, div_yield, pay_months, last_ex = _extract_dividend_profile(tk, price_krw)

        scored = score_etf_metrics(
            ticker=code,
            label=name,
            category="sector" if kind == "etf" else "index",
            price=price_krw,
            drawdown_52w=drawdown_52w,
            ma50_gap=ma50_gap,
            ma200_gap=ma200_gap,
            rsi_14=rsi_14,
            fear_100=fear_100,
            dividend_yield_pct=div_yield,
        )

        step = max(1, len(closes) // 25)
        sampled = list(closes.iloc[::step])
        if not sampled or round(float(sampled[-1])) != round(price_krw):
            sampled.append(price_krw)
        sparkline = [round(float(v), 0) for v in sampled[-26:]]

        return {
            "ticker": code,
            "yf_symbol": yf_sym,
            "name": name,
            "label": desc,
            "kind": kind,
            "market": "KR",
            "currency": "KRW",
            "asset_role": asset_role,
            "price_krw": round(price_krw, 0),
            "day_change_pct": day_change_pct,
            "high_52w_krw": round(high_52w, 0),
            "low_52w_krw": round(low_52w, 0),
            "drawdown_52w": drawdown_52w,
            "ma50_gap": ma50_gap,
            "ma200_gap": ma200_gap,
            "rsi_14": round(rsi_14, 1),
            "dividend_yield_pct": div_yield,
            "annual_dividend_krw": round(ann_div_krw, 0),
            "dividend_pay_months": pay_months,
            "ex_dividend_date": last_ex,
            "dca_score": scored["dca_score"],
            "multiplier": scored["multiplier"],
            "signal": scored["signal"],
            "signal_emoji": scored["signal_emoji"],
            "breakdown": scored["breakdown"],
            "bull_points": scored["bull_points"],
            "bear_points": scored["bear_points"],
            "sparkline_1y": sparkline,
        }
    except Exception:
        return None


def fetch_fx_5y_band(charts_dir: Optional[Path] = None) -> Dict:
    """Fetch 5-year USD/KRW daily history, export USDKRW.json chart & compute percentile band."""
    try:
        hist = yf.Ticker("KRW=X").history(period="6y")
        if hist is None or hist.empty:
            return {}
        base = hist[hist["Close"].between(850.0, 2000.0)].copy()
        if base.empty:
            return {}
        _export_chart_json("USDKRW", base, charts_dir)
        closes = [float(v) for v in base["Close"].dropna().tail(1265)]
        if len(closes) < 20:
            return {}
        s_vals = sorted(closes)
        cur = closes[-1]
        pct = round(sum(1 for v in s_vals if v <= cur) / len(s_vals) * 100.0, 1)

        def _avg_tail(n: int) -> float:
            sub = closes[-min(len(closes), n) :]
            return round(sum(sub) / len(sub), 1) if sub else round(cur, 1)

        idx = base.index.tz_localize(None) if base.index.tz is not None else base.index
        m_close = pd.Series(base["Close"].values, index=idx).resample("ME").last().dropna().tail(72)
        monthly_fx = {pd.Timestamp(dt).strftime("%Y-%m"): round(float(v), 1) for dt, v in m_close.items()}

        return {
            "current": round(cur, 2),
            "min_5y": round(s_vals[0], 1),
            "p25_5y": round(s_vals[len(s_vals) // 4], 1),
            "median_5y": round(s_vals[len(s_vals) // 2], 1),
            "p75_5y": round(s_vals[(len(s_vals) * 3) // 4], 1),
            "max_5y": round(s_vals[-1], 1),
            "percentile_5y": pct,
            "avg_6m": _avg_tail(126),
            "avg_1y": _avg_tail(252),
            "avg_2y": _avg_tail(504),
            "avg_3y": _avg_tail(756),
            "avg_5y": _avg_tail(1260),
            "monthly_fx": monthly_fx,
        }
    except Exception:
        return {}


def fetch_korean_assets(
    macro: MarketMacro, charts_dir: Optional[Path] = None
) -> List[Dict]:
    """Fetch live KRX prices, trends & signals for tracked Korean stocks & ETFs."""
    from scoring import score_market_fear

    fear_raw, _ = score_market_fear(macro)
    fear_100 = round((fear_raw / 20.0) * 100.0, 1)

    results: Dict[str, Dict] = {}
    with ThreadPoolExecutor(max_workers=5) as pool:
        futures = {
            pool.submit(_fetch_single_korean_asset, yfs, code, nm, kd, role, desc, fear_100, charts_dir): code
            for yfs, code, nm, kd, role, desc in KOREAN_ASSETS
        }
        for fut in as_completed(futures):
            res = fut.result()
            if res is not None:
                results[res["ticker"]] = res

    return [results[code] for _, code, _, _, _, _ in KOREAN_ASSETS if code in results]


