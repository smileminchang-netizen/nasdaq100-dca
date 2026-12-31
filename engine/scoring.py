"""Nasdaq-100 DCA Scoring Engine & Cash Reserve ("공포 총알") Allocator.

3-Layer Architecture:
  Layer 1: Fundamental Red-Flag Gate (blocks falling knives)
  Layer 2: 4-Axis 100-Point Scoring (Quality 35 / Fear 20 / Price 25 / Popularity 20)
  Layer 3: Multiplier Conversion (0.0x ~ 2.0x) & Cash Reserve Allocation
"""

from __future__ import annotations

from dataclasses import dataclass, field, asdict
from typing import Dict, List, Optional, Tuple


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def clamp(value: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, value))


def piecewise_linear(x: float, points: List[Tuple[float, float]]) -> float:
    """Piecewise linear interpolation over sorted (x, y) control points."""
    if x <= points[0][0]:
        return points[0][1]
    if x >= points[-1][0]:
        return points[-1][1]
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        if x0 <= x <= x1:
            if x1 == x0:
                return y1
            t = (x - x0) / (x1 - x0)
            return y0 + t * (y1 - y0)
    return points[-1][1]


def percentile_ranks(values: Dict[str, Optional[float]], lo: float, hi: float) -> Dict[str, float]:
    """Compute 0.0~1.0 percentile rank across a universe, winsorized to [lo, hi]."""
    valid = {k: clamp(v, lo, hi) for k, v in values.items() if v is not None}
    if len(valid) < 2:
        return {k: 0.5 for k in values}
    sorted_vals = sorted(valid.values())
    n = len(sorted_vals)
    ranks: Dict[str, float] = {}
    for k, raw in values.items():
        if raw is None:
            ranks[k] = 0.5
            continue
        v = clamp(raw, lo, hi)
        # Average rank for ties
        less = sum(1 for s in sorted_vals if s < v)
        equal = sum(1 for s in sorted_vals if s == v)
        ranks[k] = (less + 0.5 * (equal - 1)) / (n - 1)
    return ranks


# ---------------------------------------------------------------------------
# Data Models
# ---------------------------------------------------------------------------

@dataclass
class MarketMacro:
    """Shared daily market sentiment metrics for Nasdaq-100."""
    vxn: float                  # Nasdaq-100 Volatility Index (e.g., 20.5)
    cnn_fear_greed: float       # 0 (Extreme Fear) ~ 100 (Extreme Greed)
    qqq_ma200_gap: float        # (QQQ - MA200) / MA200, e.g., +0.08 or -0.06
    as_of: str = ""


@dataclass
class StockMetrics:
    """Raw fundamental, valuation, and popularity metrics for one Nasdaq-100 stock."""
    ticker: str
    name: str
    sector: str
    price: float

    # Layer 1 Red-Flag inputs
    rev_yoy_q1: Optional[float] = None          # Most recent quarter YoY rev growth
    rev_yoy_q2: Optional[float] = None          # Prior quarter YoY rev growth
    ttm_ocf: Optional[float] = None             # Trailing 12M operating cash flow ($)
    opm_3y_avg: Optional[float] = None          # 3-year average operating margin
    interest_coverage: Optional[float] = None   # EBIT / Interest Expense
    net_debt_to_ebitda: Optional[float] = None

    # Axis 1: Quality & Reinvestment (35 pts)
    revenue_growth_yoy: Optional[float] = None
    operating_income_growth_yoy: Optional[float] = None
    operating_margin: Optional[float] = None
    fcf_margin: Optional[float] = None          # FCF / Revenue
    reinvestment_ratio: Optional[float] = None  # (CapEx + R&D) / Revenue
    roic: Optional[float] = None

    # Axis 3: Price & Valuation (25 pts)
    drawdown_52w: Optional[float] = None        # Negative fraction, e.g., -0.18
    forward_pe: Optional[float] = None
    pe_3y_median: Optional[float] = None
    peg_ratio: Optional[float] = None

    # Axis 4: Popularity & Hype (20 pts)
    analyst_buy_ratio: Optional[float] = None   # 0.0 ~ 1.0 (Buy+StrongBuy / Total)
    dollar_volume_rank: Optional[float] = None  # 0.0 ~ 1.0 within Nasdaq-100
    rsi_14: Optional[float] = None              # 0 ~ 100
    trends_ratio: Optional[float] = None        # 4w avg / 52w avg (1.0 = normal)
    return_1m: Optional[float] = None           # 1-month return, e.g., +0.12
    news_sentiment: Optional[float] = None      # -1.0 (very negative) ~ +1.0 (very positive)

    # Extra monitoring fields (Finviz / Yahoo Finance / TheRich style)
    day_change_pct: float = 0.0
    high_52w: Optional[float] = None
    low_52w: Optional[float] = None
    market_cap_b: Optional[float] = None        # Market cap in $ Billions
    target_mean_price: Optional[float] = None
    dividend_yield_pct: float = 0.0
    annual_dividend_per_share: float = 0.0
    dividend_pay_months: List[int] = field(default_factory=list)
    ex_dividend_date: Optional[str] = None
    earnings_date: Optional[str] = None
    sparkline_1y: List[float] = field(default_factory=list)
    short_pct_float: Optional[float] = None
    insider_buys_6m: int = 0
    insider_sells_6m: int = 0
    insider_signal: str = "중립"
    backtest_1y: Dict[str, float] = field(default_factory=dict)


