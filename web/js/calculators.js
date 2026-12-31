/* Actionable Trading, Tax, Account Optimization, Dividend/FIRE & Shareable Report Engines
 * - Spiderweb 3-Tier Limit Order Grid Generator
 * - Average-Down / Average-Up Target Cost Calculator
 * - Tax-Loss Harvesting + 250만원 Exemption Netting Optimizer
 * - Korean Account Location Coach (General vs ISA vs Pension/IRP)
 * - Pension/IRP Tax Credit (900만원) & ISA Limit (2,000만원) Tracker
 * - Area 5 Full Dividend & FIRE Glidepath Suite (YoC, Milestones, Gap Filler, Snowball Shares, FIRE)
 * - High-DPI Shareable Monthly Portfolio Report Card PNG Exporter
 */

import { fmtKrw, fmtKrwCompact, fmtUsd } from "./state.js";

/**
 * 1. Spiderweb (Grid) 3-Tier Limit Order Generator (Whole Shares Only — 1주 단위 정수 배분)
 * Splits integer target shares into staggered limit prices below current price.
 */
export function buildSpiderwebOrders(orders, mode = "standard", fx = 1350) {
  const presets = {
    tight: { drops: [0.004, 0.015, 0.030], weights: [0.40, 0.35, 0.25], label: "적극 체결 (-0.4% / -1.5% / -3.0%)" },
    standard: { drops: [0.012, 0.028, 0.048], weights: [0.35, 0.35, 0.30], label: "표준 그물망 (-1.2% / -2.8% / -4.8%)" },
    deep: { drops: [0.020, 0.045, 0.075], weights: [0.30, 0.35, 0.35], label: "변동성 저점매수 (-2.0% / -4.5% / -7.5%)" },
  };
  const cfg = presets[mode] || presets.standard;

  const splitWholeShares = (totalQty, weights) => {
    const q = Math.max(0, Math.floor(Number(totalQty) || 0));
    if (q <= 0) return [0, 0, 0];
    if (q === 1) return [1, 0, 0];
    if (q === 2) return [1, 1, 0];
    const counts = weights.map((w) => Math.max(1, Math.floor(q * w)));
    let sum = counts.reduce((a, b) => a + b, 0);
    while (sum > q) {
      const idx = counts.lastIndexOf(Math.max(...counts));
      counts[idx]--;
      sum--;
    }
    let cursor = 0;
    while (sum < q) {
      counts[cursor % 3]++;
      sum++;
      cursor++;
    }
    return counts;
  };

  const plans = (orders || [])
    .filter((o) => Math.floor(o.shares || 0) >= 1 && o.price > 0)
    .map((o) => {
      const isKr = !!o.isKr;
      const totalShares = Math.floor(o.shares);
      const tierQtys = splitWholeShares(totalShares, cfg.weights);

      const tiers = cfg.drops
        .map((drop, idx) => {
          const qty = tierQtys[idx];
          if (qty <= 0) return null;
          const limitPrice = isKr
            ? Math.round((o.price * (1 - drop)) / 10) * 10
            : Number((o.price * (1 - drop)).toFixed(2));
          const limitKrw = isKr ? limitPrice : Math.round(limitPrice * fx);
          const allocKrw = Math.round(limitKrw * qty);
          return {
            tier: idx + 1,
            dropPct: Number((-drop * 100).toFixed(1)),
            weightPct: Math.round((qty / totalShares) * 100),
            limitPrice,
            limitUsd: isKr ? limitPrice / fx : limitPrice,
            limitKrw,
            allocKrw,
            qty,
          };
        })
        .filter(Boolean);

      const totalFillCost = tiers.reduce((a, t) => a + t.limitPrice * t.qty, 0);
      const avgFillPrice = totalShares > 0 ? totalFillCost / totalShares : o.price;
      return {
        ticker: o.ticker,
        displayTitle: o.displayTitle || o.ticker,
        isKr,
        totalShares,
        curPrice: o.price,
        curPriceUsd: isKr ? o.price / fx : o.price,
        totalKrw: tiers.reduce((a, t) => a + t.allocKrw, 0),
        avgFillPrice: isKr ? Math.round(avgFillPrice) : Number(avgFillPrice.toFixed(2)),
        discountPct: Number((((avgFillPrice - o.price) / o.price) * 100).toFixed(2)),
        tiers,
      };
    });

  return { modeLabel: cfg.label, plans };
}

