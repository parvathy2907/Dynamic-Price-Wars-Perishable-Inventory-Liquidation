"""Head-to-head bidding: both shops compete for the same stock.

The distributor sells in lots of up to 100 units. For every lot each shop
first makes a plan: how many units it wants and the most it will pay today.
The plan comes from fixed rules or, when AI is on, from the model. Then the
shops outbid each other until one drops out, and the distributor accepts the
winning bid or asks for its reservation price.

Simplification: a shop bids up to its own limit for every lot. It does not
guess how much its rival still wants.
"""

from dataclasses import dataclass
from math import floor as round_down
from typing import Optional

from ai_strategy.prompts import BID_SCHEMA, retailer_bid_plan_prompt
from models.schemas import (
    ActionType,
    Decision,
    NegotiationEvent,
    NegotiationResult,
    Offer,
)

MAX_LOT = 100
MAX_BIDS = 40
RAISE_SHARE = 0.08  # each raise is about 8% of the reservation price

# Opening bid as a share of the reservation price.
OPENING_SHARE = {"premium_grocery": 0.90, "budget_mart": 0.80}
DEFAULT_OPENING_SHARE = 0.85


@dataclass
class BidPlan:
    """What one shop decided before the bidding for a lot started."""

    agent: object
    limit: float
    quantity: int
    source: str
    reason: str

    @property
    def shop_id(self) -> str:
        return self.agent.state.retailer_id

    @property
    def ceiling(self) -> float:
        """The most this shop can bid, rounded down to a whole paisa."""
        most = min(self.limit, self.agent.state.budget)
        return round_down(round(most * 100, 4)) / 100

    def quantity_at(self, price: float) -> int:
        return min(self.quantity, int(self.agent.state.budget // price))


def units_worth_buying(state, market) -> int:
    """Units a shop has room for and can still sell before they expire."""
    days_left = market.remaining_shelf_life_days
    if days_left < state.minimum_shelf_life_days:
        return 0
    can_sell = int(state.sales_velocity * days_left) - state.current_inventory
    return max(
        0,
        min(can_sell, state.available_capacity, market.available_quantity, MAX_LOT),
    )


class BiddingWar:
    def __init__(self, environment, distributor, retailers: dict):
        self.environment = environment
        self.distributor = distributor
        self.retailers = retailers
        self.waited: set[tuple[int, str]] = set()  # (day, shop) that chose to wait

    def run_day(self, shop_ids: list[str]) -> list[NegotiationResult]:
        """Sell lots to the given shops until no more deals can be made today."""
        results = []
        while True:
            market = self.environment.get_market_state()
            floor = market.distributor_reservation_price
            plans = []
            for shop_id in shop_ids:
                if (market.day, shop_id) in self.waited:
                    continue
                agent = self.retailers[shop_id]
                # After the first lot, a shop that cannot reach the
                # reservation price has nothing new to say today.
                if results and agent.state.max_willingness_to_pay < floor:
                    continue
                plan = self._plan(agent, market)
                if plan is not None:
                    plans.append(plan)
            if not plans:
                return results
            result = self._sell_lot(plans, market)
            results.append(result)
            if not result.success:
                return results

    # ----- planning -----

    def _plan(self, agent, market) -> Optional[BidPlan]:
        state = agent.state
        quantity = units_worth_buying(state, market)
        limit = state.max_willingness_to_pay
        if quantity <= 0 or state.budget < 1:
            return None
        rule = BidPlan(agent, limit, quantity, "RULE", "Opening bid.")
        if not agent.ai_enabled:
            agent.ai_metrics["rule_based_decisions"] += 1
            return rule

        provider = agent.ai_provider
        agent.ai_metrics["ai_attempts"] += 1
        def build(answer: dict) -> Decision:
            if answer["decision"] == "wait":
                return Decision(
                    action=ActionType.WALK_AWAY, reason=answer.get("reason", "")
                )
            return Decision(
                action=ActionType.COUNTER,
                offer=Offer(
                    buyer_id=state.retailer_id,
                    seller_id="distributor",
                    quantity=answer["quantity"],
                    price_per_unit=answer["max_price"],
                    minimum_remaining_shelf_life_days=state.minimum_shelf_life_days,
                ),
                reason=answer.get("reason", ""),
            )

        decision = provider.get_decision(
            retailer_bid_plan_prompt(market, state, quantity),
            fallback=lambda: Decision(action=ActionType.WALK_AWAY),
            schema=BID_SCHEMA,
            build=build,
        )
        if provider.last_source != "ai":
            agent.ai_metrics["fallbacks"] += 1
            rule.source = "FALLBACK"
            return rule
        agent.ai_metrics["ai_responses_received"] += 1

        if decision.action in {ActionType.WALK_AWAY, ActionType.REJECT}:
            agent.ai_metrics["ai_decisions_used"] += 1
            self.waited.add((market.day, state.retailer_id))
            return None

        offer = decision.offer
        most = min(state.available_capacity, market.available_quantity, MAX_LOT)
        if (
            offer is None
            or offer.price_per_unit > limit
            or offer.price_per_unit > state.budget
        ):
            agent.ai_metrics["invalid_ai_responses"] += 1
            agent.ai_metrics["fallbacks"] += 1
            rule.source = "FALLBACK"
            return rule
        agent.ai_metrics["ai_decisions_used"] += 1
        return BidPlan(
            agent,
            offer.price_per_unit,
            min(offer.quantity, most),
            "AI",
            decision.reason or "Opening bid.",
        )

    # ----- one lot -----

    def _sell_lot(self, plans: list[BidPlan], market) -> NegotiationResult:
        floor = market.distributor_reservation_price
        step = max(1, round(floor * RAISE_SHARE))
        events: list[NegotiationEvent] = []

        def record(actor, action, price, quantity, reason, source="RULE"):
            events.append(
                NegotiationEvent(
                    round_number=market.day,
                    turn_number=len(events) + 1,
                    actor=actor,
                    action=action,
                    price_per_unit=price,
                    quantity=quantity,
                    reason=f"{reason} [{source}]",
                )
            )

        def finish(buyer, offer, deal, reason):
            success = bool(deal and deal.success)
            if not success and deal is None:
                self.environment.metrics.record_failed_negotiation()
            return NegotiationResult(
                success=success,
                buyer_id=buyer.shop_id,
                seller_id="distributor",
                final_offer=offer,
                deal_result=deal,
                turns_used=len(events),
                events=events,
                reason=reason,
            )

        def opening(plan):
            share = OPENING_SHARE.get(plan.shop_id, DEFAULT_OPENING_SHARE)
            return min(plan.ceiling, round(max(1, floor * share), 2))

        # The lowest opening bid speaks first, then the shops take turns.
        queue = sorted(plans, key=opening)
        leader, best = None, 0.0
        for plan in list(queue):
            bid = opening(plan)
            if leader is not None and bid <= best:
                bid = self._raise(plan, best, step)
            if bid is None:
                record(plan.shop_id, ActionType.WALK_AWAY, None, None,
                       "This shop cannot beat the rival's bid.")
                queue.remove(plan)
                continue
            leader, best = plan, bid
            record(plan.shop_id, ActionType.OFFER, bid, plan.quantity_at(bid),
                   plan.reason, plan.source)

        while len(queue) > 1 and len(events) < MAX_BIDS:
            rival = next(plan for plan in queue if plan is not leader)
            bid = self._raise(rival, best, step)
            if bid is None:
                record(rival.shop_id, ActionType.WALK_AWAY, None, None,
                       "This shop cannot beat the rival's bid.")
                queue.remove(rival)
                continue
            leader, best = rival, bid
            record(rival.shop_id, ActionType.OFFER, bid, rival.quantity_at(bid),
                   "Raises the bid to beat the rival.")

        offer = Offer(
            buyer_id=leader.shop_id,
            seller_id="distributor",
            price_per_unit=best,
            quantity=leader.quantity_at(best),
            minimum_remaining_shelf_life_days=(
                leader.agent.state.minimum_shelf_life_days
            ),
        )
        answer = self.distributor.respond_to_offer(offer, market)
        source = self.distributor.last_decision_source
        if answer.action == ActionType.ACCEPT:
            record("distributor", ActionType.ACCEPT, best, offer.quantity,
                   answer.reason, source)
            return finish(leader, offer, self.environment.execute_deal(offer),
                          "The seller accepted the winning bid.")
        if answer.action != ActionType.COUNTER or answer.offer is None:
            record("distributor", answer.action, None, None, answer.reason, source)
            return finish(leader, offer, None, "The seller turned the bid down.")

        asked = answer.offer.price_per_unit
        quantity = leader.quantity_at(asked)
        record("distributor", ActionType.COUNTER, asked, quantity or offer.quantity,
               answer.reason, source)
        if asked > leader.limit or quantity <= 0:
            record(leader.shop_id, ActionType.WALK_AWAY, None, None,
                   "The seller's price is more than this shop can pay.")
            return finish(leader, offer, None, "The shop could not pay the price.")
        offer = offer.model_copy(
            update={"price_per_unit": asked, "quantity": quantity}
        )
        record(leader.shop_id, ActionType.ACCEPT, asked, quantity,
               "The price is within this shop's limit.")
        return finish(leader, offer, self.environment.execute_deal(offer),
                      "The shop accepted the seller's price.")

    @staticmethod
    def _raise(plan: BidPlan, best: float, step: float) -> Optional[float]:
        """Next bid above the rival's, or None when the shop has to stop."""
        if best + 1 > plan.ceiling:
            return None
        return min(plan.ceiling, round(best + step, 2))