@dataclass
class ScoreWeights:
    """Customizable 4-axis weights (default 35 / 20 / 25 / 20)."""
    quality: float = 35.0
    fear: float = 20.0
    price: float = 25.0
    popularity: float = 20.0

    def total(self) -> float:
        return self.quality + self.fear + self.price + self.popularity


@dataclass
class ScoredStock:
    ticker: str
    name: str
    sector: str
    price: float

    # Normalized 0~100 axis scores (enables instant client-side slider recalculation)
    quality_100: float
    fear_100: float
    price_100: float
    popularity_100: float

    # Weighted contributions under active weights
    quality_pts: float
    fear_pts: float
    price_pts: float
    popularity_pts: float
    total_score: float

    # Layer 1 & Layer 3 outputs
    red_flags: List[str]
    cap_reason: Optional[str]
    multiplier: float
    signal: str
    signal_emoji: str
    summary_reasons: List[str]

    # Sub-metric breakdown & rich monitoring metadata for detail/chart views
    breakdown: Dict[str, float] = field(default_factory=dict)
    day_change_pct: float = 0.0
    high_52w: Optional[float] = None
    low_52w: Optional[float] = None
    market_cap_b: Optional[float] = None
    target_upside_pct: Optional[float] = None
    dividend_yield_pct: float = 0.0
    annual_dividend_per_share: float = 0.0
    dividend_pay_months: List[int] = field(default_factory=list)
    ex_dividend_date: Optional[str] = None
    earnings_date: Optional[str] = None
    sparkline_1y: List[float] = field(default_factory=list)
    raw_metrics: Dict[str, Optional[float]] = field(default_factory=dict)
    short_pct_float: Optional[float] = None
    insider_buys_6m: int = 0
    insider_sells_6m: int = 0
    insider_signal: str = "중립"
    bull_points: List[str] = field(default_factory=list)
    bear_points: List[str] = field(default_factory=list)
    persona_verdicts: Dict[str, str] = field(default_factory=dict)
    backtest_1y: Dict[str, float] = field(default_factory=dict)
    score_delta: Optional[float] = None
    prev_signal: Optional[str] = None
    signal_changed: bool = False

    def to_dict(self) -> Dict:
        return asdict(self)


# ---------------------------------------------------------------------------
# Layer 1: Red-Flag Gate
# ---------------------------------------------------------------------------

def evaluate_red_flags(s: StockMetrics) -> List[str]:
    flags: List[str] = []

    if (
        s.rev_yoy_q1 is not None
        and s.rev_yoy_q2 is not None
        and s.rev_yoy_q1 < 0
        and s.rev_yoy_q2 < 0
    ):
        flags.append("2분기 연속 매출 역성장")

    if s.ttm_ocf is not None and s.ttm_ocf < 0:
        flags.append("TTM 영업현금흐름(OCF) 적자")

    if (
        s.operating_margin is not None
        and s.opm_3y_avg is not None
        and s.opm_3y_avg > 0.02
        and s.operating_margin < s.opm_3y_avg * 0.5
    ):
        flags.append("영업이익률 3년 평균 대비 50% 이상 급락")

    is_net_cash = s.net_debt_to_ebitda is not None and s.net_debt_to_ebitda < 0
    leverage_bad = (
        (not is_net_cash and s.interest_coverage is not None and s.interest_coverage < 2.0)
        or (s.net_debt_to_ebitda is not None and s.net_debt_to_ebitda > 5.0)
    )
    if leverage_bad:
        flags.append("재무 레버리지 경고 (이자보상배율<2 또는 순부채/EBITDA>5)")

    return flags


# ---------------------------------------------------------------------------
# Layer 2: 4-Axis Scoring
# ---------------------------------------------------------------------------

def score_market_fear(macro: MarketMacro) -> Tuple[float, Dict[str, float]]:
    """Axis 2: Market Fear (max 20 pts)."""
    vxn_pts = piecewise_linear(
        macro.vxn,
        [(12.0, 0.5), (15.0, 1.0), (22.0, 4.0), (32.0, 8.0)],
    )
    fg_clamped = clamp(macro.cnn_fear_greed, 0.0, 100.0)
    fg_pts = 7.0 * (100.0 - fg_clamped) / 100.0

    ma200_pts = piecewise_linear(
        macro.qqq_ma200_gap,
        [(-0.10, 5.0), (0.0, 3.0), (0.15, 0.0)],
    )

    total = round(vxn_pts + fg_pts + ma200_pts, 2)
    return total, {
        "vxn_pts": round(vxn_pts, 2),
        "fear_greed_pts": round(fg_pts, 2),
        "qqq_ma200_pts": round(ma200_pts, 2),
    }


def _sector_reinvestment_medians(stocks: List[StockMetrics]) -> Dict[str, float]:
    by_sector: Dict[str, List[float]] = {}
    for s in stocks:
        if s.reinvestment_ratio is not None and s.reinvestment_ratio >= 0:
            by_sector.setdefault(s.sector, []).append(s.reinvestment_ratio)
    medians: Dict[str, float] = {}
    for sec, vals in by_sector.items():
        vals_sorted = sorted(vals)
        mid = len(vals_sorted) // 2
        medians[sec] = (
            vals_sorted[mid]
            if len(vals_sorted) % 2 == 1
            else 0.5 * (vals_sorted[mid - 1] + vals_sorted[mid])
        )
    # Sensible sector defaults when scoring a small subset / single stock
    defaults = {
        "Technology": 0.18,
        "Semiconductors": 0.22,
        "Communication Services": 0.16,
        "Healthcare": 0.15,
        "Consumer Discretionary": 0.07,
        "Consumer Staples": 0.04,
        "Industrials": 0.06,
        "Utilities": 0.18,
    }
    for sec, val in defaults.items():
        medians.setdefault(sec, val)
    return medians


