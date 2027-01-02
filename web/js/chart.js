/* TradingView Lightweight Charts + Drawing Tools + Finnhub Live Quotes */

import {
  state,
  saveLocalState,
  isDarkActive,
  getFx,
  fmtUsd,
  fmtKrw,
  fmtPricePair,
  renderSvgSparkline,
  showToast,
} from "./state.js";

let activeTvChart = null;
let activeTvRsiChart = null;
let activeTvResizeObserver = null;
let activeMountSeq = 0;
const chartCache = {};
let livePollTimer = null;

export const tvPrefs = {
  tf: "d",           // d (일) | w (주) | m (달)
  range: "5Y",       // 1M | 3M | 6M | 1Y | 3Y | 5Y | ALL
  type: "candle",    // candle | line | drawdown
  ma1On: true,
  ma2On: true,
  ma3On: true,
  rsiOn: true,
  expanded: false,
  tool: "crosshair", // crosshair | hline | prange | drange | vline | box
};

export function destroyActiveChart() {
  if (activeTvResizeObserver) {
    try { activeTvResizeObserver.disconnect(); } catch (_) {}
    activeTvResizeObserver = null;
  }
  if (activeTvRsiChart) {
    try { activeTvRsiChart.remove(); } catch (_) {}
    activeTvRsiChart = null;
  }
  if (activeTvChart) {
    try { activeTvChart.remove(); } catch (_) {}
    activeTvChart = null;
  }
}

function computeSmaByTime(bars, period) {
  const out = {};
  const p = Math.max(2, Math.round(Number(period) || 20));
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].c;
    if (i >= p) sum -= bars[i - p].c;
    if (i >= p - 1) {
      out[bars[i].t] = Math.round((sum / p) * 100) / 100;
    }
  }
  return out;
}

/**
 * Wilder's RSI(14) over full OHLC bars keyed by bar timestamp `t`.
 */
function computeRsiByTime(bars, period = 14) {
  const out = {};
  const p = Math.max(2, Math.round(Number(period) || 14));
  if (!bars || bars.length <= p) return out;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= p; i++) {
    const diff = bars[i].c - bars[i - 1].c;
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= p;
  avgLoss /= p;

  const toRsi = (g, l) => (l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l));
  out[bars[p].t] = Number(toRsi(avgGain, avgLoss).toFixed(2));

  for (let i = p + 1; i < bars.length; i++) {
    const diff = bars[i].c - bars[i - 1].c;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (p - 1) + gain) / p;
    avgLoss = (avgLoss * (p - 1) + loss) / p;
    out[bars[i].t] = Number(toRsi(avgGain, avgLoss).toFixed(2));
  }
  return out;
}

function normalizeOhlcvBars(raw) {
  if (!Array.isArray(raw) || !raw.length) return [];
  const byTime = new Map();
  for (const b of raw) {
    if (!b || !b.t) continue;
    const c = Number(b.c);
    if (!Number.isFinite(c) || c <= 0) continue;
    const o = Number.isFinite(Number(b.o)) && Number(b.o) > 0 ? Number(b.o) : c;
    const h = Number.isFinite(Number(b.h)) && Number(b.h) > 0 ? Math.max(Number(b.h), o, c) : Math.max(o, c);
    const l = Number.isFinite(Number(b.l)) && Number(b.l) > 0 ? Math.min(Number(b.l), o, c) : Math.min(o, c);
    const v = Number.isFinite(Number(b.v)) ? Math.max(0, Number(b.v)) : 0;
    const p = Number.isFinite(Number(b.p)) ? Number(b.p) : 0;
    byTime.set(String(b.t).slice(0, 10), { t: String(b.t).slice(0, 10), o, h, l, c, v, p });
  }
  const sorted = Array.from(byTime.values()).sort((a, b) => a.t.localeCompare(b.t));
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i].p === 0 && sorted[i - 1].c > 0 && sorted[i].c !== sorted[i - 1].c) {
      sorted[i].p = Number((((sorted[i].c - sorted[i - 1].c) / sorted[i - 1].c) * 100).toFixed(2));
    }
  }
  return sorted;
}

function resampleBars(dailyBars, mode) {
  if (!Array.isArray(dailyBars) || !dailyBars.length) return [];
  const buckets = new Map();
  for (const b of dailyBars) {
    let key = b.t.slice(0, 7); // YYYY-MM
    if (mode === "w") {
      const dt = new Date(`${b.t}T00:00:00Z`);
      if (isNaN(dt.getTime())) continue;
      // Align bucket key to ISO week's Friday (YYYY-MM-DD)
      const day = dt.getUTCDay(); // 0=Sun..6=Sat
      const diffToFri = day === 0 ? -2 : 5 - day;
      dt.setUTCDate(dt.getUTCDate() + diffToFri);
      key = dt.toISOString().slice(0, 10);
    }
    const cur = buckets.get(key);
    if (!cur) {
      buckets.set(key, { t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0 });
    } else {
      cur.t = b.t;
      if (b.h > cur.h) cur.h = b.h;
      if (b.l < cur.l) cur.l = b.l;
      cur.c = b.c;
      cur.v += b.v || 0;
    }
  }
  const out = Array.from(buckets.values()).sort((a, b) => a.t.localeCompare(b.t));
  return out.map((b, i) => {
    const prev = i > 0 ? out[i - 1].c : b.o;
    const p = prev > 0 ? Number((((b.c - prev) / prev) * 100).toFixed(2)) : 0;
    return { ...b, p };
  });
}

function buildFallbackBundle(fallbackPoints) {
  const pts = (Array.isArray(fallbackPoints) ? fallbackPoints : [])
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0);
  if (pts.length < 2) return null;

  const endRef = state.payload && state.payload.generated_at ? Date.parse(state.payload.generated_at) : Date.now();
  const endMs = Number.isFinite(endRef) ? endRef : Date.now();
  const spanDays = Math.min(365, Math.max(pts.length * 7, 360));
  const stepMs = (spanDays * 86400000) / Math.max(1, pts.length - 1);

  const raw = pts.map((c, idx) => {
    const dt = new Date(endMs - (pts.length - 1 - idx) * stepMs);
    const t = dt.toISOString().slice(0, 10);
    const o = idx > 0 ? pts[idx - 1] : c;
    const h = Math.max(o, c);
    const l = Math.min(o, c);
    const p = o > 0 ? Number((((c - o) / o) * 100).toFixed(2)) : 0;
    return { t, o, h, l, c, v: 0, p };
  });
  const d = normalizeOhlcvBars(raw);
  if (d.length < 2) return null;
  const w = resampleBars(d, "w");
  const m = resampleBars(d, "m");
  return {
    d,
    w: w.length >= 2 ? w : d,
    m: m.length >= 2 ? m : d,
    isFallback: true,
  };
}

