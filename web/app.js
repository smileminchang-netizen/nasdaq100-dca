/* Nasdaq-100 DCA, Core ETFs & SCHD Dividend PWA (KRW + USD dual display) */

const STORAGE_KEY = "n100_schd_state_v2";
const DEFAULT_WATCHLIST = ["NVDA", "MSFT", "AAPL", "GOOGL", "AMZN", "META", "AVGO", "COST"];
const DEFAULT_WEIGHTS = { quality: 35, fear: 20, price: 25, popularity: 20 };
const SCHD_TIERS = [10, 50, 100, 300, 500, 1000, 2000, 3000, 5000, 10000];

const state = {
  payload: null,
  watchlist: [...DEFAULT_WATCHLIST],
  weights: { ...DEFAULT_WEIGHTS },
  currency: "KRW",        // "KRW" (원화 우선 + 달러 병기) | "USD" (달러 우선 + 원화 병기)
  budgetKrw: 1000000,     // 1회 정기 예산 (원화 기준 저장)
  reserveKrw: 500000,     // 보유 공포 총알 (원화 기준 저장)
  filterSignal: "all",
  sortBy: "total",
  search: "",
  schdShares: 500,
  schdTaxMode: "after",   // "after" (15% US withholding) | "before"
  fxRate: 1333.17,
  fxUserEdited: false,
  goalMonthlyManwon: 100,
  taxThresholdManwon: 2000,
  otherFinIncomeManwon: 0,
};

// ---------------------------------------------------------------------------
// Persistence & Dual-Currency Formatting
// ---------------------------------------------------------------------------

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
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
  } catch (_) {}
}

function saveLocalState() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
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
      })
    );
  } catch (_) {}
}

const getFx = () => (state.fxRate > 0 ? state.fxRate : 1350);

const fmtUsd = (n, d = 2) =>
  "$" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

const fmtKrw = (n) => "₩" + Math.round(Number(n || 0)).toLocaleString("ko-KR");

function fmtKrwCompact(n) {
  const v = Math.round(Number(n || 0));
  if (v >= 100000000) return (v / 100000000).toFixed(2) + "억";
  if (v >= 10000) return Math.round(v / 10000).toLocaleString("ko-KR") + "만";
  return v.toLocaleString("ko-KR") + "원";
}

function fmtPricePair(usdPrice) {
  const krw = usdPrice * getFx();
  if (state.currency === "KRW") {
    return { primary: fmtKrw(krw), secondary: fmtUsd(usdPrice, 2) };
  }
  return { primary: fmtUsd(usdPrice, 2), secondary: fmtKrw(krw) };
}

function fmtAmountPairFromKrw(krwAmount) {
  const usd = krwAmount / getFx();
  if (state.currency === "KRW") {
    return { primary: fmtKrw(krwAmount), secondary: fmtUsd(usd, 0) };
  }
  return { primary: fmtUsd(usd, 0), secondary: fmtKrw(krwAmount) };
}

function badgeClass(mult) {
  if (mult >= 2.0) return "badge-20";
  if (mult >= 1.5) return "badge-15";
  if (mult >= 1.0) return "badge-10";
  if (mult >= 0.5) return "badge-05";
  return "badge-00";
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 2200);
}

