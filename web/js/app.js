/* N100 Terminal v2.0 — Main Application Entry (ES Modules) */

import {
  STORAGE_KEY,
  DEFAULT_WEIGHTS,
  SCHD_TIERS,
  SECTOR_KO,
  ETF_CAT_KO,
  ACCOUNT_KO,
  getTaxBucket,
  getAccountDisplayName,
  mapLegacyAccountToGoalId,
  state,
  loadLocalState,
  saveLocalState,
  applySavedObject,
  getFx,
  fmtUsd,
  fmtKrw,
  fmtKrwCompact,
  fmtPricePair,
  fmtAmountPairFromKrw,
  signalMeta,
  renderDeltaBadge,
  renderTvSpeedometer,
  renderMiniSparkline,
  showToast,
  openModalSheet,
  closeModalSheet,
  attachSheetSwipeDismiss,
  isDarkActive,
  applyThemeToDom,
} from "./state.js";

import { renderInsights } from "./insights.js?v=42";
import { renderGoals, ensureGoalsInitialized, computeAutoScheduleStatus } from "./goals.js?v=42";
import { renderBriefing, markBriefingRead } from "./briefing.js?v=45";

import {
  getEvaluatedStocks,
  getEvaluatedEtfs,
  getUnifiedTrackableMap,
  computeAllocationKrw,
  classifyAssetRole,
  computeCashflowRebalance,
} from "./scoring.js?v=26";

import {
  tvChartShellHtml,
  destroyActiveChart,
  fetchFinnhubLivePrice,
  refreshLiveQuotesBatch,
  restartLivePolling,
  mountTradingViewChart,
} from "./chart.js";

import { runPortfolioBacktest, renderBacktestSvg, attachBacktestScrub } from "./backtest.js?v=37";

import {
  todayLocalIso,
  autoRecordDailySnapshot,
  buildAssetTrendSeries,
  renderAssetTrendSvg,
  attachTrendScrub,
  upsertManualDailySnapshot,
  deleteDailySnapshot,
} from "./tracker.js?v=37";

import {
  encodeTransferCode,
  decodeTransferCode,
  uploadStateToGist,
  downloadStateFromGist,
  importBrokerageCsvText,
} from "./sync.js";

const APP_VERSION = "__APP_VERSION__";

// ---------------------------------------------------------------------------
// Tab & Sub-Tab Navigation (Option B: 내 자산 / 시장·탐색 / 매수·리밸런싱 / 배당·절세)
// ---------------------------------------------------------------------------

function getHeaderTitleForTab(tab) {
  if (tab === "assets") return "내 자산";
  if (tab === "explore") {
    const map = {
      overview: "시장 · 관심",
      stocks: "나스닥 100",
      etfs: "미국 ETF",
      kr: "국내 · 연금ETF",
    };
    return map[state.exploreSubTab] || "시장 · 탐색";
  }
  if (tab === "strategy") {
    const map = {
      dca: "분할매수",
      avgcalc: "물타기 계산기",
      backtest: "미래 예측 · FIRE",
    };
    return map[state.strategySubTab] || "매수 · 전략";
  }
  if (tab === "briefing") return "브리핑";
  return "내 자산";
}

function switchTab(tab) {
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
  const panel = document.getElementById(`tab-${tab}`);
  if (panel) panel.classList.add("active");
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.getElementById("headerTitle").textContent = getHeaderTitleForTab(tab);
  window.scrollTo({ top: 0, behavior: "instant" });
  if (tab === "strategy") {
    refreshBacktestUI();
  }
  if (tab === "briefing") {
    markBriefingRead();
    renderBriefing();
  }
}

function switchAssetsSubTab(asub) {
  const valid = ["holdings", "trajectory", "analytics"];
  state.assetsSubTab = valid.includes(asub) ? asub : "holdings";
  document.querySelectorAll("#assetsSubTabToggle button").forEach((b) => {
    b.classList.toggle("active", b.dataset.asub === state.assetsSubTab);
  });
  valid.forEach((k) => {
    const el = document.getElementById(`assets-sub-${k}`);
    if (el) el.classList.toggle("active", k === state.assetsSubTab);
  });
}

function switchExploreSubTab(subtab) {
  const valid = ["overview", "stocks", "etfs", "kr"];
  state.exploreSubTab = valid.includes(subtab) ? subtab : "overview";
  document.querySelectorAll("#exploreSubTabToggle button").forEach((b) => {
    b.classList.toggle("active", b.dataset.subtab === state.exploreSubTab);
  });
  valid.forEach((k) => {
    const el = document.getElementById(`explore-sub-${k}`);
    if (el) el.classList.toggle("active", k === state.exploreSubTab);
  });

  const activeNav = document.querySelector(".nav-item.active");
  if (activeNav && activeNav.dataset.tab === "explore") {
    document.getElementById("headerTitle").textContent = getHeaderTitleForTab("explore");
  }
}

function switchStrategySubTab(ssub) {
  const valid = ["dca", "avgcalc", "backtest"];
  state.strategySubTab = valid.includes(ssub) ? ssub : "dca";
  document.querySelectorAll("#strategySubTabToggle button").forEach((b) => {
    b.classList.toggle("active", b.dataset.ssub === state.strategySubTab);
  });
  valid.forEach((k) => {
    const el = document.getElementById(`strategy-sub-${k}`);
    if (el) el.classList.toggle("active", k === state.strategySubTab);
  });
  if (state.strategySubTab === "backtest") refreshBacktestUI();

  const activeNav = document.querySelector(".nav-item.active");
  if (activeNav && activeNav.dataset.tab === "strategy") {
    document.getElementById("headerTitle").textContent = getHeaderTitleForTab("strategy");
  }
}

function switchDividendSubTab(dsub) {
  state.dividendSubTab = dsub === "tax" ? "tax" : "income";
  document.querySelectorAll("#dividendSubTabToggle button").forEach((b) => {
    b.classList.toggle("active", b.dataset.dsub === state.dividendSubTab);
  });
  const pInc = document.getElementById("dividend-sub-income");
  const pTax = document.getElementById("dividend-sub-tax");
  if (pInc) pInc.classList.toggle("active", state.dividendSubTab === "income");
  if (pTax) pTax.classList.toggle("active", state.dividendSubTab === "tax");

  const activeNav = document.querySelector(".nav-item.active");
  if (activeNav && activeNav.dataset.tab === "dividend") {
    document.getElementById("headerTitle").textContent = getHeaderTitleForTab("dividend");
  }
}

// ---------------------------------------------------------------------------
// Currency & Header UI
// ---------------------------------------------------------------------------

function renderCurrencyUI() {
  applyThemeToDom();
  const thBtn = document.getElementById("themeToggleBtn");
  if (thBtn) {
    const dark = isDarkActive();
    thBtn.innerHTML = dark
      ? `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`
      : `<svg viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
  }
  document.querySelectorAll("#themeModeToggle button").forEach((b) => {
    b.classList.toggle("active", b.dataset.themeOpt === (state.themeMode || "light"));
  });
  document.getElementById("currencyToggleBtn").textContent = state.currency === "KRW" ? "KRW" : "USD";
  document.body.classList.toggle("zen-mode", !!state.zenMode);
  const zenBtn = document.getElementById("zenToggleBtn");
  if (zenBtn) {
    zenBtn.innerHTML = state.zenMode
      ? `<svg viewBox="0 0 24 24"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 5c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`
      : `<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
  }

  const fx = getFx();
  document.getElementById("allocFxLabel").textContent = `환율 ₩${Math.round(fx).toLocaleString()}/$`;

  const budgetEl = document.getElementById("budgetInput");
  const reserveEl = document.getElementById("reserveInput");
  if (state.currency === "KRW") {
    document.getElementById("budgetLabel").textContent = "1회 정기 예산 (₩ 원)";
    document.getElementById("reserveLabel").textContent = "대기 현금 · 공포 총알 (₩ 원)";
    budgetEl.step = "50000";
    reserveEl.step = "50000";
    if (document.activeElement !== budgetEl) budgetEl.value = Math.round(state.budgetKrw);
    if (document.activeElement !== reserveEl) reserveEl.value = Math.round(state.reserveKrw);
  } else {
    document.getElementById("budgetLabel").textContent = "1회 정기 예산 ($ USD)";
    document.getElementById("reserveLabel").textContent = "대기 현금 · 공포 총알 ($ USD)";
    budgetEl.step = "50";
    reserveEl.step = "50";
    if (document.activeElement !== budgetEl) budgetEl.value = Math.round(state.budgetKrw / fx);
    if (document.activeElement !== reserveEl) reserveEl.value = Math.round(state.reserveKrw / fx);
  }
}

