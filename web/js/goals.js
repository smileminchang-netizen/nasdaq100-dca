/* Goals Tab — Account-by-Account Goals, Live Sync with My Assets, Auto-Accumulation Schedule & Checklists */

import {
  state,
  saveLocalState,
  fmtKrw,
  fmtKrwCompact,
  showToast,
  openModalSheet,
  closeModalSheet,
  attachSheetSwipeDismiss,
  mapLegacyAccountToGoalId,
} from "./state.js";

const ALLOC_PALETTE = ["#2563eb", "#059669", "#7c3aed", "#d97706", "#0891b2", "#dc2626", "#64748b"];

export function createDefaultGoals() {
  return [
    {
      id: "goal_hanwha_irp",
      name: "한화생명 IRP",
      role: "",
      badge: "IRP",
      currentManwon: 120,
      targetManwon: 0,
      isAutoOngoing: true,
      monthlyGoalManwon: 40,
      monthlyNote: "",
      taxCategory: "irp",
      deadlineDate: "",
      deadlineLabel: "",
      autoSchedule: {
        enabled: true,
        baseManwon: 120,
        monthlyAddManwon: 40,
        startDate: "2027-01-25",
      },
      dcaTracker: null,
      milestone: null,
      nvdaCapPct: null,
      allocations: [
        { name: "미국나스닥 펀드", pct: 70, color: "#2563eb" },
        { name: "적격 TDF 2050", pct: 30, color: "#059669" },
      ],
      checklist: [
        { id: "c_irp_1", text: "매달 25일 40만 자동이체", done: false },
        { id: "c_irp_2", text: "연말정산 공제 확인", done: false },
      ],
    },
    {
      id: "goal_pension_fund",
      name: "연금저축펀드",
      role: "",
      badge: "연금저축",
      currentManwon: 0,
      targetManwon: 420,
      monthlyGoalManwon: 35,
      monthlyNote: "",
      taxCategory: "pension",
      deadlineDate: "",
      deadlineLabel: "",
      autoSchedule: null,
      dcaTracker: null,
      milestone: null,
      nvdaCapPct: null,
      allocations: [
        { name: "미국S&P500(환노출)", pct: 65, color: "#2563eb" },
        { name: "미국나스닥100(환노출)", pct: 35, color: "#7c3aed" },
      ],
      checklist: [
        { id: "c_pen_1", text: "연 900만 공제 채우기", done: false },
        { id: "c_pen_2", text: "환노출 ETF 매수", done: false },
      ],
    },
    {
      id: "goal_kis_dc",
      name: "한국투자 퇴직연금 DC",
      role: "",
      badge: "DC",
      currentManwon: 0,
      targetManwon: 10000,
      monthlyGoalManwon: 0,
      monthlyNote: "",
      taxCategory: "dc",
      deadlineDate: "",
      deadlineLabel: "",
      autoSchedule: null,
      dcaTracker: {
        enabled: true,
        initialPct: 35,
        totalTranches: 5,
        doneInitial: false,
        doneTranches: 0,
        parkingLabel: "나머지 65% 파킹 후 4~6개월 분할",
      },
      milestone: null,
      nvdaCapPct: null,
      allocations: [
        { name: "미국S&P500", pct: 50, color: "#2563eb" },
        { name: "미국나스닥100", pct: 20, color: "#7c3aed" },
        { name: "안전자산(TDF·채권혼합)", pct: 30, color: "#059669" },
      ],
      checklist: [
        { id: "c_dc_1", text: "초기 3,500만 바로 매수", done: false },
        { id: "c_dc_2", text: "남은 돈 파킹 ETF 매수", done: false },
        { id: "c_dc_3", text: "4~6개월 분할 매수 끝내기", done: false },
      ],
    },
    {
      id: "goal_namu_isa",
      name: "나무증권 ISA",
      role: "",
      badge: "ISA",
      currentManwon: 0,
      targetManwon: 4800,
      monthlyGoalManwon: 0,
      monthlyNote: "",
      taxCategory: "isa",
      deadlineDate: "2027-02-05",
      deadlineLabel: "만기",
      autoSchedule: null,
      dcaTracker: {
        enabled: true,
        initialPct: 45,
        totalTranches: 4,
        doneInitial: false,
        doneTranches: 0,
        parkingLabel: "나머지 파킹 후 3~5개월 분할",
      },
      milestone: {
        label: "비과세 수익 한도",
        currentManwon: 0,
        targetManwon: 200,
      },
      nvdaCapPct: null,
      allocations: [
        { name: "타미당(TIGER 미배당)", pct: 100, color: "#059669" },
      ],
      checklist: [
        { id: "c_isa_1", text: "27.02.05까지 해지 금지", done: false },
        { id: "c_isa_2", text: "4,800만 입금 · 절반 바로 매수", done: false },
        { id: "c_isa_3", text: "남은 돈 3~5개월 분할 매수", done: false },
        { id: "c_isa_4", text: "수익 200만 달성 시 연금전환", done: false },
      ],
    },
    {
      id: "goal_overseas_direct",
      name: "해외주식 직투",
      role: "",
      badge: "직투",
      currentManwon: 0,
      targetManwon: 2400,
      monthlyGoalManwon: 200,
      monthlyNote: "",
      taxCategory: "cgt",
      deadlineDate: "",
      deadlineLabel: "",
      autoSchedule: null,
      dcaTracker: null,
      milestone: {
        label: "양도세 비과세 공제",
        currentManwon: 0,
        targetManwon: 250,
      },
      nvdaCapPct: 15,
      allocations: [
        { name: "QQQM", pct: 70, color: "#2563eb" },
        { name: "QLD", pct: 30, color: "#7c3aed" },
      ],
      checklist: [
        { id: "c_ov_1", text: "자사주 손실보전 확인 후 매도", done: false },
        { id: "c_ov_2", text: "목돈 1/3 바로 매수 · 2/3 분할", done: false },
        { id: "c_ov_3", text: "12월 250만 공제 익절", done: false },
      ],
    },
  ];
}

export function ensureGoalsInitialized() {
  if (!Array.isArray(state.goals) || state.goals.length === 0) {
    state.goals = createDefaultGoals();
    saveLocalState();
  } else {
    // Auto-clean legacy wordy AI preset labels in existing saved goals without touching user numbers/checks
    const cleanDefaults = Object.fromEntries(createDefaultGoals().map((x) => [x.id, x]));
    let dirty = false;
    state.goals.forEach((g) => {
      const def = cleanDefaults[g.id];
      if (!def) return;
      if (g.id === "goal_hanwha_irp") {
        if (!g.autoSchedule) {
          g.autoSchedule = { ...def.autoSchedule };
          dirty = true;
        }
        if (!g.isAutoOngoing) {
          g.isAutoOngoing = true;
          g.targetManwon = 0;
          g.monthlyNote = "";
          dirty = true;
        }
      }
      if (/풀충전|전담 기지|확정 수익|엔진|전체 자산 코어|성과급 1억|연 420만|월 40만|회사 매칭|세액공제용|배당 절세|성장주|성장 · 레버리지/.test(g.role || "")) {
        g.role = "";
        g.badge = def.badge;
        g.monthlyNote = def.monthlyNote;
        if (g.dcaTracker && def.dcaTracker) g.dcaTracker.parkingLabel = def.dcaTracker.parkingLabel;
        if (g.milestone && def.milestone) g.milestone.label = def.milestone.label;
        dirty = true;
      }
      if (g.id === "goal_overseas_direct" && g.monthlyNote === "월 200만 적립") {
        g.monthlyNote = "";
        dirty = true;
      }
    });
    if (dirty) saveLocalState();
  }
  return state.goals;
}

/**
 * Compute recurring monthly auto-accumulation total from startDate up to today,
 * plus next deposit date and year-end projected cumulative total.
 */
