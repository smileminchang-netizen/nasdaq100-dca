/* Client-Side Future Asset Projection Simulator (2027 -> 2030/2032/2037)
 * Replays real historical 3Y/5Y/10Y monthly return & drawdown paths of QQQ & SCHD
 * onto the forward timeline starting from today, with interactive legend highlight & drag HUD.
 */

import { fmtKrwCompact, isDarkActive } from "./state.js";
import { currentYm, addMonthsYm } from "./tracker.js?v=26";

const monthlyCache = {};

async function loadMonthlyBars(ticker) {
  if (monthlyCache[ticker]) return monthlyCache[ticker];
  const res = await fetch(`./data/charts/${encodeURIComponent(ticker)}.json?v=5y`);
  if (!res.ok) throw new Error(`Chart HTTP ${res.status}`);
  const data = await res.json();
  const bars = (data.m && data.m.length ? data.m : data.w && data.w.length ? data.w : data.d || []).map((b) => ({
    ym: String(b.t).slice(0, 7),
    t: b.t,
    c: Number(b.c),
  }));
  const byYm = {};
  bars.forEach((b) => {
    if (b.c > 0) byYm[b.ym] = b;
  });
  const sorted = Object.values(byYm).sort((a, b) => a.ym.localeCompare(b.ym));
  monthlyCache[ticker] = sorted;
  return sorted;
}

function calcRsiFromCloses(closes, period = 6) {
  if (closes.length < period + 1) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += -diff;
  }
  if (losses === 0) return 100;
  return 100 - 100 / (1 + gains / losses);
}

function calcMaxDrawdown(values) {
  let peak = 0;
  let mdd = 0;
  for (const v of values) {
    if (v > peak) peak = v;
    if (peak > 0) {
      const dd = ((v - peak) / peak) * 100;
      if (dd < mdd) mdd = dd;
    }
  }
  return mdd;
}

/**
 * Forward Projection Simulator:
 * Takes the real historical monthly return path of QQQ & SCHD over the last N years
 * and replays it forward starting from the current month (e.g. 2027-01 -> 2037-01).
 * Clearly separates Total Principal + Projected Profit = Final Projected Value.
 */
