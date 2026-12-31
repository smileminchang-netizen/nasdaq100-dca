/* Client-Side Scoring, Unified Stock+ETF Watchlist & Target-Weight DCA Allocator */

import { state, getFx, signalMeta } from "./state.js";

export function evaluateStock(stock, w) {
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

  const meta = signalMeta(mult, false);
  return {
    ...stock,
    isEtf: false,
    liveTotal: totalScore,
    liveMult: mult,
    liveShort: meta.short,
    liveFull: meta.full,
    liveEmoji: meta.emoji,
    liveBadgeCls: meta.cls,
    liveCapReason: capReason,
  };
}

export function evaluateEtf(etf) {
  const score = Number(etf.dca_score ?? 50);
  const mult = Number(etf.multiplier ?? 1.0);
  const meta = signalMeta(mult, true);
  return {
    ...etf,
    isEtf: true,
    name: etf.label || etf.name || etf.ticker,
    category: etf.category || (etf.ticker === "SCHD" ? "dividend" : etf.ticker === "SOXX" ? "sector" : "index"),
    asset_role: etf.asset_role || (etf.ticker === "SCHD" ? "dividend" : "growth"),
    liveTotal: score,
    liveMult: mult,
    liveShort: meta.short,
    liveFull: meta.full,
    liveEmoji: meta.emoji,
    liveBadgeCls: meta.cls,
  };
}

export function getEvaluatedStocks() {
  if (!state.payload || !state.payload.stocks) return [];
  return state.payload.stocks.map((s) => evaluateStock(s, state.weights));
}

export function getEvaluatedEtfs() {
  if (!state.payload || !state.payload.etfs) return [];
  return state.payload.etfs.map((e) => evaluateEtf(e));
}

export function getUnifiedTrackableMap(evaluatedStocks, evaluatedEtfs) {
  const map = {};
  (evaluatedStocks || []).forEach((s) => {
    map[s.ticker] = s;
  });
  (evaluatedEtfs || []).forEach((e) => {
    map[e.ticker] = e;
  });
  return map;
}

/**
 * Compute periodic DCA allocation across BOTH Nasdaq-100 stocks & ETFs in the watchlist.
 * Supports equal weights OR user-defined custom target weights (%).
 */
export function computeAllocationKrw(watchedItems, budgetKrw, reserveKrw, targetWeights = {}, useCustomWeights = false) {
  if (!watchedItems.length || budgetKrw <= 0) {
    return { totalBuyKrw: 0, deltaKrw: budgetKrw, endReserveKrw: reserveKrw + budgetKrw, orders: [] };
  }
  const fx = getFx();

  let normW = {};
  if (useCustomWeights) {
    const raw = {};
    let sum = 0;
    watchedItems.forEach((item) => {
      const w = Math.max(0, Number(targetWeights[item.ticker] ?? 0));
      raw[item.ticker] = w;
      sum += w;
    });
    if (sum > 0) {
      watchedItems.forEach((item) => {
        normW[item.ticker] = raw[item.ticker] / sum;
      });
    } else {
      watchedItems.forEach((item) => {
        normW[item.ticker] = 1 / watchedItems.length;
      });
    }
  } else {
    watchedItems.forEach((item) => {
      normW[item.ticker] = 1 / watchedItems.length;
    });
  }

  const baseByTicker = {};
  let totalDesiredKrw = 0;
  watchedItems.forEach((item) => {
    const base = budgetKrw * normW[item.ticker];
    baseByTicker[item.ticker] = base;
    totalDesiredKrw += base * item.liveMult;
  });

  const maxAvailKrw = budgetKrw + Math.max(0, reserveKrw);
  const scale = totalDesiredKrw > maxAvailKrw && totalDesiredKrw > 0 ? maxAvailKrw / totalDesiredKrw : 1.0;

  const orders = watchedItems.map((item) => {
    const weightPct = Math.round(normW[item.ticker] * 1000) / 10;
    const amountKrw = Math.round(baseByTicker[item.ticker] * item.liveMult * scale);
    const amountUsd = amountKrw / fx;
    return {
      ticker: item.ticker,
      name: item.name,
      isEtf: !!item.isEtf,
      price: item.price,
      mult: item.liveMult,
      emoji: item.liveEmoji,
      short: item.liveShort,
      badgeCls: item.liveBadgeCls,
      weightPct,
      amountKrw,
      amountUsd,
      shares: item.price > 0 ? amountUsd / item.price : 0,
    };
  });

  const totalBuyKrw = orders.reduce((a, o) => a + o.amountKrw, 0);
  const deltaKrw = budgetKrw - totalBuyKrw;
  const endReserveKrw = Math.max(0, reserveKrw + deltaKrw);
  return { totalBuyKrw, deltaKrw, endReserveKrw, orders };
}

/**
 * Classify a holding into 'growth' | 'dividend' | 'defensive' for Rebalancing Dashboard.
 */
export function classifyAssetRole(ticker, etfMap = {}) {
  const tk = String(ticker || "").toUpperCase();
  if (etfMap[tk] && etfMap[tk].asset_role) return etfMap[tk].asset_role;
  if (["SCHD", "VIG", "DGRO", "VYM", "JEPI", "JEPQ", "HDV", "SPYD", "O"].includes(tk)) return "dividend";
  if (["TLT", "SGOV", "BIL", "SHV", "GLD", "IAU", "BND", "AGG", "IEF"].includes(tk)) return "defensive";
  return "growth";
}

/**
 * Compute no-sell cashflow rebalancing plan: given current KRW balances in
 * { growth, dividend, defensive }, target percentages, and new deposit KRW,
 * return how much of the new deposit to direct into each bucket to minimize drift.
 */
export function computeCashflowRebalance(currentKrw, targetPct, addKrw) {
  const roles = ["growth", "dividend", "defensive"];
  const curTotal = roles.reduce((a, r) => a + Math.max(0, currentKrw[r] || 0), 0);
  const pctSum = Math.max(1, roles.reduce((a, r) => a + Math.max(0, targetPct[r] || 0), 0));
  const normPct = Object.fromEntries(roles.map((r) => [r, Math.max(0, targetPct[r] || 0) / pctSum]));

  const futureTotal = curTotal + Math.max(0, addKrw || 0);
  const deficits = {};
  let deficitSum = 0;
  roles.forEach((r) => {
    const targetAmt = futureTotal * normPct[r];
    const gap = Math.max(0, targetAmt - (currentKrw[r] || 0));
    deficits[r] = gap;
    deficitSum += gap;
  });

  const buyByRole = {};
  roles.forEach((r) => {
    if (addKrw <= 0) {
      buyByRole[r] = 0;
    } else if (deficitSum > 0) {
      buyByRole[r] = Math.round((deficits[r] / deficitSum) * addKrw);
    } else {
      buyByRole[r] = Math.round(normPct[r] * addKrw);
    }
  });

  const curPct = Object.fromEntries(
    roles.map((r) => [r, curTotal > 0 ? ((currentKrw[r] || 0) / curTotal) * 100 : 0])
  );
  const afterPct = Object.fromEntries(
    roles.map((r) => [r, futureTotal > 0 ? (((currentKrw[r] || 0) + buyByRole[r]) / futureTotal) * 100 : 0])
  );
  const driftPct = Object.fromEntries(roles.map((r) => [r, curPct[r] - normPct[r] * 100]));

  return {
    curTotal,
    futureTotal,
    curPct,
    targetPctNorm: Object.fromEntries(roles.map((r) => [r, normPct[r] * 100])),
    driftPct,
    buyByRole,
    afterPct,
  };
}
