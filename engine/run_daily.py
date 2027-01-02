"""CLI entry point for daily Nasdaq-100 & Representative ETF DCA batch scoring."""

from __future__ import annotations

import argparse
import json
from dataclasses import asdict
from pathlib import Path
from typing import Dict, List, Tuple

from briefing import build_daily_briefing
from fetcher import (
    fetch_etf_summaries,
    fetch_fx_5y_band,
    fetch_korean_assets,
    fetch_market_macro,
    fetch_schd_dividend_info,
    fetch_stocks_universe,
)
from scoring import ScoreWeights, score_universe
from tickers import fetch_nasdaq_100_tickers


def _load_previous_snapshot(out_path: Path) -> Tuple[Dict[str, Dict], Dict[str, Dict]]:
    """Read previous day's scores for stocks & ETFs so we can compute score_delta & signal_changed."""
    prev_stocks: Dict[str, Dict] = {}
    prev_etfs: Dict[str, Dict] = {}
    try:
        if out_path.exists():
            old = json.loads(out_path.read_text(encoding="utf-8"))
            for s in old.get("stocks", []):
                if s.get("ticker"):
                    prev_stocks[s["ticker"]] = s
            for e in old.get("etfs", []):
                if e.get("ticker"):
                    prev_etfs[e["ticker"]] = e
    except Exception:
        pass
    return prev_stocks, prev_etfs