def score_quality_universe(
    stocks: List[StockMetrics],
) -> Dict[str, Tuple[float, Dict[str, float]]]:
    """Axis 1: Quality & Reinvestment (max 35 pts) across the universe."""
    use_peer_ranks = len(stocks) >= 30
    rev_ranks = percentile_ranks(
        {s.ticker: s.revenue_growth_yoy for s in stocks}, -0.30, 0.60
    )
    oi_ranks = percentile_ranks(
        {s.ticker: s.operating_income_growth_yoy for s in stocks}, -0.40, 0.80
    )
    opm_ranks = percentile_ranks(
        {s.ticker: s.operating_margin for s in stocks}, -0.10, 0.55
    )
    sec_medians = _sector_reinvestment_medians(stocks)

    results: Dict[str, Tuple[float, Dict[str, float]]] = {}
    for s in stocks:
        # 1) Revenue growth (6 pts)
        if use_peer_ranks:
            rev_pts = 6.0 * rev_ranks[s.ticker]
        elif s.revenue_growth_yoy is not None:
            rev_pts = piecewise_linear(
                s.revenue_growth_yoy, [(-0.10, 0.0), (0.05, 2.5), (0.15, 4.5), (0.30, 6.0)]
            )
        else:
            rev_pts = 3.0

        # 2) Operating income growth (6 pts)
        if use_peer_ranks:
            oi_pts = 6.0 * oi_ranks[s.ticker]
        elif s.operating_income_growth_yoy is not None:
            oi_pts = piecewise_linear(
                s.operating_income_growth_yoy, [(-0.15, 0.0), (0.05, 2.5), (0.20, 4.5), (0.40, 6.0)]
            )
        else:
            oi_pts = 3.0

        # 3) Operating margin (5 pts)
        if use_peer_ranks:
            opm_pts = 5.0 * opm_ranks[s.ticker]
        elif s.operating_margin is not None:
            opm_pts = piecewise_linear(
                s.operating_margin, [(0.0, 0.5), (0.15, 2.5), (0.35, 5.0)]
            )
        else:
            opm_pts = 2.5

        # 4) FCF margin (6 pts)
        if s.fcf_margin is not None:
            fcf_pts = piecewise_linear(
                s.fcf_margin, [(-0.05, 0.0), (0.05, 2.0), (0.15, 4.0), (0.28, 6.0)]
            )
        else:
            fcf_pts = 3.0

        # 5) Reinvestment ratio vs sector median (5 pts)
        if s.reinvestment_ratio is not None:
            med = max(sec_medians.get(s.sector, 0.12), 0.02)
            rel = s.reinvestment_ratio / med
            reinv_pts = piecewise_linear(
                rel, [(0.2, 0.5), (0.6, 2.0), (1.0, 3.5), (1.5, 5.0), (2.2, 4.5), (3.0, 3.0)]
            )
            # Penalize heavy cash burn with negative FCF
            if s.fcf_margin is not None and s.fcf_margin < 0 and s.reinvestment_ratio > 0.30:
                reinv_pts = min(reinv_pts, 1.5)
        else:
            reinv_pts = 2.5

        # 6) ROIC (7 pts)
        if s.roic is not None:
            roic_pts = piecewise_linear(
                s.roic, [(0.04, 0.0), (0.10, 3.0), (0.18, 5.5), (0.25, 7.0)]
            )
        else:
            roic_pts = 3.5

        total = round(rev_pts + oi_pts + opm_pts + fcf_pts + reinv_pts + roic_pts, 2)
        results[s.ticker] = (
            total,
            {
                "rev_growth_pts": round(rev_pts, 2),
                "oi_growth_pts": round(oi_pts, 2),
                "opm_pts": round(opm_pts, 2),
                "fcf_margin_pts": round(fcf_pts, 2),
                "reinvestment_pts": round(reinv_pts, 2),
                "roic_pts": round(roic_pts, 2),
            },
        )
    return results


