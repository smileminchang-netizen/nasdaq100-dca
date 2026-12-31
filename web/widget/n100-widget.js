// ============================================================================
// N100 Terminal · TradingView Dark iPhone Widget (for Scriptable App)
// Supports: Lock Screen (accessoryRectangular), Small, Medium, Large
// Tap widget -> opens https://smileminchang-netizen.github.io/nasdaq100-dca/
// ============================================================================

const CONFIG = {
  DATA_URL: "https://smileminchang-netizen.github.io/nasdaq100-dca/data/nasdaq100_scores.json",
  APP_URL: "https://smileminchang-netizen.github.io/nasdaq100-dca/",
  WATCHLIST: ["NVDA", "MSFT", "AAPL", "GOOGL", "AMZN"], // 표시할 내 관심종목 (순서대로 표시)
  SCHD_SHARES: 500,                                     // 내 SCHD 보유 주수
  FINNHUB_KEY: "",                                      // (선택) 무료 Finnhub API 키 입력 시 LIVE 실시간 반영
  TAX_RATE: 0.15,                                       // 미국 배당세 15%
};

// TradingView Dark Palette
const HEX = {
  bg: "#131722",
  card: "#1e222d",
  border: "#2a2e39",
  strong: "#f0f3fa",
  text: "#d1d4dc",
  muted: "#787b86",
  blue: "#2962ff",
  up: "#089981",
  upText: "#26a69a",
  down: "#f23645",
  amber: "#ff9800",
};

const C = {
  bg: new Color(HEX.bg),
  card: new Color(HEX.card),
  border: new Color(HEX.border),
  strong: new Color(HEX.strong),
  text: new Color(HEX.text),
  muted: new Color(HEX.muted),
  blue: new Color(HEX.blue),
  up: new Color(HEX.up),
  upText: new Color(HEX.upText),
  down: new Color(HEX.down),
  amber: new Color(HEX.amber),
};

// --- Helpers ---
function fmtKrw(n) {
  return "₩" + Math.round(Number(n || 0)).toLocaleString("ko-KR");
}

function fmtKrwCompact(n) {
  const v = Math.round(Number(n || 0));
  if (Math.abs(v) >= 100000000) return "₩" + (v / 100000000).toFixed(2) + "억";
  if (Math.abs(v) >= 10000) return "₩" + (v / 10000).toFixed(v >= 1000000 ? 0 : 1) + "만";
  return "₩" + v.toLocaleString("ko-KR");
}

function ratingInfo(mult, isEtf = false) {
  if (mult >= 2.0) return { label: "강력매수", color: C.up, hex: HEX.up };
  if (mult >= 1.5) return { label: "매수추천", color: C.upText, hex: HEX.upText };
  if (mult >= 1.0) return { label: "보통", color: C.muted, hex: HEX.muted };
  if (mult >= 0.5) return { label: "관망", color: C.amber, hex: HEX.amber };
  return { label: isEtf ? "비추천" : "보류", color: C.down, hex: HEX.down };
}

