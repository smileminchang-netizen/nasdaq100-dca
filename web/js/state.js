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
  general: "해외주식 직투",
  isa: "나무증권 ISA",
  pension: "연금·IRP",
  goal_overseas_direct: "해외주식 직투",
  goal_namu_isa: "나무증권 ISA",
  goal_hanwha_irp: "한화생명 IRP",
  goal_pension_fund: "증권사 연금저축",
  goal_kis_dc: "한국투자 퇴직연금 DC",
};

export function getTaxBucket(accountId) {
  if (!accountId || accountId === "general" || accountId === "goal_overseas_direct") return "general";
  if (accountId === "isa" || accountId === "goal_namu_isa") return "isa";
  if (
    accountId === "pension" ||
    accountId === "goal_hanwha_irp" ||
    accountId === "goal_pension_fund" ||
    accountId === "goal_kis_dc"
  ) {
    return "pension";
  }
  const matched = (state.goals || []).find((g) => g.id === accountId);
  if (matched) {
    if (matched.taxCategory === "isa") return "isa";
    if (["irp", "pension", "dc"].includes(matched.taxCategory)) return "pension";
  }
  return "general";
}

export function getAccountDisplayName(accountId) {
  if (!accountId) return "해외주식 직투";
  const matched = (state.goals || []).find((g) => g.id === accountId);
  if (matched && matched.name) return matched.name.replace(/\s*\([^)]*\)\s*/g, "").trim();
  return ACCOUNT_KO[accountId] || "일반계좌";
}

export function mapLegacyAccountToGoalId(accountId) {
  if (!accountId || accountId === "general") return "goal_overseas_direct";
  if (accountId === "isa") return "goal_namu_isa";
  if (accountId === "pension") return "goal_pension_fund";
  return accountId;
}

