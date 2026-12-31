/* Insights Renderer — wires analytics.js + calculators.js into the 4-tab UI (zero paid API) */

import { state, saveLocalState, getFx, fmtKrw, fmtKrwCompact, fmtUsd, showToast, isDarkActive } from "./state.js";
import { getUnifiedTrackableMap, computeAllocationKrw } from "./scoring.js?v=23";
import {
  computeAttributionAndLedger,
  computeXirrAndTwr,
  computeShadowBenchmarks,
  computeLookThroughOverlap,
  computePortfolioXRay,
  runCrashStressTest,
  computeMultiHorizonMovers,
  buildIntegratedEventCalendar,
} from "./analytics.js";
import {
  buildSpiderwebOrders,
  computeAvgCostSimulation,
  computeTaxLossHarvesting,
  computeAccountLocationCoach,
  computePensionIsaBenefit,
  computeDividendSuite,
  computeFireGlidepath,
  exportMonthlyReportCardPng,
} from "./calculators.js?v=23";
import { CRASH_SCENARIOS } from "./etf_holdings.js";

let ctx = null;
let bound = false;
let benchSeq = 0;

const $ = (id) => document.getElementById(id);
const sgn = (v) => (v > 0 ? "+" : v < 0 ? "-" : "");
const clsOf = (v) => (v > 0.5 ? "text-green" : v < -0.5 ? "text-red" : "muted");
const sKrw = (v) => `${sgn(v)}${fmtKrw(Math.abs(v))}`;
const sKrwC = (v) => `${sgn(v)}${fmtKrwCompact(Math.abs(v))}`;
const sPct = (v, d = 1) => `${Number(v) >= 0 ? "+" : ""}${Number(v || 0).toFixed(d)}%`;
const empty = (msg) => `<div class="muted" style="font-size:12.5px; text-align:center; padding:14px;">${msg}</div>`;

function setVal(id, v) {
  const el = $(id);
  if (el && document.activeElement !== el) {
    if (el.type === "checkbox") el.checked = !!v;
    else el.value = v ?? "";
  }
}

// ---------------------------------------------------------------------------
// Master entry (called from renderPortfolioAndCalendar every render)
// ---------------------------------------------------------------------------
export function renderInsights(c) {
  const fx = getFx();
  const attr = computeAttributionAndLedger(c.allItems, state);
  const perf = computeXirrAndTwr(c.allItems, attr, state);
  const look = computeLookThroughOverlap(c.allItems);
  const xray = computePortfolioXRay(c.allItems, look, state, c.evaluated, c.etfs);
  ctx = { ...c, fx, attr, perf, look, xray, bench: ctx?.bench || null };

  syncStaticInputs();
  renderAttribution();
  renderPerformance();
  renderBenchmarkAsync();
  renderXRay();
  renderLookThrough();
  renderStress();
  renderMovers();
  renderCalendar();
  renderFxBand();
  renderSpiderweb();
  renderAvgCalc(true);
  renderTaxHarvest();
  renderAccountCoach();
  renderPensionIsa();
  renderHealthInsurance();
  renderDividendSuite();
  renderFire();
  bindOnce();
}

function syncStaticInputs() {
  setVal("fxCohortSelect", state.fxCohortPreset);
  setVal("customAvgFxInput", state.customAvgFx);
  const cw = $("customAvgFxWrap");
  if (cw) cw.style.display = state.fxCohortPreset === "custom" ? "block" : "none";
  setVal("manualCumDivInput", state.manualCumDivManwon);
  setVal("manualRealizedInput", state.manualRealizedManwon || "");
  setVal("cgtRealizedInput", state.cgtRealizedYtdManwon || "");
  setVal("pensionInput", state.pensionPaidManwon);
  setVal("irpInput", state.irpPaidManwon);
  setVal("isaInput", state.isaPaidManwon);
  setVal("highIncomeCheck", state.highIncomeTax);
  setVal("fireSaveInput", state.fireMonthlySaveManwon);
  setVal("fireCagrInput", state.fireGrowthCagrPct);
  setVal("fireYieldInput", state.fireRetireYieldPct);
  setVal("fireTargetInput", state.fireTargetMonthlyManwon);
  setVal("calMineToggle", state.calOnlyMine);
  document.querySelectorAll("[data-mh-yr]").forEach((b) => b.classList.toggle("active", b.dataset.mhYr === state.moverHorizon));
  document.querySelectorAll("[data-spider]").forEach((b) => b.classList.toggle("active", b.dataset.spider === state.spiderMode));
}

