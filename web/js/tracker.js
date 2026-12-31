/* Automatic Monthly Asset Snapshot Recorder & Plan vs Actual Trajectory Comparator */

import { state, saveLocalState, fmtKrw, fmtKrwCompact } from "./state.js";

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
 * Automatically upsert the current month's actual asset snapshot whenever
 * portfolio valuation is computed (> 0). Also initializes assetPlan defaults
 * on first run so tracking starts effortlessly with zero setup.
 */
export function autoRecordMonthlySnapshot({ totalValKrw, totalCostKrw, monthlyDivKrw, fx }) {
  if (!totalValKrw || totalValKrw <= 0) return false;
  const ym = currentYm();
  const todayStr = new Date().toISOString().slice(0, 10);

  if (!Array.isArray(state.assetHistory)) state.assetHistory = [];

  // Initialize plan baseline once on first valid portfolio valuation
  if (!state.assetPlan || !state.assetPlan.startYm) {
    state.assetPlan = {
      startYm: ym,
      initialManwon: Math.round(totalValKrw / 10000),
      monthlyAddManwon: Math.max(10, Math.round((state.budgetKrw || 1000000) / 10000)),
      expectedCagrPct: 10,
    };
  } else if (state.assetPlan.initialManwon === null || state.assetPlan.initialManwon === undefined) {
    state.assetPlan.initialManwon = Math.round(totalValKrw / 10000);
  }

  const roundedVal = Math.round(totalValKrw);
  const roundedCost = Math.round(totalCostKrw || totalValKrw);
  const roundedDiv = Math.round(monthlyDivKrw || 0);

  const idx = state.assetHistory.findIndex((x) => x.ym === ym);
  let changed = false;

  if (idx >= 0) {
    const prev = state.assetHistory[idx];
    // Respect manual override only if user manually pinned a different month; current month always refreshes live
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
  const initialKrw = Math.max(0, Number(plan.initialManwon || 0) * 10000);
  const addKrw = Math.max(0, Number(plan.monthlyAddManwon || 0) * 10000);
  const annualRate = Math.max(-0.5, Math.min(1.0, Number(plan.expectedCagrPct || 0) / 100));
  const monthlyRate = Math.pow(1 + annualRate, 1 / 12) - 1;

  if (monthIndex <= 0) {
    return { expectedKrw: initialKrw, principalKrw: initialKrw };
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
 * forward projection points (so even on Month 1 the user sees their 12M path).
 */
export function buildPlanVsActualSeries(currentTotalValKrw = 0) {
  const nowYm = currentYm();
  const history = [...(state.assetHistory || [])].sort((a, b) => a.ym.localeCompare(b.ym));
  const plan = state.assetPlan || {
    startYm: history[0]?.ym || nowYm,
    initialManwon: Math.round(currentTotalValKrw / 10000),
    monthlyAddManwon: 100,
    expectedCagrPct: 10,
  };

  const histByYm = Object.fromEntries(history.map((h) => [h.ym, h]));
  const startYm = plan.startYm || history[0]?.ym || nowYm;
  const latestActualYm = history.length ? history[history.length - 1].ym : nowYm;
  const elapsedToNow = Math.max(0, monthsBetweenYm(startYm, latestActualYm > nowYm ? latestActualYm : nowYm));

  // Show at least 12 months total horizon (or elapsed + 6 forward months) so the planned curve is always visible
  const horizonMonths = Math.max(12, elapsedToNow + 6);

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
      actualKrw: rec ? rec.actualKrw : null,
      costKrw: rec ? rec.costKrw : null,
      monthlyDivKrw: rec ? rec.monthlyDivKrw : null,
      auto: rec ? !!rec.auto : false,
      isFuture: ym > nowYm,
    });
  }

  // Recorded table rows (every month in history, even if earlier than plan.startYm)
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

  // Latest summary
  const latestRec = recordedRows.length ? recordedRows[recordedRows.length - 1] : null;
  const nowIdx = Math.max(0, monthsBetweenYm(startYm, nowYm));
  const nowExp = expectedValueAtMonth(plan, nowIdx);
  const actualNow = latestRec ? latestRec.actualKrw : currentTotalValKrw;
  const expectedNow = latestRec ? latestRec.expectedKrw : nowExp.expectedKrw;
  const gapKrw = actualNow - expectedNow;
  const gapPct = expectedNow > 0 ? (gapKrw / expectedNow) * 100 : 0;

  return {
    plan,
    startYm,
    nowYm,
    chartPoints,
    recordedRows,
    summary: {
      actualNow,
      expectedNow,
      gapKrw,
      gapPct,
      recordedCount: recordedRows.length,
    },
  };
}

