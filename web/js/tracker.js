/* Daily / Weekly / Monthly Actual Asset History Recorder & Interactive Trend Chart */

import { state, saveLocalState, isDarkActive, fmtKrw, fmtKrwCompact } from "./state.js";

export function todayLocalIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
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
 * Migrate any legacy monthly assetHistory entries into dailyAssetLog once without duplicating dates.
 */
function ensureDailyLogMigrated() {
  if (!Array.isArray(state.dailyAssetLog)) state.dailyAssetLog = [];
  if (!Array.isArray(state.assetHistory) || state.assetHistory.length === 0) return false;

  const existingDates = new Set(state.dailyAssetLog.map((x) => x.date));
  let migrated = false;
  state.assetHistory.forEach((h) => {
    const dt =
      h && typeof h.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(h.date)
        ? h.date
        : h && typeof h.ym === "string" && /^\d{4}-\d{2}$/.test(h.ym)
        ? `${h.ym}-28`
        : null;
    if (!dt || existingDates.has(dt) || !(Number(h.actualKrw) > 0)) return;
    const actualKrw = Math.round(Number(h.actualKrw));
    const costKrw = Math.round(Number(h.costKrw) || actualKrw);
    state.dailyAssetLog.push({
      date: dt,
      actualKrw,
      costKrw,
      pnlKrw: actualKrw - costKrw,
      monthlyDivKrw: Math.round(Number(h.monthlyDivKrw) || 0),
      fx: Math.round(Number(h.fx) || 1350),
      auto: !!h.auto,
    });
    existingDates.add(dt);
    migrated = true;
  });

  if (migrated) {
    state.dailyAssetLog.sort((a, b) => a.date.localeCompare(b.date));
  }
  return migrated;
}

/**
 * Automatically record today's actual portfolio snapshot (1 entry per calendar day, updated live).
 */
export function autoRecordDailySnapshot({ totalValKrw, totalCostKrw, monthlyDivKrw, fx }) {
  const migrated = ensureDailyLogMigrated();
  if (!totalValKrw || totalValKrw <= 0) {
    if (migrated) saveLocalState();
    return migrated;
  }

  const todayStr = todayLocalIso();
  const ym = todayStr.slice(0, 7);
  const roundedVal = Math.round(totalValKrw);
  const roundedCost = Math.round(totalCostKrw || totalValKrw);
  const roundedPnl = roundedVal - roundedCost;
  const roundedDiv = Math.round(monthlyDivKrw || 0);
  const roundedFx = Math.round(fx || 1350);

  let changed = migrated;

  // 1) Upsert today in dailyAssetLog
  const dIdx = state.dailyAssetLog.findIndex((x) => x.date === todayStr);
  if (dIdx >= 0) {
    const prev = state.dailyAssetLog[dIdx];
    if (
      Math.abs((prev.actualKrw || 0) - roundedVal) >= 1000 ||
      Math.abs((prev.costKrw || 0) - roundedCost) >= 1000 ||
      Math.abs((prev.monthlyDivKrw || 0) - roundedDiv) >= 500
    ) {
      state.dailyAssetLog[dIdx] = {
        ...prev,
        date: todayStr,
        actualKrw: roundedVal,
        costKrw: roundedCost,
        pnlKrw: roundedPnl,
        monthlyDivKrw: roundedDiv,
        fx: roundedFx,
        auto: true,
      };
      changed = true;
    }
  } else {
    state.dailyAssetLog.push({
      date: todayStr,
      actualKrw: roundedVal,
      costKrw: roundedCost,
      pnlKrw: roundedPnl,
      monthlyDivKrw: roundedDiv,
      fx: roundedFx,
      auto: true,
    });
    state.dailyAssetLog.sort((a, b) => a.date.localeCompare(b.date));
    if (state.dailyAssetLog.length > 1500) {
      state.dailyAssetLog = state.dailyAssetLog.slice(-1500);
    }
    changed = true;
  }

  // 2) Keep monthly assetHistory synced for backward compatibility
  if (!Array.isArray(state.assetHistory)) state.assetHistory = [];
  const mIdx = state.assetHistory.findIndex((x) => x.ym === ym);
  const mEntry = {
    ym,
    date: todayStr,
    actualKrw: roundedVal,
    costKrw: roundedCost,
    monthlyDivKrw: roundedDiv,
    fx: roundedFx,
    auto: true,
  };
  if (mIdx >= 0) {
    const prev = state.assetHistory[mIdx];
    if (Math.abs((prev.actualKrw || 0) - roundedVal) >= 1000 || prev.date !== todayStr) {
      state.assetHistory[mIdx] = { ...prev, ...mEntry };
      changed = true;
    }
  } else {
    state.assetHistory.push(mEntry);
    state.assetHistory.sort((a, b) => a.ym.localeCompare(b.ym));
    changed = true;
  }

  if (changed) saveLocalState();
  return changed;
}