export function tvChartShellHtml(subHint) {
  const [p1, p2, p3] = state.maPeriods;
  if (!["d", "w", "m"].includes(tvPrefs.tf)) tvPrefs.tf = "d";
  return `
    <div id="tvChartWrapper">
      <div class="tv-hud">
        <div>
          <div class="tv-date" id="tvDateLabel">차트 로딩 중...</div>
          <div class="tv-ohlc" id="tvOhlcLabel">-</div>
        </div>
        <div style="text-align:right;">
          <span id="tvRangePctBadge" class="badge badge-10" style="font-size:11px;">-</span>
          <div class="price-sub" id="tvLiveSub" style="margin-top:2px;">${subHint || "드래그로 일자 조회"}</div>
        </div>
      </div>

      <div class="tv-ma-readout" id="tvMaReadout"></div>

      <div class="tv-toolbar">
        <div class="tv-btn-group" id="tvTfBtns">
          <button class="tv-btn ${tvPrefs.tf === "d" ? "active" : ""}" data-tf="d" type="button">일</button>
          <button class="tv-btn ${tvPrefs.tf === "w" ? "active" : ""}" data-tf="w" type="button">주</button>
          <button class="tv-btn ${tvPrefs.tf === "m" ? "active" : ""}" data-tf="m" type="button">월</button>
        </div>
        <div class="tv-btn-group" style="flex-wrap:wrap;">
          <button class="tv-ma-chip ${tvPrefs.ma1On ? "active-20" : ""}" id="tvToggleMa1" type="button">MA${p1}</button>
          <button class="tv-ma-chip ${tvPrefs.ma2On ? "active-50" : ""}" id="tvToggleMa2" type="button">MA${p2}</button>
          <button class="tv-ma-chip ${tvPrefs.ma3On ? "active-200" : ""}" id="tvToggleMa3" type="button">MA${p3}</button>
          <button class="tv-ma-chip ${tvPrefs.rsiOn ? "active-rsi" : ""}" id="tvToggleRsi" type="button" title="RSI(14) 보조지표">RSI</button>
          <button class="tv-ma-chip" id="tvEditMaBtn" type="button" title="이평선 기간 수정">편집</button>
        </div>
      </div>

      <div class="tv-toolbar">
        <div class="tv-btn-group" id="tvRangeBtns" style="flex-wrap:wrap;">
          <button class="tv-btn ${tvPrefs.range === "1M" ? "active" : ""}" data-range="1M" type="button">1M</button>
          <button class="tv-btn ${tvPrefs.range === "6M" ? "active" : ""}" data-range="6M" type="button">6M</button>
          <button class="tv-btn ${tvPrefs.range === "1Y" ? "active" : ""}" data-range="1Y" type="button">1Y</button>
          <button class="tv-btn ${tvPrefs.range === "3Y" ? "active" : ""}" data-range="3Y" type="button">3Y</button>
          <button class="tv-btn ${tvPrefs.range === "5Y" ? "active" : ""}" data-range="5Y" type="button">5Y</button>
          <button class="tv-btn ${tvPrefs.range === "ALL" ? "active" : ""}" data-range="ALL" type="button">전체</button>
        </div>
        <div class="tv-btn-group">
          <button class="tv-btn ${tvPrefs.type === "candle" ? "active" : ""}" id="tvTypeCandle" type="button">캔들</button>
          <button class="tv-btn ${tvPrefs.type === "line" ? "active" : ""}" id="tvTypeLine" type="button">라인</button>
          <button class="tv-btn ${tvPrefs.type === "drawdown" ? "active" : ""}" id="tvTypeDrawdown" type="button" title="5년 전고점 대비 낙폭(%) 수중 차트">낙폭%</button>
          <button class="tv-btn ${tvPrefs.expanded ? "active" : ""}" id="tvExpandBtn" type="button">${tvPrefs.expanded ? "축소" : "확대"}</button>
        </div>
      </div>

      <div id="tvMaEditor" class="tv-ma-editor">
        <div>
          <label style="color:#b45309;">MA1</label>
          <input id="tvMa1Input" type="number" min="2" max="400" value="${p1}" />
        </div>
        <div>
          <label style="color:#2563eb;">MA2</label>
          <input id="tvMa2Input" type="number" min="2" max="400" value="${p2}" />
        </div>
        <div>
          <label style="color:#7c3aed;">MA3</label>
          <input id="tvMa3Input" type="number" min="2" max="400" value="${p3}" />
        </div>
        <button id="tvApplyMaBtn" class="tv-confirm-btn" style="height:28px;" type="button">적용</button>
      </div>

      <div class="tv-draw-bar">
        <div class="tv-draw-tools" id="tvDrawTools">
          <button class="tv-tool-btn ${tvPrefs.tool === "crosshair" ? "active" : ""}" data-tool="crosshair" title="십자선 조회" type="button">
            <svg viewBox="0 0 24 24"><line x1="12" y1="3" x2="12" y2="9"/><line x1="12" y1="15" x2="12" y2="21"/><line x1="3" y1="12" x2="9" y2="12"/><line x1="15" y1="12" x2="21" y2="12"/></svg>
          </button>
          <button class="tv-tool-btn ${tvPrefs.tool === "hline" ? "active" : ""}" data-tool="hline" title="수평 가격선" type="button">
            <svg viewBox="0 0 24 24"><line x1="3" y1="12" x2="9" y2="12"/><circle cx="12" cy="12" r="2.5"/><line x1="15" y1="12" x2="21" y2="12"/></svg>
          </button>
          <button class="tv-tool-btn ${tvPrefs.tool === "prange" ? "active" : ""}" data-tool="prange" title="가격 변동(% 측정)" type="button">
            <svg viewBox="0 0 24 24"><line x1="4" y1="5" x2="16" y2="5"/><circle cx="18.5" cy="5" r="2"/><line x1="8" y1="19" x2="20" y2="19"/><circle cx="5.5" cy="19" r="2"/><line x1="12" y1="7" x2="12" y2="17"/><polyline points="9 10 12 7 15 10"/></svg>
          </button>
          <button class="tv-tool-btn ${tvPrefs.tool === "drange" ? "active" : ""}" data-tool="drange" title="기간 범위 측정" type="button">
            <svg viewBox="0 0 24 24"><line x1="5" y1="4" x2="5" y2="16"/><circle cx="5" cy="18.5" r="2"/><line x1="19" y1="8" x2="19" y2="20"/><circle cx="19" cy="5.5" r="2"/><line x1="7" y1="12" x2="17" y2="12"/><polyline points="14 9 17 12 14 15"/></svg>
          </button>
          <button class="tv-tool-btn ${tvPrefs.tool === "vline" ? "active" : ""}" data-tool="vline" title="수직 기준선" type="button">
            <svg viewBox="0 0 24 24"><line x1="12" y1="3" x2="12" y2="9"/><circle cx="12" cy="12" r="2.5"/><line x1="12" y1="15" x2="12" y2="21"/></svg>
          </button>
          <button class="tv-tool-btn ${tvPrefs.tool === "box" ? "active" : ""}" data-tool="box" title="구간 상승·하락 박스 측정" type="button">
            <svg viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="1"/><circle cx="5" cy="5" r="2" fill="#ffffff"/><circle cx="19" cy="5" r="2" fill="#ffffff"/><circle cx="5" cy="19" r="2" fill="#ffffff"/><circle cx="19" cy="19" r="2" fill="#ffffff"/></svg>
          </button>
        </div>
        <div style="display:flex; align-items:center; gap:6px;">
          <span id="tvMaStatus" style="font-size:10px; color:var(--muted);"></span>
          <button class="tv-tool-clear" id="tvClearDrawBtn" type="button">지우기</button>
        </div>
      </div>

      <div class="tv-zoom-bar" id="tvZoomBar">
        <div class="tv-zoom-group">
          <span class="tv-zoom-lbl">가로축</span>
          <button class="tv-zoom-btn" id="tvZoomXOut" type="button" title="시간축(X) 축소">−</button>
          <button class="tv-zoom-btn" id="tvZoomXIn" type="button" title="시간축(X) 확대">+</button>
        </div>
        <div class="tv-zoom-group">
          <span class="tv-zoom-lbl">가격축</span>
          <button class="tv-zoom-btn" id="tvZoomYOut" type="button" title="가격축(Y) 축소">−</button>
          <button class="tv-zoom-btn" id="tvZoomYIn" type="button" title="가격축(Y) 확대">+</button>
        </div>
        <div class="tv-zoom-group">
          <span class="tv-zoom-scale" id="tvZoomStatus">자동</span>
          <button class="tv-zoom-btn tv-zoom-reset" id="tvZoomReset" type="button" title="가로·가격 축 자동맞춤 초기화">초기화</button>
        </div>
      </div>

      <div id="tvMeasureBanner" class="tv-measure-banner">
        <span id="tvMeasureText">차트를 터치·드래그해서 측정하세요</span>
      </div>

      <div class="tv-canvas-stage">
        <div id="tvCanvas" class="tv-canvas ${tvPrefs.expanded ? "expanded" : ""}"></div>
        <svg id="tvOverlaySvg" class="tv-overlay-svg"></svg>
        <div id="tvPriceAxisDrag" class="tv-price-axis-drag" title="위아래 드래그로 가격축 확대·축소 (더블탭 초기화)"></div>
        <div id="tvDrawCapture" class="tv-draw-capture ${tvPrefs.tool !== "crosshair" ? "active" : ""}"></div>
      </div>

      <div id="tvRsiPanel" class="tv-rsi-panel" style="display:${tvPrefs.rsiOn ? "block" : "none"};">
        <div class="tv-rsi-head">
          <span id="tvRsiReadout">RSI(14) <strong>-</strong></span>
          <div class="tv-zoom-group">
            <span class="tv-zoom-lbl">RSI축</span>
            <button class="tv-zoom-btn tv-zoom-btn-sm" id="tvZoomRsiOut" type="button" title="RSI 세로축 축소">−</button>
            <button class="tv-zoom-btn tv-zoom-btn-sm" id="tvZoomRsiIn" type="button" title="RSI 세로축 확대">+</button>
            <button class="tv-rsi-scale-btn" id="tvRsiZoomStatus" type="button" title="탭하여 RSI축(0-100) 초기화">0-100</button>
          </div>
        </div>
        <div class="tv-rsi-stage">
          <div id="tvRsiCanvas" class="tv-rsi-canvas ${tvPrefs.expanded ? "expanded" : ""}"></div>
          <div id="tvRsiAxisDrag" class="tv-price-axis-drag tv-rsi-axis-drag" title="위아래 드래그로 RSI축 확대·축소 (더블탭 초기화)"></div>
        </div>
      </div>
    </div>
  `;
}

export async function fetchTickerChartData(ticker) {
  if (chartCache[ticker] && chartCache[ticker].d && chartCache[ticker].d.length) {
    return chartCache[ticker];
  }
  const ver = encodeURIComponent((state.payload && state.payload.generated_at) || "v40");
  const res = await fetch(`./data/charts/${encodeURIComponent(ticker)}.json?v=${ver}`);
  if (!res.ok) throw new Error(`Chart HTTP ${res.status}`);
  const data = await res.json();
  const d = normalizeOhlcvBars(data.d || data.bars || []);
  if (!d.length) throw new Error("Empty chart series");
  const rawW = normalizeOhlcvBars(data.w || []);
  const rawM = normalizeOhlcvBars(data.m || []);
  const w = rawW.length >= 2 ? rawW : resampleBars(d, "w");
  const m = rawM.length >= 2 ? rawM : resampleBars(d, "m");
  chartCache[ticker] = {
    d,
    w: w.length ? w : d,
    m: m.length ? m : d,
  };
  return chartCache[ticker];
}

function sliceBarsForTfAndRange(bars, tf, range) {
  if (!bars || !bars.length || range === "ALL") return bars || [];
  const daysMap = {
    "1M": 32,
    "3M": 93,
    "6M": 184,
    "1Y": 366,
    "3Y": 1096,
    "5Y": 1827,
  };
  const days = daysMap[range];
  if (!days) return bars;
  const lastTs = Date.parse(bars[bars.length - 1].t);
  if (!isNaN(lastTs)) {
    const cutoffTs = lastTs - days * 86400000;
    const filtered = bars.filter((b) => Date.parse(b.t) >= cutoffTs);
    if (filtered.length >= 4) return filtered;
  }
  if (tf === "d") {
    const map = { "1M": 22, "3M": 65, "6M": 130, "1Y": 252, "3Y": 756, "5Y": 1260 };
    return bars.slice(-(map[range] || 1260));
  }
  if (tf === "w") {
    const map = { "1M": 6, "3M": 14, "6M": 26, "1Y": 52, "3Y": 156, "5Y": 260 };
    return bars.slice(-(map[range] || 260));
  }
  const map = { "1M": 6, "3M": 12, "6M": 18, "1Y": 24, "3Y": 36, "5Y": 60 };
  return bars.slice(-(map[range] || 60));
}

function computeSimpleRsi(closes, period = 14) {
  if (!closes || closes.length < period + 1) return 50;
  let gains = 0, losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gains += d;
    else losses -= d;
  }
  if (losses === 0) return 100;
  return 100 - 100 / (1 + gains / losses);
}

