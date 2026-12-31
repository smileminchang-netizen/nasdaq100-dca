/* Zero-Cost Cross-Device Sync (GitHub Private Gist + Transfer Code) & Brokerage CSV Parser */

import { state, serializeState, applySavedObject, saveLocalState, getFx, showToast } from "./state.js";

const GIST_FILENAME = "n100-terminal-sync.json";

export function encodeTransferCode() {
  const json = JSON.stringify(serializeState(false));
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return "N100V4:" + btoa(bin);
}

export function decodeTransferCode(code) {
  const trimmed = String(code || "").trim();
  if (!trimmed.startsWith("N100V4:")) throw new Error("올바른 동기화 코드가 아닙니다");
  const bin = atob(trimmed.slice(7));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json);
}

export async function uploadStateToGist() {
  const token = (state.gistToken || "").trim();
  if (!token) throw new Error("GitHub PAT(gist 권한)를 먼저 입력해 주세요");

  const payload = JSON.stringify(
    {
      updated_at: new Date().toISOString(),
      data: serializeState(false),
    },
    null,
    2
  );

  const hasId = !!(state.gistId && state.gistId.trim());
  const url = hasId
    ? `https://api.github.com/gists/${encodeURIComponent(state.gistId.trim())}`
    : "https://api.github.com/gists";

  const body = {
    description: "N100 Terminal · Personal Portfolio & Watchlist Sync (Private)",
    public: false,
    files: { [GIST_FILENAME]: { content: payload } },
  };

  const res = await fetch(url, {
    method: hasId ? "PATCH" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`Gist 업로드 실패 (HTTP ${res.status})`);
  }
  const data = await res.json();
  if (data.id) {
    state.gistId = data.id;
    saveLocalState();
  }
  return data.id;
}

export async function downloadStateFromGist() {
  const token = (state.gistToken || "").trim();
  const gistId = (state.gistId || "").trim();
  if (!token || !gistId) throw new Error("GitHub PAT와 Gist ID를 모두 입력해 주세요");

  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
    },
  });
  if (!res.ok) throw new Error(`Gist 불러오기 실패 (HTTP ${res.status})`);
  const data = await res.json();
  const file = data.files && data.files[GIST_FILENAME];
  if (!file || !file.content) throw new Error("Gist에 동기화 데이터가 없습니다");

  const parsed = JSON.parse(file.content);
  applySavedObject(parsed.data || parsed);
  saveLocalState();
  return parsed.updated_at || "";
}

// ---------------------------------------------------------------------------
// Brokerage CSV Parser (Toss, Kiwoom, KIS, Samsung, Generic — 100% local)
// ---------------------------------------------------------------------------

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQ = !inQ;
    } else if (ch === "," && !inQ) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function importBrokerageCsvText(csvText, onComplete) {
  const lines = csvText
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    showToast("CSV 데이터가 비어 있습니다");
    return;
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, ""));
  const findCol = (keys) => headers.findIndex((h) => keys.some((k) => h.includes(k)));

  const idxTicker = findCol(["티커", "종목코드", "심볼", "ticker", "symbol", "종목"]);
  const idxQty = findCol(["수량", "체결수량", "주수", "qty", "quantity", "shares"]);
  const idxPrice = findCol(["단가", "체결단가", "매수가", "가격", "price", "avg"]);
  const idxSide = findCol(["매매", "구분", "유형", "side", "type", "action"]);
  const idxDate = findCol(["거래일", "체결일", "일자", "날짜", "date"]);
  const idxAccount = findCol(["계좌", "account", "구좌"]);

  if (idxTicker < 0 || idxQty < 0) {
    showToast("티커·수량 열을 찾지 못했습니다 (양식 샘플 참고)");
    return;
  }

  const parsedTrades = [];
  const fx = getFx();

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length <= Math.max(idxTicker, idxQty)) continue;
    const rawTicker = (cols[idxTicker] || "").toUpperCase().replace(/[^A-Z0-9.-]/g, "");
    if (!rawTicker || rawTicker.length > 6) continue;

    const qty = Math.abs(Number(String(cols[idxQty] || "0").replace(/[^0-9.-]/g, "")));
    if (!qty || qty <= 0) continue;

    const priceRaw = idxPrice >= 0 ? Number(String(cols[idxPrice] || "0").replace(/[^0-9.-]/g, "")) : 0;
    const priceUsd = priceRaw > 5000 ? priceRaw / fx : priceRaw;

    const sideTxt = idxSide >= 0 ? String(cols[idxSide] || "").toLowerCase() : "buy";
    const side = sideTxt.includes("매도") || sideTxt.includes("sell") || sideTxt.includes("판매") ? "SELL" : "BUY";
    const date = idxDate >= 0 ? cols[idxDate] : "";

    let account = "general";
    if (idxAccount >= 0) {
      const aTxt = String(cols[idxAccount] || "").toLowerCase();
      if (aTxt.includes("isa")) account = "isa";
      else if (aTxt.includes("연금") || aTxt.includes("irp") || aTxt.includes("pension")) account = "pension";
    }

    parsedTrades.push({ date, ticker: rawTicker, side, qty, priceUsd: Math.round(priceUsd * 100) / 100, account });
  }

  if (!parsedTrades.length) {
    showToast("유효한 미국주식 거래 내역을 찾지 못했습니다");
    return;
  }

  const chronological = [...parsedTrades].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const agg = {};
  chronological.forEach((tr) => {
    if (!agg[tr.ticker]) agg[tr.ticker] = { qty: 0, costUsd: 0, account: tr.account };
    const pos = agg[tr.ticker];
    pos.account = tr.account || pos.account;
    if (tr.side === "BUY") {
      pos.qty += tr.qty;
      pos.costUsd += tr.qty * tr.priceUsd;
    } else {
      const avg = pos.qty > 0 ? pos.costUsd / pos.qty : 0;
      const sellQty = Math.min(pos.qty, tr.qty);
      pos.qty -= sellQty;
      pos.costUsd = Math.max(0, pos.costUsd - sellQty * avg);
    }
  });

  let updatedCount = 0;
  Object.entries(agg).forEach(([tk, pos]) => {
    const netQty = Math.round(pos.qty * 10000) / 10000;
    const avgUsd = netQty > 0 ? Math.round((pos.costUsd / netQty) * 100) / 100 : 0;
    const prevAcc = state.holdings[tk]?.account || "general";
    if (tk === "SCHD") {
      state.schdShares = Math.round(netQty);
      state.holdings.SCHD = { qty: Math.round(netQty), avgUsd, account: pos.account || prevAcc };
      const inp = document.getElementById("schdSharesInput");
      if (inp) inp.value = state.schdShares;
      updatedCount++;
    } else if (netQty > 0) {
      state.holdings[tk] = { qty: netQty, avgUsd, account: pos.account || prevAcc };
      updatedCount++;
    } else {
      delete state.holdings[tk];
    }
  });

  state.trades = [...parsedTrades]
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
    .concat(state.trades)
    .slice(0, 120);
  saveLocalState();
  if (onComplete) onComplete();
  showToast(`거래 ${parsedTrades.length}건 반영 완료 (${updatedCount}종목 업데이트)`);
}