export async function runPortfolioBacktest({ years = 10, mixQqqPct = 60, initialKrw = 0, monthlyKrw = 1000000 }) {
  const [qqqBars, schdBars] = await Promise.all([loadMonthlyBars("QQQ"), loadMonthlyBars("SCHD")]);
  const schdByYm = Object.fromEntries(schdBars.map((b) => [b.ym, b.c]));

  const aligned = [];
  qqqBars.forEach((b) => {
    if (schdByYm[b.ym]) {
      aligned.push({ ym: b.ym, qqq: b.c, schd: schdByYm[b.ym] });
    }
  });

  const needMonths = Math.max(12, Math.round(years * 12));
  const series = aligned.slice(-needMonths);
  if (series.length < 12) {
    throw new Error("시뮬레이션에 필요한 과거 데이터가 부족합니다.");
  }

  const wQ = Math.max(0, Math.min(1, mixQqqPct / 100));
  const wS = 1 - wQ;
  const qqqDivMonthly = 0.006 / 12;
  const schdDivMonthly = 0.030 / 12;

  const initCap = Math.max(0, Number(initialKrw) || 0);
  const firstQ = series[0].qqq;
  const firstS = series[0].schd;

  let qOnlyShares = initCap > 0 ? initCap / firstQ : 0;
  let sOnlyShares = initCap > 0 ? initCap / firstS : 0;
  let mixQ = initCap > 0 ? (initCap * wQ) / firstQ : 0;
  let mixS = initCap > 0 ? (initCap * wS) / firstS : 0;
  let smartQ = mixQ;
  let smartS = mixS;
  let smartReserve = 0;
  let totalInvested = initCap;

  const startFutureYm = currentYm();
  const futureYms = [];
  const principalCurve = [];
  const qCurve = [];
  const sCurve = [];
  const mixCurve = [];
  const smartCurve = [];
  const qHist = [];
  const sHist = [];

  for (let i = 0; i < series.length; i++) {
    const { qqq, schd } = series[i];
    qHist.push(qqq);
    sHist.push(schd);

    qOnlyShares *= 1 + qqqDivMonthly;
    sOnlyShares *= 1 + schdDivMonthly;
    mixQ *= 1 + qqqDivMonthly;
    mixS *= 1 + schdDivMonthly;
    smartQ *= 1 + qqqDivMonthly;
    smartS *= 1 + schdDivMonthly;

    totalInvested += monthlyKrw;

    qOnlyShares += monthlyKrw / qqq;
    sOnlyShares += monthlyKrw / schd;
    mixQ += (monthlyKrw * wQ) / qqq;
    mixS += (monthlyKrw * wS) / schd;

    const qPeak = Math.max(...qHist.slice(-12));
    const sPeak = Math.max(...sHist.slice(-12));
    const qDd = qPeak > 0 ? (qqq - qPeak) / qPeak : 0;
    const sDd = sPeak > 0 ? (schd - sPeak) / sPeak : 0;
    const qRsi = calcRsiFromCloses(qHist, 6);
    const sRsi = calcRsiFromCloses(sHist, 6);

    const getMult = (dd, rsi) => {
      if (dd <= -0.18 || (dd <= -0.12 && rsi <= 38)) return 2.0;
      if (dd <= -0.08 || rsi <= 42) return 1.5;
      if (dd > -0.015 && rsi >= 72) return 0.5;
      return 1.0;
    };

    const desiredQ = monthlyKrw * wQ * getMult(qDd, qRsi);
    const desiredS = monthlyKrw * wS * getMult(sDd, sRsi);
    const desiredTot = desiredQ + desiredS;
    const avail = monthlyKrw + smartReserve;
    const scale = desiredTot > avail && desiredTot > 0 ? avail / desiredTot : 1.0;
    const spendQ = desiredQ * scale;
    const spendS = desiredS * scale;
    smartReserve = Math.max(0, avail - (spendQ + spendS));
    smartQ += spendQ / qqq;
    smartS += spendS / schd;

    futureYms.push(addMonthsYm(startFutureYm, i));
    principalCurve.push(Math.round(totalInvested));
    qCurve.push(Math.round(qOnlyShares * qqq));
    sCurve.push(Math.round(sOnlyShares * schd));
    mixCurve.push(Math.round(mixQ * qqq + mixS * schd));
    smartCurve.push(Math.round(smartQ * qqq + smartS * schd + smartReserve));
  }

  const yrsActual = series.length / 12;
  const qqqNetYieldAnnual = 0.0051;  // ~0.6% gross * 0.85 after US 15% withholding tax
  const schdNetYieldAnnual = 0.0298; // ~3.5% gross * 0.85 after US 15% withholding tax
  const lastQ = series[series.length - 1].qqq;
  const lastS = series[series.length - 1].schd;

  const summarize = (key, name, curve, color, endQVal, endSVal) => {
    const finalVal = curve[curve.length - 1] || 0;
    const profitKrw = Math.round(finalVal - totalInvested);
    const retPct = totalInvested > 0 ? (profitKrw / totalInvested) * 100 : 0;
    const cagrPct =
      totalInvested > 0 && finalVal > 0 && yrsActual > 0
        ? (Math.pow(finalVal / totalInvested, 1 / yrsActual) - 1) * 100
        : 0;
    const ratios = curve.map((v, idx) => (principalCurve[idx] > 0 ? v / principalCurve[idx] : 1));
    const mddPct = calcMaxDrawdown(ratios);
    const endMonthlyDivNetKrw = Math.round((endQVal * qqqNetYieldAnnual + endSVal * schdNetYieldAnnual) / 12);
    return {
      key,
      name,
      color,
      principalKrw: Math.round(totalInvested),
      profitKrw,
      finalVal: Math.round(finalVal),
      endMonthlyDivNetKrw,
      retPct,
      cagrPct,
      mddPct,
      curve,
    };
  };

  return {
    startYm: futureYms[0],
    endYm: futureYms[futureYms.length - 1],
    histBasisStart: series[0].ym,
    histBasisEnd: series[series.length - 1].ym,
    months: series.length,
    futureYms,
    principalCurve,
    totalInvested: Math.round(totalInvested),
    strategies: {
      smart: summarize("smart", `스마트 혼합 (${mixQqqPct}:${100 - mixQqqPct})`, smartCurve, "#2563eb", smartQ * lastQ, smartS * lastS),
      mix: summarize("mix", `정액 혼합 (${mixQqqPct}:${100 - mixQqqPct})`, mixCurve, "#059669", mixQ * lastQ, mixS * lastS),
      qqq: summarize("qqq", "QQQ 100%", qCurve, "#7c3aed", qOnlyShares * lastQ, 0),
      schd: summarize("schd", "SCHD 100%", sCurve, "#d97706", 0, sOnlyShares * lastS),
    },
  };
}

