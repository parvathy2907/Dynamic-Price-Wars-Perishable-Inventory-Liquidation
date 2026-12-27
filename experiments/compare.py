"""Compare strategies on the same set of made-up markets.

    python -m experiments.compare                 rules only, takes seconds
    python -m experiments.compare --ai            adds AI, needs Ollama running

Every strategy faces exactly the same markets, so differences come from the
strategy and not from luck. Results are saved to results/comparison.json,
which the dashboard shows.
"""

import argparse
import json
import random
import sys
from contextlib import redirect_stdout
from datetime import date
from io import StringIO
from pathlib import Path
from urllib.request import urlopen

from ai_strategy.provider import LLMDecisionProvider
from integration.simulation import PriceWarSimulation

RESULTS = Path(__file__).parent.parent / "results" / "comparison.json"

TURNS = "Rules, shops take turns"
RULES = "Rules, shops compete"
AI = "AI, shops compete"

# Below this share of real AI decisions, the run says little about AI.
ENOUGH_AI = 0.8


def random_market(rng: random.Random) -> dict:
    start = rng.randrange(70, 131, 5)
    premium_limit = round(start * rng.uniform(0.95, 1.2))
    return {
        "initial_inventory": rng.randrange(200, 901, 50),
        "shelf_life_days": rng.randint(3, 8),
        "initial_reservation_price": float(start),
        "minimum_reservation_price": float(round(start * rng.uniform(0.45, 0.7))),
        "premium_capacity": rng.randrange(100, 301, 25),
        "premium_max_price": float(premium_limit),
        "premium_budget": float(rng.randrange(8000, 25001, 1000)),
        "premium_customers": rng.randrange(25, 81, 5),
        "budget_capacity": rng.randrange(150, 401, 25),
        "budget_max_price": float(round(premium_limit * rng.uniform(0.75, 0.95))),
        "budget_budget": float(rng.randrange(8000, 25001, 1000)),
        "budget_customers": rng.randrange(35, 101, 5),
    }


def play(market: dict, competition: bool, ai: bool) -> dict:
    sim = PriceWarSimulation(
        ai_enabled=ai, competition=competition, max_ai_calls=100, **market
    )
    with redirect_stdout(StringIO()):
        sim.run()
    env = sim.environment
    start_money = market["premium_budget"] + market["budget_budget"]
    counts = sim.negotiation_manager.get_ai_metrics()
    return {
        "stock": market["initial_inventory"],
        "earned": env.metrics.total_revenue,
        "waste": env.total_waste(),
        "shop_profit": sum(r.budget for r in env.retailers.values()) - start_money,
        "ai_attempts": counts["ai_attempts"],
        "ai_used": counts["ai_decisions_used"],
    }


def totals(rows: list[dict]) -> dict:
    n = len(rows)
    return {
        "earned": round(sum(r["earned"] for r in rows) / n),
        "shop_profit": round(sum(r["shop_profit"] for r in rows) / n),
        "waste_percent": round(
            100 * sum(r["waste"] for r in rows) / sum(r["stock"] for r in rows), 1
        ),
    }


def percent_change(before: list[dict], after: list[dict], key: str) -> dict:
    """Change in the total, with a 95% bootstrap interval over markets."""

    def change(picks) -> float:
        base = sum(before[i][key] for i in picks)
        return 100 * (sum(after[i][key] for i in picks) - base) / base if base else 0.0

    n = len(before)
    rng = random.Random(0)
    draws = sorted(change([rng.randrange(n) for _ in range(n)]) for _ in range(2000))
    low, high = draws[49], draws[1949]
    return {
        "change": round(change(range(n)), 1),
        "low": round(low, 1),
        "high": round(high, 1),
        "clear": low > 0 or high < 0,
    }