/**
 * 2. Average-Down / Average-Up (물타기 · 불타기) Target Cost Simulator
 */
export function computeAvgCostSimulation({ curQty, curAvg, curMarketPrice, addQty, addPrice }) {
  const q0 = Math.max(0, Number(curQty) || 0);
  const p0 = Math.max(0, Number(curAvg) || 0);
  const mkt = Math.max(0, Number(curMarketPrice) || 0);
  const qAdd = Math.max(0, Number(addQty) || 0);
  const pAdd = Math.max(0, Number(addPrice) || mkt);

  const totalQty = q0 + qAdd;
  const prevCost = q0 * p0;
  const addCost = qAdd * pAdd;
  const totalCost = prevCost + addCost;
  const newAvg = totalQty > 0 ? totalCost / totalQty : 0;

  const prevPnlPct = p0 > 0 && mkt > 0 ? ((mkt - p0) / p0) * 100 : 0;
  const newPnlPct = newAvg > 0 && pAdd > 0 ? ((pAdd - newAvg) / newAvg) * 100 : 0;
  const avgShiftPct = p0 > 0 && newAvg > 0 ? ((newAvg - p0) / p0) * 100 : 0;
  const neededToBreakEvenPct = pAdd > 0 && newAvg > pAdd ? ((newAvg - pAdd) / pAdd) * 100 : 0;

  return {
    totalQty: Number(totalQty.toFixed(4)),
    addCost,
    totalCost,
    newAvg,
    prevPnlPct: Number(prevPnlPct.toFixed(2)),
    newPnlPct: Number(newPnlPct.toFixed(2)),
    avgShiftPct: Number(avgShiftPct.toFixed(2)),
    neededToBreakEvenPct: Number(neededToBreakEvenPct.toFixed(2)),
  };
}

/**
 * 3. Tax-Loss Harvesting + 250만원 Overseas CGT Netting Simulator
 * Combines unrealized losses with the 2,500,000 KRW basic deduction to maximize tax-free cost-basis reset.
 */