async function loadDataWithCache() {
  const fm = FileManager.local();
  const cachePath = fm.joinPath(fm.cacheDirectory(), "n100_widget_cache.json");
  let data = null;
  try {
    const req = new Request(CONFIG.DATA_URL + "?t=" + Date.now());
    req.timeoutInterval = 12;
    data = await req.loadJSON();
    fm.writeString(cachePath, JSON.stringify(data));
  } catch (_) {
    try {
      if (fm.fileExists(cachePath)) {
        data = JSON.parse(fm.readString(cachePath));
      }
    } catch (_) {}
  }
  if (!data) throw new Error("네트워크 연결을 확인해 주세요.");

  // Optional Finnhub LIVE quotes (top priority tickers)
  let isLive = false;
  if (CONFIG.FINNHUB_KEY && CONFIG.FINNHUB_KEY.trim()) {
    const key = CONFIG.FINNHUB_KEY.trim();
    const targets = Array.from(new Set(["QQQ", "VOO", "SCHD", ...CONFIG.WATCHLIST.slice(0, 5)]));
    await Promise.all(
      targets.map(async (tk) => {
        try {
          const r = new Request(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(tk)}&token=${encodeURIComponent(key)}`);
          r.timeoutInterval = 6;
          const q = await r.loadJSON();
          if (q && typeof q.c === "number" && q.c > 0) {
            isLive = true;
            const px = Number(q.c.toFixed(2));
            const dp = typeof q.dp === "number" ? Number(q.dp.toFixed(2)) : 0;
            const st = (data.stocks || []).find((x) => x.ticker === tk);
            if (st) { st.price = px; st.day_change_pct = dp; }
            const etf = (data.etfs || []).find((x) => x.ticker === tk);
            if (etf) { etf.price = px; etf.day_change_pct = dp; }
            if (tk === "SCHD" && data.schd) data.schd.price = px;
          }
        } catch (_) {}
      })
    );
  }
  return { data, isLive };
}

function addTickerRow(parent, item, fx, compact = false) {
  const row = parent.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.spacing = compact ? 3 : 5;

  const isEtf = Boolean(item.category || item.label);
  const hasRating = typeof item.multiplier === "number";
  if (compact && hasRating) {
    const rating = ratingInfo(item.multiplier, isEtf);
    const dot = row.addText("●");
    dot.font = Font.systemFont(6);
    dot.textColor = rating.color;
  }

  const tkText = row.addText(item.ticker);
  tkText.font = Font.boldSystemFont(compact ? 11 : 12);
  tkText.textColor = C.strong;
  tkText.lineLimit = 1;
  tkText.minimumScaleFactor = 0.75;

  if (!compact && hasRating) {
    const rating = ratingInfo(item.multiplier, isEtf);
    const badge = row.addStack();
    badge.backgroundColor = new Color(rating.hex, 0.22);
    badge.cornerRadius = 3;
    badge.setPadding(1, 4, 1, 4);
    const bTxt = badge.addText(rating.label);
    bTxt.font = Font.boldSystemFont(8);
    bTxt.textColor = rating.color;
  }

  row.addSpacer();

  const pxVal = Number(item.price || 0) * fx;
  const pxTxt = row.addText(compact ? fmtKrwCompact(pxVal) : fmtKrw(pxVal));
  pxTxt.font = Font.semiboldSystemFont(compact ? 10 : 11);
  pxTxt.textColor = C.text;
  pxTxt.lineLimit = 1;
  pxTxt.minimumScaleFactor = 0.72;

  const chg = Number(item.day_change_pct || 0);
  const chgTxt = row.addText(`${chg >= 0 ? "+" : ""}${chg.toFixed(1)}%`);
  chgTxt.font = Font.boldSystemFont(compact ? 10 : 11);
  chgTxt.textColor = chg >= 0 ? C.upText : C.down;
  chgTxt.lineLimit = 1;
  chgTxt.minimumScaleFactor = 0.72;
}

function buildErrorWidget(msg) {
  const w = new ListWidget();
  w.url = CONFIG.APP_URL;
  w.backgroundColor = C.bg;
  w.setPadding(12, 13, 12, 13);
  const t = w.addText("N100 TERMINAL");
  t.font = Font.boldSystemFont(12);
  t.textColor = C.strong;
  w.addSpacer(6);
  const m = w.addText(msg || "데이터 로드 실패");
  m.font = Font.mediumSystemFont(10);
  m.textColor = C.muted;
  return w;
}

function buildWidget(data, isLive) {
  const family = config.widgetFamily || "medium";
  const w = new ListWidget();
  w.url = CONFIG.APP_URL;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  const macro = data.macro || {};
  const schd = data.schd || {};
  const fx = Number(schd.usd_krw || 1350);
  const etfs = data.etfs || [];
  const stocks = data.stocks || [];
  const fear100 = stocks.length ? Math.round(stocks[0].fear_100 || 50) : 50;

  const watched = CONFIG.WATCHLIST
    .map((t) => etfs.find((e) => e.ticker === t) || stocks.find((s) => s.ticker === t))
    .filter(Boolean);
  const qqq = etfs.find((e) => e.ticker === "QQQ");

  const shares = Math.max(0, Number(CONFIG.SCHD_SHARES) || 0);
  const schdMonthlyNetKrw = shares * (Number(schd.monthly_dividend_per_share) || 0) * (1 - CONFIG.TAX_RATE) * fx;
  const schdValKrw = shares * (Number(schd.price) || 0) * fx;

  // --- LOCK SCREEN (accessoryRectangular) ---
  if (family === "accessoryRectangular") {
    const l1 = w.addText(`N100 VXN ${Number(macro.vxn || 0).toFixed(1)} · F&G ${Math.round(macro.cnn_fear_greed || 50)}`);
    l1.font = Font.boldSystemFont(11);
    l1.lineLimit = 1;
    l1.minimumScaleFactor = 0.75;
    if (qqq) {
      const chg = Number(qqq.day_change_pct || 0);
      const l2 = w.addText(`QQQ ${fmtKrwCompact(qqq.price * fx)} (${chg >= 0 ? "+" : ""}${chg.toFixed(1)}%)`);
      l2.font = Font.mediumSystemFont(11);
      l2.lineLimit = 1;
    }
    const l3 = w.addText(`SCHD 월 ${fmtKrw(schdMonthlyNetKrw)}`);
    l3.font = Font.semiboldSystemFont(11);
    l3.lineLimit = 1;
    return w;
  }

  w.backgroundColor = C.bg;
  w.setPadding(12, 13, 12, 13);

  // Header
  const hdr = w.addStack();
  hdr.layoutHorizontally();
  hdr.centerAlignContent();
  const title = hdr.addText(family === "small" ? "N100" : "N100 TERMINAL");
  title.font = Font.boldSystemFont(family === "small" ? 12 : 13);
  title.textColor = C.strong;

  hdr.addSpacer(6);
  const fearBadge = hdr.addStack();
  const fearHex = fear100 >= 70 ? HEX.up : fear100 >= 45 ? HEX.muted : HEX.amber;
  const fearColor = fear100 >= 70 ? C.up : fear100 >= 45 ? C.muted : C.amber;
  fearBadge.backgroundColor = new Color(fearHex, 0.22);
  fearBadge.cornerRadius = 4;
  fearBadge.setPadding(2, 5, 2, 5);
  const ft = fearBadge.addText(`공포 ${fear100}`);
  ft.font = Font.boldSystemFont(9);
  ft.textColor = fearColor;

  hdr.addSpacer();
  const tag = hdr.addText(isLive ? "● LIVE" : `VXN ${Number(macro.vxn || 0).toFixed(1)}`);
  tag.font = Font.boldSystemFont(9);
  tag.textColor = isLive ? C.upText : C.muted;

  // --- SMALL (2x2) ---
  if (family === "small") {
    w.addSpacer(8);
    if (qqq) {
      addTickerRow(w, qqq, fx, true);
      w.addSpacer(5);
    }
    if (watched[0]) {
      addTickerRow(w, watched[0], fx, true);
      w.addSpacer(5);
    }
    if (watched[1]) {
      addTickerRow(w, watched[1], fx, true);
    }
    w.addSpacer();
    const divBox = w.addStack();
    divBox.backgroundColor = C.card;
    divBox.cornerRadius = 6;
    divBox.setPadding(5, 7, 5, 7);
    divBox.layoutVertically();
    const dl = divBox.addText(`SCHD ${shares.toLocaleString()}주 · 월 세후`);
    dl.font = Font.mediumSystemFont(8);
    dl.textColor = C.muted;
    dl.lineLimit = 1;
    const dv = divBox.addText(fmtKrw(schdMonthlyNetKrw));
    dv.font = Font.boldSystemFont(13);
    dv.textColor = C.upText;
    dv.lineLimit = 1;
    dv.minimumScaleFactor = 0.75;
    return w;
  }

  // --- MEDIUM (4x2) ---
  if (family === "medium") {
    w.addSpacer(7);
    const cols = w.addStack();
    cols.layoutHorizontally();
    cols.spacing = 10;

    // Left: ETFs
    const left = cols.addStack();
    left.layoutVertically();
    left.spacing = 5;
    const lh = left.addText("대표 ETF");
    lh.font = Font.boldSystemFont(9);
    lh.textColor = C.muted;
    etfs.filter((e) => ["QQQ", "VOO", "SCHD"].includes(e.ticker)).forEach((e) => addTickerRow(left, e, fx, true));

    // Right: Watchlist top 3
    const right = cols.addStack();
    right.layoutVertically();
    right.spacing = 5;
    const rh = right.addText("관심종목");
    rh.font = Font.boldSystemFont(9);
    rh.textColor = C.muted;
    watched.slice(0, 3).forEach((s) => addTickerRow(right, s, fx, true));

    w.addSpacer();
    const foot = w.addStack();
    foot.backgroundColor = C.card;
    foot.cornerRadius = 6;
    foot.setPadding(6, 9, 6, 9);
    foot.layoutHorizontally();
    foot.centerAlignContent();
    const f1 = foot.addText(`SCHD ${shares.toLocaleString()}주 (${fmtKrwCompact(schdValKrw)})`);
    f1.font = Font.mediumSystemFont(10);
    f1.textColor = C.muted;
    f1.lineLimit = 1;
    f1.minimumScaleFactor = 0.8;
    foot.addSpacer();
    const f2 = foot.addText(`월 세후 ${fmtKrw(schdMonthlyNetKrw)}`);
    f2.font = Font.boldSystemFont(11);
    f2.textColor = C.upText;
    f2.lineLimit = 1;
    f2.minimumScaleFactor = 0.8;
    return w;
  }

  // --- LARGE (4x4) ---
  w.addSpacer(8);
  const kpi = w.addStack();
  kpi.layoutHorizontally();
  kpi.spacing = 6;
  const kpiItems = [
    ["VXN", Number(macro.vxn || 0).toFixed(1)],
    ["F&G", String(Math.round(macro.cnn_fear_greed || 50))],
    ["200MA", `${(Number(macro.qqq_ma200_gap || 0) * 100).toFixed(1)}%`],
    ["환율", `₩${Math.round(fx).toLocaleString()}`],
  ];
  kpiItems.forEach(([k, v]) => {
    const box = kpi.addStack();
    box.backgroundColor = C.card;
    box.cornerRadius = 5;
    box.setPadding(5, 7, 5, 7);
    box.layoutVertically();
    const kl = box.addText(k);
    kl.font = Font.mediumSystemFont(8);
    kl.textColor = C.muted;
    kl.lineLimit = 1;
    const kv = box.addText(v);
    kv.font = Font.boldSystemFont(11);
    kv.textColor = C.strong;
    kv.lineLimit = 1;
    kv.minimumScaleFactor = 0.75;
  });

  w.addSpacer(9);
  const etfTitle = w.addText("대표 ETF");
  etfTitle.font = Font.boldSystemFont(10);
  etfTitle.textColor = C.muted;
  w.addSpacer(4);
  etfs.filter((e) => ["QQQ", "QQQM", "VOO", "SCHD"].includes(e.ticker)).forEach((e) => {
    addTickerRow(w, e, fx, false);
    w.addSpacer(3);
  });

  w.addSpacer(6);
  const wlTitle = w.addText("내 관심종목");
  wlTitle.font = Font.boldSystemFont(10);
  wlTitle.textColor = C.muted;
  w.addSpacer(4);
  watched.slice(0, 5).forEach((s) => {
    addTickerRow(w, s, fx, false);
    w.addSpacer(3);
  });

  w.addSpacer();
  const schdCard = w.addStack();
  schdCard.backgroundColor = C.card;
  schdCard.cornerRadius = 6;
  schdCard.setPadding(8, 10, 8, 10);
  schdCard.layoutHorizontally();
  schdCard.centerAlignContent();
  const sl = schdCard.addStack();
  sl.layoutVertically();
  const s1 = sl.addText(`SCHD ${shares.toLocaleString()}주 평가금 ${fmtKrw(schdValKrw)}`);
  s1.font = Font.mediumSystemFont(10);
  s1.textColor = C.muted;
  s1.lineLimit = 1;
  s1.minimumScaleFactor = 0.8;
  const s2 = sl.addText(`예상 1달 배당(세후) ${fmtKrw(schdMonthlyNetKrw)}`);
  s2.font = Font.boldSystemFont(13);
  s2.textColor = C.upText;
  s2.lineLimit = 1;
  s2.minimumScaleFactor = 0.8;
  return w;
}

// --- Run ---
let widget;
try {
  const { data, isLive } = await loadDataWithCache();
  widget = buildWidget(data, isLive);
} catch (err) {
  widget = buildErrorWidget(err && err.message ? err.message : "데이터 로드 실패");
}
if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();