// ---------------------------------------------------------------------------
// Tab 1 · 성과 분석
// ---------------------------------------------------------------------------
function renderAttribution() {
  const el = $("attrBody");
  if (!el) return;
  const a = ctx.attr;
  if (a.currentValKrw <= 0) {
    el.innerHTML = empty("보유 자산을 등록하면 주가 · 환율 · 배당 3요인 수익 분해가 표시됩니다.");
    return;
  }
  const parts = [
    { k: "주가 손익", v: a.priceGainKrw, c: "#2563eb" },
    { k: "환차 손익", v: a.fxGainKrw, c: "#7c3aed" },
    { k: "누적 배당", v: a.cumDivKrw, c: "#059669" },
    { k: "실현 손익", v: a.realizedKrw, c: "#d97706" },
  ];
  const absSum = parts.reduce((s, p) => s + Math.abs(p.v), 0) || 1;
  const bar = parts
    .filter((p) => Math.abs(p.v) > 0)
    .map((p) => `<div style="width:${(Math.abs(p.v) / absSum) * 100}%; background:${p.c}; opacity:${p.v < 0 ? 0.4 : 1};"></div>`)
    .join("");
  const fxDelta = a.curFx - a.avgEntryFx;

  el.innerHTML = `
    <div class="xray-score-box">
      <div>
        <div class="macro-label">평생 누적 Total Return (미실현 + 실현 + 배당)</div>
        <div class="xray-num sensitive-num ${clsOf(a.lifetimeTotalReturnKrw)}">${sKrw(a.lifetimeTotalReturnKrw)}</div>
        <div class="price-sub sensitive-num">실질 원금 ${fmtKrw(a.truePrincipalKrw)} (매수 당시 환율 기준)</div>
      </div>
      <div style="text-align:right;">
        <div class="${clsOf(a.lifetimeReturnPct)}" style="font-size:22px; font-weight:800;">${sPct(a.lifetimeReturnPct, 2)}</div>
      </div>
    </div>
    <div class="breadth-bar" style="height:10px;">${bar}</div>
    <div class="attr-stack-row" style="grid-template-columns:repeat(2,1fr);">
      ${parts
        .map(
          (p) => `
        <div class="attr-cell">
          <div class="macro-label"><span style="color:${p.c};">●</span> ${p.k}</div>
          <div class="sensitive-num ${clsOf(p.v)}" style="font-size:15px; font-weight:800; margin-top:3px;">${sKrw(p.v)}</div>
        </div>`
        )
        .join("")}
    </div>
    ${
      a.usItemCount > 0
        ? `<div class="bt-box" style="margin-bottom:0; font-size:12px; line-height:1.55;">
            미국 자산 평균 매수 환율 <strong>₩${a.avgEntryFx.toLocaleString()}</strong> → 현재 <strong>₩${a.curFx.toLocaleString()}</strong>
            (<span class="${clsOf(fxDelta)}">${fxDelta >= 0 ? "+" : ""}${fxDelta.toFixed(1)}원</span>)<br/>
            <span class="muted">환율 산정 방식: ${a.primaryFxSource} · 누적 배당 ${
              state.manualCumDivManwon !== "" && state.manualCumDivManwon !== null ? "직접 입력값" : "보유기간 기준 자동 추정"
            }</span>
          </div>`
        : ""
    }
  `;
}

function renderPerformance() {
  const el = $("perfBody");
  if (!el) return;
  const p = ctx.perf;
  if (ctx.attr.currentValKrw <= 0) {
    el.innerHTML = empty("보유 자산이 있어야 XIRR · TWR을 계산할 수 있습니다.");
    return;
  }
  el.innerHTML = `
    <div class="alloc-summary" style="grid-template-columns:repeat(2,1fr); margin-bottom:8px;">
      <div>
        <div class="macro-label">XIRR (금액가중 · 연환산)</div>
        <div class="macro-val ${clsOf(p.xirrPct)}" style="font-size:19px;">${sPct(p.xirrPct, 2)}</div>
        <div class="price-sub">언제 얼마를 넣었는지 반영한 내 실력</div>
      </div>
      <div>
        <div class="macro-label">TWR (시간가중 누적)</div>
        <div class="macro-val ${clsOf(p.twrPct)}" style="font-size:19px;">${sPct(p.twrPct, 2)}</div>
        <div class="price-sub">입출금 영향을 뺀 종목 선택 성과</div>
      </div>
    </div>
    <div class="muted" style="font-size:11.5px;">산정 근거: ${p.basis}</div>
  `;
}

async function renderBenchmarkAsync() {
  const el = $("benchBody");
  if (!el) return;
  if (ctx.attr.currentValKrw <= 0) {
    el.innerHTML = "";
    return;
  }
  const seq = ++benchSeq;
  if (!ctx.bench) el.innerHTML = empty("VOO · QQQ 동시 적립 시뮬레이션 계산 중...");
  const res = await computeShadowBenchmarks(ctx.allItems, ctx.attr, state);
  if (seq !== benchSeq) return;
  ctx.bench = res;
  if (!res) {
    el.innerHTML = empty("벤치마크 차트 데이터를 불러오지 못했습니다.");
    return;
  }
  const rows = [
    { k: "내 포트폴리오", v: res.myValKrw, r: res.myRetPct, c: "#2563eb", bold: true },
    { k: "VOO(S&P500)만 적립", v: res.vooValKrw, r: res.vooRetPct, c: "#059669" },
    { k: "QQQ(나스닥100)만 적립", v: res.qqqValKrw, r: res.qqqRetPct, c: "#7c3aed" },
  ];
  const maxV = Math.max(...rows.map((x) => x.v), 1);
  el.innerHTML = `
    <div style="font-size:12px; color:var(--muted); margin:10px 0 8px;">
      같은 원금 ${fmtKrwCompact(res.principalKrw)}을 ${res.startYm}~${res.endYm} (${res.months}개월) 동안 매달 나눠 넣었다면
    </div>
    ${rows
      .map(
        (r) => `
      <div class="bar-row">
        <div class="bar-head">
          <span style="${r.bold ? "font-weight:800; color:var(--text-strong);" : ""}"><span style="color:${r.c};">●</span> ${r.k}</span>
          <span><strong class="sensitive-num">${fmtKrwCompact(r.v)}</strong> <span class="${clsOf(r.r)}" style="font-weight:700;">${sPct(r.r)}</span></span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${(r.v / maxV) * 100}%; background:${r.c};"></div></div>
      </div>`
      )
      .join("")}
    <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:4px;">
      <span class="badge ${res.alphaVsVooPct >= 0 ? "badge-15" : "badge-00"}">VOO 대비 ${res.alphaVsVooPct >= 0 ? "+" : ""}${res.alphaVsVooPct}%p</span>
      <span class="badge ${res.alphaVsQqqPct >= 0 ? "badge-15" : "badge-00"}">QQQ 대비 ${res.alphaVsQqqPct >= 0 ? "+" : ""}${res.alphaVsQqqPct}%p</span>
    </div>
  `;
}