export function computeTaxLossHarvesting(stockItems, realizedYtdKrw = 0, fx = 1350) {
  const BASIC_DEDUCTION = 2500000;
  const TAX_RATE = 0.22;

  const usGeneral = (stockItems || []).filter((it) => !it.isKr && it.account === "general" && it.hasCost);
  const winners = [];
  const losers = [];

  usGeneral.forEach((it) => {
    const gainKrw = Math.round(it.valKrw - it.costKrw);
    const gainPerShareKrw = it.qty > 0 ? gainKrw / it.qty : 0;
    if (gainKrw > 5000) winners.push({ ...it, gainKrw, gainPerShareKrw });
    else if (gainKrw < -5000) losers.push({ ...it, lossKrw: Math.abs(gainKrw), lossPerShareKrw: Math.abs(gainPerShareKrw) });
  });

  winners.sort((a, b) => b.gainKrw - a.gainKrw);
  losers.sort((a, b) => b.lossKrw - a.lossKrw);

  const totalUnrealizedGainKrw = winners.reduce((a, x) => a + x.gainKrw, 0);
  const totalUnrealizedLossKrw = losers.reduce((a, x) => a + x.lossKrw, 0);

  // Remaining tax-free room after YTD realized gains/losses + harvesting all available unrealized losses
  const baseRoomLeft = BASIC_DEDUCTION - realizedYtdKrw;
  const expandedTaxFreeGainRoom = Math.max(0, baseRoomLeft + totalUnrealizedLossKrw);

  // Tax currently owed on YTD realized gains BEFORE loss harvesting
  const currentTaxOwed = Math.round(Math.max(0, realizedYtdKrw - BASIC_DEDUCTION) * TAX_RATE);
  const afterLossNetRealized = realizedYtdKrw - totalUnrealizedLossKrw;
  const afterHarvestTaxOwed = Math.round(Math.max(0, afterLossNetRealized - BASIC_DEDUCTION) * TAX_RATE);
  const directYtdTaxReduction = currentTaxOwed - afterHarvestTaxOwed;

  const actionableGainHarvest = Math.min(totalUnrealizedGainKrw, expandedTaxFreeGainRoom);
  const futureTaxShieldSaved = Math.round(actionableGainHarvest * TAX_RATE);

  // Build concrete sell-and-rebuy action list
  const actions = [];
  if (losers.length > 0 && (realizedYtdKrw > BASIC_DEDUCTION || totalUnrealizedGainKrw > Math.max(0, baseRoomLeft))) {
    const needLoss = Math.min(
      totalUnrealizedLossKrw,
      Math.max(0, realizedYtdKrw - BASIC_DEDUCTION) + Math.max(0, totalUnrealizedGainKrw - Math.max(0, baseRoomLeft))
    );
    let remLoss = needLoss;
    losers.forEach((l) => {
      if (remLoss <= 10000 || l.lossPerShareKrw <= 0) return;
      const sellQty = Math.min(l.qty, Math.ceil(remLoss / l.lossPerShareKrw));
      const harvestedLoss = Math.round(sellQty * l.lossPerShareKrw);
      remLoss -= harvestedLoss;
      actions.push({
        type: "LOSS_OFFSET",
        ticker: l.ticker,
        qty: sellQty,
        amountKrw: -harvestedLoss,
        desc: `${l.ticker} ${sellQty.toLocaleString()}주 손절 후 재매수 → 손실 -${fmtKrw(harvestedLoss)} 확정 (비과세 익절 한도 확대)`,
      });
    });
  }

  let remGainRoom = expandedTaxFreeGainRoom;
  winners.forEach((w) => {
    if (remGainRoom <= 10000 || w.gainPerShareKrw <= 0) return;
    const sellQty = Math.min(w.qty, Math.floor(remGainRoom / w.gainPerShareKrw));
    if (sellQty <= 0) return;
    const harvestedGain = Math.round(sellQty * w.gainPerShareKrw);
    remGainRoom -= harvestedGain;
    actions.push({
      type: "GAIN_RESET",
      ticker: w.ticker,
      qty: sellQty,
      amountKrw: harvestedGain,
      desc: `${w.ticker} ${sellQty.toLocaleString()}주 익절 후 즉시 재매수 → +${fmtKrw(harvestedGain)} 비과세 평단 상향`,
    });
  });

  return {
    hasData: usGeneral.length > 0,
    realizedYtdKrw,
    totalUnrealizedGainKrw,
    totalUnrealizedLossKrw,
    baseRoomLeft,
    expandedTaxFreeGainRoom,
    actionableGainHarvest,
    totalTaxBenefitKrw: directYtdTaxReduction + futureTaxShieldSaved,
    currentTaxOwed,
    afterHarvestTaxOwed,
    actions,
  };
}

/**
 * 4. Korean Account Location Optimizer (일반계좌 vs ISA vs 연금저축·IRP)
 */
export function computeAccountLocationCoach(stockItems, fx = 1350) {
  const tips = [];
  let estAnnualTaxSaveKrw = 0;

  (stockItems || []).forEach((it) => {
    // Case 1: Korean-listed US/overseas ETF held in General account -> Huge tax trap in Korea! (15.4% dividend income tax on capital gains, no 250만원 deduction)
    const isKrOverseasEtf = it.isKr && it.isEtf && !["0167A0"].includes(it.ticker);
    if (isKrOverseasEtf && it.account === "general") {
      const assumedReturnTax = Math.round(it.valKrw * 0.08 * 0.154);
      estAnnualTaxSaveKrw += assumedReturnTax;
      tips.push({
        severity: "high",
        ticker: it.displayTitle,
        curAcct: "일반계좌",
        recAcct: "ISA · 연금저축",
        saveKrw: assumedReturnTax,
        reason: "국내상장 해외ETF를 일반계좌에서 매도하면 매매차익 전체에 15.4% 배당소득세가 부과되고 250만 원 공제도 못 받습니다. ISA/연금 이동 필수!",
      });
      return;
    }

    // Case 2: High-dividend US ETF (SCHD, JEPI, JEPQ, VYM, VIG) in General account
    const yieldPct = it.valKrw > 0 ? (((it.annualDivUsdGross || 0) * fx) / it.valKrw) * 100 : 0;
    if (!it.isKr && it.account === "general" && yieldPct >= 2.8) {
      const divTaxPaid = Math.round((it.annualDivUsdGross || 0) * fx * 0.15);
      // ISA / Pension tax deferral + low 3.3~5.5% pension tax saves ~10%p of gross dividend + avoids 2,000만원 threshold
      const saveEst = Math.round((it.annualDivUsdGross || 0) * fx * 0.099);
      estAnnualTaxSaveKrw += saveEst;
      tips.push({
        severity: "medium",
        ticker: it.ticker,
        curAcct: "일반계좌",
        recAcct: "연금·ISA (국내상장 대체)",
        saveKrw: saveEst,
        reason: `고배당(${yieldPct.toFixed(1)}%) 종목입니다. 신규 적립분은 연금/ISA에서 'TIGER 미국배당다우존스·커버드콜'로 모으면 배당세 과세이연 및 종과세·건보료 한도 방어가 가능합니다.`,
      });
      return;
    }
  });

  if (!tips.length && (stockItems || []).length > 0) {
    tips.push({
      severity: "good",
      ticker: "최적 배치 완료",
      curAcct: "-",
      recAcct: "유지",
      saveKrw: 0,
      reason: "미국 직투 성장주는 일반계좌(연 250만 비과세), 국내상장 해외ETF와 배당자산은 ISA·연금에 세법상 이상적으로 배치되어 있습니다.",
    });
  }

  return { tips, estAnnualTaxSaveKrw };
}

