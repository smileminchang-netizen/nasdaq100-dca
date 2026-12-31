/* Shared State, Persistence, Formatting & Modal Sheet Utilities */

export const STORAGE_KEY = "n100_schd_state_v4";
export const DEFAULT_WATCHLIST = ["QQQM", "SCHD", "NVDA", "MSFT", "AAPL", "GOOGL", "AMZN", "AVGO"];
export const DEFAULT_WEIGHTS = { quality: 35, fear: 20, price: 25, popularity: 20 };
export const SCHD_TIERS = [10, 50, 100, 300, 500, 1000, 2000, 3000, 5000, 10000];

export const SECTOR_KO = {
  Semiconductors: "반도체",
  Technology: "빅테크 · SW",
  "Communication Services": "커뮤니케이션",
  Healthcare: "헬스케어",
  "Consumer Discretionary": "임의소비재",
  "Consumer Staples": "필수소비재",
  Industrials: "산업재",
  Utilities: "유틸리티",
  Energy: "에너지",
  Financials: "금융",
};

export const ETF_CAT_KO = {
  all: "전체",
  index: "지수 · 성장",
  dividend: "배당 · 인컴",
  sector: "섹터 · 테마",
  defensive: "채권 · 안전",
};

export const ACCOUNT_KO = {
  general: "일반계좌",
  isa: "ISA",
  pension: "연금·IRP",
};

export const state = {
  payload: null,
  history90d: [],
  watchlist: [...DEFAULT_WATCHLIST],
  targetWeights: {},        // { TICKER: number } custom % weight per watchlist item
  useCustomWeights: false,
  autoRecordBuy: true,
  weights: { ...DEFAULT_WEIGHTS },
  currency: "KRW",
  budgetKrw: 1000000,
  reserveKrw: 500000,
  // Tab 2 (Stocks & ETFs)
  exploreSubTab: "stocks",  // "stocks" | "etfs"
  filterSignal: "all",
  filterSector: "all",
  sortBy: "mcap",
  search: "",
  etfCategory: "all",
  etfSignal: "all",
  etfSort: "score",
  etfSearch: "",
  // Tab 3 (SCHD & Backtest)
  schdShares: 500,
  schdTaxMode: "after",
  fxRate: 1335.73,
  fxUserEdited: false,
  goalMonthlyManwon: 100,
  taxThresholdManwon: 2000,
  otherFinIncomeManwon: 0,
  simMonthlyAddManwon: 100,
  simDivGrowthPct: 10,
  simPriceGrowthPct: 6,
  simDrip: true,
  btYears: 5,
  btMixQqq: 60,
  btMonthlyManwon: 100,
  // Tab 4 (Assets & Rebalancing)
  holdings: {},             // { TICKER: { qty, avgUsd, account?: 'general'|'isa'|'pension' } }
  customAssets: [],         // [{ id, name, costKrw, valueKrw, role?: 'defensive'|'growth'|'dividend' }]
  rebalTarget: { growth: 60, dividend: 30, defensive: 10 },
  rebalAddManwon: 100,
  assetPlan: {
    startYm: "",
    initialManwon: null,
    monthlyAddManwon: 100,
    expectedCagrPct: 10,
  },
  assetHistory: [],         // [{ ym, date, actualKrw, costKrw, monthlyDivKrw, fx, auto }]
  memos: {},
  trades: [],
  // Preferences & Integrations
  zenMode: false,
  finnhubKey: "",
  finnhubAuto: true,
  liveQuotes: {},
  maPeriods: [20, 50, 200],
  compareA: "QQQM",
  compareB: "SCHD",
  gistToken: "",
  gistId: "",
};

const PERSIST_KEYS = [
  "watchlist",
  "targetWeights",
  "useCustomWeights",
  "autoRecordBuy",
  "weights",
  "currency",
  "budgetKrw",
  "reserveKrw",
  "schdShares",
  "schdTaxMode",
  "fxRate",
  "fxUserEdited",
  "goalMonthlyManwon",
  "taxThresholdManwon",
  "otherFinIncomeManwon",
  "simMonthlyAddManwon",
  "simDivGrowthPct",
  "simPriceGrowthPct",
  "simDrip",
  "btYears",
  "btMixQqq",
  "btMonthlyManwon",
  "holdings",
  "customAssets",
  "rebalTarget",
  "rebalAddManwon",
  "assetPlan",
  "assetHistory",
  "memos",
  "trades",
  "zenMode",
  "finnhubKey",
  "finnhubAuto",
  "maPeriods",
  "gistToken",
  "gistId",
];