def score_price_attractiveness(s: StockMetrics) -> Tuple[float, Dict[str, float]]:
    """Axis 3: Price & Valuation Pullback (max 25 pts)."""
    # 1) 52-week drawdown (10 pts)
    if s.drawdown_52w is not None:
        dd = min(0.0, s.drawdown_52w)  # Ensure non-positive
        dd_pts = piecewise_linear(
            dd, [(-0.32, 10.0), (-0.20, 7.5), (-0.10, 4.5), (-0.03, 1.5), (0.0, 0.5)]
        )
    else:
        dd_pts = 5.0

    # 2) Forward PER vs own 3-year median PER (10 pts)
    if (
        s.forward_pe is not None
        and s.pe_3y_median is not None
        and s.forward_pe > 0
        and s.pe_3y_median > 0
    ):
        pe_ratio = s.forward_pe / s.pe_3y_median
        pe_pts = piecewise_linear(
            pe_ratio, [(0.78, 10.0), (0.90, 7.5), (1.00, 5.0), (1.15, 2.0), (1.28, 0.0)]
        )
    elif s.forward_pe is not None and s.forward_pe > 0:
        # Fallback when 3y median isn't available yet
        pe_pts = piecewise_linear(
            s.forward_pe, [(15.0, 8.5), (25.0, 5.5), (40.0, 2.5), (65.0, 0.5)]
        )
    else:
        pe_pts = 4.0

    # 3) PEG ratio (5 pts)
    if s.peg_ratio is not None and s.peg_ratio > 0:
        peg_pts = piecewise_linear(
            s.peg_ratio, [(0.8, 5.0), (1.2, 4.2), (1.8, 2.8), (2.5, 1.5), (3.5, 0.0)]
        )
    else:
        peg_pts = 2.5

    total = round(dd_pts + pe_pts + peg_pts, 2)
    return total, {
        "drawdown_pts": round(dd_pts, 2),
        "pe_band_pts": round(pe_pts, 2),
        "peg_pts": round(peg_pts, 2),
    }


def score_popularity_hype(s: StockMetrics) -> Tuple[float, Dict[str, float]]:
    """Axis 4: Base Popularity (+5) & FOMO Overheating Brake (+15) = max 20 pts."""
    # 1) Base popularity / durable preference (5 pts)
    buy_part = 3.0 * clamp(s.analyst_buy_ratio, 0.0, 1.0) if s.analyst_buy_ratio is not None else 1.8
    liq_part = 2.0 * clamp(s.dollar_volume_rank, 0.0, 1.0) if s.dollar_volume_rank is not None else 1.0
    base_pop_pts = buy_part + liq_part

    # 2) RSI(14) contrarian brake (6 pts)
    if s.rsi_14 is not None:
        rsi_pts = piecewise_linear(
            s.rsi_14, [(28.0, 6.0), (40.0, 4.5), (50.0, 3.0), (62.0, 1.5), (72.0, 0.0)]
        )
    else:
        rsi_pts = 3.0

    # 3) Search trend / buzz intensity (5 pts)
    if s.trends_ratio is not None:
        tr = max(0.0, s.trends_ratio)
        ret = s.return_1m if s.return_1m is not None else 0.0
        if tr >= 1.5 and ret > 0.05:
            # FOMO rally: high buzz + rising price -> apply brake
            trends_pts = piecewise_linear(tr, [(1.5, 2.0), (2.2, 0.8), (3.0, 0.0)])
        elif tr >= 1.3 and ret < -0.05:
            # Fear-driven news spike on a pullback -> contrarian opportunity
            trends_pts = piecewise_linear(tr, [(1.3, 3.8), (2.2, 5.0)])
        else:
            # Calm or steady interest
            trends_pts = piecewise_linear(tr, [(0.5, 3.5), (1.0, 3.2), (1.8, 2.2), (2.8, 1.0)])
    else:
        trends_pts = 3.0

    # 4) News sentiment contrarian (4 pts)
    if s.news_sentiment is not None:
        sent = clamp(s.news_sentiment, -1.0, 1.0)
        sent_pts = piecewise_linear(
            sent, [(-0.6, 4.0), (0.0, 2.5), (0.5, 1.2), (0.85, 0.2)]
        )
    else:
        sent_pts = 2.0

    total = round(base_pop_pts + rsi_pts + trends_pts + sent_pts, 2)
    return total, {
        "base_popularity_pts": round(base_pop_pts, 2),
        "rsi_pts": round(rsi_pts, 2),
        "trends_pts": round(trends_pts, 2),
        "sentiment_pts": round(sent_pts, 2),
    }


# ---------------------------------------------------------------------------
# Layer 3: Multiplier Conversion & Reasoning
# ---------------------------------------------------------------------------

def score_to_multiplier(
    total_score: float,
    quality_100: float,
    red_flags: List[str],
) -> Tuple[float, str, str, Optional[str]]:
    """Map total score + guardrails to DCA multiplier & signal."""
    cap_reason: Optional[str] = None

    if len(red_flags) >= 2:
        return 0.0, "매수 보류", "🔴", f"과락 경고 {len(red_flags)}건 발동"

    if total_score >= 80.0:
        mult, sig, emoji = 2.0, "강력 매수 추천", "🔥"
    elif total_score >= 65.0:
        mult, sig, emoji = 1.5, "매수 추천", "🟢"
    elif total_score >= 45.0:
        mult, sig, emoji = 1.0, "보통", "⚪"
    elif total_score >= 30.0:
        mult, sig, emoji = 0.5, "관망", "🟡"
    else:
        mult, sig, emoji = 0.0, "매수 보류", "🔴"

    if len(red_flags) == 1 and mult > 0.5:
        mult, sig, emoji = 0.5, "관망", "🟡"
        cap_reason = f"경고 1건({red_flags[0]})으로 관망 단계 제한"
    elif quality_100 < 40.0 and mult > 0.5:
        mult, sig, emoji = 0.5, "관망", "🟡"
        cap_reason = "펀더멘털 점수 미달(40점 미만)으로 관망 단계 제한"

    return mult, sig, emoji, cap_reason