/**
 * 5. Pension (600만) + IRP (합산 900만) Tax Credit & ISA (연 2,000만) Limit Tracker
 */
export function computePensionIsaBenefit({ pensionManwon = 0, irpManwon = 0, isaManwon = 0, highIncome = false }) {
  const pensionKrw = Math.max(0, Number(pensionManwon) || 0) * 10000;
  const irpKrw = Math.max(0, Number(irpManwon) || 0) * 10000;
  const isaKrw = Math.max(0, Number(isaManwon) || 0) * 10000;

  const eligiblePension = Math.min(6000000, pensionKrw);
  const eligibleTotal = Math.min(9000000, eligiblePension + irpKrw);
  const creditRate = highIncome ? 0.132 : 0.165;
  const refundKrw = Math.round(eligibleTotal * creditRate);
  const maxRefundKrw = Math.round(9000000 * creditRate);
  const remainCreditRoomKrw = Math.max(0, 9000000 - eligibleTotal);
  const isaRemainKrw = Math.max(0, 20000000 - isaKrw);

  return {
    eligibleTotal,
    creditRatePct: highIncome ? 13.2 : 16.5,
    refundKrw,
    maxRefundKrw,
    remainCreditRoomKrw,
    pensionPct: Math.min(100, (eligibleTotal / 9000000) * 100),
    isaKrw,
    isaRemainKrw,
    isaPct: Math.min(100, (isaKrw / 20000000) * 100),
  };
}

/**
 * 6. Area 5 Full Dividend Suite:
 *    - YoC (Yield on Cost) per holding
 *    - Snowball Free Shares (DRIP shares earned by dividends)
 *    - Living-Expense Replacement Milestones
 *    - Monthly Dividend Gap Filler
 *    - Growth -> Dividend FIRE Glidepath Simulator
 */