function renderXRay() {
  const el = $("xrayBody");
  if (!el) return;
  const x = ctx.xray;
  if (!x.rules.length) {
    el.innerHTML = empty(x.prescriptions[0]);
    return;
  }
  const scoreCls = x.score >= 76 ? "text-green" : x.score >= 62 ? "text-amber" : "text-red";
  el.innerHTML = `
    <div class="xray-score-box">
      <div>
        <div class="macro-label">종합 건강 점수</div>
        <div class="xray-num ${scoreCls}">${x.score}<span style="font-size:14px; color:var(--muted);"> / 100</span></div>
      </div>
      <span class="badge ${x.score >= 76 ? "badge-15" : x.score >= 62 ? "badge-05" : "badge-00"}" style="font-size:13px; padding:6px 12px;">${x.grade}</span>
    </div>
    ${x.rules
      .map((r) => {
        const pct = (r.pts / r.max) * 100;
        const col = pct >= 80 ? "var(--up)" : pct >= 55 ? "var(--amber)" : "var(--down)";
        return `
        <div class="bar-row">
          <div class="bar-head"><span>${r.label} <span class="muted" style="font-size:11px;">${r.detail}</span></span><strong>${r.pts}/${r.max}</strong></div>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%; background:${col};"></div></div>
        </div>`;
      })
      .join("")}
    <div style="margin-top:10px;">
      ${x.prescriptions.map((p) => `<div class="coach-item" style="margin-bottom:6px;">${p}</div>`).join("")}
    </div>
  `;
}

function renderLookThrough() {
  const el = $("lookBody");
  if (!el) return;
  const l = ctx.look;
  if (!l.exposures.length) {
    el.innerHTML = empty("ETF와 개별주를 보유하면 실질 종목 노출도가 계산됩니다.");
    return;
  }
  const maxPct = Math.max(...l.exposures.map((e) => e.pct), 1);
  el.innerHTML = `
    <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px;">
      <span class="badge badge-10">상위 3개 기업 실질 비중 ${l.top3Pct}%</span>
      <span class="badge ${l.overlapCount > 0 ? "badge-05" : "badge-15"}">중복 노출 ${l.overlapCount}개 기업</span>
    </div>
    ${l.exposures
      .map(
        (e) => `
      <div class="bar-row">
        <div class="bar-head">
          <span><strong>${e.label}</strong>${e.label !== e.ticker ? ` <span class="muted" style="font-size:11px;">${e.ticker}</span>` : ""}
            ${e.sourceCount >= 2 ? `<span class="etf-cat-pill" style="background:var(--amber-bg); color:var(--amber-strong);">${e.sourceCount}곳 중복</span>` : ""}</span>
          <strong>${e.pct}%</strong>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${(e.pct / maxPct) * 100}%; background:${e.sourceCount >= 2 ? "var(--amber)" : "var(--blue)"};"></div></div>
        <div class="muted sensitive-num" style="font-size:10.5px; margin-top:3px;">${fmtKrwCompact(e.totalKrw)} · ${e.sources.slice(0, 4).join(" + ")}</div>
      </div>`
      )
      .join("")}
    <div class="muted" style="font-size:10.5px; margin-top:6px;">ETF 상위 10개 구성종목 비중(근사치) 기준 · 나머지는 분산 종목으로 처리</div>
  `;
}

