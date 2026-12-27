"""Turns a finished simulation into plain data the dashboard can draw."""

from contextlib import redirect_stdout
from io import StringIO

from integration.simulation import PriceWarSimulation
from negotiation.bidding import units_worth_buying

PREMIUM = "premium_grocery"
BUDGET = "budget_mart"

NAMES = {
    PREMIUM: "Premium Grocery",
    BUDGET: "Budget Mart",
    "distributor": "Distributor",
}


def missed_reason(state, market, day: int, waited: set) -> str:
    """Why a shop made no bid on a day, as a code the story puts into words."""
    if (day, state.retailer_id) in waited:
        return "waits"
    if market.available_quantity == 0:
        return "sold_out"
    if market.remaining_shelf_life_days < state.minimum_shelf_life_days:
        return "too_old"
    if state.available_capacity == 0:
        return "full"
    if units_worth_buying(state, market) == 0:
        return "enough"
    if state.budget < 1:
        return "no_money"
    return "none"


def run_simulation(settings: dict) -> dict:
    """Run the simulation and keep a snapshot of every trading day."""
    sim = PriceWarSimulation(**settings)
    env = sim.environment
    starting_budgets = {
        rid: state.budget for rid, state in env.retailers.items()
    }
    days = []
    run_round = sim.run_round

    def recorded_round():
        day = {
            "day": env.day,
            "floor": env.get_reservation_price(),
            "opening_stock": env.inventory.available_quantity,
        }
        before = {rid: s.model_copy() for rid, s in env.retailers.items()}
        market = env.get_market_state()
        already_done = len(sim.results)
        run_round()
        day["results"] = sim.results[already_done:]
        day["customers"] = sim.customer_sales[-1]
        day["missed"] = {
            rid: missed_reason(state, market, day["day"], sim.bidding.waited)
            for rid, state in before.items()
            if not any(e.actor == rid for x in day["results"] for e in x.events)
        }
        days.append(day)

    sim.run_round = recorded_round
    console = StringIO()
    with redirect_stdout(console):
        sim.run()

    return {
        "settings": settings,
        "days": days,
        "status": env.get_status(),
        "retailers": env.retailers,
        "starting_budgets": starting_budgets,
        "ai_metrics": sim.negotiation_manager.get_ai_metrics(),
        "console": console.getvalue(),
    }


def deals(run: dict) -> list[dict]:
    rows = []
    for day in run["days"]:
        for result in day["results"]:
            deal = result.deal_result
            if deal and deal.success:
                rows.append({
                    "day": day["day"],
                    "buyer": result.buyer_id,
                    "quantity": deal.quantity,
                    "price": deal.unit_price,
                    "value": deal.total_value,
                })
    return rows


def clean_reason(reason: str) -> str:
    for tag in ("[RULE]", "[AI]", "[FALLBACK]"):
        reason = reason.replace(tag, "")
    return " ".join(reason.split()).replace(" .", ".").replace("..", ".")


def source(reason: str) -> str:
    if "[AI]" in reason:
        return "AI"
    if "[FALLBACK]" in reason:
        return "Fallback rule"
    return "Rule"


def event_rows(run: dict) -> list[dict]:
    return [
        {
            "Day": event.round_number,
            "Lot": lot,
            "Turn": event.turn_number,
            "Who": NAMES.get(event.actor, event.actor),
            "Action": event.action.value.replace("_", " ").capitalize(),
            "Price (₹)": event.price_per_unit,
            "Units": event.quantity,
            "Decided by": source(event.reason),
            "Reason": clean_reason(event.reason),
        }
        for day in run["days"]
        for lot, result in enumerate(day["results"], 1)
        for event in result.events
    ]