/**
 * Render Future Projection SVG with interactive Legend Focus highlighting & Crosshair elements.
 */
export function renderBacktestSvg(result, focusKey = null) {
  const { strategies, principalCurve, startYm, endYm } = result;
  const list = [strategies.qqq, strategies.schd, strategies.mix, strategies.smart];
  const allVals = [...list.flatMap((s) => s.curve), ...principalCurve];
  const minV = 0;
  const maxV = Math.max(...allVals, 1) * 1.06;
  const w = 340;
  const h = 166;
  const padL = 48, padR = 10, padT = 12, padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const n = Math.max(2, strategies.smart.curve.length);

  const xOf = (i) => padL + (i / (n - 1)) * plotW;
  const yOf = (v) => padT + plotH - ((v - minV) / (maxV - minV)) * plotH;
  const toPath = (curve) => curve.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");

  const gridCol = isDarkActive() ? "#2a3340" : "#e2e8f0";
  const txtCol = isDarkActive() ? "#8b95a5" : "#6b7684";
  const dotStroke = isDarkActive() ? "#161b22" : "#ffffff";
  const crossCol = isDarkActive() ? "rgba(243,245,248,0.45)" : "rgba(25,31,40,0.35)";

  const gridLines = [0.25, 0.5, 0.75, 1.0]
    .map((f) => {
      const y = (padT + plotH * (1 - f)).toFixed(1);
      const lbl = fmtKrwCompact(maxV * f);
      return `
        <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="${gridCol}" stroke-dasharray="2 3"/>
        <text x="${padL - 4}" y="${Number(y) + 3}" text-anchor="end" fill="${txtCol}" font-size="9" font-weight="600">${lbl}</text>
      `;
    })
    .join("");

  // Draw non-focused lines first, then focused line on top with subtle shaded area
  const ordered = focusKey
    ? [...list.filter((s) => s.key !== focusKey), ...list.filter((s) => s.key === focusKey)]
    : list;

  const polylines = ordered
    .map((s) => {
      const isFocused = focusKey === s.key;
      const isDimmed = !!focusKey && !isFocused;
      const sw = isFocused ? 3.0 : isDimmed ? 1.2 : s.key === "smart" ? 2.2 : 1.6;
      const op = isDimmed ? 0.16 : 1;
      const dash = s.key === "mix" && !isFocused ? 'stroke-dasharray="4 2"' : "";
      const ptsStr = toPath(s.curve);
      let areaHtml = "";
      if (isFocused) {
        const areaPts = `${xOf(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${ptsStr} ${xOf(n - 1).toFixed(1)},${(padT + plotH).toFixed(1)}`;
        areaHtml = `<polygon points="${areaPts}" fill="${s.color}" opacity="0.11"/>`;
      }
      return `${areaHtml}<polyline fill="none" stroke="${s.color}" stroke-width="${sw}" opacity="${op}" ${dash} points="${ptsStr}"/>`;
    })
    .join("");

  const activeStrat = strategies[focusKey] || strategies.smart;

  return `
    <svg id="btSvgEl" viewBox="0 0 ${w} ${h}" width="100%" height="${h}" style="display:block; touch-action:none; cursor:crosshair; user-select:none;"
      data-pad-l="${padL}" data-pad-r="${padR}" data-pad-t="${padT}" data-pad-b="${padB}" data-w="${w}" data-h="${h}" data-max-v="${maxV}">
      ${gridLines}
      <polyline fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="3 3" points="${toPath(principalCurve)}"/>
      ${polylines}
      <line id="btCrossV" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" stroke="${crossCol}" stroke-width="1.2" stroke-dasharray="3 2" visibility="hidden"/>
      <circle id="btDotMain" cx="0" cy="0" r="4.5" fill="${activeStrat.color}" stroke="${dotStroke}" stroke-width="1.8" visibility="hidden"/>
      <circle id="btDotPrin" cx="0" cy="0" r="3.8" fill="#64748b" stroke="${dotStroke}" stroke-width="1.5" visibility="hidden"/>
      <text x="${padL}" y="${h - 5}" fill="${txtCol}" font-size="9.5" font-weight="600">${startYm}</text>
      <text x="${w - padR}" y="${h - 5}" text-anchor="end" fill="${txtCol}" font-size="9.5" font-weight="600">${endYm} (예측)</text>
    </svg>
  `;
}

