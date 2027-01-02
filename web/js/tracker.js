/* Automatic Monthly Asset Snapshot Recorder, Plan vs Actual Comparator & Touch/Drag Monthly Scrub HUD */

import { state, saveLocalState, isDarkActive, fmtKrw, fmtKrwCompact } from "./state.js";
import { fetchTickerChartData } from "./chart.js";

// Proxy mapping for newly listed (< 4.5Y) ETFs -> underlying 5Y+ index/flagship ETFs
const PROXY_5Y_MAP = {
  "458730": { proxy: "SCHD", label: "SCHD 5년 지수 대체" },
  "446720": { proxy: "SCHD", label: "SCHD 5년 지수 대체" },
  "360750": { proxy: "VOO", label: "S&P500(VOO) 5년 대체" },
  "379800": { proxy: "VOO", label: "S&P500(VOO) 5년 대체" },
  "133690": { proxy: "QQQ", label: "나스닥100(QQQ) 5년 대체" },
  "379810": { proxy: "QQQ", label: "나스닥100(QQQ) 5년 대체" },
  "465580": { proxy: "XLK", label: "빅테크(XLK) 5년 대체" },
  "441680": { proxy: "QQQ", label: "나스닥 커버드콜 보수 추정", capCagr: 9.5 },
  "0167A0": { proxy: "005930", proxy2: "000660", label: "삼전·하이닉스 5년 평균 대체" },
  "0051G0": { proxy: "QQQ", label: "신규 테마 → QQQ 5년 대체" },
  JEPQ: { proxy: "QQQ", label: "상장 5년 미만 → 나스닥 인컴 추정", capCagr: 9.5 },
  JEPI: { proxy: "VOO", label: "S&P 인컴 보수 추정", capCagr: 7.5 },
};

// Net annual dividend yield add-on (since raw price charts exclude reinvested cash dividends)
const EST_NET_DIV_CAGR = {
  SCHD: 3.0,
  "458730": 3.0,
  "446720": 3.0,
  VYM: 2.5,
  VIG: 1.5,
  DGRO: 2.0,
  JEPI: 6.5,
  JEPQ: 8.0,
  "441680": 8.0,
  VOO: 1.1,
  SPY: 1.1,
  "360750": 1.1,
  "379800": 1.1,
  QQQ: 0.5,
  QQQM: 0.5,
  SGOV: 4.0,
  TLT: 3.2,
};

async function computeSingleTicker5yCagr(ticker) {
  const calcRawPriceCagr = async (tk) => {
    const bundle = await fetchTickerChartData(tk);
    const d = bundle?.d || [];
    if (d.length < 200) return null;
    const first = d[0];
    const last = d[d.length - 1];
    const yrs = (Date.parse(last.t) - Date.parse(first.t)) / (365.25 * 86400000);
    if (yrs < 3.8 || first.c <= 0 || last.c <= 0) return null;
    return (Math.pow(last.c / first.c, 1 / yrs) - 1) * 100;
  };

  let priceCagr = null;
  let note = "실제 5년 데이터";
  try {
    priceCagr = await calcRawPriceCagr(ticker);
  } catch (_) {}

  const proxyInfo = PROXY_5Y_MAP[ticker];
  if (priceCagr === null && proxyInfo) {
    try {
      const c1 = await calcRawPriceCagr(proxyInfo.proxy);
      if (proxyInfo.proxy2) {
        const c2 = await calcRawPriceCagr(proxyInfo.proxy2);
        if (c1 !== null && c2 !== null) priceCagr = 0.5 * (c1 + c2);
        else priceCagr = c1 ?? c2;
      } else {
        priceCagr = c1;
      }
      note = proxyInfo.label;
    } catch (_) {}
  }

  if (priceCagr === null) {
    return { cagrPct: 9.0, note: "기본 시장 평균(9%) 적용" };
  }

  let totalCagr = priceCagr + (EST_NET_DIV_CAGR[ticker] || 0.4);
  if (proxyInfo && proxyInfo.capCagr) {
    totalCagr = Math.min(totalCagr, proxyInfo.capCagr);
  }
  // Clamp extreme 5Y outlier individual stocks (e.g. +65%/yr or -25%/yr) to realistic forward 5Y range [-5%, +25%]
  const clamped = Math.max(-5.0, Math.min(25.0, totalCagr));
  if (clamped !== totalCagr) {
    note += totalCagr > 25 ? " (장기 지속 상한 25% 보정)" : " (하한 보정)";
  }
  return { cagrPct: Number(clamped.toFixed(1)), note };
}

