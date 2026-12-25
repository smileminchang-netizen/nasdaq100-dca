"""Unit tests validating the 4 core scenarios and Cash Reserve allocator."""

import unittest
from scoring import (
    MarketMacro,
    ScoreWeights,
    StockMetrics,
    calculate_dca_allocation,
    score_universe,
)


class TestNasdaq100Scoring(unittest.TestCase):
    def test_scenario_a_quality_tech_in_fear_pullback_hits_2x(self):
        macro = MarketMacro(vxn=31.0, cnn_fear_greed=16.0, qqq_ma200_gap=-0.08)
        stock = StockMetrics(
            ticker="MSFT",
            name="Microsoft",
            sector="Technology",
            price=390.0,
            rev_yoy_q1=0.16,
            rev_yoy_q2=0.15,
            ttm_ocf=110e9,
            opm_3y_avg=0.43,
            interest_coverage=35.0,
            net_debt_to_ebitda=0.3,
            revenue_growth_yoy=0.16,
            operating_income_growth_yoy=0.22,
            operating_margin=0.44,
            fcf_margin=0.30,
            reinvestment_ratio=0.26,
            roic=0.26,
            drawdown_52w=-0.24,
            forward_pe=25.0,
            pe_3y_median=31.0,
            peg_ratio=1.2,
            analyst_buy_ratio=0.92,
            dollar_volume_rank=0.95,
            rsi_14=30.0,
            trends_ratio=1.6,
            return_1m=-0.11,
            news_sentiment=-0.35,
        )
        res = score_universe([stock], macro)[0]
        self.assertEqual(res.red_flags, [])
        self.assertGreaterEqual(res.total_score, 80.0)
        self.assertEqual(res.multiplier, 2.0)

    def test_scenario_b_steady_bull_market_hits_1x(self):
        macro = MarketMacro(vxn=18.5, cnn_fear_greed=55.0, qqq_ma200_gap=0.06)
        stock = StockMetrics(
            ticker="AAPL",
            name="Apple",
            sector="Technology",
            price=225.0,
            rev_yoy_q1=0.07,
            rev_yoy_q2=0.06,
            ttm_ocf=115e9,
            opm_3y_avg=0.30,
            revenue_growth_yoy=0.07,
            operating_income_growth_yoy=0.09,
            operating_margin=0.31,
            fcf_margin=0.26,
            reinvestment_ratio=0.11,
            roic=0.45,
            drawdown_52w=-0.06,
            forward_pe=29.0,
            pe_3y_median=28.0,
            peg_ratio=2.1,
            analyst_buy_ratio=0.72,
            dollar_volume_rank=0.98,
            rsi_14=54.0,
            trends_ratio=1.0,
            return_1m=0.02,
            news_sentiment=0.15,
        )
        res = score_universe([stock], macro)[0]
        self.assertGreaterEqual(res.total_score, 45.0)
        self.assertLess(res.total_score, 65.0)
        self.assertEqual(res.multiplier, 1.0)

    def test_scenario_c_fomo_overheated_stock_brakes_to_0_5x(self):
        macro = MarketMacro(vxn=13.5, cnn_fear_greed=86.0, qqq_ma200_gap=0.16)
        stock = StockMetrics(
            ticker="HYPE",
            name="Hype AI Corp",
            sector="Semiconductors",
            price=180.0,
            rev_yoy_q1=0.35,
            rev_yoy_q2=0.30,
            ttm_ocf=20e9,
            opm_3y_avg=0.35,
            revenue_growth_yoy=0.35,
            operating_income_growth_yoy=0.45,
            operating_margin=0.38,
            fcf_margin=0.28,
            reinvestment_ratio=0.25,
            roic=0.30,
            drawdown_52w=0.0,
            forward_pe=55.0,
            pe_3y_median=35.0,
            peg_ratio=3.6,
            analyst_buy_ratio=0.85,
            dollar_volume_rank=0.99,
            rsi_14=79.0,
            trends_ratio=3.2,
            return_1m=0.28,
            news_sentiment=0.90,
        )
        res = score_universe([stock], macro)[0]
        self.assertEqual(res.red_flags, [])
        self.assertEqual(res.multiplier, 0.5)

    def test_scenario_d_falling_knife_blocked_by_red_flags(self):
        macro = MarketMacro(vxn=34.0, cnn_fear_greed=12.0, qqq_ma200_gap=-0.12)
        stock = StockMetrics(
            ticker="TRAP",
            name="Value Trap Inc",
            sector="Technology",
            price=22.0,
            rev_yoy_q1=-0.18,
            rev_yoy_q2=-0.14,
            ttm_ocf=-1.5e9,
            opm_3y_avg=0.18,
            operating_margin=0.04,
            revenue_growth_yoy=-0.16,
            operating_income_growth_yoy=-0.65,
            fcf_margin=-0.12,
            reinvestment_ratio=0.05,
            roic=0.02,
            drawdown_52w=-0.52,
            forward_pe=12.0,
            pe_3y_median=22.0,
            peg_ratio=0.9,
            rsi_14=24.0,
            trends_ratio=2.0,
            return_1m=-0.22,
            news_sentiment=-0.7,
        )
        res = score_universe([stock], macro)[0]
        self.assertGreaterEqual(len(res.red_flags), 2)
        self.assertEqual(res.multiplier, 0.0)
        self.assertEqual(res.signal, "매수 보류")

    def test_cash_reserve_builds_in_greed_and_deploys_in_fear(self):
        macro_greed = MarketMacro(vxn=14.0, cnn_fear_greed=85.0, qqq_ma200_gap=0.15)
        hype = StockMetrics(
            ticker="NVDA",
            name="NVIDIA",
            sector="Semiconductors",
            price=140.0,
            rev_yoy_q1=0.40,
            rev_yoy_q2=0.45,
            ttm_ocf=50e9,
            revenue_growth_yoy=0.40,
            operating_income_growth_yoy=0.50,
            operating_margin=0.55,
            fcf_margin=0.45,
            reinvestment_ratio=0.15,
            roic=0.50,
            drawdown_52w=0.0,
            forward_pe=55.0,
            pe_3y_median=35.0,
            peg_ratio=3.5,
            rsi_14=78.0,
            trends_ratio=3.0,
            return_1m=0.25,
            news_sentiment=0.9,
        )
        scored_greed = score_universe([hype], macro_greed)
        plan1 = calculate_dca_allocation(scored_greed, periodic_budget=1000.0, current_reserve=0.0)
        self.assertEqual(plan1.total_buy_amount, 500.0)
        self.assertEqual(plan1.reserve_delta, 500.0)
        self.assertEqual(plan1.ending_reserve, 500.0)

        # Now fear arrives -> 2.0x wants $2000, but budget $1000 + reserve $500 = $1500 cap
        macro_fear = MarketMacro(vxn=32.0, cnn_fear_greed=15.0, qqq_ma200_gap=-0.10)
        hype.drawdown_52w = -0.28
        hype.forward_pe = 24.0
        hype.peg_ratio = 0.9
        hype.rsi_14 = 29.0
        hype.return_1m = -0.15
        hype.news_sentiment = -0.4
        scored_fear = score_universe([hype], macro_fear)
        self.assertEqual(scored_fear[0].multiplier, 2.0)

        plan2 = calculate_dca_allocation(
            scored_fear, periodic_budget=1000.0, current_reserve=plan1.ending_reserve
        )
        self.assertEqual(plan2.total_buy_amount, 1500.0)
        self.assertEqual(plan2.reserve_delta, -500.0)
        self.assertEqual(plan2.ending_reserve, 0.0)


if __name__ == "__main__":
    unittest.main()