/**
 * Compute Monday-start week key (YYYY-MM-DD) for grouping daily records into weekly snapshots.
 */
function getWeekStartIso(dateStr) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay(); // 0=Sun..6=Sat
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  dt.setDate(dt.getDate() + diffToMon);
  return todayLocalIso(dt);
}

/**
 * Aggregate daily asset logs into daily, weekly, or monthly trend points.
 */
export function buildAssetTrendSeries(tf = "daily", currentTotalValKrw = 0, currentTotalCostKrw = 0) {
  ensureDailyLogMigrated();
  const mode = ["daily", "weekly", "monthly"].includes(tf) ? tf : "daily";
  const daily = [...(state.dailyAssetLog || [])]
    .filter((x) => x && x.date && Number(x.actualKrw) > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  let buckets = [];
  if (mode === "daily") {
    buckets = daily.map((r) => ({
      key: r.date,
      date: r.date,
      label: r.date.slice(5).replace("-", "/"),
      fullLabel: r.date,
      actualKrw: Math.round(r.actualKrw),
      costKrw: Math.round(r.costKrw || r.actualKrw),
      auto: !!r.auto,
    }));
  } else if (mode === "weekly") {
    const byWeek = new Map();
    daily.forEach((r) => {
      const wk = getWeekStartIso(r.date);
      // Keep the latest recorded day within each week as that week's closing balance
      byWeek.set(wk, r);
    });
    buckets = Array.from(byWeek.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([wk, r]) => ({
        key: wk,
        date: r.date,
        label: `${wk.slice(5).replace("-", "/")}주`,
        fullLabel: `${wk} 주 (${r.date} 기준)`,
        actualKrw: Math.round(r.actualKrw),
        costKrw: Math.round(r.costKrw || r.actualKrw),
        auto: !!r.auto,
      }));
  } else {
    const byMonth = new Map();
    daily.forEach((r) => {
      const ym = r.date.slice(0, 7);
      byMonth.set(ym, r);
    });
    buckets = Array.from(byMonth.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([ym, r]) => ({
        key: ym,
        date: r.date,
        label: ym.slice(2).replace("-", "."),
        fullLabel: `${ym} (${r.date} 기준)`,
        actualKrw: Math.round(r.actualKrw),
        costKrw: Math.round(r.costKrw || r.actualKrw),
        auto: !!r.auto,
      }));
  }

  // Enrich with PnL and period-over-period delta
  const points = buckets.map((p, idx) => {
    const prev = idx > 0 ? buckets[idx - 1] : null;
    const pnlKrw = p.actualKrw - p.costKrw;
    const pnlPct = p.costKrw > 0 ? (pnlKrw / p.costKrw) * 100 : 0;
    const deltaKrw = prev ? p.actualKrw - prev.actualKrw : null;
    const deltaPct = prev && prev.actualKrw > 0 ? (deltaKrw / prev.actualKrw) * 100 : null;
    return {
      ...p,
      pnlKrw,
      pnlPct,
      deltaKrw,
      deltaPct,
    };
  });

  const maxChartPts = mode === "daily" ? 90 : mode === "weekly" ? 52 : 36;
  const chartPoints = points.length > maxChartPts ? points.slice(-maxChartPts) : points;

  const latest = points.length ? points[points.length - 1] : null;
  const firstVisible = chartPoints.length ? chartPoints[0] : null;

  const actualNow = latest ? latest.actualKrw : Math.round(currentTotalValKrw || 0);
  const costNow = latest ? latest.costKrw : Math.round(currentTotalCostKrw || 0);
  const prevDeltaKrw = latest ? latest.deltaKrw : null;
  const prevDeltaPct = latest ? latest.deltaPct : null;
  const periodDeltaKrw =
    chartPoints.length >= 2 ? latest.actualKrw - firstVisible.actualKrw : null;
  const periodDeltaPct =
    chartPoints.length >= 2 && firstVisible.actualKrw > 0
      ? (periodDeltaKrw / firstVisible.actualKrw) * 100
      : null;

  return {
    tf: mode,
    points,
    chartPoints,
    summary: {
      actualNow,
      costNow,
      prevDeltaKrw,
      prevDeltaPct,
      periodDeltaKrw,
      periodDeltaPct,
      count: points.length,
      totalDailyCount: daily.length,
      firstLabel: firstVisible ? firstVisible.label : "",
      lastLabel: latest ? latest.label : "",
    },
  };
}

/**
 * Render interactive SVG trend chart for actual total assets vs invested principal.
 */
export function renderAssetTrendSvg(series) {
  const pts = series.chartPoints || [];
  if (pts.length === 0) {
    return `<div class="muted" style="font-size:12px; text-align:center; padding:22px 10px;">자산을 등록하면 오늘부터 매일 자동으로 총자산이 기록됩니다.</div>`;
  }

  const w = 340;
  const h = 172;
  const padL = 50;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const allVals = pts.flatMap((p) => [p.actualKrw, p.costKrw].filter((v) => v > 0));
  const rawMax = Math.max(...allVals, 1000000);
  const rawMin = Math.min(...allVals, rawMax);
  // Zoom Y-axis gracefully when values are close so daily/weekly trends are easy to read
  const spread = rawMax - rawMin;
  const minV = spread > 0 && rawMin > spread * 1.5 ? Math.max(0, rawMin - spread * 0.25) : Math.max(0, rawMin * 0.85);
  const maxV = spread > 0 ? rawMax + spread * 0.15 : rawMax * 1.15;
  const spanV = Math.max(1, maxV - minV);

  const n = pts.length;
  const xOf = (i) => (n === 1 ? padL + plotW * 0.5 : padL + (i / (n - 1)) * plotW);
  const yOf = (v) => padT + plotH - ((v - minV) / spanV) * plotH;

  const gridCol = isDarkActive() ? "#2a3340" : "#e2e8f0";
  const txtCol = isDarkActive() ? "#8b95a5" : "#6b7684";
  const dotStroke = isDarkActive() ? "#161b22" : "#ffffff";
  const crossCol = isDarkActive() ? "rgba(243,245,248,0.45)" : "rgba(25,31,40,0.35)";

  const gridLines = [0, 0.33, 0.67, 1.0]
    .map((f) => {
      const val = minV + spanV * f;
      const y = yOf(val).toFixed(1);
      return `
        <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="${gridCol}" stroke-dasharray="2 3"/>
        <text x="${padL - 5}" y="${Number(y) + 3}" text-anchor="end" fill="${txtCol}" font-size="9" font-weight="600">${fmtKrwCompact(val)}</text>
      `;
    })
    .join("");

  let bodySvg = "";
  if (n === 1) {
    const p = pts[0];
    const cx = xOf(0).toFixed(1);
    const cyAct = yOf(p.actualKrw).toFixed(1);
    const cyCost = yOf(p.costKrw).toFixed(1);
    bodySvg = `
      <circle cx="${cx}" cy="${cyCost}" r="4" fill="#94a3b8" stroke="${dotStroke}" stroke-width="1.5"/>
      <circle cx="${cx}" cy="${cyAct}" r="6" fill="#2563eb" stroke="${dotStroke}" stroke-width="2"/>
      <text x="${cx}" y="${padT + plotH - 6}" text-anchor="middle" fill="${txtCol}" font-size="9.5" font-weight="600">첫 기록 완료 · 내일 접속하면 추이 선이 이어집니다</text>
    `;
  } else {
    const actCoords = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.actualKrw).toFixed(1)}`);
    const costCoords = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.costKrw).toFixed(1)}`);
    const areaPoly = `${xOf(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${actCoords.join(" ")} ${xOf(n - 1).toFixed(1)},${(padT + plotH).toFixed(1)}`;
    const dotsSvg =
      n <= 24
        ? pts
            .map(
              (p, i) =>
                `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(p.actualKrw).toFixed(1)}" r="3.2" fill="#2563eb" stroke="${dotStroke}" stroke-width="1.3"/>`
            )
            .join("")
        : "";
    bodySvg = `
      <polygon points="${areaPoly}" fill="rgba(37,99,235,0.10)"/>
      <polyline fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="3 3" points="${costCoords.join(" ")}"/>
      <polyline fill="none" stroke="#2563eb" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" points="${actCoords.join(" ")}"/>
      ${dotsSvg}
    `;
  }

  const endLabel = n > 1 ? `<text x="${w - padR}" y="${h - 5}" text-anchor="end" fill="${txtCol}" font-size="9.5" font-weight="600">${pts[n - 1].label}</text>` : "";

  return `
    <svg id="trackerSvgEl" viewBox="0 0 ${w} ${h}" width="100%" height="${h}" style="display:block; touch-action:none; cursor:crosshair; user-select:none;"
      data-pad-l="${padL}" data-pad-r="${padR}" data-pad-t="${padT}" data-pad-b="${padB}" data-w="${w}" data-h="${h}" data-min-v="${minV}" data-max-v="${maxV}">
      ${gridLines}
      ${bodySvg}
      <line id="trkCrossV" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" stroke="${crossCol}" stroke-width="1.2" stroke-dasharray="3 2" visibility="hidden"/>
      <circle id="trkDotCost" cx="0" cy="0" r="4" fill="#64748b" stroke="${dotStroke}" stroke-width="1.6" visibility="hidden"/>
      <circle id="trkDotAct" cx="0" cy="0" r="4.8" fill="#2563eb" stroke="${dotStroke}" stroke-width="1.8" visibility="hidden"/>
      <text x="${padL}" y="${h - 5}" fill="${txtCol}" font-size="9.5" font-weight="600">${pts[0].label}</text>
      ${endLabel}
    </svg>
  `;
}