/**
 * Compute portfolio-weighted historical 5Y CAGR across user's actual holdings (with proxy fallback for new ETFs).
 */
export async function computeHoldingsWeighted5yCagr(allItems) {
  const totalVal = (allItems || []).reduce((a, x) => a + (x.valKrw || 0), 0);
  if (totalVal <= 0) return null;

  let weightedSum = 0;
  const details = [];

  for (const it of allItems) {
    const w = (it.valKrw || 0) / totalVal;
    if (w <= 0) continue;
    if (it.kind === "custom") {
      const cashRate = it.role === "defensive" ? 3.2 : 7.0;
      weightedSum += w * cashRate;
      details.push({ title: it.displayTitle || it.ticker, weightPct: Math.round(w * 100), cagrPct: cashRate, note: "현금·기타 추정" });
    } else {
      const res = await computeSingleTicker5yCagr(it.ticker);
      weightedSum += w * res.cagrPct;
      details.push({
        title: it.displayTitle || it.ticker,
        weightPct: Math.round(w * 100),
        cagrPct: res.cagrPct,
        note: res.note,
      });
    }
  }

  return {
    portfolioCagrPct: Number(weightedSum.toFixed(1)),
    details: details.sort((a, b) => b.weightPct - a.weightPct),
  };
}

export function currentYm(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function addMonthsYm(ym, offset) {
  const [yStr, mStr] = String(ym || currentYm()).split("-");
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || 1;
  const total = y * 12 + (m - 1) + offset;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

export function monthsBetweenYm(startYm, endYm) {
  const [sy, sm] = String(startYm || currentYm()).split("-").map(Number);
  const [ey, em] = String(endYm || currentYm()).split("-").map(Number);
  if (!sy || !sm || !ey || !em) return 0;
  return (ey - sy) * 12 + (em - sm);
}

/**
 * Automatically upsert the current month's actual asset snapshot ONLY when
 * user has real holdings (> 0). Stores exact KRW initial baseline (no 만원 rounding error).
 */
export function autoRecordMonthlySnapshot({ totalValKrw, totalCostKrw, monthlyDivKrw, fx }) {
  if (!totalValKrw || totalValKrw <= 0) return false;
  const ym = currentYm();
  const todayStr = new Date().toISOString().slice(0, 10);
  const roundedVal = Math.round(totalValKrw);
  const roundedCost = Math.round(totalCostKrw || totalValKrw);
  const roundedDiv = Math.round(monthlyDivKrw || 0);

  if (!Array.isArray(state.assetHistory)) state.assetHistory = [];

  if (!state.assetPlan || !state.assetPlan.startYm) {
    state.assetPlan = {
      mode: state.assetPlan?.mode === "manual" ? "manual" : "holdings",
      startYm: ym,
      initialManwon: Math.round(roundedVal / 10000),
      initialKrw: roundedVal,
      monthlyAddManwon: Math.max(10, Math.round((state.budgetKrw || 1000000) / 10000)),
      expectedCagrPct: Number(state.assetPlan?.expectedCagrPct ?? 10),
      holdingsCagrPct: state.assetPlan?.holdingsCagrPct ?? null,
    };
  } else if (state.assetPlan.initialKrw === null || state.assetPlan.initialKrw === undefined) {
    if (state.assetPlan.initialManwon === null || state.assetPlan.initialManwon === undefined) {
      state.assetPlan.initialManwon = Math.round(roundedVal / 10000);
      state.assetPlan.initialKrw = roundedVal;
    } else {
      state.assetPlan.initialKrw = Math.round(Number(state.assetPlan.initialManwon) * 10000);
    }
  }

  const idx = state.assetHistory.findIndex((x) => x.ym === ym);
  let changed = false;

  if (idx >= 0) {
    const prev = state.assetHistory[idx];
    if (
      Math.abs((prev.actualKrw || 0) - roundedVal) >= 1000 ||
      prev.date !== todayStr ||
      Math.abs((prev.monthlyDivKrw || 0) - roundedDiv) >= 500
    ) {
      state.assetHistory[idx] = {
        ...prev,
        ym,
        date: todayStr,
        actualKrw: roundedVal,
        costKrw: roundedCost,
        monthlyDivKrw: roundedDiv,
        fx: Math.round(fx || 1350),
        auto: true,
      };
      changed = true;
    }
  } else {
    state.assetHistory.push({
      ym,
      date: todayStr,
      actualKrw: roundedVal,
      costKrw: roundedCost,
      monthlyDivKrw: roundedDiv,
      fx: Math.round(fx || 1350),
      auto: true,
    });
    state.assetHistory.sort((a, b) => a.ym.localeCompare(b.ym));
    changed = true;
  }

  if (changed) saveLocalState();
  return changed;
}

/**
 * Compute expected monthly compounded asset value & cumulative principal
 * for a given month offset (m >= 0) from plan.startYm.
 */
export function expectedValueAtMonth(plan, monthIndex) {
  const initialKrw =
    plan && plan.initialKrw !== null && plan.initialKrw !== undefined
      ? Math.max(0, Number(plan.initialKrw))
      : Math.max(0, Number(plan?.initialManwon || 0) * 10000);
  const addKrw = Math.max(0, Number(plan?.monthlyAddManwon || 0) * 10000);
  const rawRatePct =
    plan?.mode === "holdings" && plan?.holdingsCagrPct !== null && plan?.holdingsCagrPct !== undefined
      ? Number(plan.holdingsCagrPct)
      : Number(plan?.expectedCagrPct || 0);
  const annualRate = Math.max(-0.5, Math.min(1.0, rawRatePct / 100));
  const monthlyRate = Math.pow(1 + annualRate, 1 / 12) - 1;

  if (monthIndex <= 0) {
    return { expectedKrw: Math.round(initialKrw), principalKrw: Math.round(initialKrw) };
  }

  let val = initialKrw;
  for (let i = 1; i <= monthIndex; i++) {
    val = val * (1 + monthlyRate) + addKrw;
  }
  return {
    expectedKrw: Math.round(val),
    principalKrw: Math.round(initialKrw + addKrw * monthIndex),
  };
}

/**
 * Build aligned timeline rows combining recorded actual snapshots and
 * forward projection points over user-selected horizon (1Y / 3Y / 5Y / 10Y).
 */
export function buildPlanVsActualSeries(currentTotalValKrw = 0) {
  const nowYm = currentYm();
  const history = [...(state.assetHistory || [])].sort((a, b) => a.ym.localeCompare(b.ym));
  const plan =
    state.assetPlan && state.assetPlan.startYm
      ? state.assetPlan
      : {
          mode: state.assetPlan?.mode === "manual" ? "manual" : "holdings",
          startYm: history[0]?.ym || nowYm,
          initialManwon: Math.round(currentTotalValKrw / 10000),
          initialKrw: Math.round(currentTotalValKrw),
          monthlyAddManwon: Math.max(10, Math.round((state.budgetKrw || 1000000) / 10000)),
          expectedCagrPct: Number(state.assetPlan?.expectedCagrPct ?? 10),
          holdingsCagrPct: state.assetPlan?.holdingsCagrPct ?? null,
        };

  const histByYm = Object.fromEntries(history.map((h) => [h.ym, h]));
  const startYm = plan.startYm || history[0]?.ym || nowYm;
  const latestActualYm = history.length ? history[history.length - 1].ym : nowYm;
  const elapsedToNow = Math.max(0, monthsBetweenYm(startYm, latestActualYm > nowYm ? latestActualYm : nowYm));

  const targetYears = Math.max(1, Number(state.planHorizonYears) || 5);
  const horizonMonths = Math.max(targetYears * 12, elapsedToNow + 6);

  const chartPoints = [];
  for (let i = 0; i <= horizonMonths; i++) {
    const ym = addMonthsYm(startYm, i);
    const { expectedKrw, principalKrw } = expectedValueAtMonth(plan, i);
    const rec = histByYm[ym];
    chartPoints.push({
      ym,
      monthIdx: i,
      expectedKrw,
      principalKrw,
      compoundGainKrw: expectedKrw - principalKrw,
      actualKrw: rec ? rec.actualKrw : null,
      costKrw: rec ? rec.costKrw : null,
      monthlyDivKrw: rec ? rec.monthlyDivKrw : null,
      auto: rec ? !!rec.auto : false,
      isFuture: ym > nowYm,
    });
  }

  const recordedRows = history.map((h) => {
    const mIdx = monthsBetweenYm(startYm, h.ym);
    const { expectedKrw, principalKrw } = expectedValueAtMonth(plan, Math.max(0, mIdx));
    const diffKrw = h.actualKrw - expectedKrw;
    const diffPct = expectedKrw > 0 ? (diffKrw / expectedKrw) * 100 : 0;
    return {
      ...h,
      expectedKrw,
      principalKrw,
      diffKrw,
      diffPct,
    };
  });

  const latestRec = recordedRows.length ? recordedRows[recordedRows.length - 1] : null;
  const nowIdx = Math.max(0, monthsBetweenYm(startYm, nowYm));
  const nowExp = expectedValueAtMonth(plan, nowIdx);
  const actualNow = latestRec ? latestRec.actualKrw : currentTotalValKrw;
  const expectedNow = latestRec ? latestRec.expectedKrw : nowExp.expectedKrw;
  const gapKrw = actualNow - expectedNow;
  const gapPct = expectedNow > 0 ? (gapKrw / expectedNow) * 100 : 0;
  const endPoint = chartPoints[chartPoints.length - 1] || { ym: nowYm, expectedKrw: expectedNow, principalKrw: 0 };

  return {
    plan,
    startYm,
    nowYm,
    horizonYears: targetYears,
    chartPoints,
    recordedRows,
    summary: {
      actualNow,
      expectedNow,
      gapKrw,
      gapPct,
      recordedCount: recordedRows.length,
      horizonEndYm: endPoint.ym,
      horizonExpectedKrw: endPoint.expectedKrw,
      horizonPrincipalKrw: endPoint.principalKrw,
    },
  };
}

/**
 * Render dual-line interactive SVG with touch/drag crosshair markers.
 */
export function renderPlanVsActualSvg(series) {
  const pts = series.chartPoints || [];
  if (pts.length < 2) {
    return `<div class="muted" style="font-size:12px; text-align:center; padding:16px;">월 적립액이나 보유 자산을 입력하면 예상 자산 궤적이 표시됩니다.</div>`;
  }

  const allVals = pts.flatMap((p) =>
    [p.expectedKrw, p.principalKrw, p.actualKrw].filter((v) => v !== null && v !== undefined)
  );
  const maxV = Math.max(...allVals, 1000000) * 1.08;
  const minV = 0;

  const w = 340;
  const h = 166;
  const padL = 48;
  const padR = 10;
  const padT = 12;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const n = Math.max(2, pts.length);

  const xOf = (i) => padL + (i / (n - 1)) * plotW;
  const yOf = (v) => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;

  const gridCol = isDarkActive() ? "#2a3340" : "#e2e8f0";
  const txtCol = isDarkActive() ? "#8b95a5" : "#6b7684";
  const dotStroke = isDarkActive() ? "#161b22" : "#ffffff";
  const crossCol = isDarkActive() ? "rgba(243,245,248,0.45)" : "rgba(25,31,40,0.35)";

  const gridLines = [0.25, 0.5, 0.75, 1.0]
    .map((f) => {
      const y = yOf(maxV * f).toFixed(1);
      return `
        <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="${gridCol}" stroke-dasharray="2 3"/>
        <text x="${padL - 4}" y="${Number(y) + 3}" text-anchor="end" fill="${txtCol}" font-size="9" font-weight="600">${fmtKrwCompact(maxV * f)}</text>
      `;
    })
    .join("");

  const principalLine = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.principalKrw).toFixed(1)}`).join(" ");
  const expectedLine = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.expectedKrw).toFixed(1)}`).join(" ");

  // Soft shaded area between Expected and Principal to highlight compound interest gap
  const expForward = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.expectedKrw).toFixed(1)}`);
  const prinBackward = [...pts]
    .reverse()
    .map((p, idx) => `${xOf(pts.length - 1 - idx).toFixed(1)},${yOf(p.principalKrw).toFixed(1)}`);
  const gapPoly = [...expForward, ...prinBackward].join(" ");

  const actualCoords = pts
    .map((p, i) => (p.actualKrw !== null ? { x: xOf(i), y: yOf(p.actualKrw), v: p.actualKrw, ym: p.ym, exp: p.expectedKrw } : null))
    .filter(Boolean);

  let actualSvg = "";
  if (actualCoords.length >= 2) {
    const poly = actualCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    actualSvg += `<polyline fill="none" stroke="#2563eb" stroke-width="2.4" points="${poly}"/>`;
  }
  actualCoords.forEach((c) => {
    const dotCol = c.v >= c.exp ? "#059669" : "#dc2626";
    actualSvg += `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4" fill="${dotCol}" stroke="${dotStroke}" stroke-width="1.6"/>`;
  });

  const nowIdx = pts.findIndex((p) => p.ym === series.nowYm);
  const nowMarker =
    nowIdx >= 0
      ? `<line x1="${xOf(nowIdx).toFixed(1)}" y1="${padT}" x2="${xOf(nowIdx).toFixed(1)}" y2="${padT + plotH}" stroke="rgba(107,118,132,0.45)" stroke-dasharray="3 3"/>`
      : "";

  return `
    <svg id="trackerSvgEl" viewBox="0 0 ${w} ${h}" width="100%" height="${h}" style="display:block; touch-action:none; cursor:crosshair; user-select:none;"
      data-pad-l="${padL}" data-pad-r="${padR}" data-pad-t="${padT}" data-pad-b="${padB}" data-w="${w}" data-h="${h}" data-max-v="${maxV}">
      ${gridLines}
      ${nowMarker}
      <polygon points="${gapPoly}" fill="rgba(5,150,105,0.09)"/>
      <polyline fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="3 3" points="${principalLine}"/>
      <polyline fill="none" stroke="#059669" stroke-width="2.1" points="${expectedLine}"/>
      ${actualSvg}
      <line id="trkCrossV" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" stroke="${crossCol}" stroke-width="1.2" stroke-dasharray="3 2" visibility="hidden"/>
      <circle id="trkDotExp" cx="0" cy="0" r="4.5" fill="#059669" stroke="${dotStroke}" stroke-width="1.8" visibility="hidden"/>
      <circle id="trkDotPrin" cx="0" cy="0" r="4" fill="#64748b" stroke="${dotStroke}" stroke-width="1.6" visibility="hidden"/>
      <circle id="trkDotAct" cx="0" cy="0" r="4.5" fill="#2563eb" stroke="${dotStroke}" stroke-width="1.8" visibility="hidden"/>
      <text x="${padL}" y="${h - 5}" fill="${txtCol}" font-size="9.5" font-weight="600">${pts[0].ym}</text>
      <text x="${w - padR}" y="${h - 5}" text-anchor="end" fill="${txtCol}" font-size="9.5" font-weight="600">${pts[pts.length - 1].ym} (예상)</text>
    </svg>
  `;
}