export function computeMultiYearTickerStats(tfBundle) {
  const daily = (tfBundle && tfBundle.d) || [];
  if (daily.length < 30) return null;
  const lastBar = daily[daily.length - 1];
  const lastTs = Date.parse(lastBar.t);
  const price = lastBar.c;

  // 5Y range & cumulative return
  const cutoff5y = lastTs - 1827 * 86400000;
  const bars5y = daily.filter((b) => Date.parse(b.t) >= cutoff5y);
  const spanBars = bars5y.length >= 20 ? bars5y : daily;
  let high5y = -Infinity, low5y = Infinity;
  spanBars.forEach((b) => {
    if (b.h > high5y) high5y = b.h;
    if (b.l < low5y) low5y = b.l;
  });
  const first5y = spanBars[0];
  const ret5yPct = first5y.c > 0 ? ((price - first5y.c) / first5y.c) * 100 : 0;
  const actualYears = Math.max(0.5, (lastTs - Date.parse(first5y.t)) / (365.25 * 86400000));
  const cagr5yPct = first5y.c > 0 && actualYears >= 1 ? (Math.pow(price / first5y.c, 1 / actualYears) - 1) * 100 : null;
  const pos5y = high5y > low5y ? Math.max(0, Math.min(100, ((price - low5y) / (high5y - low5y)) * 100)) : 50;

  // Multi-horizon (1Y / 3Y / 5Y) monthly Smart DCA vs Fixed DCA backtest
  const backtests = {};
  [1, 3, 5].forEach((yrs) => {
    const cut = lastTs - yrs * 365.25 * 86400000;
    const sub = daily.filter((b) => Date.parse(b.t) >= cut);
    if (sub.length < 40) return;
    // Sample 1 checkpoint per month
    const byYm = {};
    sub.forEach((b, idx) => {
      const ym = b.t.slice(0, 7);
      if (!byYm[ym]) byYm[ym] = { bar: b, subIdx: idx };
    });
    const checkpoints = Object.values(byYm);
    if (checkpoints.length < 6) return;

    const budget = 1000;
    let fixedShares = 0, fixedInv = 0;
    let smartShares = 0, smartInv = 0, reserve = 0;

    checkpoints.forEach(({ bar, subIdx }) => {
      const px = bar.c;
      if (px <= 0) return;
      fixedShares += budget / px;
      fixedInv += budget;

      const winStart = Math.max(0, subIdx - 252);
      const win = sub.slice(winStart, subIdx + 1);
      let hi = px;
      win.forEach((w) => { if (w.c > hi) hi = w.c; });
      const dd = hi > 0 ? (px - hi) / hi : 0;
      const rsi = computeSimpleRsi(win.slice(-30).map((w) => w.c), 14);

      let mult = 1.0;
      if (dd <= -0.20 || (dd <= -0.14 && rsi <= 42)) mult = 2.0;
      else if (dd <= -0.10 || rsi <= 38) mult = 1.5;
      else if (dd > -0.02 && rsi >= 66) mult = 0.5;

      const desired = budget * mult;
      const avail = budget + reserve;
      const spend = Math.min(desired, avail);
      reserve = Math.max(0, avail - spend);
      smartShares += spend / px;
      smartInv += spend;
    });

    const committed = budget * checkpoints.length;
    const fixedVal = fixedShares * price;
    const smartVal = smartShares * price + reserve;
    const fixedRet = fixedInv > 0 ? ((fixedVal - fixedInv) / fixedInv) * 100 : 0;
    const smartRet = committed > 0 ? ((smartVal - committed) / committed) * 100 : 0;
    const fixedAvg = fixedShares > 0 ? fixedInv / fixedShares : price;
    const smartAvg = smartShares > 0 ? smartInv / smartShares : price;
    const avgDiff = fixedAvg > 0 ? ((smartAvg - fixedAvg) / fixedAvg) * 100 : 0;

    backtests[yrs] = {
      months: checkpoints.length,
      startYm: checkpoints[0].bar.t.slice(0, 7),
      endYm: lastBar.t.slice(0, 7),
      fixedRet: Number(fixedRet.toFixed(1)),
      smartRet: Number(smartRet.toFixed(1)),
      alpha: Number((smartRet - fixedRet).toFixed(1)),
      avgDiff: Number(avgDiff.toFixed(2)),
    };
  });

  return {
    firstDate: first5y.t,
    lastDate: lastBar.t,
    yearsSpan: Number(actualYears.toFixed(1)),
    high5y,
    low5y,
    pos5y,
    ret5yPct: Number(ret5yPct.toFixed(1)),
    cagr5yPct: cagr5yPct !== null ? Number(cagr5yPct.toFixed(1)) : null,
    backtests,
  };
}

export function applyLiveQuoteToPayload(ticker, live) {
  if (!state.payload || !live) return;
  const st = (state.payload.stocks || []).find((x) => x.ticker === ticker);
  if (st) {
    st.price = live.price;
    st.day_change_pct = live.pct;
  }
  const etf = (state.payload.etfs || []).find((x) => x.ticker === ticker);
  if (etf) {
    etf.price = live.price;
    etf.day_change_pct = live.pct;
  }
  if (ticker === "SCHD" && state.payload.schd) {
    state.payload.schd.price = live.price;
    if (state.payload.schd.annual_dividend_per_share > 0 && live.price > 0) {
      state.payload.schd.dividend_yield_pct = Number(
        ((state.payload.schd.annual_dividend_per_share / live.price) * 100).toFixed(2)
      );
    }
  }
}

export async function fetchFinnhubLivePrice(ticker) {
  if (!state.finnhubKey || !state.finnhubKey.trim()) return null;
  try {
    const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(ticker)}&token=${encodeURIComponent(state.finnhubKey.trim())}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const q = await res.json();
    if (q && typeof q.c === "number" && q.c > 0) {
      const item = { price: Number(q.c.toFixed(2)), pct: typeof q.dp === "number" ? Number(q.dp.toFixed(2)) : 0, ts: Date.now() };
      state.liveQuotes[ticker] = item;
      applyLiveQuoteToPayload(ticker, item);
      return item;
    }
  } catch (_) {}
  return null;
}

export async function refreshLiveQuotesBatch(onRender, silent = true) {
  if (!state.finnhubKey || !state.finnhubKey.trim() || !state.payload) return 0;
  const set = new Set(["QQQ", "QQQM", "VOO", "SCHD", "SOXX", "JEPI", "JEPQ", "TLT"]);
  state.watchlist.forEach((t) => set.add(t));
  Object.keys(state.holdings || {}).forEach((t) => set.add(t));
  const list = Array.from(set).slice(0, 25);

  let okCount = 0;
  for (let i = 0; i < list.length; i += 5) {
    const chunk = list.slice(i, i + 5);
    const res = await Promise.all(chunk.map((tk) => fetchFinnhubLivePrice(tk)));
    res.forEach((r) => {
      if (r) okCount++;
    });
  }

  if (okCount > 0) {
    const nowStr = new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const lu = document.getElementById("lastUpdated");
    if (lu) lu.innerHTML = `<span class="live-dot"></span>LIVE ${nowStr} · ₩${Math.round(getFx()).toLocaleString()}/$`;
    if (onRender) onRender();
    if (!silent) showToast(`실시간 시세 ${okCount}종목 업데이트 완료`);
  }
  return okCount;
}

export function restartLivePolling(onRender) {
  if (livePollTimer) {
    clearInterval(livePollTimer);
    livePollTimer = null;
  }
  if (state.finnhubKey && state.finnhubKey.trim() && state.finnhubAuto) {
    livePollTimer = setInterval(() => {
      if (!document.hidden) refreshLiveQuotesBatch(onRender, true);
    }, 60000);
  }
}