function renderStress() {
  const row = $("crashRow");
  const el = $("crashBody");
  if (!row || !el) return;
  row.innerHTML = Object.values(CRASH_SCENARIOS)
    .map((s) => `<button class="chip ${state.crashScenario === s.id ? "active" : ""}" data-crash="${s.id}" type="button">${s.name.split(" ")[0]} ${s.name.split(" ")[1] || ""}</button>`)
    .join("");
  const r = runCrashStressTest(state.crashScenario, ctx.allItems, state, ctx.evaluated, ctx.etfs);
  if (!r) {
    el.innerHTML = empty("보유 자산을 등록하면 위기 대입 시뮬레이션이 실행됩니다.");
    return;
  }
  el.innerHTML = `
    <div class="bt-box" style="font-size:12px; line-height:1.55;"><strong>${r.scenario.name}</strong><br/><span class="muted">${r.scenario.desc}</span></div>
    <div class="alloc-summary">
      <div><div class="macro-label">위기 전</div><div class="macro-val sensitive-num" style="font-size:14px;">${fmtKrwCompact(r.totalBeforeKrw)}</div></div>
      <div><div class="macro-label">최저점 예상</div><div class="macro-val text-red sensitive-num" style="font-size:14px;">${fmtKrwCompact(r.totalAfterKrw)}</div></div>
      <div><div class="macro-label">최대 낙폭</div><div class="macro-val text-red" style="font-size:14px;">${r.totalDropPct}%</div><div class="price-sub sensitive-num">${sKrwC(r.totalDropKrw)}</div></div>
    </div>
    ${r.worstItems
      .map(
        (w) => `
      <div class="timeline-item">
        <span style="font-size:12.5px; font-weight:700;">${w.title}</span>
        <span class="sensitive-num" style="font-size:12px;"><span class="${clsOf(w.pct)}" style="font-weight:800;">${sPct(w.pct)}</span> <span class="muted">${sKrwC(w.deltaKrw)}</span></span>
      </div>`
      )
      .join("")}
    <div class="coach-item ${r.totalDropPct > -20 ? "good" : "medium"}" style="margin-top:10px;">
      환율 · 방어자산 쿠션 효과 <strong class="sensitive-num">+${fmtKrwCompact(r.cushionSavedKrw)}</strong> (나스닥 100% 대비) ·
      예상 회복 기간 약 <strong>${r.scenario.recoveryMonths}개월</strong><br/>
      대기현금 <span class="sensitive-num">${fmtKrwCompact(r.reserveKrw)}</span>을 바닥에서 투입하면 같은 돈으로 평소보다 약 <strong>${r.bargainBoostPct}%</strong> 더 많은 주식을 살 수 있습니다.
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Tab 2 · 시장·관심
// ---------------------------------------------------------------------------
function renderMovers() {
  const el = $("moverBody");
  if (!el) return;
  const m = computeMultiHorizonMovers(state.moverHorizon, ctx.evaluated, ctx.etfs, ctx.krAssets);
  const row = (x) => `
    <div class="mover-item" ${x.tapAttr}>
      <div style="min-width:0;">
        <div style="font-size:13px; font-weight:800; color:var(--text-strong); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:110px;">${x.displayTitle}</div>
        <div class="price-sub">${x.kindTag} · <span class="badge ${x.liveBadgeCls}" style="font-size:9.5px; padding:1px 4px;">${x.liveShort}</span></div>
      </div>
      <div class="${clsOf(x.periodRetPct)}" style="font-size:13px; font-weight:800;">${sPct(x.periodRetPct)}</div>
    </div>`;
  el.innerHTML = `
    <div class="muted" style="font-size:11.5px; margin-bottom:8px;">${m.horizonLabel} 가격 흐름 × 현재 매수 시그널 (나스닥100 · 미국 ETF · 국내 ${ctx.evaluated.length + ctx.etfs.length + ctx.krAssets.length}종 스캔)</div>
    <div class="movers-grid">
      <div>
        <div class="mover-col-title text-green">눌림목 매수 기회</div>
        ${m.opportunities.length ? m.opportunities.map(row).join("") : empty("해당 없음")}
      </div>
      <div>
        <div class="mover-col-title text-red">단기 급등 · 과열 주의</div>
        ${m.overheated.length ? m.overheated.map(row).join("") : empty("해당 없음")}
      </div>
    </div>
  `;
}

function renderCalendar() {
  const el = $("calBody");
  if (!el) return;
  const evs = buildIntegratedEventCalendar(state, ctx.evaluated, ctx.etfs, ctx.krAssets, state.calOnlyMine);
  if (!evs.length) {
    el.innerHTML = empty("향후 95일 내 예정된 일정이 없습니다.");
    return;
  }
  const badgeCls = { macro: "badge-05", earnings: "badge-10", dividend: "badge-15" };
  el.innerHTML = evs
    .map(
      (e) => `
    <div class="timeline-item" ${e.tapAttr || ""} style="${e.tapAttr ? "cursor:pointer;" : ""}">
      <div style="display:flex; align-items:center; gap:10px; min-width:0;">
        <div style="text-align:center; min-width:46px;">
          <div style="font-size:12.5px; font-weight:800; color:${e.dDay === "D-Day" ? "var(--down-strong)" : "var(--text-strong)"};">${e.dDay}</div>
          <div class="muted" style="font-size:10px;">${e.date.slice(5).replace("-", "/")}</div>
        </div>
        <div style="min-width:0;">
          <div style="font-size:13px; font-weight:700; color:var(--text-strong);">${e.title}${e.isMine ? ` <span class="etf-cat-pill">내 종목</span>` : ""}</div>
          <div class="muted" style="font-size:11px;">${e.sub || ""}</div>
        </div>
      </div>
      <span class="badge ${badgeCls[e.kind] || "badge-10"}">${e.badge}</span>
    </div>`
    )
    .join("");
}

function renderFxBand() {
  const el = $("fxBandBody");
  if (!el) return;
  const b = state.payload && state.payload.fx_band_5y;
  if (!b) {
    el.innerHTML = empty("환율 밴드 데이터는 다음 일일 업데이트 후 표시됩니다.");
    return;
  }
  const cur = getFx();
  const pos = b.max_5y > b.min_5y ? Math.max(2, Math.min(98, ((cur - b.min_5y) / (b.max_5y - b.min_5y)) * 100)) : 50;
  const pct = b.percentile_5y;
  let zone, zoneCls, guide;
  if (pct >= 80) {
    zone = "5년 고환율 구간";
    zoneCls = "badge-00";
    guide = "신규 환전은 최소화하세요. 보유 달러로 매수하거나, 원화로 사는 국내상장 미국ETF(타미당 · TIGER S&P500)로 적립하면 환율 고점 리스크를 줄일 수 있습니다.";
  } else if (pct >= 60) {
    zone = "다소 높은 구간";
    zoneCls = "badge-05";
    guide = "필요 금액의 1/3만 환전하고 나머지는 환율이 내려올 때 나눠 환전하세요.";
  } else if (pct >= 25) {
    zone = "5년 평균 구간";
    zoneCls = "badge-10";
    guide = "정상 범위입니다. 매월 적립금을 기계적으로 분할 환전해도 무리가 없습니다.";
  } else {
    zone = "5년 저환율 구간";
    zoneCls = "badge-15";
    guide = "달러가 싼 구간입니다. 향후 2~3개월치 적립금을 미리 환전해 두는 것을 고려해 볼 만합니다.";
  }
  el.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:flex-end; margin-bottom:6px;">
      <div>
        <div class="macro-label">현재 원/달러</div>
        <div style="font-size:24px; font-weight:800; color:var(--text-strong);">₩${Math.round(cur).toLocaleString()}</div>
      </div>
      <span class="badge ${zoneCls}">${zone} · 상위 ${(100 - pct).toFixed(0)}%</span>
    </div>
    <div class="range-track" style="height:8px; background:linear-gradient(90deg, #059669 0%, #94a3b8 50%, #dc2626 100%);">
      <div class="range-dot" style="left:${pos}%; top:-4px; width:16px; height:16px; background:var(--text-strong);"></div>
    </div>
    <div style="display:flex; justify-content:space-between; font-size:10.5px; color:var(--muted); margin-bottom:10px;">
      <span>5Y 최저 ₩${Math.round(b.min_5y).toLocaleString()}</span><span>중앙 ₩${Math.round(b.median_5y).toLocaleString()}</span><span>5Y 최고 ₩${Math.round(b.max_5y).toLocaleString()}</span>
    </div>
    <div class="stat-grid-2" style="grid-template-columns:repeat(3,1fr);">
      <div class="stat-mini"><div class="lbl">1년 평균</div><div class="val">₩${Math.round(b.avg_1y).toLocaleString()}</div></div>
      <div class="stat-mini"><div class="lbl">3년 평균</div><div class="val">₩${Math.round(b.avg_3y).toLocaleString()}</div></div>
      <div class="stat-mini"><div class="lbl">5년 평균</div><div class="val">₩${Math.round(b.avg_5y).toLocaleString()}</div></div>
    </div>
    <div class="coach-item" style="margin-top:10px; margin-bottom:0;">${guide}</div>
  `;
}