/**
 * Attach smooth touch & mouse scrubbing to Actual Asset Trend SVG chart.
 */
export function attachTrendScrub(chartContainer, hudEl, series) {
  if (!chartContainer || !hudEl || !series || !series.chartPoints || series.chartPoints.length === 0) {
    if (hudEl) {
      hudEl.innerHTML = `<span class="muted" style="font-size:11.5px;">보유 자산을 등록하면 일·주·월별 자산 변화가 기록됩니다.</span>`;
    }
    return;
  }
  const svg = chartContainer.querySelector("#trackerSvgEl");
  if (!svg) return;

  const pts = series.chartPoints;
  const padL = Number(svg.dataset.padL);
  const padR = Number(svg.dataset.padR);
  const padT = Number(svg.dataset.padT);
  const padB = Number(svg.dataset.padB);
  const w = Number(svg.dataset.w);
  const h = Number(svg.dataset.h);
  const minV = Number(svg.dataset.minV) || 0;
  const maxV = Number(svg.dataset.maxV) || 1;
  const spanV = Math.max(1, maxV - minV);
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const crossV = svg.querySelector("#trkCrossV");
  const dotAct = svg.querySelector("#trkDotAct");
  const dotCost = svg.querySelector("#trkDotCost");

  const tfName = series.tf === "daily" ? "전일 대비" : series.tf === "weekly" ? "전주 대비" : "전월 대비";

  const renderHudAt = (idx, showMarker = true) => {
    const p = pts[Math.max(0, Math.min(pts.length - 1, idx))];
    const pnlCls = p.pnlKrw > 1 ? "text-green" : p.pnlKrw < -1 ? "text-red" : "muted";
    const pnlSign = p.pnlKrw > 0 ? "+" : p.pnlKrw < 0 ? "-" : "";
    let deltaHtml = `<span class="muted" style="font-weight:700;">첫 기록</span>`;
    if (p.deltaKrw !== null) {
      const dCls = p.deltaKrw > 1 ? "text-green" : p.deltaKrw < -1 ? "text-red" : "muted";
      const dSign = p.deltaKrw > 0 ? "+" : p.deltaKrw < 0 ? "-" : "";
      deltaHtml = `<span class="${dCls} sensitive-num" style="font-weight:800;">${tfName} ${dSign}${fmtKrwCompact(Math.abs(p.deltaKrw))} (${p.deltaPct >= 0 ? "+" : ""}${p.deltaPct.toFixed(1)}%)</span>`;
    }

    hudEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
        <span style="font-weight:800; color:var(--text-strong);">${p.fullLabel}</span>
        ${deltaHtml}
      </div>
      <div style="font-size:11.5px; color:var(--muted); margin-top:3px;">
        총자산 <strong class="text-accent sensitive-num">${fmtKrw(p.actualKrw)}</strong>
        · 원금 <strong class="sensitive-num" style="color:var(--text);">${fmtKrwCompact(p.costKrw)}</strong>
        · 손익 <strong class="${pnlCls} sensitive-num">${pnlSign}${fmtKrwCompact(Math.abs(p.pnlKrw))} (${p.pnlPct >= 0 ? "+" : ""}${p.pnlPct.toFixed(1)}%)</strong>
      </div>
    `;

    if (showMarker && pts.length >= 2 && crossV && dotAct && dotCost) {
      const x = (padL + (idx / (pts.length - 1)) * plotW).toFixed(1);
      const yAct = (padT + plotH - ((p.actualKrw - minV) / spanV) * plotH).toFixed(1);
      const yCost = (padT + plotH - ((p.costKrw - minV) / spanV) * plotH).toFixed(1);
      crossV.setAttribute("x1", x);
      crossV.setAttribute("x2", x);
      crossV.setAttribute("visibility", "visible");
      dotAct.setAttribute("cx", x);
      dotAct.setAttribute("cy", yAct);
      dotAct.setAttribute("visibility", "visible");
      dotCost.setAttribute("cx", x);
      dotCost.setAttribute("cy", yCost);
      dotCost.setAttribute("visibility", "visible");
    }
  };

  renderHudAt(pts.length - 1, false);

  if (pts.length < 2) return;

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

/**
 * Manually upsert a past daily asset snapshot (YYYY-MM-DD).
 */
export function upsertManualDailySnapshot(dateStr, actualManwon, costManwon = null) {
  const cleanDate = String(dateStr || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    throw new Error("날짜 형식은 YYYY-MM-DD (예: 2026-12-31)로 입력해 주세요");
  }
  const valKrw = Math.max(0, Math.round(Number(actualManwon || 0) * 10000));
  if (valKrw <= 0) throw new Error("실제 총자산 금액(만원)을 입력해 주세요");
  const parsedCost = costManwon !== null && costManwon !== undefined && String(costManwon).trim() !== ""
    ? Math.max(0, Math.round(Number(costManwon) * 10000))
    : valKrw;

  ensureDailyLogMigrated();
  const entry = {
    date: cleanDate,
    actualKrw: valKrw,
    costKrw: parsedCost > 0 ? parsedCost : valKrw,
    pnlKrw: valKrw - (parsedCost > 0 ? parsedCost : valKrw),
    monthlyDivKrw: 0,
    fx: Math.round(state.fxRate || 1350),
    auto: false,
  };

  const idx = state.dailyAssetLog.findIndex((x) => x.date === cleanDate);
  if (idx >= 0) state.dailyAssetLog[idx] = { ...state.dailyAssetLog[idx], ...entry };
  else state.dailyAssetLog.push(entry);
  state.dailyAssetLog.sort((a, b) => a.date.localeCompare(b.date));

  // Keep monthly assetHistory in sync
  const ym = cleanDate.slice(0, 7);
  if (!Array.isArray(state.assetHistory)) state.assetHistory = [];
  const mIdx = state.assetHistory.findIndex((x) => x.ym === ym);
  if (mIdx < 0 || state.assetHistory[mIdx].date <= cleanDate) {
    const mEntry = { ym, date: cleanDate, actualKrw: valKrw, costKrw: entry.costKrw, monthlyDivKrw: 0, fx: entry.fx, auto: false };
    if (mIdx >= 0) state.assetHistory[mIdx] = mEntry;
    else state.assetHistory.push(mEntry);
    state.assetHistory.sort((a, b) => a.ym.localeCompare(b.ym));
  }

  saveLocalState();
  return entry;
}

/**
 * Delete a recorded daily snapshot by exact date (YYYY-MM-DD).
 */
export function deleteDailySnapshot(dateStr) {
  if (!Array.isArray(state.dailyAssetLog)) return;
  state.dailyAssetLog = state.dailyAssetLog.filter((x) => x.date !== dateStr);
  if (Array.isArray(state.assetHistory)) {
    const ym = String(dateStr || "").slice(0, 7);
    const sameMonthLeft = state.dailyAssetLog.filter((x) => x.date.startsWith(ym));
    if (sameMonthLeft.length === 0) {
      state.assetHistory = state.assetHistory.filter((x) => x.ym !== ym && x.date !== dateStr);
    } else {
      const latest = sameMonthLeft[sameMonthLeft.length - 1];
      const mIdx = state.assetHistory.findIndex((x) => x.ym === ym);
      if (mIdx >= 0) {
        state.assetHistory[mIdx] = {
          ym,
          date: latest.date,
          actualKrw: latest.actualKrw,
          costKrw: latest.costKrw,
          monthlyDivKrw: latest.monthlyDivKrw || 0,
          fx: latest.fx || Math.round(state.fxRate || 1350),
          auto: !!latest.auto,
        };
      }
    }
  }
  saveLocalState();
}