/**
 * Attach smooth touch & mouse scrubbing to Plan vs Actual SVG chart.
 * Updates the fixed HUD above the chart with exact monthly Principal, Expected, Compound Gain (Diff) & Actual.
 */
export function attachTrackerScrub(chartContainer, hudEl, series) {
  if (!chartContainer || !hudEl || !series || !series.chartPoints || series.chartPoints.length < 2) return;
  const svg = chartContainer.querySelector("#trackerSvgEl");
  if (!svg) return;

  const pts = series.chartPoints;
  const padL = Number(svg.dataset.padL);
  const padR = Number(svg.dataset.padR);
  const padT = Number(svg.dataset.padT);
  const padB = Number(svg.dataset.padB);
  const w = Number(svg.dataset.w);
  const h = Number(svg.dataset.h);
  const maxV = Number(svg.dataset.maxV) || 1;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const crossV = svg.querySelector("#trkCrossV");
  const dotExp = svg.querySelector("#trkDotExp");
  const dotPrin = svg.querySelector("#trkDotPrin");
  const dotAct = svg.querySelector("#trkDotAct");

  const renderHudAt = (idx, showMarker = true) => {
    const p = pts[Math.max(0, Math.min(pts.length - 1, idx))];
    const gainKrw = p.expectedKrw - p.principalKrw;
    const gainPct = p.principalKrw > 0 ? (gainKrw / p.principalKrw) * 100 : 0;
    const actualHtml =
      p.actualKrw !== null
        ? ` · 실제 <strong class="text-accent sensitive-num">${fmtKrwCompact(p.actualKrw)}</strong> (<span class="${p.actualKrw >= p.expectedKrw ? "text-green" : "text-red"}">${p.actualKrw >= p.expectedKrw ? "+" : "-"}${fmtKrwCompact(Math.abs(p.actualKrw - p.expectedKrw))}</span>)`
        : "";

    hudEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
        <span style="font-weight:800; color:var(--text-strong);">${p.ym} <span class="muted" style="font-weight:600;">(${p.monthIdx}개월차)</span></span>
        <span class="text-green sensitive-num" style="font-weight:800;">예상 수익 +${fmtKrwCompact(gainKrw)} (+${gainPct.toFixed(1)}%)</span>
      </div>
      <div style="font-size:11.5px; color:var(--muted); margin-top:3px;">
        누적 원금 <strong class="sensitive-num" style="color:var(--text);">${fmtKrwCompact(p.principalKrw)}</strong>
        · 예상 자산 <strong class="text-green sensitive-num">${fmtKrwCompact(p.expectedKrw)}</strong>${actualHtml}
      </div>
    `;

    if (showMarker && crossV && dotExp && dotPrin) {
      const x = (padL + (idx / (pts.length - 1)) * plotW).toFixed(1);
      const yExp = (padT + plotH - (p.expectedKrw / maxV) * plotH).toFixed(1);
      const yPrin = (padT + plotH - (p.principalKrw / maxV) * plotH).toFixed(1);
      crossV.setAttribute("x1", x);
      crossV.setAttribute("x2", x);
      crossV.setAttribute("visibility", "visible");
      dotExp.setAttribute("cx", x);
      dotExp.setAttribute("cy", yExp);
      dotExp.setAttribute("visibility", "visible");
      dotPrin.setAttribute("cx", x);
      dotPrin.setAttribute("cy", yPrin);
      dotPrin.setAttribute("visibility", "visible");
      if (dotAct) {
        if (p.actualKrw !== null) {
          const yAct = (padT + plotH - (p.actualKrw / maxV) * plotH).toFixed(1);
          dotAct.setAttribute("cx", x);
          dotAct.setAttribute("cy", yAct);
          dotAct.setAttribute("visibility", "visible");
        } else {
          dotAct.setAttribute("visibility", "hidden");
        }
      }
    }
  };

  // Default HUD shows the final horizon month with drag hint
  renderHudAt(pts.length - 1, false);

  const handleClientX = (clientX) => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((clientX - rect.left) / rect.width) * w;
    const ratio = Math.max(0, Math.min(1, (svgX - padL) / plotW));
    const idx = Math.round(ratio * (pts.length - 1));
    renderHudAt(idx, true);
  };

  svg.onmousemove = (e) => handleClientX(e.clientX);
  svg.onmousedown = (e) => handleClientX(e.clientX);
  svg.ontouchstart = (e) => {
    if (e.touches && e.touches.length === 1) {
      if (e.cancelable) e.preventDefault();
      handleClientX(e.touches[0].clientX);
    }
  };
  svg.ontouchmove = (e) => {
    if (e.touches && e.touches.length === 1) {
      if (e.cancelable) e.preventDefault();
      handleClientX(e.touches[0].clientX);
    }
  };
}

export function upsertManualSnapshot(ym, actualManwon) {
  const cleanYm = String(ym || "").trim();
  if (!/^\d{4}-\d{2}$/.test(cleanYm)) throw new Error("연월 형식은 YYYY-MM (예: 2026-10)으로 입력해 주세요");
  const valKrw = Math.max(0, Math.round(Number(actualManwon || 0) * 10000));
  if (valKrw <= 0) throw new Error("실제 자산 금액(만원)을 입력해 주세요");

  if (!Array.isArray(state.assetHistory)) state.assetHistory = [];
  const idx = state.assetHistory.findIndex((x) => x.ym === cleanYm);
  const entry = {
    ym: cleanYm,
    date: `${cleanYm}-28`,
    actualKrw: valKrw,
    costKrw: valKrw,
    monthlyDivKrw: 0,
    fx: Math.round(state.fxRate || 1350),
    auto: false,
  };
  if (idx >= 0) state.assetHistory[idx] = { ...state.assetHistory[idx], ...entry };
  else state.assetHistory.push(entry);

  state.assetHistory.sort((a, b) => a.ym.localeCompare(b.ym));
  if (state.assetPlan && state.assetPlan.startYm && cleanYm < state.assetPlan.startYm) {
    state.assetPlan.startYm = cleanYm;
    state.assetPlan.initialManwon = Math.round(valKrw / 10000);
    state.assetPlan.initialKrw = valKrw;
  }
  saveLocalState();
  return entry;
}

export function deleteSnapshot(ym) {
  if (!Array.isArray(state.assetHistory)) return;
  state.assetHistory = state.assetHistory.filter((x) => x.ym !== ym);
  saveLocalState();
}

export function formatGapLabel(gapKrw, gapPct) {
  const sign = gapKrw >= 0 ? "+" : "-";
  return `${sign}${fmtKrw(Math.abs(gapKrw))} (${gapPct >= 0 ? "+" : ""}${gapPct.toFixed(1)}%)`;
}