// ---------------------------------------------------------------------------
// Tab 3 · 매수 실행
// ---------------------------------------------------------------------------
function currentAllocOrders() {
  const trackMap = getUnifiedTrackableMap(ctx.evaluated, ctx.etfs, ctx.krAssets);
  const selected = (state.dcaTickers || []).map((t) => trackMap[t]).filter(Boolean);
  return computeAllocationKrw(
    selected,
    state.budgetKrw,
    state.reserveKrw,
    state.targetWeights,
    state.useCustomWeights,
    state.dcaRemainderMode
  ).orders;
}

function renderSpiderweb() {
  const el = $("spiderBody");
  if (!el) return;
  const res = buildSpiderwebOrders(currentAllocOrders(), state.spiderMode, ctx.fx);
  if (!res.plans.length) {
    el.innerHTML = empty("위에서 매수 종목을 지정하고 1주 이상 배정되면 1주 단위 3단계 지정가 주문표가 생성됩니다.");
    return;
  }
  el.innerHTML = `
    <div class="muted" style="font-size:11.5px; margin-bottom:8px;">${res.modeLabel} · 1주 단위 정수 배분 (미체결분 대기현금 이월)</div>
    ${res.plans
      .map((p) => {
        const fmtP = (v) => (p.isKr ? fmtKrw(v) : fmtUsd(v));
        return `
      <div class="spider-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:6px;">
          <strong style="font-size:14px; color:var(--text-strong);">${p.displayTitle} <span class="badge badge-10" style="font-size:10px;">총 ${p.totalShares}주</span></strong>
          <span class="price-sub">현재 ${fmtP(p.curPrice)} · 체결 평단 <strong class="text-green">${fmtP(p.avgFillPrice)} (${p.discountPct}%)</strong></span>
        </div>
        <table class="data-table">
          <thead><tr><th>단계</th><th>지정가</th><th>배분</th><th>정수 수량</th></tr></thead>
          <tbody>
            ${p.tiers
              .map(
                (t) => `
              <tr>
                <td><strong>${t.tier}차</strong> <span class="muted">${t.dropPct}%</span></td>
                <td><strong>${fmtP(t.limitPrice)}</strong>${p.isKr ? "" : `<div class="price-sub">${fmtKrw(t.limitKrw)}</div>`}</td>
                <td class="sensitive-num">${fmtKrwCompact(t.allocKrw)} <span class="muted">${t.weightPct}%</span></td>
                <td><strong>${t.qty}주</strong></td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`;
      })
      .join("")}
  `;
}

function renderAvgCalc(refreshOptions = false) {
  const sel = $("avgCalcTicker");
  const out = $("avgCalcResult");
  if (!sel || !out) return;
  const items = (ctx.stockItems || []).filter((it) => it.qty > 0);
  if (refreshOptions) {
    const prev = sel.value;
    sel.innerHTML = items.length
      ? items.map((it) => `<option value="${it.ticker}">${it.displayTitle || it.ticker} (${it.qty}주)</option>`).join("")
      : `<option value="">보유 종목 없음</option>`;
    if (prev && items.some((i) => i.ticker === prev)) sel.value = prev;
  }
  const it = items.find((x) => x.ticker === sel.value) || items[0];
  if (!it) {
    out.innerHTML = empty("보유 종목을 등록하면 추가 매수 시 평단 변화를 미리 계산합니다.");
    return;
  }
  const isKr = !!it.isKr;
  const curPx = isKr ? it.priceKrw : it.price;
  const curAvg = isKr ? it.avgKrw : it.avgUsd;
  const priceEl = $("avgCalcPrice");
  if (priceEl && (refreshOptions || !priceEl.value) && document.activeElement !== priceEl) {
    priceEl.value = isKr ? Math.round(curPx) : Number(curPx).toFixed(2);
  }
  const unitEl = $("avgCalcUnit");
  if (unitEl) unitEl.textContent = isKr ? "₩" : "$";
  const addQty = Number($("avgCalcQty")?.value) || 0;
  const addPrice = Number(priceEl?.value) || curPx;
  const fmtP = (v) => (isKr ? fmtKrw(v) : fmtUsd(v));

  if (!curAvg) {
    out.innerHTML = empty("이 종목의 평단가가 비어 있습니다. 보유 종목 수정에서 평단가를 입력해 주세요.");
    return;
  }
  const r = computeAvgCostSimulation({ curQty: it.qty, curAvg, curMarketPrice: curPx, addQty, addPrice });
  const isDown = addPrice < curAvg;
  out.innerHTML = `
    <div class="alloc-summary" style="margin-top:10px;">
      <div><div class="macro-label">현재 평단</div><div class="macro-val" style="font-size:14px;">${fmtP(curAvg)}</div><div class="price-sub ${clsOf(r.prevPnlPct)}">${sPct(r.prevPnlPct, 2)}</div></div>
      <div><div class="macro-label">추가 후 평단</div><div class="macro-val text-accent" style="font-size:14px;">${fmtP(r.newAvg)}</div><div class="price-sub">${sPct(r.avgShiftPct, 2)} 이동</div></div>
      <div><div class="macro-label">추가 매수금</div><div class="macro-val sensitive-num" style="font-size:14px;">${fmtP(r.addCost)}</div><div class="price-sub">총 ${r.totalQty}주</div></div>
    </div>
    <div class="coach-item ${isDown ? "good" : "medium"}" style="margin-bottom:0;">
      ${
        addQty <= 0
          ? "추가 매수 수량을 입력하면 결과가 계산됩니다."
          : isDown
          ? `물타기: 평단이 <strong>${Math.abs(r.avgShiftPct)}%</strong> 낮아집니다. ${
              r.neededToBreakEvenPct > 0 ? `매수가 기준 <strong>+${r.neededToBreakEvenPct}%</strong>만 오르면 본전입니다.` : "추가 후 바로 수익 구간입니다."
            }`
          : `불타기: 평단이 <strong>${r.avgShiftPct}%</strong> 올라갑니다. 추세 추종 매수라면 손절 기준을 새 평단 아래로 정해 두세요.`
      }
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Tab 4 · 절세
// ---------------------------------------------------------------------------
function renderTaxHarvest() {
  const el = $("tlhBody");
  if (!el) return;
  const r = computeTaxLossHarvesting(ctx.stockItems, (Number(state.cgtRealizedYtdManwon) || 0) * 10000, ctx.fx);
  if (!r.hasData) {
    el.innerHTML = empty("일반계좌 미국 종목에 평단가를 입력하면 손익통산 절세 플랜이 계산됩니다.");
    return;
  }
  el.innerHTML = `
    <div class="alloc-summary">
      <div><div class="macro-label">평가이익 합계</div><div class="macro-val text-green sensitive-num" style="font-size:13px;">${fmtKrwCompact(r.totalUnrealizedGainKrw)}</div></div>
      <div><div class="macro-label">평가손실 합계</div><div class="macro-val text-red sensitive-num" style="font-size:13px;">-${fmtKrwCompact(r.totalUnrealizedLossKrw)}</div></div>
      <div><div class="macro-label">비과세 익절 한도</div><div class="macro-val text-accent sensitive-num" style="font-size:13px;">${fmtKrwCompact(r.expandedTaxFreeGainRoom)}</div></div>
    </div>
    <div class="muted" style="font-size:11.5px; margin-bottom:8px;">
      기본공제 250만 원 − 올해 실현이익 ${fmtKrwCompact(r.realizedYtdKrw)} + 손실 상계 ${fmtKrwCompact(r.totalUnrealizedLossKrw)}
      ${r.currentTaxOwed > 0 ? ` · 현재 예상 양도세 <strong class="text-red">${fmtKrw(r.currentTaxOwed)}</strong> → 상계 후 <strong class="text-green">${fmtKrw(r.afterHarvestTaxOwed)}</strong>` : ""}
    </div>
    ${
      r.actions.length
        ? r.actions
            .map(
              (a) => `<div class="coach-item ${a.type === "LOSS_OFFSET" ? "medium" : "good"}">${a.type === "LOSS_OFFSET" ? "① 손실 확정" : "② 비과세 익절"} · ${a.desc}</div>`
            )
            .join("")
        : `<div class="coach-item">지금은 추가로 실행할 절세 매매가 없습니다.</div>`
    }
    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px;">
      <span class="muted" style="font-size:11.5px;">총 절세 효과 (22% 기준)</span>
      <strong class="text-accent sensitive-num" style="font-size:16px;">${fmtKrw(r.totalTaxBenefitKrw)}</strong>
    </div>
    <div class="muted" style="font-size:10.5px; margin-top:6px;">연말 결제일(T+1) 기준 12월 마지막 영업일 전날까지 매도해야 올해 귀속됩니다. 재매수해도 국내 세법상 워시세일 제한은 없습니다.</div>
  `;
}