/**
 * Render dual-line SVG comparing Expected Asset Trajectory vs Actual Recorded Assets.
 */
export function renderPlanVsActualSvg(series) {
  const pts = series.chartPoints || [];
  if (pts.length < 2) {
    return `<div class="muted" style="font-size:12px; text-align:center; padding:16px;">보유 자산을 1건 이상 등록하면 예상 vs 실제 흐름 그래프가 자동 생성됩니다.</div>`;
  }

  const allVals = pts.flatMap((p) =>
    [p.expectedKrw, p.principalKrw, p.actualKrw].filter((v) => v !== null && v !== undefined)
  );
  const maxV = Math.max(...allVals, 1000000) * 1.08;
  const minV = 0;

  const w = 340;
  const h = 156;
  const padL = 48;
  const padR = 10;
  const padT = 12;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const n = Math.max(2, pts.length);

  const xOf = (i) => padL + (i / (n - 1)) * plotW;
  const yOf = (v) => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;

  const gridLines = [0.25, 0.5, 0.75, 1.0]
    .map((f) => {
      const y = yOf(maxV * f).toFixed(1);
      return `
        <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(42,46,57,0.75)" stroke-dasharray="2 3"/>
        <text x="${padL - 4}" y="${Number(y) + 3}" text-anchor="end" fill="#787b86" font-size="8.5">${fmtKrwCompact(maxV * f)}</text>
      `;
    })
    .join("");

  const principalLine = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.principalKrw).toFixed(1)}`).join(" ");
  const expectedLine = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.expectedKrw).toFixed(1)}`).join(" ");

  const actualCoords = pts
    .map((p, i) => (p.actualKrw !== null ? { x: xOf(i), y: yOf(p.actualKrw), v: p.actualKrw, ym: p.ym, exp: p.expectedKrw } : null))
    .filter(Boolean);

  let actualSvg = "";
  if (actualCoords.length >= 2) {
    const poly = actualCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const area = `${actualCoords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} ${poly} ${actualCoords[actualCoords.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)}`;
    actualSvg += `<polygon points="${area}" fill="rgba(41,98,255,0.14)"/>`;
    actualSvg += `<polyline fill="none" stroke="#2962ff" stroke-width="2.4" points="${poly}"/>`;
  }
  actualCoords.forEach((c) => {
    const dotCol = c.v >= c.exp ? "#26a69a" : "#f23645";
    actualSvg += `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3.6" fill="${dotCol}" stroke="#131722" stroke-width="1.3"/>`;
  });

  // Vertical "오늘" marker if current month is inside the chart
  const nowIdx = pts.findIndex((p) => p.ym === series.nowYm);
  const nowMarker =
    nowIdx >= 0
      ? `<line x1="${xOf(nowIdx).toFixed(1)}" y1="${padT}" x2="${xOf(nowIdx).toFixed(1)}" y2="${padT + plotH}" stroke="rgba(240,243,250,0.28)" stroke-dasharray="3 3"/>`
      : "";

  return `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" style="display:block;">
      ${gridLines}
      ${nowMarker}
      <polyline fill="none" stroke="#787b86" stroke-width="1.2" stroke-dasharray="2 3" points="${principalLine}"/>
      <polyline fill="none" stroke="#089981" stroke-width="1.8" stroke-dasharray="5 3" points="${expectedLine}"/>
      ${actualSvg}
      <text x="${padL}" y="${h - 5}" fill="#787b86" font-size="9">${pts[0].ym}</text>
      <text x="${w - padR}" y="${h - 5}" text-anchor="end" fill="#787b86" font-size="9">${pts[pts.length - 1].ym} (예상)</text>
    </svg>
  `;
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
  // If user added a month earlier than plan.startYm, shift plan.startYm back automatically
  if (state.assetPlan && state.assetPlan.startYm && cleanYm < state.assetPlan.startYm) {
    state.assetPlan.startYm = cleanYm;
    state.assetPlan.initialManwon = Math.round(valKrw / 10000);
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