def _update_rolling_history(history_path: Path, payload: Dict) -> None:
    """Keep a compact 90-day daily snapshot log for trend tracking (lightweight < 60KB)."""
    entries: List[Dict] = []
    try:
        if history_path.exists():
            raw = json.loads(history_path.read_text(encoding="utf-8"))
            if isinstance(raw, list):
                entries = raw
    except Exception:
        entries = []

    day_key = str(payload.get("generated_at", ""))[:10]
    if not day_key:
        return

    macro = payload.get("macro", {})
    schd = payload.get("schd", {})
    etfs = payload.get("etfs", [])
    stocks = payload.get("stocks", [])

    snap = {
        "date": day_key,
        "vxn": macro.get("vxn"),
        "fear_greed": macro.get("cnn_fear_greed"),
        "qqq_ma200_gap": macro.get("qqq_ma200_gap"),
        "usd_krw": schd.get("usd_krw"),
        "schd_price": schd.get("price"),
        "schd_yield": schd.get("dividend_yield_pct"),
        "buy_count": sum(1 for s in stocks if (s.get("multiplier") or 0) >= 1.5),
        "etf_buy_count": sum(1 for e in etfs if (e.get("multiplier") or 0) >= 1.5),
        "etf_scores": {e["ticker"]: e.get("dca_score") for e in etfs if e.get("ticker")},
    }

    entries = [e for e in entries if e.get("date") != day_key]
    entries.append(snap)
    entries.sort(key=lambda x: x.get("date", ""))
    entries = entries[-90:]

    history_path.parent.mkdir(parents=True, exist_ok=True)
    history_path.write_text(json.dumps(entries, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Nasdaq-100 & ETF DCA Scoring Engine")
    parser.add_argument(
        "--tickers",
        type=str,
        default="",
        help="Optional comma-separated subset (e.g., AAPL,MSFT,NVDA) for quick tests",
    )
    parser.add_argument(
        "--output",
        type=str,
        default=str(Path(__file__).resolve().parent.parent / "web" / "data" / "nasdaq100_scores.json"),
        help="Output JSON file path consumed by the PWA",
    )
    parser.add_argument("--workers", type=int, default=8, help="Concurrent fetch workers")
    args = parser.parse_args()

    tickers = (
        [t.strip().upper() for t in args.tickers.split(",") if t.strip()]
        if args.tickers
        else fetch_nasdaq_100_tickers()
    )

    out_path = Path(args.output)
    charts_dir = out_path.parent / "charts"
    history_path = out_path.parent / "history_90d.json"
    prev_stocks, prev_etfs = _load_previous_snapshot(out_path)

    print("[1/5] Fetching Nasdaq-100 macro indicators (VXN, Fear&Greed, QQQ MA200)...")
    macro = fetch_market_macro()
    print(
        f"      VXN={macro.vxn} | Fear&Greed={macro.cnn_fear_greed} | "
        f"QQQ vs 200MA={macro.qqq_ma200_gap:+.1%}"
    )

    print(f"[2/5] Fetching {len(tickers)} Nasdaq-100 tickers + chart data...")
    stocks = fetch_stocks_universe(tickers, max_workers=args.workers, charts_dir=charts_dir)
    print(f"      Successfully fetched {len(stocks)}/{len(tickers)} tickers.")

    print("[3/5] Fetching SCHD dividend history, 5Y yield band & USD/KRW rate...")
    schd = fetch_schd_dividend_info()
    print(
        f"      SCHD=${schd['price']:.2f} | Annual Div=${schd['annual_dividend_per_share']:.4f}/sh "
        f"(Yield={schd['dividend_yield_pct']:.2f}%, 5Y Med={schd.get('yield_5y_median')}) | "
        f"USD/KRW={schd['usd_krw']:.2f}"
    )

    print("[4/6] Fetching 18 representative ETFs (Index, Dividend, Sector, Defensive)...")
    etfs = fetch_etf_summaries(macro, charts_dir=charts_dir)
    for e in etfs:
        old = prev_etfs.get(e["ticker"])
        if old and old.get("dca_score") is not None:
            e["score_delta"] = round(float(e["dca_score"]) - float(old["dca_score"]), 1)
            e["prev_signal"] = old.get("signal")
            e["signal_changed"] = old.get("multiplier") != e.get("multiplier")
        else:
            e["score_delta"] = None
            e["prev_signal"] = None
            e["signal_changed"] = False
        print(
            f"      {e['signal_emoji']} {e['ticker']:4s} [{e['category']:9s}] | {e['multiplier']:.1f}x | "
            f"Score {e['dca_score']:4.1f} | ${e['price']:.2f} | DD {e['drawdown_52w']:+.1%} | RSI {e['rsi_14']:.1f}"
        )

    print("[5/6] Fetching Korean stocks, ISA/Pension ETFs & 5Y USD/KRW FX band...")
    kr_assets = fetch_korean_assets(macro, charts_dir=charts_dir)
    fx_band_5y = fetch_fx_5y_band(charts_dir=charts_dir)
    for k in kr_assets:
        print(
            f"      {k['signal_emoji']} {k['ticker']} {k['name']} | ₩{k['price_krw']:,.0f} ({k['day_change_pct']:+.2f}%) | "
            f"{k['signal']} ({k['dca_score']}점)"
        )

    print("[6/6] Calculating 3-layer Nasdaq-100 DCA scores & multipliers...")
    weights = ScoreWeights()
    scored = score_universe(stocks, macro, weights)
    for s in scored:
        old = prev_stocks.get(s.ticker)
        if old and old.get("total_score") is not None:
            s.score_delta = round(float(s.total_score) - float(old["total_score"]), 1)
            s.prev_signal = old.get("signal")
            s.signal_changed = old.get("multiplier") != s.multiplier

    out_path.parent.mkdir(parents=True, exist_ok=True)
    ics_path = out_path.parent / "calendar.ics"
    payload = {
        "schema_version": "2.1",
        "generated_at": macro.as_of,
        "default_weights": asdict(weights),
        "macro": asdict(macro),
        "fx_band_5y": fx_band_5y,
        "schd": schd,
        "etfs": etfs,
        "kr_assets": kr_assets,
        "count": len(scored),
        "stocks": [s.to_dict() for s in scored],
    }
    print("[7/7] Building Wall Street macro guardrails, Gemini news briefing & calendar.ics...")
    payload["briefing"] = build_daily_briefing(payload, ics_path)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    _update_rolling_history(history_path, payload)
    print(f"Saved -> {out_path}, {history_path} & {ics_path}")

    print("\n=== Top 10 Nasdaq-100 DCA Signals ===")
    for s in scored[:10]:
        print(
            f"  {s.signal_emoji} {s.ticker:5s} | {s.multiplier:.1f}x | "
            f"Total {s.total_score:5.1f} "
            f"(Q:{s.quality_100:4.0f} F:{s.fear_100:4.0f} P:{s.price_100:4.0f} H:{s.popularity_100:4.0f}) | "
            f"${s.price:.2f}"
        )


if __name__ == "__main__":
    main()