def build_summary_reasons(
    quality_100: float,
    fear_100: float,
    price_100: float,
    popularity_100: float,
    red_flags: List[str],
    cap_reason: Optional[str],
) -> List[str]:
    reasons: List[str] = []
    if red_flags:
        reasons.append(f"⚠️ 경고: {', '.join(red_flags)}")
    if quality_100 >= 75:
        reasons.append("탄탄한 매출·이익 체력과 우수한 재투자 효율(ROIC)")
    elif quality_100 < 45:
        reasons.append("펀더멘털·재투자 지표가 나스닥100 하위권")

    if fear_100 >= 70:
        reasons.append("시장 공포(VXN/F&G) 구간으로 분할매수 가산 타이밍")
    elif fear_100 <= 30:
        reasons.append("시장 탐욕 구간 — 추격 매수 자제")

    if price_100 >= 70:
        reasons.append("고점 대비 유의미한 눌림목 및 밸류 매력 확보")
    elif price_100 <= 30:
        reasons.append("신고가 근처·밸류 부담 구간")

    if popularity_100 <= 35:
        reasons.append("단기 인기/RSI 과열(FOMO) — 속도 조절 브레이크 작동")
    elif popularity_100 >= 70:
        reasons.append("단기 과열 해소 및 과매도/소외 기회")

    if cap_reason:
        reasons.append(f"안전장치: {cap_reason}")

    return reasons[:3]


def build_bull_bear_and_personas(
    s: StockMetrics,
    q_100: float,
    p_100: float,
    h_100: float,
    flags: List[str],
) -> Tuple[List[str], List[str], Dict[str, str]]:
    """Generate Bull vs Bear debate points & 3 investor-style verdicts (Buffett / Growth / Contrarian)."""
    bulls: List[str] = []
    bears: List[str] = []

    if s.revenue_growth_yoy is not None:
        if s.revenue_growth_yoy >= 0.15:
            bulls.append(f"강한 외형 성장세 (매출 YoY {s.revenue_growth_yoy*100:+.1f}%)")
        elif s.revenue_growth_yoy < 0.03:
            bears.append(f"매출 성장 둔화 (YoY {s.revenue_growth_yoy*100:+.1f}%)")

    if s.roic is not None:
        if s.roic >= 0.18:
            bulls.append(f"높은 자본 효율·재투자 성과 (ROIC {s.roic*100:.1f}%)")
        elif s.roic < 0.08:
            bears.append(f"낮은 자본 효율성 (ROIC {s.roic*100:.1f}%)")

    if s.fcf_margin is not None:
        if s.fcf_margin >= 0.20:
            bulls.append(f"우수한 현금창출력 (FCF 마진 {s.fcf_margin*100:.1f}%)")
        elif s.fcf_margin < 0.02:
            bears.append(f"현금흐름 압박 또는 과도한 CapEx (FCF 마진 {s.fcf_margin*100:.1f}%)")

    if s.drawdown_52w is not None and s.drawdown_52w <= -0.15:
        bulls.append(f"52주 고점 대비 {s.drawdown_52w*100:.1f}% 눌림목 진입")
    elif s.drawdown_52w is not None and s.drawdown_52w > -0.03:
        bears.append("52주 신고가 부근으로 단기 추격 부담")

    if s.rsi_14 is not None and s.rsi_14 >= 68:
        bears.append(f"단기 기술적 과열 (RSI {s.rsi_14:.0f})")
    elif s.rsi_14 is not None and s.rsi_14 <= 36:
        bulls.append(f"단기 과매도 구간 진입 (RSI {s.rsi_14:.0f})")

    if s.short_pct_float is not None and s.short_pct_float >= 8.0:
        bears.append(f"높은 공매도 비중 ({s.short_pct_float:.1f}%) — 변동성 주의")

    if s.insider_buys_6m > 0 and s.insider_buys_6m >= s.insider_sells_6m:
        bulls.append(f"최근 6개월 임원 내부자 매수 우위 (매수 {s.insider_buys_6m}건)")
    elif s.insider_sells_6m >= 5 and s.insider_buys_6m == 0:
        bears.append(f"최근 6개월 내부자 매도 집중 ({s.insider_sells_6m}건)")

    for fl in flags:
        bears.insert(0, f"재무 경고: {fl}")

    if not bulls:
        bulls.append("나스닥 100 핵심 대형주로 기본 유동성·시장 지위 보유")
    if not bears:
        bears.append("뚜렷한 단기 재무 결함 없음 (거시 변동성만 유의)")

    buffett_score = 0.55 * q_100 + 0.45 * p_100 - (25 if flags else 0)
    buffett = "매수 찬성" if buffett_score >= 68 else ("중립" if buffett_score >= 48 else "신중/패스")

    rev_g = (s.revenue_growth_yoy or 0.0) * 100
    growth = (
        "매수 찬성"
        if (rev_g >= 15 and q_100 >= 60 and not flags)
        else ("중립" if (rev_g >= 6 and len(flags) <= 1) else "성장 둔화")
    )

    contra_score = 0.55 * p_100 + 0.45 * h_100
    contrarian = (
        "기회 포착"
        if (contra_score >= 68 and q_100 >= 45 and not flags)
        else ("대기/관망" if contra_score >= 45 else "과열 경계")
    )

    return bulls[:3], bears[:3], {
        "buffett": buffett,
        "growth": growth,
        "contrarian": contrarian,
    }


