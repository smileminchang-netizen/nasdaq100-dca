/* Institutional-Grade Portfolio Analytics (Zero Paid API, Zero Mandatory CSV)
 * - Smart FX Entry Rate Estimator & 3-Factor Return Attribution (Stock + FX + Dividend)
 * - Cashflow-Aware XIRR (Money-Weighted) & TWR (Time-Weighted)
 * - Shadow Benchmark Comparison (My Portfolio vs VOO / QQQ Same-Cashflow DCA)
 * - Lifetime Total Return Ledger (Unrealized + Realized + Cumulative Dividends)
 * - ETF Look-Through Constituent Overlap
 * - Ghostfolio-Style 100-Point Portfolio X-Ray Health Check
 * - Historical Crisis Crash Replay Stress Test
 * - Multi-Horizon (1W / 1M / 3M / 6M) Trend & Signal Regime Shift Feed
 */

import { ETF_TOP_HOLDINGS, COMPANY_LABEL_KO, CRASH_SCENARIOS, getUpcomingMacroEvents } from "./etf_holdings.js";
import { fetchTickerChartData } from "./chart.js";

/**
 * Resolve smart entry FX rate for a US holding even when the user never typed an FX rate:
 *  1) Explicit holding.avgFx (or holding.avgKrw / holding.avgUsd)
 *  2) Actual historical monthly FX matched from trades[] dates
 *  3) Cohort preset from 5Y USD/KRW history (avg_1y, avg_2y, avg_3y, avg_5y, or customAvgFx)
 */
export function resolveHoldingEntryFx(ticker, holding, state, fxBand = {}) {
  const curFx = Number(state.fxRate) || Number(fxBand.current) || 1350;
  if (holding && Number(holding.avgFx) >= 850) {
    return { fx: Number(holding.avgFx), source: "직접 입력 환율" };
  }
  if (holding && Number(holding.avgKrw) > 0 && Number(holding.avgUsd) > 0) {
    const implied = holding.avgKrw / holding.avgUsd;
    if (implied >= 850 && implied <= 2200) {
      return { fx: Math.round(implied * 10) / 10, source: "원화 평단 역산" };
    }
  }

  const monthlyFx = fxBand.monthly_fx || {};
  const buyTrades = (state.trades || []).filter((t) => t.ticker === ticker && t.side !== "SELL" && Number(t.qty) > 0);
  if (buyTrades.length > 0) {
    let usdSum = 0;
    let krwSum = 0;
    buyTrades.forEach((tr) => {
      const ym = String(tr.date || "").slice(0, 7);
      const histFx = Number(tr.fx) >= 850 ? Number(tr.fx) : Number(monthlyFx[ym]) || Number(fxBand.avg_1y) || curFx;
      const usd = Number(tr.qty) * (Number(tr.priceUsd) || Number(holding?.avgUsd) || 1);
      usdSum += usd;
      krwSum += usd * histFx;
    });
    if (usdSum > 0) {
      return { fx: Math.round((krwSum / usdSum) * 10) / 10, source: "매수일 환율 자동매칭" };
    }
  }

  const preset = state.fxCohortPreset || "avg_2y";
  if (preset === "custom" && Number(state.customAvgFx) >= 850) {
    return { fx: Number(state.customAvgFx), source: "사용자 평균환율" };
  }
  const map = {
    avg_6m: { v: fxBand.avg_6m, lbl: "최근 6개월 평균환율" },
    avg_1y: { v: fxBand.avg_1y, lbl: "최근 1년 평균환율" },
    avg_2y: { v: fxBand.avg_2y, lbl: "최근 2년 적립 평균환율" },
    avg_3y: { v: fxBand.avg_3y, lbl: "최근 3년 적립 평균환율" },
    avg_5y: { v: fxBand.avg_5y, lbl: "최근 5년 적립 평균환율" },
  };
  const chosen = map[preset] || map.avg_2y;
  return {
    fx: Number(chosen.v) >= 850 ? Number(chosen.v) : Math.round(curFx * 0.98),
    source: chosen.lbl,
  };
}

/**
 * 3-Factor Return Attribution + Lifetime Total Return Ledger
 * Decomposes total return cleanly into:
 *   1) Pure Stock/ETF Price Gain (KRW)
 *   2) FX Currency Gain/Loss (KRW)
 *   3) Cumulative Dividends + Realized Trading Gains (KRW)
 */