export function computeDividendSuite(allItems, monthlyKrwArray, state) {
  const fx = Number(state.fxRate) || 1350;
  const totalAnnNetKrw = (monthlyKrwArray || []).reduce((a, v) => a + v, 0);
  const avgMonthlyNetKrw = totalAnnNetKrw / 12;

  // 6-A: Per-holding YoC & Snowball DRIP shares estimate
  const yocList = (allItems || [])
    .filter((it) => (it.annualDivUsdNet || 0) > 0 && it.valKrw > 0)
    .map((it) => {
      const annNetKrw = it.annualDivUsdNet * fx;
      const curYieldNetPct = (annNetKrw / it.valKrw) * 100;
      const costBase = it.hasCost && it.costKrw > 0 ? it.costKrw : it.valKrw;
      const yocNetPct = (annNetKrw / costBase) * 100;
      const pxKrw = it.priceKrw || (it.price || 1) * fx;
      const annualFreeShares = pxKrw > 0 ? annNetKrw / pxKrw : 0;
      return {
        title: it.displayTitle || it.ticker,
        curYieldNetPct: Number(curYieldNetPct.toFixed(2)),
        yocNetPct: Number(yocNetPct.toFixed(2)),
        annNetKrw: Math.round(annNetKrw),
        annualFreeShares: Number(annualFreeShares.toFixed(2)),
      };
    })
    .sort((a, b) => b.annNetKrw - a.annNetKrw);

  const totalAnnualFreeSchdEquiv =
    (state.payload?.schd?.price || 28) * fx > 0
      ? totalAnnNetKrw / ((state.payload?.schd?.price || 28) * fx)
      : 0;

  // 6-B: Living-Expense Milestones
  const tiers = [
    { step: 1, title: "OTT · 커피 구독 자유", target: 30000 },
    { step: 2, title: "통신비 · 교통비 해결", target: 100000 },
    { step: 3, title: "아파트 관리비 · 공과금 해결", target: 300000 },
    { step: 4, title: "건강보험 · 기본 식비 해결", target: 700000 },
    { step: 5, title: "국민연금급 제2 월급 완성", target: 1500000 },
    { step: 6, title: "배당 경제적 자유 (FIRE)", target: 3000000 },
  ];
  const milestones = tiers.map((t) => ({
    ...t,
    cleared: avgMonthlyNetKrw >= t.target,
    pct: Math.min(100, Number(((avgMonthlyNetKrw / t.target) * 100).toFixed(1))),
  }));
  const nextMilestone = milestones.find((m) => !m.cleared) || milestones[milestones.length - 1];

  // 6-C: Monthly Dividend Gap Filler
  const weakMonths = [];
  (monthlyKrwArray || []).forEach((amt, idx) => {
    if (amt < Math.max(10000, avgMonthlyNetKrw * 0.55)) weakMonths.push(idx + 1);
  });

  let gapRecommendation = "12개월 모두 고른 현금흐름이 구축되어 있습니다.";
  if (totalAnnNetKrw <= 0) {
    gapRecommendation = "배당 종목(SCHD, 타미당, JEPQ 등)을 보유 자산에 등록하면 빈 달 보완 조합을 추천합니다.";
  } else if (weakMonths.length > 0) {
    const hasJanAprJulOct = weakMonths.some((m) => [1, 4, 7, 10].includes(m));
    const hasFebMayAugNov = weakMonths.some((m) => [2, 5, 8, 11].includes(m));
    const suggestions = [];
    if (hasJanAprJulOct) suggestions.push("1·4·7·10월 분기배당(TIGER 미국S&P500) 또는 월배당(타미당 458730 · JEPQ)");
    if (hasFebMayAugNov) suggestions.push("2·5·8·11월 배당주(AAPL · COST) 또는 월배당 ETF(JEPI · JEPQ · 타미당)");
    if (!suggestions.length) suggestions.push("월배당 ETF(458730 타미당 · JEPQ · JEPI)");
    gapRecommendation = `비어 있는 ${weakMonths.join("·")}월 보완 추천: ${suggestions.join(" + ")}`;
  }

  return {
    totalAnnNetKrw: Math.round(totalAnnNetKrw),
    avgMonthlyNetKrw: Math.round(avgMonthlyNetKrw),
    yocList,
    totalAnnualFreeSchdEquiv: Number(totalAnnualFreeSchdEquiv.toFixed(1)),
    milestones,
    nextMilestone,
    weakMonths,
    gapRecommendation,
  };
}

/**
 * 7. Growth -> Dividend Retirement Transition (FIRE Glidepath) Simulator
 */