function renderAccountCoach() {
  const el = $("coachBody");
  if (!el) return;
  const r = computeAccountLocationCoach(ctx.stockItems, ctx.fx);
  if (!r.tips.length) {
    el.innerHTML = empty("보유 종목과 계좌(일반/ISA/연금)를 지정하면 최적 배치를 코칭합니다.");
    return;
  }
  el.innerHTML = `
    ${r.estAnnualTaxSaveKrw > 0 ? `<div style="display:flex; justify-content:space-between; margin-bottom:8px;"><span class="muted" style="font-size:12px;">재배치 시 예상 연간 절세</span><strong class="text-green sensitive-num">${fmtKrw(r.estAnnualTaxSaveKrw)}</strong></div>` : ""}
    ${r.tips
      .map(
        (t) => `
      <div class="coach-item ${t.severity}">
        <div style="display:flex; justify-content:space-between; gap:6px; margin-bottom:3px;">
          <strong>${t.ticker}</strong>
          <span style="font-size:11px; font-weight:700;">${t.curAcct} → ${t.recAcct}</span>
        </div>
        ${t.reason}
      </div>`
      )
      .join("")}
  `;
}

function renderPensionIsa() {
  const el = $("pensionBody");
  if (!el) return;
  const r = computePensionIsaBenefit({
    pensionManwon: state.pensionPaidManwon,
    irpManwon: state.irpPaidManwon,
    isaManwon: state.isaPaidManwon,
    highIncome: state.highIncomeTax,
  });
  el.innerHTML = `
    <div class="bar-row">
      <div class="bar-head"><span>연금저축 + IRP 세액공제 (900만 한도)</span><strong>${fmtKrwCompact(r.eligibleTotal)} / 900만</strong></div>
      <div class="bar-track"><div class="bar-fill" style="width:${r.pensionPct}%; background:var(--blue);"></div></div>
    </div>
    <div class="bar-row">
      <div class="bar-head"><span>ISA 연간 납입 (2,000만 한도)</span><strong>${fmtKrwCompact(r.isaKrw)} / 2,000만</strong></div>
      <div class="bar-track"><div class="bar-fill" style="width:${r.isaPct}%; background:var(--up);"></div></div>
    </div>
    <div class="alloc-summary" style="margin-top:6px; margin-bottom:0;">
      <div><div class="macro-label">예상 환급액 (${r.creditRatePct}%)</div><div class="macro-val text-green" style="font-size:14px;">${fmtKrw(r.refundKrw)}</div></div>
      <div><div class="macro-label">공제 남은 한도</div><div class="macro-val" style="font-size:14px;">${fmtKrwCompact(r.remainCreditRoomKrw)}</div><div class="price-sub">+${fmtKrw(Math.round(r.remainCreditRoomKrw * (r.creditRatePct / 100)))} 환급</div></div>
      <div><div class="macro-label">ISA 남은 한도</div><div class="macro-val" style="font-size:14px;">${fmtKrwCompact(r.isaRemainKrw)}</div></div>
    </div>
  `;
}