export function computeAttributionAndLedger(allItems, state) {
  const curFx = Number(state.fxRate) || 1350;
  const fxBand = (state.payload && state.payload.fx_band_5y) || {};

  let truePrincipalKrw = 0;
  let currentValKrw = 0;
  let priceGainKrw = 0;
  let fxGainKrw = 0;
  let usItemCount = 0;
  let sampleEntryFxWeightedSum = 0;
  let sampleUsdCostSum = 0;
  let primaryFxSource = "최근 2년 적립 평균환율";

  allItems.forEach((it) => {
    currentValKrw += it.valKrw;
    if (it.kind === "custom" || it.isKr) {
      const c = it.hasCost ? it.costKrw : it.valKrw;
      truePrincipalKrw += c;
      priceGainKrw += it.valKrw - c;
      return;
    }

    // US USD-denominated stock or ETF
    usItemCount++;
    const hObj = state.holdings[it.ticker] || {};
    const { fx: entryFx, source } = resolveHoldingEntryFx(it.ticker, hObj, state, fxBand);
    primaryFxSource = source;

    const avgUsd = it.hasCost && it.avgUsd > 0 ? it.avgUsd : it.price;
    const usdCost = it.qty * avgUsd;
    const usdNow = it.qty * it.price;

    const krwCostAtEntryFx = usdCost * entryFx;
    const krwNow = usdNow * curFx;

    // Exact decomposition: (P1 - P0)*Q*FX0 + P1*Q*(FX1 - FX0) === P1*Q*FX1 - P0*Q*FX0
    const itemPriceGain = (usdNow - usdCost) * entryFx;
    const itemFxGain = usdNow * (curFx - entryFx);

    truePrincipalKrw += krwCostAtEntryFx;
    priceGainKrw += itemPriceGain;
    fxGainKrw += itemFxGain;
    sampleEntryFxWeightedSum += usdCost * entryFx;
    sampleUsdCostSum += usdCost;
  });

  const avgEntryFx = sampleUsdCostSum > 0 ? sampleEntryFxWeightedSum / sampleUsdCostSum : Number(fxBand.avg_2y) || curFx;

  // Realized gains from SELL trades + optional user manual adjustment
  let tradeRealizedKrw = 0;
  (state.trades || []).forEach((tr) => {
    if (tr.side === "SELL" && Number(tr.realizedKrw)) {
      tradeRealizedKrw += Number(tr.realizedKrw);
    }
  });
  const realizedKrw = Math.round(tradeRealizedKrw + (Number(state.manualRealizedManwon) || 0) * 10000);

  // Cumulative received dividends: manual override OR automatic duration-based estimate from annual dividend
  const annualNetDivKrw = allItems.reduce((a, it) => a + (it.annualDivUsdNet || 0) * curFx, 0);
  const histMonths = Math.max(1, (state.assetHistory || []).length);
  const autoEstCumDivKrw = Math.round(annualNetDivKrw * Math.max(0.25, histMonths / 12));
  const cumDivKrw =
    state.manualCumDivManwon !== null && state.manualCumDivManwon !== undefined && state.manualCumDivManwon !== ""
      ? Math.round(Number(state.manualCumDivManwon) * 10000)
      : autoEstCumDivKrw;

  const unrealizedTrueKrw = Math.round(priceGainKrw + fxGainKrw);
  const lifetimeTotalReturnKrw = Math.round(unrealizedTrueKrw + realizedKrw + cumDivKrw);
  const lifetimeReturnPct = truePrincipalKrw > 0 ? (lifetimeTotalReturnKrw / truePrincipalKrw) * 100 : 0;

  return {
    truePrincipalKrw: Math.round(truePrincipalKrw),
    currentValKrw: Math.round(currentValKrw),
    priceGainKrw: Math.round(priceGainKrw),
    fxGainKrw: Math.round(fxGainKrw),
    unrealizedTrueKrw,
    realizedKrw,
    cumDivKrw,
    autoEstCumDivKrw,
    lifetimeTotalReturnKrw,
    lifetimeReturnPct,
    avgEntryFx: Math.round(avgEntryFx * 10) / 10,
    curFx: Math.round(curFx * 10) / 10,
    usItemCount,
    primaryFxSource,
  };
}

/**
 * Solve annualized XIRR (%) from dated cashflows [{ daysFromStart, amount }]
 * where investments are negative (-) and terminal portfolio value + sales are positive (+).
 */
