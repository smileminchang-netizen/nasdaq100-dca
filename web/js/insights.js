/* Streamlined Insights Renderer — Zero Clutter, High-Signal Analytics */

import { state, saveLocalState, getFx, fmtKrw, fmtKrwCompact, fmtUsd, showToast, isDarkActive } from "./state.js";
import { getUnifiedTrackableMap, computeAllocationKrw } from "./scoring.js?v=26";
import {
  computeAttributionAndLedger,
  computeLookThroughOverlap,
  computePortfolioXRay,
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
} from "./calculators.js?v=26";

let ctx = null;
let bound = false;

const $ = (id) => document.getElementById(id);
const sgn = (v) => (v > 0 ? "+" : v < 0 ? "-" : "");
const clsOf = (v) => (v > 0.5 ? "text-green" : v < -0.5 ? "text-red" : "muted");
const sKrw = (v) => `${sgn(v)}${fmtKrw(Math.abs(v))}`;
const sPct = (v, d = 1) => `${Number(v) >= 0 ? "+" : ""}${Number(v || 0).toFixed(d)}%`;
const empty = (msg) => `<div class="muted" style="font-size:12.5px; text-align:center; padding:14px;">${msg}</div>`;

function setVal(id, v) {
  const el = $(id);
  if (el && document.activeElement !== el) {
    if (el.type === "checkbox") el.checked = !!v;
    else el.value = v ?? "";
  }
}