export function computeFireGlidepath({
  currentCapitalKrw,
  monthlySaveManwon = 150,
  growthCagrPct = 11,
  retireDivYieldNetPct = 4.2,
  targetMonthlyIncomeManwon = 250,
}) {
  const startCap = Math.max(0, Number(currentCapitalKrw) || 0);
  const monthlyAdd = Math.max(0, Number(monthlySaveManwon) || 0) * 10000;
  const gRateM = Math.pow(1 + Math.max(0, Number(growthCagrPct) || 0) / 100, 1 / 12) - 1;
  const netYield = Math.max(0.5, Number(retireDivYieldNetPct) || 4.0) / 100;
  const targetMonthlyKrw = Math.max(10, Number(targetMonthlyIncomeManwon) || 250) * 10000;
  const requiredNestEggKrw = (targetMonthlyKrw * 12) / netYield;

  let cap = startCap;
  let reachedMonth = cap >= requiredNestEggKrw ? 0 : null;
  const yearlyRows = [];

  for (let m = 1; m <= 360; m++) {
    cap = cap * (1 + gRateM) + monthlyAdd;
    if (reachedMonth === null && cap >= requiredNestEggKrw) {
      reachedMonth = m;
    }
    if ([12, 36, 60, 120, 180, 240].includes(m)) {
      const yr = m / 12;
      const monthlyIfSwitched = (cap * netYield) / 12;
      yearlyRows.push({
        year: yr,
        capitalKrw: Math.round(cap),
        monthlyIfSwitchedKrw: Math.round(monthlyIfSwitched),
        achievedPct: Math.min(100, Number(((cap / requiredNestEggKrw) * 100).toFixed(1))),
      });
    }
  }

  const now = new Date();
  let reachLabel = "30년 이상 소요 (적립액·배당률 조정 권장)";
  if (reachedMonth === 0) {
    reachLabel = "현재 즉시 은퇴 전환 달성 가능!";
  } else if (reachedMonth !== null) {
    const yrs = Math.floor(reachedMonth / 12);
    const mos = reachedMonth % 12;
    const targetDate = new Date(now.getFullYear(), now.getMonth() + reachedMonth, 1);
    const ymStr = `${targetDate.getFullYear()}년 ${targetDate.getMonth() + 1}월`;
    reachLabel = `약 ${yrs > 0 ? yrs + "년 " : ""}${mos > 0 ? mos + "개월 " : ""}후 (${ymStr}) 달성`;
  }

  return {
    requiredNestEggKrw: Math.round(requiredNestEggKrw),
    targetMonthlyKrw,
    reachedMonth,
    reachLabel,
    yearlyRows,
  };
}

/**
 * 8. High-DPI Shareable Monthly Portfolio Report Card PNG Exporter (Pure HTML5 Canvas)
 */