function solveXirrPct(cashflows) {
  if (!cashflows || cashflows.length < 2) return null;
  const hasNeg = cashflows.some((c) => c.amount < 0);
  const hasPos = cashflows.some((c) => c.amount > 0);
  if (!hasNeg || !hasPos) return null;

  const npv = (rate) =>
    cashflows.reduce((acc, cf) => acc + cf.amount / Math.pow(1 + rate, cf.days / 365.25), 0);

  // Robust bisection on [-0.85, +5.0] (-85% to +500% annualized)
  let lo = -0.85;
  let hi = 5.0;
  let fLo = npv(lo);
  let fHi = npv(hi);
  if (fLo * fHi > 0) return null;

  for (let iter = 0; iter < 60; iter++) {
    const mid = 0.5 * (lo + hi);
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1) return Number((mid * 100).toFixed(2));
    if (fLo * fMid <= 0) {
      hi = mid;
      fHi = fMid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return Number((((lo + hi) * 0.5) * 100).toFixed(2));
}

/**
 * Compute Money-Weighted Return (XIRR %) & Time-Weighted Return (TWR %)
 * Works seamlessly even without CSV imports by falling back to monthly snapshots or DCA plan tenure.
 */
export function computeXirrAndTwr(allItems, attribution, state) {
  const nowTs = Date.now();
  const curFx = Number(state.fxRate) || 1350;
  const totalValKrw = attribution.currentValKrw;
  if (totalValKrw <= 0) return { xirrPct: 0, twrPct: 0, basis: "데이터 대기" };

  let flows = [];
  let basis = "적립 원장 기반";

  const validTrades = (state.trades || []).filter((t) => t.date && Number(t.qty) > 0 && Number(t.priceUsd) > 0);
  if (validTrades.length >= 2) {
    const t0 = Math.min(...validTrades.map((t) => Date.parse(t.date)).filter((x) => !isNaN(x)));
    if (nowTs - t0 >= 25 * 86400000) {
      validTrades.forEach((tr) => {
        const ts = Date.parse(tr.date);
        if (isNaN(ts)) return;
        const amtKrw = Number(tr.qty) * Number(tr.priceUsd) * (Number(tr.fx) || attribution.avgEntryFx || curFx);
        flows.push({ days: Math.max(0, (ts - t0) / 86400000), amount: tr.side === "SELL" ? amtKrw : -amtKrw });
      });
      flows.push({ days: Math.max(1, (nowTs - t0) / 86400000), amount: totalValKrw + attribution.cumDivKrw });
      basis = `실제 매매이력 ${validTrades.length}건 현금흐름 반영`;
    }
  }

  if (flows.length < 2) {
    // Reconstruct smooth monthly DCA cashflows from assetHistory or cohort tenure
    const presetMonthsMap = { avg_6m: 6, avg_1y: 12, avg_2y: 24, avg_3y: 36, avg_5y: 60 };
    const estMonths = Math.max(
      (state.assetHistory || []).length,
      presetMonthsMap[state.fxCohortPreset || "avg_2y"] || 18
    );
    const principal = Math.max(1, attribution.truePrincipalKrw);
    const perMonth = principal / estMonths;
    for (let m = 0; m < estMonths; m++) {
      flows.push({ days: m * 30.4375, amount: -perMonth });
    }
    flows.push({ days: estMonths * 30.4375, amount: totalValKrw + attribution.cumDivKrw + attribution.realizedKrw });
    basis = `${estMonths}개월 분할적립 현금흐름 추정`;
  }

  const xirrPct = solveXirrPct(flows);

  // Time-Weighted Return (TWR): chain sub-period returns from monthly snapshots if >=2 months,
  // else compute pure holding-weight compounded return independent of cashflow timing
  let twrPct = 0;
  const snaps = [...(state.assetHistory || [])].sort((a, b) => a.ym.localeCompare(b.ym));
  if (snaps.length >= 2) {
    let chain = 1.0;
    for (let i = 1; i < snaps.length; i++) {
      const prevV = snaps[i - 1].actualKrw || 0;
      const curV = snaps[i].actualKrw || 0;
      const netFlow = Math.max(0, (snaps[i].costKrw || 0) - (snaps[i - 1].costKrw || 0));
      if (prevV > 0) {
        const subRet = (curV - netFlow - prevV) / prevV;
        chain *= Math.max(0.2, 1 + subRet);
      }
    }
    twrPct = Number(((chain - 1) * 100).toFixed(2));
  } else {
    twrPct =
      attribution.truePrincipalKrw > 0
        ? Number((((totalValKrw - attribution.truePrincipalKrw) / attribution.truePrincipalKrw) * 100).toFixed(2))
        : 0;
  }

  return {
    xirrPct: xirrPct !== null ? xirrPct : twrPct,
    twrPct,
    basis,
  };
}

/**
 * Shadow Benchmark Comparison:
 * "What if the exact same monthly KRW principal had been invested into VOO (S&P 500) or QQQ (Nasdaq-100)?"
 */
export async function computeShadowBenchmarks(allItems, attribution, state) {
  try {
    const [vooChart, qqqChart] = await Promise.all([
      fetchTickerChartData("VOO"),
      fetchTickerChartData("QQQ"),
    ]);
    const fxBand = (state.payload && state.payload.fx_band_5y) || {};
    const monthlyFx = fxBand.monthly_fx || {};
    const curFx = Number(state.fxRate) || 1350;

    const toByYm = (mBars) => {
      const out = {};
      (mBars || []).forEach((b) => {
        out[String(b.t).slice(0, 7)] = b.c;
      });
      return out;
    };
    const vooM = toByYm(vooChart.m.length ? vooChart.m : vooChart.d);
    const qqqM = toByYm(qqqChart.m.length ? qqqChart.m : qqqChart.d);
    const monthsAll = Object.keys(vooM).filter((ym) => qqqM[ym]).sort();
    if (monthsAll.length < 6) return null;

    const presetMonthsMap = { avg_6m: 6, avg_1y: 12, avg_2y: 24, avg_3y: 36, avg_5y: 60 };
    const spanM = Math.min(
      monthsAll.length,
      Math.max((state.assetHistory || []).length, presetMonthsMap[state.fxCohortPreset || "avg_2y"] || 24)
    );
    const windowYms = monthsAll.slice(-spanM);
    const principalKrw = Math.max(0, attribution.truePrincipalKrw);
    if (principalKrw <= 0) return null;

    const monthlyDepositKrw = principalKrw / windowYms.length;
    let vooShares = 0;
    let qqqShares = 0;
    windowYms.forEach((ym) => {
      vooShares *= 1 + 0.012 / 12; // ~1.2% net S&P500 dividend DRIP
      qqqShares *= 1 + 0.005 / 12; // ~0.5% net QQQ dividend DRIP
      const fx = Number(monthlyFx[ym]) || attribution.avgEntryFx || curFx;
      const usdAdd = monthlyDepositKrw / fx;
      if (vooM[ym] > 0) vooShares += usdAdd / vooM[ym];
      if (qqqM[ym] > 0) qqqShares += usdAdd / qqqM[ym];
    });

    const lastYm = windowYms[windowYms.length - 1];
    const vooValKrw = Math.round(vooShares * vooM[lastYm] * curFx);
    const qqqValKrw = Math.round(qqqShares * qqqM[lastYm] * curFx);
    const myValKrw = Math.round(attribution.currentValKrw + attribution.cumDivKrw + attribution.realizedKrw);

    const myRetPct = ((myValKrw - principalKrw) / principalKrw) * 100;
    const vooRetPct = ((vooValKrw - principalKrw) / principalKrw) * 100;
    const qqqRetPct = ((qqqValKrw - principalKrw) / principalKrw) * 100;

    return {
      months: windowYms.length,
      startYm: windowYms[0],
      endYm: lastYm,
      principalKrw,
      myValKrw,
      vooValKrw,
      qqqValKrw,
      myRetPct: Number(myRetPct.toFixed(1)),
      vooRetPct: Number(vooRetPct.toFixed(1)),
      qqqRetPct: Number(qqqRetPct.toFixed(1)),
      alphaVsVooPct: Number((myRetPct - vooRetPct).toFixed(1)),
      alphaVsQqqPct: Number((myRetPct - qqqRetPct).toFixed(1)),
    };
  } catch (_) {
    return null;
  }
}

/**
 * ETF Look-Through Constituent Overlap Analysis
 */
export function computeLookThroughOverlap(allItems) {
  const totalValKrw = allItems.reduce((a, x) => a + x.valKrw, 0);
  if (totalValKrw <= 0) return { exposures: [], overlapCount: 0, top3Pct: 0 };

  const byTicker = {};
  const addExp = (tk, krw, srcLabel, isDirect) => {
    if (krw <= 0) return;
    if (!byTicker[tk]) {
      byTicker[tk] = { ticker: tk, label: COMPANY_LABEL_KO[tk] || tk, directKrw: 0, etfKrw: 0, sources: new Set() };
    }
    if (isDirect) byTicker[tk].directKrw += krw;
    else byTicker[tk].etfKrw += krw;
    byTicker[tk].sources.add(srcLabel);
  };

  allItems.forEach((it) => {
    if (it.kind === "custom") {
      addExp(it.displayTitle || "현금·기타", it.valKrw, "직접보유", true);
      return;
    }
    const weights = ETF_TOP_HOLDINGS[it.ticker];
    if (weights) {
      let coveredPct = 0;
      Object.entries(weights).forEach(([subTk, wPct]) => {
        coveredPct += wPct;
        addExp(subTk, it.valKrw * (wPct / 100), it.displayTitle || it.ticker, false);
      });
      if (coveredPct < 100) {
        addExp("ETF 기타 분산종목", it.valKrw * ((100 - coveredPct) / 100), it.displayTitle || it.ticker, false);
      }
    } else {
      const key = it.ticker === "005930" ? "005930(삼성전자)" : it.ticker === "000660" ? "000660(SK하이닉스)" : it.ticker;
      addExp(key, it.valKrw, "직접보유", true);
    }
  });

  const exposures = Object.values(byTicker)
    .filter((x) => x.ticker !== "ETF 기타 분산종목")
    .map((x) => {
      const tot = x.directKrw + x.etfKrw;
      return {
        ticker: x.ticker,
        label: x.label,
        directKrw: Math.round(x.directKrw),
        etfKrw: Math.round(x.etfKrw),
        totalKrw: Math.round(tot),
        pct: Number(((tot / totalValKrw) * 100).toFixed(1)),
        sourceCount: x.sources.size,
        sources: Array.from(x.sources),
      };
    })
    .sort((a, b) => b.totalKrw - a.totalKrw);

  const overlapCount = exposures.filter((e) => e.sourceCount >= 2 && e.pct >= 1.5).length;
  const top3Pct = exposures.slice(0, 3).reduce((a, x) => a + x.pct, 0);

  return {
    exposures: exposures.slice(0, 10),
    overlapCount,
    top3Pct: Number(top3Pct.toFixed(1)),
  };
}

/**
 * Ghostfolio-Style 100-Point Portfolio X-Ray Health Check (8 Rules)
 */
export function computePortfolioXRay(allItems, lookThrough, state, evaluatedStocks = [], etfs = []) {
  const totalValKrw = allItems.reduce((a, x) => a + x.valKrw, 0);
  if (totalValKrw <= 0) {
    return { score: 0, grade: "-", rules: [], prescriptions: ["보유 자산을 1개 이상 등록하면 8대 포트폴리오 건강검진이 실행됩니다."] };
  }

  const stockMap = Object.fromEntries(evaluatedStocks.map((s) => [s.ticker, s]));
  const etfMap = Object.fromEntries(etfs.map((e) => [e.ticker, e]));

  // Rule 1: Single-company Look-Through concentration (Max 15 pts)
  const maxSinglePct = lookThrough.exposures[0]?.pct || 0;
  const r1 = maxSinglePct <= 15 ? 15 : maxSinglePct <= 25 ? 12 : maxSinglePct <= 40 ? 7 : 3;

  // Rule 2: Role balance across Growth / Dividend / Defensive (Max 15 pts)
  const roleKrw = { growth: 0, dividend: 0, defensive: 0 };
  allItems.forEach((it) => { roleKrw[it.role || "growth"] += it.valKrw; });
  roleKrw.defensive += Math.max(0, Number(state.reserveKrw) || 0);
  const totWithRes = totalValKrw + Math.max(0, Number(state.reserveKrw) || 0);
  const defPct = (roleKrw.defensive / totWithRes) * 100;
  const divPct = (roleKrw.dividend / totWithRes) * 100;
  const activeBuckets = [roleKrw.growth, roleKrw.dividend, roleKrw.defensive].filter((v) => v / totWithRes >= 0.05).length;
  const r2 = activeBuckets >= 3 ? 15 : activeBuckets === 2 ? 11 : 6;

  // Rule 3: Tax-advantaged account (ISA / Pension) utilization (Max 15 pts)
  const taxAdvKrw = allItems.filter((x) => x.account === "isa" || x.account === "pension").reduce((a, x) => a + x.valKrw, 0);
  const taxAdvPct = (taxAdvKrw / totalValKrw) * 100;
  const r3 = taxAdvPct >= 30 ? 15 : taxAdvPct >= 15 ? 12 : taxAdvPct > 0 ? 8 : 4;

  // Rule 4: Dry powder / fear reserve readiness (Max 12 pts)
  const r4 = defPct >= 8 && defPct <= 35 ? 12 : defPct >= 3 ? 8 : 4;

  // Rule 5: Weighted ETF Expense Ratio efficiency (Max 13 pts)
  let etfValSum = 0, feeWeighted = 0;
  allItems.forEach((it) => {
    const exp = etfMap[it.ticker]?.expense_ratio_pct ?? (it.isKr && it.isEtf ? 0.07 : null);
    if (exp !== null) {
      etfValSum += it.valKrw;
      feeWeighted += it.valKrw * exp;
    }
  });
  const avgTer = etfValSum > 0 ? feeWeighted / etfValSum : 0.06;
  const r5 = avgTer <= 0.12 ? 13 : avgTer <= 0.25 ? 10 : 6;

  // Rule 6: Fundamental Red-Flag avoidance (Max 12 pts)
  const flaggedItems = allItems.filter((it) => (stockMap[it.ticker]?.red_flags || []).length > 0);
  const r6 = flaggedItems.length === 0 ? 12 : flaggedItems.length === 1 ? 6 : 2;

  // Rule 7: Currency / Market diversification USD vs KRW (Max 8 pts)
  const krwNativeKrw = allItems.filter((it) => it.isKr || it.kind === "custom").reduce((a, x) => a + x.valKrw, 0);
  const usdPct = ((totalValKrw - krwNativeKrw) / totalValKrw) * 100;
  const r7 = usdPct >= 20 && usdPct <= 90 ? 8 : 5;

  // Rule 8: Passive cashflow generation (Max 10 pts)
  const annNetKrw = allItems.reduce((a, x) => a + (x.annualDivUsdNet || 0) * (state.fxRate || 1350), 0);
  const portYieldPct = (annNetKrw / totalValKrw) * 100;
  const r8 = portYieldPct >= 1.5 ? 10 : portYieldPct >= 0.5 ? 7 : 4;

  const score = Math.round(r1 + r2 + r3 + r4 + r5 + r6 + r7 + r8);
  const grade = score >= 88 ? "S (최우수)" : score >= 76 ? "A (양호)" : score >= 62 ? "B (보통)" : "C (보완 필요)";

  const prescriptions = [];
  if (maxSinglePct > 25) {
    prescriptions.push(`실질 1위 노출 기업(${lookThrough.exposures[0].label}) 비중이 ${maxSinglePct}%로 높습니다. 신규 적립금은 배당·비기술 섹터로 분산하세요.`);
  }
  if (taxAdvPct < 15) {
    prescriptions.push(`절세계좌(ISA·연금저축) 비중이 ${taxAdvPct.toFixed(0)}%입니다. 배당 ETF나 국내상장 미국ETF는 절세계좌에 담아 15.4% 과세를 피하세요.`);
  }
  if (defPct < 5) {
    prescriptions.push(`안전·대기현금 비중이 ${defPct.toFixed(1)}%로 낮아 폭락장 2배 매수 총알이 부족할 수 있습니다. SGOV/현금 비중을 8~10% 확보하세요.`);
  }
  if (flaggedItems.length > 0) {
    prescriptions.push(`펀더멘털 주의 신호 종목(${flaggedItems.map((x) => x.ticker).join(", ")})이 포함되어 있습니다. 상세 모달의 리스크를 점검하세요.`);
  }
  if (!prescriptions.length) {
    prescriptions.push("종목 분산, 절세계좌 활용, 현금 총알 여력이 모두 균형 잡힌 모범적인 장기 포트폴리오입니다.");
  }

  return {
    score,
    grade,
    avgTer: Number(avgTer.toFixed(2)),
    portYieldPct: Number(portYieldPct.toFixed(2)),
    taxAdvPct: Number(taxAdvPct.toFixed(1)),
    defPct: Number(defPct.toFixed(1)),
    divPct: Number(divPct.toFixed(1)),
    rules: [
      { label: "단일종목 실질 집중도", pts: r1, max: 15, detail: `최대 ${maxSinglePct}%` },
      { label: "성장·배당·안전 3축 균형", pts: r2, max: 15, detail: `${activeBuckets}개 축 활성` },
      { label: "ISA·연금 절세계좌 활용", pts: r3, max: 15, detail: `${taxAdvPct.toFixed(0)}%` },
      { label: "ETF 저보수 효율(TER)", pts: r5, max: 13, detail: `평균 ${avgTer.toFixed(2)}%` },
      { label: "폭락장 대기현금 여력", pts: r4, max: 12, detail: `${defPct.toFixed(1)}%` },
      { label: "펀더멘털 과락 회피", pts: r6, max: 12, detail: flaggedItems.length ? `${flaggedItems.length}건 주의` : "클린" },
      { label: "배당 현금흐름 창출력", pts: r8, max: 10, detail: `세후 ${portYieldPct.toFixed(2)}%` },
      { label: "달러·원화 통화 분산", pts: r7, max: 8, detail: `USD ${usdPct.toFixed(0)}%` },
    ],
    prescriptions,
  };
}

/**
 * Historical Crisis Crash Replay Stress Test
 */
export function runCrashStressTest(scenarioId, allItems, state, evaluatedStocks = [], etfs = []) {
  const sc = CRASH_SCENARIOS[scenarioId] || CRASH_SCENARIOS.bear2022;
  const reserveKrw = Math.max(0, Number(state.reserveKrw) || 0);
  const totalBeforeKrw = allItems.reduce((a, x) => a + x.valKrw, 0) + reserveKrw;
  if (totalBeforeKrw <= 0) return null;

  const stockMap = Object.fromEntries(evaluatedStocks.map((s) => [s.ticker, s]));
  const fxMult = 1 + sc.fxShockPct / 100;

  let afterInvestedKrw = 0;
  let cushionSavedKrw = 0;

  const itemImpacts = allItems.map((it) => {
    let shock = -0.25;
    let applyFx = !it.isKr && it.kind !== "custom";

    if (it.kind === "custom") {
      shock = sc.shocks.cash_krw;
    } else if (it.ticker === "TLT") {
      shock = sc.shocks.us_bond_long;
    } else if (it.ticker === "SGOV") {
      shock = sc.shocks.us_cash_short;
    } else if (it.ticker === "GLD") {
      shock = sc.shocks.gold;
    } else if (["JEPI", "JEPQ", "441680"].includes(it.ticker)) {
      shock = sc.shocks.us_covered;
      if (it.isKr) applyFx = true; // Unhedged KR-listed US ETF still reflects USD/KRW move!
    } else if (it.role === "dividend") {
      shock = sc.shocks.us_dividend;
      if (it.isKr) applyFx = true;
    } else if (["VOO", "SPY", "VTI", "360750", "379800"].includes(it.ticker)) {
      shock = sc.shocks.us_sp500;
      if (it.isKr) applyFx = true;
    } else if (["133690", "379810", "465580"].includes(it.ticker)) {
      shock = sc.shocks.us_growth;
      applyFx = true;
    } else if (it.isKr) {
      shock = sc.shocks.kr_stock;
      applyFx = false;
    } else if (["SOXX", "SMH"].includes(it.ticker) || stockMap[it.ticker]?.sector === "Semiconductors") {
      shock = sc.shocks.us_semi;
    } else {
      shock = sc.shocks.us_growth;
    }

    const combinedMult = (1 + shock) * (applyFx ? fxMult : 1.0);
    const afterKrw = Math.round(it.valKrw * combinedMult);
    const deltaKrw = afterKrw - it.valKrw;
    afterInvestedKrw += afterKrw;

    // Compare against pure Nasdaq crash without FX/defensive cushion
    const pureNasdaqAfter = it.valKrw * (1 + sc.shocks.us_growth);
    if (afterKrw > pureNasdaqAfter) cushionSavedKrw += afterKrw - pureNasdaqAfter;

    return {
      title: it.displayTitle || it.ticker,
      beforeKrw: Math.round(it.valKrw),
      afterKrw,
      deltaKrw: Math.round(deltaKrw),
      pct: Number(((combinedMult - 1) * 100).toFixed(1)),
    };
  });

  const totalAfterKrw = afterInvestedKrw + reserveKrw;
  const totalDropKrw = totalAfterKrw - totalBeforeKrw;
  const totalDropPct = (totalDropKrw / totalBeforeKrw) * 100;

  // How many extra % shares dry powder can buy at bottom
  const avgEquityDrop = Math.abs(sc.shocks.us_growth);
  const bargainBoostPct = avgEquityDrop < 0.8 ? Math.round((1 / (1 - avgEquityDrop) - 1) * 100) : 50;

  return {
    scenario: sc,
    totalBeforeKrw: Math.round(totalBeforeKrw),
    totalAfterKrw: Math.round(totalAfterKrw),
    totalDropKrw: Math.round(totalDropKrw),
    totalDropPct: Number(totalDropPct.toFixed(1)),
    cushionSavedKrw: Math.round(cushionSavedKrw),
    reserveKrw,
    bargainBoostPct,
    worstItems: itemImpacts.sort((a, b) => a.deltaKrw - b.deltaKrw).slice(0, 4),
  };
}

/**
 * Multi-Horizon (1W / 1M / 3M / 6M) Trend & Signal Regime Shift Briefing
 * Uses 26-point 1Y sparklines (~2 weeks per step) + return_1m + RSI + 52w drawdown
 * so 0 extra network requests are needed to scan all 130 tickers instantaneously!
 */
export function computeMultiHorizonMovers(horizonKey, evaluatedStocks = [], etfs = [], krAssets = []) {
  // sparkline_1y has 26 points covering ~252 trading days (~10 trading days per step)
  const stepBackMap = { "1W": 1, "1M": 2, "3M": 7, "6M": 13 };
  const stepsBack = stepBackMap[horizonKey] || 2;
  const horizonLabelMap = { "1W": "1주 전 대비", "1M": "1개월 전 대비", "3M": "3개월 전 대비", "6M": "6개월 전 대비" };

  const universe = [
    ...etfs.map((e) => ({ ...e, kindTag: "미국ETF", tapAttr: `data-etf-chart="${e.ticker}"` })),
    ...krAssets.map((k) => ({ ...k, price: k.price_krw, kindTag: "국내", tapAttr: `data-kr-ticker="${k.ticker}"` })),
    ...evaluatedStocks.map((s) => ({ ...s, kindTag: "N100", tapAttr: `data-ticker="${s.ticker}"` })),
  ];

  const analyzed = [];
  universe.forEach((item) => {
    const sp = item.sparkline_1y || [];
    if (sp.length < stepsBack + 2) return;
    const curPx = sp[sp.length - 1];
    const pastPx = sp[Math.max(0, sp.length - 1 - stepsBack)];
    if (!pastPx || pastPx <= 0 || !curPx) return;
    const periodRetPct = ((curPx - pastPx) / pastPx) * 100;
    analyzed.push({
      ticker: item.ticker,
      displayTitle: item.isKr ? item.name : item.ticker,
      subName: item.name,
      kindTag: item.kindTag,
      tapAttr: item.tapAttr,
      liveTotal: item.liveTotal,
      liveMult: item.liveMult,
      liveShort: item.liveShort,
      liveBadgeCls: item.liveBadgeCls,
      periodRetPct: Number(periodRetPct.toFixed(1)),
      quality: item.quality_100 ?? 75,
    });
  });

  // Pullback Opportunity Entries: solid fundamentals/ETFs that pulled back over this horizon and now sit in Buy zone (>=1.5x or high score)
  const opportunities = analyzed
    .filter((x) => x.periodRetPct <= -3.0 && x.liveMult >= 1.5 && x.quality >= 48)
    .sort((a, b) => a.periodRetPct - b.periodRetPct || b.liveTotal - a.liveTotal)
    .slice(0, 4);

  // Fallback if market rallied broadly: top Buy signals with lowest/mildest period change
  const oppFinal =
    opportunities.length >= 2
      ? opportunities
      : analyzed
          .filter((x) => x.liveMult >= 1.5)
          .sort((a, b) => a.periodRetPct - b.periodRetPct)
          .slice(0, 4);

  // Overheated / Extended Rally Watch: surged strongly over horizon and now sit in Hold/Wait/Avoid (<=1.0x)
  const overheated = analyzed
    .filter((x) => x.periodRetPct >= 8.0 && x.liveMult <= 1.0)
    .sort((a, b) => b.periodRetPct - a.periodRetPct)
    .slice(0, 4);

  const overFinal =
    overheated.length >= 2
      ? overheated
      : analyzed
          .filter((x) => x.liveMult <= 0.5)
          .sort((a, b) => b.periodRetPct - a.periodRetPct)
          .slice(0, 4);

  return {
    horizonLabel: horizonLabelMap[horizonKey] || "1개월 전 대비",
    opportunities: oppFinal,
    overheated: overFinal,
  };
}

/**
 * Integrated Event Calendar: Earnings + Ex-Dividend Estimates + FOMC / US CPI
 */
export function buildIntegratedEventCalendar(state, evaluatedStocks = [], etfs = [], krAssets = [], onlyMine = true) {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const maxDateStr = new Date(now.getTime() + 95 * 86400000).toISOString().slice(0, 10);

  const mySet = new Set([
    ...(state.watchlist || []),
    ...Object.keys(state.holdings || {}).filter((k) => (state.holdings[k]?.qty || 0) > 0),
  ]);
  if (state.schdShares > 0) mySet.add("SCHD");

  const events = [...getUpcomingMacroEvents(now)];

  // Stock earnings dates
  evaluatedStocks.forEach((s) => {
    const isMine = mySet.has(s.ticker);
    if (onlyMine && !isMine) return;
    if (s.earnings_date && s.earnings_date >= todayStr && s.earnings_date <= maxDateStr) {
      events.push({
        date: s.earnings_date,
        kind: "earnings",
        badge: "실적",
        ticker: s.ticker,
        title: `${s.ticker} 실적 발표`,
        sub: `${s.name} · ${isMine ? "보유/관심" : "N100"}`,
        isMine,
        tapAttr: `data-ticker="${s.ticker}"`,
      });
    }
  });

  // Upcoming Ex-Dividend projections from pay_months / SCHD next_ex_div_est
  const schdNext = state.payload?.schd?.next_ex_div_est;
  if (schdNext && schdNext >= todayStr && (!onlyMine || mySet.has("SCHD"))) {
    events.push({
      date: schdNext,
      kind: "dividend",
      badge: "배당락",
      ticker: "SCHD",
      title: "SCHD 분기 배당락일 (예상)",
      sub: `연 ${state.payload?.schd?.dividend_yield_pct || 3.4}% · ${state.schdShares || 0}주 보유`,
      isMine: mySet.has("SCHD"),
      tapAttr: `data-etf-chart="SCHD"`,
    });
  }

  const curYr = now.getFullYear();
  const curMo = now.getMonth() + 1;
  [...etfs.filter((e) => e.ticker !== "SCHD"), ...krAssets].forEach((item) => {
    const isMine = mySet.has(item.ticker);
    if (onlyMine && !isMine) return;
    const months = item.dividend_pay_months || [];
    if (!months.length || (item.dividend_yield_pct || 0) < 0.5) return;

    // Find next upcoming payout/ex-div month
    let targetMo = months.find((m) => m >= curMo);
    let targetYr = curYr;
    if (!targetMo) {
      targetMo = months[0];
      targetYr = curYr + 1;
    }
    const day = months.length >= 12 ? (item.market === "KR" ? 28 : 2) : 20;
    const dtStr = `${targetYr}-${String(targetMo).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (dtStr >= todayStr && dtStr <= maxDateStr) {
      const disp = item.market === "KR" ? item.name : item.ticker;
      events.push({
        date: dtStr,
        kind: "dividend",
        badge: months.length >= 12 ? "월배당" : "배당",
        ticker: item.ticker,
        title: `${disp} 배당 기준·지급월`,
        sub: `연 배당 ${Number(item.dividend_yield_pct || 0).toFixed(2)}%`,
        isMine,
        tapAttr: item.market === "KR" ? `data-kr-ticker="${item.ticker}"` : `data-etf-chart="${item.ticker}"`,
      });
    }
  });

  events.sort((a, b) => a.date.localeCompare(b.date));
  return events.slice(0, 14).map((ev) => {
    const dDiff = Math.round((Date.parse(ev.date) - Date.parse(todayStr)) / 86400000);
    return {
      ...ev,
      dDay: dDiff <= 0 ? "D-Day" : `D-${dDiff}`,
    };
  });
}