export function computeAutoScheduleStatus(sched, now = new Date()) {
  if (!sched || !sched.enabled) return null;
  const base = Math.max(0, Number(sched.baseManwon) || 0);
  const monthly = Math.max(0, Number(sched.monthlyAddManwon) || 0);
  const parts = String(sched.startDate || "2027-01-25").split("-").map(Number);
  const sy = parts[0] || now.getFullYear();
  const sm = parts[1] || 1;
  const sd = Math.max(1, Math.min(28, parts[2] || 25));

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let completedCount = 0;
  let ytdCount = 0;
  let nextDate = null;

  // Iterate monthly deposit dates from startDate up to end of current year + 1 month
  for (let mOffset = 0; mOffset < 120; mOffset++) {
    const dt = new Date(sy, sm - 1 + mOffset, sd);
    if (dt <= today) {
      completedCount++;
      if (dt.getFullYear() === today.getFullYear()) ytdCount++;
    } else {
      nextDate = dt;
      break;
    }
  }

  // Count how many deposits occur from startDate through Dec 31 of the current year
  const endOfYear = new Date(today.getFullYear(), 11, 31);
  let yearEndCount = 0;
  for (let mOffset = 0; mOffset < 120; mOffset++) {
    const dt = new Date(sy, sm - 1 + mOffset, sd);
    if (dt <= endOfYear) yearEndCount++;
    else break;
  }

  const totalNowManwon = base + completedCount * monthly;
  const yearEndTotalManwon = base + yearEndCount * monthly;
  const nextDateStr = nextDate
    ? `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, "0")}-${String(nextDate.getDate()).padStart(2, "0")}`
    : "";
  const nextDDay = nextDate ? Math.ceil((nextDate.getTime() - today.getTime()) / 86400000) : 0;

  return {
    baseManwon: base,
    monthlyAddManwon: monthly,
    dayOfMonth: sd,
    completedCount,
    ytdCount,
    totalNowManwon,
    yearEndTotalManwon,
    nextDateStr,
    nextDDay,
    nextTotalManwon: totalNowManwon + monthly,
  };
}

function fmtManwon(manwon) {
  return fmtKrwCompact(Math.round(Number(manwon || 0) * 10000));
}