def compare(markets: int, seed: int, ai: bool, log=print) -> dict:
    rng = random.Random(seed)
    worlds = [random_market(rng) for _ in range(markets)]
    runs = {
        TURNS: [play(w, competition=False, ai=False) for w in worlds],
        RULES: [play(w, competition=True, ai=False) for w in worlds],
    }
    pairs = [(TURNS, RULES)]
    report = {"model": None, "ai_share": None}
    if ai:
        runs[AI] = []
        for number, world in enumerate(worlds, 1):
            runs[AI].append(play(world, competition=True, ai=True))
            log(f"AI market {number} of {markets} done")
        attempts = sum(r["ai_attempts"] for r in runs[AI])
        used = sum(r["ai_used"] for r in runs[AI])
        report["model"] = LLMDecisionProvider().model
        report["ai_share"] = round(used / attempts, 3) if attempts else 0.0
        pairs.append((RULES, AI))
    return {
        "made_on": date.today().isoformat(),
        "markets": markets,
        "seed": seed,
        **report,
        "strategies": [{"name": name, **totals(rows)} for name, rows in runs.items()],
        "changes": [
            {
                "from": a,
                "to": b,
                "waste": percent_change(runs[a], runs[b], "waste"),
                "earned": percent_change(runs[a], runs[b], "earned"),
                "shop_profit": percent_change(runs[a], runs[b], "shop_profit"),
            }
            for a, b in pairs
        ],
    }


def finding(report: dict) -> str:
    """The headline result in one or two plain sentences."""
    change = report["changes"][-1]
    with_ai = change["to"] == AI
    if with_ai and report["ai_share"] < ENOUGH_AI:
        return (
            f"Only {report['ai_share']:.0%} of the AI's answers could be used, so "
            "this run can't tell whether AI helps."
        )
    who = "AI bidding" if with_ai else "Making the shops compete"
    parts = []
    for key, up, down in (
        ("waste", "raised waste by", "cut waste by"),
        ("earned", "raised the seller's earnings by", "cut the seller's earnings by"),
    ):
        result = change[key]
        if abs(result["change"]) < 1:
            parts.append(
                "barely changed " + ("waste" if key == "waste" else "the seller's earnings")
            )
        elif result["clear"]:
            parts.append(f"{up if result['change'] > 0 else down} {abs(result['change'])}%")
        else:
            parts.append(
                "made no clear difference to "
                + ("waste" if key == "waste" else "the seller's earnings")
            )
    return f"{who} {parts[0]} and {parts[1]}."


def check_ollama() -> None:
    provider = LLMDecisionProvider()
    try:
        with urlopen(f"{provider.base_url}/api/tags", timeout=5) as reply:
            names = [m["name"] for m in json.load(reply)["models"]]
    except Exception:
        sys.exit(f"Can't reach Ollama at {provider.base_url}. Start it, then try again.")
    if provider.model not in names and f"{provider.model}:latest" not in names:
        sys.exit(f"Ollama doesn't have {provider.model}. Run: ollama pull {provider.model}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Compare bargaining strategies.")
    parser.add_argument("--ai", action="store_true", help="also play with AI")
    parser.add_argument("--markets", type=int, help="default: 500, or 30 with --ai")
    parser.add_argument("--seed", type=int, default=1)
    args = parser.parse_args()
    if args.ai:
        check_ollama()
    markets = args.markets or (30 if args.ai else 500)
    report = compare(markets, args.seed, args.ai)
    report["finding"] = finding(report)
    RESULTS.parent.mkdir(exist_ok=True)
    RESULTS.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    print(f"\n{markets} markets, averages per market")
    print(f"{'Strategy':<26}{'Seller earns':>14}{'Shops profit':>14}{'Wasted':>9}")
    for row in report["strategies"]:
        print(f"{row['name']:<26}{row['earned']:>14,}{row['shop_profit']:>14,}"
              f"{row['waste_percent']:>8}%")
    for change in report["changes"]:
        print(f"\nFrom '{change['from']}' to '{change['to']}' (95% range)")
        for key in ("waste", "earned", "shop_profit"):
            c = change[key]
            print(f"  {key:<12}{c['change']:>+7}%   {c['low']:+}% to {c['high']:+}%")
    print(f"\n{report['finding']}\nSaved to {RESULTS}")


if __name__ == "__main__":
    main()
