/* ETF Look-Through Top Constituents, Historical Crash Scenarios & Macro Event Calendar */

// Approximate top constituent weights (%) for US & Korean-listed ETFs (for Look-Through Overlap X-Ray)
export const ETF_TOP_HOLDINGS = {
  QQQ: { AAPL: 8.9, NVDA: 8.6, MSFT: 8.1, AMZN: 5.4, AVGO: 4.7, META: 4.6, TSLA: 3.6, GOOGL: 2.8, GOOG: 2.7, COST: 2.6 },
  QQQM: { AAPL: 8.9, NVDA: 8.6, MSFT: 8.1, AMZN: 5.4, AVGO: 4.7, META: 4.6, TSLA: 3.6, GOOGL: 2.8, GOOG: 2.7, COST: 2.6 },
  QLD: { AAPL: 8.9, NVDA: 8.6, MSFT: 8.1, AMZN: 5.4, AVGO: 4.7, META: 4.6, TSLA: 3.6, GOOGL: 2.8, GOOG: 2.7, COST: 2.6 },
  VOO: { AAPL: 7.2, NVDA: 6.8, MSFT: 6.4, AMZN: 3.9, META: 2.6, GOOGL: 2.1, AVGO: 2.0, TSLA: 1.9, "BRK.B": 1.7, JPM: 1.4 },
  SPY: { AAPL: 7.2, NVDA: 6.8, MSFT: 6.4, AMZN: 3.9, META: 2.6, GOOGL: 2.1, AVGO: 2.0, TSLA: 1.9, "BRK.B": 1.7, JPM: 1.4 },
  VTI: { AAPL: 6.1, NVDA: 5.7, MSFT: 5.5, AMZN: 3.4, META: 2.2, GOOGL: 1.8, AVGO: 1.7, TSLA: 1.6, "BRK.B": 1.5, JPM: 1.2 },
  VUG: { AAPL: 11.8, NVDA: 11.2, MSFT: 10.6, AMZN: 6.5, META: 4.4, GOOGL: 3.5, AVGO: 3.3, TSLA: 3.1, LLY: 2.6, V: 2.2 },
  SCHD: { CSCO: 4.3, VZ: 4.2, KO: 4.1, PEP: 4.0, ABBV: 4.0, HD: 3.9, AMGN: 3.9, TXN: 3.8, CVX: 3.8, LMT: 3.7 },
  VIG: { AAPL: 4.5, MSFT: 4.4, AVGO: 4.1, JPM: 3.7, UNH: 3.1, XOM: 2.8, V: 2.7, MA: 2.4, PG: 2.3, HD: 2.2 },
  DGRO: { JPM: 3.3, AAPL: 3.2, MSFT: 3.1, XOM: 2.9, JNJ: 2.8, ABBV: 2.7, PG: 2.5, HD: 2.4, CVX: 2.3, AVGO: 2.2 },
  VYM: { AVGO: 4.8, JPM: 4.1, XOM: 3.4, JNJ: 2.6, PG: 2.5, HD: 2.4, ABBV: 2.3, WMT: 2.2, MRK: 1.9, BAC: 1.8 },
  JEPI: { AMZN: 1.8, META: 1.8, MSFT: 1.7, V: 1.7, MA: 1.7, NVDA: 1.6, GOOGL: 1.6,PG: 1.5, ABBV: 1.5, HD: 1.5 },
  JEPQ: { AAPL: 7.5, NVDA: 7.2, MSFT: 6.9, AMZN: 4.7, META: 4.1, AVGO: 3.9, GOOGL: 3.3, TSLA: 2.9, NFLX: 2.1, COST: 2.0 },
  SOXX: { AVGO: 9.6, NVDA: 9.2, AMD: 7.5, QCOM: 6.4, TXN: 6.2, AMAT: 5.2, MU: 5.0, INTC: 4.5, LRCX: 4.4, ADI: 4.2 },
  SMH: { NVDA: 20.4, TSM: 12.6, AVGO: 9.4, AMD: 5.4, ASML: 5.1, AMAT: 4.6, QCOM: 4.4, TXN: 4.3, MU: 4.2, LRCX: 4.0 },
  XLK: { AAPL: 21.2, NVDA: 20.5, MSFT: 18.8, AVGO: 5.1, CRM: 3.1, ORCL: 2.6, AMD: 2.4, CSCO: 2.3, ACN: 2.1, ADBE: 2.0 },
  TLT: { "미국 장기국채(20Y+)": 100.0 },
  SGOV: { "미국 초단기국채(0-3M)": 100.0 },
  GLD: { "국제 금 현물": 100.0 },
  // Korean-listed ISA / Pension ETFs
  "458730": { CSCO: 4.3, VZ: 4.2, KO: 4.1, PEP: 4.0, ABBV: 4.0, HD: 3.9, AMGN: 3.9, TXN: 3.8, CVX: 3.8, LMT: 3.7 }, // TIGER 미국배당다우존스
  "446720": { CSCO: 4.3, VZ: 4.2, KO: 4.1, PEP: 4.0, ABBV: 4.0, HD: 3.9, AMGN: 3.9, TXN: 3.8, CVX: 3.8, LMT: 3.7 }, // SOL 미국배당다우존스
  "360750": { AAPL: 7.2, NVDA: 6.8, MSFT: 6.4, AMZN: 3.9, META: 2.6, GOOGL: 2.1, AVGO: 2.0, TSLA: 1.9, "BRK.B": 1.7, JPM: 1.4 }, // TIGER 미국S&P500
  "379800": { AAPL: 7.2, NVDA: 6.8, MSFT: 6.4, AMZN: 3.9, META: 2.6, GOOGL: 2.1, AVGO: 2.0, TSLA: 1.9, "BRK.B": 1.7, JPM: 1.4 }, // KODEX 미국S&P500
  "133690": { AAPL: 8.9, NVDA: 8.6, MSFT: 8.1, AMZN: 5.4, AVGO: 4.7, META: 4.6, TSLA: 3.6, GOOGL: 2.8, GOOG: 2.7, COST: 2.6 }, // TIGER 미국나스닥100
  "379810": { AAPL: 8.9, NVDA: 8.6, MSFT: 8.1, AMZN: 5.4, AVGO: 4.7, META: 4.6, TSLA: 3.6, GOOGL: 2.8, GOOG: 2.7, COST: 2.6 }, // KODEX 미국나스닥100
  "441680": { AAPL: 7.8, NVDA: 7.5, MSFT: 7.2, AMZN: 4.9, AVGO: 4.2, META: 4.1, TSLA: 3.2, GOOGL: 2.6, COST: 2.3, NFLX: 2.0 }, // TIGER 미나스닥커버드콜
  "465580": { NVDA: 16.5, AAPL: 16.0, MSFT: 15.5, GOOGL: 14.5, AMZN: 14.5, META: 11.5, TSLA: 7.5, AVGO: 4.0 }, // ACE 미국빅테크TOP7 Plus
  "0167A0": { "005930(삼성전자)": 26.5, "000660(SK하이닉스)": 27.5, "한미반도체": 11.0, "리노공업": 7.5 },
  "0051G0": { CEG: 18.0, VST: 15.0, SMR: 12.0, OKLO: 10.0, CCJ: 12.0 },
};

