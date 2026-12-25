// SwiftUI-ready client model & real-time weight slider + Cash Reserve ("공포 총알") engine
// Consumes `data/nasdaq100_scores.json` hosted on GitHub Raw / Pages.

import Foundation

struct ScorePayload: Codable {
    let schemaVersion: String
    let generatedAt: String
    let macro: MacroSnapshot
    let count: Int
    let stocks: [StockScoreItem]

    enum CodingKeys: String, CodingKey {
        case schemaVersion = "schema_version"
        case generatedAt = "generated_at"
        case macro, count, stocks
    }
}

struct MacroSnapshot: Codable {
    let vxn: Double
    let cnnFearGreed: Double
    let qqqMa200Gap: Double

    enum CodingKeys: String, CodingKey {
        case vxn
        case cnnFearGreed = "cnn_fear_greed"
        case qqqMa200Gap = "qqq_ma200_gap"
    }
}

struct StockScoreItem: Codable, Identifiable {
    var id: String { ticker }
    let ticker: String
    let name: String
    let sector: String
    let price: Double
    let quality100: Double
    let fear100: Double
    let price100: Double
    let popularity100: Double
    let redFlags: [String]
    let summaryReasons: [String]

    enum CodingKeys: String, CodingKey {
        case ticker, name, sector, price
        case quality100 = "quality_100"
        case fear100 = "fear_100"
        case price100 = "price_100"
        case popularity100 = "popularity_100"
        case redFlags = "red_flags"
        case summaryReasons = "summary_reasons"
    }
}

struct UserWeights: Codable {
    var quality: Double = 35
    var fear: Double = 20
    var price: Double = 25
    var popularity: Double = 20

    var sum: Double { max(1, quality + fear + price + popularity) }
}

struct LiveSignal {
    let totalScore: Double
    let multiplier: Double
    let label: String
    let emoji: String
    let capReason: String?
}

enum DCACalculator {
    /// Instantly recalculates score & multiplier when the user drags weight sliders on iPhone.
    static func evaluate(stock: StockScoreItem, weights: UserWeights) -> LiveSignal {
        let wSum = weights.sum
        let total = (
            stock.quality100 * (weights.quality / wSum)
            + stock.fear100 * (weights.fear / wSum)
            + stock.price100 * (weights.price / wSum)
            + stock.popularity100 * (weights.popularity / wSum)
        )
        let rounded = (total * 10).rounded() / 10

        if stock.redFlags.count >= 2 {
            return LiveSignal(totalScore: rounded, multiplier: 0.0, label: "매수 보류", emoji: "🔴", capReason: "과락 경고 \(stock.redFlags.count)건")
        }

        var mult: Double
        var label: String
        var emoji: String
        switch rounded {
        case 80...: (mult, label, emoji) = (2.0, "적극 매수", "🔥")
        case 65..<80: (mult, label, emoji) = (1.5, "비중 확대", "🟢")
        case 45..<65: (mult, label, emoji) = (1.0, "정액 매수", "⚪")
        case 30..<45: (mult, label, emoji) = (0.5, "속도 조절", "🟡")
        default: (mult, label, emoji) = (0.0, "매수 보류", "🔴")
        }

        var capReason: String?
        if stock.redFlags.count == 1 && mult > 0.5 {
            (mult, label, emoji) = (0.5, "속도 조절", "🟡")
            capReason = "Red Flag 1건으로 0.5x 상한"
        } else if stock.quality100 < 40.0 && mult > 0.5 {
            (mult, label, emoji) = (0.5, "속도 조절", "🟡")
            capReason = "펀더멘털 점수 미달로 0.5x 상한"
        }

        return LiveSignal(totalScore: rounded, multiplier: mult, label: label, emoji: emoji, capReason: capReason)
    }
}
