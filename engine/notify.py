"""Smart Morning Briefing Notifier (Telegram & Discord).

Triggered automatically by GitHub Actions after daily scoring.
Includes:
  - Market macro (VXN, CNN Fear & Greed, USD/KRW)
  - Representative ETF Buy / Not-Recommended (Overheated) highlights
  - Signal upgrade alerts (when a stock or ETF moves up to 매수 추천 / 강력 매수)
  - Watchlist status with day change & score delta
  - Upcoming earnings D-3 / D-1 reminders & SCHD next Ex-Dividend reminder
"""

from __future__ import annotations

import json
import os
import urllib.request
from datetime import date, datetime
from pathlib import Path
from typing import Dict, List, Optional


def _days_until(iso_date: Optional[str], today: Optional[date] = None) -> Optional[int]:
    if not iso_date:
        return None
    try:
        target = datetime.strptime(iso_date[:10], "%Y-%m-%d").date()
        ref = today or date.today()
        return (target - ref).days
    except Exception:
        return None


def build_briefing_message(
    data: Dict, watchlist: List[str], pwa_url: str = "", today: Optional[date] = None
) -> str:
    macro = data.get("macro", {})
    schd = data.get("schd", {})
    etfs = data.get("etfs", [])
    stocks = data.get("stocks", [])
    fx = float(schd.get("usd_krw") or 1350.0)

    strong_buys = [s for s in stocks if (s.get("multiplier") or 0) >= 2.0]
    buys = [s for s in stocks if 1.5 <= (s.get("multiplier") or 0) < 2.0]
    etf_buys = [e for e in etfs if e.get("multiplier") is not None and e["multiplier"] >= 1.5]
    etf_avoids = [e for e in etfs if e.get("multiplier") is not None and e["multiplier"] <= 0.5]

    all_items_by_ticker: Dict[str, Dict] = {e["ticker"]: e for e in etfs if e.get("ticker")}
    for s in stocks:
        if s.get("ticker"):
            all_items_by_ticker[s["ticker"]] = s

    watched = [all_items_by_ticker[t] for t in watchlist if t in all_items_by_ticker]
    big_drops = [s for s in stocks if (s.get("day_change_pct") or 0) <= -4.0]
    big_drops.sort(key=lambda x: x.get("day_change_pct", 0))

    # Signal upgrades (newly entered >= 1.5x compared to previous run)
    upgrades: List[str] = []
    for item in etfs + stocks:
        if item.get("signal_changed") and (item.get("multiplier") or 0) >= 1.5:
            prev_sig = item.get("prev_signal") or "이전"
            upgrades.append(f"{item['ticker']}({prev_sig}→{item['signal']})")

    # Earnings alerts within 3 days for watchlist
    earnings_alerts: List[str] = []
    for s in watched:
        d = _days_until(s.get("earnings_date"), today=today)
        if d is not None and 0 <= d <= 3:
            d_label = "오늘" if d == 0 else f"D-{d}"
            earnings_alerts.append(f"{s['ticker']}({d_label}, {s['earnings_date']})")

    lines: List[str] = []
    lines.append("📊 [N100 아침 브리핑 · 3대 신호등 · 뉴스 요약]")
    lines.append(
        f"• VXN {macro.get('vxn', '-')} | Fear&Greed {macro.get('cnn_fear_greed', '-')} | "
        f"환율 ₩{fx:,.0f}/$"
    )

    briefing = data.get("briefing") or {}
    guardrails = briefing.get("guardrails") or []
    if guardrails:
        dot_map = {"green": "🟢", "yellow": "🟡", "red": "🔴"}
        lines.append("\n🚦 3대 신호등")
        for g in guardrails:
            dot = dot_map.get(g.get("status", "yellow"), "🟡")
            lines.append(f"  {dot} {g.get('title')}: {g.get('badge')} ({g.get('metric')})")

    digest = briefing.get("digest_3lines") or []
    if digest and briefing.get("ai_powered"):
        lines.append("\n📰 오늘 시황 3줄 요약 (Gemini)")
        for ln in digest[:3]:
            lines.append(f"  • {ln}")

    news_list = briefing.get("news") or []
    if news_list:
        lines.append("\n📌 주요 뉴스 TOP 3")
        for art in news_list[:3]:
            sm = art.get("summary") or art.get("title")
            lines.append(f"  - {sm}")

    if etf_buys:
        eb_str = ", ".join(f"{e['signal_emoji']}{e['ticker']}({e['dca_score']}점)" for e in etf_buys[:6])
        lines.append(f"🟢 ETF 매수 추천: {eb_str}")
    if etf_avoids:
        ea_str = ", ".join(f"{e['signal_emoji']}{e['ticker']}({e['signal']})" for e in etf_avoids[:5])
        lines.append(f"🚫 ETF 관망/비추천: {ea_str}")

    if upgrades:
        lines.append("🔔 시그널 상향 전환: " + ", ".join(upgrades[:6]))

    if strong_buys:
        sb_str = ", ".join(f"{s['ticker']}({s['total_score']}점)" for s in strong_buys[:5])
        lines.append(f"🔥 개별주 강력 매수: {sb_str}")
    if buys:
        b_str = ", ".join(f"{s['ticker']}({s['total_score']}점)" for s in buys[:6])
        lines.append(f"🟢 개별주 매수 추천: {b_str}")

    if watched:
        lines.append("\n⭐ 내 관심종목 · ETF")
        for s in watched[:10]:
            krw = round(float(s.get("price") or 0) * fx)
            chg = float(s.get("day_change_pct") or 0.0)
            score = s.get("total_score", s.get("dca_score", 0))
            delta = s.get("score_delta")
            delta_str = f" ({delta:+.1f})" if delta is not None and abs(delta) >= 0.5 else ""
            lines.append(
                f"  {s.get('signal_emoji', '')} {s['ticker']} {s.get('signal', '')} ({score}점{delta_str}) | "
                f"₩{krw:,} ({chg:+.1f}%)"
            )

    if earnings_alerts:
        lines.append("\n📅 실적 발표 임박: " + ", ".join(earnings_alerts))

    if big_drops:
        drops_str = ", ".join(f"{s['ticker']}({s['day_change_pct']:+.1f}%)" for s in big_drops[:5])
        lines.append(f"\n⚠️ -4% 이상 급락 (눌림목 체크): {drops_str}")

    if schd:
        zone = schd.get("valuation_zone", "")
        zone_txt = f" · {zone}" if zone else ""
        lines.append(
            f"\n💵 SCHD ₩{round(float(schd.get('price') or 0)*fx):,} (${float(schd.get('price') or 0):.2f}) | "
            f"연 배당률 {float(schd.get('dividend_yield_pct') or 0):.2f}%{zone_txt}"
        )
        ex_est = schd.get("next_ex_div_est")
        ex_days = _days_until(ex_est, today=today)
        if ex_days is not None and 0 <= ex_days <= 7:
            lines.append(f"📌 SCHD 예상 배당락일 D-{ex_days} ({ex_est}) — 배당 수령 시 전일까지 매수 필요")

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
    wl_raw = os.environ.get("WATCHLIST_TICKERS", "QQQM,SCHD,VOO,NVDA,MSFT,AAPL,GOOGL,AMZN")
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