function calcDDayInfo(dateStr) {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T00:00:00`);
  if (isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.ceil((target.getTime() - today.getTime()) / 86400000);
  if (diffDays > 0) return { label: `D-${diffDays}`, cls: "badge-05", detail: `${dateStr}까지 해지 금지` };
  if (diffDays === 0) return { label: "D-Day", cls: "badge-15", detail: `${dateStr} 의무기간 만료일` };
  return { label: "의무기간 완료", cls: "badge-15", detail: `${dateStr} 만료 · 해지/연금전환 가능` };
}

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function calcDcaProgressPct(dca) {
  if (!dca || !dca.enabled) return 0;
  const initW = Math.max(0, Math.min(100, Number(dca.initialPct) || 35));
  const restW = 100 - initW;
  const totalT = Math.max(1, Number(dca.totalTranches) || 5);
  const doneT = Math.max(0, Math.min(totalT, Number(dca.doneTranches) || 0));
  return Math.round((dca.doneInitial ? initW : 0) + (doneT / totalT) * restW);
}

let boundGoalsEvents = false;
let editingGoalId = null;
let inlineAllocEditGoalId = null;
let lastAllItems = [];
let onJumpToAddAssetCb = null;

/**
 * Group `내 자산` items by goal account ID for live balance, principal, gain & NVDA cap checks.
 */
function buildLinkedAccountStats(allItems) {
  const byGoal = {};
  (allItems || []).forEach((it) => {
    const gid = mapLegacyAccountToGoalId(it.accountId || it.account);
    if (!byGoal[gid]) {
      byGoal[gid] = { valKrw: 0, costKrw: 0, gainKrw: 0, count: 0, items: [], nvdaValKrw: 0 };
    }
    const b = byGoal[gid];
    b.valKrw += it.valKrw || 0;
    b.costKrw += it.costKrw || 0;
    b.gainKrw += (it.valKrw || 0) - (it.costKrw || 0);
    b.count++;
    b.items.push(it);
    if (it.ticker === "NVDA") b.nvdaValKrw += it.valKrw || 0;
  });
  return byGoal;
}

export function renderGoals(allItems = null, opts = {}) {
  if (Array.isArray(allItems)) lastAllItems = allItems;
  if (opts.onJumpAddAsset) onJumpToAddAssetCb = opts.onJumpAddAsset;

  const goals = ensureGoalsInitialized();
  const sumEl = document.getElementById("goalsSummaryCard");
  const listEl = document.getElementById("goalsCardsList");
  if (!sumEl || !listEl) return;

  const linkedMap = buildLinkedAccountStats(lastAllItems);

  // Resolve effective contribution amount for each goal:
  // Holdings in `내 자산` stay separated as valuation/P&L and NEVER overwrite manual contribution goals.
  // Priority: 1) AutoSchedule accumulated (e.g. Hanwha IRP) -> 2) Manual currentManwon
  const resolved = goals.map((g) => {
    const linked = linkedMap[g.id] || null;
    const sched = computeAutoScheduleStatus(g.autoSchedule);
    const linkedValManwon = linked && linked.valKrw > 0 ? Math.round(linked.valKrw / 10000) : 0;
    const linkedCostManwon = linked && linked.costKrw > 0 ? Math.round(linked.costKrw / 10000) : 0;
    const linkedGainManwon = linked ? Math.round(linked.gainKrw / 10000) : 0;
    const isOngoing = !!g.isAutoOngoing || (!!sched && (!g.targetManwon || g.targetManwon <= 0));

    let effectiveCurManwon = Math.max(0, Number(g.currentManwon) || 0);
    let sourceTag = "수동 입력";
    if (sched) {
      effectiveCurManwon = sched.totalNowManwon;
      sourceTag = "자동 적립";
    }

    return { g, linked, sched, isOngoing, linkedValManwon, linkedCostManwon, linkedGainManwon, effectiveCurManwon, sourceTag };
  });

  // Overall Totals (only accounts with explicit contribution targets; cap each account at its target so excess never eats other accounts)
  const targetGoals = resolved.filter((r) => !r.isOngoing && Number(r.g.targetManwon) > 0);
  const totalTgt = targetGoals.reduce((a, r) => a + Math.max(0, Number(r.g.targetManwon) || 0), 0);
  const totalCur = targetGoals.reduce(
    (a, r) => a + Math.min(r.effectiveCurManwon, Math.max(0, Number(r.g.targetManwon) || 0)),
    0
  );
  const totalRemain = Math.max(0, totalTgt - totalCur);
  const totalPct = totalTgt > 0 ? Math.min(100, (totalCur / totalTgt) * 100) : 0;
  const ongoingTotal = resolved.filter((r) => r.isOngoing).reduce((a, r) => a + r.effectiveCurManwon, 0);

  let totalChecks = 0;
  let doneChecks = 0;
  goals.forEach((g) => {
    (g.checklist || []).forEach((c) => {
      totalChecks++;
      if (c.done) doneChecks++;
    });
  });

  // Tax-Advantaged Limit Summary (strictly based on contribution progress, NOT held asset market value)
  const irpRes = resolved.find((r) => r.g.taxCategory === "irp");
  const penRes = resolved.find((r) => r.g.taxCategory === "pension");
  const isaRes = resolved.find((r) => r.g.taxCategory === "isa");
  const cgtRes = resolved.find((r) => r.g.taxCategory === "cgt");

  // Hanwha IRP personal contribution this year (half of monthly 40만 = 20만/회)
  const irpPersonalYtd = irpRes?.sched
    ? irpRes.sched.ytdCount * (irpRes.sched.monthlyAddManwon * 0.5)
    : irpRes
    ? Math.round(irpRes.effectiveCurManwon * 0.5)
    : 0;
  const penCur = penRes ? Math.min(600, penRes.effectiveCurManwon) : 0;
  const taxCreditCur = Math.min(900, irpPersonalYtd + penCur);
  const taxCreditPct = Math.min(100, (taxCreditCur / 900) * 100);

  const isaCur = isaRes ? isaRes.effectiveCurManwon : 0;
  const isaTgt = isaRes ? Math.max(1, Number(isaRes.g.targetManwon) || 4800) : 4800;
  const isaPct = Math.min(100, (isaCur / isaTgt) * 100);
  const isaDDay = isaRes ? calcDDayInfo(isaRes.g.deadlineDate) : null;

  const cgtManualCur = cgtRes?.g.milestone ? Math.max(0, Number(cgtRes.g.milestone.currentManwon) || 0) : 0;
  const cgtCur = cgtManualCur > 0 ? cgtManualCur : Math.max(0, Number(state.cgtRealizedYtdManwon) || 0);
  const cgtTgt = cgtRes?.g.milestone ? Math.max(1, Number(cgtRes.g.milestone.targetManwon) || 250) : 250;
  const cgtPct = Math.min(100, (cgtCur / cgtTgt) * 100);

  sumEl.innerHTML = `
    <div class="card-title">
      <strong>납입 목표 현황</strong>
      <span class="badge badge-10">
        목표 ${targetGoals.length}개 · 체크 ${doneChecks}/${totalChecks}
      </span>
    </div>

    <div style="display:flex; justify-content:space-between; align-items:flex-end; gap:8px; margin-bottom:6px;">
      <div>
        <div class="macro-label">납입 진행 / 목표</div>
        <div style="font-size:22px; font-weight:800; color:var(--text-strong); letter-spacing:-0.5px;" class="sensitive-num">
          ${fmtManwon(totalCur)} <span class="muted" style="font-size:13.5px; font-weight:600;">/ ${fmtManwon(totalTgt)}</span>
        </div>
        <div class="muted sensitive-num" style="font-size:11px; margin-top:2px;">
          ${totalRemain > 0 ? `남은 납입 ${fmtManwon(totalRemain)}` : "목표 납입 완료"}${ongoingTotal > 0 ? ` · IRP 자동적립 ${fmtManwon(ongoingTotal)} 별도` : ""}
        </div>
      </div>
      <div style="font-size:22px; font-weight:800; color:var(--blue);">${totalPct.toFixed(1)}%</div>
    </div>

    <div class="bar-track" style="height:9px; margin-bottom:14px;">
      <div class="bar-fill" style="width:${totalPct}%; background:var(--blue);"></div>
    </div>

    <div class="goal-tax-box">
      <div style="font-size:12px; font-weight:800; color:var(--text-strong); margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
        <span>올해 절세 한도</span>
        ${isaDDay ? `<span class="badge ${isaDDay.cls}" style="font-size:10px;">ISA ${isaDDay.label}</span>` : ""}
      </div>

      <div class="bar-row" style="margin-bottom:8px;">
        <div class="bar-head" style="font-size:11.5px;">
          <span>연금·IRP 공제 (900만)</span>
          <strong class="sensitive-num">${fmtManwon(taxCreditCur)} / 900만</strong>
        </div>
        <div class="bar-track" style="height:6px;"><div class="bar-fill" style="width:${taxCreditPct}%; background:#2563eb;"></div></div>
      </div>

      <div class="bar-row" style="margin-bottom:8px;">
        <div class="bar-head" style="font-size:11.5px;">
          <span>나무 ISA (${fmtManwon(isaTgt)})</span>
          <strong class="sensitive-num">${fmtManwon(isaCur)} / ${fmtManwon(isaTgt)}</strong>
        </div>
        <div class="bar-track" style="height:6px;"><div class="bar-fill" style="width:${isaPct}%; background:#059669;"></div></div>
      </div>

      <div class="bar-row" style="margin-bottom:0;">
        <div class="bar-head" style="font-size:11.5px;">
          <span>해외 양도세 공제 (250만)</span>
          <strong class="sensitive-num">${fmtManwon(cgtCur)} / ${fmtManwon(cgtTgt)}</strong>
        </div>
        <div class="bar-track" style="height:6px;"><div class="bar-fill" style="width:${cgtPct}%; background:#7c3aed;"></div></div>
      </div>
    </div>

    <div style="display:flex; gap:8px; margin-top:12px;">
      <button id="addNewGoalBtn" class="primary-btn" type="button" style="margin-top:0; flex:1; padding:10px; font-size:12.5px;">+ 계좌 추가</button>
      <button id="resetPresetGoalsBtn" class="secondary-btn" type="button" style="padding:10px 12px; font-size:12px;">초기화</button>
    </div>
  `;

  listEl.innerHTML = resolved
    .map(({ g, linked, sched, isOngoing, linkedValManwon, linkedCostManwon, linkedGainManwon, effectiveCurManwon, sourceTag }) => {
      const tgt = Math.max(1, Number(g.targetManwon) || 1);
      const pct = Math.min(100, (effectiveCurManwon / tgt) * 100);
      const remain = Math.max(0, tgt - effectiveCurManwon);
      const dday = calcDDayInfo(g.deadlineDate);

      // Clean top amount display: for ongoing auto-invest (Hanwha IRP), show ONLY current total accumulated amount
      const amountBlockHtml = isOngoing
        ? `
          <div class="goal-subbox" style="margin-top:6px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <div>
              <div style="font-size:12px; font-weight:700; color:var(--text-strong);">현재 총 적립액</div>
              <div class="muted" style="font-size:11px; margin-top:2px;">
                ${sched ? `매월 ${sched.dayOfMonth}일 +${sched.monthlyAddManwon}만 자동 누적` : "정기 자동 적립 계좌"}
              </div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:20px; font-weight:800; color:var(--blue);" class="sensitive-num">${fmtManwon(effectiveCurManwon)}</div>
              <button type="button" class="link-btn" data-goal-quick-amt="${g.id}" style="font-size:11px; margin-top:2px;">기존 적립액 수정</button>
            </div>
          </div>
        `
        : `
          <div class="goal-progress-wrap">
            <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:4px;">
              <span style="font-size:13.5px; font-weight:800; color:var(--text-strong);" class="sensitive-num">
                납입 ${fmtManwon(effectiveCurManwon)} <span class="muted" style="font-size:11.5px; font-weight:600;">/ ${fmtManwon(tgt)}</span>
              </span>
              <span style="font-size:13px; font-weight:800; color:${pct >= 100 ? "var(--up-strong)" : "var(--blue)"};">${pct.toFixed(1)}%</span>
            </div>
            <div class="bar-track" style="height:8px;">
              <div class="bar-fill" style="width:${pct}%; background:${pct >= 100 ? "var(--up)" : "var(--blue)"};"></div>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:6px;">
              <span class="muted sensitive-num" style="font-size:11px;">
                ${remain > 0 ? `남은 납입 ${fmtManwon(remain)}` : "목표 납입 달성"}
              </span>
              <div style="display:flex; gap:10px; align-items:center;">
                <button type="button" class="link-btn" data-goal-add-amt="${g.id}" style="font-size:11.5px; font-weight:700;">+ 납입 추가</button>
                <button type="button" class="link-btn" data-goal-quick-amt="${g.id}" style="font-size:11.5px; color:var(--muted);">납입액 수정</button>
              </div>
            </div>
            ${g.monthlyNote ? `<div class="muted" style="font-size:11px; margin-top:4px;">${escHtml(g.monthlyNote)}</div>` : ""}
          </div>
        `;

      // Toss-style Linked Holdings List (per-stock Valuation + P&L amount & %)
      let linkedStripHtml = "";
      if (linked && linked.items.length) {
        const totalGainKrw = linked.gainKrw || 0;
        const totalCostKrw = linked.costKrw || 0;
        const totalRetPct = totalCostKrw > 0 ? (totalGainKrw / totalCostKrw) * 100 : 0;
        const totCls = totalGainKrw > 1 ? "text-green" : totalGainKrw < -1 ? "text-red" : "muted";
        const totSign = totalGainKrw > 0 ? "+" : totalGainKrw < 0 ? "-" : "";

        const rowsHtml = linked.items
          .map((it) => {
            const val = it.valKrw || 0;
            const cost = it.costKrw || 0;
            const pnl = val - cost;
            const pctVal = cost > 0 ? (pnl / cost) * 100 : 0;
            const cls = pnl > 1 ? "text-green" : pnl < -1 ? "text-red" : "muted";
            const sgn = pnl > 0 ? "+" : pnl < 0 ? "-" : "";
            const title = it.displayTitle || it.ticker;
            const avatarTxt = it.isKr ? title.slice(0, 2) : String(it.ticker || title).slice(0, 3);
            const subLeft =
              it.kind === "stock"
                ? `${Number(it.qty || 0).toLocaleString()}주`
                : `원금 ${fmtKrwCompact(cost)}`;
            const pnlLine = it.hasCost
              ? `<span class="${cls} sensitive-num">${sgn}${fmtKrw(Math.abs(pnl))} (${pctVal >= 0 ? "+" : ""}${pctVal.toFixed(1)}%)</span>`
              : `<span class="muted">평단 미입력</span>`;
            const tapAttr =
              it.kind !== "stock"
                ? ""
                : it.isKr
                ? `data-kr-ticker="${it.ticker}"`
                : it.isEtf
                ? `data-etf-chart="${it.ticker}"`
                : `data-ticker="${it.ticker}"`;

            const actionBtns =
              it.kind === "custom"
                ? `<div class="toss-hold-actions">
                     <button type="button" class="toss-mini-btn" data-edit-custom="${it.id}" title="수정">수정</button>
                     <button type="button" class="toss-mini-btn del" data-del-custom="${it.id}" title="삭제">✕</button>
                   </div>`
                : `<div class="toss-hold-actions">
                     <button type="button" class="toss-mini-btn" data-edit-hold="${it.holdKey}" title="수정">수정</button>
                     <button type="button" class="toss-mini-btn del" data-del-hold="${it.holdKey}" title="삭제">✕</button>
                   </div>`;

            return `
              <div class="toss-hold-row" ${tapAttr} style="${tapAttr ? "cursor:pointer;" : ""}">
                <div class="toss-hold-left">
                  <div class="toss-avatar">${escHtml(avatarTxt)}</div>
                  <div style="min-width:0;">
                    <div class="toss-hold-name">${escHtml(title)}</div>
                    <div class="toss-hold-sub">${subLeft}</div>
                  </div>
                </div>
                <div class="toss-hold-right">
                  <div class="toss-hold-val sensitive-num">${fmtKrw(val)}</div>
                  <div class="toss-hold-pnl">${pnlLine}</div>
                </div>
                ${actionBtns}
              </div>
            `;
          })
          .join("");

        linkedStripHtml = `
          <div class="toss-hold-box">
            <div class="toss-hold-head">
              <span>보유 종목 <strong>${linked.count}</strong></span>
              <span class="${totCls} sensitive-num" style="font-weight:800;">
                ${totSign}${fmtKrw(Math.abs(totalGainKrw))} (${totalRetPct >= 0 ? "+" : ""}${totalRetPct.toFixed(1)}%)
              </span>
            </div>
            <div class="toss-hold-list">${rowsHtml}</div>
          </div>
        `;
      }

      // Portfolio allocation stacked bar + Inline Editor
      const allocs = Array.isArray(g.allocations) ? g.allocations : [];
      const allocSum = Math.max(1, allocs.reduce((a, x) => a + (Number(x.pct) || 0), 0));
      const allocBarHtml = allocs
        .map((a, idx) => {
          const w = ((Number(a.pct) || 0) / allocSum) * 100;
          const col = a.color || ALLOC_PALETTE[idx % ALLOC_PALETTE.length];
          return `<div style="width:${w}%; background:${col};"></div>`;
        })
        .join("");
      const allocLegendHtml = allocs
        .map((a, idx) => {
          const col = a.color || ALLOC_PALETTE[idx % ALLOC_PALETTE.length];
          return `<span><span style="color:${col};">●</span> ${escHtml(a.name)} <strong>${a.pct}%</strong></span>`;
        })
        .join("");

      const isEditingInlineAlloc = inlineAllocEditGoalId === g.id;
      const inlineAllocEditorHtml = isEditingInlineAlloc
        ? `
          <div class="goal-subbox" style="margin-top:8px;" data-inline-alloc-box="${g.id}">
            <div class="inline-alloc-rows">
              ${allocs
                .map(
                  (a) => `
                <div class="inline-alloc-row" style="display:grid; grid-template-columns:1fr 68px 28px; gap:5px; margin-bottom:5px; align-items:center;">
                  <input type="text" class="ia-name goal-chk-input" value="${escHtml(a.name)}" placeholder="종목/펀드명" />
                  <input type="number" class="ia-pct goal-chk-input" min="0" max="100" step="5" value="${Number(a.pct) || 0}" style="text-align:right;" />
                  <button type="button" class="secondary-btn ia-rm" style="padding:5px 0; font-size:11px;">✕</button>
                </div>`
                )
                .join("")}
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-top:7px;">
              <button type="button" class="link-btn" data-ia-add="${g.id}" style="font-size:11.5px;">+ 종목 추가</button>
              <div style="display:flex; gap:6px;">
                <button type="button" class="secondary-btn" data-ia-cancel="${g.id}" style="padding:5px 10px; font-size:11.5px;">취소</button>
                <button type="button" class="primary-btn" data-ia-save="${g.id}" style="margin-top:0; padding:5px 12px; font-size:11.5px; width:auto;">비중 저장</button>
              </div>
            </div>
          </div>
        `
        : "";

      // DCA Tranche Tracker
      let dcaHtml = "";
      if (g.dcaTracker && g.dcaTracker.enabled) {
        const dca = g.dcaTracker;
        const dcaPct = calcDcaProgressPct(dca);
        const totalT = Math.max(1, Number(dca.totalTranches) || 5);
        const pills = [
          `<button type="button" class="goal-tranche-btn ${dca.doneInitial ? "done" : ""}" data-goal-init="${g.id}">초기 ${dca.initialPct}%</button>`,
        ];
        for (let i = 1; i <= totalT; i++) {
          pills.push(
            `<button type="button" class="goal-tranche-btn ${i <= (dca.doneTranches || 0) ? "done" : ""}" data-goal-tranche="${g.id}" data-t-idx="${i}">${i}회차</button>`
          );
        }
        dcaHtml = `
          <div class="goal-subbox">
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; margin-bottom:6px;">
              <strong style="color:var(--text-strong);">분할 매수 진행률</strong>
              <span class="text-accent" style="font-weight:800;">${dcaPct}% 완료</span>
            </div>
            <div class="muted" style="font-size:11px; margin-bottom:7px;">${escHtml(dca.parkingLabel || "")}</div>
            <div class="goal-tranche-row">${pills.join("")}</div>
          </div>
        `;
      }

      // Namu ISA Monthly Dividend Estimate (replaces old separate SCHD tab cleanly!)
      let isaDivHtml = "";
      if (g.taxCategory === "isa") {
        const curMonthlyDivKrw =
          linked && linked.items.length
            ? linked.items.reduce((a, it) => a + ((it.annualDivUsdNet || 0) * (Number(state.fxRate) || 1350)) / 12, 0)
            : Math.round((effectiveCurManwon * 10000 * 0.035) / 12);
        const tgtMonthlyDivKrw = Math.round((tgt * 10000 * 0.035) / 12);
        isaDivHtml = `
          <div class="goal-subbox" style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <div>
              <div style="font-size:11.5px; font-weight:700; color:var(--text-strong);">타미당 예상 월배당</div>
              <div class="muted" style="font-size:10.5px;">목표 ${fmtManwon(tgt)} 달성 시 약 ${fmtKrwCompact(tgtMonthlyDivKrw)}/월</div>
            </div>
            <div class="text-green sensitive-num" style="font-size:15px; font-weight:800;">${fmtKrw(curMonthlyDivKrw)}/월</div>
          </div>
        `;
      }

      // Milestone Tracker (ISA 200만 비과세 auto-linked to ISA unrealized gain if > 0; Direct 250만 CGT)
      let milestoneHtml = "";
      if (g.milestone && g.milestone.targetManwon > 0) {
        let mCur = Math.max(0, Number(g.milestone.currentManwon) || 0);
        let mAutoNote = "";
        if (g.taxCategory === "isa" && mCur === 0 && linkedGainManwon > 0) {
          mCur = linkedGainManwon;
          mAutoNote = " (평가이익 연동)";
        } else if (g.taxCategory === "cgt" && mCur === 0 && Number(state.cgtRealizedYtdManwon) > 0) {
          mCur = Number(state.cgtRealizedYtdManwon);
          mAutoNote = " (실현손익 연동)";
        }
        const mTgt = Math.max(1, Number(g.milestone.targetManwon) || 1);
        const mPct = Math.min(100, (mCur / mTgt) * 100);
        milestoneHtml = `
          <div class="goal-subbox">
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; margin-bottom:5px;">
              <strong style="color:var(--text-strong);">${escHtml(g.milestone.label)}<span class="muted" style="font-weight:500;">${mAutoNote}</span></strong>
              <strong class="text-green sensitive-num">${fmtManwon(mCur)} / ${fmtManwon(mTgt)} (${mPct.toFixed(0)}%)</strong>
            </div>
            <div class="bar-track" style="height:6px;">
              <div class="bar-fill" style="width:${mPct}%; background:${mPct >= 100 ? "#059669" : "#7c3aed"};"></div>
            </div>
          </div>
        `;
      }

      // NVDA Cap Warning (Direct Overseas account)
      let nvdaWarnHtml = "";
      if (g.nvdaCapPct) {
        const nvdaPct =
          linked && linked.valKrw > 0 && linked.nvdaValKrw > 0
            ? Number(((linked.nvdaValKrw / linked.valKrw) * 100).toFixed(1))
            : null;
        if (nvdaPct !== null && nvdaPct > g.nvdaCapPct) {
          nvdaWarnHtml = `<div class="coach-item high" style="margin:8px 0 0; font-size:11.5px;">NVDA 비중이 <strong>${nvdaPct}%</strong>예요 (${g.nvdaCapPct}% 넘어서 조금 줄이는 게 좋아요)</div>`;
        } else if (nvdaPct !== null && nvdaPct >= 10) {
          nvdaWarnHtml = `<div class="coach-item medium" style="margin:8px 0 0; font-size:11.5px;">NVDA 비중 <strong>${nvdaPct}%</strong> (10~${g.nvdaCapPct}% 안쪽 유지)</div>`;
        } else {
          nvdaWarnHtml = `<div class="muted" style="font-size:11px; margin-top:6px;">NVDA ${g.nvdaCapPct}% 이하 유지${nvdaPct !== null ? ` (현재 ${nvdaPct}%)` : ""}</div>`;
        }
      }

      // Checklist
      const checks = Array.isArray(g.checklist) ? g.checklist : [];
      const doneCnt = checks.filter((c) => c.done).length;
      const checkHtml = checks
        .map(
          (c) => `
          <div class="goal-check-row ${c.done ? "is-done" : ""}">
            <label class="goal-check-label">
              <input type="checkbox" data-goal-chk="${g.id}" data-chk-id="${c.id}" ${c.done ? "checked" : ""} />
              <span>${escHtml(c.text)}</span>
            </label>
            <button type="button" class="goal-chk-del" data-goal-chk-del="${g.id}" data-chk-id="${c.id}" title="항목 삭제">✕</button>
          </div>`
        )
        .join("");

      return `
        <div class="card goal-card" data-goal-id="${g.id}">
          <div class="card-title" style="margin-bottom:6px; align-items:flex-start;">
            <div style="min-width:0;">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <strong>${escHtml(g.name)}</strong>
                ${g.badge ? `<span class="etf-cat-pill">${escHtml(g.badge)}</span>` : ""}
                ${dday ? `<span class="badge ${dday.cls}" style="font-size:10px;">${dday.label}</span>` : ""}
              </div>
              ${g.role ? `<div class="muted" style="font-size:11.5px; margin-top:3px; line-height:1.4;">${escHtml(g.role)}</div>` : ""}
            </div>
            <button type="button" class="secondary-btn" data-goal-edit="${g.id}" style="padding:4px 9px; font-size:11px; flex-shrink:0;">편집</button>
          </div>

          ${dday ? `<div style="font-size:11px; color:var(--muted); margin-bottom:8px;">${escHtml(g.deadlineLabel || "기한")}: <strong>${escHtml(dday.detail)}</strong></div>` : ""}

          ${amountBlockHtml}
          ${linkedStripHtml}

          <!-- Target Portfolio Ratio Bar + Quick Inline Edit -->
          <div style="margin-top:11px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
              <span style="font-size:11px; font-weight:700; color:var(--muted);">목표 비중</span>
              <button type="button" class="link-btn" data-ia-toggle="${g.id}" style="font-size:11px;">${isEditingInlineAlloc ? "닫기" : "비중 수정"}</button>
            </div>
            ${
              allocs.length
                ? `<div class="breadth-bar" style="margin:4px 0 6px;">${allocBarHtml}</div>
                   <div class="breadth-legend" style="font-size:11px; gap:8px;">${allocLegendHtml}</div>`
                : `<div class="muted" style="font-size:11px;">비중을 추가해 보세요.</div>`
            }
            ${inlineAllocEditorHtml}
          </div>

          ${nvdaWarnHtml}
          ${dcaHtml}
          ${isaDivHtml}
          ${milestoneHtml}

          <!-- Milestone Checklist -->
          <div class="goal-check-section">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; gap:6px; flex-wrap:wrap;">
              <span style="font-size:11.5px; font-weight:700; color:var(--text-strong);">체크리스트 (${doneCnt}/${checks.length})</span>
              <div style="display:flex; gap:10px; align-items:center;">
                <button type="button" class="link-btn" data-goal-add-asset="${g.id}" style="font-size:11.5px;">+ 보유 자산 등록</button>
              </div>
            </div>
            <div class="goal-check-list">${checkHtml || `<div class="muted" style="font-size:11.5px;">항목이 없어요.</div>`}</div>
            <div class="goal-add-chk-row">
              <input type="text" class="goal-chk-input" data-goal-new-chk-in="${g.id}" placeholder="할 일 추가..." />
              <button type="button" class="secondary-btn" data-goal-new-chk-btn="${g.id}" style="padding:6px 10px; font-size:11.5px; flex-shrink:0;">추가</button>
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  bindGoalEventsOnce();
}