export async function mountTradingViewChart(ticker, fallbackPoints, callbacks = {}) {
  const { onRender, onSyncSettings, isKrwNative = false, onStatsReady = null, heldAvgPrice = 0 } = callbacks;
  const mySeq = ++activeMountSeq;
  destroyActiveChart();
  const canvasEl = document.getElementById("tvCanvas");
  const overlaySvg = document.getElementById("tvOverlaySvg");
  const captureEl = document.getElementById("tvDrawCapture");
  const priceAxisDragEl = document.getElementById("tvPriceAxisDrag");
  if (!canvasEl) return;

  const fmtChartPx = (val) =>
    isKrwNative
      ? { primary: fmtKrw(val), secondary: `${Math.round(val).toLocaleString("ko-KR")}원` }
      : fmtPricePair(val);
  const fmtMaVal = (val) => (isKrwNative ? fmtKrw(val) : fmtUsd(val, 1));

  let tfBundle = null;
  try {
    tfBundle = await fetchTickerChartData(ticker);
  } catch (_) {
    tfBundle = null;
  }

  // Cancel if user closed modal or switched to another ticker while fetching
  if (mySeq !== activeMountSeq || !document.body.contains(canvasEl)) return;

  if (!tfBundle || !tfBundle.d || !tfBundle.d.length) {
    tfBundle = buildFallbackBundle(fallbackPoints);
  }

  if (!tfBundle || !tfBundle.d.length || typeof window.LightweightCharts === "undefined") {
    canvasEl.style.height = "auto";
    canvasEl.innerHTML = renderSvgSparkline(fallbackPoints || [], 320, 110);
    const dl = document.getElementById("tvDateLabel");
    if (dl) dl.textContent = "간편 추이 차트 (차트 데이터 대기)";
    const rsiPanelEl = document.getElementById("tvRsiPanel");
    if (rsiPanelEl) rsiPanelEl.style.display = "none";
    return;
  }

  if (tfBundle.isFallback) {
    const subEl = document.getElementById("tvLiveSub");
    if (subEl) subEl.textContent = "1년 요약 데이터 · 전체 5년 차트 동기화 대기";
  }

  if (onStatsReady && !tfBundle.isFallback) {
    try {
      const stats = computeMultiYearTickerStats(tfBundle);
      if (stats) onStatsReady(stats);
    } catch (_) {}
  }

  if (!isKrwNative && state.finnhubKey && state.finnhubKey.trim()) {
    fetchFinnhubLivePrice(ticker).then((live) => {
      if (!live || mySeq !== activeMountSeq) return;
      const subEl = document.getElementById("tvLiveSub");
      const cls = live.pct >= 0 ? "text-green" : "text-red";
      if (subEl) {
        subEl.innerHTML = `<span class="live-pill">LIVE</span> <span class="${cls}" style="font-weight:700;">${fmtPricePair(live.price).primary} (${live.pct >= 0 ? "+" : ""}${live.pct.toFixed(2)}%)</span>`;
      }
      const hdrPx = document.getElementById("detailHeaderPrice");
      if (hdrPx) hdrPx.textContent = fmtPricePair(live.price).primary;
      if (onRender) onRender();
    });
  }

  const fx = getFx();
  let drawings = [];
  let selectedId = null;
  let pendingStart = null;
  let activeGuidePt = null;
  let redrawRef = null;
  let yZoom = 1;
  let rsiYZoom = 1;
  let zoomActions = { zoomX: null, zoomY: null, zoomRsiY: null, resetRsiY: null, resetZoom: null };

  const setBanner = (msg, show = true) => {
    const b = document.getElementById("tvMeasureBanner");
    const t = document.getElementById("tvMeasureText");
    if (!b || !t) return;
    t.innerHTML = msg;
    b.classList.toggle("show", show);
  };

  const syncCaptureLayer = () => {
    const isDrawing = tvPrefs.tool !== "crosshair";
    if (captureEl) captureEl.classList.toggle("active", isDrawing);
    if (priceAxisDragEl) priceAxisDragEl.classList.toggle("disabled", isDrawing);
  };

  const formatDrawingBanner = (d) => {
    if (!d) return "";
    if (d.kind === "hline") {
      return `수평선: <strong>${fmtPricePair(d.p1.price).primary}</strong> (${fmtPricePair(d.p1.price).secondary}) · 점을 드래그해 미세 조정`;
    }
    if (d.kind === "vline") {
      return `수직선: <strong>${d.p1.time}</strong> (종가 ${fmtPricePair(d.p1.price).primary})`;
    }
    const p1 = d.p1.idx <= d.p2.idx ? d.p1 : d.p2;
    const p2 = d.p1.idx <= d.p2.idx ? d.p2 : d.p1;
    const diffUsd = p2.price - p1.price;
    const pct = p1.price > 0 ? (diffUsd / p1.price) * 100 : 0;
    const dayDiff = Math.round(Math.abs(new Date(p2.time) - new Date(p1.time)) / 86400000);
    const barDiff = Math.abs((p2.idx ?? 0) - (p1.idx ?? 0));
    const cls = pct >= 0 ? "text-green" : "text-red";
    const diffPair = fmtPricePair(Math.abs(diffUsd));
    const sign = diffUsd >= 0 ? "+" : "-";
    return `${p1.time} → ${p2.time} (${barDiff}봉·${dayDiff}일): <strong class="${cls}">${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%</strong> (${sign}${diffPair.primary})`;
  };

  const renderChartView = () => {
    destroyActiveChart();
    canvasEl.style.height = "";
    canvasEl.innerHTML = "";
    if (overlaySvg) overlaySvg.innerHTML = "";
    pendingStart = null;
    activeGuidePt = null;
    syncCaptureLayer();

    document.querySelectorAll("#tvTfBtns button").forEach((b) => b.classList.toggle("active", b.dataset.tf === tvPrefs.tf));
    document.querySelectorAll("#tvRangeBtns button").forEach((b) => b.classList.toggle("active", b.dataset.range === tvPrefs.range));
    const bCandle = document.getElementById("tvTypeCandle");
    const bLine = document.getElementById("tvTypeLine");
    const bDd = document.getElementById("tvTypeDrawdown");
    if (bCandle) bCandle.classList.toggle("active", tvPrefs.type === "candle");
    if (bLine) bLine.classList.toggle("active", tvPrefs.type === "line");
    if (bDd) bDd.classList.toggle("active", tvPrefs.type === "drawdown");

    const rawBars = tfBundle[tvPrefs.tf] && tfBundle[tvPrefs.tf].length ? tfBundle[tvPrefs.tf] : tfBundle.d;
    const [p1p, p2p, p3p] = state.maPeriods;
    const ma1Map = computeSmaByTime(rawBars, p1p);
    const ma2Map = computeSmaByTime(rawBars, p2p);
    const ma3Map = computeSmaByTime(rawBars, p3p);
    const rsiMap = computeRsiByTime(rawBars, 14);

    const sliced = sliceBarsForTfAndRange(rawBars, tvPrefs.tf, tvPrefs.range);
    if (!sliced.length) return;

    const rsiData = sliced.map((b) =>
      rsiMap[b.t] !== undefined ? { time: b.t, value: rsiMap[b.t] } : { time: b.t }
    );
    const rsiValidCount = rsiData.reduce((acc, pt) => acc + (pt.value !== undefined ? 1 : 0), 0);
    const showRsi = !!(tvPrefs.rsiOn && rsiValidCount >= 2);

    const barByTime = Object.fromEntries(sliced.map((b, i) => [b.t, { ...b, _idx: i }]));
    const first = sliced[0];
    const last = sliced[sliced.length - 1];
    const rangePct = first.c > 0 ? ((last.c - first.c) / first.c) * 100 : 0;
    const rangeDiffUsd = last.c - first.c;
    const tfNameMap = { d: "일", w: "주", m: "달" };

    const m1Btn = document.getElementById("tvToggleMa1");
    const m2Btn = document.getElementById("tvToggleMa2");
    const m3Btn = document.getElementById("tvToggleMa3");
    if (m1Btn) m1Btn.textContent = `MA${p1p}`;
    if (m2Btn) m2Btn.textContent = `MA${p2p}`;
    if (m3Btn) m3Btn.textContent = `MA${p3p}`;

    let peakRun = 0;
    let maxDdInSlice = 0;
    const ddByTime = {};
    sliced.forEach((b) => {
      if (b.h > peakRun) peakRun = b.h;
      if (b.c > peakRun) peakRun = b.c;
      const ddPct = peakRun > 0 ? ((b.c - peakRun) / peakRun) * 100 : 0;
      if (ddPct < maxDdInSlice) maxDdInSlice = ddPct;
      ddByTime[b.t] = Number(ddPct.toFixed(2));
    });

    const dark = isDarkActive();
    const rsiLineColor = dark ? "#22d3ee" : "#0891b2";

    const updateHudForBar = (b, isDefault = false) => {
      const dateEl = document.getElementById("tvDateLabel");
      const ohlcEl = document.getElementById("tvOhlcLabel");
      const maEl = document.getElementById("tvMaReadout");
      const rsiReadoutEl = document.getElementById("tvRsiReadout");
      if (!dateEl || !ohlcEl || !maEl) return;

      const rsiVal = rsiMap[b.t];
      if (rsiReadoutEl) {
        if (rsiVal !== undefined) {
          const rsiStatus = rsiVal >= 70 ? "과매수" : rsiVal <= 30 ? "과매도" : "중립";
          const rsiCls = rsiVal >= 70 ? "text-red" : rsiVal <= 30 ? "text-green" : "";
          const rsiStyle = rsiCls ? "" : ` style="color:${rsiLineColor};"`;
          rsiReadoutEl.innerHTML =
            `RSI(14) <strong class="${rsiCls}"${rsiStyle}>${rsiVal.toFixed(1)}</strong> ` +
            `<span class="tv-rsi-tag ${rsiVal >= 70 ? "overbought" : rsiVal <= 30 ? "oversold" : "neutral"}">${rsiStatus}</span>`;
        } else if (rsiValidCount < 2) {
          rsiReadoutEl.innerHTML = `RSI(14) <span class="muted">데이터 부족 (15봉 이상 필요)</span>`;
        } else {
          rsiReadoutEl.innerHTML = `RSI(14) <strong class="muted">-</strong>`;
        }
      }

      const dayChgCls = b.p >= 0 ? "text-green" : "text-red";
      const dayChgStr = `${b.p >= 0 ? "+" : ""}${b.p.toFixed(2)}%`;
      const periodLabel = tvPrefs.tf === "m" ? b.t.slice(0, 7) : b.t;
      dateEl.innerHTML = `${periodLabel} [${tfNameMap[tvPrefs.tf]}] ${isDefault ? "최근" : ""} · <span class="${dayChgCls}">${dayChgStr}</span>`;
      const cPair = fmtChartPx(b.c);

      if (tvPrefs.type === "drawdown") {
        const curDd = ddByTime[b.t] ?? 0;
        ohlcEl.innerHTML =
          `전고점 대비 <strong class="text-red">${curDd.toFixed(1)}%</strong> · ` +
          `<span class="muted">종가 ${cPair.primary} · 구간 MDD ${maxDdInSlice.toFixed(1)}%</span>`;
        maEl.innerHTML = `<span class="muted">수중 낙폭(Underwater) 뷰: -15% · -25% 이하 구간이 역사적 분할매수 호기</span>`;
        return;
      }

      const ohlcSub = isKrwNative
        ? `시${Math.round(b.o).toLocaleString()} 고${Math.round(b.h).toLocaleString()} 저${Math.round(b.l).toLocaleString()}`
        : `시${b.o} 고${b.h} 저${b.l}`;
      ohlcEl.innerHTML =
        `종가 <strong>${cPair.primary}</strong>${isKrwNative ? "" : ` (${cPair.secondary})`} · ` +
        `<span class="muted">${ohlcSub}</span>`;

      const maParts = [];
      if (tvPrefs.ma1On && ma1Map[b.t]) maParts.push(`<span style="color:#b45309;">MA${p1p} ${fmtMaVal(ma1Map[b.t])}</span>`);
      if (tvPrefs.ma2On && ma2Map[b.t]) maParts.push(`<span style="color:#2563eb;">MA${p2p} ${fmtMaVal(ma2Map[b.t])}</span>`);
      if (tvPrefs.ma3On && ma3Map[b.t]) maParts.push(`<span style="color:#7c3aed;">MA${p3p} ${fmtMaVal(ma3Map[b.t])}</span>`);
      if (tvPrefs.rsiOn && rsiVal !== undefined) maParts.push(`<span style="color:${rsiLineColor};">RSI ${rsiVal.toFixed(1)}</span>`);
      if (b.v) maParts.push(`<span class="muted">Vol ${(b.v / 1e6).toFixed(2)}M</span>`);
      maEl.innerHTML = maParts.join("");
    };

    const pctBadge = document.getElementById("tvRangePctBadge");
    if (pctBadge) {
      const sign = rangePct >= 0 ? "+" : "";
      const diffTxt = isKrwNative
        ? `${rangeDiffUsd >= 0 ? "+" : "-"}${fmtKrw(Math.abs(rangeDiffUsd))}`
        : state.currency === "KRW"
        ? `${rangeDiffUsd >= 0 ? "+" : "-"}${fmtKrw(Math.abs(rangeDiffUsd * fx))}`
        : `${rangeDiffUsd >= 0 ? "+" : "-"}${fmtUsd(Math.abs(rangeDiffUsd), 2)}`;
      const rangeLbl = tvPrefs.range === "ALL" ? "전체" : tvPrefs.range;
      pctBadge.textContent = `${rangeLbl} ${sign}${rangePct.toFixed(1)}% (${diffTxt})`;
      pctBadge.className = `badge ${rangePct >= 0 ? "badge-15" : "badge-00"}`;
    }

    const maStatusEl = document.getElementById("tvMaStatus");
    if (maStatusEl) {
      const v1 = ma1Map[last.t], v2 = ma2Map[last.t], v3 = ma3Map[last.t];
      if (v1 && v2 && v3) {
        if (last.c > v1 && v1 > v2 && v2 > v3) maStatusEl.innerHTML = `<span class="text-green">정배열</span>`;
        else if (last.c >= v3) maStatusEl.innerHTML = `<span class="text-accent">MA${p3p} 위</span>`;
        else maStatusEl.innerHTML = `<span class="text-amber">MA${p3p} 아래</span>`;
      } else {
        maStatusEl.textContent = `${sliced.length}봉`;
      }
    }

    updateHudForBar(last, true);

    const chartH = tvPrefs.expanded ? 375 : 255;
    canvasEl.classList.toggle("expanded", tvPrefs.expanded);
    const chartW = Math.max(260, canvasEl.clientWidth || window.innerWidth - 60);

    const chartBg = dark ? "#161b22" : "#ffffff";
    const chartGrid = dark ? "#212834" : "#f1f5f9";
    const chartBorder = dark ? "#2d3744" : "#e5e8eb";
    const chartText = dark ? "#8b95a5" : "#6b7684";

    const chart = window.LightweightCharts.createChart(canvasEl, {
      width: chartW,
      height: chartH,
      layout: { background: { type: "solid", color: chartBg }, textColor: chartText, fontSize: 10.5 },
      grid: {
        vertLines: { color: chartGrid },
        horzLines: { color: chartGrid },
      },
      rightPriceScale: {
        borderColor: chartBorder,
        minimumWidth: 64,
        scaleMargins: tvPrefs.type === "drawdown" ? { top: 0.08, bottom: 0.08 } : { top: 0.08, bottom: 0.22 },
      },
      timeScale: { borderColor: chartBorder, visible: !showRsi, timeVisible: false, minBarSpacing: 0.12 },
      crosshair: { mode: window.LightweightCharts.CrosshairMode.Normal },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: {
        pinch: true,
        mouseWheel: true,
        axisPressedMouseMove: { time: true, price: true },
        axisDoubleClickReset: { time: true, price: true },
      },
    });
    activeTvChart = chart;

    let mainSeries = null;
    const maLines = [];
    if (tvPrefs.type === "drawdown") {
      // Underwater Drawdown (%) Area Chart (0% at top, negative drawdown below)
      mainSeries = chart.addBaselineSeries
        ? chart.addBaselineSeries({
            baseValue: { type: "price", price: 0 },
            topLineColor: "#059669",
            topFillColor1: "rgba(5,150,105,0.05)",
            topFillColor2: "rgba(5,150,105,0.01)",
            bottomLineColor: "#dc2626",
            bottomFillColor1: "rgba(220,38,38,0.06)",
            bottomFillColor2: "rgba(220,38,38,0.30)",
            lineWidth: 1.8,
            priceFormat: { type: "custom", formatter: (p) => `${p.toFixed(0)}%` },
          })
        : chart.addAreaSeries({
            lineColor: "#dc2626",
            topColor: "rgba(220,38,38,0.08)",
            bottomColor: "rgba(220,38,38,0.28)",
            lineWidth: 2,
          });
      mainSeries.setData(sliced.map((b) => ({ time: b.t, value: ddByTime[b.t] ?? 0 })));
      if (typeof mainSeries.createPriceLine === "function") {
        [-10, -20, -30].forEach((lvl) => {
          if (maxDdInSlice <= lvl + 3) {
            mainSeries.createPriceLine({
              price: lvl,
              color: lvl === -20 ? "#d97706" : lvl === -30 ? "#059669" : chartBorder,
              lineWidth: 1,
              lineStyle: 2,
              axisLabelVisible: true,
              title: lvl === -20 ? "1.5x 매수선" : lvl === -30 ? "2.0x 공포선" : "",
            });
          }
        });
      }
    } else if (tvPrefs.type === "candle") {
      mainSeries = chart.addCandlestickSeries({
        upColor: "#059669",
        downColor: "#dc2626",
        borderVisible: false,
        wickUpColor: "#059669",
        wickDownColor: "#dc2626",
      });
      mainSeries.setData(sliced.map((b) => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c })));
    } else {
      const isUp = rangePct >= 0;
      mainSeries = chart.addAreaSeries({
        lineColor: isUp ? "#059669" : "#dc2626",
        topColor: isUp ? "rgba(5,150,105,0.20)" : "rgba(220,38,38,0.20)",
        bottomColor: dark ? "rgba(22,27,34,0.0)" : "rgba(255,255,255,0.0)",
        lineWidth: 2,
      });
      mainSeries.setData(sliced.map((b) => ({ time: b.t, value: b.c })));
    }

    if (tvPrefs.type !== "drawdown") {
      const volSeries = chart.addHistogramSeries({ priceFormat: { type: "volume" }, priceScaleId: "" });
      volSeries.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      volSeries.setData(
        sliced.map((b) => ({
          time: b.t,
          value: b.v,
          color: b.c >= b.o ? "rgba(5,150,105,0.24)" : "rgba(220,38,38,0.24)",
        }))
      );

      const addMaSeries = (maMap, color, enabled) => {
        if (!enabled) return;
        const pts = sliced.filter((b) => maMap[b.t] !== undefined).map((b) => ({ time: b.t, value: maMap[b.t] }));
        if (!pts.length) return;
        const line = chart.addLineSeries({
          color,
          lineWidth: 1.6,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        line.setData(pts);
        maLines.push(line);
      };
      addMaSeries(ma1Map, "#d97706", tvPrefs.ma1On);
      addMaSeries(ma2Map, "#2563eb", tvPrefs.ma2On);
      addMaSeries(ma3Map, "#7c3aed", tvPrefs.ma3On);

      if (heldAvgPrice && heldAvgPrice > 0 && mainSeries && typeof mainSeries.createPriceLine === "function") {
        mainSeries.createPriceLine({
          price: Number(heldAvgPrice),
          color: "#2563eb",
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: "내 평단",
        });
      }
    }

    // Plot Buy (B) / Sell (S) trade execution markers directly on the chart!
    if (mainSeries && typeof mainSeries.setMarkers === "function") {
      const tickerTrades = (state.trades || []).filter((tr) => tr.ticker === ticker && tr.date);
      if (tickerTrades.length > 0) {
        const barTimes = sliced.map((b) => b.t);
        const snapTime = (dtStr) => {
          if (barByTime[dtStr]) return dtStr;
          // Find nearest bar on or after trade date within sliced range
          for (let i = 0; i < barTimes.length; i++) {
            if (barTimes[i] >= dtStr) return barTimes[i];
          }
          return null;
        };
        const byTime = {};
        tickerTrades.forEach((tr) => {
          const snapped = snapTime(String(tr.date).slice(0, 10));
          if (!snapped || snapped < barTimes[0]) return;
          const isSell = tr.side === "SELL";
          const key = `${snapped}_${isSell ? "S" : "B"}`;
          if (!byTime[key]) {
            byTime[key] = { time: snapped, isSell, qty: 0 };
          }
          byTime[key].qty += Number(tr.qty) || 0;
        });
        const markers = Object.values(byTime)
          .sort((a, b) => a.time.localeCompare(b.time))
          .map((m) => ({
            time: m.time,
            position: m.isSell ? "aboveBar" : "belowBar",
            color: m.isSell ? "#dc2626" : "#059669",
            shape: m.isSell ? "arrowDown" : "arrowUp",
            text: `${m.isSell ? "S" : "B"} ${Number(m.qty.toFixed(1))}주`,
          }));
        if (markers.length) mainSeries.setMarkers(markers);
      }
    }

    chart.timeScale().fitContent();
    if (sliced.length > 2) {
      chart.timeScale().setVisibleLogicalRange({ from: 0, to: sliced.length - 1 });
    }

    const toXY = (pt) => ({
      x: chart.timeScale().timeToCoordinate(pt.time),
      y: mainSeries.priceToCoordinate(pt.price),
    });

    const resolveChartPoint = (clientX, clientY, useMagnet = true) => {
      const rect = canvasEl.getBoundingClientRect();
      const lx = Math.max(2, Math.min(rect.width - 56, clientX - rect.left));
      const ly = Math.max(4, Math.min(rect.height - 26, clientY - rect.top));
      const logical = chart.timeScale().coordinateToLogical(lx);
      const rawIdx = logical !== null && logical !== undefined ? Math.round(logical) : sliced.length - 1;
      const idx = Math.max(0, Math.min(sliced.length - 1, rawIdx));
      const bar = sliced[idx];
      let price = mainSeries.coordinateToPrice(ly);
      if (price === null || price === undefined || !isFinite(price)) price = bar.c;

      if (useMagnet && bar) {
        const candidates = [bar.h, bar.l, bar.c, bar.o];
        let bestP = price;
        let bestDist = 11;
        candidates.forEach((cp) => {
          const cy = mainSeries.priceToCoordinate(cp);
          if (cy !== null && Math.abs(cy - ly) < bestDist) {
            bestDist = Math.abs(cy - ly);
            bestP = cp;
          }
        });
        price = bestP;
      }

      return { time: bar.t, price: Number(price.toFixed(2)), idx, bar };
    };

    const redrawOverlay = () => {
      if (!overlaySvg || !activeTvChart || !mainSeries) return;
      const w = canvasEl.clientWidth || chartW;
      const h = canvasEl.clientHeight || chartH;
      const plotW = Math.max(180, w - 54);
      const plotH = Math.max(120, h - 24);
      const els = [];

      if (activeGuidePt) {
        const g = toXY(activeGuidePt);
        if (g.x !== null && g.y !== null) {
          els.push(`<line x1="${g.x}" y1="0" x2="${g.x}" y2="${plotH}" stroke="rgba(25,31,40,0.30)" stroke-width="1" stroke-dasharray="3 3"/>`);
          els.push(`<line x1="0" y1="${g.y}" x2="${plotW}" y2="${g.y}" stroke="rgba(25,31,40,0.30)" stroke-width="1" stroke-dasharray="3 3"/>`);
        }
      }

      const drawHandle = (x, y, highlight) => {
        els.push(`<circle cx="${x}" cy="${y}" r="${highlight ? 5.5 : 4.5}" fill="#ffffff" stroke="${highlight ? "#191f28" : "#2563eb"}" stroke-width="2"/>`);
      };

      drawings.forEach((d) => {
        const isSel = d.id === selectedId || tvPrefs.tool !== "crosshair";
        if (d.kind === "hline") {
          const y = mainSeries.priceToCoordinate(d.p1.price);
          if (y === null || y < 0 || y > plotH) return;
          els.push(`<line x1="0" y1="${y}" x2="${plotW}" y2="${y}" stroke="#2563eb" stroke-width="1.6"/>`);
          els.push(`<rect x="${plotW + 1}" y="${y - 9}" width="52" height="18" rx="2" fill="#2563eb"/>`);
          els.push(`<text x="${plotW + 27}" y="${y + 3}" text-anchor="middle" fill="#ffffff" font-size="9" font-weight="700">${d.p1.price.toFixed(1)}</text>`);
          if (isSel) {
            const hx = chart.timeScale().timeToCoordinate(d.p1.time) ?? plotW * 0.5;
            drawHandle(Math.max(14, Math.min(plotW - 14, hx)), y, d.id === selectedId);
          }
          return;
        }
        if (d.kind === "vline") {
          const x = chart.timeScale().timeToCoordinate(d.p1.time);
          if (x === null || x < 0 || x > plotW) return;
          els.push(`<line x1="${x}" y1="0" x2="${x}" y2="${plotH}" stroke="#2563eb" stroke-width="1.5" stroke-dasharray="4 3"/>`);
          const lx = Math.max(2, Math.min(plotW - 68, x - 34));
          els.push(`<rect x="${lx}" y="4" width="68" height="17" rx="3" fill="#2563eb"/>`);
          els.push(`<text x="${lx + 34}" y="15.5" text-anchor="middle" fill="#ffffff" font-size="9" font-weight="700">${d.p1.time}</text>`);
          if (isSel) {
            const hy = mainSeries.priceToCoordinate(d.p1.price) ?? plotH * 0.5;
            drawHandle(x, Math.max(26, Math.min(plotH - 14, hy)), d.id === selectedId);
          }
          return;
        }

        const a = toXY(d.p1);
        const b = toXY(d.p2);
        if (a.x === null || a.y === null || b.x === null || b.y === null) return;

        const chronoStart = d.p1.idx <= d.p2.idx ? d.p1 : d.p2;
        const chronoEnd = d.p1.idx <= d.p2.idx ? d.p2 : d.p1;
        const diffUsd = chronoEnd.price - chronoStart.price;
        const pct = chronoStart.price > 0 ? (diffUsd / chronoStart.price) * 100 : 0;
        const isUp = pct >= 0;
        const mainColor = d.kind === "drange" ? "#2563eb" : isUp ? "#059669" : "#dc2626";
        const fillCol =
          d.kind === "drange"
            ? "rgba(37,99,235,0.12)"
            : isUp
            ? "rgba(5,150,105,0.14)"
            : "rgba(220,38,38,0.14)";

        const rx = Math.min(a.x, b.x);
        const ry = Math.min(a.y, b.y);
        const rw = Math.max(2, Math.abs(b.x - a.x));
        const rh = Math.max(2, Math.abs(b.y - a.y));
        const cx = rx + rw / 2;
        const cy = ry + rh / 2;
        const barDiff = Math.abs((chronoEnd.idx ?? 0) - (chronoStart.idx ?? 0));
        const dayDiff = Math.round(Math.abs(new Date(chronoEnd.time) - new Date(chronoStart.time)) / 86400000);

        if (d.kind === "drange") {
          els.push(`<rect x="${rx}" y="0" width="${rw}" height="${plotH}" fill="${fillCol}" stroke="#2563eb" stroke-width="1"/>`);
          els.push(`<line x1="${rx}" y1="${cy}" x2="${rx + rw}" y2="${cy}" stroke="#2563eb" stroke-width="1.6"/>`);
        } else {
          els.push(`<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${fillCol}" stroke="${mainColor}" stroke-width="1.2"/>`);
          els.push(`<line x1="${cx}" y1="${a.y}" x2="${cx}" y2="${b.y}" stroke="${mainColor}" stroke-width="1.5"/>`);
          if (d.kind === "box") {
            els.push(`<line x1="${a.x}" y1="${cy}" x2="${b.x}" y2="${cy}" stroke="${mainColor}" stroke-width="1" stroke-dasharray="3 2"/>`);
          }
        }

        if (isSel) {
          drawHandle(a.x, a.y, d.id === selectedId);
          drawHandle(b.x, b.y, d.id === selectedId);
        }

        const sign = pct >= 0 ? "+" : "";
        const line1 = `${sign}${pct.toFixed(2)}% (${diffUsd >= 0 ? "+" : ""}${fmtUsd(diffUsd, 1)})`;
        const line2 = `${barDiff}봉 · ${dayDiff}일`;
        const boxW = Math.min(plotW - 10, Math.max(122, line1.length * 6.4));
        const boxH = 31;
        const lx = Math.max(4, Math.min(plotW - boxW - 4, cx - boxW / 2));
        const ly = ry > boxH + 6 ? ry - boxH - 5 : Math.min(plotH - boxH - 4, ry + rh + 5);

        els.push(`<rect x="${lx}" y="${ly}" width="${boxW}" height="${boxH}" rx="4" fill="${mainColor}" opacity="0.95"/>`);
        els.push(`<text x="${lx + boxW / 2}" y="${ly + 13}" text-anchor="middle" fill="#ffffff" font-size="10" font-weight="800">${line1}</text>`);
        els.push(`<text x="${lx + boxW / 2}" y="${ly + 25}" text-anchor="middle" fill="rgba(255,255,255,0.88)" font-size="9" font-weight="600">${line2}</text>`);
      });

      if (pendingStart) {
        const p = toXY(pendingStart);
        if (p.x !== null && p.y !== null) {
          els.push(`<circle cx="${p.x}" cy="${p.y}" r="6" fill="#2563eb" stroke="#ffffff" stroke-width="2"/>`);
        }
      }

      overlaySvg.innerHTML = els.join("");
    };
    redrawRef = redrawOverlay;

    const timeKeyOf = (t) =>
      typeof t === "string"
        ? t
        : `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;

    let rsiChart = null;
    let rsiSeries = null;
    const rsiPanelEl = document.getElementById("tvRsiPanel");
    const rsiCanvasEl = document.getElementById("tvRsiCanvas");
    if (rsiPanelEl) {
      rsiPanelEl.style.display = tvPrefs.rsiOn ? "block" : "none";
    }
    if (rsiCanvasEl) {
      rsiCanvasEl.innerHTML = "";
      rsiCanvasEl.classList.toggle("expanded", tvPrefs.expanded);
      rsiCanvasEl.style.display = showRsi ? "block" : "none";
    }

    if (showRsi && rsiCanvasEl) {
      const rsiH = tvPrefs.expanded ? 115 : 92;
      rsiChart = window.LightweightCharts.createChart(rsiCanvasEl, {
        width: chartW,
        height: rsiH,
        layout: { background: { type: "solid", color: chartBg }, textColor: chartText, fontSize: 10.5, attributionLogo: false },
        grid: {
          vertLines: { color: chartGrid },
          horzLines: { color: chartGrid },
        },
        rightPriceScale: {
          borderColor: chartBorder,
          minimumWidth: 64,
          scaleMargins: { top: 0.12, bottom: 0.12 },
        },
        timeScale: { borderColor: chartBorder, visible: true, timeVisible: false, minBarSpacing: 0.12 },
        crosshair: { mode: window.LightweightCharts.CrosshairMode.Normal },
        handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
        handleScale: {
          pinch: true,
          mouseWheel: true,
          axisPressedMouseMove: { time: true, price: true },
          axisDoubleClickReset: { time: true, price: true },
        },
      });
      activeTvRsiChart = rsiChart;

      rsiSeries = rsiChart.addLineSeries({
        color: rsiLineColor,
        lineWidth: 1.8,
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
        priceFormat: { type: "custom", formatter: (v) => String(Math.round(v)) },
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      });
      rsiSeries.setData(rsiData);

      if (typeof rsiSeries.createPriceLine === "function") {
        rsiSeries.createPriceLine({
          price: 70,
          color: "rgba(220, 38, 38, 0.72)",
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: "",
        });
        rsiSeries.createPriceLine({
          price: 50,
          color: dark ? "rgba(148, 163, 184, 0.35)" : "rgba(107, 118, 132, 0.35)",
          lineWidth: 1,
          lineStyle: 3,
          axisLabelVisible: false,
          title: "",
        });
        rsiSeries.createPriceLine({
          price: 30,
          color: "rgba(5, 150, 105, 0.72)",
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: "",
        });
      }

      rsiChart.timeScale().fitContent();
      if (sliced.length > 2) {
        rsiChart.timeScale().setVisibleLogicalRange({ from: 0, to: sliced.length - 1 });
      }
    }

    let isSyncingRange = false;
    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      redrawOverlay();
      if (isSyncingRange || !range || !rsiChart) return;
      isSyncingRange = true;
      try {
        rsiChart.timeScale().setVisibleLogicalRange(range);
      } catch (_) {}
      isSyncingRange = false;
    });

    if (rsiChart) {
      rsiChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (isSyncingRange || !range) return;
        isSyncingRange = true;
        try {
          chart.timeScale().setVisibleLogicalRange(range);
          redrawOverlay();
        } catch (_) {}
        isSyncingRange = false;
      });
    }

    if (typeof ResizeObserver !== "undefined") {
      activeTvResizeObserver = new ResizeObserver(() => {
        const nextW = canvasEl.clientWidth;
        if (activeTvChart && nextW > 50) {
          activeTvChart.applyOptions({ width: nextW });
          if (activeTvRsiChart) activeTvRsiChart.applyOptions({ width: nextW });
          redrawOverlay();
        }
      });
      activeTvResizeObserver.observe(canvasEl);
    }

    let isSyncingCrosshair = false;
    chart.subscribeCrosshairMove((param) => {
      if (tvPrefs.tool !== "crosshair") return;
      if (!param || !param.time) {
        updateHudForBar(last, true);
        if (rsiChart && !isSyncingCrosshair && typeof rsiChart.clearCrosshairPosition === "function") {
          isSyncingCrosshair = true;
          try { rsiChart.clearCrosshairPosition(); } catch (_) {}
          isSyncingCrosshair = false;
        }
        return;
      }
      const key = timeKeyOf(param.time);
      const bar = barByTime[key];
      if (bar) updateHudForBar(bar, false);
      if (rsiChart && rsiSeries && !isSyncingCrosshair && typeof rsiChart.setCrosshairPosition === "function") {
        isSyncingCrosshair = true;
        try {
          const rVal = rsiMap[key];
          if (rVal !== undefined) rsiChart.setCrosshairPosition(rVal, param.time, rsiSeries);
          else if (typeof rsiChart.clearCrosshairPosition === "function") rsiChart.clearCrosshairPosition();
        } catch (_) {}
        isSyncingCrosshair = false;
      }
    });

    if (rsiChart) {
      rsiChart.subscribeCrosshairMove((param) => {
        if (tvPrefs.tool !== "crosshair") return;
        if (!param || !param.time) {
          updateHudForBar(last, true);
          if (!isSyncingCrosshair && typeof chart.clearCrosshairPosition === "function") {
            isSyncingCrosshair = true;
            try { chart.clearCrosshairPosition(); } catch (_) {}
            isSyncingCrosshair = false;
          }
          return;
        }
        const key = timeKeyOf(param.time);
        const bar = barByTime[key];
        if (bar) {
          updateHudForBar(bar, false);
          if (mainSeries && !isSyncingCrosshair && typeof chart.setCrosshairPosition === "function") {
            isSyncingCrosshair = true;
            try {
              const targetVal = tvPrefs.type === "drawdown" ? (ddByTime[key] ?? 0) : bar.c;
              chart.setCrosshairPosition(targetVal, param.time, mainSeries);
            } catch (_) {}
            isSyncingCrosshair = false;
          }
        }
      });
    }

    if (captureEl) {
      let interaction = null;
      const findHitHandle = (clientX, clientY) => {
        const rect = canvasEl.getBoundingClientRect();
        const lx = clientX - rect.left;
        const ly = clientY - rect.top;
        const hitRadius = 22;
        for (let i = drawings.length - 1; i >= 0; i--) {
          const d = drawings[i];
          if (d.kind === "hline") {
            const y = mainSeries.priceToCoordinate(d.p1.price);
            if (y !== null && Math.abs(ly - y) <= 18) return { drawing: d, handleKey: "p1" };
          } else if (d.kind === "vline") {
            const x = chart.timeScale().timeToCoordinate(d.p1.time);
            if (x !== null && Math.abs(lx - x) <= 18) return { drawing: d, handleKey: "p1" };
          } else {
            const a = toXY(d.p1);
            const b = toXY(d.p2);
            if (b.x !== null && b.y !== null && Math.hypot(lx - b.x, ly - b.y) <= hitRadius) {
              return { drawing: d, handleKey: "p2" };
            }
            if (a.x !== null && a.y !== null && Math.hypot(lx - a.x, ly - a.y) <= hitRadius) {
              return { drawing: d, handleKey: "p1" };
            }
          }
        }
        return null;
      };

      const onDown = (clientX, clientY, ev) => {
        if (tvPrefs.tool === "crosshair") return;
        if (ev && ev.cancelable) ev.preventDefault();
        if (!pendingStart) {
          const hit = findHitHandle(clientX, clientY);
          if (hit) {
            selectedId = hit.drawing.id;
            interaction = { mode: "handle", drawing: hit.drawing, handleKey: hit.handleKey, startClientX: clientX, startClientY: clientY, moved: false };
            const pt = resolveChartPoint(clientX, clientY, hit.drawing.kind !== "hline");
            activeGuidePt = pt;
            updateHudForBar(pt.bar, false);
            redrawOverlay();
            return;
          }
        }
        const pt = resolveChartPoint(clientX, clientY, tvPrefs.tool !== "hline");
        updateHudForBar(pt.bar, false);
        activeGuidePt = pt;
        if (tvPrefs.tool === "hline" || tvPrefs.tool === "vline") {
          const d = { id: "d_" + Date.now(), kind: tvPrefs.tool, p1: pt, p2: pt };
          drawings.push(d);
          selectedId = d.id;
          interaction = { mode: "handle", drawing: d, handleKey: "p1", startClientX: clientX, startClientY: clientY, moved: false };
          setBanner(formatDrawingBanner(d), true);
          redrawOverlay();
          return;
        }
        if (pendingStart) {
          const d = { id: "d_" + Date.now(), kind: tvPrefs.tool, p1: pendingStart, p2: pt };
          drawings.push(d);
          selectedId = d.id;
          pendingStart = null;
          interaction = { mode: "handle", drawing: d, handleKey: "p2", startClientX: clientX, startClientY: clientY, moved: true };
          setBanner(formatDrawingBanner(d), true);
          redrawOverlay();
          return;
        }
        interaction = { mode: "new", startPt: pt, drawing: null, startClientX: clientX, startClientY: clientY, moved: false };
        pendingStart = pt;
        setBanner(`시작점 <strong>${pt.time} (${fmtPricePair(pt.price).primary})</strong> → 드래그하거나 끝점을 탭하세요`, true);
        redrawOverlay();
      };

      const onMove = (clientX, clientY, ev) => {
        if (!interaction) return;
        if (ev && ev.cancelable) ev.preventDefault();
        const dist = Math.hypot(clientX - interaction.startClientX, clientY - interaction.startClientY);
        const pt = resolveChartPoint(clientX, clientY, (interaction.drawing?.kind || tvPrefs.tool) !== "hline");
        updateHudForBar(pt.bar, false);
        activeGuidePt = pt;
        if (interaction.mode === "handle") {
          interaction.moved = true;
          if (interaction.drawing.kind === "hline" || interaction.drawing.kind === "vline") {
            interaction.drawing.p1 = pt;
            interaction.drawing.p2 = pt;
          } else {
            interaction.drawing[interaction.handleKey] = pt;
          }
          setBanner(formatDrawingBanner(interaction.drawing), true);
          redrawOverlay();
          return;
        }
        if (dist > 8) {
          interaction.moved = true;
          if (!interaction.drawing) {
            const d = { id: "d_" + Date.now(), kind: tvPrefs.tool, p1: interaction.startPt, p2: pt };
            drawings.push(d);
            selectedId = d.id;
            interaction.drawing = d;
            pendingStart = null;
          } else {
            interaction.drawing.p2 = pt;
          }
          setBanner(formatDrawingBanner(interaction.drawing), true);
          redrawOverlay();
        }
      };

      const onUp = () => {
        if (!interaction) return;
        activeGuidePt = null;
        if (interaction.mode === "new" && !interaction.moved) {
          redrawOverlay();
        } else if (interaction.drawing) {
          setBanner(formatDrawingBanner(interaction.drawing), true);
          redrawOverlay();
        }
        interaction = null;
      };

      let touchActive = false;
      captureEl.ontouchstart = (ev) => {
        if (!ev.touches || ev.touches.length !== 1) return;
        touchActive = true;
        onDown(ev.touches[0].clientX, ev.touches[0].clientY, ev);
      };
      captureEl.ontouchmove = (ev) => {
        if (!ev.touches || ev.touches.length !== 1) return;
        onMove(ev.touches[0].clientX, ev.touches[0].clientY, ev);
      };
      captureEl.ontouchend = () => {
        onUp();
        setTimeout(() => { touchActive = false; }, 350);
      };
      captureEl.ontouchcancel = () => {
        onUp();
        touchActive = false;
      };
      captureEl.onmousedown = (ev) => {
        if (touchActive || ev.button !== 0) return;
        onDown(ev.clientX, ev.clientY, ev);
      };
      captureEl.onmousemove = (ev) => {
        if (touchActive) return;
        onMove(ev.clientX, ev.clientY, ev);
      };
      captureEl.onmouseup = () => {
        if (touchActive) return;
        onUp();
      };
      captureEl.onmouseleave = () => {
        if (!touchActive && interaction) onUp();
      };
    }

    const updateRsiZoomStatus = () => {
      const el = document.getElementById("tvRsiZoomStatus");
      if (!el) return;
      const isRsiCustom = Math.abs(rsiYZoom - 1) >= 0.04;
      if (isRsiCustom) {
        el.textContent = `${rsiYZoom.toFixed(1)}x`;
        el.classList.add("active");
      } else {
        el.textContent = "0-100";
        el.classList.remove("active");
      }
    };

    const updateZoomStatus = () => {
      const el = document.getElementById("tvZoomStatus");
      if (!el) return;
      const lr = chart.timeScale().getVisibleLogicalRange();
      const totalSpan = Math.max(1, sliced.length - 1);
      const curSpan = lr ? Math.max(1, lr.to - lr.from) : totalSpan;
      const isXChanged = Math.abs(curSpan - totalSpan) / totalSpan > 0.08;
      const isYChanged = Math.abs(yZoom - 1) >= 0.04;
      const isRsiChanged = Math.abs(rsiYZoom - 1) >= 0.04;
      if (isYChanged && isXChanged) {
        el.textContent = `X·Y ${yZoom.toFixed(1)}x`;
        el.classList.add("active");
      } else if (isYChanged) {
        el.textContent = `Y ${yZoom.toFixed(1)}x`;
        el.classList.add("active");
      } else if (isXChanged) {
        const xMult = totalSpan / curSpan;
        el.textContent = xMult >= 1 ? `X ${xMult.toFixed(1)}x` : `X 축소`;
        el.classList.add("active");
      } else if (isRsiChanged) {
        el.textContent = `R ${rsiYZoom.toFixed(1)}x`;
        el.classList.add("active");
      } else {
        el.textContent = "자동";
        el.classList.remove("active");
      }
      updateRsiZoomStatus();
    };

    const applyYZoom = () => {
      const isCustom = Math.abs(yZoom - 1) >= 0.02;
      if (mainSeries) {
        mainSeries.applyOptions({
          autoscaleInfoProvider: isCustom
            ? (original) => {
                const res = typeof original === "function" ? original() : null;
                if (!res || !res.priceRange) return res;
                const minV = res.priceRange.minValue;
                const maxV = res.priceRange.maxValue;
                const mid = (minV + maxV) / 2;
                const baseHalf = Math.max((maxV - minV) / 2, Math.abs(mid) * 0.005, 1e-6);
                const half = baseHalf / yZoom;
                return {
                  ...res,
                  priceRange: { minValue: mid - half, maxValue: mid + half },
                };
              }
            : undefined,
        });
      }
      maLines.forEach((line) => {
        line.applyOptions({
          autoscaleInfoProvider: isCustom ? () => null : undefined,
        });
      });
      chart.priceScale("right").applyOptions({ autoScale: true });
      // Trigger immediate price-scale repaint in v4.2.3 by re-applying logical range
      const lr = chart.timeScale().getVisibleLogicalRange();
      if (lr) {
        try {
          chart.timeScale().setVisibleLogicalRange({ from: lr.from, to: lr.to });
        } catch (_) {}
      }
      updateZoomStatus();
      redrawOverlay();
    };

    const applyRsiYZoom = () => {
      if (!rsiChart || !rsiSeries) {
        updateZoomStatus();
        return;
      }
      const isCustom = Math.abs(rsiYZoom - 1) >= 0.02;
      rsiSeries.applyOptions({
        autoscaleInfoProvider: isCustom
          ? (original) => {
              const res = typeof original === "function" ? original() : null;
              let center = 50;
              if (res && res.priceRange && rsiYZoom > 1) {
                const visMid = (res.priceRange.minValue + res.priceRange.maxValue) / 2;
                if (Number.isFinite(visMid)) {
                  center = Math.max(15, Math.min(85, visMid));
                }
              }
              const half = 50 / rsiYZoom;
              let minValue = center - half;
              let maxValue = center + half;
              if (rsiYZoom > 1) {
                if (minValue < 0) {
                  maxValue = Math.min(100, maxValue - minValue);
                  minValue = 0;
                }
                if (maxValue > 100) {
                  minValue = Math.max(0, minValue - (maxValue - 100));
                  maxValue = 100;
                }
              }
              return { priceRange: { minValue, maxValue } };
            }
          : () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      });
      rsiChart.priceScale("right").applyOptions({ autoScale: true });
      const lr = rsiChart.timeScale().getVisibleLogicalRange();
      if (lr) {
        try {
          rsiChart.timeScale().setVisibleLogicalRange({ from: lr.from, to: lr.to });
        } catch (_) {}
      }
      updateZoomStatus();
    };

    const zoomX = (factor) => {
      const lr = chart.timeScale().getVisibleLogicalRange();
      if (!lr) return;
      const curSpan = Math.max(4, lr.to - lr.from);
      const minSpan = Math.min(8, Math.max(3, sliced.length - 1));
      const maxSpan = Math.max(sliced.length + 6, 12);
      const nextSpan = Math.max(minSpan, Math.min(maxSpan, curSpan * factor));
      const anchoredRight = lr.to >= sliced.length - 3;
      let nextTo = anchoredRight ? lr.to : (lr.from + lr.to) / 2 + nextSpan / 2;
      let nextFrom = nextTo - nextSpan;
      if (nextTo > sliced.length + 3) {
        nextTo = sliced.length + 3;
        nextFrom = nextTo - nextSpan;
      }
      if (nextFrom < -3) {
        nextFrom = -3;
        nextTo = Math.min(sliced.length + 3, nextFrom + nextSpan);
      }
      const nextRange = { from: nextFrom, to: nextTo };
      chart.timeScale().setVisibleLogicalRange(nextRange);
      if (rsiChart) {
        try {
          rsiChart.timeScale().setVisibleLogicalRange(nextRange);
        } catch (_) {}
      }
      updateZoomStatus();
      redrawOverlay();
    };

    const zoomY = (factor) => {
      yZoom = Math.max(0.35, Math.min(6.0, Number((yZoom * factor).toFixed(2))));
      if (Math.abs(yZoom - 1) < 0.05) yZoom = 1;
      applyYZoom();
    };

    const zoomRsiY = (factor) => {
      rsiYZoom = Math.max(0.5, Math.min(4.0, Number((rsiYZoom * factor).toFixed(2))));
      if (Math.abs(rsiYZoom - 1) < 0.05) rsiYZoom = 1;
      applyRsiYZoom();
    };

    const resetRsiY = () => {
      rsiYZoom = 1;
      applyRsiYZoom();
    };

    const resetZoom = () => {
      yZoom = 1;
      rsiYZoom = 1;
      applyYZoom();
      applyRsiYZoom();
      chart.timeScale().fitContent();
      if (sliced.length > 2) {
        chart.timeScale().setVisibleLogicalRange({ from: 0, to: sliced.length - 1 });
      }
      if (rsiChart) {
        rsiChart.timeScale().fitContent();
        if (sliced.length > 2) {
          rsiChart.timeScale().setVisibleLogicalRange({ from: 0, to: sliced.length - 1 });
        }
      }
      updateZoomStatus();
      redrawOverlay();
    };

    zoomActions = { zoomX, zoomY, zoomRsiY, resetRsiY, resetZoom };
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => updateZoomStatus());

    const attachVerticalAxisDrag = (el, getZoom, setZoom, minZ, maxZ, checkCrosshair = true) => {
      if (!el) return;
      let axisDrag = null;
      let lastTapTs = 0;

      const startAxisDrag = (clientY, ev) => {
        if (checkCrosshair && tvPrefs.tool !== "crosshair") return;
        if (ev && ev.cancelable) ev.preventDefault();
        axisDrag = { startY: clientY, startZoom: getZoom(), moved: false };
      };
      const moveAxisDrag = (clientY, ev) => {
        if (!axisDrag) return;
        if (ev && ev.cancelable) ev.preventDefault();
        const dy = axisDrag.startY - clientY; // drag UP -> zoom IN
        if (Math.abs(dy) > 3) axisDrag.moved = true;
        const scale = Math.pow(1.012, dy);
        setZoom(Math.max(minZ, Math.min(maxZ, Number((axisDrag.startZoom * scale).toFixed(2)))));
      };
      const endAxisDrag = () => {
        if (!axisDrag) return;
        const wasTap = !axisDrag.moved;
        axisDrag = null;
        if (wasTap) {
          const now = Date.now();
          if (now - lastTapTs < 320) {
            setZoom(1);
            lastTapTs = 0;
          } else {
            lastTapTs = now;
          }
        }
      };

      el.ontouchstart = (ev) => {
        if (!ev.touches || ev.touches.length !== 1) return;
        startAxisDrag(ev.touches[0].clientY, ev);
      };
      el.ontouchmove = (ev) => {
        if (!ev.touches || ev.touches.length !== 1) return;
        moveAxisDrag(ev.touches[0].clientY, ev);
      };
      el.ontouchend = endAxisDrag;
      el.ontouchcancel = () => { axisDrag = null; };
      el.onmousedown = (ev) => {
        if (ev.button !== 0) return;
        startAxisDrag(ev.clientY, ev);
        const onWinMove = (me) => moveAxisDrag(me.clientY, me);
        const onWinUp = () => {
          endAxisDrag();
          window.removeEventListener("mousemove", onWinMove);
          window.removeEventListener("mouseup", onWinUp);
        };
        window.addEventListener("mousemove", onWinMove);
        window.addEventListener("mouseup", onWinUp);
      };
      el.ondblclick = () => setZoom(1);
    };

    attachVerticalAxisDrag(
      priceAxisDragEl,
      () => yZoom,
      (v) => {
        yZoom = v;
        applyYZoom();
      },
      0.35,
      6.0,
      true
    );

    const rsiAxisDragEl = document.getElementById("tvRsiAxisDrag");
    if (rsiAxisDragEl) {
      rsiAxisDragEl.style.display = showRsi ? "block" : "none";
      attachVerticalAxisDrag(
        rsiAxisDragEl,
        () => rsiYZoom,
        (v) => {
          rsiYZoom = v;
          applyRsiYZoom();
        },
        0.5,
        4.0,
        false
      );
    }

    if (Math.abs(yZoom - 1) >= 0.02) {
      applyYZoom();
    }
    if (Math.abs(rsiYZoom - 1) >= 0.02) {
      applyRsiYZoom();
    } else {
      updateZoomStatus();
    }

    redrawOverlay();
  };

  document.querySelectorAll("#tvTfBtns button").forEach((btn) => {
    btn.onclick = () => {
      tvPrefs.tf = btn.dataset.tf;
      if (tvPrefs.tf === "m" && (tvPrefs.range === "1M" || tvPrefs.range === "6M")) tvPrefs.range = "5Y";
      document.querySelectorAll("#tvTfBtns button").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll("#tvRangeBtns button").forEach((b) => b.classList.toggle("active", b.dataset.range === tvPrefs.range));
      yZoom = 1;
      rsiYZoom = 1;
      drawings = [];
      pendingStart = null;
      setBanner("", false);
      renderChartView();
    };
  });

  document.querySelectorAll("#tvRangeBtns button").forEach((btn) => {
    btn.onclick = () => {
      tvPrefs.range = btn.dataset.range;
      document.querySelectorAll("#tvRangeBtns button").forEach((b) => b.classList.toggle("active", b === btn));
      yZoom = 1;
      rsiYZoom = 1;
      drawings = [];
      pendingStart = null;
      renderChartView();
    };
  });

  const toolHints = {
    crosshair: "",
    hline: "수평선: 원하는 가격 위치를 터치·드래그하세요",
    prange: "가격 범위: 시작→끝 드래그 (또는 2번 탭)",
    drange: "기간 범위: 시작→끝 드래그 (또는 2번 탭)",
    vline: "수직선: 원하는 날짜를 터치·드래그하세요",
    box: "구간 측정 박스: 시작→끝 드래그 (또는 2번 탭)",
  };
  document.querySelectorAll("#tvDrawTools button").forEach((btn) => {
    btn.onclick = () => {
      tvPrefs.tool = btn.dataset.tool;
      pendingStart = null;
      activeGuidePt = null;
      document.querySelectorAll("#tvDrawTools button").forEach((b) => b.classList.toggle("active", b === btn));
      syncCaptureLayer();
      const hint = toolHints[tvPrefs.tool];
      setBanner(hint, !!hint);
      if (redrawRef) redrawRef();
    };
  });

  const clearBtn = document.getElementById("tvClearDrawBtn");
  if (clearBtn) {
    clearBtn.onclick = () => {
      drawings = [];
      selectedId = null;
      pendingStart = null;
      activeGuidePt = null;
      setBanner("", false);
      if (redrawRef) redrawRef();
      showToast("차트 표시선을 모두 지웠습니다");
    };
  }

  const zoomXInBtn = document.getElementById("tvZoomXIn");
  const zoomXOutBtn = document.getElementById("tvZoomXOut");
  const zoomYInBtn = document.getElementById("tvZoomYIn");
  const zoomYOutBtn = document.getElementById("tvZoomYOut");
  const zoomRsiInBtn = document.getElementById("tvZoomRsiIn");
  const zoomRsiOutBtn = document.getElementById("tvZoomRsiOut");
  const rsiZoomResetBtn = document.getElementById("tvRsiZoomStatus");
  const zoomResetBtn = document.getElementById("tvZoomReset");
  if (zoomXInBtn) zoomXInBtn.onclick = () => zoomActions.zoomX && zoomActions.zoomX(0.68);
  if (zoomXOutBtn) zoomXOutBtn.onclick = () => zoomActions.zoomX && zoomActions.zoomX(1.45);
  if (zoomYInBtn) zoomYInBtn.onclick = () => zoomActions.zoomY && zoomActions.zoomY(1.32);
  if (zoomYOutBtn) zoomYOutBtn.onclick = () => zoomActions.zoomY && zoomActions.zoomY(0.75);
  if (zoomRsiInBtn) zoomRsiInBtn.onclick = () => zoomActions.zoomRsiY && zoomActions.zoomRsiY(1.32);
  if (zoomRsiOutBtn) zoomRsiOutBtn.onclick = () => zoomActions.zoomRsiY && zoomActions.zoomRsiY(0.75);
  if (rsiZoomResetBtn) rsiZoomResetBtn.onclick = () => zoomActions.resetRsiY && zoomActions.resetRsiY();
  if (zoomResetBtn) zoomResetBtn.onclick = () => zoomActions.resetZoom && zoomActions.resetZoom();

  const btnCandle = document.getElementById("tvTypeCandle");
  const btnLine = document.getElementById("tvTypeLine");
  const btnDd = document.getElementById("tvTypeDrawdown");
  const syncTypeBtns = (t) => {
    tvPrefs.type = t;
    yZoom = 1;
    if (btnCandle) btnCandle.classList.toggle("active", t === "candle");
    if (btnLine) btnLine.classList.toggle("active", t === "line");
    if (btnDd) btnDd.classList.toggle("active", t === "drawdown");
    renderChartView();
  };
  if (btnCandle) btnCandle.onclick = () => syncTypeBtns("candle");
  if (btnLine) btnLine.onclick = () => syncTypeBtns("line");
  if (btnDd) btnDd.onclick = () => syncTypeBtns("drawdown");

  const bindMaBtn = (id, key, activeCls) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.onclick = () => {
      tvPrefs[key] = !tvPrefs[key];
      el.classList.toggle(activeCls, tvPrefs[key]);
      renderChartView();
    };
  };
  bindMaBtn("tvToggleMa1", "ma1On", "active-20");
  bindMaBtn("tvToggleMa2", "ma2On", "active-50");
  bindMaBtn("tvToggleMa3", "ma3On", "active-200");
  bindMaBtn("tvToggleRsi", "rsiOn", "active-rsi");

  const editMaBtn = document.getElementById("tvEditMaBtn");
  const maEditor = document.getElementById("tvMaEditor");
  const applyMaBtn = document.getElementById("tvApplyMaBtn");
  if (editMaBtn && maEditor && applyMaBtn) {
    editMaBtn.onclick = () => {
      maEditor.classList.toggle("show");
      editMaBtn.classList.toggle("active-50", maEditor.classList.contains("show"));
    };
    applyMaBtn.onclick = () => {
      const n1 = Math.max(2, Math.min(400, Math.round(Number(document.getElementById("tvMa1Input").value) || 20)));
      const n2 = Math.max(2, Math.min(400, Math.round(Number(document.getElementById("tvMa2Input").value) || 50)));
      const n3 = Math.max(2, Math.min(400, Math.round(Number(document.getElementById("tvMa3Input").value) || 200)));
      state.maPeriods = [n1, n2, n3];
      saveLocalState();
      if (onSyncSettings) onSyncSettings();
      maEditor.classList.remove("show");
      editMaBtn.classList.remove("active-50");
      renderChartView();
      showToast(`이동평균선 MA${n1} · MA${n2} · MA${n3} 적용`);
    };
  }

  const expandBtn = document.getElementById("tvExpandBtn");
  if (expandBtn) {
    expandBtn.onclick = () => {
      tvPrefs.expanded = !tvPrefs.expanded;
      expandBtn.classList.toggle("active", tvPrefs.expanded);
      expandBtn.textContent = tvPrefs.expanded ? "축소" : "확대";
      renderChartView();
    };
  }

  requestAnimationFrame(() => renderChartView());
}