// ---------------------------------------------------------------------------
// Tab 1: Home (Macro, ETF Summary, Movers, Heatmap, Unified DCA, Watchlist)
// ---------------------------------------------------------------------------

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

  const adv = evaluated.filter((s) => (s.day_change_pct || 0) > 0).length;
  const dec = evaluated.filter((s) => (s.day_change_pct || 0) < 0).length;
  document.getElementById("breadthAdvDec").innerHTML =
    `<span class="text-green">상승 ${adv}</span> · <span class="text-red">하락 ${dec}</span>`;

  const buckets = [
    { mult: 2.0, label: "강력매수", color: "#059669" },
    { mult: 1.5, label: "매수추천", color: "#10b981" },
    { mult: 1.0, label: "보통", color: "#94a3b8" },
    { mult: 0.5, label: "관망", color: "#f59e0b" },
    { mult: 0.0, label: "보류", color: "#dc2626" },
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

function etfRowHtml(e, showStar = true) {
  const starred = state.watchlist.includes(e.ticker);
  const px = fmtPricePair(e.price);
  const ddPct = ((e.drawdown_52w || 0) * 100).toFixed(1);
  const chg = Number(e.day_change_pct || 0);
  const chgCls = chg >= 0 ? "text-green" : "text-red";
  const chgStr = `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%`;
  const yldStr = e.dividend_yield_pct > 0 ? ` · 배당 ${Number(e.dividend_yield_pct).toFixed(2)}%` : "";
  const catLabel = ETF_CAT_KO[e.category] || "ETF";
  const deltaHtml = renderDeltaBadge(e.score_delta);
  const starHtml = showStar
    ? `<button class="star-btn ${starred ? "starred" : ""}" data-star="${e.ticker}" type="button" aria-label="관심 ETF">${starred ? "★" : "☆"}</button>`
    : "";

  return `
    <div class="etf-row" data-etf="${e.ticker}">
      <div class="stock-left">
        ${starHtml}
        <div style="min-width:0; flex:1;">
          <div class="ticker-code">
            ${e.ticker}
            <span class="etf-cat-pill">${catLabel}</span>
            <span class="${chgCls}" style="font-size:11px; font-weight:700; margin-left:4px;">${chgStr}</span>
          </div>
          <div class="ticker-name">${e.name}</div>
          <div class="etf-meta">점수 ${e.liveTotal.toFixed(0)}${deltaHtml} · 고점대비 ${ddPct}% · RSI ${Math.round(e.rsi_14 || 50)}${yldStr}</div>
        </div>
      </div>
      ${renderMiniSparkline(e.sparkline_1y)}
      <div class="etf-right">
        <div>
          <div class="score-pill">${px.primary}</div>
          <div class="price-sub">${px.secondary}</div>
        </div>
        <span class="badge ${e.liveBadgeCls}">${e.liveShort}</span>
      </div>
    </div>
  `;
}

function renderHomeEtfs(etfs) {
  const pillEl = document.getElementById("homeEtfPillBar");
  const listEl = document.getElementById("etfSummaryList");
  const goBtn = document.getElementById("goAllEtfsBtn");
  if (goBtn) goBtn.textContent = `미국 ETF ${etfs.length}종 보기 →`;

  if (!etfs.length) {
    if (pillEl) pillEl.innerHTML = "";
    if (listEl) listEl.innerHTML = `<div class="muted" style="font-size:12px; padding:8px;">ETF 데이터를 불러오는 중입니다.</div>`;
    return;
  }

  const buyCnt = etfs.filter((e) => e.liveMult >= 1.5).length;
  const holdCnt = etfs.filter((e) => e.liveMult === 1.0).length;
  const avoidCnt = etfs.filter((e) => e.liveMult <= 0.5).length;

  if (pillEl) {
    pillEl.innerHTML = `
      <span class="badge badge-15">ETF 매수 ${buyCnt}</span>
      <span class="badge badge-10">보통 ${holdCnt}</span>
      <span class="badge ${avoidCnt > 0 ? "badge-00" : "badge-10"}">관망 ${avoidCnt}</span>
    `;
  }

  if (!listEl) return;

  const preferredOrder = ["QQQM", "QQQ", "VOO", "SCHD", "SOXX", "JEPQ", "TLT"];
  const picked = [];
  preferredOrder.forEach((tk) => {
    const found = etfs.find((e) => e.ticker === tk);
    if (found && picked.length < 5) picked.push(found);
  });
  etfs.forEach((e) => {
    if (picked.length < 5 && !picked.includes(e)) picked.push(e);
  });

  listEl.innerHTML = picked.map((e) => etfRowHtml(e, true)).join("");
}

function renderMoversAndHeatmap(evaluated) {
  const sortedByChg = [...evaluated].sort((a, b) => (b.day_change_pct || 0) - (a.day_change_pct || 0));
  const gainers = sortedByChg.slice(0, 3);
  const losers = sortedByChg.slice(-3).reverse();

  const moverHtml = (s, isUp) => `
    <div class="mover-item" data-ticker="${s.ticker}">
      <div>
        <div style="font-size:13.5px; font-weight:800; color:var(--text-strong);">${s.ticker}</div>
        <div class="price-sub">${s.liveShort}</div>
      </div>
      <div style="text-align:right;">
        <div class="${isUp ? "text-green" : "text-red"}" style="font-size:13.5px; font-weight:800;">
          ${s.day_change_pct >= 0 ? "+" : ""}${(s.day_change_pct || 0).toFixed(2)}%
        </div>
        <div class="price-sub">${fmtPricePair(s.price).primary}</div>
      </div>
    </div>
  `;

  document.getElementById("topGainersList").innerHTML = gainers.map((s) => moverHtml(s, true)).join("");
  document.getElementById("topLosersList").innerHTML = losers.map((s) => moverHtml(s, false)).join("");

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
          ? "#d1fae5"
          : x.avgChg >= 0
          ? "#ecfdf5"
          : x.avgChg > -0.8
          ? "#fef2f2"
          : "#fee2e2";
      const border = x.avgChg >= 0 ? "#a7f3d0" : "#fecaca";
      const chgCls = x.avgChg >= 0 ? "text-green" : "text-red";
      return `
        <div class="heatmap-tile" data-sector="${x.sec}" style="background:${bg}; border-color:${border};">
          <div class="heatmap-name">${x.ko} <span class="muted" style="font-weight:500;">${x.count}</span></div>
          <div class="heatmap-meta">
            <span class="${chgCls}" style="font-weight:800;">${x.avgChg >= 0 ? "+" : ""}${x.avgChg.toFixed(2)}%</span>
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
    ? s.market_cap_b >= 1000
      ? `$${(s.market_cap_b / 1000).toFixed(2)}T`
      : `$${Math.round(s.market_cap_b)}B`
    : "";
  const deltaHtml = renderDeltaBadge(s.score_delta);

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
          <div class="price-sub">${s.liveTotal.toFixed(0)}점${deltaHtml} · ${px.secondary}</div>
        </div>
        <span class="chg-pill ${chgCls}">${chgStr}</span>
      </div>
    </div>
  `;
}

function renderCustomWeightsEditor(watched) {
  const box = document.getElementById("customWeightsEditor");
  const badge = document.getElementById("weightSumBadge");
  document.querySelectorAll("#weightModeToggle button").forEach((b) => {
    b.classList.toggle("active", (b.dataset.wmode === "custom") === !!state.useCustomWeights);
  });

  if (!state.useCustomWeights) {
    box.style.display = "none";
    badge.textContent = `개별주·ETF ${watched.length}개 균등 비중`;
    return;
  }

  box.style.display = "block";
  const defaultShare = watched.length ? Math.round((100 / watched.length) * 10) / 10 : 0;
  let sum = 0;
  watched.forEach((item) => {
    if (state.targetWeights[item.ticker] === undefined) {
      state.targetWeights[item.ticker] = defaultShare;
    }
    sum += Number(state.targetWeights[item.ticker]) || 0;
  });

  badge.innerHTML =
    Math.abs(sum - 100) <= 0.5
      ? `<span class="text-green">목표 합계 ${sum.toFixed(0)}%</span>`
      : `<span class="text-amber">합계 ${sum.toFixed(0)}% (자동 정규화)</span>`;

  box.innerHTML =
    watched
      .map((item) => {
        const wVal = state.targetWeights[item.ticker] ?? defaultShare;
        const tag = item.isEtf ? `<span class="etf-cat-pill">ETF</span>` : "";
        return `
          <div class="weight-row">
            <div><strong>${item.ticker}</strong>${tag} <span class="muted" style="font-size:11px;">${item.liveShort}</span></div>
            <input type="number" min="0" max="100" step="5" data-weight-ticker="${item.ticker}" value="${wVal}" />
          </div>
        `;
      })
      .join("") +
    `<div style="display:flex; justify-content:flex-end; margin-top:6px;">
       <button id="resetEqualWeightsBtn" class="secondary-btn" type="button" style="padding:4px 8px; font-size:11px;">균등 초기화</button>
     </div>`;
}

function renderHome(evaluated, etfs) {
  renderMacroAndBreadth(evaluated);
  renderHomeEtfs(etfs);
  renderMoversAndHeatmap(evaluated);

  const krAssets = getEvaluatedKrAssets();
  const trackMap = getUnifiedTrackableMap(evaluated, etfs, krAssets);
  const watched = state.watchlist
    .map((t) => trackMap[t])
    .filter(Boolean)
    .sort((a, b) => b.liveMult - a.liveMult || b.liveTotal - a.liveTotal);

  // User-selected DCA target tickers (decoupled from 8-item watchlist!)
  if (!Array.isArray(state.dcaTickers)) state.dcaTickers = ["QQQM", "SCHD"];
  const dcaSelected = state.dcaTickers
    .map((t) => trackMap[t])
    .filter(Boolean);

  // Render DCA ticker chips & add-picker dropdown
  const chipsEl = document.getElementById("dcaSelectedChips");
  if (chipsEl) {
    chipsEl.innerHTML = dcaSelected.length
      ? dcaSelected
          .map((item) => {
            const lbl = item.isKr ? item.name : item.ticker;
            return `<span class="chip active" style="padding:5px 10px; gap:6px;">
              ${lbl}
              <button type="button" data-rm-dca="${item.ticker}" style="background:none; border:none; color:inherit; font-weight:800; cursor:pointer; padding:0 2px; font-size:12px; line-height:1;" aria-label="제거">✕</button>
            </span>`;
          })
          .join("")
      : `<span class="muted" style="font-size:12px;">아래에서 매수할 종목을 1개 이상 추가해 주세요.</span>`;
  }

  const addSel = document.getElementById("dcaAddTickerSelect");
  if (addSel) {
    const expectedCnt = krAssets.length + etfs.length + evaluated.length;
    if (addSel.options.length !== expectedCnt) {
      const prev = addSel.value;
      const opts = [
        ...etfs.map((e) => ({ t: e.ticker, n: `[미국ETF] ${e.ticker} · ${e.name}` })),
        ...krAssets.map((k) => ({ t: k.ticker, n: `[국내] ${k.name} (${k.ticker})` })),
        ...evaluated.map((s) => ({ t: s.ticker, n: `[N100] ${s.ticker} · ${s.name}` })).sort((a, b) => a.t.localeCompare(b.t)),
      ];
      addSel.innerHTML = opts.map((o) => `<option value="${o.t}">${o.n.slice(0, 32)}</option>`).join("");
      if (prev) addSel.value = prev;
    }
  }

  document.querySelectorAll("#remainderModeToggle button").forEach((b) => {
    b.classList.toggle("active", b.dataset.rmode === (state.dcaRemainderMode || "reserve"));
  });

  renderCustomWeightsEditor(dcaSelected);

  const alloc = computeAllocationKrw(
    dcaSelected,
    state.budgetKrw,
    state.reserveKrw,
    state.targetWeights,
    state.useCustomWeights,
    state.dcaRemainderMode || "reserve"
  );
  const buyPair = fmtAmountPairFromKrw(alloc.totalBuyKrw);
  const endPair = fmtAmountPairFromKrw(alloc.endReserveKrw);
  const absDeltaPair = fmtAmountPairFromKrw(Math.abs(alloc.deltaKrw));

  document.getElementById("allocTotalBuy").textContent = buyPair.primary;
  document.getElementById("allocTotalBuySub").textContent = buyPair.secondary;

  const deltaEl = document.getElementById("allocDelta");
  const deltaSubEl = document.getElementById("allocDeltaSub");
  if (alloc.deltaKrw >= 0) {
    deltaEl.textContent = `+${absDeltaPair.primary}`;
    deltaEl.className = "macro-val text-green sensitive-num";
    deltaSubEl.textContent = `적립 (${absDeltaPair.secondary})`;
  } else {
    deltaEl.textContent = `-${absDeltaPair.primary}`;
    deltaEl.className = "macro-val text-amber sensitive-num";
    deltaSubEl.textContent = `투입 (${absDeltaPair.secondary})`;
  }

  document.getElementById("allocEndReserve").textContent = endPair.primary;
  document.getElementById("allocEndReserveSub").textContent = endPair.secondary;

  const autoChk = document.getElementById("autoRecordBuyCheck");
  if (autoChk) autoChk.checked = !!state.autoRecordBuy;

  const ordersEl = document.getElementById("allocOrdersList");
  if (!alloc.orders.length) {
    ordersEl.innerHTML = `<div class="muted" style="font-size:13px; text-align:center; padding:12px;">위에서 매수할 종목을 선택해 주세요.</div>`;
  } else {
    ordersEl.innerHTML = alloc.orders
      .map((o) => {
        const pair = o.isKr
          ? { primary: fmtKrw(o.amountKrw), secondary: `1주 ${fmtKrw(o.priceKrw)}` }
          : fmtAmountPairFromKrw(o.amountKrw);
        const attr = o.isKr
          ? `data-kr-ticker="${o.ticker}"`
          : o.isEtf
          ? `data-etf-chart="${o.ticker}"`
          : `data-ticker="${o.ticker}"`;
        const tag = o.isKr
          ? `<span class="etf-cat-pill">국내</span>`
          : o.isEtf
          ? `<span class="etf-cat-pill">ETF</span>`
          : "";
        const extraTag =
          o.extraFillShares > 0
            ? ` <span class="etf-cat-pill" style="background:var(--up-bg); color:var(--up-strong);">+${o.extraFillShares}주 잔돈</span>`
            : "";
        const qtyTxt =
          o.shares >= 1
            ? `<strong>${o.shares}주</strong> (${pair.secondary})`
            : `<span class="muted">0주 (1주 ${fmtKrw(o.priceKrw)} 미만 · 이월)</span>`;
        return `
      <div class="stock-row" ${attr} style="padding:10px 2px;">
        <div>
          <span class="ticker-code">${o.displayTitle || o.ticker}${tag}${extraTag}</span>
          <span class="badge ${o.badgeCls}" style="margin-left:5px; font-size:10px;">${o.short} · ${o.mult.toFixed(1)}x</span>
          <div class="price-sub">목표 비중 ${o.weightPct}%</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:14.5px; font-weight:800;" class="sensitive-num">${pair.primary}</div>
          <div class="price-sub sensitive-num">${qtyTxt}</div>
        </div>
      </div>`;
      })
      .join("");
  }

  const wlEl = document.getElementById("watchlistContainer");
  wlEl.innerHTML = watched.length
    ? watched.map((item) => (item.isEtf ? etfRowHtml(item, true) : stockRowHtml(item))).join("")
    : `<div class="muted" style="font-size:13px; text-align:center; padding:12px;">관심종목·ETF가 비어 있습니다.</div>`;
}

// ---------------------------------------------------------------------------
// Tab 2: Nasdaq-100 Screener + Dedicated Representative ETF Screener
// ---------------------------------------------------------------------------

function renderExplore(evaluated, etfs) {
  // Update subtab badges cleanly for 4-segment layout
  const stBtn = document.getElementById("subTabStocksBtn");
  const etfBtn = document.getElementById("subTabEtfsBtn");
  const krBtn = document.getElementById("subTabKrBtn");
  const krCnt = ((state.payload && state.payload.kr_assets) || []).length;
  if (stBtn) stBtn.textContent = `N100 (${evaluated.length})`;
  if (etfBtn) etfBtn.textContent = `ETF (${etfs.length})`;
  if (krBtn && krCnt) krBtn.textContent = `국내 (${krCnt})`;

  // 1) Nasdaq-100 stocks list
  const q = state.search.trim().toLowerCase();
  const stockList = evaluated.filter((s) => {
    if (state.filterSignal !== "all" && s.liveMult.toFixed(1) !== state.filterSignal) return false;
    if (state.filterSector !== "all" && s.sector !== state.filterSector) return false;
    if (q && !s.ticker.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q)) return false;
    return true;
  });

  stockList.sort((a, b) => {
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
    secBadge.innerHTML = `섹터: <strong class="text-accent">${SECTOR_KO[state.filterSector] || state.filterSector}</strong> <button id="clearSectorBtn" style="background:none; border:none; color:var(--down-strong); font-size:12px; cursor:pointer; font-weight:700;">✕ 해제</button>`;
    const clearBtn = document.getElementById("clearSectorBtn");
    if (clearBtn) {
      clearBtn.onclick = () => {
        state.filterSector = "all";
        renderExplore(getEvaluatedStocks(), getEvaluatedEtfs());
      };
    }
  }

  document.getElementById("exploreCount").textContent = `${stockList.length}종목`;
  document.getElementById("exploreList").innerHTML = stockList.length
    ? stockList.map(stockRowHtml).join("")
    : `<div class="muted" style="font-size:13px; text-align:center; padding:18px;">조건에 맞는 종목이 없습니다.</div>`;

  // 2) Representative ETFs Screener
  const etfBuckets = [
    { mult: 2.0, label: "강력매수", color: "#059669" },
    { mult: 1.5, label: "매수추천", color: "#10b981" },
    { mult: 1.0, label: "보통", color: "#94a3b8" },
    { mult: 0.5, label: "관망", color: "#f59e0b" },
    { mult: 0.0, label: "비추천", color: "#dc2626" },
  ];
  const en = Math.max(1, etfs.length);
  const eCounts = etfBuckets.map((b) => ({
    ...b,
    cnt: etfs.filter((e) => e.liveMult === b.mult).length,
  }));
  document.getElementById("etfBreadthSummary").innerHTML =
    `<span class="text-green">매수 ${eCounts[0].cnt + eCounts[1].cnt}</span> · <span class="text-red">비추천/관망 ${eCounts[3].cnt + eCounts[4].cnt}</span>`;
  document.getElementById("etfBreadthBar").innerHTML = eCounts
    .filter((c) => c.cnt > 0)
    .map((c) => `<div style="width:${(c.cnt / en) * 100}%; background:${c.color};"></div>`)
    .join("");
  document.getElementById("etfBreadthLegend").innerHTML = eCounts
    .map((c) => `<span><span style="color:${c.color};">●</span> ${c.label} <strong>${c.cnt}</strong></span>`)
    .join("");

  const eq = state.etfSearch.trim().toLowerCase();
  const etfList = etfs.filter((e) => {
    if (state.etfCategory !== "all" && e.category !== state.etfCategory) return false;
    if (state.etfSignal !== "all" && e.liveMult.toFixed(1) !== state.etfSignal) return false;
    if (eq && !e.ticker.toLowerCase().includes(eq) && !e.name.toLowerCase().includes(eq)) return false;
    return true;
  });

  etfList.sort((a, b) => {
    if (state.etfSort === "dividend") return (b.dividend_yield_pct || 0) - (a.dividend_yield_pct || 0);
    if (state.etfSort === "drawdown") return (a.drawdown_52w || 0) - (b.drawdown_52w || 0);
    if (state.etfSort === "change") return (b.day_change_pct || 0) - (a.day_change_pct || 0);
    if (state.etfSort === "expense") return (a.expense_ratio_pct ?? 9) - (b.expense_ratio_pct ?? 9);
    if (state.etfSort === "ticker") return a.ticker.localeCompare(b.ticker);
    return b.liveMult - a.liveMult || b.liveTotal - a.liveTotal;
  });

  document.getElementById("etfExploreCount").textContent = `${etfList.length}개 ETF`;
  document.getElementById("etfExploreList").innerHTML = etfList.length
    ? etfList.map((e) => etfRowHtml(e, true)).join("")
    : `<div class="muted" style="font-size:13px; text-align:center; padding:18px;">조건에 맞는 ETF가 없습니다.</div>`;
}

// ---------------------------------------------------------------------------
// 1:1 Compare Modal (Supports Stocks AND ETFs!)
// ---------------------------------------------------------------------------

function openCompareModal(defaultA, defaultB) {
  const stocks = getEvaluatedStocks();
  const etfs = getEvaluatedEtfs();
  const trackMap = getUnifiedTrackableMap(stocks, etfs);
  const allTickers = [...etfs.map((e) => e.ticker), ...stocks.map((s) => s.ticker).sort()];
  if (allTickers.length < 2) return;

  if (defaultA && trackMap[defaultA]) state.compareA = defaultA;
  if (defaultB && trackMap[defaultB]) state.compareB = defaultB;
  if (!trackMap[state.compareA]) state.compareA = allTickers[0];
  if (!trackMap[state.compareB]) state.compareB = allTickers[1];

  const a = trackMap[state.compareA];
  const b = trackMap[state.compareB];
  const ra = a.raw_metrics || {};
  const rb = b.raw_metrics || {};

  const optHtml = (sel) =>
    allTickers
      .map((t) => {
        const it = trackMap[t];
        const tag = it.isEtf ? "[ETF] " : "";
        return `<option value="${t}" ${t === sel ? "selected" : ""}>${tag}${t}</option>`;
      })
      .join("");

  const cmpRow = (label, vA, vB, fmtFn, higherWins = true) => {
    const aOk = vA !== null && vA !== undefined && !isNaN(Number(vA));
    const bOk = vB !== null && vB !== undefined && !isNaN(Number(vB));
    const aWin = aOk && bOk && (higherWins ? Number(vA) > Number(vB) : Number(vA) < Number(vB));
    const bWin = aOk && bOk && (higherWins ? Number(vB) > Number(vA) : Number(vB) < Number(vA));
    return `
      <div class="compare-grid">
        <div class="${aWin ? "compare-win" : ""}">${aOk ? fmtFn(Number(vA)) : "-"}</div>
        <div class="muted" style="font-size:11px; text-align:center;">${label}</div>
        <div class="${bWin ? "compare-win" : ""}" style="text-align:right;">${bOk ? fmtFn(Number(vB)) : "-"}</div>
      </div>
    `;
  };

  const ddA = a.isEtf ? (a.drawdown_52w || 0) * 100 : ra.drawdown_52w_pct;
  const ddB = b.isEtf ? (b.drawdown_52w || 0) * 100 : rb.drawdown_52w_pct;
  const rsiA = a.isEtf ? a.rsi_14 : ra.rsi_14;
  const rsiB = b.isEtf ? b.rsi_14 : rb.rsi_14;

  const extraRows =
    a.isEtf || b.isEtf
      ? `
        ${cmpRow("운용보수 (ETF)", a.expense_ratio_pct, b.expense_ratio_pct, (v) => v.toFixed(2) + "%", false)}
        ${cmpRow("200일선 이격도", a.ma200_gap !== undefined ? a.ma200_gap * 100 : null, b.ma200_gap !== undefined ? b.ma200_gap * 100 : null, (v) => (v >= 0 ? "+" : "") + v.toFixed(1) + "%", false)}
        ${cmpRow("1년 수익률", a.return_1y_pct, b.return_1y_pct, (v) => (v >= 0 ? "+" : "") + v.toFixed(1) + "%", true)}
      `
      : `
        ${cmpRow("펀더멘털 체력", a.quality_100, b.quality_100, (v) => Math.round(v) + "점", true)}
        ${cmpRow("가격 매력도", a.price_100, b.price_100, (v) => Math.round(v) + "점", true)}
        ${cmpRow("매출 성장률", ra.rev_growth_pct, rb.rev_growth_pct, (v) => v + "%", true)}
        ${cmpRow("영업이익률(OPM)", ra.opm_pct, rb.opm_pct, (v) => v + "%", true)}
        ${cmpRow("ROIC", ra.roic_pct, rb.roic_pct, (v) => v + "%", true)}
        ${cmpRow("PER", ra.forward_pe, rb.forward_pe, (v) => v + "배", false)}
        ${cmpRow("목표가 상승여력", a.target_upside_pct, b.target_upside_pct, (v) => (v >= 0 ? "+" : "") + v + "%", true)}
      `;

  document.getElementById("detailBody").innerHTML = `
    <div style="font-size:16px; font-weight:700; color:var(--text-strong); margin-bottom:12px;">1:1 종목 · ETF 비교</div>
    <div class="input-grid" style="margin-bottom:10px;">
      <select id="cmpSelectA" class="select-input">${optHtml(state.compareA)}</select>
      <select id="cmpSelectB" class="select-input">${optHtml(state.compareB)}</select>
    </div>
    <div style="display:flex; justify-content:space-between; margin-bottom:10px;">
      <span class="badge ${a.liveBadgeCls}">${a.liveShort} (${a.liveMult.toFixed(1)}x)</span>
      <span class="badge ${b.liveBadgeCls}">${b.liveShort} (${b.liveMult.toFixed(1)}x)</span>
    </div>
    ${cmpRow("종합 매수 점수", a.liveTotal, b.liveTotal, (v) => v.toFixed(1) + "점", true)}
    ${cmpRow("현재가", a.price, b.price, (v) => fmtPricePair(v).primary, false)}
    ${cmpRow("당일 등락률", a.day_change_pct, b.day_change_pct, (v) => (v >= 0 ? "+" : "") + v.toFixed(2) + "%", true)}
    ${cmpRow("52주 고점 대비", ddA, ddB, (v) => v.toFixed(1) + "%", false)}
    ${cmpRow("RSI(14)", rsiA, rsiB, (v) => v.toFixed(1), false)}
    ${cmpRow("연 배당률", a.dividend_yield_pct, b.dividend_yield_pct, (v) => v.toFixed(2) + "%", true)}
    ${extraRows}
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
// Tab 3: SCHD + 5Y Yield Band + Multi-Year Backtester + Full General-Acct Tax
// ---------------------------------------------------------------------------

let lastBtResult = null;

function paintBacktestView(res) {
  const box = document.getElementById("btChartContainer");
  const hud = document.getElementById("btScrubHud");
  const tbl = document.getElementById("btResultTable");
  const leg = document.getElementById("btLegend");
  const tag = document.getElementById("btPeriodTag");
  const note = document.getElementById("btBasisNote");
  if (!box || !tbl || !res) return;

  const focus = state.btFocusStrategy;
  if (tag) tag.textContent = `${res.startYm} → ${res.endYm}`;
  if (note) {
    note.textContent = `과거 흐름(${res.histBasisStart}~${res.histBasisEnd}) + 세후 배당 재투자 기준 · 전략을 누르면 강조돼요.`;
  }

  box.innerHTML = renderBacktestSvg(res, focus);
  if (hud) attachBacktestScrub(box, hud, res, focus);

  const list = [res.strategies.smart, res.strategies.mix, res.strategies.qqq, res.strategies.schd];
  if (leg) {
    leg.innerHTML = list
      .map((s) => {
        const isOn = focus === s.key;
        const dimStyle = focus && !isOn ? "opacity:0.45;" : "";
        return `<button type="button" class="chip ${isOn ? "active" : ""}" data-bt-focus="${s.key}" style="padding:5px 10px; font-size:11.5px; ${dimStyle}">
          <span class="sig-dot" style="background:${s.color};"></span>${s.name}
        </button>`;
      })
      .join("");
    leg.querySelectorAll("[data-bt-focus]").forEach((btn) => {
      btn.onclick = () => {
        const k = btn.dataset.btFocus;
        state.btFocusStrategy = state.btFocusStrategy === k ? null : k;
        paintBacktestView(lastBtResult);
      };
    });
  }

  tbl.innerHTML = list
    .map((s) => {
      const isHi = focus ? focus === s.key : s.key === "smart";
      const dimStyle = focus && focus !== s.key ? "opacity:0.45;" : "";
      const pCls = s.profitKrw >= 0 ? "text-green" : "text-red";
      return `
        <tr class="${isHi ? "highlight-row" : ""}" data-bt-row="${s.key}" style="cursor:pointer; ${dimStyle}">
          <td>
            <span style="color:${s.color};">●</span> ${s.name}
            <div class="price-sub">MDD ${s.mddPct.toFixed(1)}%</div>
          </td>
          <td class="muted sensitive-num">${fmtKrwCompact(s.principalKrw)}</td>
          <td class="${pCls} sensitive-num" style="font-weight:700;">
            ${s.profitKrw >= 0 ? "+" : "-"}${fmtKrwCompact(Math.abs(s.profitKrw))}
            <div class="price-sub ${pCls}">${s.retPct >= 0 ? "+" : ""}${s.retPct.toFixed(1)}%</div>
          </td>
          <td class="sensitive-num">
            <strong>${fmtKrwCompact(s.finalVal)}</strong>
            <div class="price-sub text-green">월배당 ${fmtKrwCompact(s.endMonthlyDivNetKrw)}</div>
          </td>
        </tr>`;
    })
    .join("");

  tbl.querySelectorAll("[data-bt-row]").forEach((tr) => {
    tr.onclick = () => {
      const k = tr.dataset.btRow;
      state.btFocusStrategy = state.btFocusStrategy === k ? null : k;
      paintBacktestView(lastBtResult);
    };
  });
}

async function refreshBacktestUI() {
  const box = document.getElementById("btChartContainer");
  if (!box) return;
  try {
    const res = await runPortfolioBacktest({
      years: state.btYears,
      mixQqqPct: state.btMixQqq,
      initialKrw: Math.max(0, Number(state.btInitialManwon) || 0) * 10000,
      monthlyKrw: Math.max(10, Number(state.btMonthlyManwon) || 100) * 10000,
    });
    lastBtResult = res;
    paintBacktestView(res);
  } catch (err) {
    box.innerHTML = `<div class="muted" style="font-size:12px; text-align:center; padding:12px;">${err.message || "미래 예측 데이터를 불러오지 못했습니다."}</div>`;
  }
}

function renderSchd(generalOtherDivGrossKrw = 0, taxExemptCount = 0) {
  const schd = state.payload && state.payload.schd;
  if (!schd || !document.getElementById("schdYieldBadge")) return;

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

  // 5-Year Yield Valuation Band
  const yMin = schd.yield_5y_min ?? 2.8;
  const yMed = schd.yield_5y_median ?? 3.4;
  const yMax = schd.yield_5y_max ?? 4.1;
  const curY = schd.dividend_yield_pct || 3.4;
  const bandPos = yMax > yMin ? Math.max(2, Math.min(98, ((curY - yMin) / (yMax - yMin)) * 100)) : 50;
  const zoneBadge = document.getElementById("schdValZoneBadge");
  if (zoneBadge) {
    zoneBadge.textContent = schd.valuation_zone || "5년 적정 구간";
    zoneBadge.className =
      bandPos >= 68 ? "badge badge-15" : bandPos <= 32 ? "badge badge-00" : "badge badge-10";
  }
  const marker = document.getElementById("schdYieldMarker");
  if (marker) marker.style.left = `${bandPos}%`;
  document.getElementById("schdBandMin").textContent = `5Y 최저 ${Number(yMin).toFixed(2)}%`;
  document.getElementById("schdBandMed").textContent = `중앙 ${Number(yMed).toFixed(2)}% (현재 ${curY.toFixed(2)}%)`;
  document.getElementById("schdBandMax").textContent = `5Y 최고 ${Number(yMax).toFixed(2)}%`;
  document.getElementById("schdCagr5y").textContent =
    schd.div_cagr_5y_pct !== null && schd.div_cagr_5y_pct !== undefined
      ? `연 +${Number(schd.div_cagr_5y_pct).toFixed(2)}%`
      : "연 +10.0% (추정)";
  document.getElementById("schdNextExDiv").textContent = schd.next_ex_div_est || "분기말 (3·6·9·12월)";

  // Holding calculations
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
  document.getElementById("myMonthlyUsd").textContent = `${fmtUsd(myMonthlyUsd, 2)} / 월 · ${shares.toLocaleString()}주`;

  document.getElementById("myQuarterlyKrw").textContent = fmtKrw(myQuarterlyKrw);
  document.getElementById("myQuarterlyUsd").textContent = fmtUsd(myQuarterlyUsd, 2);
  document.getElementById("myAnnualKrw").textContent = fmtKrw(myAnnualKrw);
  document.getElementById("myAnnualUsd").textContent = fmtUsd(myAnnualUsd, 2);

  document.querySelectorAll("#schdPresets .chip").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.shares) === shares);
  });

  // 20M KRW Financial Income Tax Status Badge (actual general-account holdings + user other income)
  const thresholdKrw = Math.max(10000000, (Number(state.taxThresholdManwon) || 2000) * 10000);
  const manualOtherKrw = Math.max(0, (Number(state.otherFinIncomeManwon) || 0) * 10000);
  const actualSchdHeld = Object.entries(state.holdings || {}).reduce((acc, [k, h]) => {
    if (!h || !h.qty) return acc;
    const tk = h.ticker || k.split("@")[0];
    if (tk === "SCHD" && getTaxBucket(h.account) === "general") return acc + Number(h.qty);
    return acc;
  }, 0);
  const perShareAnnualGrossKrw = annualPerShare * fx;
  const totalGrossFinIncomeKrw = actualSchdHeld * perShareAnnualGrossKrw + generalOtherDivGrossKrw + manualOtherKrw;
  const badgeEl = document.getElementById("taxLimitStatusBadge");
  if (badgeEl) {
    if (totalGrossFinIncomeKrw > thresholdKrw) {
      badgeEl.textContent = "종과세 초과";
      badgeEl.className = "badge badge-00";
    } else if (totalGrossFinIncomeKrw > 10000000) {
      badgeEl.textContent = "1차(1천만) 초과";
      badgeEl.className = "badge badge-05";
    } else {
      badgeEl.textContent = "안전 구간";
      badgeEl.className = "badge badge-15";
    }
  }

  // 10-Year Compounding Simulator (DRIP + Customizable Price Growth %)
  const addMonthlyKrw = Math.max(0, (Number(state.simMonthlyAddManwon) || 0) * 10000);
  const divGrowth = Math.max(0, (Number(state.simDivGrowthPct) || 0) / 100);
  const priceGrowth = Math.max(0, (Number(state.simPriceGrowthPct) || 0) / 100);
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
      <td class="muted sensitive-num">${fmtKrwCompact(r.valKrw)}</td>
      <td class="text-green sensitive-num" style="font-weight:800;">${fmtKrw(r.monNet)}</td>
    </tr>`
    )
    .join("");

  // Goal Reverse Calculator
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
          <td class="text-accent sensitive-num" style="font-weight:700;">${fmtKrw(myPayoutKrw)}</td>
        </tr>
      `;
    })
    .join("");
}

// ---------------------------------------------------------------------------
// Tab 4: Assets, Rebalancing Dashboard, 250만원 CGT Tracker & Dividend Calendar
// ---------------------------------------------------------------------------

function getEvaluatedKrAssets() {
  const list = (state.payload && state.payload.kr_assets) || [];
  return list.map((k) => {
    const mult = Number(k.multiplier ?? 1.0);
    const meta = signalMeta(mult, k.kind === "etf");
    return {
      ...k,
      isKr: true,
      liveTotal: Number(k.dca_score ?? 50),
      liveMult: mult,
      liveShort: meta.short,
      liveFull: meta.full,
      liveEmoji: meta.emoji,
      liveBadgeCls: meta.cls,
    };
  });
}

function renderKrAssetsCard(krAssets) {
  const el = document.getElementById("krAssetsList");
  if (!el) return;
  if (!krAssets.length) {
    el.innerHTML = `<div class="muted" style="font-size:12px; padding:8px;">국장 시세 데이터를 불러오는 중입니다.</div>`;
    return;
  }
  el.innerHTML = krAssets
    .map((k) => {
      const chg = Number(k.day_change_pct || 0);
      const chgCls = chg >= 0 ? "up" : "down";
      const chgStr = `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%`;
      const heldQty = state.holdings[k.ticker]?.qty || 0;
      const heldTag = heldQty > 0 ? ` · 보유 ${heldQty.toLocaleString()}주` : "";
      const ddPct = ((k.drawdown_52w || 0) * 100).toFixed(1);
      return `
        <div class="etf-row" data-kr-ticker="${k.ticker}">
          <div style="min-width:0; flex:1;">
            <div class="ticker-code">
              ${k.name}
              <span class="etf-cat-pill">${k.kind === "etf" ? "국내ETF" : "코스피"}</span>
            </div>
            <div class="ticker-name">${k.ticker} · ${k.label || ""}${heldTag}</div>
            <div class="etf-meta">고점대비 ${ddPct}% · RSI ${Math.round(k.rsi_14 || 50)} · <span class="badge ${k.liveBadgeCls}" style="font-size:9.5px; padding:1px 4px;">${k.liveShort}</span></div>
          </div>
          ${renderMiniSparkline(k.sparkline_1y)}
          <div class="etf-right">
            <div>
              <div class="score-pill">${fmtKrw(k.price_krw)}</div>
              <div class="price-sub">${k.liveTotal.toFixed(0)}점</div>
            </div>
            <span class="chg-pill ${chgCls}">${chgStr}</span>
          </div>
        </div>
      `;
    })
    .join("");
}

function getTotalHeldQty(ticker) {
  let sum = 0;
  Object.entries(state.holdings || {}).forEach(([k, h]) => {
    if (!h || !h.qty) return;
    const tk = h.ticker || k.split("@")[0];
    if (tk === ticker) sum += Number(h.qty) || 0;
  });
  return sum;
}

function populateAccountSelects() {
  const goals = ensureGoalsInitialized();
  const optsHtml = goals
    .map((g) => `<option value="${g.id}">${getAccountDisplayName(g.id)}</option>`)
    .join("");
  const defaultById = {
    addHoldAccount: "goal_overseas_direct",
    customAssetAccount: "goal_hanwha_irp",
  };
  ["addHoldAccount", "customAssetAccount"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value;
    el.innerHTML = optsHtml;
    if (prev && goals.some((g) => g.id === prev)) {
      el.value = prev;
    } else if (goals.some((g) => g.id === defaultById[id])) {
      el.value = defaultById[id];
    }
  });
}

function jumpToAddAssetForGoal(goalId) {
  populateAccountSelects();
  switchTab("assets");
  switchAssetsSubTab("holdings");
  const det = document.getElementById("assetFormDetails");
  if (det) det.open = true;
  const selStock = document.getElementById("addHoldAccount");
  const selCustom = document.getElementById("customAssetAccount");
  if (selStock && goalId) selStock.value = goalId;
  if (selCustom && goalId) selCustom.value = goalId;
  (det || document.getElementById("assetFormCard"))?.scrollIntoView({ behavior: "smooth", block: "start" });
  showToast(`${getAccountDisplayName(goalId)} 계좌로 자산을 추가하세요`);
}

function renderPortfolioAndCalendar(evaluated, etfs) {
  populateAccountSelects();
  const fx = getFx();
  const afterRate = 0.85;
  const schd = state.payload && state.payload.schd;
  const krAssets = getEvaluatedKrAssets();
  const etfMap = Object.fromEntries(etfs.map((e) => [e.ticker, e]));

  renderKrAssetsCard(krAssets);

  // Populate holding dropdown (5 Korean assets + 18 US ETFs + 100 Nasdaq stocks)
  const sel = document.getElementById("addHoldTicker");
  const expectedOptCount = krAssets.length + etfs.length + evaluated.length;
  if (sel && sel.options.length !== expectedOptCount) {
    const prevVal = sel.value;
    const allOpts = [
      ...krAssets.map((k) => ({ t: k.ticker, n: `[국장] ${k.name}` })),
      ...etfs.map((e) => ({ t: e.ticker, n: `[ETF] ${e.name}` })),
      ...evaluated.map((s) => ({ t: s.ticker, n: s.name })).sort((a, b) => a.t.localeCompare(b.t)),
    ];
    sel.innerHTML = allOpts.map((o) => `<option value="${o.t}">${o.t} — ${o.n.slice(0, 20)}</option>`).join("");
    if (prevVal) sel.value = prevVal;
    else if (krAssets.length) {
      const unitSel = document.getElementById("addHoldAvgUnit");
      if (unitSel) unitSel.value = "KRW";
    }
  }

  // Price & actual dividend profile lookup
  const infoMap = {};
  evaluated.forEach((s) => {
    infoMap[s.ticker] = {
      price: s.price,
      dayChangePct: Number(s.day_change_pct || 0),
      name: s.name,
      yieldPct: s.dividend_yield_pct || 0,
      annualDivPs: s.annual_dividend_per_share || 0,
      payMonths: s.dividend_pay_months && s.dividend_pay_months.length ? s.dividend_pay_months : null,
      isEtf: false,
      isKr: false,
    };
  });
  etfs.forEach((e) => {
    infoMap[e.ticker] = {
      price: e.price,
      dayChangePct: Number(e.day_change_pct || 0),
      name: e.name,
      yieldPct: e.dividend_yield_pct || 0,
      annualDivPs: e.annual_dividend_per_share || 0,
      payMonths: e.dividend_pay_months && e.dividend_pay_months.length ? e.dividend_pay_months : null,
      isEtf: true,
      isKr: false,
    };
  });
  krAssets.forEach((k) => {
    infoMap[k.ticker] = {
      priceKrw: k.price_krw,
      price: k.price_krw / fx,
      dayChangePct: Number(k.day_change_pct || 0),
      name: k.name,
      yieldPct: k.dividend_yield_pct || 0,
      annualDivKrw: k.annual_dividend_krw || 0,
      payMonths: k.dividend_pay_months && k.dividend_pay_months.length ? k.dividend_pay_months : null,
      isEtf: k.kind === "etf",
      isKr: true,
      role: k.asset_role || "growth",
    };
  });

  // Decoupled: My Assets ONLY counts actual state.holdings + state.customAssets (supports multiple accounts per ticker!)
  const stockItems = [];
  Object.entries(state.holdings).forEach(([holdKey, h]) => {
    if (!h || !h.qty || h.qty <= 0) return;
    const tk = h.ticker || holdKey.split("@")[0];
    const inf = infoMap[tk];
    if (!inf) return;
    const accountId = mapLegacyAccountToGoalId(h.account || "goal_overseas_direct");
    const taxBucket = getTaxBucket(accountId);

    if (inf.isKr) {
      const valKrw = h.qty * inf.priceKrw;
      const avgKrw = h.avgKrw > 0 ? h.avgKrw : h.avgUsd > 0 ? h.avgUsd * fx : 0;
      const costKrw = avgKrw > 0 ? h.qty * avgKrw : valKrw;
      const dayChg = inf.dayChangePct || 0;
      const prevValKrw = dayChg !== -100 ? valKrw / (1 + dayChg / 100) : valKrw;
      const grossAnnKrw =
        inf.annualDivKrw > 0 ? h.qty * inf.annualDivKrw : valKrw * ((inf.yieldPct || 0) / 100);
      const krAfterRate = 0.846; // Korean dividend withholding tax 15.4%
      stockItems.push({
        kind: "stock",
        holdKey,
        ticker: tk,
        displayTitle: inf.name,
        name: `${tk} · 국내 ${inf.isEtf ? "ETF" : "주식"}`,
        account: taxBucket,
        accountId,
        role: inf.role || "growth",
        qty: h.qty,
        price: inf.price,
        priceKrw: inf.priceKrw,
        avgUsd: avgKrw / fx,
        avgKrw,
        dayChangePct: dayChg,
        dayDeltaKrw: valKrw - prevValKrw,
        valKrw,
        costKrw,
        hasCost: avgKrw > 0,
        annualDivUsdGross: grossAnnKrw / fx,
        annualDivUsdNet: (grossAnnKrw * krAfterRate) / fx,
        payMonths: inf.payMonths || (grossAnnKrw > 0 ? [4] : []),
        isEtf: inf.isEtf,
        isKr: true,
      });
      return;
    }

    const grossAnnUsd =
      inf.annualDivPs > 0 ? h.qty * inf.annualDivPs : h.qty * inf.price * (inf.yieldPct / 100);
    const defaultMonths =
      ["JEPI", "JEPQ", "TLT", "SGOV"].includes(tk)
        ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
        : tk === "AAPL" || tk === "COST"
        ? [2, 5, 8, 11]
        : [3, 6, 9, 12];
    const payMonths = inf.payMonths || (grossAnnUsd > 0 ? defaultMonths : []);
    const avgUsd = h.avgUsd || 0;
    const valKrw = h.qty * inf.price * fx;
    const dayChg = inf.dayChangePct || 0;
    const prevValKrw = dayChg !== -100 ? valKrw / (1 + dayChg / 100) : valKrw;
    stockItems.push({
      kind: "stock",
      holdKey,
      ticker: tk,
      displayTitle: tk,
      name: inf.name,
      account: taxBucket,
      accountId,
      role: classifyAssetRole(tk, etfMap),
      qty: h.qty,
      price: inf.price,
      priceKrw: inf.price * fx,
      avgUsd,
      avgKrw: avgUsd * fx,
      dayChangePct: dayChg,
      dayDeltaKrw: valKrw - prevValKrw,
      valKrw,
      costKrw: (avgUsd > 0 ? h.qty * avgUsd : h.qty * inf.price) * fx,
      hasCost: avgUsd > 0,
      annualDivUsdGross: grossAnnUsd,
      annualDivUsdNet: grossAnnUsd * afterRate,
      payMonths,
      isEtf: inf.isEtf,
      isKr: false,
    });
  });

  const customItems = (state.customAssets || []).map((c) => {
    const accountId = mapLegacyAccountToGoalId(c.account || "goal_overseas_direct");
    return {
      kind: "custom",
      id: c.id,
      ticker: c.name,
      displayTitle: c.name,
      name: "펀드 · 현금 · 기타 자산",
      account: getTaxBucket(accountId),
      accountId,
      role: c.role || "defensive",
      dayChangePct: 0,
      dayDeltaKrw: 0,
      valKrw: Number(c.valueKrw) || 0,
      costKrw: Number(c.costKrw) || Number(c.valueKrw) || 0,
      hasCost: (Number(c.costKrw) || 0) > 0,
      annualDivUsdGross: 0,
      annualDivUsdNet: 0,
      payMonths: [],
      isKr: false,
    };
  });

  const allItems = [...stockItems, ...customItems].sort((a, b) => b.valKrw - a.valKrw);

  let totalValKrw = 0;
  let totalCostKrw = 0;
  let totalDayDeltaKrw = 0;
  let totalAnnDivUsdNet = 0;
  let generalOtherDivGrossKrw = 0;
  let taxExemptCount = 0;
  const roleBuckets = { growth: 0, dividend: 0, defensive: 0 };
  const monthlyKrw = Array(12).fill(0);

  allItems.forEach((it) => {
    totalValKrw += it.valKrw;
    totalCostKrw += it.costKrw;
    totalDayDeltaKrw += it.dayDeltaKrw || 0;
    totalAnnDivUsdNet += it.annualDivUsdNet || 0;
    roleBuckets[it.role || "growth"] = (roleBuckets[it.role || "growth"] || 0) + it.valKrw;

    if (it.kind === "stock") {
      if (it.account !== "general") {
        taxExemptCount++;
      } else if (it.ticker !== "SCHD" && it.annualDivUsdGross > 0) {
        generalOtherDivGrossKrw += it.annualDivUsdGross * fx;
      }
    }

    if (it.annualDivUsdNet > 0 && it.payMonths.length) {
      const perPayKrw = (it.annualDivUsdNet / it.payMonths.length) * fx;
      it.payMonths.forEach((m) => {
        if (m >= 1 && m <= 12) monthlyKrw[m - 1] += perPayKrw;
      });
    }
  });

  renderSchd(generalOtherDivGrossKrw, taxExemptCount);

  const totalPnlKrw = totalValKrw - totalCostKrw;
  const totalPnlUsd = totalPnlKrw / fx;
  const totalPnlPct = totalCostKrw > 0 ? (totalPnlKrw / totalCostKrw) * 100 : 0;

  const prevTotalValKrw = totalValKrw - totalDayDeltaKrw;
  const totalDayPct = prevTotalValKrw > 0 ? (totalDayDeltaKrw / prevTotalValKrw) * 100 : 0;

  document.getElementById("assetCountBadge").textContent = `${allItems.length}개 자산`;
  document.getElementById("assetTotalValueKrw").textContent = fmtKrw(totalValKrw);
  document.getElementById("assetTotalValueUsd").textContent = fmtUsd(totalValKrw / fx, 2);
  document.getElementById("assetTotalCostKrw").textContent = fmtKrw(totalCostKrw);
  document.getElementById("assetTotalCostUsd").textContent = fmtUsd(totalCostKrw / fx, 0);
  const totalAnnDivNetKrw = totalAnnDivUsdNet * fx;
  document.getElementById("assetMonthlyDivKrw").textContent = fmtKrw(totalAnnDivNetKrw / 12);
  document.getElementById("assetAnnualDivKrw").textContent = `연 ${fmtKrw(totalAnnDivNetKrw)}`;

  // Year-to-date accumulated dividend tracker (manual recorded actual or auto-estimated from payMonths)
  const nowDt = new Date();
  const curYear = nowDt.getFullYear();
  const curMonthIdx = nowDt.getMonth(); // 0..11
  if (state.divYtdYear !== curYear) {
    state.divYtdYear = curYear;
    state.divYtdActualKrw = null;
  }
  const autoYtdDivKrw = monthlyKrw.slice(0, curMonthIdx + 1).reduce((a, x) => a + x, 0);
  const isManualYtdDiv = state.divYtdActualKrw !== null && state.divYtdActualKrw !== undefined;
  const ytdDivKrw = isManualYtdDiv ? Math.max(0, Number(state.divYtdActualKrw) || 0) : autoYtdDivKrw;
  const ytdDivPct = totalAnnDivNetKrw > 0 ? Math.min(100, (ytdDivKrw / totalAnnDivNetKrw) * 100) : 0;

  const ytdTitleEl = document.getElementById("assetYtdDivTitle");
  const ytdTagEl = document.getElementById("assetYtdDivTag");
  const ytdKrwEl = document.getElementById("assetYtdDivKrw");
  const ytdMetaEl = document.getElementById("assetYtdDivMeta");
  if (ytdTitleEl) ytdTitleEl.textContent = `${curYear}년 누적 배당금`;
  if (ytdTagEl) {
    ytdTagEl.textContent = isManualYtdDiv ? "직접 기록" : `${curMonthIdx + 1}월까지 예상`;
    ytdTagEl.style.background = isManualYtdDiv ? "var(--up-bg)" : "";
    ytdTagEl.style.color = isManualYtdDiv ? "var(--up-strong)" : "";
  }
  if (ytdKrwEl) ytdKrwEl.textContent = fmtKrw(ytdDivKrw);
  if (ytdMetaEl) {
    ytdMetaEl.textContent =
      totalAnnDivNetKrw > 0
        ? `올해 예상 연 배당 ${fmtKrw(totalAnnDivNetKrw)} 중 ${ytdDivPct.toFixed(0)}%`
        : "배당금 입금 시 '+ 배당 추가'로 올해 누적을 기록하세요";
  }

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

  // Daily asset fluctuation banner
  const dayBanner = document.getElementById("assetDailyBanner");
  const dayKrwEl = document.getElementById("assetDailyPnlKrw");
  const dayPctEl = document.getElementById("assetDailyPnlPct");
  if (dayBanner && dayKrwEl && dayPctEl) {
    const dSign = totalDayDeltaKrw > 0 ? "+" : totalDayDeltaKrw < 0 ? "-" : "";
    dayKrwEl.textContent = `${dSign}${fmtKrw(Math.abs(totalDayDeltaKrw))}`;
    dayPctEl.textContent = `${totalDayPct >= 0 ? "+" : ""}${totalDayPct.toFixed(2)}%`;
    if (totalDayDeltaKrw > 1) {
      dayBanner.className = "pnl-banner pos";
      dayKrwEl.className = "sensitive-num text-green";
      dayPctEl.className = "text-green";
    } else if (totalDayDeltaKrw < -1) {
      dayBanner.className = "pnl-banner neg";
      dayKrwEl.className = "sensitive-num text-red";
      dayPctEl.className = "text-red";
    } else {
      dayBanner.className = "pnl-banner flat";
      dayKrwEl.className = "sensitive-num";
      dayPctEl.className = "muted";
    }
  }

  // Allocation bar (aggregated by ticker across multiple accounts so identical ETFs merge cleanly!)
  const palette = ["#2563eb", "#059669", "#7c3aed", "#d97706", "#0891b2", "#4f46e5", "#94a3b8"];
  if (totalValKrw > 0 && allItems.length) {
    const mergedMap = {};
    allItems.forEach((x) => {
      const key = x.kind === "stock" ? x.ticker : `custom:${x.displayTitle || x.ticker}`;
      if (!mergedMap[key]) mergedMap[key] = { label: x.displayTitle || x.ticker, valKrw: 0 };
      mergedMap[key].valKrw += x.valKrw || 0;
    });
    const mergedList = Object.values(mergedMap).sort((a, b) => b.valKrw - a.valKrw);
    const topSlice = mergedList.slice(0, 6);
    const restVal = mergedList.slice(6).reduce((a, x) => a + x.valKrw, 0);
    const segments = topSlice.map((x, idx) => ({
      label: x.label,
      pct: (x.valKrw / totalValKrw) * 100,
      color: palette[idx % palette.length],
    }));
    if (restVal > 0) segments.push({ label: "기타", pct: (restVal / totalValKrw) * 100, color: palette[6] });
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

  // Auto-open Add Asset accordion on first load when holdings are empty
  const assetDetailsEl = document.getElementById("assetFormDetails");
  if (assetDetailsEl && !assetDetailsEl.dataset.inited) {
    assetDetailsEl.dataset.inited = "1";
    assetDetailsEl.open = allItems.length === 0;
  }

  // Auto-record today's actual asset snapshot (daily log for 일/주/월 trend tracking)
  autoRecordDailySnapshot({
    totalValKrw,
    totalCostKrw,
    monthlyDivKrw: (totalAnnDivUsdNet * fx) / 12,
    fx,
  });
  renderAssetTrajectory(totalValKrw, totalCostKrw);

  // Growth / Dividend / Defensive Rebalancing Card
  const rebalEl = document.getElementById("rebalResultBox");
  if (rebalEl) {
    const addKrw = Math.max(0, (Number(state.rebalAddManwon) || 0) * 10000);
    const plan = computeCashflowRebalance(roleBuckets, state.rebalTarget, addKrw);
    const meta = [
      { key: "growth", label: "성장 (나스닥100 · 국장 · 반도체)", color: "#2563eb" },
      { key: "dividend", label: "배당 (SCHD · VIG · JEPI)", color: "#059669" },
      { key: "defensive", label: "안전·현금 (TLT · SGOV · GLD · 현금)", color: "#d97706" },
    ];
    rebalEl.innerHTML = meta
      .map((m) => {
        const curP = plan.curPct[m.key];
        const tgtP = plan.targetPctNorm[m.key];
        const drift = plan.driftPct[m.key];
        const buy = plan.buyByRole[m.key];
        const driftCls = Math.abs(drift) < 3 ? "muted" : drift > 0 ? "text-amber" : "text-green";
        const driftTxt = `${drift >= 0 ? "+" : ""}${drift.toFixed(1)}%p`;
        return `
          <div class="rebal-row">
            <div class="rebal-head">
              <span><strong style="color:${m.color};">●</strong> ${m.label}</span>
              <span class="${driftCls}" style="font-weight:700;">현재 ${curP.toFixed(1)}% / 목표 ${tgtP.toFixed(0)}% (${driftTxt})</span>
            </div>
            <div class="bar-track" style="margin-bottom:5px;">
              <div class="bar-fill" style="width:${Math.min(100, curP)}%; background:${m.color};"></div>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:11px; color:var(--muted);">
              <span>평가액 <strong class="sensitive-num">${fmtKrwCompact(roleBuckets[m.key])}</strong></span>
              <span>이번 권장 매수: <strong class="text-accent sensitive-num">${fmtKrw(buy)}</strong> → ${plan.afterPct[m.key].toFixed(1)}%</span>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // Overseas Capital Gains Tax (250만원 비과세 절세 상태 배지 — reflects realized YTD + US direct holdings)
  const cgtBadge = document.getElementById("cgtStatusBadge");
  if (cgtBadge) {
    const realizedManwon = Number(state.cgtRealizedYtdManwon) || 0;
    const generalStocksWithCost = stockItems.filter((it) => !it.isKr && it.account === "general" && it.hasCost);
    const totalUnrealizedGain = generalStocksWithCost
      .map((it) => it.valKrw - it.costKrw)
      .filter((g) => g > 0)
      .reduce((a, x) => a + x, 0);
    if (realizedManwon > 250) {
      const estTaxKrw = Math.round((realizedManwon - 250) * 10000 * 0.22);
      cgtBadge.textContent = `세금 ${fmtKrwCompact(estTaxKrw)} 예상`;
      cgtBadge.className = "badge badge-00";
    } else if (realizedManwon > 0) {
      cgtBadge.textContent = `공제 ${Math.round(250 - realizedManwon)}만 남음`;
      cgtBadge.className = "badge badge-15";
    } else if (realizedManwon < 0) {
      cgtBadge.textContent = `공제 ${Math.round(250 - realizedManwon)}만 확대`;
      cgtBadge.className = "badge badge-15";
    } else if (totalUnrealizedGain >= 2500000) {
      cgtBadge.textContent = "250만 절세 가능";
      cgtBadge.className = "badge badge-15";
    } else {
      cgtBadge.textContent = "250만 비과세 여유";
      cgtBadge.className = "badge badge-10";
    }
  }

  // 12-Month Dividend Calendar Bar Chart (legacy optional DOM)
  const maxM = Math.max(...monthlyKrw, 1);
  const calTotalNote = document.getElementById("calTotalAnnNote");
  if (calTotalNote) calTotalNote.textContent = `연 총 ${fmtKrw(totalAnnDivUsdNet * fx)}`;
  const divCalEl = document.getElementById("divCalendarChart");
  if (divCalEl) {
    divCalEl.innerHTML = monthlyKrw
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
  }

  const peakMonth = monthlyKrw.indexOf(Math.max(...monthlyKrw)) + 1;
  const divCalNote = document.getElementById("divCalendarNote");
  if (divCalNote) {
    divCalNote.textContent =
      maxM > 1
        ? `가장 배당이 큰 달: ${peakMonth}월 (${fmtKrw(monthlyKrw[peakMonth - 1])}) · 월 평균 ${fmtKrw((totalAnnDivUsdNet * fx) / 12)}`
        : "보유 배당 종목을 추가하면 월별 실지급 수령액이 표시됩니다.";
  }

  // Account Filter Chips above Holdings List (mirrors Goals accounts)
  const filterRow = document.getElementById("holdingsAccountFilter");
  if (filterRow) {
    const goalsList = ensureGoalsInitialized();
    const acctSums = {};
    allItems.forEach((it) => {
      const aid = it.accountId || "goal_overseas_direct";
      acctSums[aid] = (acctSums[aid] || 0) + (it.valKrw || 0);
    });
    const curFilter = state.holdingsAccountFilter || "all";
    const chipBtns = [
      `<button type="button" class="chip ${curFilter === "all" ? "active" : ""}" data-h-acct="all">전체 (${allItems.length})</button>`,
      ...goalsList.map((g) => {
        const sub = acctSums[g.id] || 0;
        const lbl = getAccountDisplayName(g.id);
        return `<button type="button" class="chip ${curFilter === g.id ? "active" : ""}" data-h-acct="${g.id}">${lbl}${sub > 0 ? ` ${fmtKrwCompact(sub)}` : ""}</button>`;
      }),
    ];
    filterRow.innerHTML = chipBtns.join("");
  }

  const visibleItems =
    state.holdingsAccountFilter && state.holdingsAccountFilter !== "all"
      ? allItems.filter((it) => it.accountId === state.holdingsAccountFilter)
      : allItems;

  // Detailed Holdings P&L List (legacy container — null-safe now that holdings live inside unified Account Cards)
  const listEl = document.getElementById("holdingsList");
  if (listEl) listEl.innerHTML = visibleItems.length
    ? visibleItems
        .map((it) => {
          const pnlKrw = it.valKrw - it.costKrw;
          const pnlPct = it.costKrw > 0 ? (pnlKrw / it.costKrw) * 100 : 0;
          const pnlCls = pnlKrw > 1 ? "text-green" : pnlKrw < -1 ? "text-red" : "muted";
          const pnlSign = pnlKrw > 0 ? "+" : pnlKrw < 0 ? "-" : "";
          const pnlBlock = it.hasCost
            ? `<span class="${pnlCls}" style="font-weight:800;">${pnlSign}${fmtKrw(Math.abs(pnlKrw))} (${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(1)}%)</span>`
            : `<span class="muted">평단가 미입력 (수정해서 입력)</span>`;
          const acctCls = it.account === "isa" ? "isa" : it.account === "pension" ? "pension" : "";
          const acctLbl = getAccountDisplayName(it.accountId);

          if (it.kind === "custom") {
            return `
              <div class="asset-card-row">
                <div class="asset-row-top">
                  <div>
                    <div class="ticker-code">${it.ticker} <span class="acct-pill ${acctCls}">${acctLbl}</span></div>
                    <div class="price-sub">원금 <span class="sensitive-num">${fmtKrw(it.costKrw)}</span></div>
                  </div>
                  <div style="text-align:right;">
                    <div class="score-pill sensitive-num">${fmtKrw(it.valKrw)}</div>
                    <div class="price-sub sensitive-num">${pnlBlock}</div>
                  </div>
                </div>
                <div class="asset-row-bottom">
                  <span>분류: ${it.role === "growth" ? "성장" : it.role === "dividend" ? "배당" : "안전·현금"}</span>
                  <div style="display:flex; gap:6px;">
                    <button class="secondary-btn" data-edit-custom="${it.id}" style="padding:3px 8px; font-size:11px;" type="button">수정</button>
                    <button class="secondary-btn" data-del-custom="${it.id}" style="padding:3px 8px; font-size:11px; color:var(--down-strong);" type="button">삭제</button>
                  </div>
                </div>
              </div>
            `;
          }

          const avgTxt = it.isKr
            ? it.avgKrw > 0
              ? `평단 ${fmtKrw(it.avgKrw)}`
              : "평단 미입력"
            : it.avgUsd > 0
            ? `평단 ${fmtUsd(it.avgUsd, 2)} (${fmtKrw(it.avgUsd * fx)})`
            : "평단 미입력";
          const curPxTxt = it.isKr ? `현재 ${fmtKrw(it.priceKrw)}` : `현재 ${fmtUsd(it.price, 2)}`;
          const dayChg = Number(it.dayChangePct || 0);
          const dayCls = dayChg >= 0 ? "text-green" : "text-red";
          const dayDeltaSign = (it.dayDeltaKrw || 0) >= 0 ? "+" : "-";
          const dayTag = `<span class="${dayCls}" style="font-weight:700;">오늘 ${dayChg >= 0 ? "+" : ""}${dayChg.toFixed(2)}% (${dayDeltaSign}${fmtKrw(Math.abs(it.dayDeltaKrw || 0))})</span>`;
          const tapAttr = it.isKr
            ? `data-kr-ticker="${it.ticker}"`
            : it.isEtf
            ? `data-etf-chart="${it.ticker}"`
            : `data-ticker="${it.ticker}"`;
          const krBadge = it.isKr ? `<span class="etf-cat-pill">국장</span>` : "";
          return `
            <div class="asset-card-row">
              <div class="asset-row-top" ${tapAttr} style="cursor:pointer;">
                <div>
                  <div class="ticker-code">
                    ${it.displayTitle || it.ticker}${krBadge}
                    <span class="price-sub">${it.qty.toLocaleString()}주</span>
                    <span class="acct-pill ${acctCls}">${acctLbl}</span>
                  </div>
                  <div class="ticker-name">${it.name} · ${curPxTxt}</div>
                </div>
                <div style="text-align:right;">
                  <div class="score-pill sensitive-num">${fmtKrw(it.valKrw)}</div>
                  <div class="price-sub sensitive-num">${pnlBlock}</div>
                </div>
              </div>
              <div class="asset-row-bottom">
                <span class="sensitive-num">${avgTxt} · ${dayTag}</span>
                <div style="display:flex; gap:6px;">
                  <button class="secondary-btn" data-edit-hold="${it.holdKey}" style="padding:3px 8px; font-size:11px;" type="button">수정</button>
                  <button class="secondary-btn" data-del-hold="${it.holdKey}" style="padding:3px 8px; font-size:11px; color:var(--down-strong);" type="button">삭제</button>
                </div>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="muted" style="font-size:13px; text-align:center; padding:16px;">보유 중인 주식·ETF·현금 자산을 추가하면 손익, 리밸런싱, 절세 한도가 자동 계산됩니다.</div>`;

  // Trade History Log
  const thCard = document.getElementById("tradeHistoryCard");
  const thList = document.getElementById("tradeHistoryList");
  if (state.trades.length > 0) {
    thCard.style.display = "block";
    thList.innerHTML = state.trades
      .slice(0, 30)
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
              <div class="score-pill sensitive-num">${Number(tr.qty).toFixed(2)}주 · ${fmtUsd(tr.priceUsd, 2)}</div>
              <div class="price-sub sensitive-num">${fmtKrw(tr.qty * tr.priceUsd * fx)}</div>
            </div>
          </div>
        `;
      })
      .join("");
  } else {
    thCard.style.display = "none";
  }

  // Render deep analytics, X-Ray, Look-Through, Spiderweb, Tax-Loss Harvesting, Account Coach, Pension/ISA, Dividend Suite & FIRE
  renderInsights({
    allItems,
    stockItems,
    evaluated,
    etfs,
    krAssets,
    monthlyKrw,
    rerender: renderAll,
  });

  // Store latest portfolio snapshot for the "현황 확인" summary popup
  lastAssetSummaryData = {
    allItems,
    totalValKrw,
    totalCostKrw,
    totalAnnDivUsdNet,
    totalDayDeltaKrw,
    fx,
  };

  // Live two-way sync to Goals & Briefing tab
  renderGoals(allItems, { onJumpAddAsset: jumpToAddAssetForGoal });
  renderBriefing({ evaluated, etfs, krAssets });
}

let lastAssetSummaryData = null;
let assetSummaryTab = "accounts";

function escapeSummaryHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatHoldingSummaryLine(it) {
  if (it.kind !== "stock") {
    return {
      qtyAvg: `원금 ${fmtKrwCompact(it.costKrw || 0)}`,
      curPx: "",
    };
  }
  const qtyStr = `${Number(it.qty || 0).toLocaleString()}주`;
  const avgStr = it.isKr
    ? it.avgKrw > 0
      ? `평단 ${fmtKrw(it.avgKrw)}`
      : "평단 미입력"
    : it.avgUsd > 0
    ? `평단 ${fmtUsd(it.avgUsd, 2)}`
    : "평단 미입력";
  const curPx = it.isKr
    ? it.priceKrw > 0
      ? `현재 ${fmtKrw(it.priceKrw)}`
      : ""
    : it.price > 0
    ? `현재 ${fmtUsd(it.price, 2)}`
    : "";
  return { qtyAvg: `${qtyStr} · ${avgStr}`, curPx };
}

function buildAssetSummaryModel() {
  const snap = lastAssetSummaryData || {
    allItems: [],
    totalValKrw: 0,
    totalCostKrw: 0,
    totalAnnDivUsdNet: 0,
    totalDayDeltaKrw: 0,
    fx: getFx(),
  };
  const goals = ensureGoalsInitialized();
  const byGoal = {};
  (snap.allItems || []).forEach((it) => {
    const gid = mapLegacyAccountToGoalId(it.accountId || it.account);
    if (!byGoal[gid]) byGoal[gid] = [];
    byGoal[gid].push(it);
  });

  const accounts = goals.map((g) => {
    const items = (byGoal[g.id] || []).slice().sort((a, b) => (b.valKrw || 0) - (a.valKrw || 0));
    const valKrw = items.reduce((a, x) => a + (x.valKrw || 0), 0);
    const costKrw = items.reduce((a, x) => a + (x.costKrw || 0), 0);
    const gainKrw = valKrw - costKrw;
    const gainPct = costKrw > 0 ? (gainKrw / costKrw) * 100 : 0;
    const sched = computeAutoScheduleStatus(g.autoSchedule);
    const isOngoing = !!g.isAutoOngoing || (!!sched && (!g.targetManwon || g.targetManwon <= 0));
    const curManwon = sched ? sched.totalNowManwon : Math.max(0, Number(g.currentManwon) || 0);
    const tgtManwon = Math.max(0, Number(g.targetManwon) || 0);
    return {
      id: g.id,
      name: g.name,
      badge: g.badge || "",
      isOngoing,
      curManwon,
      tgtManwon,
      valKrw,
      costKrw,
      gainKrw,
      gainPct,
      weightPct: snap.totalValKrw > 0 ? (valKrw / snap.totalValKrw) * 100 : 0,
      items,
    };
  });

  // Include any orphaned holdings whose accountId doesn't match a goal
  Object.keys(byGoal).forEach((gid) => {
    if (!goals.some((g) => g.id === gid)) {
      const items = byGoal[gid].slice().sort((a, b) => (b.valKrw || 0) - (a.valKrw || 0));
      const valKrw = items.reduce((a, x) => a + (x.valKrw || 0), 0);
      const costKrw = items.reduce((a, x) => a + (x.costKrw || 0), 0);
      const gainKrw = valKrw - costKrw;
      accounts.push({
        id: gid,
        name: getAccountDisplayName(gid),
        badge: "기타",
        isOngoing: false,
        curManwon: 0,
        tgtManwon: 0,
        valKrw,
        costKrw,
        gainKrw,
        gainPct: costKrw > 0 ? (gainKrw / costKrw) * 100 : 0,
        weightPct: snap.totalValKrw > 0 ? (valKrw / snap.totalValKrw) * 100 : 0,
        items,
      });
    }
  });

  const allSorted = (snap.allItems || []).slice().sort((a, b) => (b.valKrw || 0) - (a.valKrw || 0));
  return { snap, accounts, allSorted };
}

function buildAssetSummaryPlainText() {
  const { snap, accounts } = buildAssetSummaryModel();
  const pnlKrw = snap.totalValKrw - snap.totalCostKrw;
  const pnlPct = snap.totalCostKrw > 0 ? (pnlKrw / snap.totalCostKrw) * 100 : 0;
  const sgn = pnlKrw > 0 ? "+" : pnlKrw < 0 ? "-" : "";
  const lines = [
    `[내 자산 · 계좌 현황 요약] (${todayLocalIso()})`,
    `총 평가금액: ${fmtKrw(snap.totalValKrw)} (${fmtUsd(snap.totalValKrw / Math.max(1, snap.fx), 0)})`,
    `총 투자원금: ${fmtKrw(snap.totalCostKrw)} | 평가손익: ${sgn}${fmtKrw(Math.abs(pnlKrw))} (${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(1)}%)`,
    `예상 월 배당(세후): ${fmtKrw((snap.totalAnnDivUsdNet * snap.fx) / 12)} (연 ${fmtKrw(snap.totalAnnDivUsdNet * snap.fx)})`,
    "",
  ];
  accounts.forEach((acc) => {
    const contribTxt = acc.isOngoing
      ? `적립 ${fmtKrwCompact(Math.round(acc.curManwon * 10000))}`
      : acc.tgtManwon > 0
      ? `납입 ${fmtKrwCompact(Math.round(acc.curManwon * 10000))}/${fmtKrwCompact(Math.round(acc.tgtManwon * 10000))}`
      : "";
    const accHead = `■ ${acc.name} — 평가 ${fmtKrw(acc.valKrw)} (${acc.weightPct.toFixed(1)}%)${contribTxt ? ` · ${contribTxt}` : ""}`;
    lines.push(accHead);
    if (!acc.items.length) {
      lines.push("  - 등록된 보유 종목 없음");
    } else {
      acc.items.forEach((it) => {
        const { qtyAvg } = formatHoldingSummaryLine(it);
        const p = (it.valKrw || 0) - (it.costKrw || 0);
        const pp = it.costKrw > 0 ? (p / it.costKrw) * 100 : 0;
        const ps = p > 0 ? "+" : p < 0 ? "-" : "";
        const pnlStr = it.hasCost ? `${ps}${fmtKrw(Math.abs(p))} (${pp >= 0 ? "+" : ""}${pp.toFixed(1)}%)` : "평단 미입력";
        lines.push(`  - ${it.displayTitle || it.ticker}: ${qtyAvg} | ${fmtKrw(it.valKrw || 0)} | ${pnlStr}`);
      });
    }
  });
  return lines.join("\n");
}

function renderAssetSummaryModalBody() {
  const bodyEl = document.getElementById("assetSummaryBody");
  if (!bodyEl) return;
  const { snap, accounts, allSorted } = buildAssetSummaryModel();
  const totalValKrw = snap.totalValKrw || 0;
  const totalCostKrw = snap.totalCostKrw || 0;
  const pnlKrw = totalValKrw - totalCostKrw;
  const pnlPct = totalCostKrw > 0 ? (pnlKrw / totalCostKrw) * 100 : 0;
  const pnlCls = pnlKrw > 1 ? "text-green" : pnlKrw < -1 ? "text-red" : "muted";
  const pnlSign = pnlKrw > 0 ? "+" : pnlKrw < 0 ? "-" : "";
  const monthlyDivKrw = (snap.totalAnnDivUsdNet * snap.fx) / 12;
  const activeAcctCount = accounts.filter((a) => a.items.length > 0 || a.curManwon > 0).length;

  const accountsHtml = accounts
    .map((acc) => {
      const aCls = acc.gainKrw > 1 ? "text-green" : acc.gainKrw < -1 ? "text-red" : "muted";
      const aSign = acc.gainKrw > 0 ? "+" : acc.gainKrw < 0 ? "-" : "";
      const contribMeta = acc.isOngoing
        ? `현재 총 적립액 <strong>${fmtKrwCompact(Math.round(acc.curManwon * 10000))}</strong>`
        : acc.tgtManwon > 0
        ? `납입 <strong>${fmtKrwCompact(Math.round(acc.curManwon * 10000))}</strong> / ${fmtKrwCompact(Math.round(acc.tgtManwon * 10000))} (${Math.min(100, (acc.curManwon / acc.tgtManwon) * 100).toFixed(0)}%)`
        : "";
      const holdItemsHtml = acc.items.length
        ? acc.items
            .map((it) => {
              const title = it.displayTitle || it.ticker;
              const { qtyAvg, curPx } = formatHoldingSummaryLine(it);
              const val = it.valKrw || 0;
              const cost = it.costKrw || 0;
              const p = val - cost;
              const pp = cost > 0 ? (p / cost) * 100 : 0;
              const pCls = p > 1 ? "text-green" : p < -1 ? "text-red" : "muted";
              const pSgn = p > 0 ? "+" : p < 0 ? "-" : "";
              const wPct = totalValKrw > 0 ? (val / totalValKrw) * 100 : 0;
              const pnlTxt = it.hasCost
                ? `<span class="${pCls} sensitive-num" style="font-weight:700; white-space:nowrap;">${pSgn}${fmtKrw(Math.abs(p))} (${pp >= 0 ? "+" : ""}${pp.toFixed(1)}%)</span>`
                : `<span class="muted" style="white-space:nowrap;">평단 미입력</span>`;
              return `
                <div class="summary-hold-item">
                  <div class="summary-hold-top">
                    <span class="summary-hold-name">${escapeSummaryHtml(title)}</span>
                    <strong class="sensitive-num" style="font-size:13px; white-space:nowrap;">${fmtKrw(val)}</strong>
                  </div>
                  <div class="summary-hold-sub">
                    <span class="sensitive-num">${escapeSummaryHtml(qtyAvg)}</span>
                    <span>${pnlTxt}</span>
                  </div>
                  <div class="summary-hold-sub" style="margin-top:2px; font-size:10.5px;">
                    <span class="sensitive-num">${curPx ? `${escapeSummaryHtml(curPx)} · ` : ""}비중 ${wPct.toFixed(1)}%</span>
                    ${it.hasCost ? `<span class="sensitive-num" style="white-space:nowrap;">원금 ${fmtKrw(cost)}</span>` : ""}
                  </div>
                </div>
              `;
            })
            .join("")
        : `<div class="muted" style="font-size:11.5px; padding:8px 0 2px;">등록된 보유 종목이 없습니다.</div>`;

      return `
        <div class="summary-acct-card">
          <div class="summary-acct-head">
            <div style="min-width:0;">
              <div class="summary-acct-title">
                <span>${escapeSummaryHtml(acc.name)}</span>
                ${acc.badge ? `<span class="etf-cat-pill" style="margin-left:0;">${escapeSummaryHtml(acc.badge)}</span>` : ""}
              </div>
              ${contribMeta ? `<div style="font-size:11px; color:var(--muted); margin-top:3px;" class="sensitive-num">${contribMeta}</div>` : ""}
            </div>
            <div style="text-align:right; flex-shrink:0;">
              <div style="font-size:14px; font-weight:800; color:var(--text-strong);" class="sensitive-num">${fmtKrw(acc.valKrw)}</div>
              <div style="font-size:11px; margin-top:1px;" class="sensitive-num">
                ${
                  acc.items.length
                    ? `<span class="${aCls}" style="font-weight:700; white-space:nowrap;">${aSign}${fmtKrw(Math.abs(acc.gainKrw))} (${acc.gainPct >= 0 ? "+" : ""}${acc.gainPct.toFixed(1)}%)</span>`
                    : `<span class="muted">비중 0.0%</span>`
                }
              </div>
            </div>
          </div>
          ${
            acc.items.length
              ? `<div class="summary-acct-meta">
                   <span>보유 ${acc.items.length}종목 · 원금 <strong class="sensitive-num">${fmtKrw(acc.costKrw)}</strong></span>
                   <span>전체 비중 <strong>${acc.weightPct.toFixed(1)}%</strong></span>
                 </div>`
              : ""
          }
          <div class="summary-hold-list">${holdItemsHtml}</div>
        </div>
      `;
    })
    .join("");

  const allItemsHtml = allSorted.length
    ? `<div class="summary-acct-card" style="padding-top:6px; padding-bottom:6px;">
         ${allSorted
           .map((it) => {
             const title = it.displayTitle || it.ticker;
             const acctLbl = getAccountDisplayName(it.accountId || it.account);
             const { qtyAvg, curPx } = formatHoldingSummaryLine(it);
             const val = it.valKrw || 0;
             const cost = it.costKrw || 0;
             const p = val - cost;
             const pp = cost > 0 ? (p / cost) * 100 : 0;
             const pCls = p > 1 ? "text-green" : p < -1 ? "text-red" : "muted";
             const pSgn = p > 0 ? "+" : p < 0 ? "-" : "";
             const wPct = totalValKrw > 0 ? (val / totalValKrw) * 100 : 0;
             const pnlTxt = it.hasCost
               ? `<span class="${pCls} sensitive-num" style="font-weight:700; white-space:nowrap;">${pSgn}${fmtKrw(Math.abs(p))} (${pp >= 0 ? "+" : ""}${pp.toFixed(1)}%)</span>`
               : `<span class="muted" style="white-space:nowrap;">평단 미입력</span>`;
             return `
               <div class="summary-hold-item">
                 <div class="summary-hold-top">
                   <span class="summary-hold-name">${escapeSummaryHtml(title)} <span class="acct-pill" style="font-size:10px; margin-left:3px;">${escapeSummaryHtml(acctLbl)}</span></span>
                   <strong class="sensitive-num" style="font-size:13px; white-space:nowrap;">${fmtKrw(val)}</strong>
                 </div>
                 <div class="summary-hold-sub">
                   <span class="sensitive-num">${escapeSummaryHtml(qtyAvg)}</span>
                   <span>${pnlTxt}</span>
                 </div>
                 <div class="summary-hold-sub" style="margin-top:2px; font-size:10.5px;">
                   <span class="sensitive-num">${curPx ? `${escapeSummaryHtml(curPx)} · ` : ""}비중 ${wPct.toFixed(1)}%</span>
                   ${it.hasCost ? `<span class="sensitive-num" style="white-space:nowrap;">원금 ${fmtKrw(cost)}</span>` : ""}
                 </div>
               </div>
             `;
           })
           .join("")}
       </div>`
    : `<div class="summary-acct-card" style="text-align:center; padding:18px; color:var(--muted); font-size:12.5px;">등록된 보유 종목이 없습니다.</div>`;

  bodyEl.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px;">
      <div>
        <div style="font-size:17px; font-weight:800; color:var(--text-strong);">내 자산 · 계좌 현황</div>
        <div class="muted" style="font-size:11px; margin-top:2px;">${todayLocalIso()} 기준 · ${activeAcctCount}개 계좌 · ${allSorted.length}종목</div>
      </div>
      <span class="badge ${pnlKrw >= 0 ? "badge-15" : "badge-00"}" style="font-size:11px;">
        ${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(1)}%
      </span>
    </div>

    <div class="summary-hero-box">
      <div style="font-size:11px; color:var(--muted); font-weight:600;">총 평가금액</div>
      <div style="font-size:23px; font-weight:800; color:var(--text-strong); margin-top:2px;" class="sensitive-num">${fmtKrw(totalValKrw)}</div>
      <div class="muted sensitive-num" style="font-size:11.5px; margin-top:1px;">${fmtUsd(totalValKrw / Math.max(1, snap.fx), 2)} · 환율 ₩${Math.round(snap.fx).toLocaleString()}/$</div>

      <div class="summary-kpi-grid">
        <div class="summary-kpi-cell">
          <div class="lbl">총 투자원금</div>
          <div class="val sensitive-num">${fmtKrw(totalCostKrw)}</div>
        </div>
        <div class="summary-kpi-cell">
          <div class="lbl">총 평가손익</div>
          <div class="val ${pnlCls} sensitive-num">${pnlSign}${fmtKrw(Math.abs(pnlKrw))}</div>
        </div>
        <div class="summary-kpi-cell">
          <div class="lbl">예상 월 배당 (세후)</div>
          <div class="val text-green sensitive-num">${fmtKrw(monthlyDivKrw)}</div>
        </div>
        <div class="summary-kpi-cell">
          <div class="lbl">보유 계좌 · 종목</div>
          <div class="val">${accounts.length}계좌 · ${allSorted.length}종목</div>
        </div>
      </div>
    </div>

    <div class="segmented" id="assetSummaryViewToggle" style="margin-bottom:10px;">
      <button type="button" data-sum-tab="accounts" class="${assetSummaryTab === "accounts" ? "active" : ""}">계좌별 정리 (${accounts.length})</button>
      <button type="button" data-sum-tab="holdings" class="${assetSummaryTab === "holdings" ? "active" : ""}">전체 종목 (${allSorted.length})</button>
    </div>

    ${assetSummaryTab === "accounts" ? accountsHtml : allItemsHtml}
  `;

  bodyEl.querySelectorAll("#assetSummaryViewToggle button").forEach((btn) => {
    btn.onclick = () => {
      assetSummaryTab = btn.dataset.sumTab;
      renderAssetSummaryModalBody();
    };
  });
}

function openAssetSummaryModal() {
  renderAssetSummaryModalBody();
  openModalSheet(document.getElementById("assetSummaryModal"));
}

// ---------------------------------------------------------------------------
// Plan vs Actual Monthly Asset Trajectory Renderer
// ---------------------------------------------------------------------------

function renderAssetTrajectory(currentTotalValKrw, currentTotalCostKrw = 0) {
  const tf = state.assetTrendTf || "daily";
  const series = buildAssetTrendSeries(tf, currentTotalValKrw, currentTotalCostKrw);
  const { summary, points } = series;

  document.querySelectorAll("#trendTfToggle button").forEach((b) => {
    b.classList.toggle("active", b.dataset.ttf === tf);
  });

  const tfLabelMap = { daily: "전일 대비", weekly: "전주 대비", monthly: "전월 대비" };
  const colDateMap = { daily: "날짜", weekly: "주차", monthly: "월" };

  const badge = document.getElementById("trackerGapBadge");
  if (badge) {
    badge.textContent = summary.totalDailyCount > 0 ? `매일 자동 기록 · ${summary.totalDailyCount}일` : "매일 자동 기록";
    badge.className = `badge ${summary.totalDailyCount > 0 ? "badge-15" : "badge-10"}`;
  }

  const prevLbl = document.getElementById("trackerPrevLbl");
  if (prevLbl) prevLbl.textContent = tfLabelMap[tf] || "직전 대비";
  const colDateEl = document.getElementById("trackerColDate");
  if (colDateEl) colDateEl.textContent = colDateMap[tf] || "날짜";

  document.getElementById("trackerActualNow").textContent = fmtKrwCompact(summary.actualNow);
  const costSubEl = document.getElementById("trackerCostSub");
  if (costSubEl) costSubEl.textContent = `원금 ${fmtKrwCompact(summary.costNow)}`;

  const prevEl = document.getElementById("trackerExpectedNow");
  const prevPctEl = document.getElementById("trackerPrevPct");
  if (summary.prevDeltaKrw === null) {
    prevEl.textContent = "-";
    prevEl.className = "macro-val sensitive-num muted";
    if (prevPctEl) prevPctEl.textContent = "첫 기록";
  } else {
    const s = summary.prevDeltaKrw > 0 ? "+" : summary.prevDeltaKrw < 0 ? "-" : "";
    prevEl.textContent = `${s}${fmtKrwCompact(Math.abs(summary.prevDeltaKrw))}`;
    prevEl.className = `macro-val sensitive-num ${summary.prevDeltaKrw > 0 ? "text-green" : summary.prevDeltaKrw < 0 ? "text-red" : ""}`;
    if (prevPctEl) prevPctEl.textContent = `${summary.prevDeltaPct >= 0 ? "+" : ""}${summary.prevDeltaPct.toFixed(1)}%`;
  }

  const gapEl = document.getElementById("trackerGapNow");
  const gapPctEl = document.getElementById("trackerGapPct");
  if (summary.periodDeltaKrw === null) {
    gapEl.textContent = "-";
    gapEl.className = "macro-val sensitive-num muted";
    gapPctEl.textContent = summary.firstLabel ? `${summary.firstLabel} 시작` : "기록 대기";
  } else {
    const s = summary.periodDeltaKrw > 0 ? "+" : summary.periodDeltaKrw < 0 ? "-" : "";
    gapEl.textContent = `${s}${fmtKrwCompact(Math.abs(summary.periodDeltaKrw))}`;
    gapEl.className = `macro-val sensitive-num ${summary.periodDeltaKrw > 0 ? "text-green" : summary.periodDeltaKrw < 0 ? "text-red" : ""}`;
    gapPctEl.textContent = `${summary.periodDeltaPct >= 0 ? "+" : ""}${summary.periodDeltaPct.toFixed(1)}% (${summary.firstLabel}~)`;
  }

  const chartBox = document.getElementById("trackerChartContainer");
  if (chartBox) {
    chartBox.innerHTML = renderAssetTrendSvg(series);
    attachTrendScrub(chartBox, document.getElementById("trackerScrubHud"), series);
  }

  const tbody = document.getElementById("trackerHistoryTable");
  if (tbody) {
    if (!points.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="muted" style="text-align:center; padding:12px;">자산을 등록하면 오늘부터 매일 자동으로 기록됩니다.</td></tr>`;
    } else {
      tbody.innerHTML = [...points]
        .reverse()
        .slice(0, 30)
        .map((r) => {
          const dHtml =
            r.deltaKrw === null
              ? `<span class="muted">-</span>`
              : `<span class="${r.deltaKrw > 0 ? "text-green" : r.deltaKrw < 0 ? "text-red" : "muted"}" style="font-weight:700;">${r.deltaKrw > 0 ? "+" : r.deltaKrw < 0 ? "-" : ""}${fmtKrwCompact(Math.abs(r.deltaKrw))} <span style="font-size:10px;">(${r.deltaPct >= 0 ? "+" : ""}${r.deltaPct.toFixed(1)}%)</span></span>`;
          const pCls = r.pnlKrw > 1 ? "text-green" : r.pnlKrw < -1 ? "text-red" : "muted";
          const pSign = r.pnlKrw > 0 ? "+" : r.pnlKrw < 0 ? "-" : "";
          const tag = r.auto ? "" : `<span class="muted" style="font-size:9px;"> 수동</span>`;
          return `
            <tr>
              <td><strong>${r.label}</strong>${tag}</td>
              <td class="sensitive-num"><strong>${fmtKrwCompact(r.actualKrw)}</strong></td>
              <td class="sensitive-num">${dHtml}</td>
              <td class="${pCls} sensitive-num" style="font-weight:700;">${pSign}${fmtKrwCompact(Math.abs(r.pnlKrw))}</td>
              <td style="text-align:center;"><button data-del-snap="${r.date}" style="background:none; border:none; color:#787b86; cursor:pointer; font-size:12px;" title="기록 삭제" type="button">✕</button></td>
            </tr>
          `;
        })
        .join("");
    }
  }
}

// ---------------------------------------------------------------------------
// Detail Bottom Sheets (5-Year Range + 1Y/3Y/5Y Live DCA Backtest + Chart)
// ---------------------------------------------------------------------------

function populateDetail5yAnalytics(stats, isKrwNative = false) {
  if (!stats) return;
  const fmtPx = (v) => (isKrwNative ? fmtKrw(v) : fmtUsd(v, 2));

  const rangeSlot = document.getElementById("detail5yRangeSlot");
  if (rangeSlot) {
    const retCls = stats.ret5yPct >= 0 ? "text-green" : "text-red";
    const retSign = stats.ret5yPct >= 0 ? "+" : "";
    const cagrTxt =
      stats.cagr5yPct !== null
        ? ` · 연평균(CAGR) <strong class="${retCls}">${stats.cagr5yPct >= 0 ? "+" : ""}${stats.cagr5yPct}%</strong>`
        : "";
    rangeSlot.innerHTML = `
      <div style="margin-top:10px; padding-top:8px; border-top:1px solid var(--border-subtle);">
        <div style="display:flex; justify-content:space-between; font-size:11px; color:var(--muted); margin-bottom:2px;">
          <span>최근 ${stats.yearsSpan}년 수익률: <strong class="${retCls}">${retSign}${stats.ret5yPct}%</strong>${cagrTxt}</span>
          <span>5년 내 위치 <strong>${Math.round(stats.pos5y)}%</strong></span>
        </div>
        <div class="range-track" style="margin:7px 0 5px;"><div class="range-dot" style="left:${stats.pos5y}%;"></div></div>
        <div style="display:flex; justify-content:space-between; font-size:10.5px; color:var(--muted);">
          <span>5년 최저 ${fmtPx(stats.low5y)}</span>
          <span>5년 최고 ${fmtPx(stats.high5y)}</span>
        </div>
      </div>
    `;
  }

  const btSlot = document.getElementById("detailMultiBtSlot");
  if (btSlot && stats.backtests && Object.keys(stats.backtests).length) {
    const availYrs = [5, 3, 1].filter((y) => stats.backtests[y]);
    if (!availYrs.length) return;
    const renderBtPeriod = (yr) => {
      const selYr = stats.backtests[yr] ? yr : availYrs[0];
      state.detailBtYears = selYr;
      const b = stats.backtests[selYr];
      const yrsBtns = [1, 3, 5]
        .filter((y) => stats.backtests[y])
        .map(
          (y) =>
            `<button type="button" class="tv-btn ${y === selYr ? "active" : ""}" data-detail-bt-yr="${y}" style="padding:3px 8px; font-size:11px;">${y}년</button>`
        )
        .join("");

      btSlot.innerHTML = `
        <div class="bt-box">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:8px; flex-wrap:wrap;">
            <div>
              <strong style="font-size:12.5px; color:var(--text-strong);">${selYr}년 스마트 분할매수 백테스트</strong>
              <span class="muted" style="font-size:10.5px; margin-left:4px;">(${b.startYm}~${b.endYm})</span>
            </div>
            <div style="display:flex; align-items:center; gap:4px;">
              <div class="tv-btn-group">${yrsBtns}</div>
              <span class="badge ${b.alpha >= 0 ? "badge-15" : "badge-05"}" style="font-size:10.5px;">
                초과 ${b.alpha >= 0 ? "+" : ""}${b.alpha}%p
              </span>
            </div>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px; text-align:center; font-size:12.5px;">
            <div><div class="muted" style="font-size:10.5px;">단순 정액매수</div><strong>${b.fixedRet >= 0 ? "+" : ""}${b.fixedRet}%</strong></div>
            <div><div class="muted" style="font-size:10.5px;">스마트 분할매수</div><strong class="text-accent">${b.smartRet >= 0 ? "+" : ""}${b.smartRet}%</strong></div>
            <div><div class="muted" style="font-size:10.5px;">평단가 절감</div><strong class="${b.avgDiff <= 0 ? "text-green" : "text-amber"}">${b.avgDiff >= 0 ? "+" : ""}${b.avgDiff}%</strong></div>
          </div>
        </div>
      `;

      btSlot.querySelectorAll("[data-detail-bt-yr]").forEach((btn) => {
        btn.onclick = () => renderBtPeriod(Number(btn.dataset.detailBtYr));
      });
    };
    renderBtPeriod(stats.backtests[state.detailBtYears] ? state.detailBtYears : availYrs[0]);
  }
}

function openKrDetail(code) {
  const k = getEvaluatedKrAssets().find((x) => x.ticker === code);
  if (!k) return;
  const held = state.holdings[k.ticker] || { qty: 0, avgKrw: 0, account: "general" };
  const memo = state.memos[k.ticker] || "";
  const ddPct = ((k.drawdown_52w || 0) * 100).toFixed(1);
  const maPct = ((k.ma200_gap || 0) * 100).toFixed(1);
  const chg = Number(k.day_change_pct || 0);
  const chgCls = chg >= 0 ? "text-green" : "text-red";

  document.getElementById("detailBody").innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:10px;">
      <div>
        <div style="font-size:19px; font-weight:800; color:var(--text-strong);">
          ${k.name} <span class="etf-cat-pill">${k.kind === "etf" ? "국내ETF" : "코스피"}</span>
        </div>
        <div style="font-size:12px; color:var(--muted); margin-top:2px;">
          ${k.ticker} · <strong style="color:var(--text-strong);">${fmtKrw(k.price_krw)}</strong>
          <span class="${chgCls}" style="font-weight:700;">(${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%)</span>
        </div>
      </div>
      <span class="badge ${k.liveBadgeCls}" style="font-size:12px; padding:5px 10px;">${k.liveShort}</span>
    </div>

    <div class="chart-box">
      ${tvChartShellHtml("KRX 원화(₩) · 5년 일/주/월 차트")}
      <div id="detail5yRangeSlot"></div>
    </div>

    <div id="detailMultiBtSlot"></div>

    <div class="debate-grid">
      <div class="debate-box debate-bull">
        <strong class="text-green">매수 참고 근거</strong>
        <ul>${(k.bull_points || [k.label]).map((p) => `<li>${p}</li>`).join("")}</ul>
      </div>
      <div class="debate-box debate-bear">
        <strong class="text-red">주의 리스크</strong>
        <ul>${(k.bear_points || ["국내 증시 변동성 유의"]).map((p) => `<li>${p}</li>`).join("")}</ul>
      </div>
    </div>

    <div class="breakdown-grid" style="margin-bottom:12px;">
      <div class="bd-item"><span class="muted">현재가 (KRW)</span><strong>${fmtKrw(k.price_krw)}</strong></div>
      <div class="bd-item"><span class="muted">52주 고점 대비</span><strong>${ddPct}%</strong></div>
      <div class="bd-item"><span class="muted">52주 최고 / 최저</span><strong>${fmtKrwCompact(k.high_52w_krw)} / ${fmtKrwCompact(k.low_52w_krw)}</strong></div>
      <div class="bd-item"><span class="muted">200일선 이격도</span><strong>${k.ma200_gap >= 0 ? "+" : ""}${maPct}%</strong></div>
      <div class="bd-item"><span class="muted">RSI (14일)</span><strong>${Number(k.rsi_14 || 50).toFixed(1)}</strong></div>
      <div class="bd-item"><span class="muted">연 배당률</span><strong>${Number(k.dividend_yield_pct || 0).toFixed(2)}%</strong></div>
    </div>

    <div class="goal-subbox" style="margin-top:0;">
      <div style="font-size:12px; font-weight:700; margin-bottom:8px; color:var(--text-strong);">${k.name} 보유 수량 · 평단가(₩) · 계좌 기록</div>
      <div class="input-grid" style="grid-template-columns: minmax(0,1fr) minmax(0,1fr) minmax(0,1fr); margin-bottom:8px;">
        <div class="field">
          <label>보유 주수</label>
          <input id="detailHoldQty" type="number" min="0" step="any" value="${held.qty || ""}" placeholder="0" style="font-size:13px;" />
        </div>
        <div class="field">
          <label>평단가 (₩)</label>
          <input id="detailHoldAvgKrw" type="number" min="0" step="100" value="${held.avgKrw || ""}" placeholder="150000" style="font-size:13px;" />
        </div>
        <div class="field">
          <label>계좌</label>
          <select id="detailHoldAcc" class="select-input" style="font-size:12.5px;">
            <option value="general" ${held.account === "general" ? "selected" : ""}>일반</option>
            <option value="isa" ${held.account === "isa" ? "selected" : ""}>ISA</option>
            <option value="pension" ${held.account === "pension" ? "selected" : ""}>연금</option>
          </select>
        </div>
      </div>
      <input id="detailMemoInput" class="memo-input" type="text" value="${memo.replace(/"/g, "&quot;")}" placeholder="예: ISA 계좌 적립 중, 분할매수 기준" style="background:var(--surface);" />
      <button id="saveDetailNoteBtn" class="primary-btn" type="button" style="font-size:13px;">국장 보유량 · 메모 저장</button>
    </div>
  `;

  document.getElementById("saveDetailNoteBtn").onclick = () => {
    const qty = Math.max(0, Number(document.getElementById("detailHoldQty").value) || 0);
    const avgKrw = Math.max(0, Number(document.getElementById("detailHoldAvgKrw").value) || 0);
    const account = document.getElementById("detailHoldAcc").value || "general";
    const note = document.getElementById("detailMemoInput").value.trim();
    if (qty > 0) state.holdings[k.ticker] = { qty, avgKrw, avgUsd: 0, currency: "KRW", account };
    else delete state.holdings[k.ticker];
    if (note) state.memos[k.ticker] = note;
    else delete state.memos[k.ticker];
    saveLocalState();
    renderAll();
    showToast(`${k.name} ${qty}주 자산에 반영 완료`);
  };

  openModalSheet(document.getElementById("detailModal"));
  mountTradingViewChart(k.ticker, k.sparkline_1y || [], {
    onRender: renderAll,
    onSyncSettings: syncSettingsUI,
    isKrwNative: true,
    heldAvgPrice: held.avgKrw || 0,
    onStatsReady: (st) => populateDetail5yAnalytics(st, true),
  });
}

function openEtfDetail(ticker, forceModal = true) {
  const e = getEvaluatedEtfs().find((x) => x.ticker === ticker);
  if (!e) return;
  const starred = state.watchlist.includes(e.ticker);
  const px = fmtPricePair(e.price);
  const ddPct = ((e.drawdown_52w || 0) * 100).toFixed(1);
  const maPct = ((e.ma200_gap || 0) * 100).toFixed(1);
  const held = state.holdings[e.ticker] || { qty: 0, avgUsd: 0, account: "general" };
  const memo = state.memos[e.ticker] || "";
  const bd = e.breakdown || {};
  const bt = e.backtest_1y || {};

  const axisBar = (label, val, maxVal, color) => {
    const pct = maxVal > 0 ? Math.max(0, Math.min(100, (val / maxVal) * 100)) : 0;
    return `
      <div class="bar-row">
        <div class="bar-head"><span>${label}</span><strong>${Number(val || 0).toFixed(1)} / ${maxVal}</strong></div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%; background:${color};"></div></div>
      </div>
    `;
  };

  const btHtml =
    bt.fixed_dca_return_pct !== undefined
      ? `
      <div class="bt-box">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <strong style="font-size:12px; color:var(--text-strong);">지난 1년 ETF 스마트 분할매수 백테스트</strong>
          <span class="badge ${bt.alpha_pct >= 0 ? "badge-15" : "badge-05"}" style="font-size:10px;">
            초과수익 ${bt.alpha_pct >= 0 ? "+" : ""}${bt.alpha_pct}%p
          </span>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px; text-align:center; font-size:12px;">
          <div><div class="muted" style="font-size:10px;">정액 매수</div><strong>${bt.fixed_dca_return_pct >= 0 ? "+" : ""}${bt.fixed_dca_return_pct}%</strong></div>
          <div><div class="muted" style="font-size:10px;">스마트 매수</div><strong class="text-accent">${bt.smart_dca_return_pct >= 0 ? "+" : ""}${bt.smart_dca_return_pct}%</strong></div>
          <div><div class="muted" style="font-size:10px;">평단가 차이</div><strong class="${bt.avg_cost_diff_pct <= 0 ? "text-green" : "text-amber"}">${bt.avg_cost_diff_pct >= 0 ? "+" : ""}${bt.avg_cost_diff_pct}%</strong></div>
        </div>
      </div>`
      : "";

  const payMonthsTxt =
    e.dividend_pay_months && e.dividend_pay_months.length
      ? e.dividend_pay_months.length >= 12
        ? "매월 (월배당)"
        : e.dividend_pay_months.join("·") + "월"
      : "-";

  document.getElementById("detailBody").innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:10px;">
      <div>
        <div style="font-size:20px; font-weight:800; color:var(--text-strong);">
          ${e.ticker} <span class="etf-cat-pill">${ETF_CAT_KO[e.category] || "ETF"}</span>
          <span id="detailHeaderPrice" style="font-size:15px; color:var(--text); font-weight:700; margin-left:4px;">${px.primary}</span>
        </div>
        <div style="font-size:11px; color:var(--muted);">${e.name} · ${px.secondary}</div>
      </div>
      <button class="secondary-btn" id="modalStarBtn" type="button">${starred ? "★ 관심" : "☆ 관심"}</button>
    </div>

    <div style="display:flex; align-items:center; justify-content:space-between; background:var(--surface-2); border:1px solid var(--border); border-radius:6px; padding:10px 12px; margin-bottom:10px;">
      <div>
        <div class="muted" style="font-size:10px;">ETF 매수 · 비추천 점수 (배수 ${e.liveMult.toFixed(1)}x)</div>
        <div style="font-size:24px; font-weight:800; color:var(--text-strong);">${e.liveTotal.toFixed(1)}<span style="font-size:12px; color:var(--muted);"> / 100</span></div>
        <div style="font-size:11px; color:var(--muted); margin-top:2px;">${(e.summary_reasons && e.summary_reasons[0]) || ""}</div>
      </div>
      <span class="badge ${e.liveBadgeCls}" style="font-size:13px; padding:6px 12px;">${e.liveShort}</span>
    </div>

    <div class="chart-box">
      ${tvChartShellHtml(e.ex_dividend_date ? "최근 배당락: " + e.ex_dividend_date : "5년 일/주/월 차트")}
      <div id="detail5yRangeSlot"></div>
    </div>

    <div class="debate-grid">
      <div class="debate-box debate-bull">
        <strong class="text-green">매수 찬성 근거</strong>
        <ul>${(e.bull_points || ["장기 분산 적립에 유리한 대표 ETF"]).map((p) => `<li>${p}</li>`).join("")}</ul>
      </div>
      <div class="debate-box debate-bear">
        <strong class="text-red">주의 · 비추천 리스크</strong>
        <ul>${(e.bear_points || ["거시 변동성 유의"]).map((p) => `<li>${p}</li>`).join("")}</ul>
      </div>
    </div>

    <div id="detailMultiBtSlot">${btHtml}</div>

    ${
      bd.pullback_pts !== undefined
        ? `<div style="margin-bottom:12px;">
            ${axisBar("52주 고점 대비 낙폭", bd.pullback_pts, 35, "#059669")}
            ${axisBar("시장 공포 타이밍", bd.fear_pts, 25, "#7c3aed")}
            ${axisBar("RSI(14) 과매도 · 과열 해소", bd.rsi_pts, 22, "#d97706")}
            ${axisBar("200일선 이격도 매력", bd.trend_pts, 18, "#2563eb")}
          </div>`
        : ""
    }

    <div class="breakdown-grid" style="margin-bottom:12px;">
      <div class="bd-item"><span class="muted">운용보수(연)</span><strong>${e.expense_ratio_pct !== undefined ? e.expense_ratio_pct.toFixed(2) + "%" : "-"}</strong></div>
      <div class="bd-item"><span class="muted">연 배당률</span><strong>${Number(e.dividend_yield_pct || 0).toFixed(2)}%</strong></div>
      <div class="bd-item"><span class="muted">배당 지급월</span><strong>${payMonthsTxt}</strong></div>
      <div class="bd-item"><span class="muted">52주 고점 대비</span><strong>${ddPct}%</strong></div>
      <div class="bd-item"><span class="muted">200일선 이격도</span><strong>${e.ma200_gap >= 0 ? "+" : ""}${maPct}%</strong></div>
      <div class="bd-item"><span class="muted">RSI (14일)</span><strong>${Number(e.rsi_14 || 50).toFixed(1)}</strong></div>
    </div>

    <div class="goal-subbox" style="margin-top:0;">
      <div style="font-size:12px; font-weight:700; margin-bottom:8px; color:var(--text-strong);">ETF 보유 수량 · 계좌 · 메모 기록</div>
      <div class="input-grid" style="grid-template-columns: minmax(0,1fr) minmax(0,1fr) minmax(0,1fr); margin-bottom:8px;">
        <div class="field">
          <label>보유 주수</label>
          <input id="detailHoldQty" type="number" min="0" step="any" value="${held.qty || ""}" placeholder="0" style="font-size:13px;" />
        </div>
        <div class="field">
          <label>평단가 ($)</label>
          <input id="detailHoldAvg" type="number" min="0" step="0.01" value="${held.avgUsd || ""}" placeholder="선택" style="font-size:13px;" />
        </div>
        <div class="field">
          <label>계좌</label>
          <select id="detailHoldAcc" class="select-input" style="font-size:12.5px;">
            <option value="general" ${held.account === "general" ? "selected" : ""}>일반</option>
            <option value="isa" ${held.account === "isa" ? "selected" : ""}>ISA</option>
            <option value="pension" ${held.account === "pension" ? "selected" : ""}>연금</option>
          </select>
        </div>
      </div>
      <input id="detailMemoInput" class="memo-input" type="text" value="${memo.replace(/"/g, "&quot;")}" placeholder="예: 매월 15일 정액 적립 + RSI 40 이하 2배 매수" style="background:var(--surface);" />
      <button id="saveDetailNoteBtn" class="primary-btn" type="button" style="font-size:13px;">보유량 · 메모 저장</button>
    </div>
  `;

  document.getElementById("modalStarBtn").onclick = () => {
    toggleWatchlist(e.ticker);
    openEtfDetail(e.ticker, true);
  };
  document.getElementById("saveDetailNoteBtn").onclick = () => {
    const qty = Math.max(0, Number(document.getElementById("detailHoldQty").value) || 0);
    const avgUsd = Math.max(0, Number(document.getElementById("detailHoldAvg").value) || 0);
    const account = document.getElementById("detailHoldAcc").value || "general";
    const note = document.getElementById("detailMemoInput").value.trim();
    if (qty > 0) state.holdings[e.ticker] = { qty, avgUsd, account };
    else delete state.holdings[e.ticker];
    if (note) state.memos[e.ticker] = note;
    else delete state.memos[e.ticker];
    saveLocalState();
    renderAll();
    showToast(`${e.ticker} 보유량·메모 저장 완료`);
  };

  openModalSheet(document.getElementById("detailModal"));
  mountTradingViewChart(e.ticker, e.sparkline_1y || [], {
    onRender: renderAll,
    onSyncSettings: syncSettingsUI,
    heldAvgPrice: held.avgUsd || 0,
    onStatsReady: (st) => populateDetail5yAnalytics(st, false),
  });
}

function openStockDetail(ticker) {
  const s = getEvaluatedStocks().find((x) => x.ticker === ticker);
  if (!s) return;
  const starred = state.watchlist.includes(s.ticker);
  const rm = s.raw_metrics || {};
  const px = fmtPricePair(s.price);
  const held = state.holdings[s.ticker] || { qty: 0, avgUsd: 0, account: "general" };
  const memo = state.memos[s.ticker] || "";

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
      ? `<div class="flag-box"><strong>주의 신호 (${s.red_flags.length}건)</strong><br/>${s.red_flags.join(" · ")}</div>`
      : "";
  const capHtml = s.liveCapReason
    ? `<div class="flag-box flag-box-warn"><strong>등급 제한 안내</strong> · ${s.liveCapReason}</div>`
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
          <div><div class="muted" style="font-size:10px;">단순 정액매수</div><strong>${bt.fixed_dca_return_pct >= 0 ? "+" : ""}${bt.fixed_dca_return_pct}%</strong></div>
          <div><div class="muted" style="font-size:10px;">스마트 분할매수</div><strong class="text-accent">${bt.smart_dca_return_pct >= 0 ? "+" : ""}${bt.smart_dca_return_pct}%</strong></div>
          <div><div class="muted" style="font-size:10px;">평단가 차이</div><strong class="${bt.avg_cost_diff_pct <= 0 ? "text-green" : "text-amber"}">${bt.avg_cost_diff_pct >= 0 ? "+" : ""}${bt.avg_cost_diff_pct}%</strong></div>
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
      ${tvChartShellHtml(s.earnings_date ? "실적: " + s.earnings_date : "5년 일/주/월 차트")}
      <div class="range-track" style="margin-top:10px;"><div class="range-dot" style="left:${rangePos}%"></div></div>
      <div style="display:flex; justify-content:space-between; font-size:10.5px; color:var(--muted);">
        <span>52주 최저 ${s.low_52w ? fmtUsd(s.low_52w) : "-"}</span>
        <span>52주 위치 ${Math.round(rangePos)}%</span>
        <span>52주 최고 ${s.high_52w ? fmtUsd(s.high_52w) : "-"}</span>
      </div>
      <div id="detail5yRangeSlot"></div>
    </div>

    <div class="persona-grid">
      <div class="persona-card"><div class="persona-title">가치 관점</div><div class="persona-verdict ${verdictCls(pv.buffett)}">${pv.buffett || "중립"}</div></div>
      <div class="persona-card"><div class="persona-title">성장 관점</div><div class="persona-verdict ${verdictCls(pv.growth)}">${pv.growth || "중립"}</div></div>
      <div class="persona-card"><div class="persona-title">역발상 관점</div><div class="persona-verdict ${verdictCls(pv.contrarian)}">${pv.contrarian || "대기"}</div></div>
    </div>

    <div class="debate-grid">
      <div class="debate-box debate-bull"><strong class="text-green">강세 근거</strong><ul>${(s.bull_points || ["핵심 대형주"]).map((p) => `<li>${p}</li>`).join("")}</ul></div>
      <div class="debate-box debate-bear"><strong class="text-red">약세 리스크</strong><ul>${(s.bear_points || ["변동성 유의"]).map((p) => `<li>${p}</li>`).join("")}</ul></div>
    </div>

    <div id="detailMultiBtSlot">${btHtml}</div>

    <div style="margin-bottom:12px;">
      ${axisBar("펀더멘털 · 재투자", s.quality_100, "#2563eb")}
      ${axisBar("시장 공포 타이밍", s.fear_100, "#7c3aed")}
      ${axisBar("가격 매력 · 눌림목", s.price_100, "#059669")}
      ${axisBar("인기 · 과열 해소", s.popularity_100, "#d97706")}
    </div>

    <div class="breakdown-grid" style="margin-bottom:12px;">
      <div class="bd-item"><span class="muted">시가총액</span><strong>${s.market_cap_b ? "$" + s.market_cap_b + "B" : "-"}</strong></div>
      <div class="bd-item"><span class="muted">목표가 여력</span><strong>${upsideStr}</strong></div>
      <div class="bd-item"><span class="muted">내부자(6M)</span><strong>${s.insider_signal || "중립"} (${s.insider_buys_6m || 0}/${s.insider_sells_6m || 0})</strong></div>
      <div class="bd-item"><span class="muted">공매도 비중</span><strong>${s.short_pct_float !== null && s.short_pct_float !== undefined ? s.short_pct_float + "%" : "-"}</strong></div>
      <div class="bd-item"><span class="muted">매출 성장률</span><strong>${rm.rev_growth_pct ?? "-"}%</strong></div>
      <div class="bd-item"><span class="muted">영업이익률</span><strong>${rm.opm_pct ?? "-"}%</strong></div>
      <div class="bd-item"><span class="muted">ROIC</span><strong>${rm.roic_pct ?? "-"}%</strong></div>
      <div class="bd-item"><span class="muted">PER / 3Y중앙</span><strong>${rm.forward_pe ?? "-"} / ${rm.pe_3y_median ?? "-"}</strong></div>
      <div class="bd-item"><span class="muted">52주 낙폭</span><strong>${rm.drawdown_52w_pct ?? "-"}%</strong></div>
      <div class="bd-item"><span class="muted">RSI (14)</span><strong>${rm.rsi_14 ?? "-"}</strong></div>
    </div>

    <div class="goal-subbox" style="margin-top:0;">
      <div style="font-size:12px; font-weight:700; margin-bottom:8px; color:var(--text-strong);">보유 수량 · 계좌 · 메모 기록</div>
      <div class="input-grid" style="grid-template-columns: minmax(0,1fr) minmax(0,1fr) minmax(0,1fr); margin-bottom:8px;">
        <div class="field">
          <label>보유 주수</label>
          <input id="detailHoldQty" type="number" min="0" step="any" value="${held.qty || ""}" placeholder="0" style="font-size:13px;" />
        </div>
        <div class="field">
          <label>평단가 ($)</label>
          <input id="detailHoldAvg" type="number" min="0" step="0.1" value="${held.avgUsd || ""}" placeholder="선택" style="font-size:13px;" />
        </div>
        <div class="field">
          <label>계좌</label>
          <select id="detailHoldAcc" class="select-input" style="font-size:12.5px;">
            <option value="general" ${held.account === "general" ? "selected" : ""}>일반</option>
            <option value="isa" ${held.account === "isa" ? "selected" : ""}>ISA</option>
            <option value="pension" ${held.account === "pension" ? "selected" : ""}>연금</option>
          </select>
        </div>
      </div>
      <input id="detailMemoInput" class="memo-input" type="text" value="${memo.replace(/"/g, "&quot;")}" placeholder="예: 130달러 오면 추매, 실적 발표 후 비중 확대" style="background:var(--surface);" />
      <button id="saveDetailNoteBtn" class="primary-btn" type="button" style="font-size:13px;">보유량 · 메모 저장</button>
    </div>
  `;

  document.getElementById("modalStarBtn").onclick = () => {
    toggleWatchlist(s.ticker);
    openStockDetail(s.ticker);
  };
  document.getElementById("saveDetailNoteBtn").onclick = () => {
    const qty = Math.max(0, Number(document.getElementById("detailHoldQty").value) || 0);
    const avgUsd = Math.max(0, Number(document.getElementById("detailHoldAvg").value) || 0);
    const account = document.getElementById("detailHoldAcc").value || "general";
    const note = document.getElementById("detailMemoInput").value.trim();
    if (qty > 0) state.holdings[s.ticker] = { qty, avgUsd, account };
    else delete state.holdings[s.ticker];
    if (note) state.memos[s.ticker] = note;
    else delete state.memos[s.ticker];
    saveLocalState();
    renderAll();
    showToast(`${s.ticker} 보유량·메모 저장 완료`);
  };

  openModalSheet(document.getElementById("detailModal"));
  mountTradingViewChart(s.ticker, s.sparkline_1y || [], {
    onRender: renderAll,
    onSyncSettings: syncSettingsUI,
    heldAvgPrice: held.avgUsd || 0,
    onStatsReady: (st) => populateDetail5yAnalytics(st, false),
  });
}

function toggleWatchlist(ticker) {
  const idx = state.watchlist.indexOf(ticker);
  if (idx >= 0) {
    state.watchlist.splice(idx, 1);
    delete state.targetWeights[ticker];
    showToast(`${ticker} 관심 목록에서 제거`);
  } else {
    state.watchlist.push(ticker);
    showToast(`${ticker} 관심 · 분할매수 목록에 추가 ★`);
  }
  saveLocalState();
  renderAll();
}

// ---------------------------------------------------------------------------
// Settings Sync & Master Render
// ---------------------------------------------------------------------------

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
  if (fxSchd && document.activeElement !== fxSchd) fxSchd.value = fxRounded;
  if (fxSet && document.activeElement !== fxSet) fxSet.value = fxRounded;

  const fhInput = document.getElementById("finnhubKeyInput");
  if (fhInput && document.activeElement !== fhInput) fhInput.value = state.finnhubKey || "";
  const fhAuto = document.getElementById("finnhubAutoCheck");
  if (fhAuto) fhAuto.checked = !!state.finnhubAuto;
  const fhStatus = document.getElementById("finnhubStatusText");
  if (fhStatus) {
    if (state.finnhubKey && state.finnhubKey.trim()) {
      const cnt = Object.keys(state.liveQuotes || {}).length;
      fhStatus.innerHTML = cnt > 0 ? `<span class="text-green">LIVE 연결됨 (${cnt}종목)</span>` : `<span class="text-accent">키 저장됨</span>`;
    } else {
      fhStatus.textContent = "미연결 (일일 배치)";
    }
  }

  const gTok = document.getElementById("gistTokenInput");
  const gId = document.getElementById("gistIdInput");
  if (gTok && document.activeElement !== gTok) gTok.value = state.gistToken || "";
  if (gId && document.activeElement !== gId) gId.value = state.gistId || "";

  const m1 = document.getElementById("setMa1Input");
  const m2 = document.getElementById("setMa2Input");
  const m3 = document.getElementById("setMa3Input");
  if (m1 && document.activeElement !== m1) m1.value = state.maPeriods[0];
  if (m2 && document.activeElement !== m2) m2.value = state.maPeriods[1];
  if (m3 && document.activeElement !== m3) m3.value = state.maPeriods[2];

  // Sync Rebalancing & Backtester inputs
  const rg = document.getElementById("rebalGrowthInput");
  const rd = document.getElementById("rebalDivInput");
  const rf = document.getElementById("rebalDefInput");
  const ra = document.getElementById("rebalAddInput");
  if (rg && document.activeElement !== rg) rg.value = state.rebalTarget.growth;
  if (rd && document.activeElement !== rd) rd.value = state.rebalTarget.dividend;
  if (rf && document.activeElement !== rf) rf.value = state.rebalTarget.defensive;
  if (ra && document.activeElement !== ra) ra.value = state.rebalAddManwon;

  const btSlider = document.getElementById("btMixSlider");
  const btLbl = document.getElementById("btMixLabel");
  const btInit = document.getElementById("btInitialInput");
  const btMon = document.getElementById("btMonthlyInput");
  if (btSlider) btSlider.value = state.btMixQqq;
  if (btLbl) btLbl.textContent = `QQQ ${state.btMixQqq}% : SCHD ${100 - state.btMixQqq}%`;
  if (btInit && document.activeElement !== btInit) btInit.value = state.btInitialManwon ?? 0;
  if (btMon && document.activeElement !== btMon) btMon.value = state.btMonthlyManwon;
  document.querySelectorAll("#btYearsRow .chip").forEach((b) => {
    b.classList.toggle("active", Number(b.dataset.btYr) === state.btYears);
  });
}

function renderAll() {
  renderCurrencyUI();
  syncSettingsUI();
  if (!state.payload) return;
  const evaluated = getEvaluatedStocks();
  const etfs = getEvaluatedEtfs();
  renderHome(evaluated, etfs);
  renderExplore(evaluated, etfs);
  renderPortfolioAndCalendar(evaluated, etfs);
}

// Helper: unified searchable ticker catalog (KR 12 + US ETFs 18 + N100 98) with Korean aliases
function getSearchableCatalog() {
  const evaluated = getEvaluatedStocks();
  const etfs = getEvaluatedEtfs();
  const krAssets = getEvaluatedKrAssets();
  const aliasMap = {
    "458730": "타미당 한국판SCHD 미배당",
    "446720": "솔미당 미배당",
    "360750": "타미에스 s&p500 sp500",
    "379800": "코미에스 s&p500 sp500",
    "133690": "타미나 나스닥",
    "379810": "코미나 나스닥",
    "465580": "빅테크 매그니피센트 m7",
    "441680": "타미커버드콜 한국판JEPQ",
    SCHD: "슈드 배당성장",
    JEPQ: "젭큐 월배당 나스닥커버드콜",
    JEPI: "제피 월배당",
    QQQM: "큐큐큐엠 나스닥",
    QQQ: "큐큐큐 나스닥",
    QLD: "큐엘디 나스닥2배 레버리지",
    VOO: "부 에스앤피 sp500",
    NVDA: "엔비디아",
    AAPL: "애플",
    MSFT: "마이크로소프트 마소",
    AMZN: "아마존",
    GOOGL: "구글 알파벳",
    TSLA: "테슬라",
    META: "메타 페이스북",
    AVGO: "브로드컴",
  };
  return [
    ...krAssets.map((k) => ({
      ticker: k.ticker,
      title: k.name,
      sub: `${k.ticker} · 국내 ${k.kind === "etf" ? "ETF" : "주식"}`,
      priceTxt: fmtKrw(k.price_krw),
      isKr: true,
      haystack: `${k.ticker} ${k.name} ${k.label || ""} ${aliasMap[k.ticker] || ""}`.toLowerCase(),
    })),
    ...etfs.map((e) => ({
      ticker: e.ticker,
      title: e.ticker,
      sub: `${e.name} · 미국ETF`,
      priceTxt: fmtUsd(e.price, 2),
      isKr: false,
      haystack: `${e.ticker} ${e.name} ${aliasMap[e.ticker] || ""}`.toLowerCase(),
    })),
    ...evaluated.map((s) => ({
      ticker: s.ticker,
      title: s.ticker,
      sub: `${s.name} · N100`,
      priceTxt: fmtUsd(s.price, 2),
      isKr: false,
      haystack: `${s.ticker} ${s.name} ${aliasMap[s.ticker] || ""}`.toLowerCase(),
    })),
  ];
}

function selectHoldingTicker(ticker) {
  const item = getSearchableCatalog().find((x) => x.ticker === ticker);
  const sel = document.getElementById("addHoldTicker");
  const inp = document.getElementById("addHoldSearch");
  const hint = document.getElementById("addHoldSelectedHint");
  const unitSel = document.getElementById("addHoldAvgUnit");
  if (sel) sel.value = ticker;
  if (item) {
    if (inp) inp.value = item.isKr ? `${item.title} (${item.ticker})` : `${item.ticker} · ${item.sub.split(" · ")[0]}`;
    if (unitSel) unitSel.value = item.isKr ? "KRW" : "USD";
    if (hint) {
      hint.style.display = "flex";
      hint.innerHTML = `<span>선택됨: ${item.title} (${item.ticker})</span><span class="muted">현재가 ${item.priceTxt}</span>`;
    }
  }
  const sug = document.getElementById("addHoldSuggest");
  if (sug) sug.classList.remove("open");
}

function renderTickerSuggestions(query, boxEl, onPick) {
  if (!boxEl) return;
  const q = String(query || "").trim().toLowerCase();
  const cat = getSearchableCatalog();
  const matches = q
    ? cat.filter((x) => x.haystack.includes(q)).slice(0, 12)
    : cat.filter((x) => ["458730", "360750", "133690", "SCHD", "QQQM", "QLD", "VOO", "JEPQ", "NVDA", "005930"].includes(x.ticker));
  if (!matches.length) {
    boxEl.innerHTML = `<div class="muted" style="padding:10px 12px; font-size:12px;">검색 결과가 없습니다.</div>`;
  } else {
    boxEl.innerHTML = matches
      .map(
        (m) => `
      <div class="ticker-opt" data-pick-tk="${m.ticker}">
        <div style="min-width:0;">
          <strong style="color:var(--text-strong);">${m.title}</strong>
          <div class="muted" style="font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:200px;">${m.sub}</div>
        </div>
        <span style="font-weight:700; color:var(--text-strong); white-space:nowrap;">${m.priceTxt}</span>
      </div>`
      )
      .join("");
    boxEl.querySelectorAll("[data-pick-tk]").forEach((row) => {
      row.onmousedown = (ev) => {
        ev.preventDefault();
        onPick(row.dataset.pickTk);
      };
      row.onclick = () => onPick(row.dataset.pickTk);
    });
  }
  boxEl.classList.add("open");
}

// ---------------------------------------------------------------------------
// Data Loading & Event Wiring
// ---------------------------------------------------------------------------

async function fetchData(forceReload = false) {
  try {
    const url = forceReload ? `./data/nasdaq100_scores.json?t=${Date.now()}` : "./data/nasdaq100_scores.json";
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.payload = await res.json();

    if (state.payload.schd && state.payload.schd.usd_krw && !state.fxUserEdited) {
      state.fxRate = state.payload.schd.usd_krw;
    }

    const dt = new Date(state.payload.generated_at);
    const formatted = isNaN(dt.getTime())
      ? state.payload.generated_at
      : `${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
    document.getElementById("lastUpdated").textContent =
      `${formatted} · ₩${Math.round(getFx()).toLocaleString()}/$`;
    renderAll();
    if (state.finnhubKey && state.finnhubKey.trim()) {
      await refreshLiveQuotesBatch(renderAll, !forceReload);
      restartLivePolling(renderAll);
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

  // Jump from Home ETF summary -> Full ETF Screener
  const goAllEtfs = document.getElementById("goAllEtfsBtn");
  if (goAllEtfs) {
    goAllEtfs.addEventListener("click", () => {
      switchExploreSubTab("etfs");
      switchTab("explore");
    });
  }

  // Sub-Tab Toggles across all 4 Option B primary tabs
  document.querySelectorAll("#assetsSubTabToggle button").forEach((btn) => {
    btn.addEventListener("click", () => switchAssetsSubTab(btn.dataset.asub));
  });
  document.querySelectorAll("#exploreSubTabToggle button").forEach((btn) => {
    btn.addEventListener("click", () => switchExploreSubTab(btn.dataset.subtab));
  });
  document.querySelectorAll("#strategySubTabToggle button").forEach((btn) => {
    btn.addEventListener("click", () => switchStrategySubTab(btn.dataset.ssub));
  });
  document.querySelectorAll("#dividendSubTabToggle button").forEach((btn) => {
    btn.addEventListener("click", () => switchDividendSubTab(btn.dataset.dsub));
  });

  // Daily / Weekly / Monthly Asset Trend Timeframe Toggle
  document.querySelectorAll("#trendTfToggle button").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.assetTrendTf = ["daily", "weekly", "monthly"].includes(btn.dataset.ttf) ? btn.dataset.ttf : "daily";
      saveLocalState();
      renderPortfolioAndCalendar(getEvaluatedStocks(), getEvaluatedEtfs());
    });
  });

  // Market Pulse Toggle (Sector Heatmap vs Top 3 Movers)
  document.querySelectorAll("#marketPulseToggle button").forEach((btn) => {
    btn.addEventListener("click", () => {
      const isMovers = btn.dataset.mpulse === "movers";
      document.querySelectorAll("#marketPulseToggle button").forEach((b) => b.classList.toggle("active", b === btn));
      const hm = document.getElementById("marketPulseHeatmapWrap");
      const mv = document.getElementById("marketPulseMoversWrap");
      if (hm) hm.style.display = isMovers ? "none" : "block";
      if (mv) mv.style.display = isMovers ? "block" : "none";
    });
  });

  const jumpAddBtn = document.getElementById("jumpAddAssetBtn");
  if (jumpAddBtn) {
    jumpAddBtn.addEventListener("click", () => {
      switchAssetsSubTab("holdings");
      const det = document.getElementById("assetFormDetails");
      if (det) det.open = true;
      (det || document.getElementById("assetFormCard"))?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  // Weight Mode Toggle (Equal | Custom %)
  document.querySelectorAll("#weightModeToggle button").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.useCustomWeights = btn.dataset.wmode === "custom";
      saveLocalState();
      renderHome(getEvaluatedStocks(), getEvaluatedEtfs());
    });
  });

  document.getElementById("customWeightsEditor").addEventListener("input", (e) => {
    const inp = e.target.closest("input[data-weight-ticker]");
    if (!inp) return;
    state.targetWeights[inp.dataset.weightTicker] = Math.max(0, Number(inp.value) || 0);
    saveLocalState();
    renderHome(getEvaluatedStocks(), getEvaluatedEtfs());
  });

  document.getElementById("autoRecordBuyCheck").addEventListener("change", (e) => {
    state.autoRecordBuy = e.target.checked;
    saveLocalState();
  });

  // Searchable Ticker Combobox for Adding Holdings (replaces long select scrolling)
  const holdSearch = document.getElementById("addHoldSearch");
  const holdSug = document.getElementById("addHoldSuggest");
  if (holdSearch && holdSug) {
    holdSearch.addEventListener("focus", () => renderTickerSuggestions(holdSearch.value, holdSug, selectHoldingTicker));
    holdSearch.addEventListener("input", () => renderTickerSuggestions(holdSearch.value, holdSug, selectHoldingTicker));
    holdSearch.addEventListener("blur", () => setTimeout(() => holdSug.classList.remove("open"), 180));
  }

  // Searchable Ticker Combobox for DCA Target Picker
  const dcaSearch = document.getElementById("dcaTickerSearch");
  const dcaSug = document.getElementById("dcaTickerSuggest");
  const addDcaTicker = (tk) => {
    if (!tk) return;
    if (!Array.isArray(state.dcaTickers)) state.dcaTickers = [];
    if (state.dcaTickers.includes(tk)) {
      showToast(`${tk}는 이미 매수 목록에 있습니다`);
    } else {
      state.dcaTickers.push(tk);
      saveLocalState();
      renderAll();
      showToast(`${tk} 매수 대상에 추가 완료`);
    }
    if (dcaSearch) dcaSearch.value = "";
    if (dcaSug) dcaSug.classList.remove("open");
  };
  if (dcaSearch && dcaSug) {
    dcaSearch.addEventListener("focus", () => renderTickerSuggestions(dcaSearch.value, dcaSug, addDcaTicker));
    dcaSearch.addEventListener("input", () => renderTickerSuggestions(dcaSearch.value, dcaSug, addDcaTicker));
    dcaSearch.addEventListener("blur", () => setTimeout(() => dcaSug.classList.remove("open"), 180));
  }

  document.querySelectorAll("#remainderModeToggle button").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.dcaRemainderMode = btn.dataset.rmode === "fill" ? "fill" : "reserve";
      saveLocalState();
      renderAll();
    });
  });

  // Apply Reserve + Optional Auto-Record into Holdings & Trades (Whole Shares Only!)
  document.getElementById("applyReserveBtn").addEventListener("click", () => {
    const evaluated = getEvaluatedStocks();
    const etfs = getEvaluatedEtfs();
    const krAssets = getEvaluatedKrAssets();
    const trackMap = getUnifiedTrackableMap(evaluated, etfs, krAssets);
    const selected = (state.dcaTickers || []).map((t) => trackMap[t]).filter(Boolean);
    const alloc = computeAllocationKrw(
      selected,
      state.budgetKrw,
      state.reserveKrw,
      state.targetWeights,
      state.useCustomWeights,
      state.dcaRemainderMode || "reserve"
    );
    state.reserveKrw = alloc.endReserveKrw;

    let recordedCnt = 0;
    if (state.autoRecordBuy && alloc.orders.length) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const curFx = getFx();
      alloc.orders.forEach((o) => {
        if (o.shares < 1 || o.price <= 0) return;
        const prev = state.holdings[o.ticker] || { qty: 0, avgUsd: 0, avgKrw: 0, account: "general" };
        const newQty = Math.round(prev.qty + o.shares);
        if (o.isKr) {
          const prevCost = prev.qty * (prev.avgKrw > 0 ? prev.avgKrw : o.priceKrw);
          const newAvgKrw = newQty > 0 ? Math.round((prevCost + o.shares * o.priceKrw) / newQty) : o.priceKrw;
          state.holdings[o.ticker] = { qty: newQty, avgKrw: newAvgKrw, avgUsd: 0, currency: "KRW", account: prev.account || "general" };
        } else {
          const prevCost = prev.qty * (prev.avgUsd > 0 ? prev.avgUsd : o.price);
          const newAvg = newQty > 0 ? Math.round(((prevCost + o.shares * o.price) / newQty) * 100) / 100 : o.price;
          state.holdings[o.ticker] = { qty: newQty, avgUsd: newAvg, account: prev.account || "general" };
        }
        state.trades.unshift({
          date: todayStr,
          ticker: o.ticker,
          side: "BUY",
          qty: o.shares,
          priceUsd: o.isKr ? Number((o.priceKrw / curFx).toFixed(2)) : o.price,
          fx: Math.round(curFx),
          account: prev.account || "general",
        });
        recordedCnt++;
      });
      state.trades = state.trades.slice(0, 120);
    }

    saveLocalState();
    renderAll();
    showToast(
      recordedCnt > 0
        ? `정수 매수 ${recordedCnt}종목 반영 · 대기현금 ${fmtAmountPairFromKrw(state.reserveKrw).primary}`
        : `대기 현금이 ${fmtAmountPairFromKrw(state.reserveKrw).primary}로 반영되었습니다`
    );
  });

  // Widget template preloader
  let widgetTemplateCache = null;
  const preloadWidgetTemplate = async () => {
    if (widgetTemplateCache) return widgetTemplateCache;
    try {
      const res = await fetch(`./widget/n100-widget.js?v=${APP_VERSION}`);
      if (res.ok) widgetTemplateCache = await res.text();
    } catch (_) {}
    return widgetTemplateCache;
  };

  // Settings modal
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

  // Asset form toggle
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

  const themeBtn = document.getElementById("themeToggleBtn");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      state.themeMode = isDarkActive() ? "light" : "dark";
      saveLocalState();
      renderAll();
      showToast(isDarkActive() ? "다크 모드로 전환했습니다" : "라이트 모드로 전환했습니다");
    });
  }

  document.querySelectorAll("#themeModeToggle button").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.themeMode = btn.dataset.themeOpt || "light";
      saveLocalState();
      renderAll();
      showToast(`테마: ${btn.textContent} 적용`);
    });
  });

  const openFxBtn = document.getElementById("openFxChartBtn");
  if (openFxBtn) {
    openFxBtn.addEventListener("click", () => {
      const fxBand = state.payload?.fx_band_5y || {};
      document.getElementById("detailBody").innerHTML = `
        <div style="margin-bottom:10px;">
          <div style="font-size:19px; font-weight:800; color:var(--text-strong);">USD / KRW 5년 환율 차트</div>
          <div style="font-size:12px; color:var(--muted);">현재 ₩${Math.round(getFx()).toLocaleString()} · 5년 범위 ₩${Math.round(fxBand.min_5y || 1190).toLocaleString()} ~ ₩${Math.round(fxBand.max_5y || 1550).toLocaleString()}</div>
        </div>
        <div class="chart-box">
          ${tvChartShellHtml("원/달러 5년 일/주/월 차트")}
          <div id="detail5yRangeSlot"></div>
        </div>
      `;
      openModalSheet(document.getElementById("detailModal"));
      mountTradingViewChart("USDKRW", [], {
        onRender: renderAll,
        onSyncSettings: syncSettingsUI,
        isKrwNative: true,
        onStatsReady: (st) => populateDetail5yAnalytics(st, true),
      });
    });
  }

  document.getElementById("currencyToggleBtn").addEventListener("click", () => {
    state.currency = state.currency === "KRW" ? "USD" : "KRW";
    saveLocalState();
    renderAll();
    showToast(state.currency === "KRW" ? "원화(₩) 우선 표시" : "달러($) 우선 표시");
  });

  document.getElementById("refreshBtn").addEventListener("click", () => fetchData(true));
  document.getElementById("openCompareBtn").addEventListener("click", () => openCompareModal());
  document.getElementById("openEtfCompareBtn").addEventListener("click", () => openCompareModal("QQQM", "SCHD"));

  // Budget & Reserve
  const budgetEl = document.getElementById("budgetInput");
  const reserveEl = document.getElementById("reserveInput");
  budgetEl.addEventListener("input", () => {
    const v = Math.max(0, Number(budgetEl.value) || 0);
    state.budgetKrw = state.currency === "KRW" ? v : v * getFx();
    saveLocalState();
    renderHome(getEvaluatedStocks(), getEvaluatedEtfs());
  });
  reserveEl.addEventListener("input", () => {
    const v = Math.max(0, Number(reserveEl.value) || 0);
    state.reserveKrw = state.currency === "KRW" ? v : v * getFx();
    saveLocalState();
    renderHome(getEvaluatedStocks(), getEvaluatedEtfs());
  });

  // Backtester controls
  document.querySelectorAll("#btYearsRow .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.btYears = Number(btn.dataset.btYr) || 5;
      saveLocalState();
      syncSettingsUI();
      refreshBacktestUI();
    });
  });
  document.getElementById("btMixSlider").addEventListener("input", (e) => {
    state.btMixQqq = Number(e.target.value);
    document.getElementById("btMixLabel").textContent = `QQQ ${state.btMixQqq}% : SCHD ${100 - state.btMixQqq}%`;
    saveLocalState();
    refreshBacktestUI();
  });
  document.getElementById("btInitialInput")?.addEventListener("input", (e) => {
    state.btInitialManwon = Math.max(0, Number(e.target.value) || 0);
    saveLocalState();
    refreshBacktestUI();
  });
  document.getElementById("btMonthlyInput").addEventListener("input", (e) => {
    state.btMonthlyManwon = Math.max(10, Number(e.target.value) || 100);
    saveLocalState();
    refreshBacktestUI();
  });

  // Sync SCHD Simulator from Actual Holdings (opt-in button, never auto-linked)
  document.getElementById("syncSchdFromHoldBtn")?.addEventListener("click", () => {
    const heldSchd = Math.round(getTotalHeldQty("SCHD"));
    if (heldSchd <= 0) {
      showToast("보유 자산에 등록된 SCHD가 없습니다");
      return;
    }
    state.schdShares = heldSchd;
    const inp = document.getElementById("schdSharesInput");
    if (inp) inp.value = heldSchd;
    saveLocalState();
    renderAll();
    showToast(`보유 중인 SCHD ${heldSchd.toLocaleString()}주를 시뮬레이터에 불러왔습니다`);
  });

  // Rebalancing inputs
  const bindRebal = (id, key) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("input", () => {
      if (key === "add") state.rebalAddManwon = Math.max(0, Number(el.value) || 0);
      else state.rebalTarget[key] = Math.max(0, Math.min(100, Number(el.value) || 0));
      saveLocalState();
      renderPortfolioAndCalendar(getEvaluatedStocks(), getEvaluatedEtfs());
    });
  };
  bindRebal("rebalGrowthInput", "growth");
  bindRebal("rebalDivInput", "dividend");
  bindRebal("rebalDefInput", "defensive");
  bindRebal("rebalAddInput", "add");

  // Plan vs Actual Asset Trajectory controls
  const updatePlan = (patch) => {
    state.assetPlan = { ...(state.assetPlan || {}), ...patch };
    saveLocalState();
    renderPortfolioAndCalendar(getEvaluatedStocks(), getEvaluatedEtfs());
  };
  document.getElementById("planStartYmInput")?.addEventListener("change", (e) => {
    if (e.target.value) updatePlan({ startYm: e.target.value });
  });
  document.getElementById("planInitialInput")?.addEventListener("input", (e) => {
    const m = Math.max(0, Number(e.target.value) || 0);
    updatePlan({ initialManwon: m, initialKrw: Math.round(m * 10000), useCustomInitial: true });
  });
  document.getElementById("syncPlanInitialBtn")?.addEventListener("click", () => {
    updatePlan({ useCustomInitial: false });
    showToast("예측 기준 자산을 현재 내 자산에 맞췄습니다");
  });
  document.getElementById("planMonthlyAddInput")?.addEventListener("input", (e) => {
    updatePlan({ monthlyAddManwon: Math.max(0, Number(e.target.value) || 0) });
  });
  document.getElementById("planCagrInput")?.addEventListener("input", (e) => {
    updatePlan({ expectedCagrPct: Math.max(-10, Math.min(30, Number(e.target.value) || 0)) });
  });

  // Year-to-date accumulated dividend quick add / edit controls
  document.getElementById("addYtdDivBtn")?.addEventListener("click", () => {
    const curYr = new Date().getFullYear();
    const curVal =
      state.divYtdYear === curYr && state.divYtdActualKrw !== null && state.divYtdActualKrw !== undefined
        ? Math.max(0, Number(state.divYtdActualKrw) || 0)
        : 0;
    const ans = window.prompt(
      `${curYr}년에 새로 입금된 배당금을 원(₩) 단위로 입력하세요.\n(현재 기록 ${fmtKrw(curVal)}에 합산됩니다 · 예: 35000):`,
      ""
    );
    if (ans === null) return;
    const delta = Math.round(Number(ans.replace(/,/g, "")));
    if (!isNaN(delta) && delta !== 0) {
      state.divYtdYear = curYr;
      state.divYtdActualKrw = Math.max(0, curVal + delta);
      saveLocalState();
      renderPortfolioAndCalendar(getEvaluatedStocks(), getEvaluatedEtfs());
      showToast(`${curYr}년 배당 +${fmtKrw(delta)} 추가 → 올해 누적 ${fmtKrw(state.divYtdActualKrw)}`);
    }
  });

  document.getElementById("editYtdDivBtn")?.addEventListener("click", () => {
    const curYr = new Date().getFullYear();
    const curVal =
      state.divYtdYear === curYr && state.divYtdActualKrw !== null && state.divYtdActualKrw !== undefined
        ? Math.max(0, Number(state.divYtdActualKrw) || 0)
        : "";
    const ans = window.prompt(
      `${curYr}년 누적 배당금 총액을 원(₩) 단위로 입력하세요.\n(비우고 확인하면 보유 종목 기준 자동 추정으로 돌아갑니다):`,
      String(curVal)
    );
    if (ans === null) return;
    const trimmed = ans.trim();
    state.divYtdYear = curYr;
    if (trimmed === "") {
      state.divYtdActualKrw = null;
      saveLocalState();
      renderPortfolioAndCalendar(getEvaluatedStocks(), getEvaluatedEtfs());
      showToast("올해 누적 배당금을 자동 추정 모드로 전환했습니다");
      return;
    }
    const val = Math.max(0, Math.round(Number(trimmed.replace(/,/g, ""))));
    if (!isNaN(val)) {
      state.divYtdActualKrw = val;
      saveLocalState();
      renderPortfolioAndCalendar(getEvaluatedStocks(), getEvaluatedEtfs());
      showToast(`${curYr}년 누적 배당금을 ${fmtKrw(val)}으로 반영했습니다`);
    }
  });

  document.getElementById("snapshotNowBtn")?.addEventListener("click", () => {
    const hasHoldings =
      Object.values(state.holdings || {}).some((h) => h && h.qty > 0) ||
      (state.customAssets || []).some((c) => c && c.valueKrw > 0);
    if (!hasHoldings) {
      showToast("보유 자산이 0원입니다. 먼저 보유 종목을 등록해 주세요");
      return;
    }
    renderPortfolioAndCalendar(getEvaluatedStocks(), getEvaluatedEtfs());
    showToast(`${todayLocalIso()} 오늘 실제 총자산을 기록했습니다`);
  });

  document.getElementById("toggleManualSnapBtn")?.addEventListener("click", () => {
    const dr = document.getElementById("manualSnapDrawer");
    if (!dr) return;
    const willOpen = dr.style.display === "none";
    dr.style.display = willOpen ? "block" : "none";
    const dtIn = document.getElementById("manualSnapDate");
    if (willOpen && dtIn && !dtIn.value) {
      const yest = new Date();
      yest.setDate(yest.getDate() - 1);
      dtIn.value = todayLocalIso(yest);
    }
  });

  document.getElementById("saveManualSnapBtn")?.addEventListener("click", () => {
    try {
      const dt = document.getElementById("manualSnapDate").value;
      const val = document.getElementById("manualSnapVal").value;
      const cost = document.getElementById("manualSnapCost")?.value ?? "";
      upsertManualDailySnapshot(dt, val, cost);
      document.getElementById("manualSnapVal").value = "";
      if (document.getElementById("manualSnapCost")) document.getElementById("manualSnapCost").value = "";
      document.getElementById("manualSnapDrawer").style.display = "none";
      renderPortfolioAndCalendar(getEvaluatedStocks(), getEvaluatedEtfs());
      showToast(`${dt} 실제 자산 기록 저장 완료`);
    } catch (err) {
      showToast(err.message || "입력값을 확인해 주세요");
    }
  });

  // CSV Import & JSON Backup/Restore
  const csvInput = document.getElementById("csvFileInput");
  document.getElementById("importCsvBtn").addEventListener("click", () => csvInput.click());
  csvInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => importBrokerageCsvText(String(reader.result || ""), renderAll);
    reader.readAsText(file, "utf-8");
    csvInput.value = "";
  });

  document.getElementById("downloadSampleCsvBtn").addEventListener("click", () => {
    const sample =
      "\uFEFF거래일,티커,매매구분,수량,체결단가,계좌\n2026-01-15,SCHD,매수,200,33.50,일반\n2026-02-15,QQQM,매수,20,270.00,ISA\n2026-03-10,NVDA,매수,10,135.00,일반\n";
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
    a.download = `n100-etf-backup-${new Date().toISOString().slice(0, 10)}.json`;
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
        applySavedObject(JSON.parse(String(reader.result || "{}")));
        saveLocalState();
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

  // Auto-select KRW unit when a Korean stock/ETF is picked in Assets dropdown
  document.getElementById("addHoldTicker").addEventListener("change", (e) => {
    const tk = e.target.value;
    const isKr = getEvaluatedKrAssets().some((k) => k.ticker === tk);
    const unitSel = document.getElementById("addHoldAvgUnit");
    if (unitSel) unitSel.value = isKr ? "KRW" : "USD";
  });

  // Save Stock/ETF holding per Account (allows holding the same ETF across multiple accounts!)
  document.getElementById("saveHoldingBtn").addEventListener("click", () => {
    const tk = document.getElementById("addHoldTicker").value;
    const account = document.getElementById("addHoldAccount").value || "goal_overseas_direct";
    const qty = Math.max(0, Number(document.getElementById("addHoldQty").value) || 0);
    const avgRaw = Math.max(0, Number(document.getElementById("addHoldAvg").value) || 0);
    const unit = document.getElementById("addHoldAvgUnit").value;
    if (!tk || qty <= 0) {
      showToast("종목과 보유 수량을 입력해 주세요");
      return;
    }
    const holdKey = `${tk}@${account}`;
    // Remove legacy bare ticker entry if it mapped to the same account to prevent duplicates
    if (state.holdings[tk] && mapLegacyAccountToGoalId(state.holdings[tk].account) === account) {
      delete state.holdings[tk];
    }
    const acctName = getAccountDisplayName(account);
    const krMatch = getEvaluatedKrAssets().find((k) => k.ticker === tk);
    if (krMatch) {
      const avgKrw = unit === "USD" ? Math.round(avgRaw * getFx()) : Math.round(avgRaw);
      state.holdings[holdKey] = { ticker: tk, qty, avgKrw, avgUsd: 0, currency: "KRW", account };
      document.getElementById("addHoldQty").value = "";
      document.getElementById("addHoldAvg").value = "";
      saveLocalState();
      renderAll();
      showToast(`${krMatch.name} ${qty}주 (${acctName}) 보유 자산에 반영했습니다`);
      return;
    }
    const avgUsd = unit === "KRW" ? Math.round((avgRaw / getFx()) * 100) / 100 : avgRaw;
    state.holdings[holdKey] = { ticker: tk, qty, avgUsd, account };
    document.getElementById("addHoldQty").value = "";
    document.getElementById("addHoldAvg").value = "";
    saveLocalState();
    renderAll();
    showToast(`${tk} ${qty}주 (${acctName}) 보유 자산에 반영했습니다`);
  });

  // Save Custom Asset (Funds, TDF, Cash, Parking ETF) with Account & Role
  document.getElementById("saveCustomAssetBtn").addEventListener("click", () => {
    const name = document.getElementById("customAssetName").value.trim();
    const account = document.getElementById("customAssetAccount")?.value || "goal_hanwha_irp";
    const role = document.getElementById("customAssetRole").value || "defensive";
    const costKrw = Math.max(0, Number(document.getElementById("customAssetCost").value) || 0);
    const valInput = Number(document.getElementById("customAssetVal").value);
    const valueKrw = valInput > 0 ? valInput : costKrw;
    if (!name || valueKrw <= 0) {
      showToast("자산 이름과 금액을 입력해 주세요");
      return;
    }
    const existing = state.customAssets.find(
      (c) => c.name === name && mapLegacyAccountToGoalId(c.account) === account
    );
    if (existing) {
      existing.costKrw = costKrw || valueKrw;
      existing.valueKrw = valueKrw;
      existing.role = role;
      existing.account = account;
    } else {
      state.customAssets.push({
        id: "c_" + Date.now(),
        name,
        account,
        role,
        costKrw: costKrw || valueKrw,
        valueKrw,
      });
    }
    document.getElementById("customAssetName").value = "";
    document.getElementById("customAssetCost").value = "";
    document.getElementById("customAssetVal").value = "";
    saveLocalState();
    renderAll();
    showToast(`「${name}」 (${getAccountDisplayName(account)}) 보유 자산에 저장했습니다`);
  });

  // Delegated clicks
  document.body.addEventListener("click", (e) => {
    const rmDca = e.target.closest("[data-rm-dca]");
    if (rmDca) {
      const tk = rmDca.dataset.rmDca;
      state.dcaTickers = (state.dcaTickers || []).filter((x) => x !== tk);
      delete state.targetWeights[tk];
      saveLocalState();
      renderAll();
      showToast(`${tk} 매수 대상에서 제거`);
      return;
    }
    if (e.target.closest("#resetEqualWeightsBtn")) {
      state.targetWeights = {};
      saveLocalState();
      renderHome(getEvaluatedStocks(), getEvaluatedEtfs());
      showToast("관심 종목·ETF 목표 비중을 균등 초기화했습니다");
      return;
    }
    const starBtn = e.target.closest("[data-star]");
    if (starBtn) {
      e.stopPropagation();
      toggleWatchlist(starBtn.dataset.star);
      return;
    }
    const hAcctBtn = e.target.closest("[data-h-acct]");
    if (hAcctBtn) {
      state.holdingsAccountFilter = hAcctBtn.dataset.hAcct || "all";
      renderPortfolioAndCalendar(getEvaluatedStocks(), getEvaluatedEtfs());
      return;
    }
    const editHold = e.target.closest("[data-edit-hold]");
    if (editHold) {
      const holdKey = editHold.dataset.editHold;
      const h = state.holdings[holdKey];
      const tk = h?.ticker || holdKey.split("@")[0];
      const isKr = getEvaluatedKrAssets().some((k) => k.ticker === tk);
      switchTab("assets");
      switchAssetsSubTab("holdings");
      const det = document.getElementById("assetFormDetails");
      if (det) det.open = true;
      document.querySelector('#assetFormTypeToggle button[data-kind="stock"]').click();
      selectHoldingTicker(tk);
      populateAccountSelects();
      document.getElementById("addHoldAccount").value = mapLegacyAccountToGoalId(h?.account);
      document.getElementById("addHoldQty").value = h?.qty || "";
      document.getElementById("addHoldAvgUnit").value = isKr ? "KRW" : "USD";
      document.getElementById("addHoldAvg").value = isKr ? h?.avgKrw || "" : h?.avgUsd || "";
      (det || document.getElementById("assetFormCard"))?.scrollIntoView({ behavior: "smooth", block: "start" });
      showToast(`${tk} 수정 모드 — 수정 후 저장하세요`);
      return;
    }
    const delHold = e.target.closest("[data-del-hold]");
    if (delHold) {
      const holdKey = delHold.dataset.delHold;
      const h = state.holdings[holdKey];
      const tk = h?.ticker || holdKey.split("@")[0];
      delete state.holdings[holdKey];
      saveLocalState();
      renderAll();
      showToast(`${tk} 보유 목록에서 삭제`);
      return;
    }
    const editCustom = e.target.closest("[data-edit-custom]");
    if (editCustom) {
      const c = state.customAssets.find((x) => x.id === editCustom.dataset.editCustom);
      if (c) {
        switchTab("assets");
        switchAssetsSubTab("holdings");
        const det = document.getElementById("assetFormDetails");
        if (det) det.open = true;
        document.querySelector('#assetFormTypeToggle button[data-kind="custom"]').click();
        populateAccountSelects();
        document.getElementById("customAssetName").value = c.name;
        const accEl = document.getElementById("customAssetAccount");
        if (accEl) accEl.value = mapLegacyAccountToGoalId(c.account);
        document.getElementById("customAssetRole").value = c.role || "defensive";
        document.getElementById("customAssetCost").value = c.costKrw;
        document.getElementById("customAssetVal").value = c.valueKrw;
        (det || document.getElementById("assetFormCard"))?.scrollIntoView({ behavior: "smooth", block: "start" });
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
    const delSnap = e.target.closest("[data-del-snap]");
    if (delSnap) {
      deleteDailySnapshot(delSnap.dataset.delSnap);
      renderPortfolioAndCalendar(getEvaluatedStocks(), getEvaluatedEtfs());
      showToast(`${delSnap.dataset.delSnap} 자산 기록을 삭제했습니다`);
      return;
    }
    const krTap = e.target.closest("[data-kr-ticker]");
    if (krTap) {
      openKrDetail(krTap.dataset.krTicker);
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
      switchExploreSubTab("stocks");
      renderExplore(getEvaluatedStocks(), getEvaluatedEtfs());
      switchTab("explore");
      return;
    }
    const etfRow = e.target.closest(".etf-row[data-etf]");
    if (etfRow) {
      openEtfDetail(etfRow.dataset.etf, true);
      return;
    }
    const mover = e.target.closest(".mover-item[data-ticker]");
    if (mover) {
      openStockDetail(mover.dataset.ticker);
      return;
    }
    const row = e.target.closest(".stock-row[data-ticker], .asset-row-top[data-ticker], .toss-hold-row[data-ticker]");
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

  // Detail modal
  const modal = document.getElementById("detailModal");
  const closeModal = () => closeModalSheet(modal, destroyActiveChart);
  document.getElementById("closeModalBtn").addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });
  attachSheetSwipeDismiss(modal, closeModal);

  // Portfolio & Accounts Summary Modal (현황 확인)
  const summaryModal = document.getElementById("assetSummaryModal");
  const closeSummaryModal = () => closeModalSheet(summaryModal);
  document.getElementById("openAssetSummaryBtn")?.addEventListener("click", openAssetSummaryModal);
  document.getElementById("closeAssetSummaryBtn")?.addEventListener("click", closeSummaryModal);
  summaryModal?.addEventListener("click", (e) => {
    if (e.target === summaryModal) closeSummaryModal();
  });
  attachSheetSwipeDismiss(summaryModal, closeSummaryModal);
  document.getElementById("copyAssetSummaryBtn")?.addEventListener("click", async () => {
    const txt = buildAssetSummaryPlainText();
    try {
      await navigator.clipboard.writeText(txt);
      showToast("계좌 · 종목 현황 요약을 클립보드에 복사했습니다");
    } catch (_) {
      const ta = document.createElement("textarea");
      ta.value = txt;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (_) {}
      ta.remove();
      showToast("계좌 · 종목 현황 요약을 클립보드에 복사했습니다");
    }
  });

  const schdChartBtn = document.getElementById("openSchdChartBtn");
  if (schdChartBtn) schdChartBtn.addEventListener("click", () => openEtfDetail("SCHD", true));

  // Explore controls (Stocks)
  document.getElementById("searchInput").addEventListener("input", (e) => {
    state.search = e.target.value;
    renderExplore(getEvaluatedStocks(), getEvaluatedEtfs());
  });
  document.getElementById("sortSelect").addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    renderExplore(getEvaluatedStocks(), getEvaluatedEtfs());
  });
  document.querySelectorAll("#signalFilterRow .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filterSignal = btn.dataset.filter;
      document.querySelectorAll("#signalFilterRow .chip").forEach((b) => b.classList.toggle("active", b === btn));
      renderExplore(getEvaluatedStocks(), getEvaluatedEtfs());
    });
  });

  // Explore controls (ETFs)
  document.getElementById("etfSearchInput").addEventListener("input", (e) => {
    state.etfSearch = e.target.value;
    renderExplore(getEvaluatedStocks(), getEvaluatedEtfs());
  });
  document.getElementById("etfSortSelect").addEventListener("change", (e) => {
    state.etfSort = e.target.value;
    renderExplore(getEvaluatedStocks(), getEvaluatedEtfs());
  });
  document.querySelectorAll("#etfCatFilterRow .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.etfCategory = btn.dataset.etfCat;
      document.querySelectorAll("#etfCatFilterRow .chip").forEach((b) => b.classList.toggle("active", b === btn));
      renderExplore(getEvaluatedStocks(), getEvaluatedEtfs());
    });
  });
  document.querySelectorAll("#etfSignalFilterRow .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.etfSignal = btn.dataset.etfSig;
      document.querySelectorAll("#etfSignalFilterRow .chip").forEach((b) => b.classList.toggle("active", b === btn));
      renderExplore(getEvaluatedStocks(), getEvaluatedEtfs());
    });
  });

  // Optional SCHD / Tax / Simulator & Global FX inputs (null-safe after Dividend tab removal)
  const sharesInput = document.getElementById("schdSharesInput");
  const fxInput = document.getElementById("fxInput");
  const settingsFxInput = document.getElementById("settingsFxInput");
  const goalInput = document.getElementById("goalMonthlyKrwInput");
  const taxThresholdInput = document.getElementById("taxThresholdInput");
  const otherFinInput = document.getElementById("otherFinIncomeInput");
  const simAddInput = document.getElementById("simMonthlyAddInput");
  const simGrowthInput = document.getElementById("simDivGrowthInput");
  const simPriceInput = document.getElementById("simPriceGrowthInput");
  const simDripCheck = document.getElementById("simDripCheck");

  if (sharesInput) sharesInput.value = state.schdShares;
  if (goalInput) goalInput.value = state.goalMonthlyManwon;
  if (taxThresholdInput) taxThresholdInput.value = state.taxThresholdManwon;
  if (otherFinInput) otherFinInput.value = state.otherFinIncomeManwon;
  if (simAddInput) simAddInput.value = state.simMonthlyAddManwon;
  if (simGrowthInput) simGrowthInput.value = state.simDivGrowthPct;
  if (simPriceInput) simPriceInput.value = state.simPriceGrowthPct;
  if (simDripCheck) simDripCheck.checked = state.simDrip;

  sharesInput?.addEventListener("input", () => {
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
  fxInput?.addEventListener("input", () => onFxChange(fxInput.value));
  settingsFxInput?.addEventListener("input", () => onFxChange(settingsFxInput.value));

  document.getElementById("resetFxBtn")?.addEventListener("click", () => {
    if (state.payload && state.payload.schd && state.payload.schd.usd_krw) {
      state.fxRate = state.payload.schd.usd_krw;
      state.fxUserEdited = false;
      saveLocalState();
      renderAll();
      showToast(`실시간 환율 ₩${Math.round(state.fxRate).toLocaleString()}/$ 복원`);
    }
  });

  const rerenderDividend = () => {
    saveLocalState();
    renderPortfolioAndCalendar(getEvaluatedStocks(), getEvaluatedEtfs());
  };
  goalInput?.addEventListener("input", () => {
    state.goalMonthlyManwon = Math.max(1, Number(goalInput.value) || 1);
    rerenderDividend();
  });
  taxThresholdInput?.addEventListener("input", () => {
    state.taxThresholdManwon = Math.max(100, Number(taxThresholdInput.value) || 2000);
    rerenderDividend();
  });
  otherFinInput?.addEventListener("input", () => {
    state.otherFinIncomeManwon = Math.max(0, Number(otherFinInput.value) || 0);
    rerenderDividend();
  });
  simAddInput?.addEventListener("input", () => {
    state.simMonthlyAddManwon = Math.max(0, Number(simAddInput.value) || 0);
    rerenderDividend();
  });
  simGrowthInput?.addEventListener("input", () => {
    state.simDivGrowthPct = Math.max(0, Number(simGrowthInput.value) || 0);
    rerenderDividend();
  });
  simPriceInput?.addEventListener("input", () => {
    state.simPriceGrowthPct = Math.max(0, Number(simPriceInput.value) || 0);
    rerenderDividend();
  });
  simDripCheck?.addEventListener("change", () => {
    state.simDrip = simDripCheck.checked;
    rerenderDividend();
  });

  document.querySelectorAll("#schdPresets .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.schdShares = Number(btn.dataset.shares);
      if (sharesInput) sharesInput.value = state.schdShares;
      saveLocalState();
      renderAll();
    });
  });

  document.querySelectorAll("#taxToggle button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tax === state.schdTaxMode);
    btn.addEventListener("click", () => {
      state.schdTaxMode = btn.dataset.tax;
      document.querySelectorAll("#taxToggle button").forEach((b) => b.classList.toggle("active", b === btn));
      rerenderDividend();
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

  // Device Sync (Transfer Code & GitHub Private Gist)
  document.getElementById("copyTransferCodeBtn").addEventListener("click", async () => {
    try {
      const code = encodeTransferCode();
      await navigator.clipboard.writeText(code);
      showToast("동기화 코드 복사 완료! 다른 기기에서 붙여넣으세요");
    } catch (_) {
      window.prompt("아래 동기화 코드를 복사하세요:", encodeTransferCode());
    }
  });
  document.getElementById("pasteTransferCodeBtn").addEventListener("click", () => {
    const code = window.prompt("다른 기기에서 복사한 동기화 코드(N100V4:...)를 붙여넣으세요:");
    if (!code) return;
    try {
      applySavedObject(decodeTransferCode(code));
      saveLocalState();
      renderAll();
      showToast("다른 기기의 설정·보유자산을 동기화했습니다!");
    } catch (err) {
      showToast(err.message || "코드 복원 실패");
    }
  });

  document.getElementById("gistTokenInput").addEventListener("input", (e) => {
    state.gistToken = e.target.value.trim();
    saveLocalState();
  });
  document.getElementById("gistIdInput").addEventListener("input", (e) => {
    state.gistId = e.target.value.trim();
    saveLocalState();
  });
  document.getElementById("gistUploadBtn").addEventListener("click", async () => {
    try {
      const id = await uploadStateToGist();
      syncSettingsUI();
      showToast(`Private Gist 저장 완료 (ID: ${id.slice(0, 8)}...)`);
    } catch (err) {
      showToast(err.message || "Gist 저장 실패");
    }
  });
  document.getElementById("gistDownloadBtn").addEventListener("click", async () => {
    try {
      await downloadStateFromGist();
      renderAll();
      showToast("Private Gist에서 최신 데이터 불러오기 완료!");
    } catch (err) {
      showToast(err.message || "Gist 불러오기 실패");
    }
  });

  // Finnhub Live Quotes
  const fhInput = document.getElementById("finnhubKeyInput");
  if (fhInput) {
    fhInput.addEventListener("input", () => {
      state.finnhubKey = fhInput.value.trim();
      saveLocalState();
      syncSettingsUI();
      restartLivePolling(renderAll);
    });
  }
  const fhAuto = document.getElementById("finnhubAutoCheck");
  if (fhAuto) {
    fhAuto.addEventListener("change", () => {
      state.finnhubAuto = fhAuto.checked;
      saveLocalState();
      restartLivePolling(renderAll);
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
        const cnt = await refreshLiveQuotesBatch(renderAll, true);
        restartLivePolling(renderAll);
        syncSettingsUI();
        showToast(`실시간 연동 성공! (${cnt}종목 LIVE 반영)`);
      } else {
        showToast("API 키 연결 실패 — 키를 확인해 주세요");
      }
      testFhBtn.textContent = "연결 테스트 & 실시간 시세 불러오기";
    });
  }

  // MA settings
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

  document.getElementById("resetMaBtn").addEventListener("click", () => {
    state.maPeriods = [20, 50, 200];
    saveLocalState();
    syncSettingsUI();
    showToast("이동평균선 기본값(20·50·200) 복원");
  });

  document.getElementById("resetWeightsBtn").addEventListener("click", () => {
    state.weights = { ...DEFAULT_WEIGHTS };
    saveLocalState();
    renderAll();
    showToast("기본 가중치(35/20/25/20)로 복원했습니다");
  });

  // Scriptable iPhone Widget Copy
  document.getElementById("copyWidgetCodeBtn").addEventListener("click", async () => {
    try {
      let code = widgetTemplateCache || (await preloadWidgetTemplate());
      if (!code) throw new Error("fetch failed");
      const wlJson = JSON.stringify(state.watchlist.slice(0, 6));
      const safeKey = JSON.stringify((state.finnhubKey || "").trim());
      code = code
        .replace(/WATCHLIST:\s*\[[^\]]*\]/, `WATCHLIST: ${wlJson}`)
        .replace(/SCHD_SHARES:\s*\d+/, `SCHD_SHARES: ${Math.max(0, Math.round(state.schdShares || 0))}`)
        .replace(/FINNHUB_KEY:\s*"[^"]*"/, `FINNHUB_KEY: ${safeKey}`);
      await navigator.clipboard.writeText(code);
      showToast("위젯 코드 복사 완료! Scriptable 앱에 붙여넣으세요");
    } catch (_) {
      showToast("복사 실패 — 배포 후 다시 시도해 주세요");
    }
  });
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

loadLocalState();
bindEvents();
if (window.location.hash === "#briefing") {
  switchTab("briefing");
}
fetchData(false);
