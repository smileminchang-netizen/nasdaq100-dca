"""Morning Briefing Notifier (Telegram & Discord) inspired by daily_stock_analysis.

Triggered automatically by GitHub Actions after daily scoring.
Reads optional environment variables (GitHub Repository Secrets):
  - TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID
  - DISCORD_WEBHOOK_URL
  - WATCHLIST_TICKERS (optional, comma-separated, e.g. "NVDA,MSFT,AAPL,GOOGL,AMZN,META,AVGO,COST")
  - PWA_URL (optional link to your GitHub Pages app)
"""

from __future__ import annotations

import json
import os
import urllib.request
from pathlib import Path
from typing import Dict, List


def build_briefing_message(data: Dict, watchlist: List[str], pwa_url: str = "") -> str:
    macro = data.get("macro", {})
    schd = data.get("schd", {})
    etfs = data.get("etfs", [])
    stocks = data.get("stocks", [])
    fx = float(schd.get("usd_krw") or 1350.0)

    strong_buys = [s for s in stocks if s.get("multiplier", 0) >= 2.0]
    buys = [s for s in stocks if 1.5 <= s.get("multiplier", 0) < 2.0]
    watched = [s for s in stocks if s.get("ticker") in watchlist]
    big_drops = [s for s in stocks if (s.get("day_change_pct") or 0) <= -4.0]
    big_drops.sort(key=lambda x: x.get("day_change_pct", 0))

    lines: List[str] = []
    lines.append("📊 [나스닥 100 · ETF · SCHD 아침 브리핑]")
    lines.append(
        f"• 공포지수 VXN {macro.get('vxn', '-')} | Fear&Greed {macro.get('cnn_fear_greed', '-')} | "
        f"환율 ₩{fx:,.0f}/$"
    )

    if etfs:
        etf_parts = [f"{e['ticker']} {e['signal_emoji']}{e['signal']}" for e in etfs[:4]]
        lines.append("• ETF: " + " · ".join(etf_parts))

    if strong_buys:
        sb_str = ", ".join(f"{s['ticker']}({s['total_score']}점)" for s in strong_buys[:5])
        lines.append(f"🔥 강력 매수 추천: {sb_str}")
    if buys:
        b_str = ", ".join(f"{s['ticker']}({s['total_score']}점)" for s in buys[:6])
        lines.append(f"🟢 매수 추천 상위: {b_str}")

    if watched:
        lines.append("\n⭐ 내 관심종목")
        for s in watched[:8]:
            krw = round(s["price"] * fx)
            chg = s.get("day_change_pct", 0.0)
            lines.append(
                f"  {s['signal_emoji']} {s['ticker']} {s['signal']} ({s['total_score']}점) | "
                f"₩{krw:,} ({chg:+.1f}%)"
            )

    if big_drops:
        drops_str = ", ".join(f"{s['ticker']}({s['day_change_pct']:+.1f}%)" for s in big_drops[:5])
        lines.append(f"\n⚠️ -4% 이상 급락 (눌림목 체크): {drops_str}")

    if schd:
        lines.append(
            f"\n💵 SCHD ₩{round(schd.get('price', 0)*fx):,} (${schd.get('price', 0):.2f}) | "
            f"연 배당률 {schd.get('dividend_yield_pct', 0):.2f}%"
        )

    if pwa_url:
        lines.append(f"\n🔗 앱 열기: {pwa_url}")

    return "\n".join(lines)


def send_telegram(token: str, chat_id: str, text: str) -> None:
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = json.dumps({"chat_id": chat_id, "text": text}).encode("utf-8")
    req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        resp.read()


def send_discord(webhook_url: str, text: str) -> None:
    payload = json.dumps({"content": text}).encode("utf-8")
    req = urllib.request.Request(
        webhook_url,
        data=payload,
        headers={"Content-Type": "application/json", "User-Agent": "Nasdaq100DCABot/1.0"},
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        resp.read()


def main() -> None:
    data_path = Path(__file__).resolve().parent.parent / "web" / "data" / "nasdaq100_scores.json"
    if not data_path.exists():
        print("No data JSON found; skipping notification.")
        return

    data = json.loads(data_path.read_text(encoding="utf-8"))
    wl_raw = os.environ.get("WATCHLIST_TICKERS", "NVDA,MSFT,AAPL,GOOGL,AMZN,META,AVGO,COST")
    watchlist = [t.strip().upper() for t in wl_raw.split(",") if t.strip()]
    pwa_url = os.environ.get("PWA_URL", "").strip()

    msg = build_briefing_message(data, watchlist, pwa_url)
    print(msg)

    tg_token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    tg_chat = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    discord_url = os.environ.get("DISCORD_WEBHOOK_URL", "").strip()

    sent = False
    if tg_token and tg_chat:
        send_telegram(tg_token, tg_chat, msg)
        print("Sent Telegram briefing.")
        sent = True
    if discord_url:
        send_discord(discord_url, msg)
        print("Sent Discord briefing.")
        sent = True
    if not sent:
        print("No TELEGRAM/DISCORD secrets configured; skipped push delivery.")


if __name__ == "__main__":
    main()