export function serializeState(includeSecrets = true) {
  const out = {};
  for (const k of PERSIST_KEYS) {
    if (!includeSecrets && (k === "finnhubKey" || k === "gistToken")) continue;
    out[k] = state[k];
  }
  return out;
}

export function applySavedObject(saved) {
  if (!saved || typeof saved !== "object") return;
  if (Array.isArray(saved.watchlist) && saved.watchlist.length) state.watchlist = saved.watchlist;
  if (saved.targetWeights && typeof saved.targetWeights === "object") state.targetWeights = saved.targetWeights;
  if (typeof saved.useCustomWeights === "boolean") state.useCustomWeights = saved.useCustomWeights;
  if (typeof saved.autoRecordBuy === "boolean") state.autoRecordBuy = saved.autoRecordBuy;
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
  if (typeof saved.simPriceGrowthPct === "number") state.simPriceGrowthPct = saved.simPriceGrowthPct;
  if (typeof saved.simDrip === "boolean") state.simDrip = saved.simDrip;
  if (typeof saved.btYears === "number") state.btYears = saved.btYears;
  if (typeof saved.btMixQqq === "number") state.btMixQqq = saved.btMixQqq;
  if (typeof saved.btMonthlyManwon === "number") state.btMonthlyManwon = saved.btMonthlyManwon;
  if (saved.holdings && typeof saved.holdings === "object") state.holdings = saved.holdings;
  if (Array.isArray(saved.customAssets)) state.customAssets = saved.customAssets;
  if (saved.rebalTarget && typeof saved.rebalTarget === "object") {
    state.rebalTarget = {
      growth: Number(saved.rebalTarget.growth) || 60,
      dividend: Number(saved.rebalTarget.dividend) || 30,
      defensive: Number(saved.rebalTarget.defensive) || 10,
    };
  }
  if (typeof saved.rebalAddManwon === "number") state.rebalAddManwon = saved.rebalAddManwon;
  if (saved.assetPlan && typeof saved.assetPlan === "object") {
    state.assetPlan = {
      startYm: typeof saved.assetPlan.startYm === "string" ? saved.assetPlan.startYm : "",
      initialManwon: saved.assetPlan.initialManwon !== undefined ? saved.assetPlan.initialManwon : null,
      monthlyAddManwon: Number(saved.assetPlan.monthlyAddManwon ?? 100),
      expectedCagrPct: Number(saved.assetPlan.expectedCagrPct ?? 10),
    };
  }
  if (Array.isArray(saved.assetHistory)) state.assetHistory = saved.assetHistory;
  if (saved.memos && typeof saved.memos === "object") state.memos = saved.memos;
  if (Array.isArray(saved.trades)) state.trades = saved.trades;
  if (typeof saved.zenMode === "boolean") state.zenMode = saved.zenMode;
  if (typeof saved.finnhubKey === "string") state.finnhubKey = saved.finnhubKey;
  if (typeof saved.finnhubAuto === "boolean") state.finnhubAuto = saved.finnhubAuto;
  if (typeof saved.gistToken === "string") state.gistToken = saved.gistToken;
  if (typeof saved.gistId === "string") state.gistId = saved.gistId;
  if (Array.isArray(saved.maPeriods) && saved.maPeriods.length === 3) {
    state.maPeriods = saved.maPeriods.map((n, i) => {
      const v = Math.round(Number(n));
      return v >= 2 && v <= 400 ? v : [20, 50, 200][i];
    });
  }
}

export function loadLocalState() {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem("n100_schd_state_v3") ||
      localStorage.getItem("n100_schd_state_v2");
    if (!raw) return;
    applySavedObject(JSON.parse(raw));
  } catch (_) {}
}

export function saveLocalState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeState(true)));
  } catch (_) {}
}

// ---------------------------------------------------------------------------
// Formatting & Visual Helpers
// ---------------------------------------------------------------------------

export const getFx = () => (state.fxRate > 0 ? state.fxRate : 1350);

export const fmtUsd = (n, d = 2) =>
  "$" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

export const fmtKrw = (n) => "₩" + Math.round(Number(n || 0)).toLocaleString("ko-KR");