export const COMPANY_LABEL_KO = {
  AAPL: "애플",
  NVDA: "엔비디아",
  MSFT: "마이크로소프트",
  AMZN: "아마존",
  AVGO: "브로드컴",
  META: "메타",
  TSLA: "테슬라",
  GOOGL: "알파벳(구글)",
  GOOG: "알파벳 C",
  COST: "코스트코",
  AMD: "AMD",
  QCOM: "퀄컴",
  TXN: "텍사스인스트루먼트",
  CSCO: "시스코",
  PEP: "펩시코",
  ABBV: "애브비",
  HD: "홈디포",
  JPM: "JP모건",
  "005930": "삼성전자",
  "000660": "SK하이닉스",
};

export const CRASH_SCENARIOS = {
  bear2022: {
    id: "bear2022",
    name: "2022 인플레이션·금리인상 하락장",
    desc: "나스닥 -33% · 반도체 -42% 폭락, 반면 SCHD(-5%)와 달러 강세(환율 +14%)가 원화 손실을 방어한 장세",
    fxShockPct: 14,
    recoveryMonths: 18,
    shocks: {
      us_semi: -0.42,
      us_growth: -0.33,
      us_sp500: -0.19,
      us_dividend: -0.05,
      us_covered: -0.16,
      us_bond_long: -0.31,
      us_cash_short: 0.02,
      gold: 0.00,
      kr_stock: -0.32,
      cash_krw: 0.00,
    },
  },
  covid2020: {
    id: "covid2020",
    name: "2020 팬데믹 급락 쇼크",
    desc: "한 달 만에 증시 -30% 급락, 장기국채(+16%)와 금(+8%)·달러(+7%)가 쿠션 역할을 한 V자 반등장",
    fxShockPct: 7,
    recoveryMonths: 5,
    shocks: {
      us_semi: -0.31,
      us_growth: -0.28,
      us_sp500: -0.34,
      us_dividend: -0.31,
      us_covered: -0.25,
      us_bond_long: 0.16,
      us_cash_short: 0.01,
      gold: 0.08,
      kr_stock: -0.30,
      cash_krw: 0.00,
    },
  },
  gfc2008: {
    id: "gfc2008",
    name: "2008 글로벌 금융위기급 대침체",
    desc: "주식 전반 -45~-55% 장기 침체, 대신 미국 장기채(+24%)·금(+18%)·환율(+25%) 급등으로 자산배분 위력이 극대화된 위기",
    fxShockPct: 25,
    recoveryMonths: 34,
    shocks: {
      us_semi: -0.55,
      us_growth: -0.49,
      us_sp500: -0.51,
      us_dividend: -0.36,
      us_covered: -0.38,
      us_bond_long: 0.24,
      us_cash_short: 0.02,
      gold: 0.18,
      kr_stock: -0.48,
      cash_krw: 0.00,
    },
  },
  fxReverse: {
    id: "fxReverse",
    name: "빅테크 조정 + 원화 급강세(환율 -12%)",
    desc: "미국 기술주 -22% 조정과 원/달러 환율 -12% 하락이 동시에 겹쳐 서학개미 원화 체감 낙폭이 커지는 역풍 시나리오",
    fxShockPct: -12,
    recoveryMonths: 14,
    shocks: {
      us_semi: -0.26,
      us_growth: -0.22,
      us_sp500: -0.14,
      us_dividend: -0.07,
      us_covered: -0.12,
      us_bond_long: 0.06,
      us_cash_short: 0.01,
      gold: 0.04,
      kr_stock: -0.08,
      cash_krw: 0.00,
    },
  },
};