function renderHealthInsurance() {
  const el = $("healthBody");
  if (!el) return;
  const fx = ctx.fx;
  const generalDivKrw = (ctx.stockItems || [])
    .filter((it) => it.account === "general")
    .reduce((a, it) => a + (it.annualDivUsdGross || 0) * fx, 0);
  const otherKrw = (Number(state.otherFinIncomeManwon) || 0) * 10000;
  const total = Math.round(generalDivKrw + otherKrw);
  const L1 = 10000000;
  const L2 = 20000000;
  const pct = Math.min(100, (total / L2) * 100);
  const status =
    total > L2
      ? { cls: "high", txt: "2차선 초과: 금융소득종합과세 대상 + 건보 피부양자 자격 상실 위험이 큽니다. 배당 자산을 ISA·연금으로 옮기세요." }
      : total > L1
      ? { cls: "medium", txt: "1차선 초과: 금융소득 전액이 건강보험료 산정 소득에 반영됩니다(지역가입자·피부양자 소득요건). 신규 배당 적립은 절세계좌로." }
      : { cls: "good", txt: `안전 구간: 1차선까지 ${fmtKrwCompact(L1 - total)} 여유가 있습니다.` };
  el.innerHTML = `
    <div style="display:flex; justify-content:space-between; margin-bottom:4px; font-size:12.5px;">
      <span>일반계좌 연 금융소득(세전, 예상)</span><strong class="sensitive-num">${fmtKrw(total)}</strong>
    </div>
    <div class="bar-track" style="position:relative; height:10px; overflow:visible;">
      <div class="bar-fill" style="width:${pct}%; background:${total > L2 ? "var(--down)" : total > L1 ? "var(--amber)" : "var(--up)"};"></div>
      <div style="position:absolute; left:50%; top:-3px; width:2px; height:16px; background:var(--amber);"></div>
    </div>
    <div style="display:flex; justify-content:space-between; font-size:10.5px; color:var(--muted); margin:5px 0 10px;">
      <span>0</span><span>1차선 1,000만 (건보료 반영)</span><span>2차선 2,000만 (종과세)</span>
    </div>
    <div class="coach-item ${status.cls}" style="margin-bottom:4px;">${status.txt}</div>
    <div class="muted" style="font-size:10.5px;">ISA·연금 계좌 배당은 제외 · 기타 이자/배당은 위 종과세 카드 입력값 반영 · 건보 기준은 개정될 수 있으니 공단 기준을 함께 확인하세요.</div>
  `;
}

// ---------------------------------------------------------------------------
// Tab 4 · 배당 · FIRE
// ---------------------------------------------------------------------------
function renderDividendSuite() {
  const el = $("divSuiteBody");
  if (!el) return;
  const d = computeDividendSuite(ctx.allItems, ctx.monthlyKrw, state);
  ctx.divSuite = d;
  const next = d.nextMilestone;
  el.innerHTML = `
    <div class="xray-score-box">
      <div>
        <div class="macro-label">월 평균 세후 배당</div>
        <div class="xray-num text-green sensitive-num">${fmtKrw(d.avgMonthlyNetKrw)}</div>
        <div class="price-sub">다음 목표: ${next.title} (${fmtKrwCompact(next.target)}/월)</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:20px; font-weight:800; color:var(--text-strong);">${next.pct}%</div>
        <div class="price-sub">달성률</div>
      </div>
    </div>
    <div class="milestone-list">
      ${d.milestones
        .map(
          (m) => `
        <div class="milestone-card ${m.cleared ? "cleared" : ""}">
          <div style="font-size:11px; color:var(--muted); font-weight:700;">STEP ${m.step} · 월 ${fmtKrwCompact(m.target)}</div>
          <div style="font-size:12.5px; font-weight:800; color:var(--text-strong); margin:2px 0 6px;">${m.cleared ? "✓ " : ""}${m.title}</div>
          <div class="bar-track" style="height:5px;"><div class="bar-fill" style="width:${m.pct}%; background:${m.cleared ? "var(--up)" : "var(--blue)"};"></div></div>
        </div>`
        )
        .join("")}
    </div>

    <div style="font-size:13px; font-weight:800; color:var(--text-strong); margin:16px 0 6px;">내 평단 기준 배당률 (YoC) · 배당이 사주는 주식</div>
    ${
      d.yocList.length
        ? `<table class="data-table">
            <thead><tr><th>종목</th><th>시가배당</th><th>YoC</th><th>연 공짜 주식</th></tr></thead>
            <tbody>${d.yocList
              .slice(0, 8)
              .map(
                (y) => `<tr><td><strong>${y.title}</strong></td><td>${y.curYieldNetPct}%</td><td class="${y.yocNetPct >= y.curYieldNetPct ? "text-green" : ""}" style="font-weight:800;">${y.yocNetPct}%</td><td>${y.annualFreeShares}주</td></tr>`
              )
              .join("")}</tbody>
          </table>
          <div class="muted" style="font-size:11px; margin-top:6px;">배당 재투자 시 매년 SCHD 약 <strong>${d.totalAnnualFreeSchdEquiv}주</strong>를 내 돈 없이 추가로 모으는 효과 (세후)</div>`
        : empty("배당 종목을 보유하면 YoC가 표시됩니다.")
    }

    <div class="coach-item ${d.weakMonths.length ? "medium" : "good"}" style="margin-top:12px; margin-bottom:0;">
      <strong>월배당 빈틈 채우기</strong> · ${d.gapRecommendation}
    </div>
  `;
}

