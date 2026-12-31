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

export function getUnifiedTrackableMap(evaluatedStocks, evaluatedEtfs, evaluatedKr = []) {
  const map = {};
  (evaluatedStocks || []).forEach((s) => {
    map[s.ticker] = s;
  });
  (evaluatedEtfs || []).forEach((e) => {
    map[e.ticker] = e;
  });
  (evaluatedKr || []).forEach((k) => {
    map[k.ticker] = {
      ...k,
      isKr: true,
      price: k.price_krw,
    };
  });
  return map;
}

/**
 * Compute periodic DCA allocation in WHOLE SHARES (1주 단위 정수 매수) across user-selected
 * US stocks, US ETFs, and Korean ISA/Pension ETFs/stocks.
 * remainderMode:
 *   - "reserve": leftover < 1 share stays in cash reserve (공포 총알 이월)
 *   - "fill": greedily buys additional whole shares of the cheapest buy-eligible selected ticker(s)
 */
export function computeAllocationKrw(
  selectedItems,
  budgetKrw,
  reserveKrw,
  targetWeights = {},
  useCustomWeights = false,
  remainderMode = "reserve"
) {
  if (!selectedItems.length || budgetKrw <= 0) {
    return { totalBuyKrw: 0, deltaKrw: budgetKrw, endReserveKrw: reserveKrw + budgetKrw, leftoverBudgetKrw: budgetKrw, orders: [] };
  }
  const fx = getFx();

  let normW = {};
  if (useCustomWeights) {
    const raw = {};
    let sum = 0;
    selectedItems.forEach((item) => {
      const w = Math.max(0, Number(targetWeights[item.ticker] ?? 0));
      raw[item.ticker] = w;
      sum += w;
    });
    if (sum > 0) {
      selectedItems.forEach((item) => {
        normW[item.ticker] = raw[item.ticker] / sum;
      });
    } else {
      selectedItems.forEach((item) => {
        normW[item.ticker] = 1 / selectedItems.length;
      });
    }
  } else {
    selectedItems.forEach((item) => {
      normW[item.ticker] = 1 / selectedItems.length;
    });
  }

  const baseByTicker = {};
  let totalDesiredKrw = 0;
  selectedItems.forEach((item) => {
    const base = budgetKrw * normW[item.ticker];
    baseByTicker[item.ticker] = base;
    totalDesiredKrw += base * item.liveMult;
  });

  const maxAvailKrw = budgetKrw + Math.max(0, reserveKrw);
  const scale = totalDesiredKrw > maxAvailKrw && totalDesiredKrw > 0 ? maxAvailKrw / totalDesiredKrw : 1.0;

  // Step 1: Whole-share floor allocation per selected ticker
  const orders = selectedItems.map((item) => {
    const weightPct = Math.round(normW[item.ticker] * 1000) / 10;
    const targetKrw = Math.round(baseByTicker[item.ticker] * item.liveMult * scale);
    const isKr = !!item.isKr;
    const sharePriceKrw = isKr ? Number(item.price_krw || item.price || 0) : Number(item.price || 0) * fx;
    const shares = sharePriceKrw > 0 && item.liveMult > 0 ? Math.floor(targetKrw / sharePriceKrw) : 0;
    const amountKrw = Math.round(shares * sharePriceKrw);
    return {
      ticker: item.ticker,
      displayTitle: isKr ? item.name : item.ticker,
      name: item.name,
      isEtf: !!item.isEtf,
      isKr,
      price: isKr ? sharePriceKrw : Number(item.price || 0),
      priceKrw: Math.round(sharePriceKrw),
      mult: item.liveMult,
      emoji: item.liveEmoji,
      short: item.liveShort,
      badgeCls: item.liveBadgeCls,
      weightPct,
      targetKrw,
      shares,
      extraFillShares: 0,
      amountKrw,
      amountUsd: amountKrw / fx,
    };
  });

  // Step 2: Optional "fill" mode — use unspent budget/cap to buy extra whole shares of cheapest eligible ticker(s)
  let spendCapKrw = Math.min(maxAvailKrw, Math.round(totalDesiredKrw));
  let spentKrw = orders.reduce((a, o) => a + o.amountKrw, 0);
  if (remainderMode === "fill" && spendCapKrw > spentKrw) {
    let rem = spendCapKrw - spentKrw;
    const eligible = orders
      .filter((o) => o.mult > 0 && o.priceKrw > 0)
      .sort((a, b) => a.priceKrw - b.priceKrw || b.mult - a.mult);
    let safety = 0;
    while (eligible.length && safety < 200) {
      safety++;
      const pick = eligible.find((o) => o.priceKrw <= rem);
      if (!pick) break;
      pick.shares += 1;
      pick.extraFillShares += 1;
      pick.amountKrw = Math.round(pick.shares * pick.priceKrw);
      pick.amountUsd = pick.amountKrw / fx;
      rem -= pick.priceKrw;
      spentKrw += pick.priceKrw;
    }
  }

  const totalBuyKrw = orders.reduce((a, o) => a + o.amountKrw, 0);
  const deltaKrw = budgetKrw - totalBuyKrw;
  const endReserveKrw = Math.max(0, reserveKrw + deltaKrw);
  const leftoverBudgetKrw = Math.max(0, Math.round(totalDesiredKrw) - totalBuyKrw);
  return { totalBuyKrw, deltaKrw, endReserveKrw, leftoverBudgetKrw, orders };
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