function switchTab(tab) {
  const titles = {
    home: "오늘의 분할매수",
    explore: "나스닥 100 랭킹",
    schd: "SCHD 월 배당금",
    settings: "내 투자 기준",
  };
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tab}`));
  document.getElementById("headerTitle").textContent = titles[tab] || "";
  window.scrollTo({ top: 0, behavior: "instant" });
}

// ---------------------------------------------------------------------------
// Core Client-Side Scoring Engine (matches Python engine/scoring.py)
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
  if (flags.length >= 2) {
    return {
      ...stock,
      liveTotal: totalScore,
      liveMult: 0.0,
      liveSignal: "매수 보류",
      liveEmoji: "🔴",
      liveCapReason: `과락 경고 ${flags.length}건 발동`,
    };
  }

  let mult = 0.0;
  let signal = "매수 보류";
  let emoji = "🔴";
  if (totalScore >= 80) {
    mult = 2.0; signal = "적극 매수"; emoji = "🔥";
  } else if (totalScore >= 65) {
    mult = 1.5; signal = "비중 확대"; emoji = "🟢";
  } else if (totalScore >= 45) {
    mult = 1.0; signal = "정액 매수"; emoji = "⚪";
  } else if (totalScore >= 30) {
    mult = 0.5; signal = "속도 조절"; emoji = "🟡";
  }

  let capReason = null;
  if (flags.length === 1 && mult > 0.5) {
    mult = 0.5; signal = "속도 조절"; emoji = "🟡";
    capReason = "Red Flag 1건으로 0.5x 상한 적용";
  } else if (stock.quality_100 < 40 && mult > 0.5) {
    mult = 0.5; signal = "속도 조절"; emoji = "🟡";
    capReason = "펀더멘털 점수 미달(40점 미만)으로 0.5x 상한 적용";
  }

  return {
    ...stock,
    liveTotal: totalScore,
    liveMult: mult,
    liveSignal: signal,
    liveEmoji: emoji,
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
      signal: s.liveSignal,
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
// Renderers
// ---------------------------------------------------------------------------

function renderCurrencyUI() {
  const btn = document.getElementById("currencyToggleBtn");
  btn.textContent = state.currency === "KRW" ? "₩ 원화 우선" : "$ 달러 우선";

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

function renderMacro(evaluated) {
  const m = state.payload.macro;
  document.getElementById("macroVxn").textContent = Number(m.vxn).toFixed(1);
  document.getElementById("macroFg").textContent = Number(m.cnn_fear_greed).toFixed(0);
  const qGapPct = (m.qqq_ma200_gap * 100).toFixed(1);
  document.getElementById("macroQqq").textContent = (m.qqq_ma200_gap >= 0 ? "+" : "") + qGapPct + "%";

  const fear100 = evaluated.length ? evaluated[0].fear_100 : 50;
  document.getElementById("fearScoreText").textContent = Math.round(fear100);
  document.getElementById("fearThumb").style.left = `${Math.max(4, Math.min(96, fear100))}%`;

  const lbl = document.getElementById("macroLabel");
  if (fear100 >= 70) {
    lbl.textContent = "🔥 공포 할인 구간";
    lbl.className = "badge badge-15";
  } else if (fear100 >= 45) {
    lbl.textContent = "⚪ 중립 구간";
    lbl.className = "badge badge-10";
  } else {
    lbl.textContent = "🟡 탐욕 과열 주의";
    lbl.className = "badge badge-05";
  }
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
      return `
        <div class="etf-row" data-etf="${e.ticker}">
          <div>
            <div class="ticker-code">
              ${e.ticker}
              <span class="${chgCls}" style="font-size:11px; font-weight:700; margin-left:4px;">${chgStr}</span>
            </div>
            <div class="ticker-name">${e.label}</div>
            <div class="etf-meta">고점대비 ${ddPct}% · RSI ${Math.round(e.rsi_14)}${yldStr}</div>
          </div>
          <div class="etf-right">
            <div>
              <div class="score-pill">${px.primary}</div>
              <div class="price-sub">${px.secondary}</div>
            </div>
            <span class="badge ${badgeClass(e.multiplier)}">${e.signal_emoji} ${e.multiplier.toFixed(1)}x</span>
          </div>
        </div>
      `;
    })
    .join("");
}

function stockRowHtml(s) {
  const starred = state.watchlist.includes(s.ticker);
  const px = fmtPricePair(s.price);
  return `
    <div class="stock-row" data-ticker="${s.ticker}">
      <div class="stock-left">
        <button class="star-btn" data-star="${s.ticker}" type="button" aria-label="관심종목">${starred ? "★" : "☆"}</button>
        <div>
          <div class="ticker-code">${s.ticker} <span class="price-sub">${px.primary}</span></div>
          <div class="ticker-name">${s.name} · ${px.secondary}</div>
        </div>
      </div>
      <div class="stock-right">
        <div>
          <div class="score-pill">${s.liveTotal.toFixed(1)}점</div>
          <div class="price-sub">Q${Math.round(s.quality_100)} · P${Math.round(s.price_100)}</div>
        </div>
        <span class="badge ${badgeClass(s.liveMult)}">${s.liveEmoji} ${s.liveMult.toFixed(1)}x</span>
      </div>
    </div>
  `;
}

function renderHome(evaluated) {
  renderMacro(evaluated);
  renderEtfs();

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
          <span class="badge ${badgeClass(o.mult)}" style="margin-left:6px; font-size:11px;">${o.emoji} ${o.mult.toFixed(1)}x</span>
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

function renderExplore(evaluated) {
  const q = state.search.trim().toLowerCase();
  let list = evaluated.filter((s) => {
    if (state.filterSignal !== "all" && s.liveMult.toFixed(1) !== state.filterSignal) return false;
    if (q && !s.ticker.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q)) return false;
    return true;
  });

  list.sort((a, b) => {
    if (state.sortBy === "quality") return b.quality_100 - a.quality_100;
    if (state.sortBy === "price") return b.price_100 - a.price_100;
    if (state.sortBy === "popularity") return b.popularity_100 - a.popularity_100;
    if (state.sortBy === "ticker") return a.ticker.localeCompare(b.ticker);
    return b.liveMult - a.liveMult || b.liveTotal - a.liveTotal;
  });

  document.getElementById("exploreCount").textContent = `${list.length}종목`;
  document.getElementById("exploreList").innerHTML = list.length
    ? list.map(stockRowHtml).join("")
    : `<div class="muted" style="font-size:13px; text-align:center; padding:18px;">조건에 맞는 종목이 없습니다.</div>`;
}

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

  // Header card (per share: exact KRW + USD)
  document.getElementById("schdYieldBadge").textContent = `연 ${Number(schd.dividend_yield_pct || 0).toFixed(2)}%`;
  document.getElementById("schdPriceKrw").textContent = fmtKrw(price * fx);
  document.getElementById("schdPrice").textContent = fmtUsd(price, 2);
  document.getElementById("schdAnnualKrw").textContent = fmtKrw(annualPerShare * fx);
  document.getElementById("schdAnnualPerShare").textContent = fmtUsd(annualPerShare, 4);
  document.getElementById("schdMonthlyKrw").textContent = fmtKrw(monthlyPerShare * fx);
  document.getElementById("schdMonthlyPerShare").textContent = fmtUsd(monthlyPerShare, 4);
  document.getElementById("schdQuarterAvg").textContent = `분기 평균: ${fmtKrw(quarterlyPerShare * fx)} (${fmtUsd(quarterlyPerShare, 4)})`;
  document.getElementById("schdKrwPerShare").textContent = `1주당 세후 월 ${fmtKrw(monthlyPerShare * afterRate * fx)}`;

  // My holdings calculations (EXACT KRW + USD)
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

  // Goal reverse calculator (exact KRW)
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

  // Financial Income Comprehensive Taxation (2,000만원 gross threshold)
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
    badgeEl.textContent = "⚠️ 종합과세 초과";
    badgeEl.className = "badge badge-00";
    pctEl.className = "text-red";
    barEl.style.background = "#ef4444";
    const excessKrw = totalGrossFinIncomeKrw - thresholdKrw;
    const excessShares = shares - maxSafeShares;
    document.getElementById("taxRemainSummary").innerHTML =
      `<strong class="text-red">기준 초과 (+${fmtKrw(excessKrw)})</strong> · 한도 대비 <strong>${excessShares.toLocaleString()}주 초과</strong> 상태입니다. 초과분은 ISA/연금계좌 분산이나 절세 전략을 검토하세요.`;
  } else if (isWarn) {
    badgeEl.textContent = "🟡 한도 근접";
    badgeEl.className = "badge badge-05";
    pctEl.className = "text-amber";
    barEl.style.background = "#f59e0b";
    const leftShares = Math.max(0, maxSafeShares - shares);
    document.getElementById("taxRemainSummary").innerHTML =
      `기준선까지 <strong class="text-amber">${fmtKrw(thresholdKrw - totalGrossFinIncomeKrw)} 여유</strong> · SCHD 약 <strong>${leftShares.toLocaleString()}주</strong> 추가 매수 가능`;
  } else {
    badgeEl.textContent = "🟢 안전 구간";
    badgeEl.className = "badge badge-15";
    pctEl.className = "text-green";
    barEl.style.background = "#22c55e";
    const leftShares = Math.max(0, maxSafeShares - shares);
    document.getElementById("taxRemainSummary").innerHTML =
      `기준선까지 <strong class="text-green">${fmtKrw(thresholdKrw - totalGrossFinIncomeKrw)} 여유</strong> · SCHD 약 <strong>${leftShares.toLocaleString()}주</strong> 더 보유 가능 (1주당 연 세전 ${fmtKrw(perShareAnnualGrossKrw)})`;
  }

  // Tier table (10 ~ 10,000 shares)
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

  // Recent 4 quarterly payouts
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

function openEtfDetail(ticker) {
  if (ticker === "SCHD") {
    switchTab("schd");
    return;
  }
  const e = ((state.payload && state.payload.etfs) || []).find((x) => x.ticker === ticker);
  if (!e) return;
  const px = fmtPricePair(e.price);
  const ddPct = (e.drawdown_52w * 100).toFixed(1);
  const maPct = (e.ma200_gap * 100).toFixed(1);

  document.getElementById("detailBody").innerHTML = `
    <div style="margin-bottom:14px;">
      <div style="font-size:22px; font-weight:900;">${e.ticker} <span style="font-size:15px; color:var(--accent); font-weight:700;">${px.primary}</span></div>
      <div style="font-size:12px; color:var(--muted);">${e.label} · ${px.secondary}</div>
    </div>

    <div style="display:flex; align-items:center; justify-content:space-between; background:var(--surface-2); border-radius:14px; padding:12px 14px; margin-bottom:14px;">
      <div>
        <div class="muted" style="font-size:11px;">ETF 분할매수 점수</div>
        <div style="font-size:26px; font-weight:900;">${e.dca_score.toFixed(1)}<span style="font-size:13px; color:var(--muted);"> / 100</span></div>
      </div>
      <span class="badge ${badgeClass(e.multiplier)}" style="font-size:15px; padding:7px 14px;">${e.signal_emoji} ${e.signal} (${e.multiplier.toFixed(1)}x)</span>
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
  document.getElementById("detailModal").classList.add("open");
}

