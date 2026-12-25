/* Nasdaq-100 DCA, Core ETFs, Portfolio & SCHD Dividend PWA */

const STORAGE_KEY = "n100_schd_state_v3";
const DEFAULT_WATCHLIST = ["NVDA", "MSFT", "AAPL", "GOOGL", "AMZN", "META", "AVGO", "COST"];
const DEFAULT_WEIGHTS = { quality: 35, fear: 20, price: 25, popularity: 20 };
const SCHD_TIERS = [10, 50, 100, 300, 500, 1000, 2000, 3000, 5000, 10000];

const SECTOR_KO = {
  Semiconductors: "반도체",
  Technology: "빅테크 · SW",
  "Communication Services": "커뮤니케이션",
  Healthcare: "헬스케어",
  "Consumer Discretionary": "임의소비재",
  "Consumer Staples": "필수소비재",
  Industrials: "산업재",
  Utilities: "유틸리티",
};

const state = {
  payload: null,
  watchlist: [...DEFAULT_WATCHLIST],
  weights: { ...DEFAULT_WEIGHTS },
  currency: "KRW",
  budgetKrw: 1000000,
  reserveKrw: 500000,
  filterSignal: "all",
  filterSector: "all",
  sortBy: "mcap",
  search: "",
  schdShares: 500,
  schdTaxMode: "after",
  fxRate: 1335.73,
  fxUserEdited: false,
  goalMonthlyManwon: 100,
  taxThresholdManwon: 2000,
  otherFinIncomeManwon: 0,
  simMonthlyAddManwon: 100,
  simDivGrowthPct: 10,
  simDrip: true,
  holdings: {},     // { TICKER: { qty: number, avgUsd: number } }
  customAssets: [], // [{ id, name, costKrw, valueKrw }]
  memos: {},        // { TICKER: string }
  trades: [],       // [{ date, ticker, side, qty, priceUsd }]
  zenMode: false,
  finnhubKey: "",
  finnhubAuto: true,
  liveQuotes: {},   // { TICKER: { price, pct, ts } }
  maPeriods: [20, 50, 200],
  compareA: "NVDA",
  compareB: "AVGO",
};

// ---------------------------------------------------------------------------
// Persistence & Formatting
// ---------------------------------------------------------------------------

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("n100_schd_state_v2");
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (Array.isArray(saved.watchlist) && saved.watchlist.length) state.watchlist = saved.watchlist;
    if (saved.weights) state.weights = { ...DEFAULT_WEIGHTS, ...saved.weights };
    if (saved.currency === "KRW" || saved.currency === "USD") state.currency = saved.currency;
    if (typeof saved.budgetKrw === "number") state.budgetKrw = saved.budgetKrw;
    if (typeof saved.reserveKrw === "number") state.reserveKrw = saved.reserveKrw;
    if (typeof saved.schdShares === "number") state.schdShares = saved.schdShares;
    if (saved.schdTaxMode === "before" || saved.schdTaxMode === "after") state.schdTaxMode = saved.schdTaxMode;
    if (typeof saved.fxRate === "number" && saved.fxRate > 0) {
      state.fxRate = saved.fxRate;
      state.fxUserEdited = !!saved.fxUserEdited;
    }
    if (typeof saved.goalMonthlyManwon === "number") state.goalMonthlyManwon = saved.goalMonthlyManwon;
    if (typeof saved.taxThresholdManwon === "number") state.taxThresholdManwon = saved.taxThresholdManwon;
    if (typeof saved.otherFinIncomeManwon === "number") state.otherFinIncomeManwon = saved.otherFinIncomeManwon;
    if (typeof saved.simMonthlyAddManwon === "number") state.simMonthlyAddManwon = saved.simMonthlyAddManwon;
    if (typeof saved.simDivGrowthPct === "number") state.simDivGrowthPct = saved.simDivGrowthPct;
    if (typeof saved.simDrip === "boolean") state.simDrip = saved.simDrip;
    if (saved.holdings && typeof saved.holdings === "object") state.holdings = saved.holdings;
    if (Array.isArray(saved.customAssets)) state.customAssets = saved.customAssets;
    if (saved.memos && typeof saved.memos === "object") state.memos = saved.memos;
    if (Array.isArray(saved.trades)) state.trades = saved.trades;
    if (typeof saved.zenMode === "boolean") state.zenMode = saved.zenMode;
    if (typeof saved.finnhubKey === "string") state.finnhubKey = saved.finnhubKey;
    if (typeof saved.finnhubAuto === "boolean") state.finnhubAuto = saved.finnhubAuto;
    if (Array.isArray(saved.maPeriods) && saved.maPeriods.length === 3) {
      state.maPeriods = saved.maPeriods.map((n, i) => {
        const v = Math.round(Number(n));
        return v >= 2 && v <= 400 ? v : [20, 50, 200][i];
      });
    }
  } catch (_) {}
}

function saveLocalState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      watchlist: state.watchlist,
      weights: state.weights,
      currency: state.currency,
      budgetKrw: state.budgetKrw,
      reserveKrw: state.reserveKrw,
      schdShares: state.schdShares,
      schdTaxMode: state.schdTaxMode,
      fxRate: state.fxRate,
      fxUserEdited: state.fxUserEdited,
      goalMonthlyManwon: state.goalMonthlyManwon,
      taxThresholdManwon: state.taxThresholdManwon,
      otherFinIncomeManwon: state.otherFinIncomeManwon,
      simMonthlyAddManwon: state.simMonthlyAddManwon,
      simDivGrowthPct: state.simDivGrowthPct,
      simDrip: state.simDrip,
      holdings: state.holdings,
      customAssets: state.customAssets,
      memos: state.memos,
      trades: state.trades,
      zenMode: state.zenMode,
      finnhubKey: state.finnhubKey,
      finnhubAuto: state.finnhubAuto,
      maPeriods: state.maPeriods,
    }));
  } catch (_) {}
}

const getFx = () => (state.fxRate > 0 ? state.fxRate : 1350);
const fmtUsd = (n, d = 2) =>
  "$" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtKrw = (n) => "₩" + Math.round(Number(n || 0)).toLocaleString("ko-KR");

function fmtKrwCompact(n) {
  const v = Math.round(Number(n || 0));
  if (Math.abs(v) >= 100000000) return (v / 100000000).toFixed(2) + "억";
  if (Math.abs(v) >= 10000) return Math.round(v / 10000).toLocaleString("ko-KR") + "만";
  return v.toLocaleString("ko-KR") + "원";
}

function fmtPricePair(usdPrice) {
  const krw = usdPrice * getFx();
  return state.currency === "KRW"
    ? { primary: fmtKrw(krw), secondary: fmtUsd(usdPrice, 2) }
    : { primary: fmtUsd(usdPrice, 2), secondary: fmtKrw(krw) };
}

function fmtAmountPairFromKrw(krwAmount) {
  const usd = krwAmount / getFx();
  return state.currency === "KRW"
    ? { primary: fmtKrw(krwAmount), secondary: fmtUsd(usd, 0) }
    : { primary: fmtUsd(usd, 0), secondary: fmtKrw(krwAmount) };
}

function signalMeta(mult) {
  if (mult >= 2.0) return { short: "강력 매수", full: "강력 매수", emoji: "", cls: "badge-20" };
  if (mult >= 1.5) return { short: "매수 추천", full: "매수 추천", emoji: "", cls: "badge-15" };
  if (mult >= 1.0) return { short: "보통", full: "보통", emoji: "", cls: "badge-10" };
  if (mult >= 0.5) return { short: "관망", full: "관망", emoji: "", cls: "badge-05" };
  return { short: "매수 보류", full: "매수 보류", emoji: "", cls: "badge-00" };
}

function renderTvSpeedometer(score0to100, caption) {
  const s = Math.max(0, Math.min(100, Number(score0to100) || 50));
  const angleDeg = -90 + (s / 100) * 180;
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const cx = 110, cy = 96, r = 68;
  const nx = (cx + Math.cos(rad) * (r - 10)).toFixed(1);
  const ny = (cy + Math.sin(rad) * (r - 10)).toFixed(1);
  const color = s >= 70 ? "#089981" : s >= 45 ? "#d1d4dc" : "#f23645";
  return `
    <svg viewBox="0 0 220 118" width="210" height="112" style="display:block;">
      <path d="M 32 96 A 78 78 0 0 1 64 33" fill="none" stroke="#f23645" stroke-width="8" stroke-linecap="butt"/>
      <path d="M 67 31 A 78 78 0 0 1 97 19" fill="none" stroke="#ff9800" stroke-width="8"/>
      <path d="M 101 19 A 78 78 0 0 1 119 19" fill="none" stroke="#787b86" stroke-width="8"/>
      <path d="M 123 19 A 78 78 0 0 1 153 31" fill="none" stroke="#26a69a" stroke-width="8"/>
      <path d="M 156 33 A 78 78 0 0 1 188 96" fill="none" stroke="#089981" stroke-width="8"/>
      <line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" stroke="#f0f3fa" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="${cx}" cy="${cy}" r="5" fill="#f0f3fa"/>
      <text x="110" y="76" text-anchor="middle" fill="${color}" font-size="18" font-weight="800">${Math.round(s)}</text>
      <text x="110" y="114" text-anchor="middle" fill="#787b86" font-size="10" font-weight="600">${caption}</text>
      <text x="18" y="108" text-anchor="middle" fill="#787b86" font-size="9">탐욕</text>
      <text x="202" y="108" text-anchor="middle" fill="#787b86" font-size="9">공포</text>
    </svg>
  `;
}

function renderMiniSparkline(points) {
  if (!points || points.length < 2) return `<div class="row-spark"></div>`;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const w = 52, h = 24;
  const coords = points.map((v, i) => {
    const x = ((i / (points.length - 1)) * w).toFixed(1);
    const y = (h - 2 - ((v - min) / span) * (h - 4)).toFixed(1);
    return `${x},${y}`;
  });
  const isUp = points[points.length - 1] >= points[0];
  const stroke = isUp ? "#089981" : "#f23645";
  return `<svg class="row-spark" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${stroke}" stroke-width="1.5" points="${coords.join(" ")}"/></svg>`;
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 2200);
}

// Smooth iOS Bottom Sheet Open / Close + Finger-Following Swipe-Down Dismiss
function openModalSheet(modalEl) {
  if (!modalEl) return;
  const sheet = modalEl.querySelector(".modal-sheet");
  if (sheet) {
    sheet.scrollTop = 0;
    sheet.style.transform = "";
    sheet.classList.remove("dragging");
  }
  modalEl.style.opacity = "";
  modalEl.classList.remove("dragging");
  modalEl.classList.add("open");
  document.body.style.overflow = "hidden";
}

function closeModalSheet(modalEl, afterClose) {
  if (!modalEl) return;
  const sheet = modalEl.querySelector(".modal-sheet");
  if (sheet) {
    sheet.classList.remove("dragging");
    sheet.style.transform = "";
  }
  modalEl.classList.remove("dragging");
  modalEl.style.opacity = "";
  modalEl.classList.remove("open");
  document.body.style.overflow = "";
  if (afterClose) setTimeout(afterClose, 260);
}

function attachSheetSwipeDismiss(modalEl, onClose) {
  if (!modalEl) return;
  const sheet = modalEl.querySelector(".modal-sheet");
  if (!sheet) return;

  let startY = 0;
  let startX = 0;
  let startTime = 0;
  let dy = 0;
  let tracking = false;
  let activeDrag = false;
  let fromHandle = false;

  sheet.addEventListener(
    "touchstart",
    (e) => {
      if (!modalEl.classList.contains("open") || !e.touches || e.touches.length !== 1) return;
      // Never hijack touch inside the TradingView chart canvas or range sliders
      if (e.target.closest("#tvCanvas, .tv-canvas-stage, input[type='range']")) {
        tracking = false;
        return;
      }
      fromHandle = !!e.target.closest(".sheet-drag-zone");
      // Allow drag from the sticky top handle anytime, OR from sheet body when scrolled to top
      if (!fromHandle && sheet.scrollTop > 2) {
        tracking = false;
        return;
      }
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      startTime = Date.now();
      dy = 0;
      tracking = true;
      activeDrag = false;
    },
    { passive: true }
  );

  sheet.addEventListener(
    "touchmove",
    (e) => {
      if (!tracking || !e.touches || e.touches.length !== 1) return;
      const curY = e.touches[0].clientY;
      const curX = e.touches[0].clientX;
      const deltaY = curY - startY;
      const deltaX = Math.abs(curX - startX);

      if (!activeDrag) {
        // Cancel if scrolling up or horizontal gesture
        if (deltaY < 8 || (!fromHandle && deltaX > deltaY)) {
          if (deltaY < -6 || deltaX > 14) tracking = false;
          return;
        }
        activeDrag = true;
        sheet.classList.add("dragging");
        modalEl.classList.add("dragging");
      }

      dy = Math.max(0, deltaY);
      if (dy > 0) {
        if (e.cancelable) e.preventDefault();
        sheet.style.transform = `translateY(${dy}px)`;
        const fade = Math.max(0.15, 1 - dy / 420);
        modalEl.style.opacity = String(fade);
      }
    },
    { passive: false }
  );

  const finishDrag = () => {
    if (!tracking) return;
    tracking = false;
    if (!activeDrag) return;
    activeDrag = false;

    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = dy / elapsed; // px/ms
    sheet.classList.remove("dragging");
    modalEl.classList.remove("dragging");

    if (dy > 95 || (velocity > 0.5 && dy > 36)) {
      // Smoothly glide down off-screen and close
      onClose();
    } else {
      // Spring smoothly back to open position
      sheet.style.transform = "";
      modalEl.style.opacity = "";
    }
    dy = 0;
  };

  sheet.addEventListener("touchend", finishDrag, { passive: true });
  sheet.addEventListener("touchcancel", finishDrag, { passive: true });
}

function switchTab(tab) {
  const titles = {
    home: "오늘의 시장 & 매수",
    explore: "나스닥 100 랭킹",
    dividend: "배당 계산 · 캘린더",
    assets: "내 자산 · 손익",
  };
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tab}`));
  document.getElementById("headerTitle").textContent = titles[tab] || "";
  window.scrollTo({ top: 0, behavior: "instant" });
}

function renderSvgSparkline(points, width = 320, height = 90) {
  if (!points || points.length < 2) return "";
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const padY = 8;
  const coords = points.map((v, i) => {
    const x = (i / (points.length - 1)) * width;
    const y = height - padY - ((v - min) / span) * (height - padY * 2);
    return [x.toFixed(1), y.toFixed(1)];
  });
  const pathD = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c[0]},${c[1]}`).join(" ");
  const areaD = `${pathD} L${width},${height} L0,${height} Z`;
  const isUp = points[points.length - 1] >= points[0];
  const stroke = isUp ? "#22c55e" : "#ef4444";
  const fill = isUp ? "rgba(34,197,94,0.14)" : "rgba(239,68,68,0.14)";
  return `
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" style="display:block;">
      <path d="${areaD}" fill="${fill}"/>
      <path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${coords[coords.length - 1][0]}" cy="${coords[coords.length - 1][1]}" r="3.5" fill="${stroke}"/>
    </svg>
  `;
}

// ---------------------------------------------------------------------------
// TradingView Lightweight Charts Controller (일/주/달 + Custom MA + Precision Touch Tools)
// ---------------------------------------------------------------------------

const chartCache = {};
let activeTvChart = null;
let activeTvResizeObserver = null;
const tvPrefs = {
  tf: "d",           // d (일) | w (주) | m (달)
  range: "6M",       // 1M | 3M | 6M | 1Y | ALL
  type: "candle",    // candle | line
  ma1On: true,
  ma2On: true,
  ma3On: true,
  expanded: false,
  tool: "crosshair", // crosshair | hline | prange | drange | vline | box
};