export async function exportMonthlyReportCardPng({
  totalValKrw,
  lifetimeReturnKrw,
  lifetimeReturnPct,
  xirrPct,
  alphaVsVooPct,
  monthlyDivKrw,
  xrayScore,
  xrayGrade,
  topHoldings = [],
  zenMode = false,
  darkMode = false,
}) {
  const W = 900;
  const H = 1120;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  const bg = darkMode ? "#0f141c" : "#f2f4f7";
  const cardBg = darkMode ? "#171e29" : "#ffffff";
  const softBg = darkMode ? "#202938" : "#f7f8fa";
  const txtStrong = darkMode ? "#f3f4f6" : "#191f28";
  const txtMuted = darkMode ? "#9ca3af" : "#6b7684";
  const borderCol = darkMode ? "#2d3748" : "#e5e8eb";
  const green = darkMode ? "#34d399" : "#047857";
  const red = darkMode ? "#f87171" : "#b91c1c";
  const blue = darkMode ? "#60a5fa" : "#2563eb";

  const roundRect = (x, y, w, h, r, fill, stroke) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
  };

  const font = (weight, size) => `${weight} ${size}px Pretendard, -apple-system, BlinkMacSystemFont, "Malgun Gothic", sans-serif`;
  const mask = (str) => (zenMode ? "₩ ••••••••" : str);

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Outer report card
  roundRect(44, 44, W - 88, H - 88, 34, cardBg, borderCol);

  // Header
  const now = new Date();
  const ymTitle = `${now.getFullYear()}년 ${now.getMonth() + 1}월 포트폴리오 리포트`;
  ctx.fillStyle = blue;
  ctx.font = font(800, 22);
  ctx.fillText("N100 TERMINAL · MONTHLY WEALTH REPORT", 92, 112);

  ctx.fillStyle = txtStrong;
  ctx.font = font(800, 40);
  ctx.fillText(ymTitle, 92, 164);

  ctx.fillStyle = txtMuted;
  ctx.font = font(500, 20);
  ctx.fillText(`기준일: ${now.toISOString().slice(0, 10)} · 건강검진 ${xrayScore}점 (${xrayGrade})`, 92, 200);

  // Hero Box
  roundRect(88, 236, W - 176, 196, 24, softBg, null);
  ctx.fillStyle = txtMuted;
  ctx.font = font(600, 22);
  ctx.fillText("총 보유 평가자산", 122, 284);

  ctx.fillStyle = txtStrong;
  ctx.font = font(800, 56);
  ctx.fillText(mask(fmtKrw(totalValKrw)), 122, 352);

  const isPos = lifetimeReturnPct >= 0;
  ctx.fillStyle = isPos ? green : red;
  ctx.font = font(700, 25);
  const retSign = isPos ? "+" : "";
  const retAmtTxt = zenMode ? "" : `${retSign}${fmtKrw(lifetimeReturnKrw)} · `;
  ctx.fillText(`평생 누적 수익 ${retAmtTxt}${retSign}${lifetimeReturnPct.toFixed(2)}%`, 122, 400);

  // 4 Metric Grid
  const boxes = [
    { lbl: "연환산 수익률 (XIRR)", val: `${xirrPct >= 0 ? "+" : ""}${Number(xirrPct || 0).toFixed(2)}%`, col: xirrPct >= 0 ? green : red },
    { lbl: "S&P500(VOO) 대비 성과", val: alphaVsVooPct !== null ? `${alphaVsVooPct >= 0 ? "+" : ""}${alphaVsVooPct}%p` : "집계중", col: (alphaVsVooPct || 0) >= 0 ? blue : red },
    { lbl: "월 평균 세후 배당금", val: zenMode ? "₩ ••••••" : fmtKrw(monthlyDivKrw), col: green },
    { lbl: "포트폴리오 X-Ray 점수", val: `${xrayScore} / 100점`, col: txtStrong },
  ];
  boxes.forEach((b, idx) => {
    const colIdx = idx % 2;
    const rowIdx = Math.floor(idx / 2);
    const bx = 88 + colIdx * 372;
    const by = 456 + rowIdx * 138;
    roundRect(bx, by, 352, 120, 20, softBg, null);
    ctx.fillStyle = txtMuted;
    ctx.font = font(600, 20);
    ctx.fillText(b.lbl, bx + 28, by + 44);
    ctx.fillStyle = b.col;
    ctx.font = font(800, 32);
    ctx.fillText(b.val, bx + 28, by + 90);
  });

  // Top Holdings Section
  ctx.fillStyle = txtStrong;
  ctx.font = font(800, 26);
  ctx.fillText("핵심 보유 자산 비중 (TOP 5)", 92, 776);

  const palette = ["#2563eb", "#059669", "#7c3aed", "#d97706", "#0891b2"];
  const list = topHoldings.slice(0, 5);
  if (!list.length) {
    ctx.fillStyle = txtMuted;
    ctx.font = font(500, 22);
    ctx.fillText("등록된 보유 자산이 없습니다.", 92, 828);
  } else {
    list.forEach((h, i) => {
      const ry = 804 + i * 48;
      ctx.fillStyle = txtStrong;
      ctx.font = font(700, 21);
      ctx.fillText(h.label.slice(0, 16), 92, ry + 20);

      // Bar track
      roundRect(350, ry + 4, 340, 18, 9, softBg, null);
      const fillW = Math.max(14, Math.min(340, (h.pct / 100) * 340));
      roundRect(350, ry + 4, fillW, 18, 9, palette[i % palette.length], null);

      ctx.fillStyle = txtStrong;
      ctx.font = font(700, 21);
      ctx.textAlign = "right";
      ctx.fillText(`${h.pct.toFixed(1)}%`, W - 92, ry + 20);
      ctx.textAlign = "left";
    });
  }

  ctx.fillStyle = txtMuted;
  ctx.font = font(500, 18);
  ctx.fillText("Generated locally on device · Server Cost $0 · N100 Terminal", 92, H - 76);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) return resolve(false);
      const fileName = `n100-report-${now.toISOString().slice(0, 7)}.png`;
      if (navigator.canShare && typeof File !== "undefined") {
        const file = new File([blob], fileName, { type: "image/png" });
        if (navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: ymTitle }).then(() => resolve(true)).catch(() => {
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = fileName;
            a.click();
            resolve(true);
          });
          return;
        }
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      a.click();
      resolve(true);
    }, "image/png");
  });
}