/**
 * Attach touch & mouse drag scrubbing to Future Projection SVG chart.
 */
export function attachBacktestScrub(chartContainer, hudEl, result, focusKey = null) {
  if (!chartContainer || !hudEl || !result || !result.futureYms || result.futureYms.length < 2) return;
  const svg = chartContainer.querySelector("#btSvgEl");
  if (!svg) return;

  const yms = result.futureYms;
  const prin = result.principalCurve;
  const activeStrat = result.strategies[focusKey] || result.strategies.smart;
  const padL = Number(svg.dataset.padL);
  const padR = Number(svg.dataset.padR);
  const padT = Number(svg.dataset.padT);
  const padB = Number(svg.dataset.padB);
  const w = Number(svg.dataset.w);
  const h = Number(svg.dataset.h);
  const maxV = Number(svg.dataset.maxV) || 1;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const crossV = svg.querySelector("#btCrossV");
  const dotMain = svg.querySelector("#btDotMain");
  const dotPrin = svg.querySelector("#btDotPrin");

  const renderHudAt = (idx, showMarker = true) => {
    const i = Math.max(0, Math.min(yms.length - 1, idx));
    const val = activeStrat.curve[i];
    const pVal = prin[i];
    const gain = val - pVal;
    const pct = pVal > 0 ? (gain / pVal) * 100 : 0;
    const gainCls = gain >= 0 ? "text-green" : "text-red";

    const blendedYield =
      activeStrat.key === "schd"
        ? 0.0298
        : activeStrat.key === "qqq"
        ? 0.0051
        : activeStrat.endMonthlyDivNetKrw && activeStrat.finalVal > 0
        ? (activeStrat.endMonthlyDivNetKrw * 12) / activeStrat.finalVal
        : 0.015;
    const estMonDiv = Math.round((val * blendedYield) / 12);

    hudEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
        <span style="font-weight:800; color:var(--text-strong);">${yms[i]} <span style="color:${activeStrat.color}; font-size:11.5px;">· ${activeStrat.name}</span></span>
        <span class="${gainCls} sensitive-num" style="font-weight:800;">수익 ${gain >= 0 ? "+" : "-"}${fmtKrwCompact(Math.abs(gain))} (${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%)</span>
      </div>
      <div style="font-size:11.5px; color:var(--muted); margin-top:3px;">
        원금 <strong class="sensitive-num" style="color:var(--text);">${fmtKrwCompact(pVal)}</strong>
        → 평가금 <strong class="sensitive-num" style="color:var(--text-strong);">${fmtKrwCompact(val)}</strong>
        · 예상 월배당(세후) <strong class="text-green sensitive-num">${fmtKrwCompact(estMonDiv)}</strong>
      </div>
    `;

    if (showMarker && crossV && dotMain && dotPrin) {
      const x = (padL + (i / (yms.length - 1)) * plotW).toFixed(1);
      const yMain = (padT + plotH - (val / maxV) * plotH).toFixed(1);
      const yPrin = (padT + plotH - (pVal / maxV) * plotH).toFixed(1);
      crossV.setAttribute("x1", x);
      crossV.setAttribute("x2", x);
      crossV.setAttribute("visibility", "visible");
      dotMain.setAttribute("cx", x);
      dotMain.setAttribute("cy", yMain);
      dotMain.setAttribute("visibility", "visible");
      dotPrin.setAttribute("cx", x);
      dotPrin.setAttribute("cy", yPrin);
      dotPrin.setAttribute("visibility", "visible");
    }
  };

  renderHudAt(yms.length - 1, false);

  const handleX = (clientX) => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((clientX - rect.left) / rect.width) * w;
    const ratio = Math.max(0, Math.min(1, (svgX - padL) / plotW));
    renderHudAt(Math.round(ratio * (yms.length - 1)), true);
  };

  svg.onmousemove = (e) => handleX(e.clientX);
  svg.onmousedown = (e) => handleX(e.clientX);
  svg.ontouchstart = (e) => {
    if (e.touches && e.touches.length === 1) {
      if (e.cancelable) e.preventDefault();
      handleX(e.touches[0].clientX);
    }
  };
  svg.ontouchmove = (e) => {
    if (e.touches && e.touches.length === 1) {
      if (e.cancelable) e.preventDefault();
      handleX(e.touches[0].clientX);
    }
  };
}