def score_universe(
    stocks: List[StockMetrics],
    macro: MarketMacro,
    weights: Optional[ScoreWeights] = None,
) -> List[ScoredStock]:
    """Score the full Nasdaq-100 universe and return sorted by total_score desc."""
    w = weights or ScoreWeights()
    w_sum = w.total()
    fear_raw, fear_bd = score_market_fear(macro)
    fear_100 = round((fear_raw / 20.0) * 100.0, 1)

    quality_map = score_quality_universe(stocks)

    scored: List[ScoredStock] = []
    for s in stocks:
        flags = evaluate_red_flags(s)
        q_raw, q_bd = quality_map[s.ticker]
        p_raw, p_bd = score_price_attractiveness(s)
        h_raw, h_bd = score_popularity_hype(s)

        q_100 = round((q_raw / 35.0) * 100.0, 1)
        p_100 = round((p_raw / 25.0) * 100.0, 1)
        h_100 = round((h_raw / 20.0) * 100.0, 1)

        # Apply active weights (normalized to 100 total)
        q_pts = round(q_100 * (w.quality / w_sum), 2)
        f_pts = round(fear_100 * (w.fear / w_sum), 2)
        p_pts = round(p_100 * (w.price / w_sum), 2)
        h_pts = round(h_100 * (w.popularity / w_sum), 2)
        total = round(q_pts + f_pts + p_pts + h_pts, 1)

        mult, sig, emoji, cap_reason = score_to_multiplier(total, q_100, flags)
        reasons = build_summary_reasons(q_100, fear_100, p_100, h_100, flags, cap_reason)

        target_upside = None
        if s.target_mean_price and s.price > 0:
            target_upside = round(((s.target_mean_price - s.price) / s.price) * 100.0, 1)

        bulls, bears, personas = build_bull_bear_and_personas(s, q_100, p_100, h_100, flags)

        scored.append(
            ScoredStock(
                ticker=s.ticker,
                name=s.name,
                sector=s.sector,
                price=round(s.price, 2),
                quality_100=q_100,
                fear_100=fear_100,
                price_100=p_100,
                popularity_100=h_100,
                quality_pts=q_pts,
                fear_pts=f_pts,
                price_pts=p_pts,
                popularity_pts=h_pts,
                total_score=total,
                red_flags=flags,
                cap_reason=cap_reason,
                multiplier=mult,
                signal=sig,
                signal_emoji=emoji,
                summary_reasons=reasons,
                breakdown={**q_bd, **fear_bd, **p_bd, **h_bd},
                day_change_pct=round(s.day_change_pct, 2),
                high_52w=round(s.high_52w, 2) if s.high_52w else None,
                low_52w=round(s.low_52w, 2) if s.low_52w else None,
                market_cap_b=round(s.market_cap_b, 1) if s.market_cap_b else None,
                target_upside_pct=target_upside,
                dividend_yield_pct=round(s.dividend_yield_pct, 2),
                annual_dividend_per_share=round(s.annual_dividend_per_share, 4),
                dividend_pay_months=s.dividend_pay_months,
                ex_dividend_date=s.ex_dividend_date,
                earnings_date=s.earnings_date,
                sparkline_1y=s.sparkline_1y,
                short_pct_float=s.short_pct_float,
                insider_buys_6m=s.insider_buys_6m,
                insider_sells_6m=s.insider_sells_6m,
                insider_signal=s.insider_signal,
                bull_points=bulls,
                bear_points=bears,
                persona_verdicts=personas,
                backtest_1y=s.backtest_1y,
                raw_metrics={
                    "rev_growth_pct": round(s.revenue_growth_yoy * 100, 1) if s.revenue_growth_yoy is not None else None,
                    "oi_growth_pct": round(s.operating_income_growth_yoy * 100, 1) if s.operating_income_growth_yoy is not None else None,
                    "opm_pct": round(s.operating_margin * 100, 1) if s.operating_margin is not None else None,
                    "fcf_margin_pct": round(s.fcf_margin * 100, 1) if s.fcf_margin is not None else None,
                    "reinvestment_pct": round(s.reinvestment_ratio * 100, 1) if s.reinvestment_ratio is not None else None,
                    "roic_pct": round(s.roic * 100, 1) if s.roic is not None else None,
                    "drawdown_52w_pct": round(s.drawdown_52w * 100, 1) if s.drawdown_52w is not None else None,
                    "forward_pe": round(s.forward_pe, 1) if s.forward_pe is not None else None,
                    "pe_3y_median": round(s.pe_3y_median, 1) if s.pe_3y_median is not None else None,
                    "peg_ratio": round(s.peg_ratio, 2) if s.peg_ratio is not None else None,
                    "rsi_14": round(s.rsi_14, 1) if s.rsi_14 is not None else None,
                    "analyst_buy_pct": round(s.analyst_buy_ratio * 100, 0) if s.analyst_buy_ratio is not None else None,
                },
            )
        )

    scored.sort(key=lambda item: (item.multiplier, item.total_score), reverse=True)
    return scored


# ---------------------------------------------------------------------------
# Cash Reserve ("공포 총알") DCA Allocator
# ---------------------------------------------------------------------------

@dataclass
class AllocationPlan:
    periodic_budget: float
    starting_reserve: float
    total_buy_amount: float
    reserve_delta: float       # >0 means saved into reserve, <0 means deployed from reserve
    ending_reserve: float
    orders: List[Dict]


