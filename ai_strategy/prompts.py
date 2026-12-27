"""
Prompt builders for LLM-assisted negotiation.
"""

import json

from models.schemas import (
    MarketState,
    RetailerState,
    Offer,
)


def _json(data) -> str:
    """
    Convert Pydantic models into JSON safely.
    """

    if hasattr(data, "model_dump"):
        data = data.model_dump(
            mode="json"
        )

    return json.dumps(
        data,
        indent=2,
    )


def retailer_initial_offer_prompt(
    retailer_role: str,
    market_state: MarketState,
    retailer_state: RetailerState,
) -> str:
    """
    Prompt for creating an initial retailer offer.
    """

    return f"""
You are the {retailer_role} in a perishable inventory
price negotiation.

Your objective is to purchase inventory while respecting
your own business constraints.

CURRENT MARKET:
{_json(market_state)}

YOUR RETAILER STATE:
{_json(retailer_state)}

RULES:
1. Do not exceed your storage capacity.
2. Do not exceed your budget.
3. Do not exceed your maximum willingness to pay.
4. Respect your minimum shelf-life requirement.
5. Consider remaining market inventory.
6. Consider the remaining shelf life.
7. Choose a realistic quantity.
8. Choose a realistic price.
9. Your seller must be "distributor".
10. Your buyer must be "{retailer_state.retailer_id}".

For the initial decision:
- action should normally be "counter".
- provide an offer.
- provide a short reason.

Return only the structured Decision JSON.
"""


def retailer_response_prompt(
    retailer_role: str,
    market_state: MarketState,
    retailer_state: RetailerState,
    incoming_offer: Offer,
) -> str:
    """
    Prompt for responding to a distributor offer.
    """

    return f"""
You are the {retailer_role} in a perishable inventory
negotiation.

Your objective is to maximize the usefulness of the purchase
while respecting your constraints.

CURRENT MARKET:
{_json(market_state)}

YOUR RETAILER STATE:
{_json(retailer_state)}

CURRENT DISTRIBUTOR OFFER:
{_json(incoming_offer)}

DECISION OPTIONS:
- accept
- counter
- walk_away

RULES:
1. Never exceed your maximum willingness to pay.
2. Never exceed your available storage capacity.
3. Never exceed your remaining budget.
4. Respect minimum shelf-life requirements.
5. Consider remaining distributor inventory.
6. Consider remaining shelf life.
7. If the incoming offer satisfies all business constraints, accept it.
8. If the incoming offer is unacceptable but a mutually acceptable price and affordable positive quantity exist, prefer a realistic counteroffer over walking away.
9. Walk away only when no feasible purchase or valid counteroffer exists under the stated price, budget, capacity, inventory, and freshness constraints.
10. The buyer must remain "{retailer_state.retailer_id}".
11. The seller must remain "distributor".

If action is "accept", include the current offer.
If action is "counter", include a valid counteroffer.
If action is "walk_away", an offer is not required.

Return only the structured Decision JSON.
"""


def _schema(decisions: list[str], **numbers: dict) -> dict:
    """The JSON shape Ollama must answer in."""
    fields = {
        "decision": {"type": "string", "enum": decisions},
        **numbers,
        "reason": {"type": "string"},
    }
    return {"type": "object", "properties": fields, "required": list(fields)}


SELLER_SCHEMA = _schema(["counter", "reject"], price={"type": "number"})


def distributor_response_prompt(
    market_state: MarketState,
    incoming_offer: Offer,
) -> str:
    """Prompt for the seller when a bid is below its lowest price."""

    floor = market_state.distributor_reservation_price
    return f"""
You sell perishable stock. A shop has bid less than your lowest price.

FACTS:
- The bid: {incoming_offer.quantity} units at {incoming_offer.price_per_unit} each
- Your lowest price today: {floor}
- Units you still have: {market_state.available_quantity}
- Days until the stock is worthless: {market_state.remaining_shelf_life_days}

Choose "counter" and name a price of {floor} or more, or "reject".
A high price earns more but the shop may refuse it. With few days left,
ask close to your lowest price.
Give a reason of at most 12 words. Answer in JSON.
"""


BID_SCHEMA = _schema(
    ["bid", "wait"],
    quantity={"type": "integer"},
    max_price={"type": "number"},
)


def retailer_bid_plan_prompt(
    market_state: MarketState,
    retailer_state: RetailerState,
    most_units: int,
) -> str:
    """Prompt for a shop's plan before it bids against a rival shop."""

    ceiling = min(retailer_state.max_willingness_to_pay, retailer_state.budget)
    return f"""
You run a shop that buys perishable stock and sells it to customers.
A rival shop is bidding for the same stock.

FACTS:
- Seller's lowest price today: {market_state.distributor_reservation_price} (it falls every day)
- Days until the stock is worthless: {market_state.remaining_shelf_life_days}
- Your customers pay: {retailer_state.customer_price} per unit
- Most units you can use now: {most_units}
- Highest price you are allowed to pay: {round(ceiling, 2)}

Earn as much profit as you can. Units you cannot sell in time are a loss.

Choose "bid" or "wait".
- quantity: a whole number from 1 to {most_units}
- max_price: the highest you will bid today, never above {round(ceiling, 2)}
Waiting can get a lower price tomorrow, but the rival may take the stock.
If you wait, still fill in quantity and max_price with 0.
Give a reason of at most 12 words. Answer in JSON.
"""