function destroyActiveChart() {
  if (activeTvResizeObserver) {
    try { activeTvResizeObserver.disconnect(); } catch (_) {}
    activeTvResizeObserver = null;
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

function tvChartShellHtml(earningsDate) {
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
          <div class="price-sub" id="tvLiveSub" style="margin-top:2px;">${earningsDate ? "실적: " + earningsDate : "드래그로 일자 조회"}</div>
        </div>
      </div>

      <div class="tv-ma-readout" id="tvMaReadout"></div>

      <!-- Timeframe (일 / 주 / 달) + Chart Type -->
      <div class="tv-toolbar">
        <div class="tv-btn-group" id="tvTfBtns">
          <button class="tv-btn ${tvPrefs.tf === "d" ? "active" : ""}" data-tf="d" type="button">일</button>
          <button class="tv-btn ${tvPrefs.tf === "w" ? "active" : ""}" data-tf="w" type="button">주</button>
          <button class="tv-btn ${tvPrefs.tf === "m" ? "active" : ""}" data-tf="m" type="button">달</button>
        </div>
        <div class="tv-btn-group">
          <button class="tv-btn ${tvPrefs.type === "candle" ? "active" : ""}" id="tvTypeCandle" type="button">캔들</button>
          <button class="tv-btn ${tvPrefs.type === "line" ? "active" : ""}" id="tvTypeLine" type="button">라인</button>
          <button class="tv-btn ${tvPrefs.expanded ? "active" : ""}" id="tvExpandBtn" type="button">${tvPrefs.expanded ? "축소" : "확대"}</button>
        </div>
      </div>

      <!-- Range + Customizable Moving Averages -->
      <div class="tv-toolbar">
        <div class="tv-btn-group" id="tvRangeBtns">
          <button class="tv-btn ${tvPrefs.range === "1M" ? "active" : ""}" data-range="1M" type="button">1M</button>
          <button class="tv-btn ${tvPrefs.range === "3M" ? "active" : ""}" data-range="3M" type="button">3M</button>
          <button class="tv-btn ${tvPrefs.range === "6M" ? "active" : ""}" data-range="6M" type="button">6M</button>
          <button class="tv-btn ${tvPrefs.range === "1Y" ? "active" : ""}" data-range="1Y" type="button">1Y</button>
          <button class="tv-btn ${tvPrefs.range === "ALL" ? "active" : ""}" data-range="ALL" type="button">전체</button>
        </div>
        <div class="tv-btn-group">
          <button class="tv-ma-chip ${tvPrefs.ma1On ? "active-20" : ""}" id="tvToggleMa1" type="button">MA${p1}</button>
          <button class="tv-ma-chip ${tvPrefs.ma2On ? "active-50" : ""}" id="tvToggleMa2" type="button">MA${p2}</button>
          <button class="tv-ma-chip ${tvPrefs.ma3On ? "active-200" : ""}" id="tvToggleMa3" type="button">MA${p3}</button>
          <button class="tv-ma-chip" id="tvEditMaBtn" type="button" title="이평선 기간 수정">편집</button>
        </div>
      </div>

      <!-- Inline MA Period Editor -->
      <div id="tvMaEditor" class="tv-ma-editor">
        <div>
          <label style="color:#f7931a;">MA1</label>
          <input id="tvMa1Input" type="number" min="2" max="400" value="${p1}" />
        </div>
        <div>
          <label style="color:#6ea0ff;">MA2</label>
          <input id="tvMa2Input" type="number" min="2" max="400" value="${p2}" />
        </div>
        <div>
          <label style="color:#ce93d8;">MA3</label>
          <input id="tvMa3Input" type="number" min="2" max="400" value="${p3}" />
        </div>
        <button id="tvApplyMaBtn" class="tv-confirm-btn" style="height:28px;" type="button">적용</button>
      </div>

      <!-- TradingView Floating Drawing & Measurement Toolbar -->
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
            <svg viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="1"/><circle cx="5" cy="5" r="2" fill="#131722"/><circle cx="19" cy="5" r="2" fill="#131722"/><circle cx="5" cy="19" r="2" fill="#131722"/><circle cx="19" cy="19" r="2" fill="#131722"/></svg>
          </button>
        </div>
        <div style="display:flex; align-items:center; gap:6px;">
          <span id="tvMaStatus" style="font-size:10px; color:var(--muted);"></span>
          <button class="tv-tool-clear" id="tvClearDrawBtn" type="button">지우기</button>
        </div>
      </div>

      <div id="tvMeasureBanner" class="tv-measure-banner">
        <span id="tvMeasureText">차트를 터치·드래그해서 측정하세요</span>
      </div>

      <div class="tv-canvas-stage">
        <div id="tvCanvas" class="tv-canvas ${tvPrefs.expanded ? "expanded" : ""}"></div>
        <svg id="tvOverlaySvg" class="tv-overlay-svg"></svg>
        <div id="tvDrawCapture" class="tv-draw-capture ${tvPrefs.tool !== "crosshair" ? "active" : ""}"></div>
      </div>
    </div>
  `;
}

async function fetchTickerChartData(ticker) {
  if (chartCache[ticker]) return chartCache[ticker];
  const res = await fetch(`./data/charts/${encodeURIComponent(ticker)}.json`);
  if (!res.ok) throw new Error(`Chart HTTP ${res.status}`);
  const data = await res.json();
  chartCache[ticker] = {
    d: data.d || data.bars || [],
    w: data.w || [],
    m: data.m || [],
  };
  return chartCache[ticker];
}

function sliceBarsForTfAndRange(bars, tf, range) {
  if (range === "ALL") return bars;
  if (tf === "d") {
    const map = { "1M": 22, "3M": 65, "6M": 130, "1Y": 252 };
    return bars.slice(-(map[range] || 130));
  }
  if (tf === "w") {
    const map = { "1M": 8, "3M": 15, "6M": 26, "1Y": 52 };
    return bars.slice(-(map[range] || 104));
  }
  if (tf === "m") {
    const map = { "1M": 12, "3M": 24, "6M": 36, "1Y": 60 };
    return bars.slice(-(map[range] || 120));
  }
  return bars;
}

async function fetchFinnhubLivePrice(ticker) {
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

function applyLiveQuoteToPayload(ticker, live) {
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

let livePollTimer = null;

async function refreshLiveQuotesBatch(silent = true) {
  if (!state.finnhubKey || !state.finnhubKey.trim() || !state.payload) return 0;
  // Collect priority tickers: Core ETFs + Watchlist + Held Assets (capped at 25 to stay well within 60/min free tier)
  const set = new Set(["QQQ", "QQQM", "VOO", "SCHD", "SOXX"]);
  state.watchlist.forEach((t) => set.add(t));
  Object.keys(state.holdings || {}).forEach((t) => set.add(t));
  const list = Array.from(set).slice(0, 25);

  let okCount = 0;
  // Fetch in small parallel batches of 5
  for (let i = 0; i < list.length; i += 5) {
    const chunk = list.slice(i, i + 5);
    const res = await Promise.all(chunk.map((tk) => fetchFinnhubLivePrice(tk)));
    res.forEach((r) => { if (r) okCount++; });
  }

  if (okCount > 0) {
    const nowStr = new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    document.getElementById("lastUpdated").innerHTML =
      `<span class="live-dot"></span>LIVE ${nowStr} · ₩${Math.round(getFx()).toLocaleString()}/$`;
    renderAll();
    if (!silent) showToast(`실시간 시세 ${okCount}종목 업데이트 완료`);
  }
  return okCount;
}

function restartLivePolling() {
  if (livePollTimer) {
    clearInterval(livePollTimer);
    livePollTimer = null;
  }
  if (state.finnhubKey && state.finnhubKey.trim() && state.finnhubAuto) {
    livePollTimer = setInterval(() => {
      if (!document.hidden) refreshLiveQuotesBatch(true);
    }, 60000);
  }
}

async function mountTradingViewChart(ticker, fallbackPoints) {
  destroyActiveChart();
  const canvasEl = document.getElementById("tvCanvas");
  const overlaySvg = document.getElementById("tvOverlaySvg");
  const captureEl = document.getElementById("tvDrawCapture");
  if (!canvasEl) return;

  let tfBundle = null;
  try {
    tfBundle = await fetchTickerChartData(ticker);
  } catch (_) {
    tfBundle = null;
  }

  if (!tfBundle || !tfBundle.d.length || typeof window.LightweightCharts === "undefined") {
    canvasEl.style.height = "auto";
    canvasEl.innerHTML = renderSvgSparkline(fallbackPoints || [], 320, 110);
    const dl = document.getElementById("tvDateLabel");
    if (dl) dl.textContent = "간편 추이 차트 (오프라인)";
    return;
  }

  if (state.finnhubKey && state.finnhubKey.trim()) {
    fetchFinnhubLivePrice(ticker).then((live) => {
      if (!live) return;
      const subEl = document.getElementById("tvLiveSub");
      const cls = live.pct >= 0 ? "text-green" : "text-red";
      if (subEl) {
        subEl.innerHTML = `<span class="live-pill">LIVE</span> <span class="${cls}" style="font-weight:700;">${fmtPricePair(live.price).primary} (${live.pct >= 0 ? "+" : ""}${live.pct.toFixed(2)}%)</span>`;
      }
      const hdrPx = document.getElementById("detailHeaderPrice");
      if (hdrPx) hdrPx.textContent = fmtPricePair(live.price).primary;
      renderAll();
    });
  }

  const fx = getFx();
  let drawings = [];       // [{ id, kind, p1, p2 }]
  let selectedId = null;
  let pendingStart = null; // For 2-tap creation
  let activeGuidePt = null;
  let redrawRef = null;

  const setBanner = (msg, show = true) => {
    const b = document.getElementById("tvMeasureBanner");
    const t = document.getElementById("tvMeasureText");
    if (!b || !t) return;
    t.innerHTML = msg;
    b.classList.toggle("show", show);
  };

  const syncCaptureLayer = () => {
    if (captureEl) captureEl.classList.toggle("active", tvPrefs.tool !== "crosshair");
  };

  const formatDrawingBanner = (d) => {
    if (!d) return "";
    if (d.kind === "hline") {
      return `수평선: <strong>${fmtPricePair(d.p1.price).primary}</strong> (${fmtPricePair(d.p1.price).secondary}) · 동그란 점을 드래그해 미세 조정`;
    }
    if (d.kind === "vline") {
      return `수직선: <strong>${d.p1.time}</strong> (종가 ${fmtPricePair(d.p1.price).primary}) · 드래그해 이동 가능`;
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
    return `${p1.time} → ${p2.time} (${barDiff}봉·${dayDiff}일): <strong class="${cls}">${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%</strong> (${sign}${diffPair.primary} / ${sign}${diffPair.secondary})`;
  };

  const renderChartView = () => {
    destroyActiveChart();
    canvasEl.innerHTML = "";
    if (overlaySvg) overlaySvg.innerHTML = "";
    pendingStart = null;
    activeGuidePt = null;
    syncCaptureLayer();

    const rawBars = (tfBundle[tvPrefs.tf] && tfBundle[tvPrefs.tf].length) ? tfBundle[tvPrefs.tf] : tfBundle.d;
    const [p1p, p2p, p3p] = state.maPeriods;
    const ma1Map = computeSmaByTime(rawBars, p1p);
    const ma2Map = computeSmaByTime(rawBars, p2p);
    const ma3Map = computeSmaByTime(rawBars, p3p);

    const sliced = sliceBarsForTfAndRange(rawBars, tvPrefs.tf, tvPrefs.range);
    if (!sliced.length) return;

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

    const updateHudForBar = (b, isDefault = false) => {
      const dateEl = document.getElementById("tvDateLabel");
      const ohlcEl = document.getElementById("tvOhlcLabel");
      const maEl = document.getElementById("tvMaReadout");
      if (!dateEl || !ohlcEl || !maEl) return;

      const dayChgCls = b.p >= 0 ? "text-green" : "text-red";
      const dayChgStr = `${b.p >= 0 ? "+" : ""}${b.p.toFixed(2)}%`;
      const periodLabel = tvPrefs.tf === "m" ? b.t.slice(0, 7) : b.t;
      dateEl.innerHTML = `${periodLabel} [${tfNameMap[tvPrefs.tf]}] ${isDefault ? "최근" : ""} · <span class="${dayChgCls}">${dayChgStr}</span>`;
      ohlcEl.innerHTML =
        `종가 <strong>${fmtPricePair(b.c).primary}</strong> (${fmtPricePair(b.c).secondary}) · ` +
        `<span class="muted">시${b.o} 고${b.h} 저${b.l}</span>`;

      const maParts = [];
      if (tvPrefs.ma1On && ma1Map[b.t]) maParts.push(`<span style="color:#f7931a;">MA${p1p} ${fmtUsd(ma1Map[b.t], 1)}</span>`);
      if (tvPrefs.ma2On && ma2Map[b.t]) maParts.push(`<span style="color:#6ea0ff;">MA${p2p} ${fmtUsd(ma2Map[b.t], 1)}</span>`);
      if (tvPrefs.ma3On && ma3Map[b.t]) maParts.push(`<span style="color:#ce93d8;">MA${p3p} ${fmtUsd(ma3Map[b.t], 1)}</span>`);
      if (b.v) maParts.push(`<span class="muted">Vol ${(b.v / 1e6).toFixed(1)}M</span>`);
      maEl.innerHTML = maParts.join("");
    };

    const pctBadge = document.getElementById("tvRangePctBadge");
    if (pctBadge) {
      const sign = rangePct >= 0 ? "+" : "";
      const diffTxt =
        state.currency === "KRW"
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
    const chartW = Math.max(260, canvasEl.clientWidth || (window.innerWidth - 60));

    const chart = window.LightweightCharts.createChart(canvasEl, {
      width: chartW,
      height: chartH,
      layout: {
        background: { type: "solid", color: "#131722" },
        textColor: "#787b86",
        fontSize: 10,
      },
      grid: {
        vertLines: { color: "rgba(42, 46, 57, 0.5)" },
        horzLines: { color: "rgba(42, 46, 57, 0.5)" },
      },
      rightPriceScale: {
        borderColor: "#2a2e39",
        scaleMargins: { top: 0.08, bottom: 0.22 },
      },
      timeScale: {
        borderColor: "#2a2e39",
        timeVisible: false,
      },
      crosshair: {
        mode: window.LightweightCharts.CrosshairMode.Normal,
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { pinch: true, mouseWheel: true, axisPressedMouseMove: true },
    });
    activeTvChart = chart;

    let mainSeries = null;
    if (tvPrefs.type === "candle") {
      mainSeries = chart.addCandlestickSeries({
        upColor: "#089981",
        downColor: "#f23645",
        borderVisible: false,
        wickUpColor: "#089981",
        wickDownColor: "#f23645",
      });
      mainSeries.setData(sliced.map((b) => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c })));
    } else {
      const isUp = rangePct >= 0;
      mainSeries = chart.addAreaSeries({
        lineColor: isUp ? "#089981" : "#f23645",
        topColor: isUp ? "rgba(8,153,129,0.28)" : "rgba(242,54,69,0.28)",
        bottomColor: "rgba(19,23,34,0.0)",
        lineWidth: 2,
      });
      mainSeries.setData(sliced.map((b) => ({ time: b.t, value: b.c })));
    }

    const volSeries = chart.addHistogramSeries({
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volSeries.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    volSeries.setData(
      sliced.map((b) => ({
        time: b.t,
        value: b.v,
        color: b.c >= b.o ? "rgba(8,153,129,0.32)" : "rgba(242,54,69,0.32)",
      }))
    );

    const addMaSeries = (maMap, color, enabled) => {
      if (!enabled) return;
      const pts = sliced.filter((b) => maMap[b.t] !== undefined).map((b) => ({ time: b.t, value: maMap[b.t] }));
      if (!pts.length) return;
      const line = chart.addLineSeries({
        color,
        lineWidth: 1.5,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      line.setData(pts);
    };
    addMaSeries(ma1Map, "#f7931a", tvPrefs.ma1On);
    addMaSeries(ma2Map, "#2962ff", tvPrefs.ma2On);
    addMaSeries(ma3Map, "#ab47bc", tvPrefs.ma3On);

    chart.timeScale().fitContent();

    // --- Coordinate Conversion + TradingView Weak Magnet (OHLC Wick Snapping) ---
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

      // TradingView weak magnet: if within 11px of candle High/Low/Close/Open, snap crisply to wick/body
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

    // --- TradingView Authentic SVG Overlay Renderer ---
    const redrawOverlay = () => {
      if (!overlaySvg || !activeTvChart || !mainSeries) return;
      const w = canvasEl.clientWidth || chartW;
      const h = canvasEl.clientHeight || chartH;
      const plotW = Math.max(180, w - 54);
      const plotH = Math.max(120, h - 24);
      const els = [];

      // Subtle dashed aim crosshair while dragging a point or handle
      if (activeGuidePt) {
        const g = toXY(activeGuidePt);
        if (g.x !== null && g.y !== null) {
          els.push(`<line x1="${g.x}" y1="0" x2="${g.x}" y2="${plotH}" stroke="rgba(240,243,250,0.35)" stroke-width="1" stroke-dasharray="3 3"/>`);
          els.push(`<line x1="0" y1="${g.y}" x2="${plotW}" y2="${g.y}" stroke="rgba(240,243,250,0.35)" stroke-width="1" stroke-dasharray="3 3"/>`);
        }
      }

      const drawHandle = (x, y, highlight) => {
        els.push(`<circle cx="${x}" cy="${y}" r="${highlight ? 5.5 : 4.5}" fill="#131722" stroke="${highlight ? "#ffffff" : "#2962ff"}" stroke-width="2"/>`);
      };

      drawings.forEach((d) => {
        const isSel = d.id === selectedId || tvPrefs.tool !== "crosshair";

        if (d.kind === "hline") {
          const y = mainSeries.priceToCoordinate(d.p1.price);
          if (y === null || y < 0 || y > plotH) return;
          els.push(`<line x1="0" y1="${y}" x2="${plotW}" y2="${y}" stroke="#2962ff" stroke-width="1.6"/>`);
          // Right price axis pill
          els.push(`<rect x="${plotW + 1}" y="${y - 9}" width="52" height="18" rx="2" fill="#2962ff"/>`);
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
          els.push(`<line x1="${x}" y1="0" x2="${x}" y2="${plotH}" stroke="#2962ff" stroke-width="1.5" stroke-dasharray="4 3"/>`);
          const lx = Math.max(2, Math.min(plotW - 68, x - 34));
          els.push(`<rect x="${lx}" y="4" width="68" height="17" rx="3" fill="#2962ff"/>`);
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

        // Order chronologically for truthful % calculation (left -> right)
        const chronoStart = d.p1.idx <= d.p2.idx ? d.p1 : d.p2;
        const chronoEnd = d.p1.idx <= d.p2.idx ? d.p2 : d.p1;
        const diffUsd = chronoEnd.price - chronoStart.price;
        const pct = chronoStart.price > 0 ? (diffUsd / chronoStart.price) * 100 : 0;
        const isUp = pct >= 0;
        const mainColor = d.kind === "drange" ? "#2962ff" : (isUp ? "#089981" : "#f23645");
        const fillCol = d.kind === "drange"
          ? "rgba(41,98,255,0.16)"
          : (isUp ? "rgba(8,153,129,0.20)" : "rgba(242,54,69,0.20)");

        const rx = Math.min(a.x, b.x);
        const ry = Math.min(a.y, b.y);
        const rw = Math.max(2, Math.abs(b.x - a.x));
        const rh = Math.max(2, Math.abs(b.y - a.y));
        const cx = rx + rw / 2;
        const cy = ry + rh / 2;
        const barDiff = Math.abs((chronoEnd.idx ?? 0) - (chronoStart.idx ?? 0));
        const dayDiff = Math.round(Math.abs(new Date(chronoEnd.time) - new Date(chronoStart.time)) / 86400000);

        if (d.kind === "drange") {
          els.push(`<rect x="${rx}" y="0" width="${rw}" height="${plotH}" fill="${fillCol}" stroke="#2962ff" stroke-width="1"/>`);
          els.push(`<line x1="${rx}" y1="${cy}" x2="${rx + rw}" y2="${cy}" stroke="#2962ff" stroke-width="1.6"/>`);
          if (rw > 14) {
            const ax = rx + rw;
            els.push(`<polyline points="${ax - 6},${cy - 4} ${ax},${cy} ${ax - 6},${cy + 4}" fill="none" stroke="#2962ff" stroke-width="1.6"/>`);
          }
        } else {
          // TradingView Price Range & Box Range: translucent fill + top/bottom lines + center arrow
          els.push(`<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${fillCol}" stroke="${mainColor}" stroke-width="1.2"/>`);
          els.push(`<line x1="${cx}" y1="${a.y}" x2="${cx}" y2="${b.y}" stroke="${mainColor}" stroke-width="1.5"/>`);
          // Arrowhead pointing to p2 vertical direction
          if (rh > 14) {
            const tipY = b.y;
            const dir = b.y < a.y ? 1 : -1;
            els.push(`<polyline points="${cx - 4},${tipY + dir * 6} ${cx},${tipY} ${cx + 4},${tipY + dir * 6}" fill="none" stroke="${mainColor}" stroke-width="1.5"/>`);
          }
          if (d.kind === "box") {
            els.push(`<line x1="${a.x}" y1="${cy}" x2="${b.x}" y2="${cy}" stroke="${mainColor}" stroke-width="1" stroke-dasharray="3 2"/>`);
          }
        }

        // Draggable TradingView hollow handles (o)
        if (isSel) {
          drawHandle(a.x, a.y, d.id === selectedId);
          drawHandle(b.x, b.y, d.id === selectedId);
        }

        // Crisp 2-line TradingView tooltip pill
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

      // Pending 1st tap anchor (for 2-tap mode)
      if (pendingStart) {
        const p = toXY(pendingStart);
        if (p.x !== null && p.y !== null) {
          els.push(`<circle cx="${p.x}" cy="${p.y}" r="6" fill="#2962ff" stroke="#ffffff" stroke-width="2"/>`);
        }
      }

      overlaySvg.innerHTML = els.join("");
    };
    redrawRef = redrawOverlay;

    chart.timeScale().subscribeVisibleLogicalRangeChange(redrawOverlay);

    if (typeof ResizeObserver !== "undefined") {
      activeTvResizeObserver = new ResizeObserver(() => {
        if (activeTvChart && canvasEl.clientWidth > 50) {
          activeTvChart.applyOptions({ width: canvasEl.clientWidth });
          redrawOverlay();
        }
      });
      activeTvResizeObserver.observe(canvasEl);
    }

    const timeKeyOf = (t) =>
      typeof t === "string"
        ? t
        : `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;

    chart.subscribeCrosshairMove((param) => {
      if (tvPrefs.tool !== "crosshair") return;
      if (!param || !param.time) {
        updateHudForBar(last, true);
        return;
      }
      const bar = barByTime[timeKeyOf(param.time)];
      if (bar) updateHudForBar(bar, false);
    });

    // --- Dedicated Interactive Drawing & Measurement Touch/Pointer Controller ---
    // Supports: (1) 1-gesture Press & Drag, (2) 2-Tap, (3) Dragging endpoint handles (o) to fine-tune!
    if (captureEl) {
      let interaction = null; // { mode: 'handle'|'new', drawing, handleKey, startClientX, startClientY, moved }

      const findHitHandle = (clientX, clientY) => {
        const rect = canvasEl.getBoundingClientRect();
        const lx = clientX - rect.left;
        const ly = clientY - rect.top;
        const hitRadius = 22; // Generous iPhone thumb hit target!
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

        // 1) Check if user grabbed an existing handle (o) to fine-tune!
        if (!pendingStart) {
          const hit = findHitHandle(clientX, clientY);
          if (hit) {
            selectedId = hit.drawing.id;
            interaction = {
              mode: "handle",
              drawing: hit.drawing,
              handleKey: hit.handleKey,
              startClientX: clientX,
              startClientY: clientY,
              moved: false,
            };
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

        // 2) Single-point tools (hline / vline): drop immediately and allow instant drag-slide!
        if (tvPrefs.tool === "hline" || tvPrefs.tool === "vline") {
          const d = { id: "d_" + Date.now(), kind: tvPrefs.tool, p1: pt, p2: pt };
          drawings.push(d);
          selectedId = d.id;
          interaction = {
            mode: "handle",
            drawing: d,
            handleKey: "p1",
            startClientX: clientX,
            startClientY: clientY,
            moved: false,
          };
          setBanner(formatDrawingBanner(d), true);
          redrawOverlay();
          return;
        }

        // 3) 2-point tools (prange / drange / box):
        // If user already tapped a 1st point (2-tap mode), finish the box right here and allow drag-refining p2!
        if (pendingStart) {
          const d = { id: "d_" + Date.now(), kind: tvPrefs.tool, p1: pendingStart, p2: pt };
          drawings.push(d);
          selectedId = d.id;
          pendingStart = null;
          interaction = {
            mode: "handle",
            drawing: d,
            handleKey: "p2",
            startClientX: clientX,
            startClientY: clientY,
            moved: true,
          };
          setBanner(formatDrawingBanner(d), true);
          redrawOverlay();
          return;
        }

        // Otherwise start a fresh creation (supports BOTH 1-drag AND 2-tap!)
        interaction = {
          mode: "new",
          startPt: pt,
          drawing: null,
          startClientX: clientX,
          startClientY: clientY,
          moved: false,
        };
        pendingStart = pt;
        setBanner(`시작점 <strong>${pt.time} (${fmtPricePair(pt.price).primary})</strong> → 그대로 드래그하거나 끝점을 탭하세요`, true);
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

        // In 'new' mode: once user drags > 8px, promote seamlessly into live 1-gesture drag box!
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
          // Clean 1st tap -> keep pendingStart visible for 2nd tap!
          redrawOverlay();
        } else if (interaction.drawing) {
          setBanner(formatDrawingBanner(interaction.drawing), true);
          redrawOverlay();
        }
        interaction = null;
      };

      // Unified touch + mouse handlers (prevent duplicate mouse synthesis on touch devices)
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

    redrawOverlay();
  };

  // Wire Timeframe buttons (일 / 주 / 달)
  document.querySelectorAll("#tvTfBtns button").forEach((btn) => {
    btn.onclick = () => {
      tvPrefs.tf = btn.dataset.tf;
      if (tvPrefs.tf === "w" || tvPrefs.tf === "m") tvPrefs.range = "ALL";
      else if (tvPrefs.range === "ALL") tvPrefs.range = "6M";
      document.querySelectorAll("#tvTfBtns button").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll("#tvRangeBtns button").forEach((b) => b.classList.toggle("active", b.dataset.range === tvPrefs.range));
      drawings = [];
      pendingStart = null;
      setBanner("", false);
      renderChartView();
    };
  });

  // Wire Range buttons
  document.querySelectorAll("#tvRangeBtns button").forEach((btn) => {
    btn.onclick = () => {
      tvPrefs.range = btn.dataset.range;
      document.querySelectorAll("#tvRangeBtns button").forEach((b) => b.classList.toggle("active", b === btn));
      drawings = [];
      pendingStart = null;
      renderChartView();
    };
  });

  // Wire Drawing & Measurement Toolbar
  const toolHints = {
    crosshair: "",
    hline: "수평선: 원하는 가격 위치를 터치·드래그하세요",
    prange: "가격 범위: 시작→끝 한 번에 드래그 (또는 2번 탭) · 끝점(○) 드래그로 미세조정",
    drange: "기간 범위: 시작→끝 한 번에 드래그 (또는 2번 탭) · 끝점(○) 드래그로 미세조정",
    vline: "수직선: 원하는 날짜를 터치·드래그하세요",
    box: "구간 측정 박스: 시작→끝 한 번에 드래그 (또는 2번 탭) · 끝점(○) 드래그로 미세조정",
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

  const btnCandle = document.getElementById("tvTypeCandle");
  const btnLine = document.getElementById("tvTypeLine");
  if (btnCandle && btnLine) {
    btnCandle.onclick = () => {
      tvPrefs.type = "candle";
      btnCandle.classList.add("active");
      btnLine.classList.remove("active");
      renderChartView();
    };
    btnLine.onclick = () => {
      tvPrefs.type = "line";
      btnLine.classList.add("active");
      btnCandle.classList.remove("active");
      renderChartView();
    };
  }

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

  // Inline MA Period Editor on chart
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
      syncSettingsUI();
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

// ---------------------------------------------------------------------------
// Core Client-Side Scoring Engine
// ---------------------------------------------------------------------------

function evaluateStock(stock, w) {
  const sum = Math.max(1, w.quality + w.fear + w.price + w.popularity);
  const raw =
    stock.quality_100 * (w.quality / sum) +
    stock.fear_100 * (w.fear / sum) +
    stock.price_100 * (w.price / sum) +
    stock.popularity_100 * (w.popularity / sum);
  const totalScore = Math.round(raw * 10) / 10;

  const flags = stock.red_flags || [];
  let mult = 0.0;
  let capReason = null;

  if (flags.length >= 2) {
    mult = 0.0;
    capReason = `과락 경고 ${flags.length}건 발동`;
  } else {
    if (totalScore >= 80) mult = 2.0;
    else if (totalScore >= 65) mult = 1.5;
    else if (totalScore >= 45) mult = 1.0;
    else if (totalScore >= 30) mult = 0.5;
    else mult = 0.0;

    if (flags.length === 1 && mult > 0.5) {
      mult = 0.5;
      capReason = "경고 1건으로 관망 단계 제한";
    } else if (stock.quality_100 < 40 && mult > 0.5) {
      mult = 0.5;
      capReason = "펀더멘털 점수 미달(40점 미만)으로 관망 단계 제한";
    }
  }

  const meta = signalMeta(mult);
  return {
    ...stock,
    liveTotal: totalScore,
    liveMult: mult,
    liveShort: meta.short,
    liveFull: meta.full,
    liveEmoji: meta.emoji,
    liveBadgeCls: meta.cls,
    liveCapReason: capReason,
  };
}

function getEvaluatedStocks() {
  if (!state.payload || !state.payload.stocks) return [];
  return state.payload.stocks.map((s) => evaluateStock(s, state.weights));
}

function computeAllocationKrw(watchedStocks, budgetKrw, reserveKrw) {
  if (!watchedStocks.length || budgetKrw <= 0) {
    return { totalBuyKrw: 0, deltaKrw: budgetKrw, endReserveKrw: reserveKrw + budgetKrw, orders: [] };
  }
  const fx = getFx();
  const basePerKrw = budgetKrw / watchedStocks.length;
  const totalDesiredKrw = watchedStocks.reduce((acc, s) => acc + basePerKrw * s.liveMult, 0);
  const maxAvailKrw = budgetKrw + Math.max(0, reserveKrw);
  const scale = totalDesiredKrw > maxAvailKrw ? maxAvailKrw / totalDesiredKrw : 1.0;

  const orders = watchedStocks.map((s) => {
    const amountKrw = Math.round(basePerKrw * s.liveMult * scale);
    const amountUsd = amountKrw / fx;
    return {
      ticker: s.ticker,
      name: s.name,
      price: s.price,
      mult: s.liveMult,
      emoji: s.liveEmoji,
      short: s.liveShort,
      badgeCls: s.liveBadgeCls,
      amountKrw,
      amountUsd,
      shares: s.price > 0 ? amountUsd / s.price : 0,
    };
  });

  const totalBuyKrw = orders.reduce((a, o) => a + o.amountKrw, 0);
  const deltaKrw = budgetKrw - totalBuyKrw;
  const endReserveKrw = Math.max(0, reserveKrw + deltaKrw);
  return { totalBuyKrw, deltaKrw, endReserveKrw, orders };
}

// ---------------------------------------------------------------------------
// Home Renderers (Macro, Breadth, ETFs, Movers, Heatmap, Allocation, Watchlist)
// ---------------------------------------------------------------------------

function renderCurrencyUI() {
  document.getElementById("currencyToggleBtn").textContent =
    state.currency === "KRW" ? "KRW" : "USD";
  document.body.classList.toggle("zen-mode", !!state.zenMode);
  const zenBtn = document.getElementById("zenToggleBtn");
  if (zenBtn) {
    zenBtn.innerHTML = state.zenMode
      ? `<svg viewBox="0 0 24 24"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 5c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`
      : `<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
  }

  const fx = getFx();
  document.getElementById("allocFxLabel").textContent = `환율 ₩${Math.round(fx).toLocaleString()}/$`;
  document.getElementById("etfFxNote").textContent = `₩${Math.round(fx).toLocaleString()}/$ 적용`;

  const budgetEl = document.getElementById("budgetInput");
  const reserveEl = document.getElementById("reserveInput");
  if (state.currency === "KRW") {
    document.getElementById("budgetLabel").textContent = "1회 정기 예산 (₩ 원)";
    document.getElementById("reserveLabel").textContent = "보유 공포 총알 (₩ 원)";
    budgetEl.step = "50000";
    reserveEl.step = "50000";
    if (document.activeElement !== budgetEl) budgetEl.value = Math.round(state.budgetKrw);
    if (document.activeElement !== reserveEl) reserveEl.value = Math.round(state.reserveKrw);
  } else {
    document.getElementById("budgetLabel").textContent = "1회 정기 예산 ($ USD)";
    document.getElementById("reserveLabel").textContent = "보유 공포 총알 ($ USD)";
    budgetEl.step = "50";
    reserveEl.step = "50";
    if (document.activeElement !== budgetEl) budgetEl.value = Math.round(state.budgetKrw / fx);
    if (document.activeElement !== reserveEl) reserveEl.value = Math.round(state.reserveKrw / fx);
  }
}

function renderMacroAndBreadth(evaluated) {
  const m = state.payload.macro;
  document.getElementById("macroVxn").textContent = Number(m.vxn).toFixed(1);
  document.getElementById("macroFg").textContent = Number(m.cnn_fear_greed).toFixed(0);
  const qGapPct = (m.qqq_ma200_gap * 100).toFixed(1);
  document.getElementById("macroQqq").textContent = (m.qqq_ma200_gap >= 0 ? "+" : "") + qGapPct + "%";

  const fear100 = evaluated.length ? evaluated[0].fear_100 : 50;
  const gaugeCaption = fear100 >= 70 ? "공포 할인 구간" : fear100 >= 45 ? "중립 구간" : "탐욕 과열 주의";
  const speedoEl = document.getElementById("macroSpeedometer");
  if (speedoEl) speedoEl.innerHTML = renderTvSpeedometer(fear100, `공포 축 점수 · ${gaugeCaption}`);

  const lbl = document.getElementById("macroLabel");
  if (fear100 >= 70) {
    lbl.textContent = "공포 할인";
    lbl.className = "badge badge-15";
  } else if (fear100 >= 45) {
    lbl.textContent = "중립";
    lbl.className = "badge badge-10";
  } else {
    lbl.textContent = "탐욕 주의";
    lbl.className = "badge badge-05";
  }

  // Signal distribution bar & advancers/decliners
  const adv = evaluated.filter((s) => (s.day_change_pct || 0) > 0).length;
  const dec = evaluated.filter((s) => (s.day_change_pct || 0) < 0).length;
  document.getElementById("breadthAdvDec").innerHTML =
    `<span class="text-green">상승 ${adv}</span> · <span class="text-red">하락 ${dec}</span>`;

  const buckets = [
    { mult: 2.0, label: "강력매수", color: "#089981" },
    { mult: 1.5, label: "매수추천", color: "#26a69a" },
    { mult: 1.0, label: "보통", color: "#787b86" },
    { mult: 0.5, label: "관망", color: "#ff9800" },
    { mult: 0.0, label: "보류", color: "#f23645" },
  ];
  const n = Math.max(1, evaluated.length);
  const counts = buckets.map((b) => ({
    ...b,
    cnt: evaluated.filter((s) => s.liveMult === b.mult).length,
  }));

  document.getElementById("signalBreadthBar").innerHTML = counts
    .filter((c) => c.cnt > 0)
    .map((c) => `<div style="width:${(c.cnt / n) * 100}%; background:${c.color};"></div>`)
    .join("");

  document.getElementById("signalBreadthLegend").innerHTML = counts
    .map((c) => `<span><span style="color:${c.color};">●</span> ${c.label} <strong>${c.cnt}</strong></span>`)
    .join("");
}

function renderEtfs() {
  const etfs = (state.payload && state.payload.etfs) || [];
  const el = document.getElementById("etfSummaryList");
  if (!etfs.length) {
    el.innerHTML = `<div class="muted" style="font-size:12px; padding:8px;">ETF 데이터를 불러오는 중입니다.</div>`;
    return;
  }

  el.innerHTML = etfs
    .map((e) => {
      const px = fmtPricePair(e.price);
      const ddPct = (e.drawdown_52w * 100).toFixed(1);
      const chgCls = e.day_change_pct >= 0 ? "text-green" : "text-red";
      const chgStr = `${e.day_change_pct >= 0 ? "+" : ""}${e.day_change_pct.toFixed(2)}%`;
      const yldStr = e.dividend_yield_pct > 0 ? ` · 배당 ${e.dividend_yield_pct.toFixed(2)}%` : "";
      const meta = signalMeta(e.multiplier);
      return `
        <div class="etf-row" data-etf="${e.ticker}">
          <div style="min-width:0; flex:1;">
            <div class="ticker-code">
              ${e.ticker}
              <span class="${chgCls}" style="font-size:11px; font-weight:700; margin-left:4px;">${chgStr}</span>
            </div>
            <div class="ticker-name">${e.label}</div>
            <div class="etf-meta">고점대비 ${ddPct}% · RSI ${Math.round(e.rsi_14)}${yldStr}</div>
          </div>
          ${renderMiniSparkline(e.sparkline_1y)}
          <div class="etf-right">
            <div>
              <div class="score-pill">${px.primary}</div>
              <div class="price-sub">${px.secondary}</div>
            </div>
            <span class="badge ${meta.cls}">${meta.short}</span>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderMoversAndHeatmap(evaluated) {
  const sortedByChg = [...evaluated].sort((a, b) => (b.day_change_pct || 0) - (a.day_change_pct || 0));
  const gainers = sortedByChg.slice(0, 3);
  const losers = sortedByChg.slice(-3).reverse();

  const moverHtml = (s, isUp) => `
    <div class="mover-item" data-ticker="${s.ticker}">
      <div>
        <div style="font-size:13px; font-weight:800;">${s.ticker}</div>
        <div class="price-sub">${s.liveEmoji} ${s.liveShort}</div>
      </div>
      <div style="text-align:right;">
        <div class="${isUp ? "text-green" : "text-red"}" style="font-size:13px; font-weight:800;">
          ${s.day_change_pct >= 0 ? "+" : ""}${(s.day_change_pct || 0).toFixed(2)}%
        </div>
        <div class="price-sub">${fmtPricePair(s.price).primary}</div>
      </div>
    </div>
  `;

  document.getElementById("topGainersList").innerHTML = gainers.map((s) => moverHtml(s, true)).join("");
  document.getElementById("topLosersList").innerHTML = losers.map((s) => moverHtml(s, false)).join("");

  // Sector Heatmap
  const bySec = {};
  evaluated.forEach((s) => {
    const sec = s.sector || "Technology";
    if (!bySec[sec]) bySec[sec] = [];
    bySec[sec].push(s);
  });

  const secEntries = Object.entries(bySec)
    .map(([sec, list]) => {
      const avgChg = list.reduce((a, x) => a + (x.day_change_pct || 0), 0) / list.length;
      const avgScore = list.reduce((a, x) => a + x.liveTotal, 0) / list.length;
      const buys = list.filter((x) => x.liveMult >= 1.5).length;
      return { sec, ko: SECTOR_KO[sec] || sec, count: list.length, avgChg, avgScore, buys };
    })
    .sort((a, b) => b.avgScore - a.avgScore);

  document.getElementById("sectorHeatmap").innerHTML = secEntries
    .map((x) => {
      const bg =
        x.avgChg >= 0.8
          ? "rgba(8, 153, 129, 0.28)"
          : x.avgChg >= 0
          ? "rgba(8, 153, 129, 0.14)"
          : x.avgChg > -0.8
          ? "rgba(242, 54, 69, 0.14)"
          : "rgba(242, 54, 69, 0.28)";
      const border = x.avgChg >= 0 ? "rgba(8, 153, 129, 0.35)" : "rgba(242, 54, 69, 0.35)";
      const chgCls = x.avgChg >= 0 ? "text-green" : "text-red";
      return `
        <div class="heatmap-tile" data-sector="${x.sec}" style="background:${bg}; border-color:${border};">
          <div class="heatmap-name">${x.ko} <span class="muted" style="font-weight:500;">${x.count}</span></div>
          <div class="heatmap-meta">
            <span class="${chgCls}" style="font-weight:700;">${x.avgChg >= 0 ? "+" : ""}${x.avgChg.toFixed(2)}%</span>
            <span class="muted">평균 ${x.avgScore.toFixed(0)} · 매수 ${x.buys}</span>
          </div>
        </div>
      `;
    })
    .join("");
}

function stockRowHtml(s) {
  const starred = state.watchlist.includes(s.ticker);
  const px = fmtPricePair(s.price);
  const chg = s.day_change_pct || 0;
  const chgCls = chg >= 0 ? "up" : "down";
  const chgStr = `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%`;
  const heldQty = state.holdings[s.ticker]?.qty || 0;
  const heldTag = heldQty > 0 ? ` · 보유 ${heldQty}` : "";
  const mcapTag = s.market_cap_b
    ? (s.market_cap_b >= 1000 ? `$${(s.market_cap_b / 1000).toFixed(2)}T` : `$${Math.round(s.market_cap_b)}B`)
    : "";

  return `
    <div class="stock-row" data-ticker="${s.ticker}">
      <div class="stock-left">
        <button class="star-btn ${starred ? "starred" : ""}" data-star="${s.ticker}" type="button" aria-label="관심종목">${starred ? "★" : "☆"}</button>
        <div style="min-width:0;">
          <div class="ticker-code">${s.ticker} <span class="badge ${s.liveBadgeCls}" style="margin-left:4px; font-size:10px; padding:1px 5px;">${s.liveShort}</span></div>
          <div class="ticker-name">${mcapTag ? mcapTag + " · " : ""}${s.name}${heldTag}</div>
        </div>
      </div>
      ${renderMiniSparkline(s.sparkline_1y)}
      <div class="stock-right">
        <div>
          <div class="score-pill">${px.primary}</div>
          <div class="price-sub">${s.liveTotal.toFixed(0)}점 · ${px.secondary}</div>
        </div>
        <span class="chg-pill ${chgCls}">${chgStr}</span>
      </div>
    </div>
  `;
}

function renderHome(evaluated) {
  renderMacroAndBreadth(evaluated);
  renderEtfs();
  renderMoversAndHeatmap(evaluated);

  const byTicker = Object.fromEntries(evaluated.map((s) => [s.ticker, s]));
  const watched = state.watchlist
    .map((t) => byTicker[t])
    .filter(Boolean)
    .sort((a, b) => b.liveMult - a.liveMult || b.liveTotal - a.liveTotal);

  const alloc = computeAllocationKrw(watched, state.budgetKrw, state.reserveKrw);
  const buyPair = fmtAmountPairFromKrw(alloc.totalBuyKrw);
  const endPair = fmtAmountPairFromKrw(alloc.endReserveKrw);
  const absDeltaPair = fmtAmountPairFromKrw(Math.abs(alloc.deltaKrw));

  document.getElementById("allocTotalBuy").textContent = buyPair.primary;
  document.getElementById("allocTotalBuySub").textContent = buyPair.secondary;

  const deltaEl = document.getElementById("allocDelta");
  const deltaSubEl = document.getElementById("allocDeltaSub");
  if (alloc.deltaKrw >= 0) {
    deltaEl.textContent = `+${absDeltaPair.primary}`;
    deltaEl.className = "macro-val text-green";
    deltaSubEl.textContent = `적립 (${absDeltaPair.secondary})`;
  } else {
    deltaEl.textContent = `-${absDeltaPair.primary}`;
    deltaEl.className = "macro-val text-amber";
    deltaSubEl.textContent = `투입 (${absDeltaPair.secondary})`;
  }

  document.getElementById("allocEndReserve").textContent = endPair.primary;
  document.getElementById("allocEndReserveSub").textContent = endPair.secondary;

  const ordersEl = document.getElementById("allocOrdersList");
  if (!alloc.orders.length) {
    ordersEl.innerHTML = `<div class="muted" style="font-size:13px; text-align:center; padding:12px;">나스닥 100 탭에서 ★ 별표를 눌러 관심종목을 추가해 주세요.</div>`;
  } else {
    ordersEl.innerHTML = alloc.orders
      .map((o) => {
        const pair = fmtAmountPairFromKrw(o.amountKrw);
        return `
      <div class="stock-row" data-ticker="${o.ticker}" style="padding:9px 2px;">
        <div>
          <span class="ticker-code">${o.ticker}</span>
          <span class="badge ${o.badgeCls}" style="margin-left:6px; font-size:11px;">${o.emoji} ${o.short}</span>
        </div>
        <div style="text-align:right;">
          <div style="font-size:14px; font-weight:800;">${pair.primary}</div>
          <div class="price-sub">${pair.secondary} · 약 ${o.shares.toFixed(2)}주</div>
        </div>
      </div>`;
      })
      .join("");
  }

  const wlEl = document.getElementById("watchlistContainer");
  wlEl.innerHTML = watched.length
    ? watched.map(stockRowHtml).join("")
    : `<div class="muted" style="font-size:13px; text-align:center; padding:12px;">관심종목이 비어 있습니다.</div>`;
}

// ---------------------------------------------------------------------------
// Tab 2: Explore & 1:1 Compare
// ---------------------------------------------------------------------------

function renderExplore(evaluated) {
  const q = state.search.trim().toLowerCase();
  let list = evaluated.filter((s) => {
    if (state.filterSignal !== "all" && s.liveMult.toFixed(1) !== state.filterSignal) return false;
    if (state.filterSector !== "all" && s.sector !== state.filterSector) return false;
    if (q && !s.ticker.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q)) return false;
    return true;
  });

  list.sort((a, b) => {
    if (state.sortBy === "quality") return b.quality_100 - a.quality_100;
    if (state.sortBy === "price") return b.price_100 - a.price_100;
    if (state.sortBy === "popularity") return b.popularity_100 - a.popularity_100;
    if (state.sortBy === "upside") return (b.target_upside_pct ?? -999) - (a.target_upside_pct ?? -999);
    if (state.sortBy === "change") return (b.day_change_pct || 0) - (a.day_change_pct || 0);
    if (state.sortBy === "mcap") return (b.market_cap_b || 0) - (a.market_cap_b || 0);
    if (state.sortBy === "dividend") return (b.dividend_yield_pct || 0) - (a.dividend_yield_pct || 0);
    if (state.sortBy === "ticker") return a.ticker.localeCompare(b.ticker);
    return b.liveMult - a.liveMult || b.liveTotal - a.liveTotal;
  });

  const secBadge = document.getElementById("activeSectorBadge");
  if (state.filterSector === "all") {
    secBadge.innerHTML = `섹터: 전체`;
  } else {
    secBadge.innerHTML = `섹터: <strong class="text-accent">${SECTOR_KO[state.filterSector] || state.filterSector}</strong> <button id="clearSectorBtn" style="background:none; border:none; color:#f87171; font-size:12px; cursor:pointer; font-weight:700;">✕ 해제</button>`;
    const clearBtn = document.getElementById("clearSectorBtn");
    if (clearBtn) {
      clearBtn.onclick = () => {
        state.filterSector = "all";
        renderExplore(getEvaluatedStocks());
      };
    }
  }

  document.getElementById("exploreCount").textContent = `${list.length}종목`;
  document.getElementById("exploreList").innerHTML = list.length
    ? list.map(stockRowHtml).join("")
    : `<div class="muted" style="font-size:13px; text-align:center; padding:18px;">조건에 맞는 종목이 없습니다.</div>`;
}

function openCompareModal() {
  const evaluated = getEvaluatedStocks();
  if (evaluated.length < 2) return;
  const tickers = evaluated.map((s) => s.ticker).sort();
  if (!tickers.includes(state.compareA)) state.compareA = tickers[0];
  if (!tickers.includes(state.compareB)) state.compareB = tickers[1];

  const a = evaluated.find((s) => s.ticker === state.compareA);
  const b = evaluated.find((s) => s.ticker === state.compareB);
  const ra = a.raw_metrics || {};
  const rb = b.raw_metrics || {};

  const optHtml = (sel) => tickers.map((t) => `<option value="${t}" ${t === sel ? "selected" : ""}>${t}</option>`).join("");

  const cmpRow = (label, vA, vB, fmtFn, higherWins = true) => {
    const aOk = vA !== null && vA !== undefined;
    const bOk = vB !== null && vB !== undefined;
    const aWin = aOk && bOk && (higherWins ? vA > vB : vA < vB);
    const bWin = aOk && bOk && (higherWins ? vB > vA : vB < vA);
    return `
      <div class="compare-grid">
        <div class="${aWin ? "compare-win" : ""}">${aOk ? fmtFn(vA) : "-"}</div>
        <div class="muted" style="font-size:11px; text-align:center;">${label}</div>
        <div class="${bWin ? "compare-win" : ""}" style="text-align:right;">${bOk ? fmtFn(vB) : "-"}</div>
      </div>
    `;
  };

  document.getElementById("detailBody").innerHTML = `
    <div style="font-size:16px; font-weight:700; color:var(--text-strong); margin-bottom:12px;">1:1 종목 비교</div>
    <div class="input-grid" style="margin-bottom:10px;">
      <select id="cmpSelectA" class="select-input">${optHtml(state.compareA)}</select>
      <select id="cmpSelectB" class="select-input">${optHtml(state.compareB)}</select>
    </div>
    <div style="display:flex; justify-content:space-between; margin-bottom:10px;">
      <span class="badge ${a.liveBadgeCls}">${a.liveShort}</span>
      <span class="badge ${b.liveBadgeCls}">${b.liveShort}</span>
    </div>
    ${cmpRow("종합 점수", a.liveTotal, b.liveTotal, (v) => v.toFixed(1) + "점", true)}
    ${cmpRow("현재가", a.price, b.price, (v) => fmtPricePair(v).primary, false)}
    ${cmpRow("펀더멘털 체력", a.quality_100, b.quality_100, (v) => Math.round(v) + "점", true)}
    ${cmpRow("가격 매력도", a.price_100, b.price_100, (v) => Math.round(v) + "점", true)}
    ${cmpRow("매출 성장률", ra.rev_growth_pct, rb.rev_growth_pct, (v) => v + "%", true)}
    ${cmpRow("영업이익률(OPM)", ra.opm_pct, rb.opm_pct, (v) => v + "%", true)}
    ${cmpRow("재투자 효율(ROIC)", ra.roic_pct, rb.roic_pct, (v) => v + "%", true)}
    ${cmpRow("재투자(CapEx+R&D)", ra.reinvestment_pct, rb.reinvestment_pct, (v) => v + "%", true)}
    ${cmpRow("52주 고점 대비", ra.drawdown_52w_pct, rb.drawdown_52w_pct, (v) => v + "%", false)}
    ${cmpRow("PER", ra.forward_pe, rb.forward_pe, (v) => v + "배", false)}
    ${cmpRow("목표가 상승여력", a.target_upside_pct, b.target_upside_pct, (v) => (v >= 0 ? "+" : "") + v + "%", true)}
    ${cmpRow("RSI(14)", ra.rsi_14, rb.rsi_14, (v) => v, false)}
  `;

  document.getElementById("cmpSelectA").onchange = (e) => {
    state.compareA = e.target.value;
    openCompareModal();
  };
  document.getElementById("cmpSelectB").onchange = (e) => {
    state.compareB = e.target.value;
    openCompareModal();
  };
  openModalSheet(document.getElementById("detailModal"));
}

// ---------------------------------------------------------------------------
// Tab 3: SCHD + 20M Tax Limit + 10Y DRIP Simulator + Portfolio & Div Calendar
// ---------------------------------------------------------------------------

function renderSchd() {
  const schd = state.payload && state.payload.schd;
  if (!schd) return;

  const afterRate = 1 - (schd.us_withholding_tax_rate || 0.15);
  const taxFactor = state.schdTaxMode === "after" ? afterRate : 1.0;
  const fx = getFx();
  const price = schd.price || 0;
  const annualPerShare = schd.annual_dividend_per_share || 0;
  const monthlyPerShare = annualPerShare / 12;
  const quarterlyPerShare = schd.quarterly_avg_per_share || annualPerShare / 4;

  document.getElementById("schdYieldBadge").textContent = `연 ${Number(schd.dividend_yield_pct || 0).toFixed(2)}%`;
  document.getElementById("schdPriceKrw").textContent = fmtKrw(price * fx);
  document.getElementById("schdPrice").textContent = fmtUsd(price, 2);
  document.getElementById("schdAnnualKrw").textContent = fmtKrw(annualPerShare * fx);
  document.getElementById("schdAnnualPerShare").textContent = fmtUsd(annualPerShare, 4);
  document.getElementById("schdMonthlyKrw").textContent = fmtKrw(monthlyPerShare * fx);
  document.getElementById("schdMonthlyPerShare").textContent = fmtUsd(monthlyPerShare, 4);
  document.getElementById("schdQuarterAvg").textContent = `분기 평균: ${fmtKrw(quarterlyPerShare * fx)} (${fmtUsd(quarterlyPerShare, 4)})`;
  document.getElementById("schdKrwPerShare").textContent = `1주당 세후 월 ${fmtKrw(monthlyPerShare * afterRate * fx)}`;

  const shares = Math.max(0, Number(state.schdShares) || 0);
  const myPortfolioUsd = shares * price;
  const myPortfolioKrw = myPortfolioUsd * fx;

  const myMonthlyUsd = shares * monthlyPerShare * taxFactor;
  const myMonthlyKrw = myMonthlyUsd * fx;
  const myQuarterlyUsd = shares * quarterlyPerShare * taxFactor;
  const myQuarterlyKrw = myQuarterlyUsd * fx;
  const myAnnualUsd = shares * annualPerShare * taxFactor;
  const myAnnualKrw = myAnnualUsd * fx;

  document.getElementById("myPortfolioKrw").textContent = fmtKrw(myPortfolioKrw);
  document.getElementById("myPortfolioUsd").textContent = fmtUsd(myPortfolioUsd, 2);
  document.getElementById("mySharesCaption").textContent = `${shares.toLocaleString()}주 × ${fmtKrw(price * fx)}`;

  document.getElementById("taxModeLabel").textContent = state.schdTaxMode === "after" ? "세후 · 15% 공제" : "세전";
  document.getElementById("myMonthlyKrw").textContent = fmtKrw(myMonthlyKrw);
  document.getElementById("myMonthlyUsd").textContent = `${fmtUsd(myMonthlyUsd, 2)} / 월  ·  ${shares.toLocaleString()}주`;

  document.getElementById("myQuarterlyKrw").textContent = fmtKrw(myQuarterlyKrw);
  document.getElementById("myQuarterlyUsd").textContent = fmtUsd(myQuarterlyUsd, 2);
  document.getElementById("myAnnualKrw").textContent = fmtKrw(myAnnualKrw);
  document.getElementById("myAnnualUsd").textContent = fmtUsd(myAnnualUsd, 2);

  document.querySelectorAll("#schdPresets .chip").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.shares) === shares);
  });

  // 20M KRW Financial Income Tax Check
  const thresholdKrw = Math.max(1000000, (Number(state.taxThresholdManwon) || 2000) * 10000);
  const otherIncKrw = Math.max(0, (Number(state.otherFinIncomeManwon) || 0) * 10000);
  const remainingRoomKrw = Math.max(0, thresholdKrw - otherIncKrw);
  const perShareAnnualGrossKrw = annualPerShare * fx;
  const maxSafeShares = perShareAnnualGrossKrw > 0 ? Math.floor(remainingRoomKrw / perShareAnnualGrossKrw) : 0;
  const maxCapitalKrw = maxSafeShares * price * fx;
  const maxMonthlyNetKrw = maxSafeShares * monthlyPerShare * afterRate * fx;

  const myAnnualGrossKrw = shares * perShareAnnualGrossKrw;
  const totalGrossFinIncomeKrw = myAnnualGrossKrw + otherIncKrw;
  const usagePct = thresholdKrw > 0 ? (totalGrossFinIncomeKrw / thresholdKrw) * 100 : 0;
  const isOver = totalGrossFinIncomeKrw > thresholdKrw;
  const isWarn = !isOver && usagePct >= 80;

  document.getElementById("taxMaxShares").textContent = `${maxSafeShares.toLocaleString()}주`;
  document.getElementById("taxMaxCapitalKrw").textContent = fmtKrw(maxCapitalKrw);
  document.getElementById("taxMaxMonthlyNet").textContent = `월 세후 약 ${fmtKrw(maxMonthlyNetKrw)}`;
  document.getElementById("taxUsageText").textContent =
    `연 세전 금융소득: ${fmtKrw(totalGrossFinIncomeKrw)} / ${fmtKrw(thresholdKrw)}`;

  const pctEl = document.getElementById("taxUsagePct");
  const barEl = document.getElementById("taxUsageBar");
  const badgeEl = document.getElementById("taxLimitStatusBadge");
  pctEl.textContent = `${usagePct.toFixed(1)}%`;
  barEl.style.width = `${Math.min(100, usagePct)}%`;

  if (isOver) {
    badgeEl.textContent = "기준 초과";
    badgeEl.className = "badge badge-00";
    pctEl.className = "text-red";
    barEl.style.background = "#f23645";
    const excessKrw = totalGrossFinIncomeKrw - thresholdKrw;
    const excessShares = shares - maxSafeShares;
    document.getElementById("taxRemainSummary").innerHTML =
      `<strong class="text-red">기준 초과 (+${fmtKrw(excessKrw)})</strong> · 한도 대비 <strong>${excessShares.toLocaleString()}주 초과</strong> 상태입니다. 초과분은 ISA/연금계좌 분산을 검토하세요.`;
  } else if (isWarn) {
    badgeEl.textContent = "한도 근접";
    badgeEl.className = "badge badge-05";
    pctEl.className = "text-amber";
    barEl.style.background = "#ff9800";
    const leftShares = Math.max(0, maxSafeShares - shares);
    document.getElementById("taxRemainSummary").innerHTML =
      `기준선까지 <strong class="text-amber">${fmtKrw(thresholdKrw - totalGrossFinIncomeKrw)} 여유</strong> · SCHD 약 <strong>${leftShares.toLocaleString()}주</strong> 추가 매수 가능`;
  } else {
    badgeEl.textContent = "안전 구간";
    badgeEl.className = "badge badge-15";
    pctEl.className = "text-green";
    barEl.style.background = "#089981";
    const leftShares = Math.max(0, maxSafeShares - shares);
    document.getElementById("taxRemainSummary").innerHTML =
      `기준선까지 <strong class="text-green">${fmtKrw(thresholdKrw - totalGrossFinIncomeKrw)} 여유</strong> · SCHD 약 <strong>${leftShares.toLocaleString()}주</strong> 더 보유 가능 (1주당 연 세전 ${fmtKrw(perShareAnnualGrossKrw)})`;
  }

  // 10-Year Compounding Simulator (DRIP)
  const addMonthlyKrw = Math.max(0, (Number(state.simMonthlyAddManwon) || 0) * 10000);
  const divGrowth = Math.max(0, (Number(state.simDivGrowthPct) || 0) / 100);
  const priceGrowth = 0.06; // Conservative 6% annual price appreciation assumption
  const milestones = [0, 1, 3, 5, 10];
  let simShares = shares;
  let simPriceKrw = price * fx;
  let simAnnDivKrw = annualPerShare * fx;
  const rows = [];

  for (let yr = 0; yr <= 10; yr++) {
    if (milestones.includes(yr)) {
      const valKrw = simShares * simPriceKrw;
      const monNet = (simShares * simAnnDivKrw * afterRate) / 12;
      rows.push({
        label: yr === 0 ? "현재" : `${yr}년 후`,
        qty: Math.round(simShares),
        valKrw,
        monNet,
      });
    }
    // Step 1 year forward
    if (simPriceKrw > 0) {
      simShares += (addMonthlyKrw * 12) / simPriceKrw;
      if (state.simDrip) {
        simShares += (simShares * simAnnDivKrw * afterRate) / simPriceKrw;
      }
    }
    simPriceKrw *= 1 + priceGrowth;
    simAnnDivKrw *= 1 + divGrowth;
  }

  document.getElementById("schdSimTable").innerHTML = rows
    .map(
      (r) => `
    <tr>
      <td><strong>${r.label}</strong></td>
      <td>${r.qty.toLocaleString()}주</td>
      <td class="muted">${fmtKrwCompact(r.valKrw)}</td>
      <td class="text-green" style="font-weight:800;">${fmtKrw(r.monNet)}</td>
    </tr>`
    )
    .join("");

  // Goal calculator
  const goalKrw = Math.max(10000, (Number(state.goalMonthlyManwon) || 100) * 10000);
  const perShareMonthlyNetKrw = monthlyPerShare * taxFactor * fx;
  const needShares = perShareMonthlyNetKrw > 0 ? Math.ceil(goalKrw / perShareMonthlyNetKrw) : 0;
  const needCapitalKrw = needShares * price * fx;
  const pct = needShares > 0 ? Math.min(100, (shares / needShares) * 100) : 0;

  document.getElementById("goalSharesText").textContent = `필요 수량: ${needShares.toLocaleString()}주 (현재 ${shares.toLocaleString()}주)`;
  document.getElementById("goalProgressPct").textContent = `${pct.toFixed(1)}%`;
  document.getElementById("goalProgressBar").style.width = `${pct}%`;
  document.getElementById("goalNeedCapital").textContent =
    `예상 필요 투자금: ${fmtKrw(needCapitalKrw)} (${fmtUsd(needShares * price, 0)})`;

  // Tier Table
  const closestTier = SCHD_TIERS.reduce((prev, curr) =>
    Math.abs(curr - shares) < Math.abs(prev - shares) ? curr : prev
  );
  document.getElementById("schdTierTable").innerHTML = SCHD_TIERS.map((qty) => {
    const cap = qty * price * fx;
    const mPre = qty * monthlyPerShare * fx;
    const mPost = mPre * afterRate;
    const hi = qty === closestTier && shares > 0 ? "highlight-row" : "";
    return `
      <tr class="${hi}" data-tier-shares="${qty}" style="cursor:pointer;">
        <td>${qty.toLocaleString()}주</td>
        <td class="muted">${fmtKrwCompact(cap)}</td>
        <td>${fmtKrw(mPre)}</td>
        <td class="text-green" style="font-weight:700;">${fmtKrw(mPost)}</td>
      </tr>
    `;
  }).join("");

  // Recent 4 payouts
  const payouts = schd.recent_payouts || [];
  document.getElementById("schdHistoryTable").innerHTML = payouts
    .map((p) => {
      const myPayoutKrw = shares * p.amount * taxFactor * fx;
      return `
        <tr>
          <td>${p.date}</td>
          <td>${fmtKrw(p.amount * fx)} <span class="muted">(${fmtUsd(p.amount, 3)})</span></td>
          <td class="text-accent" style="font-weight:700;">${fmtKrw(myPayoutKrw)}</td>
        </tr>
      `;
    })
    .join("");
}

function renderPortfolioAndCalendar(evaluated) {
  const fx = getFx();
  const afterRate = 0.85;
  const schd = state.payload && state.payload.schd;
  const etfs = (state.payload && state.payload.etfs) || [];

  // Populate holding dropdown once (includes SCHD, Core ETFs, and all Nasdaq-100)
  const sel = document.getElementById("addHoldTicker");
  if (sel && sel.options.length === 0) {
    const allOpts = [
      ...etfs.map((e) => ({ t: e.ticker, n: e.label })),
      ...evaluated.map((s) => ({ t: s.ticker, n: s.name })).sort((a, b) => a.t.localeCompare(b.t)),
    ];
    sel.innerHTML = allOpts.map((o) => `<option value="${o.t}">${o.t} — ${o.n.slice(0, 16)}</option>`).join("");
  }

  // Price & yield lookup
  const infoMap = {};
  evaluated.forEach((s) => {
    infoMap[s.ticker] = { price: s.price, name: s.name, yieldPct: s.dividend_yield_pct || 0, isEtf: false };
  });
  etfs.forEach((e) => {
    infoMap[e.ticker] = { price: e.price, name: e.label, yieldPct: e.dividend_yield_pct || 0, isEtf: true };
  });

  // Aggregate all stock/ETF holdings (SCHD synced with state.schdShares + optional avg cost!)
  const stockItems = [];
  const schdAvgUsd = state.holdings.SCHD?.avgUsd || 0;
  if (schd && state.schdShares > 0) {
    stockItems.push({
      kind: "stock",
      ticker: "SCHD",
      name: "미국 배당성장 ETF",
      qty: state.schdShares,
      price: schd.price,
      avgUsd: schdAvgUsd,
      valKrw: state.schdShares * schd.price * fx,
      costKrw: (schdAvgUsd > 0 ? state.schdShares * schdAvgUsd : state.schdShares * schd.price) * fx,
      hasCost: schdAvgUsd > 0,
      annualDivUsdNet: state.schdShares * schd.annual_dividend_per_share * afterRate,
      payMonths: [3, 6, 9, 12],
      isEtf: true,
    });
  }

  Object.entries(state.holdings).forEach(([tk, h]) => {
    if (!h || !h.qty || h.qty <= 0 || tk === "SCHD") return;
    const inf = infoMap[tk];
    if (!inf) return;
    const annNet = h.qty * inf.price * (inf.yieldPct / 100) * afterRate;
    const payMonths = tk === "AAPL" || tk === "COST" ? [2, 5, 8, 11] : [3, 6, 9, 12];
    const avgUsd = h.avgUsd || 0;
    stockItems.push({
      kind: "stock",
      ticker: tk,
      name: inf.name,
      qty: h.qty,
      price: inf.price,
      avgUsd,
      valKrw: h.qty * inf.price * fx,
      costKrw: (avgUsd > 0 ? h.qty * avgUsd : h.qty * inf.price) * fx,
      hasCost: avgUsd > 0,
      annualDivUsdNet: annNet,
      payMonths,
      isEtf: inf.isEtf,
    });
  });

  // Custom / Cash / Domestic assets
  const customItems = (state.customAssets || []).map((c) => ({
    kind: "custom",
    id: c.id,
    ticker: c.name,
    name: "현금 · 기타 자산",
    valKrw: Number(c.valueKrw) || 0,
    costKrw: Number(c.costKrw) || Number(c.valueKrw) || 0,
    hasCost: (Number(c.costKrw) || 0) > 0,
    annualDivUsdNet: 0,
    payMonths: [],
  }));

  const allItems = [...stockItems, ...customItems].sort((a, b) => b.valKrw - a.valKrw);

  let totalValKrw = 0;
  let totalCostKrw = 0;
  let totalAnnDivUsdNet = 0;
  const monthlyKrw = Array(12).fill(0);

  allItems.forEach((it) => {
    totalValKrw += it.valKrw;
    totalCostKrw += it.costKrw;
    totalAnnDivUsdNet += it.annualDivUsdNet || 0;
    if (it.annualDivUsdNet > 0 && it.payMonths.length) {
      const perPayKrw = (it.annualDivUsdNet / it.payMonths.length) * fx;
      it.payMonths.forEach((m) => {
        monthlyKrw[m - 1] += perPayKrw;
      });
    }
  });

  const totalPnlKrw = totalValKrw - totalCostKrw;
  const totalPnlUsd = totalPnlKrw / fx;
  const totalPnlPct = totalCostKrw > 0 ? (totalPnlKrw / totalCostKrw) * 100 : 0;

  // Update Assets Hero Card
  document.getElementById("assetCountBadge").textContent = `${allItems.length}개 자산`;
  document.getElementById("assetTotalValueKrw").textContent = fmtKrw(totalValKrw);
  document.getElementById("assetTotalValueUsd").textContent = fmtUsd(totalValKrw / fx, 2);
  document.getElementById("assetTotalCostKrw").textContent = fmtKrw(totalCostKrw);
  document.getElementById("assetTotalCostUsd").textContent = fmtUsd(totalCostKrw / fx, 0);
  document.getElementById("assetMonthlyDivKrw").textContent = fmtKrw((totalAnnDivUsdNet * fx) / 12);
  document.getElementById("assetAnnualDivKrw").textContent = `연 ${fmtKrw(totalAnnDivUsdNet * fx)}`;

  const pnlBanner = document.getElementById("assetPnlBanner");
  const pnlKrwEl = document.getElementById("assetTotalPnlKrw");
  const pnlPctEl = document.getElementById("assetTotalPnlPct");
  const pnlUsdEl = document.getElementById("assetTotalPnlUsd");
  const sign = totalPnlKrw > 0 ? "+" : totalPnlKrw < 0 ? "-" : "";

  pnlKrwEl.textContent = `${sign}${fmtKrw(Math.abs(totalPnlKrw))}`;
  pnlPctEl.textContent = `${totalPnlPct >= 0 ? "+" : ""}${totalPnlPct.toFixed(2)}%`;
  pnlUsdEl.textContent = `${sign}${fmtUsd(Math.abs(totalPnlUsd), 2)}`;

  if (totalPnlKrw > 1) {
    pnlBanner.className = "pnl-banner pos";
    pnlKrwEl.className = "sensitive-num text-green";
    pnlPctEl.className = "text-green";
  } else if (totalPnlKrw < -1) {
    pnlBanner.className = "pnl-banner neg";
    pnlKrwEl.className = "sensitive-num text-red";
    pnlPctEl.className = "text-red";
  } else {
    pnlBanner.className = "pnl-banner flat";
    pnlKrwEl.className = "sensitive-num";
    pnlPctEl.className = "muted";
  }

  // Asset Allocation Bar
  const palette = ["#38bdf8", "#22c55e", "#a78bfa", "#f59e0b", "#ec4899", "#14b8a6", "#94a3b8"];
  if (totalValKrw > 0 && allItems.length) {
    const topSlice = allItems.slice(0, 6);
    const restVal = allItems.slice(6).reduce((a, x) => a + x.valKrw, 0);
    const segments = topSlice.map((x, idx) => ({
      label: x.ticker,
      pct: (x.valKrw / totalValKrw) * 100,
      color: palette[idx % palette.length],
    }));
    if (restVal > 0) {
      segments.push({ label: "기타", pct: (restVal / totalValKrw) * 100, color: palette[6] });
    }
    document.getElementById("assetAllocBar").innerHTML = segments
      .map((seg) => `<div style="width:${seg.pct}%; background:${seg.color};"></div>`)
      .join("");
    document.getElementById("assetAllocLegend").innerHTML = segments
      .map((seg) => `<span><span style="color:${seg.color};">●</span> ${seg.label} <strong>${seg.pct.toFixed(1)}%</strong></span>`)
      .join("");
  } else {
    document.getElementById("assetAllocBar").innerHTML = "";
    document.getElementById("assetAllocLegend").innerHTML = `<span class="muted">자산을 추가하면 비중이 표시됩니다.</span>`;
  }

  // 12-Month Dividend Calendar Bar Chart (in 배당 tab)
  const maxM = Math.max(...monthlyKrw, 1);
  const calTotalNote = document.getElementById("calTotalAnnNote");
  if (calTotalNote) calTotalNote.textContent = `연 총 ${fmtKrw(totalAnnDivUsdNet * fx)}`;
  document.getElementById("divCalendarChart").innerHTML = monthlyKrw
    .map((amt, idx) => {
      const hPct = Math.max(4, Math.round((amt / maxM) * 100));
      const opacity = amt > 0 ? 1 : 0.18;
      return `
        <div class="cal-col" title="${idx + 1}월: ${fmtKrw(amt)}">
          <div class="cal-bar" style="height:${hPct}%; opacity:${opacity};"></div>
          <div class="cal-lbl">${idx + 1}월</div>
        </div>
      `;
    })
    .join("");

  const peakMonth = monthlyKrw.indexOf(Math.max(...monthlyKrw)) + 1;
  document.getElementById("divCalendarNote").textContent =
    maxM > 1
      ? `가장 배당이 큰 달: ${peakMonth}월 (${fmtKrw(monthlyKrw[peakMonth - 1])}) · 월 평균 ${fmtKrw((totalAnnDivUsdNet * fx) / 12)}`
      : "보유 배당 종목을 추가하면 월별 수령액이 표시됩니다.";

  // Detailed Holdings P&L List (in 자산 tab)
  const listEl = document.getElementById("holdingsList");
  listEl.innerHTML = allItems.length
    ? allItems
        .map((it) => {
          const pnlKrw = it.valKrw - it.costKrw;
          const pnlPct = it.costKrw > 0 ? (pnlKrw / it.costKrw) * 100 : 0;
          const pnlCls = pnlKrw > 1 ? "text-green" : pnlKrw < -1 ? "text-red" : "muted";
          const pnlSign = pnlKrw > 0 ? "+" : pnlKrw < 0 ? "-" : "";
          const pnlBlock = it.hasCost
            ? `<span class="${pnlCls}" style="font-weight:800;">${pnlSign}${fmtKrw(Math.abs(pnlKrw))} (${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(1)}%)</span>`
            : `<span class="muted">평단가 미입력 (수정해서 입력)</span>`;

          if (it.kind === "custom") {
            return `
              <div class="asset-card-row">
                <div class="asset-row-top">
                  <div>
                    <div class="ticker-code">${it.ticker} <span class="badge badge-10" style="font-size:10px; margin-left:4px;">기타</span></div>
                    <div class="price-sub">원금 <span class="sensitive-num">${fmtKrw(it.costKrw)}</span></div>
                  </div>
                  <div style="text-align:right;">
                    <div class="score-pill sensitive-num">${fmtKrw(it.valKrw)}</div>
                    <div class="price-sub sensitive-num">${pnlBlock}</div>
                  </div>
                </div>
                <div class="asset-row-bottom">
                  <span>현금 · 기타 자산</span>
                  <div style="display:flex; gap:6px;">
                    <button class="secondary-btn" data-edit-custom="${it.id}" style="padding:3px 8px; font-size:11px;" type="button">수정</button>
                    <button class="secondary-btn" data-del-custom="${it.id}" style="padding:3px 8px; font-size:11px; color:#f87171;" type="button">삭제</button>
                  </div>
                </div>
              </div>
            `;
          }

          const avgTxt = it.avgUsd > 0 ? `평단 ${fmtUsd(it.avgUsd, 2)} (${fmtKrw(it.avgUsd * fx)})` : "평단 미입력";
          const tapAttr = it.isEtf ? `data-etf-chart="${it.ticker}"` : `data-ticker="${it.ticker}"`;
          return `
            <div class="asset-card-row">
              <div class="asset-row-top" ${tapAttr} style="cursor:pointer;">
                <div>
                  <div class="ticker-code">${it.ticker} <span class="price-sub">${it.qty.toLocaleString()}주</span></div>
                  <div class="ticker-name">${it.name} · 현재 ${fmtUsd(it.price, 2)}</div>
                </div>
                <div style="text-align:right;">
                  <div class="score-pill sensitive-num">${fmtKrw(it.valKrw)}</div>
                  <div class="price-sub sensitive-num">${pnlBlock}</div>
                </div>
              </div>
              <div class="asset-row-bottom">
                <span class="sensitive-num">${avgTxt}</span>
                <div style="display:flex; gap:6px;">
                  <button class="secondary-btn" data-edit-hold="${it.ticker}" style="padding:3px 8px; font-size:11px;" type="button">수정</button>
                  <button class="secondary-btn" data-del-hold="${it.ticker}" style="padding:3px 8px; font-size:11px; color:#f87171;" type="button">삭제</button>
                </div>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="muted" style="font-size:13px; text-align:center; padding:16px;">위에서 보유 중인 주식·ETF·현금 자산을 추가하면 총 수익률과 이득/손해 금액이 자동으로 계산됩니다.</div>`;

  // Render trade history log if any CSV trades imported
  const thCard = document.getElementById("tradeHistoryCard");
  const thList = document.getElementById("tradeHistoryList");
  if (state.trades.length > 0) {
    thCard.style.display = "block";
    thList.innerHTML = state.trades
      .slice(0, 25)
      .map((tr) => {
        const isBuy = tr.side !== "SELL";
        return `
          <div class="stock-row" style="padding:8px 2px; cursor:default;">
            <div>
              <span class="ticker-code">${tr.ticker}</span>
              <span class="badge ${isBuy ? "badge-15" : "badge-00"}" style="font-size:10px; margin-left:6px;">${isBuy ? "매수" : "매도"}</span>
              <div class="price-sub">${tr.date || "-"}</div>
            </div>
            <div style="text-align:right;">
              <div class="score-pill sensitive-num">${tr.qty}주 · ${fmtUsd(tr.priceUsd, 2)}</div>
              <div class="price-sub sensitive-num">${fmtKrw(tr.qty * tr.priceUsd * fx)}</div>
            </div>
          </div>
        `;
      })
      .join("");
  } else {
    thCard.style.display = "none";
  }
}

// ---------------------------------------------------------------------------
// Brokerage CSV Parser (Toss, Kiwoom, KIS, Samsung, Generic — 100% local)
// ---------------------------------------------------------------------------

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQ = !inQ;
    } else if (ch === "," && !inQ) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function importBrokerageCsvText(csvText) {
  const lines = csvText
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    showToast("CSV 데이터가 비어 있습니다");
    return;
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, ""));
  const findCol = (keys) => headers.findIndex((h) => keys.some((k) => h.includes(k)));

  const idxTicker = findCol(["티커", "종목코드", "심볼", "ticker", "symbol", "종목"]);
  const idxQty = findCol(["수량", "체결수량", "주수", "qty", "quantity", "shares"]);
  const idxPrice = findCol(["단가", "체결단가", "매수가", "가격", "price", "avg"]);
  const idxSide = findCol(["매매", "구분", "유형", "side", "type", "action"]);
  const idxDate = findCol(["거래일", "체결일", "일자", "날짜", "date"]);

  if (idxTicker < 0 || idxQty < 0) {
    showToast("티커·수량 열을 찾지 못했습니다 (양식 샘플 참고)");
    return;
  }

  const parsedTrades = [];
  const fx = getFx();

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length <= Math.max(idxTicker, idxQty)) continue;
    const rawTicker = (cols[idxTicker] || "").toUpperCase().replace(/[^A-Z0-9.-]/g, "");
    if (!rawTicker || rawTicker.length > 6) continue;

    const qty = Math.abs(Number(String(cols[idxQty] || "0").replace(/[^0-9.-]/g, "")));
    if (!qty || qty <= 0) continue;

    let priceRaw = idxPrice >= 0 ? Number(String(cols[idxPrice] || "0").replace(/[^0-9.-]/g, "")) : 0;
    // Auto-convert KRW price to USD if it clearly looks like KRW (e.g. > 5000 and not BRK-A)
    const priceUsd = priceRaw > 5000 ? priceRaw / fx : priceRaw;

    const sideTxt = idxSide >= 0 ? String(cols[idxSide] || "").toLowerCase() : "buy";
    const side = sideTxt.includes("매도") || sideTxt.includes("sell") || sideTxt.includes("판매") ? "SELL" : "BUY";
    const date = idxDate >= 0 ? cols[idxDate] : "";

    parsedTrades.push({ date, ticker: rawTicker, side, qty, priceUsd: Math.round(priceUsd * 100) / 100 });
  }

  if (!parsedTrades.length) {
    showToast("유효한 미국주식 거래 내역을 찾지 못했습니다");
    return;
  }

  // Sort oldest -> newest to compute accurate moving-average cost basis
  const chronological = [...parsedTrades].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const agg = {};
  chronological.forEach((tr) => {
    if (!agg[tr.ticker]) agg[tr.ticker] = { qty: 0, costUsd: 0 };
    const pos = agg[tr.ticker];
    if (tr.side === "BUY") {
      pos.qty += tr.qty;
      pos.costUsd += tr.qty * tr.priceUsd;
    } else {
      const avg = pos.qty > 0 ? pos.costUsd / pos.qty : 0;
      const sellQty = Math.min(pos.qty, tr.qty);
      pos.qty -= sellQty;
      pos.costUsd = Math.max(0, pos.costUsd - sellQty * avg);
    }
  });

  let updatedCount = 0;
  Object.entries(agg).forEach(([tk, pos]) => {
    const netQty = Math.round(pos.qty * 10000) / 10000;
    const avgUsd = netQty > 0 ? Math.round((pos.costUsd / netQty) * 100) / 100 : 0;
    if (tk === "SCHD") {
      state.schdShares = Math.round(netQty);
      state.holdings.SCHD = { qty: Math.round(netQty), avgUsd };
      document.getElementById("schdSharesInput").value = state.schdShares;
      updatedCount++;
    } else if (netQty > 0) {
      state.holdings[tk] = { qty: netQty, avgUsd };
      updatedCount++;
    } else {
      delete state.holdings[tk];
    }
  });

  state.trades = [...parsedTrades].sort((a, b) => (b.date || "").localeCompare(a.date || "")).concat(state.trades).slice(0, 100);
  saveLocalState();
  renderAll();
  showToast(`거래 ${parsedTrades.length}건 반영 완료 (${updatedCount}종목 업데이트)`);
}

// ---------------------------------------------------------------------------
// Detail Bottom Sheets (Stock & ETF)
// ---------------------------------------------------------------------------

function openEtfDetail(ticker, forceModal = false) {
  if (ticker === "SCHD" && !forceModal) {
    switchTab("dividend");
    return;
  }
  const e = ((state.payload && state.payload.etfs) || []).find((x) => x.ticker === ticker);
  if (!e) return;
  const px = fmtPricePair(e.price);
  const meta = signalMeta(e.multiplier);
  const ddPct = (e.drawdown_52w * 100).toFixed(1);
  const maPct = (e.ma200_gap * 100).toFixed(1);

  document.getElementById("detailBody").innerHTML = `
    <div style="margin-bottom:12px;">
      <div style="font-size:22px; font-weight:900;">${e.ticker} <span style="font-size:15px; color:var(--accent); font-weight:700;">${px.primary}</span></div>
      <div style="font-size:12px; color:var(--muted);">${e.label} · ${px.secondary}</div>
    </div>

    <div style="display:flex; align-items:center; justify-content:space-between; background:var(--surface-2); border-radius:14px; padding:12px 14px; margin-bottom:12px;">
      <div>
        <div class="muted" style="font-size:11px;">ETF 분할매수 점수</div>
        <div style="font-size:26px; font-weight:900;">${e.dca_score.toFixed(1)}<span style="font-size:13px; color:var(--muted);"> / 100</span></div>
      </div>
      <span class="badge ${meta.cls}" style="font-size:14px; padding:7px 13px;">${meta.emoji} ${meta.full}</span>
    </div>

    <div class="chart-box">
      ${tvChartShellHtml("")}
    </div>

    <div class="breakdown-grid">
      <div class="bd-item"><span class="muted">1주 원화 가격</span><strong>${fmtKrw(e.price * getFx())}</strong></div>
      <div class="bd-item"><span class="muted">1주 달러 가격</span><strong>${fmtUsd(e.price, 2)}</strong></div>
      <div class="bd-item"><span class="muted">52주 고점 대비</span><strong>${ddPct}%</strong></div>
      <div class="bd-item"><span class="muted">200일선 이격도</span><strong>${e.ma200_gap >= 0 ? "+" : ""}${maPct}%</strong></div>
      <div class="bd-item"><span class="muted">RSI (14일)</span><strong>${e.rsi_14.toFixed(1)}</strong></div>
      <div class="bd-item"><span class="muted">연 배당률</span><strong>${e.dividend_yield_pct.toFixed(2)}%</strong></div>
    </div>
  `;
  openModalSheet(document.getElementById("detailModal"));
  mountTradingViewChart(e.ticker, e.sparkline_1y || []);
}

function openStockDetail(ticker) {
  const s = getEvaluatedStocks().find((x) => x.ticker === ticker);
  if (!s) return;
  const starred = state.watchlist.includes(s.ticker);
  const rm = s.raw_metrics || {};
  const px = fmtPricePair(s.price);
  const held = state.holdings[s.ticker] || { qty: 0, avgUsd: 0 };
  const memo = state.memos[s.ticker] || "";

  // 52-week range position %
  let rangePos = 50;
  if (s.high_52w && s.low_52w && s.high_52w > s.low_52w) {
    rangePos = Math.max(0, Math.min(100, ((s.price - s.low_52w) / (s.high_52w - s.low_52w)) * 100));
  }

  const axisBar = (label, val, color) => `
    <div class="bar-row">
      <div class="bar-head"><span>${label}</span><strong>${Math.round(val)} / 100</strong></div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, val)}%; background:${color};"></div></div>
    </div>
  `;

  const flagHtml =
    s.red_flags && s.red_flags.length
      ? `<div class="flag-box"><strong>⚠️ 경고 (${s.red_flags.length}건)</strong><br/>${s.red_flags.join(" · ")}</div>`
      : "";
  const capHtml = s.liveCapReason
    ? `<div class="flag-box" style="background:rgba(245,158,11,0.14); border-color:rgba(245,158,11,0.35); color:#fcd34d;">🛡️ ${s.liveCapReason}</div>`
    : "";

  const upsideStr =
    s.target_upside_pct !== null && s.target_upside_pct !== undefined
      ? `<span class="${s.target_upside_pct >= 0 ? "text-green" : "text-red"}">${s.target_upside_pct >= 0 ? "+" : ""}${s.target_upside_pct}%</span>`
      : "-";

  const pv = s.persona_verdicts || {};
  const verdictCls = (v) =>
    v && (v.includes("찬성") || v.includes("포착"))
      ? "text-green"
      : v && (v.includes("패스") || v.includes("둔화") || v.includes("경계"))
      ? "text-red"
      : "text-amber";

  const bt = s.backtest_1y || {};
  const btHtml =
    bt.fixed_dca_return_pct !== undefined
      ? `
      <div class="bt-box">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <strong style="font-size:12px; color:var(--text-strong);">지난 1년 분할매수 백테스트</strong>
          <span class="badge ${bt.alpha_pct >= 0 ? "badge-15" : "badge-05"}" style="font-size:10px;">
            초과수익 ${bt.alpha_pct >= 0 ? "+" : ""}${bt.alpha_pct}%p
          </span>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px; text-align:center; font-size:12px;">
          <div>
            <div class="muted" style="font-size:10px;">단순 정액매수</div>
            <strong>${bt.fixed_dca_return_pct >= 0 ? "+" : ""}${bt.fixed_dca_return_pct}%</strong>
          </div>
          <div>
            <div class="muted" style="font-size:10px;">스마트 분할매수</div>
            <strong class="text-accent">${bt.smart_dca_return_pct >= 0 ? "+" : ""}${bt.smart_dca_return_pct}%</strong>
          </div>
          <div>
            <div class="muted" style="font-size:10px;">평단가 차이</div>
            <strong class="${bt.avg_cost_diff_pct <= 0 ? "text-green" : "text-amber"}">${bt.avg_cost_diff_pct >= 0 ? "+" : ""}${bt.avg_cost_diff_pct}%</strong>
          </div>
        </div>
      </div>`
      : "";

  document.getElementById("detailBody").innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:10px;">
      <div>
        <div style="font-size:20px; font-weight:800; color:var(--text-strong);">${s.ticker} <span id="detailHeaderPrice" style="font-size:15px; color:var(--text); font-weight:700;">${px.primary}</span></div>
        <div style="font-size:11px; color:var(--muted);">${s.name} · ${px.secondary} · ${SECTOR_KO[s.sector] || s.sector}</div>
      </div>
      <button class="secondary-btn" id="modalStarBtn" type="button">${starred ? "★ 관심" : "☆ 관심"}</button>
    </div>

    <div style="display:flex; align-items:center; justify-content:space-between; background:var(--surface-2); border:1px solid var(--border); border-radius:6px; padding:10px 12px; margin-bottom:10px;">
      <div>
        <div class="muted" style="font-size:10px; text-transform:uppercase;">Technical &amp; Quant Score</div>
        <div style="font-size:24px; font-weight:800; color:var(--text-strong);">${s.liveTotal.toFixed(1)}<span style="font-size:12px; color:var(--muted);"> / 100</span></div>
      </div>
      <span class="badge ${s.liveBadgeCls}" style="font-size:13px; padding:6px 12px;">${s.liveFull}</span>
    </div>

    ${flagHtml}
    ${capHtml}

    <div class="chart-box">
      ${tvChartShellHtml(s.earnings_date || "")}
      <div class="range-track" style="margin-top:10px;"><div class="range-dot" style="left:${rangePos}%"></div></div>
      <div style="display:flex; justify-content:space-between; font-size:10px; color:var(--muted);">
        <span>52주 최저 ${s.low_52w ? fmtUsd(s.low_52w) : "-"}</span>
        <span>위치 ${Math.round(rangePos)}%</span>
        <span>52주 최고 ${s.high_52w ? fmtUsd(s.high_52w) : "-"}</span>
      </div>
    </div>

    <div class="persona-grid">
      <div class="persona-card">
        <div class="persona-title">가치 관점</div>
        <div class="persona-verdict ${verdictCls(pv.buffett)}">${pv.buffett || "중립"}</div>
      </div>
      <div class="persona-card">
        <div class="persona-title">성장 관점</div>
        <div class="persona-verdict ${verdictCls(pv.growth)}">${pv.growth || "중립"}</div>
      </div>
      <div class="persona-card">
        <div class="persona-title">역발상 관점</div>
        <div class="persona-verdict ${verdictCls(pv.contrarian)}">${pv.contrarian || "대기"}</div>
      </div>
    </div>

    <div class="debate-grid">
      <div class="debate-box debate-bull">
        <strong class="text-green">강세 근거</strong>
        <ul>${(s.bull_points || ["핵심 대형주"]).map((p) => `<li>${p}</li>`).join("")}</ul>
      </div>
      <div class="debate-box debate-bear">
        <strong class="text-red">약세 리스크</strong>
        <ul>${(s.bear_points || ["변동성 유의"]).map((p) => `<li>${p}</li>`).join("")}</ul>
      </div>
    </div>

    ${btHtml}

    <div style="margin-bottom:12px;">
      ${axisBar("펀더멘털 · 재투자", s.quality_100, "#2962ff")}
      ${axisBar("시장 공포 타이밍", s.fear_100, "#ab47bc")}
      ${axisBar("가격 매력 · 눌림목", s.price_100, "#089981")}
      ${axisBar("인기 · 과열 해소", s.popularity_100, "#ff9800")}
    </div>

    <div class="muted" style="font-size:11px; margin-bottom:6px; font-weight:700;">핵심 재무 · 내부자 · 공매도</div>
    <div class="breakdown-grid" style="margin-bottom:12px;">
      <div class="bd-item"><span class="muted">시가총액</span><strong>${s.market_cap_b ? "$" + s.market_cap_b + "B" : "-"}</strong></div>
      <div class="bd-item"><span class="muted">목표가 여력</span><strong>${upsideStr}</strong></div>
      <div class="bd-item"><span class="muted">내부자(6M)</span><strong>${s.insider_signal || "중립"} (${s.insider_buys_6m || 0}/${s.insider_sells_6m || 0})</strong></div>
      <div class="bd-item"><span class="muted">공매도 비중</span><strong>${s.short_pct_float !== null && s.short_pct_float !== undefined ? s.short_pct_float + "%" : "-"}</strong></div>
      <div class="bd-item"><span class="muted">매출 성장률</span><strong>${rm.rev_growth_pct ?? "-"}%</strong></div>
      <div class="bd-item"><span class="muted">영업이익률</span><strong>${rm.opm_pct ?? "-"}%</strong></div>
      <div class="bd-item"><span class="muted">재투자 비중</span><strong>${rm.reinvestment_pct ?? "-"}%</strong></div>
      <div class="bd-item"><span class="muted">ROIC</span><strong>${rm.roic_pct ?? "-"}%</strong></div>
      <div class="bd-item"><span class="muted">PER / 3Y중앙</span><strong>${rm.forward_pe ?? "-"} / ${rm.pe_3y_median ?? "-"}</strong></div>
      <div class="bd-item"><span class="muted">52주 낙폭</span><strong>${rm.drawdown_52w_pct ?? "-"}%</strong></div>
      <div class="bd-item"><span class="muted">RSI (14)</span><strong>${rm.rsi_14 ?? "-"}</strong></div>
      <div class="bd-item"><span class="muted">배당 / 매수</span><strong>${s.dividend_yield_pct || 0}% · ${rm.analyst_buy_pct ?? "-"}%</strong></div>
    </div>

    <div style="background:var(--surface-2); border-radius:6px; padding:10px; border:1px solid var(--border);">
      <div style="font-size:12px; font-weight:700; margin-bottom:8px; color:var(--text-strong);">보유 수량 · 메모 기록</div>
      <div class="input-grid" style="margin-bottom:8px;">
        <div class="field">
          <label>보유 주수</label>
          <input id="detailHoldQty" type="number" min="0" value="${held.qty || ""}" placeholder="0" style="padding:8px 10px; font-size:13px;" />
        </div>
        <div class="field">
          <label>평단가 ($)</label>
          <input id="detailHoldAvg" type="number" min="0" step="0.1" value="${held.avgUsd || ""}" placeholder="선택" style="padding:8px 10px; font-size:13px;" />
        </div>
      </div>
      <input id="detailMemoInput" class="memo-input" type="text" value="${memo.replace(/"/g, "&quot;")}" placeholder="예: 130달러 오면 추매, 실적 발표 후 비중 확대" />
      <button id="saveDetailNoteBtn" class="primary-btn" type="button" style="padding:9px; font-size:13px;">보유량 · 메모 저장</button>
    </div>
  `;

  document.getElementById("modalStarBtn").onclick = () => {
    toggleWatchlist(s.ticker);
    openStockDetail(s.ticker);
  };
  document.getElementById("saveDetailNoteBtn").onclick = () => {
    const qty = Math.max(0, Number(document.getElementById("detailHoldQty").value) || 0);
    const avgUsd = Math.max(0, Number(document.getElementById("detailHoldAvg").value) || 0);
    const note = document.getElementById("detailMemoInput").value.trim();
    if (qty > 0) state.holdings[s.ticker] = { qty, avgUsd };
    else delete state.holdings[s.ticker];
    if (note) state.memos[s.ticker] = note;
    else delete state.memos[s.ticker];
    saveLocalState();
    renderAll();
    showToast(`${s.ticker} 보유량·메모 저장 완료`);
  };
  openModalSheet(document.getElementById("detailModal"));
  mountTradingViewChart(s.ticker, s.sparkline_1y || []);
}

function toggleWatchlist(ticker) {
  const idx = state.watchlist.indexOf(ticker);
  if (idx >= 0) {
    state.watchlist.splice(idx, 1);
    showToast(`${ticker} 관심종목에서 제거`);
  } else {
    state.watchlist.push(ticker);
    showToast(`${ticker} 관심종목에 추가 ★`);
  }
  saveLocalState();
  renderAll();
}

function syncSettingsUI() {
  const sum = Math.max(1, state.weights.quality + state.weights.fear + state.weights.price + state.weights.popularity);
  document.getElementById("wQuality").value = state.weights.quality;
  document.getElementById("wFear").value = state.weights.fear;
  document.getElementById("wPrice").value = state.weights.price;
  document.getElementById("wPopularity").value = state.weights.popularity;

  document.getElementById("wQualityVal").textContent = `${Math.round((state.weights.quality / sum) * 100)}%`;
  document.getElementById("wFearVal").textContent = `${Math.round((state.weights.fear / sum) * 100)}%`;
  document.getElementById("wPriceVal").textContent = `${Math.round((state.weights.price / sum) * 100)}%`;
  document.getElementById("wPopularityVal").textContent = `${Math.round((state.weights.popularity / sum) * 100)}%`;

  const fxRounded = Math.round(getFx());
  const fxSchd = document.getElementById("fxInput");
  const fxSet = document.getElementById("settingsFxInput");
  if (document.activeElement !== fxSchd) fxSchd.value = fxRounded;
  if (document.activeElement !== fxSet) fxSet.value = fxRounded;
  const fhInput = document.getElementById("finnhubKeyInput");
  if (fhInput && document.activeElement !== fhInput) fhInput.value = state.finnhubKey || "";
  const fhAuto = document.getElementById("finnhubAutoCheck");
  if (fhAuto) fhAuto.checked = !!state.finnhubAuto;
  const fhStatus = document.getElementById("finnhubStatusText");
  if (fhStatus) {
    if (state.finnhubKey && state.finnhubKey.trim()) {
      const cnt = Object.keys(state.liveQuotes || {}).length;
      fhStatus.innerHTML = cnt > 0
        ? `<span class="text-green">LIVE 연결됨 (${cnt}종목)</span>`
        : `<span class="text-accent">키 저장됨</span>`;
    } else {
      fhStatus.textContent = "미연결 (일일 배치)";
    }
  }

  const m1 = document.getElementById("setMa1Input");
  const m2 = document.getElementById("setMa2Input");
  const m3 = document.getElementById("setMa3Input");
  if (m1 && document.activeElement !== m1) m1.value = state.maPeriods[0];
  if (m2 && document.activeElement !== m2) m2.value = state.maPeriods[1];
  if (m3 && document.activeElement !== m3) m3.value = state.maPeriods[2];
}

function renderAll() {
  renderCurrencyUI();
  syncSettingsUI();
  if (!state.payload) return;
  const evaluated = getEvaluatedStocks();
  renderHome(evaluated);
  renderExplore(evaluated);
  renderSchd();
  renderPortfolioAndCalendar(evaluated);
}

// ---------------------------------------------------------------------------
// Data Loading & Event Wiring
// ---------------------------------------------------------------------------

async function fetchData(forceReload = false) {
  try {
    const url = forceReload
      ? `./data/nasdaq100_scores.json?t=${Date.now()}`
      : "./data/nasdaq100_scores.json";
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.payload = await res.json();

    if (state.payload.schd && state.payload.schd.usd_krw && !state.fxUserEdited) {
      state.fxRate = state.payload.schd.usd_krw;
    }

    const dt = new Date(state.payload.generated_at);
    const formatted = isNaN(dt.getTime())
      ? state.payload.generated_at
      : dt.toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    document.getElementById("lastUpdated").textContent =
      `기준: ${formatted} · ₩${Math.round(getFx()).toLocaleString()}/$`;
    renderAll();
    if (state.finnhubKey && state.finnhubKey.trim()) {
      await refreshLiveQuotesBatch(!forceReload);
      restartLivePolling();
    } else if (forceReload) {
      showToast("최신 데이터로 갱신했습니다");
    }
  } catch (err) {
    document.getElementById("lastUpdated").textContent = "데이터 로드 실패 (오프라인 확인)";
    console.error(err);
  }
}

function bindEvents() {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  let widgetTemplateCache = null;
  const preloadWidgetTemplate = async () => {
    if (widgetTemplateCache) return widgetTemplateCache;
    try {
      const res = await fetch(`./widget/n100-widget.js?v=16`);
      if (res.ok) widgetTemplateCache = await res.text();
    } catch (_) {}
    return widgetTemplateCache;
  };

  // Top-right Settings Modal (⚙️) with smooth swipe-down dismiss
  const settingsModal = document.getElementById("settingsModal");
  const closeSettings = () => closeModalSheet(settingsModal);
  document.getElementById("openSettingsBtn").addEventListener("click", () => {
    syncSettingsUI();
    preloadWidgetTemplate();
    openModalSheet(settingsModal);
  });
  document.getElementById("closeSettingsBtn").addEventListener("click", closeSettings);
  settingsModal.addEventListener("click", (e) => {
    if (e.target === settingsModal) closeSettings();
  });
  attachSheetSwipeDismiss(settingsModal, closeSettings);

  // Assets tab: Stock/ETF vs Custom Asset form toggle
  document.querySelectorAll("#assetFormTypeToggle button").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.kind;
      document.querySelectorAll("#assetFormTypeToggle button").forEach((b) => b.classList.toggle("active", b === btn));
      document.getElementById("assetFormStock").style.display = kind === "stock" ? "block" : "none";
      document.getElementById("assetFormCustom").style.display = kind === "custom" ? "block" : "none";
    });
  });

  document.getElementById("zenToggleBtn").addEventListener("click", () => {
    state.zenMode = !state.zenMode;
    saveLocalState();
    renderCurrencyUI();
    showToast(state.zenMode ? "프라이버시 모드 켜짐 (금액 숨김)" : "프라이버시 모드 꺼짐");
  });

  document.getElementById("currencyToggleBtn").addEventListener("click", () => {
    state.currency = state.currency === "KRW" ? "USD" : "KRW";
    saveLocalState();
    renderAll();
    showToast(state.currency === "KRW" ? "원화(₩) 우선 표시로 전환" : "달러($) 우선 표시로 전환");
  });

  document.getElementById("refreshBtn").addEventListener("click", () => fetchData(true));
  document.getElementById("openCompareBtn").addEventListener("click", () => openCompareModal());

  // Budget & Reserve
  const budgetEl = document.getElementById("budgetInput");
  const reserveEl = document.getElementById("reserveInput");
  budgetEl.addEventListener("input", () => {
    const v = Math.max(0, Number(budgetEl.value) || 0);
    state.budgetKrw = state.currency === "KRW" ? v : v * getFx();
    saveLocalState();
    renderHome(getEvaluatedStocks());
  });
  reserveEl.addEventListener("input", () => {
    const v = Math.max(0, Number(reserveEl.value) || 0);
    state.reserveKrw = state.currency === "KRW" ? v : v * getFx();
    saveLocalState();
    renderHome(getEvaluatedStocks());
  });

  document.getElementById("applyReserveBtn").addEventListener("click", () => {
    const evaluated = getEvaluatedStocks();
    const byTicker = Object.fromEntries(evaluated.map((s) => [s.ticker, s]));
    const watched = state.watchlist.map((t) => byTicker[t]).filter(Boolean);
    const alloc = computeAllocationKrw(watched, state.budgetKrw, state.reserveKrw);
    state.reserveKrw = alloc.endReserveKrw;
    saveLocalState();
    renderAll();
    showToast(`공포 총알 잔액이 ${fmtAmountPairFromKrw(state.reserveKrw).primary}로 반영되었습니다`);
  });

  // CSV Import & JSON Backup/Restore
  const csvInput = document.getElementById("csvFileInput");
  document.getElementById("importCsvBtn").addEventListener("click", () => csvInput.click());
  csvInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => importBrokerageCsvText(String(reader.result || ""));
    reader.readAsText(file, "utf-8");
    csvInput.value = "";
  });

  document.getElementById("downloadSampleCsvBtn").addEventListener("click", () => {
    const sample = "\uFEFF거래일,티커,매매구분,수량,체결단가\n2026-01-15,SCHD,매수,200,33.50\n2026-02-15,SCHD,매수,300,34.20\n2026-03-10,NVDA,매수,10,135.00\n2026-04-05,QQQ,매수,5,650.00\n";
    const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "거래내역_샘플.csv";
    a.click();
  });

  document.getElementById("exportBackupBtn").addEventListener("click", () => {
    const raw = localStorage.getItem(STORAGE_KEY) || "{}";
    const blob = new Blob([raw], { type: "application/json;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `n100-schd-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    showToast("내 기록 백업 파일 저장 완료");
  });

  const restoreInput = document.getElementById("jsonRestoreInput");
  document.getElementById("importBackupBtn").addEventListener("click", () => restoreInput.click());
  restoreInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        JSON.parse(String(reader.result || "{}"));
        localStorage.setItem(STORAGE_KEY, String(reader.result));
        loadLocalState();
        renderAll();
        showToast("백업 기록 복원 완료!");
      } catch (_) {
        showToast("올바른 JSON 백업 파일이 아닙니다");
      }
    };
    reader.readAsText(file, "utf-8");
    restoreInput.value = "";
  });

  document.getElementById("clearTradesBtn").addEventListener("click", () => {
    state.trades = [];
    saveLocalState();
    renderAll();
    showToast("매매 이력 로그를 비웠습니다");
  });

  // Portfolio add/update Stock/ETF holding (supports USD or KRW avg cost & syncs SCHD)
  document.getElementById("saveHoldingBtn").addEventListener("click", () => {
    const tk = document.getElementById("addHoldTicker").value;
    const qty = Math.max(0, Number(document.getElementById("addHoldQty").value) || 0);
    const avgRaw = Math.max(0, Number(document.getElementById("addHoldAvg").value) || 0);
    const unit = document.getElementById("addHoldAvgUnit").value;
    if (!tk || qty <= 0) {
      showToast("종목과 보유 수량을 입력해 주세요");
      return;
    }
    const avgUsd = unit === "KRW" ? Math.round((avgRaw / getFx()) * 100) / 100 : avgRaw;
    state.holdings[tk] = { qty, avgUsd };
    if (tk === "SCHD") {
      state.schdShares = Math.round(qty);
      document.getElementById("schdSharesInput").value = state.schdShares;
    }
    document.getElementById("addHoldQty").value = "";
    document.getElementById("addHoldAvg").value = "";
    saveLocalState();
    renderAll();
    showToast(`${tk} ${qty}주 자산에 반영 완료`);
  });

  // Save/update Custom or Cash Asset
  document.getElementById("saveCustomAssetBtn").addEventListener("click", () => {
    const name = document.getElementById("customAssetName").value.trim();
    const costKrw = Math.max(0, Number(document.getElementById("customAssetCost").value) || 0);
    const valInput = Number(document.getElementById("customAssetVal").value);
    const valueKrw = valInput > 0 ? valInput : costKrw;
    if (!name || valueKrw <= 0) {
      showToast("자산 이름과 금액을 입력해 주세요");
      return;
    }
    const existing = state.customAssets.find((c) => c.name === name);
    if (existing) {
      existing.costKrw = costKrw || valueKrw;
      existing.valueKrw = valueKrw;
    } else {
      state.customAssets.push({
        id: "c_" + Date.now(),
        name,
        costKrw: costKrw || valueKrw,
        valueKrw,
      });
    }
    document.getElementById("customAssetName").value = "";
    document.getElementById("customAssetCost").value = "";
    document.getElementById("customAssetVal").value = "";
    saveLocalState();
    renderAll();
    showToast(`「${name}」 자산 저장 완료`);
  });

  // Delegated clicks
  document.body.addEventListener("click", (e) => {
    const starBtn = e.target.closest("[data-star]");
    if (starBtn) {
      e.stopPropagation();
      toggleWatchlist(starBtn.dataset.star);
      return;
    }
    const editHold = e.target.closest("[data-edit-hold]");
    if (editHold) {
      const tk = editHold.dataset.editHold;
      const h = tk === "SCHD" ? { qty: state.schdShares, avgUsd: state.holdings.SCHD?.avgUsd || 0 } : state.holdings[tk];
      document.querySelector('#assetFormTypeToggle button[data-kind="stock"]').click();
      document.getElementById("addHoldTicker").value = tk;
      document.getElementById("addHoldQty").value = h?.qty || "";
      document.getElementById("addHoldAvgUnit").value = "USD";
      document.getElementById("addHoldAvg").value = h?.avgUsd || "";
      window.scrollTo({ top: 220, behavior: "smooth" });
      showToast(`${tk} 수정 모드 — 평단가·수량 입력 후 저장하세요`);
      return;
    }
    const delHold = e.target.closest("[data-del-hold]");
    if (delHold) {
      const tk = delHold.dataset.delHold;
      delete state.holdings[tk];
      if (tk === "SCHD") {
        state.schdShares = 0;
        document.getElementById("schdSharesInput").value = 0;
      }
      saveLocalState();
      renderAll();
      showToast(`${tk} 보유 목록에서 삭제`);
      return;
    }
    const editCustom = e.target.closest("[data-edit-custom]");
    if (editCustom) {
      const c = state.customAssets.find((x) => x.id === editCustom.dataset.editCustom);
      if (c) {
        document.querySelector('#assetFormTypeToggle button[data-kind="custom"]').click();
        document.getElementById("customAssetName").value = c.name;
        document.getElementById("customAssetCost").value = c.costKrw;
        document.getElementById("customAssetVal").value = c.valueKrw;
        window.scrollTo({ top: 220, behavior: "smooth" });
      }
      return;
    }
    const delCustom = e.target.closest("[data-del-custom]");
    if (delCustom) {
      state.customAssets = state.customAssets.filter((x) => x.id !== delCustom.dataset.delCustom);
      saveLocalState();
      renderAll();
      showToast("기타 자산 삭제 완료");
      return;
    }
    const etfChartTap = e.target.closest("[data-etf-chart]");
    if (etfChartTap) {
      openEtfDetail(etfChartTap.dataset.etfChart, true);
      return;
    }
    const secTile = e.target.closest(".heatmap-tile[data-sector]");
    if (secTile) {
      state.filterSector = secTile.dataset.sector;
      renderExplore(getEvaluatedStocks());
      switchTab("explore");
      return;
    }
    const etfRow = e.target.closest(".etf-row[data-etf]");
    if (etfRow) {
      openEtfDetail(etfRow.dataset.etf);
      return;
    }
    const mover = e.target.closest(".mover-item[data-ticker]");
    if (mover) {
      openStockDetail(mover.dataset.ticker);
      return;
    }
    const row = e.target.closest(".stock-row[data-ticker], .asset-row-top[data-ticker]");
    if (row) {
      openStockDetail(row.dataset.ticker);
      return;
    }
    const tierRow = e.target.closest("tr[data-tier-shares]");
    if (tierRow) {
      state.schdShares = Number(tierRow.dataset.tierShares);
      document.getElementById("schdSharesInput").value = state.schdShares;
      saveLocalState();
      renderAll();
      showToast(`SCHD 보유량을 ${state.schdShares.toLocaleString()}주로 변경`);
    }
  });

  const modal = document.getElementById("detailModal");
  const closeModal = () => closeModalSheet(modal, destroyActiveChart);
  document.getElementById("closeModalBtn").addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });
  attachSheetSwipeDismiss(modal, closeModal);

  const schdChartBtn = document.getElementById("openSchdChartBtn");
  if (schdChartBtn) {
    schdChartBtn.addEventListener("click", () => openEtfDetail("SCHD", true));
  }

  // Explore controls
  document.getElementById("searchInput").addEventListener("input", (e) => {
    state.search = e.target.value;
    renderExplore(getEvaluatedStocks());
  });
  document.getElementById("sortSelect").addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    renderExplore(getEvaluatedStocks());
  });
  document.querySelectorAll("#signalFilterRow .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filterSignal = btn.dataset.filter;
      if (state.filterSignal === "all") {
        state.sortBy = "mcap";
        const sel = document.getElementById("sortSelect");
        if (sel) sel.value = "mcap";
      }
      document.querySelectorAll("#signalFilterRow .chip").forEach((b) => b.classList.toggle("active", b === btn));
      renderExplore(getEvaluatedStocks());
    });
  });

  // SCHD, Tax, Simulator & FX inputs
  const sharesInput = document.getElementById("schdSharesInput");
  const fxInput = document.getElementById("fxInput");
  const settingsFxInput = document.getElementById("settingsFxInput");
  const goalInput = document.getElementById("goalMonthlyKrwInput");
  const taxThresholdInput = document.getElementById("taxThresholdInput");
  const otherFinInput = document.getElementById("otherFinIncomeInput");
  const simAddInput = document.getElementById("simMonthlyAddInput");
  const simGrowthInput = document.getElementById("simDivGrowthInput");
  const simDripCheck = document.getElementById("simDripCheck");

  sharesInput.value = state.schdShares;
  goalInput.value = state.goalMonthlyManwon;
  taxThresholdInput.value = state.taxThresholdManwon;
  otherFinInput.value = state.otherFinIncomeManwon;
  simAddInput.value = state.simMonthlyAddManwon;
  simGrowthInput.value = state.simDivGrowthPct;
  simDripCheck.checked = state.simDrip;

  sharesInput.addEventListener("input", () => {
    state.schdShares = Math.max(0, Number(sharesInput.value) || 0);
    saveLocalState();
    renderAll();
  });

  const onFxChange = (rawVal) => {
    const v = Number(rawVal);
    if (v >= 500) {
      state.fxRate = v;
      state.fxUserEdited = true;
      saveLocalState();
      renderAll();
    }
  };
  fxInput.addEventListener("input", () => onFxChange(fxInput.value));
  settingsFxInput.addEventListener("input", () => onFxChange(settingsFxInput.value));

  document.getElementById("resetFxBtn").addEventListener("click", () => {
    if (state.payload && state.payload.schd && state.payload.schd.usd_krw) {
      state.fxRate = state.payload.schd.usd_krw;
      state.fxUserEdited = false;
      saveLocalState();
      renderAll();
      showToast(`실시간 환율 ₩${Math.round(state.fxRate).toLocaleString()}/$ 복원`);
    }
  });

  goalInput.addEventListener("input", () => {
    state.goalMonthlyManwon = Math.max(1, Number(goalInput.value) || 1);
    saveLocalState();
    renderSchd();
  });
  taxThresholdInput.addEventListener("input", () => {
    state.taxThresholdManwon = Math.max(100, Number(taxThresholdInput.value) || 2000);
    saveLocalState();
    renderSchd();
  });
  otherFinInput.addEventListener("input", () => {
    state.otherFinIncomeManwon = Math.max(0, Number(otherFinInput.value) || 0);
    saveLocalState();
    renderSchd();
  });
  simAddInput.addEventListener("input", () => {
    state.simMonthlyAddManwon = Math.max(0, Number(simAddInput.value) || 0);
    saveLocalState();
    renderSchd();
  });
  simGrowthInput.addEventListener("input", () => {
    state.simDivGrowthPct = Math.max(0, Number(simGrowthInput.value) || 0);
    saveLocalState();
    renderSchd();
  });
  simDripCheck.addEventListener("change", () => {
    state.simDrip = simDripCheck.checked;
    saveLocalState();
    renderSchd();
  });

  document.querySelectorAll("#schdPresets .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.schdShares = Number(btn.dataset.shares);
      sharesInput.value = state.schdShares;
      saveLocalState();
      renderAll();
    });
  });

  document.querySelectorAll("#taxToggle button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tax === state.schdTaxMode);
    btn.addEventListener("click", () => {
      state.schdTaxMode = btn.dataset.tax;
      document.querySelectorAll("#taxToggle button").forEach((b) => b.classList.toggle("active", b === btn));
      saveLocalState();
      renderSchd();
    });
  });

  // Weight sliders
  const bindSlider = (id, key) => {
    document.getElementById(id).addEventListener("input", (e) => {
      state.weights[key] = Number(e.target.value);
      saveLocalState();
      renderAll();
    });
  };
  bindSlider("wQuality", "quality");
  bindSlider("wFear", "fear");
  bindSlider("wPrice", "price");
  bindSlider("wPopularity", "popularity");

  const fhInput = document.getElementById("finnhubKeyInput");
  if (fhInput) {
    fhInput.addEventListener("input", () => {
      state.finnhubKey = fhInput.value.trim();
      saveLocalState();
      syncSettingsUI();
      restartLivePolling();
    });
  }

  const fhAuto = document.getElementById("finnhubAutoCheck");
  if (fhAuto) {
    fhAuto.addEventListener("change", () => {
      state.finnhubAuto = fhAuto.checked;
      saveLocalState();
      restartLivePolling();
    });
  }

  const testFhBtn = document.getElementById("testFinnhubBtn");
  if (testFhBtn) {
    testFhBtn.addEventListener("click", async () => {
      const key = (document.getElementById("finnhubKeyInput")?.value || "").trim();
      if (!key) {
        showToast("먼저 Finnhub 무료 API Key를 입력해 주세요");
        return;
      }
      state.finnhubKey = key;
      saveLocalState();
      testFhBtn.textContent = "연결 확인 중...";
      const probe = await fetchFinnhubLivePrice("AAPL");
      if (probe) {
        const cnt = await refreshLiveQuotesBatch(true);
        restartLivePolling();
        syncSettingsUI();
        showToast(`실시간 연동 성공! (${cnt}종목 LIVE 반영 · AAPL ${fmtPricePair(probe.price).primary})`);
      } else {
        showToast("API 키 연결 실패 — 키가 올바른지 확인해 주세요");
      }
      testFhBtn.textContent = "연결 테스트 & 실시간 시세 불러오기";
    });
  }

  // Settings Modal Custom MA Period inputs
  const bindSetMa = (id, idx) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("change", () => {
      const v = Math.max(2, Math.min(400, Math.round(Number(el.value) || [20, 50, 200][idx])));
      state.maPeriods[idx] = v;
      el.value = v;
      saveLocalState();
      showToast(`이동평균선 MA${state.maPeriods.join("·")} 저장됨`);
    });
  };
  bindSetMa("setMa1Input", 0);
  bindSetMa("setMa2Input", 1);
  bindSetMa("setMa3Input", 2);

  const copyWidgetBtn = document.getElementById("copyWidgetCodeBtn");
  if (copyWidgetBtn) {
    copyWidgetBtn.addEventListener("click", async () => {
      try {
        let code = widgetTemplateCache || (await preloadWidgetTemplate());
        if (!code) throw new Error("fetch failed");
        const wlJson = JSON.stringify(state.watchlist.slice(0, 6));
        const safeKey = JSON.stringify((state.finnhubKey || "").trim());
        code = code
          .replace(/WATCHLIST:\s*\[[^\]]*\]/, `WATCHLIST: ${wlJson}`)
          .replace(/SCHD_SHARES:\s*\d+/, `SCHD_SHARES: ${Math.max(0, Math.round(state.schdShares || 0))}`)
          .replace(/FINNHUB_KEY:\s*"[^"]*"/, `FINNHUB_KEY: ${safeKey}`);

        let copied = false;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          try {
            await navigator.clipboard.writeText(code);
            copied = true;
          } catch (_) {}
        }
        if (!copied) {
          const ta = document.createElement("textarea");
          ta.value = code;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          ta.style.left = "-9999px";
          document.body.appendChild(ta);
          ta.focus();
          ta.select();
          ta.setSelectionRange(0, code.length);
          copied = document.execCommand("copy");
          ta.remove();
        }
        if (!copied) throw new Error("copy blocked");
        showToast("위젯 코드 복사 완료! Scriptable 앱에서 + → 붙여넣기 하세요");
      } catch (_) {
        showToast("복사 실패 — 배포 후 다시 시도해 주세요");
      }
    });
  }

  const resetMaBtn = document.getElementById("resetMaBtn");
  if (resetMaBtn) {
    resetMaBtn.addEventListener("click", () => {
      state.maPeriods = [20, 50, 200];
      saveLocalState();
      syncSettingsUI();
      showToast("이동평균선 기본값(20·50·200) 복원");
    });
  }

  document.getElementById("resetWeightsBtn").addEventListener("click", () => {
    state.weights = { ...DEFAULT_WEIGHTS };
    saveLocalState();
    renderAll();
    showToast("기본 가중치(35/20/25/20)로 복원했습니다");
  });
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

loadLocalState();
bindEvents();
fetchData(false);