export function fmtKrwCompact(n) {
  const v = Math.round(Number(n || 0));
  if (Math.abs(v) >= 100000000) return (v / 100000000).toFixed(2) + "억";
  if (Math.abs(v) >= 10000) return Math.round(v / 10000).toLocaleString("ko-KR") + "만";
  return v.toLocaleString("ko-KR") + "원";
}

export function fmtPricePair(usdPrice) {
  const krw = usdPrice * getFx();
  return state.currency === "KRW"
    ? { primary: fmtKrw(krw), secondary: fmtUsd(usdPrice, 2) }
    : { primary: fmtUsd(usdPrice, 2), secondary: fmtKrw(krw) };
}

export function fmtAmountPairFromKrw(krwAmount) {
  const usd = krwAmount / getFx();
  return state.currency === "KRW"
    ? { primary: fmtKrw(krwAmount), secondary: fmtUsd(usd, 0) }
    : { primary: fmtUsd(usd, 0), secondary: fmtKrw(krwAmount) };
}

export function signalMeta(mult, isEtf = false) {
  if (mult >= 2.0) return { short: "강력 매수", full: "강력 매수 추천", emoji: "🔥", cls: "badge-20" };
  if (mult >= 1.5) return { short: "매수 추천", full: "매수 추천", emoji: "🟢", cls: "badge-15" };
  if (mult >= 1.0) return { short: "보통", full: "보통 (정액 적립)", emoji: "⚪", cls: "badge-10" };
  if (mult >= 0.5) return { short: "관망", full: "관망 (속도 조절)", emoji: "🟡", cls: "badge-05" };
  return {
    short: isEtf ? "비추천" : "매수 보류",
    full: isEtf ? "비추천 (과열)" : "매수 보류",
    emoji: "🔴",
    cls: "badge-00",
  };
}

export function renderDeltaBadge(delta) {
  if (delta === null || delta === undefined || Math.abs(Number(delta)) < 0.5) return "";
  const d = Number(delta);
  const cls = d > 0 ? "text-green" : "text-red";
  return `<span class="${cls}" style="font-size:10px; font-weight:700; margin-left:3px;">${d > 0 ? "▲" : "▼"}${Math.abs(d).toFixed(1)}</span>`;
}

export function renderTvSpeedometer(score0to100, caption) {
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

export function renderMiniSparkline(points) {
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

export function renderSvgSparkline(points, width = 320, height = 90) {
  if (!points || points.length < 2) {
    return `<div class="muted" style="font-size:12px; text-align:center; padding:18px;">차트 데이터가 부족합니다.</div>`;
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const pad = 8;
  const coords = points.map((v, i) => {
    const x = pad + (i / (points.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return [x.toFixed(1), y.toFixed(1)];
  });
  const line = coords.map((c) => c.join(",")).join(" ");
  const isUp = points[points.length - 1] >= points[0];
  const stroke = isUp ? "#089981" : "#f23645";
  const fill = isUp ? "rgba(8,153,129,0.16)" : "rgba(242,54,69,0.16)";
  const area = `${coords[0][0]},${height - pad} ${line} ${coords[coords.length - 1][0]},${height - pad}`;
  return `
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" style="display:block;">
      <polygon points="${area}" fill="${fill}" />
      <polyline fill="none" stroke="${stroke}" stroke-width="2" points="${line}" />
    </svg>
  `;
}

export function showToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 2400);
}

// Smooth iOS Bottom Sheet Open / Close + Finger-Following Swipe-Down Dismiss
export function openModalSheet(modalEl) {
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

export function closeModalSheet(modalEl, afterClose) {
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

export function attachSheetSwipeDismiss(modalEl, onClose) {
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
      if (e.target.closest("#tvCanvas, .tv-canvas-stage, input[type='range']")) {
        tracking = false;
        return;
      }
      fromHandle = !!e.target.closest(".sheet-drag-zone");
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

  const endDrag = () => {
    if (!tracking) return;
    tracking = false;
    if (!activeDrag) return;
    activeDrag = false;
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = dy / elapsed;
    if (dy > 95 || (dy > 42 && velocity > 0.5)) {
      onClose();
    } else {
      sheet.classList.remove("dragging");
      modalEl.classList.remove("dragging");
      sheet.style.transform = "";
      modalEl.style.opacity = "";
    }
  };

  sheet.addEventListener("touchend", endDrag, { passive: true });
  sheet.addEventListener("touchcancel", endDrag, { passive: true });
}