// ---------------------------------------------------------------------------
// Goal Create / Edit Modal
// ---------------------------------------------------------------------------

function openGoalEditorModal(goalId = null) {
  const modal = document.getElementById("goalModal");
  const body = document.getElementById("goalModalBody");
  if (!modal || !body) return;

  const goals = ensureGoalsInitialized();
  const isNew = !goalId;
  editingGoalId = goalId;
  const g = isNew
    ? {
        id: `goal_${Date.now()}`,
        name: "",
        role: "",
        badge: "목표 계좌",
        currentManwon: 0,
        targetManwon: 1000,
        monthlyGoalManwon: 0,
        monthlyNote: "",
        taxCategory: "",
        deadlineDate: "",
        deadlineLabel: "만기/기한",
        autoSchedule: null,
        dcaTracker: null,
        milestone: null,
        nvdaCapPct: null,
        allocations: [
          { name: "미국S&P500", pct: 60, color: "#2563eb" },
          { name: "미국배당", pct: 40, color: "#059669" },
        ],
        checklist: [],
      }
    : JSON.parse(JSON.stringify(goals.find((x) => x.id === goalId)));

  if (!g) return;

  const allocRowsHtml = (list) =>
    list
      .map(
        (a, idx) => `
      <div class="goal-alloc-edit-row" style="display:grid; grid-template-columns:1fr 78px 30px; gap:6px; margin-bottom:6px; align-items:center;">
        <input type="text" class="goal-alloc-name" value="${escHtml(a.name)}" placeholder="종목/자산명" style="padding:8px 9px; font-size:12.5px;" />
        <input type="number" class="goal-alloc-pct" min="0" max="100" step="5" value="${Number(a.pct) || 0}" placeholder="%" style="padding:8px 6px; font-size:12.5px; text-align:right;" />
        <button type="button" class="secondary-btn goal-alloc-rm" data-rm-idx="${idx}" style="padding:6px 0; font-size:11px;">✕</button>
      </div>`
      )
      .join("");

  const hasSched = !!(g.autoSchedule && g.autoSchedule.enabled);
  const hasDca = !!(g.dcaTracker && g.dcaTracker.enabled);
  const hasMs = !!(g.milestone && g.milestone.targetManwon > 0);

  body.innerHTML = `
    <div style="font-size:17px; font-weight:800; color:var(--text-strong); margin-bottom:12px;">
      ${isNew ? "새 계좌 목표 추가" : `목표 편집 · ${escHtml(g.name)}`}
    </div>

    <div class="input-grid" style="grid-template-columns:1.35fr 0.65fr; margin-bottom:8px;">
      <div class="field">
        <label for="gmName">계좌명</label>
        <input id="gmName" type="text" value="${escHtml(g.name)}" placeholder="예: 토스증권 일반계좌" />
      </div>
      <div class="field">
        <label for="gmBadge">라벨</label>
        <input id="gmBadge" type="text" value="${escHtml(g.badge || "")}" placeholder="예: 연금저축" />
      </div>
    </div>

    <div class="field" style="margin-bottom:8px;">
      <label for="gmRole">역할 · 핵심 목표 설명</label>
      <input id="gmRole" type="text" value="${escHtml(g.role)}" placeholder="예: 세액공제 한도 채우기 및 장기 복리 운용" />
    </div>

    <div class="input-grid" style="margin-bottom:8px;">
      <div class="field">
        <label for="gmCur">현재 납입액 (만원 · 수동 입력)</label>
        <input id="gmCur" type="number" min="0" step="10" value="${Number(g.currentManwon) || 0}" />
      </div>
      <div class="field">
        <label for="gmTgt">목표 금액 (만원 · 0이면 총 적립액만 표시)</label>
        <input id="gmTgt" type="number" min="0" step="10" value="${Number(g.targetManwon) || 0}" />
      </div>
    </div>

    <div class="field" style="margin-bottom:10px;">
      <label for="gmNote">적립/운용 보조 메모</label>
      <input id="gmNote" type="text" value="${escHtml(g.monthlyNote || "")}" placeholder="예: 월 40만 원 자동이체 (본인 20 + 회사 20)" />
    </div>

    <div class="input-grid" style="margin-bottom:10px;">
      <div class="field">
        <label for="gmDeadline">기한 · 의무종료일 (선택)</label>
        <input id="gmDeadline" type="date" value="${escHtml(g.deadlineDate || "")}" />
      </div>
      <div class="field">
        <label for="gmDeadlineLbl">기한 라벨</label>
        <input id="gmDeadlineLbl" type="text" value="${escHtml(g.deadlineLabel || "")}" placeholder="예: 의무가입 종료" />
      </div>
    </div>

    <!-- Optional Auto-Accumulation Schedule (e.g. Hanwha IRP 120만 + 2027-01-25 40만/월) -->
    <div class="goal-subbox" style="margin-bottom:10px;">
      <label class="inline-check" style="margin-bottom:6px; font-weight:700; font-size:12px;">
        <input id="gmUseSched" type="checkbox" ${hasSched ? "checked" : ""} /> 매월 정기 적립금 자동 누적 계산
      </label>
      <div id="gmSchedFields" style="display:${hasSched ? "block" : "none"};">
        <div class="input-grid" style="grid-template-columns:1fr 1fr; margin-bottom:6px;">
          <div class="field">
            <label for="gmSchedBase">기존 누적 적립금 (만원)</label>
            <input id="gmSchedBase" type="number" min="0" step="10" value="${Number(g.autoSchedule?.baseManwon) || 0}" />
          </div>
          <div class="field">
            <label for="gmSchedMonthly">매월 자동 적립액 (만원)</label>
            <input id="gmSchedMonthly" type="number" min="1" step="5" value="${Number(g.autoSchedule?.monthlyAddManwon) || 40}" />
          </div>
        </div>
        <div class="field" style="margin-bottom:0;">
          <label for="gmSchedStart">첫 적립 시작일 (매월 해당일에 자동 합산)</label>
          <input id="gmSchedStart" type="date" value="${escHtml(g.autoSchedule?.startDate || "2027-01-25")}" />
        </div>
      </div>
    </div>

    <!-- Optional Milestone -->
    <div class="goal-subbox" style="margin-bottom:10px;">
      <label class="inline-check" style="margin-bottom:6px; font-weight:700; font-size:12px;">
        <input id="gmUseMs" type="checkbox" ${hasMs ? "checked" : ""} /> 비과세 · 절세 수익 마일스톤 추적
      </label>
      <div id="gmMsFields" style="display:${hasMs ? "block" : "none"};">
        <div class="field" style="margin-bottom:6px;">
          <label for="gmMsLabel">마일스톤 이름</label>
          <input id="gmMsLabel" type="text" value="${escHtml(g.milestone?.label || "비과세 수익 한도")}" />
        </div>
        <div class="input-grid" style="margin-bottom:0;">
          <div class="field">
            <label for="gmMsCur">현재 달성 (만원 · 0이면 자동연동)</label>
            <input id="gmMsCur" type="number" min="0" step="5" value="${Number(g.milestone?.currentManwon) || 0}" />
          </div>
          <div class="field">
            <label for="gmMsTgt">목표 한도 (만원)</label>
            <input id="gmMsTgt" type="number" min="1" step="10" value="${Number(g.milestone?.targetManwon) || 200}" />
          </div>
        </div>
      </div>
    </div>

    <!-- Optional DCA Tranche Tracker -->
    <div class="goal-subbox" style="margin-bottom:10px;">
      <label class="inline-check" style="margin-bottom:6px; font-weight:700; font-size:12px;">
        <input id="gmUseDca" type="checkbox" ${hasDca ? "checked" : ""} /> 목돈 분할 매수 트래커 사용 (초기 + N회 분할)
      </label>
      <div id="gmDcaFields" style="display:${hasDca ? "block" : "none"};">
        <div class="input-grid" style="margin-bottom:6px;">
          <div class="field">
            <label for="gmDcaInitPct">초기 즉시 매수 (%)</label>
            <input id="gmDcaInitPct" type="number" min="0" max="90" step="5" value="${Number(g.dcaTracker?.initialPct) || 35}" />
          </div>
          <div class="field">
            <label for="gmDcaTranches">잔여 분할 회차 (개월)</label>
            <input id="gmDcaTranches" type="number" min="1" max="12" step="1" value="${Number(g.dcaTracker?.totalTranches) || 5}" />
          </div>
        </div>
        <div class="field" style="margin-bottom:0;">
          <label for="gmDcaNote">파킹/분할 안내 문구</label>
          <input id="gmDcaNote" type="text" value="${escHtml(g.dcaTracker?.parkingLabel || "잔여 자금 원화 파킹형 ETF 후 분할 매수")}" />
        </div>
      </div>
    </div>

    <!-- Target Portfolio Allocations Editor -->
    <div style="margin-bottom:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
        <strong style="font-size:12.5px; color:var(--text-strong);">목표 포트폴리오 비중 (%)</strong>
        <button type="button" id="gmAddAllocBtn" class="link-btn" style="font-size:12px;">+ 종목 추가</button>
      </div>
      <div id="gmAllocRows">${allocRowsHtml(g.allocations || [])}</div>
    </div>

    <div style="display:flex; gap:8px;">
      <button type="button" id="gmSaveBtn" class="primary-btn" style="margin-top:0; flex:1;">저장하기</button>
      ${!isNew ? `<button type="button" id="gmDeleteBtn" class="secondary-btn" style="color:var(--down-strong); padding:10px 14px;">삭제</button>` : ""}
    </div>
  `;

  document.getElementById("gmUseSched").onchange = (e) => {
    document.getElementById("gmSchedFields").style.display = e.target.checked ? "block" : "none";
  };
  document.getElementById("gmUseMs").onchange = (e) => {
    document.getElementById("gmMsFields").style.display = e.target.checked ? "block" : "none";
  };
  document.getElementById("gmUseDca").onchange = (e) => {
    document.getElementById("gmDcaFields").style.display = e.target.checked ? "block" : "none";
  };

  const allocWrap = document.getElementById("gmAllocRows");
  document.getElementById("gmAddAllocBtn").onclick = () => {
    const row = document.createElement("div");
    row.className = "goal-alloc-edit-row";
    row.style.cssText = "display:grid; grid-template-columns:1fr 78px 30px; gap:6px; margin-bottom:6px; align-items:center;";
    row.innerHTML = `
      <input type="text" class="goal-alloc-name" value="" placeholder="종목/자산명" style="padding:8px 9px; font-size:12.5px;" />
      <input type="number" class="goal-alloc-pct" min="0" max="100" step="5" value="20" placeholder="%" style="padding:8px 6px; font-size:12.5px; text-align:right;" />
      <button type="button" class="secondary-btn goal-alloc-rm" style="padding:6px 0; font-size:11px;">✕</button>
    `;
    allocWrap.appendChild(row);
  };
  allocWrap.onclick = (e) => {
    if (e.target.closest(".goal-alloc-rm")) {
      e.target.closest(".goal-alloc-edit-row")?.remove();
    }
  };

  document.getElementById("gmSaveBtn").onclick = () => {
    const name = document.getElementById("gmName").value.trim();
    if (!name) {
      showToast("계좌명을 입력해 주세요");
      return;
    }
    const allocList = [];
    allocWrap.querySelectorAll(".goal-alloc-edit-row").forEach((r, idx) => {
      const n = r.querySelector(".goal-alloc-name")?.value.trim();
      const p = Math.max(0, Number(r.querySelector(".goal-alloc-pct")?.value) || 0);
      if (n && p > 0) {
        allocList.push({ name: n, pct: p, color: ALLOC_PALETTE[idx % ALLOC_PALETTE.length] });
      }
    });

    const useSched = document.getElementById("gmUseSched").checked;
    const useMs = document.getElementById("gmUseMs").checked;
    const useDca = document.getElementById("gmUseDca").checked;

    const rawTgt = Math.max(0, Number(document.getElementById("gmTgt").value) || 0);
    const updated = {
      ...g,
      name,
      badge: document.getElementById("gmBadge").value.trim(),
      role: document.getElementById("gmRole").value.trim(),
      currentManwon: Math.max(0, Number(document.getElementById("gmCur").value) || 0),
      targetManwon: rawTgt,
      isAutoOngoing: rawTgt === 0,
      monthlyNote: document.getElementById("gmNote").value.trim(),
      deadlineDate: document.getElementById("gmDeadline").value || "",
      deadlineLabel: document.getElementById("gmDeadlineLbl").value.trim(),
      autoSchedule: useSched
        ? {
            enabled: true,
            baseManwon: Math.max(0, Number(document.getElementById("gmSchedBase").value) || 0),
            monthlyAddManwon: Math.max(0, Number(document.getElementById("gmSchedMonthly").value) || 0),
            startDate: document.getElementById("gmSchedStart").value || "2027-01-25",
          }
        : null,
      milestone: useMs
        ? {
            label: document.getElementById("gmMsLabel").value.trim() || "목표 마일스톤",
            currentManwon: Math.max(0, Number(document.getElementById("gmMsCur").value) || 0),
            targetManwon: Math.max(1, Number(document.getElementById("gmMsTgt").value) || 200),
          }
        : null,
      dcaTracker: useDca
        ? {
            enabled: true,
            initialPct: Math.max(0, Math.min(90, Number(document.getElementById("gmDcaInitPct").value) || 35)),
            totalTranches: Math.max(1, Math.min(12, Math.round(Number(document.getElementById("gmDcaTranches").value) || 5))),
            doneInitial: !!(g.dcaTracker && g.dcaTracker.doneInitial),
            doneTranches: Math.min(
              Math.max(1, Math.round(Number(document.getElementById("gmDcaTranches").value) || 5)),
              Number(g.dcaTracker?.doneTranches) || 0
            ),
            parkingLabel: document.getElementById("gmDcaNote").value.trim(),
          }
        : null,
      allocations: allocList,
    };

    const list = ensureGoalsInitialized();
    if (isNew) {
      list.push(updated);
    } else {
      const idx = list.findIndex((x) => x.id === editingGoalId);
      if (idx >= 0) list[idx] = updated;
    }
    saveLocalState();
    closeModalSheet(modal);
    renderGoals();
    showToast(isNew ? `「${name}」 목표를 추가했습니다` : `「${name}」 목표를 저장했습니다`);
  };

  const delBtn = document.getElementById("gmDeleteBtn");
  if (delBtn) {
    delBtn.onclick = () => {
      if (!window.confirm(`「${g.name}」 목표 카드를 삭제할까요?`)) return;
      state.goals = ensureGoalsInitialized().filter((x) => x.id !== editingGoalId);
      saveLocalState();
      closeModalSheet(modal);
      renderGoals();
      showToast(`「${g.name}」 목표를 삭제했습니다`);
    };
  }

  openModalSheet(modal);
}