export function renderInsights(c) {
  const fx = getFx();
  const attr = computeAttributionAndLedger(c.allItems, state);
  const look = computeLookThroughOverlap(c.allItems);
  const xray = computePortfolioXRay(c.allItems, look, state, c.evaluated, c.etfs);
  ctx = { ...c, fx, attr, look, xray };

  syncStaticInputs();
  renderAttribution();
  renderXRay();
  renderLookThrough();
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
// Tab 1 · 성과 · X-Ray (Clean 2-Factor Stock vs FX Split + X-Ray + Overlap)
// ---------------------------------------------------------------------------
function renderAttribution() {
  const el = $("attrBody");
  if (!el) return;
  const a = ctx.attr;
  if (a.currentValKrw <= 0) {
    el.innerHTML = empty("보유 종목을 등록하면 순수 주가 손익과 환차 손익이 자동 분해됩니다.");
    return;
  }
  const totalPnl = a.unrealizedTrueKrw;
  const totalPct = a.truePrincipalKrw > 0 ? (totalPnl / a.truePrincipalKrw) * 100 : 0;
  const fxDelta = a.curFx - a.avgEntryFx;

  el.innerHTML = `
    <div class="xray-score-box" style="margin-bottom:10px;">
      <div>
        <div class="macro-label">매입환율 반영 실질 평가손익</div>
        <div class="xray-num sensitive-num ${clsOf(totalPnl)}" style="font-size:24px;">${sKrw(totalPnl)}</div>
        <div class="price-sub sensitive-num">실질 원금 ${fmtKrw(a.truePrincipalKrw)}</div>
      </div>
      <div class="${clsOf(totalPct)}" style="font-size:20px; font-weight:800;">${sPct(totalPct, 2)}</div>
    </div>
    <div class="attr-stack-row" style="grid-template-columns:1fr 1fr; margin-top:0;">
      <div class="attr-cell">
        <div class="macro-label"><span style="color:#2563eb;">●</span> 순수 주가 손익</div>
        <div class="sensitive-num ${clsOf(a.priceGainKrw)}" style="font-size:15.5px; font-weight:800; margin-top:4px;">${sKrw(a.priceGainKrw)}</div>
      </div>
      <div class="attr-cell">
        <div class="macro-label"><span style="color:#7c3aed;">●</span> 환율 변동 손익</div>
        <div class="sensitive-num ${clsOf(a.fxGainKrw)}" style="font-size:15.5px; font-weight:800; margin-top:4px;">${sKrw(a.fxGainKrw)}</div>
      </div>
    </div>
    ${
      a.usItemCount > 0
        ? `<div class="muted" style="font-size:11.5px; margin-top:6px;">
            추정 매입환율 <strong>₩${a.avgEntryFx.toLocaleString()}</strong> → 현재 <strong>₩${a.curFx.toLocaleString()}</strong>
            (<span class="${clsOf(fxDelta)}">${fxDelta >= 0 ? "+" : ""}${fxDelta.toFixed(0)}원</span> · ${a.primaryFxSource})
          </div>`
        : ""
    }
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
      .slice(0, 8)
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
        <div style="font-size:13px; font-weight:800; color:var(--text-strong); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:105px;">${x.displayTitle}</div>
        <div class="price-sub">${x.kindTag} · <span class="badge ${x.liveBadgeCls}" style="font-size:9.5px; padding:1px 4px;">${x.liveShort}</span></div>
      </div>
      <div class="${clsOf(x.periodRetPct)}" style="font-size:13px; font-weight:800;">${sPct(x.periodRetPct)}</div>
    </div>`;
  el.innerHTML = `
    <div class="movers-grid">
      <div>
        <div class="mover-col-title text-green">눌림목 매수 기회</div>
        ${m.opportunities.length ? m.opportunities.slice(0, 3).map(row).join("") : empty("해당 없음")}
      </div>
      <div>
        <div class="mover-col-title text-red">단기 급등 · 과열 주의</div>
        ${m.overheated.length ? m.overheated.slice(0, 3).map(row).join("") : empty("해당 없음")}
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
    .slice(0, 6)
    .map(
      (e) => `
    <div class="timeline-item" ${e.tapAttr || ""} style="${e.tapAttr ? "cursor:pointer;" : ""}">
      <div style="display:flex; align-items:center; gap:10px; min-width:0;">
        <div style="text-align:center; min-width:44px;">
          <div style="font-size:12px; font-weight:800; color:${e.dDay === "D-Day" ? "var(--down-strong)" : "var(--text-strong)"};">${e.dDay}</div>
          <div class="muted" style="font-size:10px;">${e.date.slice(5).replace("-", "/")}</div>
        </div>
        <div style="min-width:0;">
          <div style="font-size:12.5px; font-weight:700; color:var(--text-strong);">${e.title}${e.isMine ? ` <span class="etf-cat-pill">내 종목</span>` : ""}</div>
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
    el.innerHTML = empty("환율 밴드 데이터를 불러오는 중입니다.");
    return;
  }
  const cur = getFx();
  const pos = b.max_5y > b.min_5y ? Math.max(2, Math.min(98, ((cur - b.min_5y) / (b.max_5y - b.min_5y)) * 100)) : 50;
  const pct = b.percentile_5y;
  let zone, zoneCls, guide;
  if (pct >= 80) {
    zone = "고환율";
    zoneCls = "badge-00";
    guide = "환율이 꽤 높아요. 환전은 아끼고 국내 ETF나 보유 달러를 쓰는 게 나아요.";
  } else if (pct >= 60) {
    zone = "약간 높음";
    zoneCls = "badge-05";
    guide = "필요한 만큼만 조금씩 나눠 환전하세요.";
  } else if (pct >= 25) {
    zone = "평균권";
    zoneCls = "badge-10";
    guide = "무난한 환율이에요. 평소대로 적립 환전하면 됩니다.";
  } else {
    zone = "저환율";
    zoneCls = "badge-15";
    guide = "달러가 저렴해요. 미리 조금씩 환전해 두기 좋아요.";
  }
  el.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
      <div style="font-size:21px; font-weight:800; color:var(--text-strong);">₩${Math.round(cur).toLocaleString()} <span class="muted" style="font-size:11.5px; font-weight:500;">/ 5Y 중앙 ₩${Math.round(b.median_5y).toLocaleString()}</span></div>
      <span class="badge ${zoneCls}">${zone}</span>
    </div>
    <div class="range-track" style="height:8px; background:linear-gradient(90deg, #059669 0%, #94a3b8 50%, #dc2626 100%);">
      <div class="range-dot" style="left:${pos}%; top:-4px; width:16px; height:16px; background:var(--text-strong);"></div>
    </div>
    <div style="display:flex; justify-content:space-between; font-size:10.5px; color:var(--muted); margin-bottom:8px;">
      <span>최저 ₩${Math.round(b.min_5y).toLocaleString()}</span><span>평균 3Y ₩${Math.round(b.avg_3y).toLocaleString()}</span><span>최고 ₩${Math.round(b.max_5y).toLocaleString()}</span>
    </div>
    <div class="muted" style="font-size:11.5px;">${guide}</div>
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
    el.innerHTML = empty("위에서 매수 종목이 1주 이상 배정되면 3단계 지정가 주문표가 생성됩니다.");
    return;
  }
  el.innerHTML = `
    <div class="muted" style="font-size:11px; margin-bottom:8px;">${res.modeLabel} · 1주 단위 정수 배분</div>
    ${res.plans
      .map((p) => {
        const fmtP = (v) => (p.isKr ? fmtKrw(v) : fmtUsd(v));
        return `
      <div class="spider-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:6px;">
          <strong style="font-size:13.5px; color:var(--text-strong);">${p.displayTitle} <span class="badge badge-10" style="font-size:10px;">${p.totalShares}주</span></strong>
          <span class="price-sub">체결 평단 <strong class="text-green">${fmtP(p.avgFillPrice)} (${p.discountPct}%)</strong></span>
        </div>
        <table class="data-table">
          <thead><tr><th>단계</th><th>지정가</th><th>예상 금액</th><th>수량</th></tr></thead>
          <tbody>
            ${p.tiers
              .map(
                (t) => `
              <tr>
                <td><strong>${t.tier}차</strong> <span class="muted">${t.dropPct}%</span></td>
                <td><strong>${fmtP(t.limitPrice)}</strong></td>
                <td class="sensitive-num muted">${fmtKrwCompact(t.allocKrw)}</td>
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
    out.innerHTML = empty("보유 종목을 등록하면 추가 매수 시 평단 변화를 계산합니다.");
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
    out.innerHTML = empty("이 종목의 평단가가 비어 있습니다. 보유 종목에서 평단가를 입력해 주세요.");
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
          ? "추가 매수 수량을 입력해 주세요."
          : isDown
          ? `평단이 <strong>${Math.abs(r.avgShiftPct)}%</strong> 낮아지며, 매수가 대비 <strong>+${r.neededToBreakEvenPct}%</strong> 오르면 손익분기입니다.`
          : `불타기 매수로 평단이 <strong>${r.avgShiftPct}%</strong> 높아집니다.`
      }
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Tab 4 · 절세 & 배당
// ---------------------------------------------------------------------------
function renderTaxHarvest() {
  const el = $("tlhBody");
  if (!el) return;
  const realizedKrw = (Number(state.cgtRealizedYtdManwon) || 0) * 10000;
  const r = computeTaxLossHarvesting(ctx.stockItems, realizedKrw, ctx.fx);
  const BASIC = 2500000;
  const remainBase = Math.max(0, BASIC - realizedKrw);
  const taxableExcess = Math.max(0, realizedKrw - BASIC);
  const taxOwed = r.currentTaxOwed;

  const baseSummaryHtml = `
    <div class="alloc-summary" style="margin-bottom:8px;">
      <div>
        <div class="macro-label">올해 실현손익</div>
        <div class="macro-val ${clsOf(realizedKrw)} sensitive-num" style="font-size:13px;">${realizedKrw === 0 ? "₩0" : sKrw(realizedKrw)}</div>
      </div>
      <div>
        <div class="macro-label">${taxableExcess > 0 ? "공제 초과분" : "남은 비과세"}</div>
        <div class="macro-val ${taxableExcess > 0 ? "text-red" : "text-accent"} sensitive-num" style="font-size:13px;">
          ${taxableExcess > 0 ? fmtKrwCompact(taxableExcess) : fmtKrwCompact(remainBase)}
        </div>
      </div>
      <div>
        <div class="macro-label">예상 양도세 (22%)</div>
        <div class="macro-val ${taxOwed > 0 ? "text-red" : "text-green"} sensitive-num" style="font-size:13px;">${fmtKrw(taxOwed)}</div>
      </div>
    </div>
  `;

  if (!r.hasData) {
    const tip =
      taxOwed > 0
        ? `현재 실현이익이 250만 원 공제를 초과해 약 <strong>${fmtKrw(taxOwed)}</strong>의 양도세(22%)가 예상돼요. 직투 계좌에 손실 중인 미국 종목이 있으면 연말 손절 상계로 세금을 줄일 수 있어요.`
        : realizedKrw < 0
        ? `실현손실 ${fmtKrwCompact(Math.abs(realizedKrw))}이 있어 올해 총 <strong>${fmtKrwCompact(remainBase)}</strong>까지 비과세 익절이 가능해요.`
        : `해외주식 직투 매매차익은 연 250만 원까지 비과세(초과분 22% 과세)예요. 직투 미국 종목과 평단가를 등록하면 연말 손실 상계·비과세 익절 주수까지 자동 계산됩니다.`;
    el.innerHTML = `${baseSummaryHtml}<div class="coach-item ${taxOwed > 0 ? "high" : "good"}" style="margin-bottom:0;">${tip}</div>`;
    return;
  }

  el.innerHTML = `
    ${baseSummaryHtml}
    <div class="alloc-summary">
      <div><div class="macro-label">직투 평가이익</div><div class="macro-val text-green sensitive-num" style="font-size:13px;">${fmtKrwCompact(r.totalUnrealizedGainKrw)}</div></div>
      <div><div class="macro-label">직투 평가손실</div><div class="macro-val text-red sensitive-num" style="font-size:13px;">-${fmtKrwCompact(r.totalUnrealizedLossKrw)}</div></div>
      <div><div class="macro-label">손실포함 익절한도</div><div class="macro-val text-accent sensitive-num" style="font-size:13px;">${fmtKrwCompact(r.expandedTaxFreeGainRoom)}</div></div>
    </div>
    ${
      r.actions.length
        ? r.actions
            .map(
              (a) => `<div class="coach-item ${a.type === "LOSS_OFFSET" ? "medium" : "good"}">${a.type === "LOSS_OFFSET" ? "① 손실 상계" : "② 비과세 익절"} · ${a.desc}</div>`
            )
            .join("")
        : `<div class="coach-item">${taxOwed > 0 ? `손실 상계할 평가손실 종목이 없어 예상 납부세액은 ${fmtKrw(taxOwed)}입니다.` : "현재 실행할 절세 매매가 없습니다."}</div>`
    }
    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px;">
      <span class="muted" style="font-size:11.5px;">${taxOwed > 0 ? `절세 후 예상 양도세 ${fmtKrw(r.afterHarvestTaxOwed)}` : "예상 절세 효과 (22%)"}</span>
      <strong class="text-accent sensitive-num" style="font-size:15px;">${fmtKrw(r.totalTaxBenefitKrw)} 절감</strong>
    </div>
  `;
}

function renderAccountCoach() {
  const el = $("coachBody");
  if (!el) return;
  const r = computeAccountLocationCoach(ctx.stockItems, ctx.fx);
  if (!r.tips.length) {
    el.innerHTML = empty("보유 종목을 등록하면 일반 · ISA · 연금 최적 배치를 안내합니다.");
    return;
  }
  el.innerHTML = r.tips
    .map(
      (t) => `
    <div class="coach-item ${t.severity}">
      <div style="display:flex; justify-content:space-between; gap:6px; margin-bottom:2px;">
        <strong>${t.ticker}</strong>
        <span style="font-size:11px; font-weight:700;">${t.curAcct} → ${t.recAcct}</span>
      </div>
      ${t.reason}
    </div>`
    )
    .join("");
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
      <div class="bar-head"><span>연금저축 + IRP (900만 한도)</span><strong>${fmtKrwCompact(r.eligibleTotal)} / 900만</strong></div>
      <div class="bar-track"><div class="bar-fill" style="width:${r.pensionPct}%; background:var(--blue);"></div></div>
    </div>
    <div class="bar-row">
      <div class="bar-head"><span>ISA 연간 납입 (2,000만 한도)</span><strong>${fmtKrwCompact(r.isaKrw)} / 2,000만</strong></div>
      <div class="bar-track"><div class="bar-fill" style="width:${r.isaPct}%; background:var(--up);"></div></div>
    </div>
    <div style="display:flex; justify-content:space-between; font-size:12px; margin-top:6px;">
      <span class="muted">올해 예상 세액공제 환급 (${r.creditRatePct}%)</span>
      <strong class="text-green">${fmtKrw(r.refundKrw)}</strong>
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
  const L2 = Math.max(10000000, (Number(state.taxThresholdManwon) || 2000) * 10000);
  const pct = Math.min(100, (total / L2) * 100);
  const schdAnnualPsKrw = (state.payload?.schd?.annual_dividend_per_share || 1.0) * fx;
  const remainTo20M = Math.max(0, L2 - total);
  const addableSchd = schdAnnualPsKrw > 0 ? Math.floor(remainTo20M / schdAnnualPsKrw) : 0;

  const status =
    total > L2
      ? { cls: "high", txt: `종과세 기준을 ${fmtKrwCompact(total - L2)} 넘었어요. 배당주는 ISA·연금으로 옮기는 게 좋아요.` }
      : total > L1
      ? { cls: "medium", txt: `건보 1천만 넘었어요 · 종과세까진 ${fmtKrwCompact(remainTo20M)} 여유 (SCHD 약 ${addableSchd.toLocaleString()}주)` }
      : { cls: "good", txt: `여유 있어요 · 건보선까지 ${fmtKrwCompact(L1 - total)}, 종과세까지 ${fmtKrwCompact(remainTo20M)} 남음` };

  el.innerHTML = `
    <div style="display:flex; justify-content:space-between; margin-bottom:5px; font-size:12.5px;">
      <span>일반계좌 연 세전 금융소득 합산</span><strong class="sensitive-num">${fmtKrw(total)}</strong>
    </div>
    <div class="bar-track" style="position:relative; height:10px; overflow:visible;">
      <div class="bar-fill" style="width:${pct}%; background:${total > L2 ? "var(--down)" : total > L1 ? "var(--amber)" : "var(--up)"};"></div>
      <div style="position:absolute; left:${Math.min(95, (L1 / L2) * 100)}%; top:-3px; width:2px; height:16px; background:var(--amber);"></div>
    </div>
    <div style="display:flex; justify-content:space-between; font-size:10.5px; color:var(--muted); margin:5px 0 8px;">
      <span>0</span><span>1차 1,000만 (건보료)</span><span>2차 ${fmtKrwCompact(L2)} (종과세)</span>
    </div>
    <div class="coach-item ${status.cls}" style="margin-bottom:0;">${status.txt}</div>
  `;
}

function renderDividendSuite() {
  const el = $("divSuiteBody");
  if (!el) return;
  const d = computeDividendSuite(ctx.allItems, ctx.monthlyKrw, state);
  ctx.divSuite = d;
  const next = d.nextMilestone;

  const gapEl = $("divGapHint");
  if (gapEl) gapEl.textContent = d.gapRecommendation;

  el.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
      <div>
        <div class="macro-label">내 보유 전체 월 평균 배당 (세후)</div>
        <div class="text-green sensitive-num" style="font-size:22px; font-weight:800;">${fmtKrw(d.avgMonthlyNetKrw)}</div>
      </div>
      <span class="badge badge-15">${next.title} ${next.pct}%</span>
    </div>
    <div class="milestone-list">
      ${d.milestones
        .map(
          (m) => `
        <div class="milestone-card ${m.cleared ? "cleared" : ""}">
          <div style="font-size:10.5px; color:var(--muted); font-weight:700;">월 ${fmtKrwCompact(m.target)}</div>
          <div style="font-size:12px; font-weight:800; color:var(--text-strong); margin:2px 0 5px;">${m.cleared ? "✓ " : ""}${m.title}</div>
          <div class="bar-track" style="height:5px;"><div class="bar-fill" style="width:${m.pct}%; background:${m.cleared ? "var(--up)" : "var(--blue)"};"></div></div>
        </div>`
        )
        .join("")}
    </div>
    ${
      d.yocList.length
        ? `<table class="data-table" style="margin-top:12px;">
            <thead><tr><th>보유 배당종목</th><th>시가배당</th><th>내 평단 YoC</th><th>연 재투자 주수</th></tr></thead>
            <tbody>${d.yocList
              .slice(0, 6)
              .map(
                (y) => `<tr><td><strong>${y.title}</strong></td><td>${y.curYieldNetPct}%</td><td class="${y.yocNetPct >= y.curYieldNetPct ? "text-green" : ""}" style="font-weight:800;">${y.yocNetPct}%</td><td>+${y.annualFreeShares}주</td></tr>`
              )
              .join("")}</tbody>
          </table>`
        : ""
    }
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
        <div class="macro-label">목표 달성 예상 시점</div>
        <div style="font-size:17px; font-weight:800; color:var(--text-strong); margin-top:2px;">${f.reachLabel}</div>
        <div class="price-sub sensitive-num">필요 은퇴자산 ${fmtKrwCompact(f.requiredNestEggKrw)} · 현재 ${nowPct.toFixed(1)}%</div>
      </div>
    </div>
    <table class="data-table">
      <thead><tr><th>경과</th><th>예상 자산</th><th>배당 전환 시 월</th><th>달성률</th></tr></thead>
      <tbody>${f.yearlyRows
        .map(
          (r) => `<tr><td><strong>${r.year}년 후</strong></td><td class="sensitive-num">${fmtKrwCompact(r.capitalKrw)}</td><td class="text-green sensitive-num" style="font-weight:800;">${fmtKrwCompact(r.monthlyIfSwitchedKrw)}</td><td>${r.achievedPct}%</td></tr>`
        )
        .join("")}</tbody>
    </table>
  `;
}

async function exportReport() {
  if (!ctx) return;
  const total = ctx.attr.currentValKrw || 1;
  const top = [...ctx.allItems]
    .sort((a, b) => b.valKrw - a.valKrw)
    .slice(0, 5)
    .map((it) => ({ label: it.displayTitle || it.ticker, pct: (it.valKrw / total) * 100 }));
  const totalPct = ctx.attr.truePrincipalKrw > 0 ? (ctx.attr.unrealizedTrueKrw / ctx.attr.truePrincipalKrw) * 100 : 0;
  const ok = await exportMonthlyReportCardPng({
    totalValKrw: ctx.attr.currentValKrw,
    lifetimeReturnKrw: ctx.attr.unrealizedTrueKrw,
    lifetimeReturnPct: totalPct,
    xirrPct: totalPct,
    alphaVsVooPct: null,
    monthlyDivKrw: ctx.divSuite ? ctx.divSuite.avgMonthlyNetKrw : 0,
    xrayScore: ctx.xray.score,
    xrayGrade: ctx.xray.grade,
    topHoldings: top,
    zenMode: !!state.zenMode,
    darkMode: isDarkActive(),
  });
  showToast(ok ? "월간 리포트 카드 이미지를 저장했습니다" : "이미지 생성에 실패했습니다");
}

function bindOnce() {
  if (bound) return;
  bound = true;

  const rerenderAll = () => ctx && ctx.rerender && ctx.rerender();
  const numIn = (id, key, opts = {}) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener("input", () => {
      state[key] = Math.max(opts.min ?? 0, Number(el.value) || 0);
      saveLocalState();
      rerenderAll();
    });
  };

  $("fxCohortSelect")?.addEventListener("change", (e) => {
    state.fxCohortPreset = e.target.value;
    saveLocalState();
    rerenderAll();
  });
  numIn("customAvgFxInput", "customAvgFx", { min: 0 });
  numIn("cgtRealizedInput", "cgtRealizedYtdManwon", { min: -1e9 });
  numIn("pensionInput", "pensionPaidManwon");
  numIn("irpInput", "irpPaidManwon");
  numIn("isaInput", "isaPaidManwon");
  numIn("fireSaveInput", "fireMonthlySaveManwon");
  numIn("fireCagrInput", "fireGrowthCagrPct");
  numIn("fireYieldInput", "fireRetireYieldPct", { min: 0.5 });
  numIn("fireTargetInput", "fireTargetMonthlyManwon", { min: 10 });

  $("highIncomeCheck")?.addEventListener("change", (e) => {
    state.highIncomeTax = e.target.checked;
    saveLocalState();
    rerenderAll();
  });
  $("calMineToggle")?.addEventListener("change", (e) => {
    state.calOnlyMine = e.target.checked;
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
    }
  });
}