def calculate_dca_allocation(
    watchlist: List[ScoredStock],
    periodic_budget: float,
    current_reserve: float,
    target_weights: Optional[Dict[str, float]] = None,
) -> AllocationPlan:
    """Distribute periodic DCA budget + cash reserve according to multipliers.

    - When multipliers < 1.0x: unspent budget flows INTO cash reserve ("총알 적립").
    - When multipliers > 1.0x: extra demand draws FROM cash reserve ("총알 투입"),
      proportionally capped if reserve is insufficient so you never exceed cash on hand.
    """
    if not watchlist or periodic_budget <= 0:
        return AllocationPlan(
            periodic_budget=periodic_budget,
            starting_reserve=current_reserve,
            total_buy_amount=0.0,
            reserve_delta=periodic_budget,
            ending_reserve=current_reserve + periodic_budget,
            orders=[],
        )

    # Normalize per-stock target weights (equal weight by default)
    if target_weights:
        raw_w = {s.ticker: max(0.0, target_weights.get(s.ticker, 0.0)) for s in watchlist}
        w_total = sum(raw_w.values()) or len(watchlist)
        norm_w = {k: v / w_total for k, v in raw_w.items()}
    else:
        norm_w = {s.ticker: 1.0 / len(watchlist) for s in watchlist}

    base_amounts = {s.ticker: periodic_budget * norm_w[s.ticker] for s in watchlist}
    desired_amounts = {s.ticker: base_amounts[s.ticker] * s.multiplier for s in watchlist}
    total_desired = sum(desired_amounts.values())

    max_available = periodic_budget + max(0.0, current_reserve)
    if total_desired <= max_available:
        final_amounts = desired_amounts
    else:
        # Scale down proportionally so total spend == periodic_budget + current_reserve
        scale = max_available / total_desired
        final_amounts = {k: v * scale for k, v in desired_amounts.items()}

    total_buy = round(sum(final_amounts.values()), 2)
    reserve_delta = round(periodic_budget - total_buy, 2)
    ending_reserve = round(current_reserve + reserve_delta, 2)

    orders = []
    for s in watchlist:
        amt = round(final_amounts[s.ticker], 2)
        base = round(base_amounts[s.ticker], 2)
        orders.append(
            {
                "ticker": s.ticker,
                "name": s.name,
                "signal": f"{s.signal_emoji} {s.signal}",
                "multiplier": s.multiplier,
                "base_amount": base,
                "recommended_amount": amt,
                "diff_from_base": round(amt - base, 2),
                "est_shares": round(amt / s.price, 4) if s.price > 0 else 0.0,
            }
        )

    return AllocationPlan(
        periodic_budget=round(periodic_budget, 2),
        starting_reserve=round(current_reserve, 2),
        total_buy_amount=total_buy,
        reserve_delta=reserve_delta,
        ending_reserve=ending_reserve,
        orders=orders,
    )


# ---------------------------------------------------------------------------
# ETF 5-Tier DCA Scoring Engine (강력 매수 ~ 비추천·과열)
# ---------------------------------------------------------------------------