function openStockDetail(ticker) {
  const s = getEvaluatedStocks().find((x) => x.ticker === ticker);
  if (!s) return;
  const starred = state.watchlist.includes(s.ticker);
  const bd = s.breakdown || {};
  const px = fmtPricePair(s.price);

  const axisBar = (label, val, color) => `
    <div class="bar-row">
      <div class="bar-head"><span>${label}</span><strong>${Math.round(val)} / 100</strong></div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, val)}%; background:${color};"></div></div>
    </div>
  `;

  const flagHtml =
    s.red_flags && s.red_flags.length
      ? `<div class="flag-box"><strong>⚠️ Red Flag 경고 (${s.red_flags.length}건)</strong><br/>${s.red_flags.join(" · ")}</div>`
      : "";

  const capHtml = s.liveCapReason
    ? `<div class="flag-box" style="background:rgba(245,158,11,0.14); border-color:rgba(245,158,11,0.35); color:#fcd34d;">🛡️ ${s.liveCapReason}</div>`
    : "";

  document.getElementById("detailBody").innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:14px;">
      <div>
        <div style="font-size:22px; font-weight:900;">${s.ticker} <span style="font-size:15px; color:var(--accent); font-weight:700;">${px.primary}</span></div>
        <div style="font-size:12px; color:var(--muted);">${s.name} · ${px.secondary} · ${s.sector}</div>
      </div>
      <button class="secondary-btn" id="modalStarBtn" data-ticker="${s.ticker}" type="button">${starred ? "★ 관심중" : "☆ 관심추가"}</button>
    </div>

    <div style="display:flex; align-items:center; justify-content:space-between; background:var(--surface-2); border-radius:14px; padding:12px 14px; margin-bottom:14px;">
      <div>
        <div class="muted" style="font-size:11px;">현재 기준 종합 점수</div>
        <div style="font-size:26px; font-weight:900;">${s.liveTotal.toFixed(1)}<span style="font-size:13px; color:var(--muted);"> / 100</span></div>
      </div>
      <span class="badge ${badgeClass(s.liveMult)}" style="font-size:15px; padding:7px 14px;">${s.liveEmoji} ${s.liveSignal} (${s.liveMult.toFixed(1)}x)</span>
    </div>

    ${flagHtml}
    ${capHtml}

    <div class="reason-box">
      <strong>핵심 요약</strong>
      <ul>${(s.summary_reasons || ["무난한 분할매수 구간"]).map((r) => `<li>${r}</li>`).join("")}</ul>
    </div>

    <div style="margin-bottom:14px;">
      ${axisBar("① 펀더멘털 & 재투자", s.quality_100, "#38bdf8")}
      ${axisBar("② 시장 공포 타이밍", s.fear_100, "#a78bfa")}
      ${axisBar("③ 가격 매력 & 눌림목", s.price_100, "#22c55e")}
      ${axisBar("④ 인기 & 과열 해소", s.popularity_100, "#f59e0b")}
    </div>

    <div class="muted" style="font-size:11px; margin-bottom:6px; font-weight:700;">세부 항목 배점 상세</div>
    <div class="breakdown-grid">
      <div class="bd-item"><span class="muted">매출 성장</span><strong>${bd.rev_growth_pts ?? "-"} / 6</strong></div>
      <div class="bd-item"><span class="muted">영업이익 성장</span><strong>${bd.oi_growth_pts ?? "-"} / 6</strong></div>
      <div class="bd-item"><span class="muted">영업이익률</span><strong>${bd.opm_pts ?? "-"} / 5</strong></div>
      <div class="bd-item"><span class="muted">FCF 마진</span><strong>${bd.fcf_margin_pts ?? "-"} / 6</strong></div>
      <div class="bd-item"><span class="muted">재투자(CapEx+R&D)</span><strong>${bd.reinvestment_pts ?? "-"} / 5</strong></div>
      <div class="bd-item"><span class="muted">재투자효율(ROIC)</span><strong>${bd.roic_pts ?? "-"} / 7</strong></div>
      <div class="bd-item"><span class="muted">52주 낙폭</span><strong>${bd.drawdown_pts ?? "-"} / 10</strong></div>
      <div class="bd-item"><span class="muted">자체 3년 PER밴드</span><strong>${bd.pe_band_pts ?? "-"} / 10</strong></div>
      <div class="bd-item"><span class="muted">PEG 비율</span><strong>${bd.peg_pts ?? "-"} / 5</strong></div>
      <div class="bd-item"><span class="muted">RSI 과열역산</span><strong>${bd.rsi_pts ?? "-"} / 6</strong></div>
    </div>
  `;

  document.getElementById("modalStarBtn").onclick = () => {
    toggleWatchlist(s.ticker);
    openStockDetail(s.ticker);
  };
  document.getElementById("detailModal").classList.add("open");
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
}

function renderAll() {
  renderCurrencyUI();
  syncSettingsUI();
  if (!state.payload) return;
  const evaluated = getEvaluatedStocks();
  renderHome(evaluated);
  renderExplore(evaluated);
  renderSchd();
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
    if (forceReload) showToast("최신 데이터로 갱신했습니다");
  } catch (err) {
    document.getElementById("lastUpdated").textContent = "데이터 로드 실패 (오프라인 확인)";
    console.error(err);
  }
}

function bindEvents() {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Global KRW / USD toggle
  document.getElementById("currencyToggleBtn").addEventListener("click", () => {
    state.currency = state.currency === "KRW" ? "USD" : "KRW";
    saveLocalState();
    renderAll();
    showToast(state.currency === "KRW" ? "원화(₩) 우선 표시로 전환" : "달러($) 우선 표시로 전환");
  });

  document.getElementById("refreshBtn").addEventListener("click", () => fetchData(true));

  // Budget & reserve inputs (automatically synced to KRW/USD mode)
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
    const pair = fmtAmountPairFromKrw(state.reserveKrw);
    showToast(`공포 총알 잔액이 ${pair.primary}로 반영되었습니다`);
  });

  // Delegated clicks
  document.body.addEventListener("click", (e) => {
    const starBtn = e.target.closest("[data-star]");
    if (starBtn) {
      e.stopPropagation();
      toggleWatchlist(starBtn.dataset.star);
      return;
    }
    const etfRow = e.target.closest(".etf-row[data-etf]");
    if (etfRow) {
      openEtfDetail(etfRow.dataset.etf);
      return;
    }
    const row = e.target.closest(".stock-row[data-ticker]");
    if (row) {
      openStockDetail(row.dataset.ticker);
      return;
    }
    const tierRow = e.target.closest("tr[data-tier-shares]");
    if (tierRow) {
      state.schdShares = Number(tierRow.dataset.tierShares);
      document.getElementById("schdSharesInput").value = state.schdShares;
      saveLocalState();
      renderSchd();
      showToast(`SCHD 보유량을 ${state.schdShares.toLocaleString()}주로 변경`);
    }
  });

  const modal = document.getElementById("detailModal");
  document.getElementById("closeModalBtn").addEventListener("click", () => modal.classList.remove("open"));
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.remove("open");
  });

  // Explore search / sort / filter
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
      document.querySelectorAll("#signalFilterRow .chip").forEach((b) => b.classList.toggle("active", b === btn));
      renderExplore(getEvaluatedStocks());
    });
  });

  // SCHD & Global FX controls
  const sharesInput = document.getElementById("schdSharesInput");
  const fxInput = document.getElementById("fxInput");
  const settingsFxInput = document.getElementById("settingsFxInput");
  const goalInput = document.getElementById("goalMonthlyKrwInput");
  const taxThresholdInput = document.getElementById("taxThresholdInput");
  const otherFinInput = document.getElementById("otherFinIncomeInput");
  sharesInput.value = state.schdShares;
  goalInput.value = state.goalMonthlyManwon;
  taxThresholdInput.value = state.taxThresholdManwon;
  otherFinInput.value = state.otherFinIncomeManwon;

  sharesInput.addEventListener("input", () => {
    state.schdShares = Math.max(0, Number(sharesInput.value) || 0);
    saveLocalState();
    renderSchd();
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

  document.querySelectorAll("#schdPresets .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.schdShares = Number(btn.dataset.shares);
      sharesInput.value = state.schdShares;
      saveLocalState();
      renderSchd();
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
