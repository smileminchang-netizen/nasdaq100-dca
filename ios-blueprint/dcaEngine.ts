// Expo / React Native (TypeScript) client score recalculator & Cash Reserve ("공포 총알") allocator
// Consumes `data/nasdaq100_scores.json` hosted on GitHub Raw / Pages.

export interface StockScoreItem {
  ticker: string;
  name: string;
  sector: string;
  price: number;
  quality_100: number;
  fear_100: number;
  price_100: number;
  popularity_100: number;
  red_flags: string[];
  summary_reasons: string[];
}

export interface UserWeights {
  quality: number;     // default 35
  fear: number;        // default 20
  price: number;       // default 25
  popularity: number;  // default 20
}

export interface LiveSignal {
  totalScore: number;
  multiplier: number;
  label: string;
  emoji: string;
  capReason: string | null;
}

export function evaluateStock(stock: StockScoreItem, w: UserWeights): LiveSignal {
  const sum = Math.max(1, w.quality + w.fear + w.price + w.popularity);
  const raw =
    stock.quality_100 * (w.quality / sum) +
    stock.fear_100 * (w.fear / sum) +
    stock.price_100 * (w.price / sum) +
    stock.popularity_100 * (w.popularity / sum);
  const totalScore = Math.round(raw * 10) / 10;

  if (stock.red_flags.length >= 2) {
    return {
      totalScore,
      multiplier: 0.0,
      label: "매수 보류",
      emoji: "🔴",
      capReason: `과락 경고 ${stock.red_flags.length}건`,
    };
  }

  let multiplier = 0.0;
  let label = "매수 보류";
  let emoji = "🔴";
  if (totalScore >= 80) {
    multiplier = 2.0; label = "적극 매수"; emoji = "🔥";
  } else if (totalScore >= 65) {
    multiplier = 1.5; label = "비중 확대"; emoji = "🟢";
  } else if (totalScore >= 45) {
    multiplier = 1.0; label = "정액 매수"; emoji = "⚪";
  } else if (totalScore >= 30) {
    multiplier = 0.5; label = "속도 조절"; emoji = "🟡";
  }

  let capReason: string | null = null;
  if (stock.red_flags.length === 1 && multiplier > 0.5) {
    multiplier = 0.5; label = "속도 조절"; emoji = "🟡";
    capReason = "Red Flag 1건으로 0.5x 상한";
  } else if (stock.quality_100 < 40 && multiplier > 0.5) {
    multiplier = 0.5; label = "속도 조절"; emoji = "🟡";
    capReason = "펀더멘털 점수 미달로 0.5x 상한";
  }

  return { totalScore, multiplier, label, emoji, capReason };
}

export function allocateBudget(
  watchlist: StockScoreItem[],
  weights: UserWeights,
  periodicBudget: number,
  currentReserve: number
) {
  if (!watchlist.length || periodicBudget <= 0) {
    return { totalBuy: 0, reserveDelta: periodicBudget, endingReserve: currentReserve + periodicBudget, orders: [] };
  }
  const basePerStock = periodicBudget / watchlist.length;
  const evaluated = watchlist.map((s) => ({ stock: s, sig: evaluateStock(s, weights) }));
  const totalDesired = evaluated.reduce((acc, x) => acc + basePerStock * x.sig.multiplier, 0);
  const maxAvailable = periodicBudget + Math.max(0, currentReserve);
  const scale = totalDesired > maxAvailable ? maxAvailable / totalDesired : 1.0;

  const orders = evaluated.map(({ stock, sig }) => {
    const amount = Math.round(basePerStock * sig.multiplier * scale * 100) / 100;
    return {
      ticker: stock.ticker,
      name: stock.name,
      signal: `${sig.emoji} ${sig.label}`,
      multiplier: sig.multiplier,
      amount,
      estShares: stock.price > 0 ? Math.round((amount / stock.price) * 10000) / 10000 : 0,
    };
  });

  const totalBuy = Math.round(orders.reduce((acc, o) => acc + o.amount, 0) * 100) / 100;
  const reserveDelta = Math.round((periodicBudget - totalBuy) * 100) / 100;
  return {
    totalBuy,
    reserveDelta,
    endingReserve: Math.round((currentReserve + reserveDelta) * 100) / 100,
    orders,
  };
}
