"""Backfill any missing or incomplete chart JSON files listed in nasdaq100_scores.json.

Used by GitHub Actions on `push` deployments so newly added tickers (e.g. QLD or new KR ETFs)
always have full multi-timeframe (d/w/m/y) OHLCV chart JSONs without re-fetching all 130 tickers.
Note: `--check-only` uses Python stdlib only so it runs cleanly before pip install.
"""

from __future__ import annotations

import argparse
import json
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Dict, List, Tuple


def _collect_expected_tickers(scores_path: Path, kr_yf_map: Dict[str, str] | None = None) -> List[Tuple[str, str]]:
    """Return list of (chart_file_ticker, yahoo_symbol) expected by the PWA."""
    if not scores_path.exists():
        return []
    data = json.loads(scores_path.read_text(encoding="utf-8"))
    kr_map = kr_yf_map or {}
    seen = set()
    targets: List[Tuple[str, str]] = []

    def add(chart_tk: str, yf_sym: str) -> None:
        if chart_tk and chart_tk not in seen:
            seen.add(chart_tk)
            targets.append((chart_tk, yf_sym))

    for s in data.get("stocks") or []:
        tk = s.get("ticker")
        if tk:
            add(tk, tk)
    for e in data.get("etfs") or []:
        tk = e.get("ticker")
        if tk:
            add(tk, tk)
    for k in data.get("kr_assets") or []:
        code = k.get("ticker")
        if code:
            add(code, kr_map.get(code, f"{code}.KS"))
    add("USDKRW", "KRW=X")
    return targets


def _is_valid_chart(path: Path) -> bool:
    if not path.exists() or path.stat().st_size < 100:
        return False
    try:
        obj = json.loads(path.read_text(encoding="utf-8"))
        return bool(obj.get("d") and len(obj["d"]) >= 5)
    except Exception:
        return False


def main() -> None:
    parser = argparse.ArgumentParser(description="Backfill missing chart JSON files")
    parser.add_argument(
        "--scores",
        type=str,
        default=str(Path(__file__).resolve().parent.parent / "web" / "data" / "nasdaq100_scores.json"),
    )
    parser.add_argument("--check-only", action="store_true", help="Exit 0 if all present, exit 1 if any missing")
    parser.add_argument("--workers", type=int, default=6)
    args = parser.parse_args()

    scores_path = Path(args.scores)
    charts_dir = scores_path.parent / "charts"
    expected = _collect_expected_tickers(scores_path)
    missing_tickers = [tk for tk, _ in expected if not _is_valid_chart(charts_dir / f"{tk}.json")]

    if not missing_tickers:
        print(f"All {len(expected)} chart JSON files are present and valid.")
        return

    print(f"Missing {len(missing_tickers)}/{len(expected)} chart JSON files: {missing_tickers}")
    if args.check_only:
        sys.exit(1)

    # Lazy import heavy dependencies only when actual backfilling is required
    import yfinance as yf  # noqa: WPS433

    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from fetcher import KOREAN_ASSETS, _export_chart_json  # noqa: E402, WPS433

    kr_yf_map = {code: yf_sym for yf_sym, code, *_ in KOREAN_ASSETS}
    expected_full = _collect_expected_tickers(scores_path, kr_yf_map)
    missing = [(tk, sym) for tk, sym in expected_full if not _is_valid_chart(charts_dir / f"{tk}.json")]

    def _fetch_one(chart_tk: str, yf_sym: str) -> Tuple[str, bool]:
        try:
            tk = yf.Ticker(yf_sym)
            hist = tk.history(period="max")
            if hist is None or hist.empty:
                hist = tk.history(period="5y")
            if hist is None or hist.empty:
                return chart_tk, False
            _export_chart_json(chart_tk, hist, charts_dir)
            return chart_tk, _is_valid_chart(charts_dir / f"{chart_tk}.json")
        except Exception:
            return chart_tk, False

    ok = 0
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futs = [pool.submit(_fetch_one, tk, sym) for tk, sym in missing]
        for fut in as_completed(futs):
            tk, success = fut.result()
            status = "OK" if success else "FAIL"
            print(f"  [{status}] {tk}")
            if success:
                ok += 1
    print(f"Backfilled {ok}/{len(missing)} missing chart JSON files.")


if __name__ == "__main__":
    main()