/**
 * Generate upcoming FOMC, US CPI & Options Expiration macro dates dynamically
 * relative to current date so the calendar never goes stale without paid APIs.
 */
export function getUpcomingMacroEvents(now = new Date()) {
  const events = [];
  // Standard FOMC meeting months (Jan, Mar, May, Jun, Jul, Sep, Nov, Dec around mid/late month)
  const fomcSchedule = [
    { m: 1, d: 28, note: "연준 기준금리 결정 · 파월 기자회견" },
    { m: 3, d: 18, note: "FOMC 금리 결정 · 점도표(SEP) 발표" },
    { m: 5, d: 6, note: "연준 기준금리 결정" },
    { m: 6, d: 17, note: "FOMC 금리 결정 · 경제전망(점도표)" },
    { m: 7, d: 29, note: "연준 기준금리 결정" },
    { m: 9, d: 16, note: "FOMC 금리 결정 · 점도표 발표" },
    { m: 10, d: 28, note: "연준 기준금리 결정" },
    { m: 12, d: 9, note: "연준 연말 기준금리 · 점도표 발표" },
  ];

  const startMs = now.getTime() - 2 * 86400000;
  const endMs = now.getTime() + 100 * 86400000;

  [now.getFullYear(), now.getFullYear() + 1].forEach((yr) => {
    fomcSchedule.forEach((f) => {
      const dtStr = `${yr}-${String(f.m).padStart(2, "0")}-${String(f.d).padStart(2, "0")}`;
      const ts = Date.parse(dtStr);
      if (ts >= startMs && ts <= endMs) {
        events.push({
          date: dtStr,
          kind: "macro",
          badge: "FOMC",
          title: "미 연준 FOMC 금리결정",
          sub: f.note,
          priority: true,
        });
      }
    });
    // US CPI typically released around 12th-14th of every month
    for (let m = 1; m <= 12; m++) {
      const dtStr = `${yr}-${String(m).padStart(2, "0")}-13`;
      const ts = Date.parse(dtStr);
      if (ts >= startMs && ts <= endMs) {
        events.push({
          date: dtStr,
          kind: "macro",
          badge: "CPI",
          title: `미국 소비자물가지수 (CPI) 발표`,
          sub: "인플레이션 · 금리 경로 핵심 지표",
          priority: true,
        });
      }
    }
  });

  return events;
}
