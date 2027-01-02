/* Briefing Tab — 3 Proven Guardrails, Factual Wall Street Macro Board,
 * 15-20 News Summarized Feed (Gemini-ready), and Google/Apple Calendar Sync
 */

import { state, saveLocalState, showToast } from "./state.js";
import { buildIntegratedEventCalendar } from "./analytics.js";

const SEEN_KEY = "n100_last_briefing_seen";
const CAT_LABEL = {
  all: "전체",
  macro: "금리·연준",
  tech: "나스닥·AI",
  fx: "환율·채권",
  market: "증시·배당",
};

let activeNewsCat = "all";
let calOnlyMine = false;
let lastCtx = null;
let boundBriefing = false;

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function makeGoogleCalUrl(dateStr, title, details) {
  const clean = String(dateStr || "").replace(/-/g, "").slice(0, 8);
  if (!/^\d{8}$/.test(clean)) return "https://calendar.google.com/calendar/u/0/r";
  const y = Number(clean.slice(0, 4));
  const m = Number(clean.slice(4, 6));
  const d = Number(clean.slice(6, 8));
  const nextDt = new Date(y, m - 1, d + 1);
  const endStr = `${nextDt.getFullYear()}${String(nextDt.getMonth() + 1).padStart(2, "0")}${String(nextDt.getDate()).padStart(2, "0")}`;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${clean}/${endStr}`,
    details: details || "N100 투자 일정",
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function buildPersonalAccountEvents(now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const out = [];

  // Next 25th Hanwha IRP deposit
  let irpDt = new Date(today.getFullYear(), today.getMonth(), 25);
  if (irpDt < today) irpDt = new Date(today.getFullYear(), today.getMonth() + 1, 25);
  const irpIso = `${irpDt.getFullYear()}-${String(irpDt.getMonth() + 1).padStart(2, "0")}-${String(irpDt.getDate()).padStart(2, "0")}`;
  const irpDays = Math.ceil((irpDt.getTime() - today.getTime()) / 86400000);
  out.push({
    date: irpIso,
    daysLeft: irpDays,
    dDay: irpDays === 0 ? "D-Day" : `D-${irpDays}`,
    kind: "account",
    badge: "내 계좌",
    title: "한화생명 IRP 40만 자동이체",
    sub: "본인 20만 + 회사 20만",
    isMine: true,
  });

  // Namu ISA maturity (2027-02-05)
  const isaGoal = (state.goals || []).find((g) => g.taxCategory === "isa");
  const isaDate = isaGoal?.deadlineDate || "2027-02-05";
  const isaTs = Date.parse(`${isaDate}T00:00:00`);
  if (!isNaN(isaTs)) {
    const dLeft = Math.ceil((isaTs - today.getTime()) / 86400000);
    if (dLeft >= -5 && dLeft <= 120) {
      out.push({
        date: isaDate,
        daysLeft: dLeft,
        dDay: dLeft === 0 ? "D-Day" : dLeft > 0 ? `D-${dLeft}` : `D+${Math.abs(dLeft)}`,
        kind: "account",
        badge: "ISA 만기",
        title: "나무증권 ISA 의무가입 만기",
        sub: "해지 · 연금전환(3,000만) 가능 시점",
        isMine: true,
      });
    }
  }

  // Year-end Overseas CGT 250만 check (Dec 10)
  const cgtDt = new Date(today.getFullYear(), 11, 10);
  const cgtDays = Math.ceil((cgtDt.getTime() - today.getTime()) / 86400000);
  if (cgtDays >= 0 && cgtDays <= 120) {
    out.push({
      date: `${today.getFullYear()}-12-10`,
      daysLeft: cgtDays,
      dDay: cgtDays === 0 ? "D-Day" : `D-${cgtDays}`,
      kind: "account",
      badge: "절세",
      title: "해외주식 양도세 250만 익절 체크",
      sub: "비과세 공제 활용 점검",
      isMine: true,
    });
  }

  return out;
}

export function updateBriefingUnreadBadge() {
  const dot = document.getElementById("briefingUnreadDot");
  const updatedAt = state.payload?.briefing?.updated_at;
  if (!dot || !updatedAt) return;
  const seen = localStorage.getItem(SEEN_KEY);
  dot.style.display = seen !== updatedAt ? "block" : "none";
}

export function markBriefingRead() {
  const updatedAt = state.payload?.briefing?.updated_at;
  if (updatedAt) {
    localStorage.setItem(SEEN_KEY, updatedAt);
    updateBriefingUnreadBadge();
  }
}

export function renderBriefing(ctx = null) {
  if (ctx) lastCtx = ctx;
  const guardEl = document.getElementById("briefingGuardCard");
  const newsEl = document.getElementById("briefingNewsCard");
  const calEl = document.getElementById("briefingCalCard");
  if (!guardEl || !newsEl || !calEl) return;

  const briefing = state.payload?.briefing || null;
  updateBriefingUnreadBadge();

  // Merge personal account events + market calendar for D-3 macro alert & calendar card
  const personalEvs = buildPersonalAccountEvents();
  const marketEvs = lastCtx
    ? buildIntegratedEventCalendar(state, lastCtx.evaluated || [], lastCtx.etfs || [], lastCtx.krAssets || [], false)
    : [];
  const allEvs = [...personalEvs, ...marketEvs].sort((a, b) => a.date.localeCompare(b.date));
  const imminentMacro = marketEvs.find((e) => e.kind === "macro" && e.daysLeft >= 0 && e.daysLeft <= 3);

  // ------------------------------------------------------------------
  // Card 1: 3 Proven Guardrails + Collapsible Wall Street Fact Board
  // ------------------------------------------------------------------
  if (!briefing || !Array.isArray(briefing.guardrails)) {
    guardEl.innerHTML = `
      <div class="card-title"><strong>오늘의 신호등</strong></div>
      <div class="muted" style="font-size:12.5px; padding:12px 0;">브리핑 데이터를 불러오는 중입니다.</div>
    `;
  } else {
    const dotCls = { green: "#059669", yellow: "#d97706", red: "#dc2626" };
    const bCls = { green: "badge-15", yellow: "badge-05", red: "badge-00" };

    const guardRows = briefing.guardrails
      .map(
        (g) => `
        <div class="guard-item">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px;">
            <span style="font-size:13px; font-weight:800; color:var(--text-strong); display:flex; align-items:center; gap:6px;">
              <span style="width:9px; height:9px; border-radius:50%; background:${dotCls[g.status] || "#94a3b8"}; display:inline-block;"></span>
              ${esc(g.title)}
            </span>
            <span class="badge ${bCls[g.status] || "badge-10"}" style="font-size:10.5px;">${esc(g.badge)}</span>
          </div>
          <div style="font-size:12.5px; color:var(--text); line-height:1.45; margin-bottom:4px;">${esc(g.message)}</div>
          <div class="muted" style="font-size:11px;">${esc(g.metric)}</div>
        </div>`
      )
      .join("");

    const facts = briefing.fact_indicators || [];
    const factsGrid = facts
      .map(
        (f) => `
        <div class="fact-tile">
          <div class="fact-name">${esc(f.name)}</div>
          <div class="fact-val">${esc(f.value)}</div>
          <div class="fact-delta">${esc(f.delta)}</div>
        </div>`
      )
      .join("");

    const macroBanner = imminentMacro
      ? `<div class="coach-item medium" style="margin-bottom:10px; font-size:12px;"><strong>${esc(imminentMacro.dDay)} · ${esc(imminentMacro.title)}</strong> (${esc(imminentMacro.date)}) — 발표 전후 변동성 참고하세요.</div>`
      : "";

    guardEl.innerHTML = `
      <div class="card-title">
        <strong>오늘의 신호등</strong>
        <span class="muted" style="font-size:11px;">검증된 3대 기준</span>
      </div>
      ${macroBanner}
      <div class="guard-list">${guardRows}</div>
      ${
        facts.length
          ? `<details class="clean-details" style="margin:12px 0 0; box-shadow:none; border:1px solid var(--border-subtle); background:var(--surface-2);">
               <summary style="padding:11px 13px; font-size:12.5px;">월가 매크로 지표 (${facts.length}종 · 참고 수치)</summary>
               <div class="details-body" style="padding:0 12px 12px;">
                 <div class="fact-grid">${factsGrid}</div>
               </div>
             </details>`
          : ""
      }
    `;
  }

  // ------------------------------------------------------------------
  // Card 2: News Briefing (Reputable US Outlets -> Korean + Auto-Translated Safari)
  // ------------------------------------------------------------------
  const news = briefing?.news || [];
  const digest = briefing?.digest_3lines || [];
  const filteredNews = activeNewsCat === "all" ? news : news.filter((a) => a.category === activeNewsCat);

  const toKoreanTranslatedUrl = (rawUrl) => {
    const url = String(rawUrl || "").trim();
    if (!/^https?:\/\//i.test(url)) return url;
    try {
      const u = new URL(url);
      const host = u.hostname.toLowerCase();
      if (host.endsWith(".translate.goog") || host === "translate.google.com") return url;
      // Google News redirect tokens cannot be proxied directly via hostname rewrite; use translate.google.com
      if (host === "news.google.com" || host.endsWith(".news.google.com")) {
        return `https://translate.google.com/translate?sl=en&tl=ko&hl=ko&u=${encodeURIComponent(url)}`;
      }
      // Direct publisher URL -> official Google Translate .translate.goog proxy (opens immediately in Korean)
      const encodedHost = `${host.replace(/-/g, "--").replace(/\./g, "-")}.translate.goog`;
      const out = new URL(`${u.protocol}//${encodedHost}${u.pathname}${u.search}${u.hash}`);
      out.searchParams.set("_x_tr_sl", "en");
      out.searchParams.set("_x_tr_tl", "ko");
      out.searchParams.set("_x_tr_hl", "ko");
      out.searchParams.set("_x_tr_pto", "wapp");
      return out.toString();
    } catch (_) {
      return `https://translate.google.com/translate?sl=en&tl=ko&hl=ko&u=${encodeURIComponent(url)}`;
    }
  };

  const toSafariLinkAttrs = (rawUrl) => {
    const translatedUrl = toKoreanTranslatedUrl(rawUrl);
    if (!/^https?:\/\//i.test(translatedUrl)) {
      return { href: translatedUrl, extra: 'target="_blank" rel="noopener noreferrer"' };
    }
    const ua = navigator.userAgent || "";
    const isIos =
      /iPad|iPhone|iPod/i.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isStandalone =
      window.navigator.standalone === true ||
      (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches);
    const isInApp = /KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line|WebView|wv/i.test(ua) || (isIos && !/Safari/i.test(ua));
    if (isIos && (isStandalone || isInApp)) {
      return { href: `x-safari-${translatedUrl}`, extra: 'rel="external"' };
    }
    return { href: translatedUrl, extra: 'target="_blank" rel="noopener noreferrer"' };
  };

  const catChips = Object.entries(CAT_LABEL)
    .map(([k, lbl]) => {
      const cnt = k === "all" ? news.length : news.filter((a) => a.category === k).length;
      return `<button type="button" class="chip ${activeNewsCat === k ? "active" : ""}" data-news-cat="${k}">${lbl} (${cnt})</button>`;
    })
    .join("");

  const digestHtml = digest.length
    ? `<div class="bt-box" style="margin-bottom:10px; padding:10px 12px;">
         <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
           <strong style="font-size:12px; color:var(--text-strong);">오늘 미국 시황 3줄 요약</strong>
           <span class="badge ${briefing?.ai_powered ? "badge-15" : "badge-10"}" style="font-size:10px;">${briefing?.ai_powered ? "Gemini 요약" : "한글 핵심 요약"}</span>
         </div>
         <ul style="margin:0; padding-left:16px; font-size:12px; color:var(--text); line-height:1.55;">
           ${digest.map((ln) => `<li>${esc(ln)}</li>`).join("")}
         </ul>
       </div>`
    : "";

  const newsRowsHtml = filteredNews.length
    ? filteredNews
        .map((a) => {
          const { href, extra } = toSafariLinkAttrs(a.link);
          return `
          <a class="news-row" href="${esc(href)}" ${extra} data-raw-link="${esc(a.link)}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:3px;">
              <div style="display:flex; align-items:center; gap:5px; min-width:0;">
                <span class="etf-cat-pill" style="margin-left:0;">${CAT_LABEL[a.category] || "뉴스"}</span>
                <strong style="font-size:11px; color:var(--text-strong);">${esc(a.source)}</strong>
              </div>
              <span class="muted" style="font-size:10.5px; white-space:nowrap;">${a.published ? `${esc(a.published)} · ` : ""}한글 Safari ↗</span>
            </div>
            <div class="news-title">${esc(a.title)}</div>
            ${a.summary ? `<div class="news-summary">${esc(a.summary)}</div>` : ""}
          </a>`;
        })
        .join("")
    : `<div class="muted" style="font-size:12px; text-align:center; padding:14px;">해당 분류의 뉴스가 없습니다.</div>`;

  newsEl.innerHTML = `
    <div class="card-title">
      <strong>미국 주요 언론 브리핑</strong>
      <span class="muted" style="font-size:11px;">한글 번역 요약 · ${news.length}건</span>
    </div>
    ${digestHtml}
    <div class="chip-row" style="margin-bottom:10px;">${catChips}</div>
    <div class="news-list">${newsRowsHtml}</div>
  `;

  // ------------------------------------------------------------------
  // Card 3: Unified Account + Market Calendar & Google/Apple Sync
  // ------------------------------------------------------------------
  const icsHttps = briefing?.calendar_ics_url || "https://smileminchang-netizen.github.io/nasdaq100-dca/data/calendar.ics";
  const icsWebcal = icsHttps.replace(/^https?:\/\//, "webcal://");
  const googleSubUrl = `https://calendar.google.com/calendar/u/0/r?cid=${encodeURIComponent(icsHttps)}`;

  // Keep all personal account milestones + macro events (FOMC/CPI) + top upcoming earnings/dividends
  const prioritizedAll = [
    ...allEvs.filter((e) => e.kind === "account" || e.kind === "macro" || e.isMine),
    ...allEvs.filter((e) => e.kind !== "account" && e.kind !== "macro" && !e.isMine).slice(0, 6),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const visibleEvs = calOnlyMine ? allEvs.filter((e) => e.isMine) : prioritizedAll;
  const badgeClsMap = { account: "badge-15", macro: "badge-05", earnings: "badge-10", dividend: "badge-15" };

  const calRowsHtml = visibleEvs.length
    ? visibleEvs
        .slice(0, 18)
        .map((e) => {
          const gUrl = makeGoogleCalUrl(e.date, `[투자] ${e.title}`, e.sub || "");
          return `
            <div class="timeline-item">
              <div style="display:flex; align-items:center; gap:9px; min-width:0; flex:1;">
                <div style="text-align:center; min-width:44px; flex-shrink:0;">
                  <div style="font-size:12px; font-weight:800; color:${e.dDay === "D-Day" ? "var(--down-strong)" : "var(--text-strong)"};">${esc(e.dDay)}</div>
                  <div class="muted" style="font-size:10px;">${esc(e.date.slice(5).replace("-", "/"))}</div>
                </div>
                <div style="min-width:0; flex:1;">
                  <div style="font-size:12.5px; font-weight:700; color:var(--text-strong);">${esc(e.title)}</div>
                  <div class="muted" style="font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(e.sub || "")}</div>
                </div>
              </div>
              <div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
                <span class="badge ${badgeClsMap[e.kind] || "badge-10"}" style="font-size:10px;">${esc(e.badge)}</span>
                <a class="gcal-mini-btn" href="${esc(gUrl)}" target="_blank" rel="noopener noreferrer" title="구글 캘린더에 추가">구글+</a>
              </div>
            </div>`;
        })
        .join("")
    : `<div class="muted" style="font-size:12px; text-align:center; padding:12px;">예정된 일정이 없습니다.</div>`;

  calEl.innerHTML = `
    <div class="card-title">
      <strong>투자 일정 · 캘린더 연동</strong>
      <label class="inline-check" style="font-size:11.5px;">
        <input id="briefCalMineToggle" type="checkbox" ${calOnlyMine ? "checked" : ""} /> 내 일정만
      </label>
    </div>

    <div class="cal-sync-bar">
      <a class="primary-btn cal-sync-btn" href="${esc(googleSubUrl)}" target="_blank" rel="noopener noreferrer">구글 캘린더 자동 구독</a>
      <a class="secondary-btn cal-sync-btn" href="${esc(icsWebcal)}">아이폰 캘린더 구독</a>
      <a class="secondary-btn cal-sync-btn" href="./data/calendar.ics" download="n100-investment-calendar.ics">.ics 저장</a>
    </div>
    <div class="muted" style="font-size:11px; margin-bottom:10px; line-height:1.45;">
      한 번만 구독해 두면 2027~2028 FOMC·CPI · 한화 IRP(25일) · 나무 ISA 만기 · 실적 일정이 자동 동기화돼요.
    </div>

    <div>${calRowsHtml}</div>
  `;

  bindBriefingEventsOnce();
}

function bindBriefingEventsOnce() {
  if (boundBriefing) return;
  boundBriefing = true;

  const root = document.getElementById("tab-briefing");
  if (!root) return;

  root.addEventListener("click", (e) => {
    const catBtn = e.target.closest("[data-news-cat]");
    if (catBtn) {
      activeNewsCat = catBtn.dataset.newsCat || "all";
      renderBriefing();
      return;
    }
  });

  root.addEventListener("change", (e) => {
    if (e.target && e.target.id === "briefCalMineToggle") {
      calOnlyMine = !!e.target.checked;
      renderBriefing();
    }
  });
}