def score_etf_metrics(
    ticker: str,
    label: str,
    category: str,
    price: float,
    drawdown_52w: float,
    ma50_gap: float,
    ma200_gap: float,
    rsi_14: float,
    fear_100: float,
    dividend_yield_pct: float = 0.0,
    expense_ratio_pct: Optional[float] = None,
    return_1m: Optional[float] = None,
    return_1y: Optional[float] = None,
    yield_5y_median: Optional[float] = None,
) -> Dict:
    """Compute a 0~100 DCA score and 5-tier Buy/Not-Recommended signal for any ETF.

    Breakdown (100 pts total):
      - Pullback vs 52w High: up to 35 pts
      - Market Fear Timing:   up to 25 pts
      - RSI(14) Cooling:      up to 22 pts
      - 200MA Trend Gap:      up to 18 pts
      - Optional Dividend Valuation Bonus/Penalty for income ETFs: -6 ~ +8 pts
    Special handling for ultra-short Treasury cash-parking ETFs (e.g. SGOV):
      Evaluated on cash-parking utility & fear deployment readiness rather than drawdown.
    """
    bulls: List[str] = []
    bears: List[str] = []
    reasons: List[str] = []

    is_cash_etf = ticker.upper() in {"SGOV", "BIL", "SHV"}
    is_dividend_etf = category == "dividend"

    if is_cash_etf:
        pullback_pts = 18.0
        fear_pts = round(25.0 * clamp((100.0 - fear_100) / 100.0, 0.0, 1.0), 2)
        rsi_pts = 12.0
        trend_pts = 10.0
        yield_adj = piecewise_linear(dividend_yield_pct, [(2.0, 0.0), (4.0, 6.0), (5.5, 10.0)])
        total = round(clamp(pullback_pts + fear_pts + rsi_pts + trend_pts + yield_adj, 0.0, 100.0), 1)

        if dividend_yield_pct >= 3.5:
            bulls.append(f"초단기 미국채 연 {dividend_yield_pct:.2f}% 월 이자 수익 (원금 변동 극소)")
        if fear_100 <= 45:
            bulls.append("주식 시장 탐욕·고점 구간 — 공포 총알(대기 현금) 파킹 용도로 적합")
        else:
            bears.append("주식 공포 할인 구간 — 현금 파킹보다 성장·배당 ETF 분할 투입 우선 검토")
        bears.append("장기 자본차익 없음 (금리 인하 시 분배율 점진 하락)")
    else:
        dd = min(0.0, drawdown_52w)
        pullback_pts = round(
            piecewise_linear(
                dd,
                [(-0.26, 35.0), (-0.16, 26.0), (-0.09, 17.5), (-0.03, 7.5), (0.0, 2.0)],
            ),
            2,
        )
        fear_pts = round(25.0 * clamp(fear_100 / 100.0, 0.0, 1.0), 2)
        rsi_pts = round(
            piecewise_linear(
                rsi_14,
                [(26.0, 22.0), (38.0, 16.5), (50.0, 10.5), (62.0, 4.5), (72.0, 0.0)],
            ),
            2,
        )
        trend_pts = round(
            piecewise_linear(
                ma200_gap,
                [(-0.12, 18.0), (-0.04, 13.5), (0.0, 9.5), (0.08, 4.0), (0.16, 0.0)],
            ),
            2,
        )

        yield_adj = 0.0
        if is_dividend_etf and yield_5y_median and yield_5y_median > 0 and dividend_yield_pct > 0:
            ratio = dividend_yield_pct / yield_5y_median
            yield_adj = round(
                piecewise_linear(ratio, [(0.82, -6.0), (0.95, -1.5), (1.0, 0.0), (1.12, 5.0), (1.25, 8.0)]),
                2,
            )

        overheat_penalty = 0.0
        if dd > -0.015 and rsi_14 >= 70.0 and ma200_gap >= 0.12:
            overheat_penalty = -10.0
        elif return_1m is not None and return_1m >= 0.12 and rsi_14 >= 68.0:
            overheat_penalty = -6.0

        total = round(
            clamp(pullback_pts + fear_pts + rsi_pts + trend_pts + yield_adj + overheat_penalty, 0.0, 100.0),
            1,
        )

        if dd <= -0.12:
            bulls.append(f"52주 고점 대비 {dd * 100:.1f}% 조정 — 분할매수 가격 매력 구간")
        elif dd > -0.02:
            bears.append("52주 신고가 부근 — 단기 추격 매수 부담")

        if rsi_14 <= 38:
            bulls.append(f"RSI(14) {rsi_14:.1f} 과매도 진입 — 반등 기대 구간")
        elif rsi_14 >= 68:
            bears.append(f"RSI(14) {rsi_14:.1f} 단기 과열 — 추격 매수 비추천")

        if ma200_gap <= -0.02:
            bulls.append(f"200일 이동평균선 하회({ma200_gap * 100:+.1f}%) — 장기 저가 적립 기회")
        elif ma200_gap >= 0.12:
            bears.append(f"200일선 대비 {ma200_gap * 100:+.1f}% 과이격 — 되돌림 주의")

        if is_dividend_etf and dividend_yield_pct > 0:
            if yield_5y_median and dividend_yield_pct >= yield_5y_median * 1.05:
                bulls.append(
                    f"연 배당률 {dividend_yield_pct:.2f}% (5년 중앙값 {yield_5y_median:.2f}% 상회 · 저평가)"
                )
            elif dividend_yield_pct >= 3.0:
                bulls.append(f"안정적 현금흐름 배당률 연 {dividend_yield_pct:.2f}%")

        if expense_ratio_pct is not None:
            if expense_ratio_pct <= 0.10:
                bulls.append(f"초저보수 운용(연 {expense_ratio_pct:.2f}%) — 장기 복리 적립 유리")
            elif expense_ratio_pct >= 0.35:
                bears.append(f"상대적 높은 운용보수(연 {expense_ratio_pct:.2f}%)")

        if fear_100 >= 65:
            bulls.append("시장 공포 심리 확대 — 공포 총알 가산 매수 타이밍")
        elif fear_100 <= 30:
            bears.append("시장 탐욕 구간 — 분할매수 속도 조절 권장")

    if not bulls:
        bulls.append(f"{label} — 분산 투자 및 장기 적립에 적합한 대표 ETF")
    if not bears:
        bears.append("뚜렷한 기술적 과열 없음 (거시 변동성만 유의)")

    if total >= 78.0:
        mult, sig, emoji = 2.0, "강력 매수 추천", "🔥"
        reasons.append("고점 대비 조정 + 공포/과매도 겹침 — 2.0x 적극 분할매수")
    elif total >= 62.0:
        mult, sig, emoji = 1.5, "매수 추천", "🟢"
        reasons.append("가격·기술적 매력 확보 — 1.5x 비중 확대 매수 추천")
    elif total >= 42.0:
        mult, sig, emoji = 1.0, "보통", "⚪"
        reasons.append("중립 구간 — 정해진 1.0x 정액 적립 유지")
    elif total >= 28.0:
        mult, sig, emoji = 0.5, "관망", "🟡"
        reasons.append("단기 상승 부담 — 0.5x 축소 매수 후 공포 총알 적립")
    else:
        mult, sig, emoji = 0.0, "비추천 (과열)", "🔴"
        reasons.append("신고가·RSI 과열 + 탐욕 구간 — 신규 추격 매수 비추천(대기)")

    return {
        "dca_score": total,
        "multiplier": mult,
        "signal": sig,
        "signal_emoji": emoji,
        "breakdown": {
            "pullback_pts": pullback_pts,
            "fear_pts": fear_pts,
            "rsi_pts": rsi_pts,
            "trend_pts": trend_pts,
            "yield_adj_pts": round(yield_adj, 2),
        },
        "summary_reasons": reasons,
        "bull_points": bulls[:3],
        "bear_points": bears[:3],
    }
