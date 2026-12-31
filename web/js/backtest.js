/* Client-Side Multi-Year (3Y / 5Y / 10Y) QQQ + SCHD Smart DCA Portfolio Backtester */

import { fmtKrwCompact } from "./state.js";

const monthlyCache = {};

async function loadMonthlyBars(ticker) {
  if (monthlyCache[ticker]) return monthlyCache[ticker];
  const res = await fetch(`./data/charts/${encodeURIComponent(ticker)}.json`);
  if (!res.ok) throw new Error(`Chart HTTP ${res.status}`);
  const data = await res.json();
  const bars = (data.m && data.m.length ? data.m : data.w && data.w.length ? data.w : data.d || []).map((b) => ({
    ym: String(b.t).slice(0, 7),
    t: b.t,
    c: Number(b.c),
  }));
  // Deduplicate by YYYY-MM keeping last bar of month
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
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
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
 * Run a real historical monthly DCA backtest comparing:
 *  1) QQQ 100% Fixed DCA
 *  2) SCHD 100% Fixed DCA
 *  3) QQQ:SCHD Custom Mix Fixed DCA
 *  4) QQQ:SCHD Custom Mix Smart DCA (pullback/RSI multiplier + cash reserve)
 * Includes approximate dividend reinvestment (SCHD ~3.4%/yr, QQQ ~0.6%/yr).
 */
export async function runPortfolioBacktest({ years = 5, mixQqqPct = 60, monthlyKrw = 1000000 }) {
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
    throw new Error("백테스트에 필요한 기간 데이터가 부족합니다.");
  }

  const wQ = Math.max(0, Math.min(1, mixQqqPct / 100));
  const wS = 1 - wQ;
  const qqqDivMonthly = 0.006 / 12;   // ~0.6% annual yield (net)
  const schdDivMonthly = 0.030 / 12;  // ~3.0% annual yield (after 15% tax)

  let qOnlyShares = 0;
  let sOnlyShares = 0;
  let mixQ = 0, mixS = 0;
  let smartQ = 0, smartS = 0, smartReserve = 0;
  let totalInvested = 0;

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

    // Reinvest monthly dividend equivalent
    qOnlyShares *= 1 + qqqDivMonthly;
    sOnlyShares *= 1 + schdDivMonthly;
    mixQ *= 1 + qqqDivMonthly;
    mixS *= 1 + schdDivMonthly;
    smartQ *= 1 + qqqDivMonthly;
    smartS *= 1 + schdDivMonthly;

    totalInvested += monthlyKrw;

    // 1) QQQ 100% Fixed
    qOnlyShares += monthlyKrw / qqq;
    // 2) SCHD 100% Fixed
    sOnlyShares += monthlyKrw / schd;
    // 3) Mixed Fixed
    mixQ += (monthlyKrw * wQ) / qqq;
    mixS += (monthlyKrw * wS) / schd;

    // 4) Mixed Smart DCA (52w/12m drawdown + 6m RSI multiplier + reserve pool)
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

    qCurve.push(qOnlyShares * qqq);
    sCurve.push(sOnlyShares * schd);
    mixCurve.push(mixQ * qqq + mixS * schd);
    smartCurve.push(smartQ * qqq + smartS * schd + smartReserve);
  }

  const yrsActual = series.length / 12;
  const summarize = (name, curve, color) => {
    const finalVal = curve[curve.length - 1] || 0;
    const retPct = totalInvested > 0 ? ((finalVal - totalInvested) / totalInvested) * 100 : 0;
    const cagrPct =
      totalInvested > 0 && finalVal > 0 && yrsActual > 0
        ? (Math.pow(finalVal / totalInvested, 1 / yrsActual) - 1) * 100
        : 0;
    // Use normalized wealth ratio (value / cumulative invested) for fair DCA drawdown
    const ratios = curve.map((v, idx) => v / ((idx + 1) * monthlyKrw));
    const mddPct = calcMaxDrawdown(ratios);
    return {
      name,
      color,
      finalVal,
      retPct,
      cagrPct,
      mddPct,
      curve,
    };
  };

  return {
    startYm: series[0].ym,
    endYm: series[series.length - 1].ym,
    months: series.length,
    totalInvested,
    strategies: {
      smart: summarize(`스마트 혼합 (${mixQqqPct}:${100 - mixQqqPct})`, smartCurve, "#2962ff"),
      mix: summarize(`정액 혼합 (${mixQqqPct}:${100 - mixQqqPct})`, mixCurve, "#089981"),
      qqq: summarize("QQQ 100%", qCurve, "#ab47bc"),
      schd: summarize("SCHD 100%", sCurve, "#ff9800"),
    },
  };
}

export function renderBacktestSvg(result) {
  const { strategies, startYm, endYm } = result;
  const list = [strategies.qqq, strategies.schd, strategies.mix, strategies.smart];
  const allVals = list.flatMap((s) => s.curve);
  const minV = 0;
  const maxV = Math.max(...allVals, 1) * 1.05;
  const w = 340;
  const h = 150;
  const padL = 46, padR = 8, padT = 12, padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const n = Math.max(2, strategies.smart.curve.length);

  const toPath = (curve) =>
    curve
      .map((v, i) => {
        const x = padL + (i / (n - 1)) * plotW;
        const y = padT + plotH - ((v - minV) / (maxV - minV)) * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

  const gridLines = [0.25, 0.5, 0.75, 1.0]
    .map((f) => {
      const y = (padT + plotH * (1 - f)).toFixed(1);
      const lbl = fmtKrwCompact(maxV * f);
      return `
        <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(42,46,57,0.75)" stroke-dasharray="2 3"/>
        <text x="${padL - 4}" y="${Number(y) + 3}" text-anchor="end" fill="#787b86" font-size="8.5">${lbl}</text>
      `;
    })
    .join("");

  const polylines = list
    .map((s) => {
      const sw = s === strategies.smart ? 2.2 : 1.5;
      const dash = s === strategies.mix ? 'stroke-dasharray="4 2"' : "";
      return `<polyline fill="none" stroke="${s.color}" stroke-width="${sw}" ${dash} points="${toPath(s.curve)}"/>`;
    })
    .join("");

  return `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" style="display:block;">
      ${gridLines}
      ${polylines}
      <text x="${padL}" y="${h - 5}" fill="#787b86" font-size="9">${startYm}</text>
      <text x="${w - padR}" y="${h - 5}" text-anchor="end" fill="#787b86" font-size="9">${endYm}</text>
    </svg>
  `;
}