function renderFire() {
  const el = $("fireBody");
  if (!el) return;
  const cap = (ctx.attr?.currentValKrw || 0) + Math.max(0, Number(state.reserveKrw) || 0);
  const f = computeFireGlidepath({
    currentCapitalKrw: cap,
    monthlySaveManwon: state.fireMonthlySaveManwon,
    growthCagrPct: state.fireGrowthCagrPct,
    retireDivYieldNetPct: state.fireRetireYieldPct,
    targetMonthlyIncomeManwon: state.fireTargetMonthlyManwon,
  });
  const nowPct = f.requiredNestEggKrw > 0 ? Math.min(100, (cap / f.requiredNestEggKrw) * 100) : 0;
  el.innerHTML = `
    <div class="xray-score-box">
      <div>
        <div class="macro-label">배당 은퇴 전환 가능 시점</div>
        <div style="font-size:18px; font-weight:800; color:var(--text-strong); margin-top:2px;">${f.reachLabel}</div>
        <div class="price-sub sensitive-num">필요 자산 ${fmtKrwCompact(f.requiredNestEggKrw)} (세후 배당률 ${state.fireRetireYieldPct}%)</div>
      </div>
    </div>
    <div class="bar-row">
      <div class="bar-head"><span>현재 진행률</span><strong>${nowPct.toFixed(1)}%</strong></div>
      <div class="bar-track"><div class="bar-fill" style="width:${nowPct}%; background:var(--blue);"></div></div>
    </div>
    <table class="data-table">
      <thead><tr><th>경과</th><th>예상 자산</th><th>배당 전환 시 월</th><th>달성</th></tr></thead>
      <tbody>${f.yearlyRows
        .map(
          (r) => `<tr><td><strong>${r.year}년 후</strong></td><td class="sensitive-num">${fmtKrwCompact(r.capitalKrw)}</td><td class="text-green sensitive-num" style="font-weight:800;">${fmtKrwCompact(r.monthlyIfSwitchedKrw)}</td><td>${r.achievedPct}%</td></tr>`
        )
        .join("")}</tbody>
    </table>
    <div class="muted" style="font-size:11px; margin-top:8px;">성장기에는 QQQ 등 성장 자산으로 연 ${state.fireGrowthCagrPct}% 복리를 가정하고, 목표 도달 시 SCHD · 타미당 · JEPQ 같은 배당 자산으로 전환해 원금을 건드리지 않고 생활비를 받는 구조입니다.</div>
  `;
}

// ---------------------------------------------------------------------------
// Report Card
// ---------------------------------------------------------------------------
async function exportReport() {
  if (!ctx) return;
  const total = ctx.attr.currentValKrw || 1;
  const top = [...ctx.allItems]
    .sort((a, b) => b.valKrw - a.valKrw)
    .slice(0, 5)
    .map((it) => ({ label: it.displayTitle || it.ticker, pct: (it.valKrw / total) * 100 }));
  const ok = await exportMonthlyReportCardPng({
    totalValKrw: ctx.attr.currentValKrw,
    lifetimeReturnKrw: ctx.attr.lifetimeTotalReturnKrw,
    lifetimeReturnPct: ctx.attr.lifetimeReturnPct,
    xirrPct: ctx.perf.xirrPct,
    alphaVsVooPct: ctx.bench ? ctx.bench.alphaVsVooPct : null,
    monthlyDivKrw: ctx.divSuite ? ctx.divSuite.avgMonthlyNetKrw : 0,
    xrayScore: ctx.xray.score,
    xrayGrade: ctx.xray.grade,
    topHoldings: top,
    zenMode: !!state.zenMode,
    darkMode: isDarkActive(),
  });
  showToast(ok ? "월간 리포트 카드 이미지를 저장했습니다" : "이미지 생성에 실패했습니다");
}

// ---------------------------------------------------------------------------
// Events (bound once, delegated)
// ---------------------------------------------------------------------------
function bindOnce() {
  if (bound) return;
  bound = true;

  const rerenderAll = () => ctx && ctx.rerender && ctx.rerender();
  const numIn = (id, key, opts = {}) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener("input", () => {
      const raw = el.value;
      if (opts.allowBlank && raw === "") state[key] = "";
      else state[key] = Math.max(opts.min ?? 0, Number(raw) || 0);
      saveLocalState();
      rerenderAll();
    });
  };

  const fxSel = $("fxCohortSelect");
  if (fxSel)
    fxSel.addEventListener("change", () => {
      state.fxCohortPreset = fxSel.value;
      saveLocalState();
      rerenderAll();
    });
  numIn("customAvgFxInput", "customAvgFx", { min: 0 });
  numIn("manualCumDivInput", "manualCumDivManwon", { allowBlank: true });
  numIn("manualRealizedInput", "manualRealizedManwon", { min: -1e9 });
  numIn("cgtRealizedInput", "cgtRealizedYtdManwon", { min: -1e9 });
  numIn("pensionInput", "pensionPaidManwon");
  numIn("irpInput", "irpPaidManwon");
  numIn("isaInput", "isaPaidManwon");
  numIn("fireSaveInput", "fireMonthlySaveManwon");
  numIn("fireCagrInput", "fireGrowthCagrPct");
  numIn("fireYieldInput", "fireRetireYieldPct", { min: 0.5 });
  numIn("fireTargetInput", "fireTargetMonthlyManwon", { min: 10 });

  const hi = $("highIncomeCheck");
  if (hi)
    hi.addEventListener("change", () => {
      state.highIncomeTax = hi.checked;
      saveLocalState();
      rerenderAll();
    });
  const cm = $("calMineToggle");
  if (cm)
    cm.addEventListener("change", () => {
      state.calOnlyMine = cm.checked;
      saveLocalState();
      renderCalendar();
    });

  ["avgCalcQty", "avgCalcPrice"].forEach((id) => $(id)?.addEventListener("input", () => renderAvgCalc(false)));
  $("avgCalcTicker")?.addEventListener("change", () => {
    const p = $("avgCalcPrice");
    if (p) p.value = "";
    renderAvgCalc(false);
  });
  $("exportReportBtn")?.addEventListener("click", exportReport);
  $("exportReportBtn2")?.addEventListener("click", exportReport);

  document.body.addEventListener("click", (e) => {
    const mh = e.target.closest("[data-mh-yr]");
    if (mh) {
      state.moverHorizon = mh.dataset.mhYr;
      saveLocalState();
      syncStaticInputs();
      renderMovers();
      return;
    }
    const sp = e.target.closest("[data-spider]");
    if (sp) {
      state.spiderMode = sp.dataset.spider;
      saveLocalState();
      syncStaticInputs();
      renderSpiderweb();
      return;
    }
    const cr = e.target.closest("[data-crash]");
    if (cr) {
      state.crashScenario = cr.dataset.crash;
      saveLocalState();
      renderStress();
    }
  });
}