// ---------------------------------------------------------------------------
// Event Delegation (Bound Once)
// ---------------------------------------------------------------------------

function bindGoalEventsOnce() {
  if (boundGoalsEvents) return;
  boundGoalsEvents = true;

  const modal = document.getElementById("goalModal");
  if (modal) {
    const closeGoal = () => closeModalSheet(modal);
    document.getElementById("closeGoalModalBtn")?.addEventListener("click", closeGoal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeGoal();
    });
    attachSheetSwipeDismiss(modal, closeGoal);
  }

  const root = document.getElementById("assets-sub-holdings") || document.getElementById("tab-assets");
  if (!root) return;

  root.addEventListener("change", (e) => {
    const chk = e.target.closest("input[data-goal-chk]");
    if (!chk) return;
    const gid = chk.dataset.goalChk;
    const cid = chk.dataset.chkId;
    const g = ensureGoalsInitialized().find((x) => x.id === gid);
    const item = g?.checklist?.find((c) => c.id === cid);
    if (item) {
      item.done = chk.checked;
      saveLocalState();
      renderGoals();
    }
  });

  root.addEventListener("click", (e) => {
    if (e.target.closest("#addNewGoalBtn")) {
      openGoalEditorModal(null);
      return;
    }

    if (e.target.closest("#resetPresetGoalsBtn")) {
      if (!window.confirm("5개 기본 프리셋 계좌 목표로 초기화할까요?")) return;
      state.goals = createDefaultGoals();
      saveLocalState();
      renderGoals();
      showToast("5개 기본 계좌 목표 프리셋으로 복원했습니다");
      return;
    }

    const iaToggle = e.target.closest("[data-ia-toggle]");
    if (iaToggle) {
      const gid = iaToggle.dataset.iaToggle;
      inlineAllocEditGoalId = inlineAllocEditGoalId === gid ? null : gid;
      renderGoals();
      return;
    }

    const iaCancel = e.target.closest("[data-ia-cancel]");
    if (iaCancel) {
      inlineAllocEditGoalId = null;
      renderGoals();
      return;
    }

    const iaAdd = e.target.closest("[data-ia-add]");
    if (iaAdd) {
      const gid = iaAdd.dataset.iaAdd;
      const box = root.querySelector(`[data-inline-alloc-box="${gid}"] .inline-alloc-rows`);
      if (box) {
        const row = document.createElement("div");
        row.className = "inline-alloc-row";
        row.style.cssText = "display:grid; grid-template-columns:1fr 68px 28px; gap:5px; margin-bottom:5px; align-items:center;";
        row.innerHTML = `
          <input type="text" class="ia-name goal-chk-input" value="" placeholder="종목/펀드명" />
          <input type="number" class="ia-pct goal-chk-input" min="0" max="100" step="5" value="20" style="text-align:right;" />
          <button type="button" class="secondary-btn ia-rm" style="padding:5px 0; font-size:11px;">✕</button>
        `;
        box.appendChild(row);
      }
      return;
    }

    if (e.target.closest(".ia-rm")) {
      e.target.closest(".inline-alloc-row")?.remove();
      return;
    }

    const iaSave = e.target.closest("[data-ia-save]");
    if (iaSave) {
      const gid = iaSave.dataset.iaSave;
      const box = root.querySelector(`[data-inline-alloc-box="${gid}"]`);
      const g = ensureGoalsInitialized().find((x) => x.id === gid);
      if (box && g) {
        const nextAllocs = [];
        box.querySelectorAll(".inline-alloc-row").forEach((r, idx) => {
          const n = r.querySelector(".ia-name")?.value.trim();
          const p = Math.max(0, Number(r.querySelector(".ia-pct")?.value) || 0);
          if (n && p > 0) {
            nextAllocs.push({ name: n, pct: p, color: ALLOC_PALETTE[idx % ALLOC_PALETTE.length] });
          }
        });
        g.allocations = nextAllocs;
        inlineAllocEditGoalId = null;
        saveLocalState();
        renderGoals();
        showToast(`${g.name} 목표 포트폴리오 비중을 저장했습니다`);
      }
      return;
    }

    const addAssetBtn = e.target.closest("[data-goal-add-asset]");
    if (addAssetBtn) {
      const gid = addAssetBtn.dataset.goalAddAsset;
      if (onJumpToAddAssetCb) onJumpToAddAssetCb(gid);
      return;
    }

    const editBtn = e.target.closest("[data-goal-edit]");
    if (editBtn) {
      openGoalEditorModal(editBtn.dataset.goalEdit);
      return;
    }

    const addAmt = e.target.closest("[data-goal-add-amt]");
    if (addAmt) {
      const g = ensureGoalsInitialized().find((x) => x.id === addAmt.dataset.goalAddAmt);
      if (!g) return;
      const cur = Math.max(0, Number(g.currentManwon) || 0);
      const defAdd = Number(g.monthlyGoalManwon) > 0 ? String(g.monthlyGoalManwon) : "";
      const ans = window.prompt(
        `${g.name}\n이번에 추가 납입한 금액을 만원 단위로 입력하세요.\n(현재 납입 ${fmtManwon(cur)}에 더해집니다):`,
        defAdd
      );
      if (ans === null) return;
      const delta = Number(ans.replace(/,/g, ""));
      if (!isNaN(delta) && delta !== 0) {
        const nextVal = Math.max(0, Math.round((cur + delta) * 100) / 100);
        g.currentManwon = nextVal;
        saveLocalState();
        renderGoals();
        showToast(`${g.name} +${fmtManwon(delta)} 반영 → 누적 납입 ${fmtManwon(nextVal)}`);
      }
      return;
    }

    const quickAmt = e.target.closest("[data-goal-quick-amt]");
    if (quickAmt) {
      const g = ensureGoalsInitialized().find((x) => x.id === quickAmt.dataset.goalQuickAmt);
      if (!g) return;
      if (g.autoSchedule && g.autoSchedule.enabled) {
        const base = Math.max(0, Number(g.autoSchedule.baseManwon) || 0);
        const ans = window.prompt(
          `${g.name}\n기존 누적 적립금(자동이체 시작 전 기준액)을 만원 단위로 입력하세요:`,
          String(base)
        );
        if (ans === null) return;
        const val = Math.max(0, Number(ans.replace(/,/g, "")));
        if (!isNaN(val)) {
          g.autoSchedule.baseManwon = val;
          saveLocalState();
          renderGoals();
          showToast(`${g.name} 기존 적립액을 ${fmtManwon(val)}으로 수정했습니다`);
        }
        return;
      }
      const ans = window.prompt(
        `${g.name}\n현재까지 총 납입한 금액을 만원 단위로 입력하세요 (보유 자산 평가액과 별도 관리):`,
        String(g.currentManwon || 0)
      );
      if (ans === null) return;
      const val = Math.max(0, Number(ans.replace(/,/g, "")));
      if (!isNaN(val)) {
        g.currentManwon = val;
        saveLocalState();
        renderGoals();
        showToast(`${g.name} 납입액을 ${fmtManwon(val)}으로 수정했습니다`);
      }
      return;
    }

    const initBtn = e.target.closest("[data-goal-init]");
    if (initBtn) {
      const g = ensureGoalsInitialized().find((x) => x.id === initBtn.dataset.goalInit);
      if (g?.dcaTracker) {
        g.dcaTracker.doneInitial = !g.dcaTracker.doneInitial;
        saveLocalState();
        renderGoals();
      }
      return;
    }

    const trBtn = e.target.closest("[data-goal-tranche]");
    if (trBtn) {
      const g = ensureGoalsInitialized().find((x) => x.id === trBtn.dataset.goalTranche);
      const idx = Number(trBtn.dataset.tIdx) || 1;
      if (g?.dcaTracker) {
        g.dcaTracker.doneTranches = g.dcaTracker.doneTranches === idx ? idx - 1 : idx;
        saveLocalState();
        renderGoals();
      }
      return;
    }

    const delChk = e.target.closest("[data-goal-chk-del]");
    if (delChk) {
      const gid = delChk.dataset.goalChkDel;
      const cid = delChk.dataset.chkId;
      const g = ensureGoalsInitialized().find((x) => x.id === gid);
      if (g?.checklist) {
        g.checklist = g.checklist.filter((c) => c.id !== cid);
        saveLocalState();
        renderGoals();
      }
      return;
    }

    const addChkBtn = e.target.closest("[data-goal-new-chk-btn]");
    if (addChkBtn) {
      const gid = addChkBtn.dataset.goalNewChkBtn;
      const inp = root.querySelector(`input[data-goal-new-chk-in="${gid}"]`);
      const text = inp ? inp.value.trim() : "";
      if (!text) return;
      const g = ensureGoalsInitialized().find((x) => x.id === gid);
      if (g) {
        if (!Array.isArray(g.checklist)) g.checklist = [];
        g.checklist.push({ id: `c_${Date.now()}`, text, done: false });
        saveLocalState();
        renderGoals();
        showToast("체크리스트 항목을 추가했습니다");
      }
    }
  });

  root.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("input[data-goal-new-chk-in]")) {
      const gid = e.target.dataset.goalNewChkIn;
      root.querySelector(`button[data-goal-new-chk-btn="${gid}"]`)?.click();
    }
  });
}