export const state = {
  payload: null,
  history90d: [],
  watchlist: [...DEFAULT_WATCHLIST],
  dcaTickers: ["QQQM", "SCHD"],
  dcaRemainderMode: "reserve", // "reserve" (대기현금 이월) | "fill" (잔돈으로 싼 종목 1주 추가)
  targetWeights: {},        // { TICKER: number } custom % weight per DCA item
  useCustomWeights: false,
  autoRecordBuy: true,
  weights: { ...DEFAULT_WEIGHTS },
  currency: "KRW",
  budgetKrw: 1000000,
  reserveKrw: 500000,
  // Navigation Sub-Tabs (Option B Architecture)
  assetsSubTab: "holdings", // "holdings" | "trajectory" | "analytics"
  holdingsAccountFilter: "all", // "all" | goal account id
  exploreSubTab: "overview",// "overview" | "stocks" | "etfs" | "kr"
  strategySubTab: "dca",    // "dca" | "avgcalc" | "backtest"
  dividendSubTab: "income", // "income" | "tax"
  planHorizonYears: 5,
  detailBtYears: 5,
  filterSignal: "all",
  filterSector: "all",
  sortBy: "mcap",
  search: "",
  etfCategory: "all",
  etfSignal: "all",
  etfSort: "score",
  etfSearch: "",
  // Tab 3/4 (SCHD Simulator — decoupled from actual holdings!)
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
  btYears: 10,
  btMixQqq: 60,
  btInitialManwon: 0,
  btMonthlyManwon: 100,
  btFocusStrategy: null,    // null | "smart" | "mix" | "qqq" | "schd"
  // Tab 1 (Assets & Rebalancing)
  holdings: {},             // { TICKER: { qty, avgUsd, avgKrw?, account?: 'general'|'isa'|'pension' } }
  customAssets: [],         // [{ id, name, costKrw, valueKrw, role?: 'defensive'|'growth'|'dividend' }]
  rebalTarget: { growth: 60, dividend: 30, defensive: 10 },
  rebalAddManwon: 100,
  assetPlan: {
    mode: "holdings", // "holdings" (내 보유 종목 과거 5년 데이터 기반) | "manual" (목표 수익률 직접 설정)
    startYm: "",
    initialManwon: null,
    initialKrw: null,
    useCustomInitial: false,
    monthlyAddManwon: 100,
    expectedCagrPct: 10,
    holdingsCagrPct: null,
  },
  assetHistory: [],         // [{ ym, date, actualKrw, costKrw, monthlyDivKrw, fx, auto }]
  dailyAssetLog: [],        // [{ date: 'YYYY-MM-DD', actualKrw, costKrw, pnlKrw, fx, auto }]
  assetTrendTf: "daily",    // "daily" | "weekly" | "monthly"
  goals: [],                // [{ id, name, role, badge, currentManwon, targetManwon, ... }]
  memos: {},
  trades: [],
  // Preferences, Theme & Advanced Analytics State
  themeMode: "light",       // "light" | "dark" | "auto"
  fxCohortPreset: "avg_2y", // "avg_6m" | "avg_1y" | "avg_2y" | "avg_3y" | "avg_5y" | "custom"
  customAvgFx: 1330,
  manualRealizedManwon: 0,
  manualCumDivManwon: "",
  divYtdYear: new Date().getFullYear(),
  divYtdActualKrw: null,
  cgtRealizedYtdManwon: 0,
  pensionPaidManwon: 300,
  irpPaidManwon: 150,
  isaPaidManwon: 600,
  highIncomeTax: false,
  fireMonthlySaveManwon: 150,
  fireGrowthCagrPct: 11,
  fireRetireYieldPct: 4.5,
  fireTargetMonthlyManwon: 250,
  spiderMode: "standard",   // "tight" | "standard" | "deep"
  moverHorizon: "1M",       // "1W" | "1M" | "3M" | "6M"
  calOnlyMine: false,
  crashScenario: "bear2022",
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
  "dcaTickers",
  "dcaRemainderMode",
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
  "btInitialManwon",
  "btMonthlyManwon",
  "holdings",
  "customAssets",
  "rebalTarget",
  "rebalAddManwon",
  "assetPlan",
  "planHorizonYears",
  "assetHistory",
  "dailyAssetLog",
  "assetTrendTf",
  "goals",
  "memos",
  "trades",
  "themeMode",
  "fxCohortPreset",
  "customAvgFx",
  "manualRealizedManwon",
  "manualCumDivManwon",
  "divYtdYear",
  "divYtdActualKrw",
  "cgtRealizedYtdManwon",
  "pensionPaidManwon",
  "irpPaidManwon",
  "isaPaidManwon",
  "highIncomeTax",
  "fireMonthlySaveManwon",
  "fireGrowthCagrPct",
  "fireRetireYieldPct",
  "fireTargetMonthlyManwon",
  "spiderMode",
  "moverHorizon",
  "calOnlyMine",
  "crashScenario",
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
  if (Array.isArray(saved.dcaTickers) && saved.dcaTickers.length) state.dcaTickers = saved.dcaTickers;
  if (saved.dcaRemainderMode === "reserve" || saved.dcaRemainderMode === "fill") state.dcaRemainderMode = saved.dcaRemainderMode;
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
  if (typeof saved.btInitialManwon === "number") state.btInitialManwon = saved.btInitialManwon;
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
  if (typeof saved.planHorizonYears === "number" && [1, 3, 5, 10].includes(saved.planHorizonYears)) {
    state.planHorizonYears = saved.planHorizonYears;
  }
  if (saved.assetPlan && typeof saved.assetPlan === "object") {
    state.assetPlan = {
      mode: saved.assetPlan.mode === "manual" ? "manual" : "holdings",
      startYm: typeof saved.assetPlan.startYm === "string" ? saved.assetPlan.startYm : "",
      initialManwon: saved.assetPlan.initialManwon !== undefined ? saved.assetPlan.initialManwon : null,
      initialKrw: saved.assetPlan.initialKrw !== undefined ? saved.assetPlan.initialKrw : null,
      useCustomInitial: !!saved.assetPlan.useCustomInitial,
      monthlyAddManwon: Number(saved.assetPlan.monthlyAddManwon ?? 100),
      expectedCagrPct: Number(saved.assetPlan.expectedCagrPct ?? 10),
      holdingsCagrPct: saved.assetPlan.holdingsCagrPct ?? null,
    };
  }
  if (Array.isArray(saved.assetHistory)) state.assetHistory = saved.assetHistory;
  if (Array.isArray(saved.dailyAssetLog)) state.dailyAssetLog = saved.dailyAssetLog;
  if (["daily", "weekly", "monthly"].includes(saved.assetTrendTf)) state.assetTrendTf = saved.assetTrendTf;
  if (Array.isArray(saved.goals) && saved.goals.length) state.goals = saved.goals;
  if (saved.memos && typeof saved.memos === "object") state.memos = saved.memos;
  if (Array.isArray(saved.trades)) state.trades = saved.trades;
  if (["light", "dark", "auto"].includes(saved.themeMode)) state.themeMode = saved.themeMode;
  if (typeof saved.fxCohortPreset === "string") state.fxCohortPreset = saved.fxCohortPreset;
  if (typeof saved.customAvgFx === "number" && saved.customAvgFx >= 800) state.customAvgFx = saved.customAvgFx;
  if (typeof saved.manualRealizedManwon === "number") state.manualRealizedManwon = saved.manualRealizedManwon;
  if (saved.manualCumDivManwon !== undefined) state.manualCumDivManwon = saved.manualCumDivManwon;
  const curYr = new Date().getFullYear();
  if (typeof saved.divYtdYear === "number" && saved.divYtdYear === curYr) {
    state.divYtdYear = saved.divYtdYear;
    if (saved.divYtdActualKrw === null || typeof saved.divYtdActualKrw === "number") {
      state.divYtdActualKrw = saved.divYtdActualKrw;
    }
  } else {
    state.divYtdYear = curYr;
    state.divYtdActualKrw = null;
  }
  if (typeof saved.cgtRealizedYtdManwon === "number") state.cgtRealizedYtdManwon = saved.cgtRealizedYtdManwon;
  if (typeof saved.pensionPaidManwon === "number") state.pensionPaidManwon = saved.pensionPaidManwon;
  if (typeof saved.irpPaidManwon === "number") state.irpPaidManwon = saved.irpPaidManwon;
  if (typeof saved.isaPaidManwon === "number") state.isaPaidManwon = saved.isaPaidManwon;
  if (typeof saved.highIncomeTax === "boolean") state.highIncomeTax = saved.highIncomeTax;
  if (typeof saved.fireMonthlySaveManwon === "number") state.fireMonthlySaveManwon = saved.fireMonthlySaveManwon;
  if (typeof saved.fireGrowthCagrPct === "number") state.fireGrowthCagrPct = saved.fireGrowthCagrPct;
  if (typeof saved.fireRetireYieldPct === "number") state.fireRetireYieldPct = saved.fireRetireYieldPct;
  if (typeof saved.fireTargetMonthlyManwon === "number") state.fireTargetMonthlyManwon = saved.fireTargetMonthlyManwon;
  if (["tight", "standard", "deep"].includes(saved.spiderMode)) state.spiderMode = saved.spiderMode;
  if (["1W", "1M", "3M", "6M"].includes(saved.moverHorizon)) state.moverHorizon = saved.moverHorizon;
  if (typeof saved.calOnlyMine === "boolean") state.calOnlyMine = saved.calOnlyMine;
  if (typeof saved.crashScenario === "string") state.crashScenario = saved.crashScenario;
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
    // Clean up legacy phantom SCHD-500 auto-snapshots if user actually has 0 real holdings
    const hasRealHoldings =
      Object.values(state.holdings || {}).some((h) => h && Number(h.qty) > 0) ||
      (state.customAssets || []).some((c) => c && Number(c.valueKrw) > 0);
    if (!hasRealHoldings && Array.isArray(state.assetHistory) && state.assetHistory.length > 0 && state.assetHistory.every((x) => x.auto)) {
      state.assetHistory = [];
      if (state.assetPlan) {
        state.assetPlan.initialManwon = 0;
        state.assetPlan.initialKrw = 0;
      }
      saveLocalState();
    }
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

export function isDarkActive() {
  if (state.themeMode === "dark") return true;
  if (state.themeMode === "auto") {
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  return false;
}

export function applyThemeToDom() {
  const dark = isDarkActive();
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#161b22" : "#ffffff");
}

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
  if (mult >= 2.0) return { short: "강력 매수", full: "강력 매수 추천", emoji: "", cls: "badge-20" };
  if (mult >= 1.5) return { short: "매수 추천", full: "매수 추천", emoji: "", cls: "badge-15" };
  if (mult >= 1.0) return { short: "보통", full: "보통 (정액 적립)", emoji: "", cls: "badge-10" };
  if (mult >= 0.5) return { short: "관망", full: "관망 (속도 조절)", emoji: "", cls: "badge-05" };
  return {
    short: isEtf ? "비추천" : "매수 보류",
    full: isEtf ? "비추천 (과열)" : "매수 보류",
    emoji: "",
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
  const angleDeg = 180 - (s / 100) * 180;
  const rad = (angleDeg * Math.PI) / 180;
  const cx = 110, cy = 92, r = 76;
  const px = (cx + Math.cos(rad) * r).toFixed(1);
  const py = (cy - Math.sin(rad) * r).toFixed(1);
  const dark = isDarkActive();
  const neutral = dark ? "#f3f4f6" : "#191f28";
  const ringStroke = dark ? "#161b22" : "#ffffff";
  const subCol = dark ? "#9ca3af" : "#6b7684";
  const color = s >= 70 ? (dark ? "#34d399" : "#047857") : s >= 45 ? neutral : (dark ? "#f87171" : "#dc2626");
  return `
    <svg viewBox="0 0 220 116" width="224" height="118" style="display:block;">
      <path d="M 34 92 A 76 76 0 0 1 65 31" fill="none" stroke="#dc2626" stroke-width="10" stroke-linecap="round"/>
      <path d="M 70 28 A 76 76 0 0 1 97 17" fill="none" stroke="#f59e0b" stroke-width="10"/>
      <path d="M 102 16.5 A 76 76 0 0 1 118 16.5" fill="none" stroke="#94a3b8" stroke-width="10"/>
      <path d="M 123 17 A 76 76 0 0 1 150 28" fill="none" stroke="#10b981" stroke-width="10"/>
      <path d="M 155 31 A 76 76 0 0 1 186 92" fill="none" stroke="#059669" stroke-width="10" stroke-linecap="round"/>
      <circle cx="${px}" cy="${py}" r="7.5" fill="${color}" stroke="${ringStroke}" stroke-width="3"/>
      <text x="110" y="76" text-anchor="middle" fill="${color}" font-size="28" font-weight="800" letter-spacing="-0.8">${Math.round(s)}</text>
      <text x="110" y="96" text-anchor="middle" fill="${subCol}" font-size="11" font-weight="600">${caption}</text>
      <text x="34" y="110" text-anchor="middle" fill="${subCol}" font-size="10" font-weight="600">탐욕</text>
      <text x="186" y="110" text-anchor="middle" fill="${subCol}" font-size="10" font-weight="600">공포</text>
    </svg>
  `;
}

export function renderMiniSparkline(points) {
  if (!points || points.length < 2) return `<div class="row-spark"></div>`;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const w = 54, h = 26;
  const coords = points.map((v, i) => {
    const x = ((i / (points.length - 1)) * w).toFixed(1);
    const y = (h - 2 - ((v - min) / span) * (h - 4)).toFixed(1);
    return `${x},${y}`;
  });
  const isUp = points[points.length - 1] >= points[0];
  const stroke = isUp ? "#059669" : "#dc2626";
  return `<svg class="row-spark" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(" ")}"/></svg>`;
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
  const stroke = isUp ? "#059669" : "#dc2626";
  const fill = isUp ? "rgba(5,150,105,0.12)" : "rgba(220,38,38,0.12)";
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
      if (e.target.closest("#tvCanvas, .tv-canvas-stage, #tvRsiCanvas, .tv-rsi-panel, input[type='range']")) {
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
