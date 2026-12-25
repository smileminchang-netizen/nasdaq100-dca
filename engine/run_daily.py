"""CLI entry point for daily Nasdaq-100 DCA batch scoring."""

from __future__ import annotations

import argparse
import json
from dataclasses import asdict
from pathlib import Path

from fetcher import (
    fetch_etf_summaries,
    fetch_market_macro,
    fetch_schd_dividend_info,
    fetch_stocks_universe,
)
from scoring import ScoreWeights, score_universe
from tickers import fetch_nasdaq_100_tickers


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Nasdaq-100 DCA Scoring Engine")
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

    print(f"[1/3] Fetching Nasdaq-100 macro indicators (VXN, Fear&Greed, QQQ MA200)...")
    macro = fetch_market_macro()
    print(
        f"      VXN={macro.vxn} | Fear&Greed={macro.cnn_fear_greed} | "
        f"QQQ vs 200MA={macro.qqq_ma200_gap:+.1%}"
    )

    out_path = Path(args.output)
    charts_dir = out_path.parent / "charts"

    print(f"[2/5] Fetching {len(tickers)} tickers + daily chart data...")
    stocks = fetch_stocks_universe(tickers, max_workers=args.workers, charts_dir=charts_dir)
    print(f"      Successfully fetched {len(stocks)}/{len(tickers)} tickers.")

    print("[3/5] Fetching SCHD dividend history & USD/KRW rate...")
    schd = fetch_schd_dividend_info()
    print(
        f"      SCHD=${schd['price']:.2f} | Annual Div=${schd['annual_dividend_per_share']:.4f}/sh "
        f"(Monthly=${schd['monthly_dividend_per_share']:.4f}/sh, Yield={schd['dividend_yield_pct']:.2f}%) | "
        f"USD/KRW={schd['usd_krw']:.2f}"
    )

    print("[4/5] Fetching core ETF summaries (QQQ, QQQM, VOO, SCHD, SOXX)...")
    etfs = fetch_etf_summaries(macro, charts_dir=charts_dir)
    for e in etfs:
        print(
            f"      {e['signal_emoji']} {e['ticker']:4s} | {e['multiplier']:.1f}x | "
            f"Score {e['dca_score']:4.1f} | ${e['price']:.2f} | DD {e['drawdown_52w']:+.1%} | RSI {e['rsi_14']:.1f}"
        )

    print("[5/5] Calculating 3-layer DCA scores & multipliers...")
    weights = ScoreWeights()
    scored = score_universe(stocks, macro, weights)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "schema_version": "1.3",
        "generated_at": macro.as_of,
        "default_weights": asdict(weights),
        "macro": asdict(macro),
        "schd": schd,
        "etfs": etfs,
        "count": len(scored),
        "stocks": [s.to_dict() for s in scored],
    }
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Saved -> {out_path}")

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
