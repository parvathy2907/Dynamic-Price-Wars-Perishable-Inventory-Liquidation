"""Prepares a finished run for the animated market story."""

import json
from pathlib import Path

import streamlit as st

from ui.data import BUDGET, NAMES, PREMIUM, clean_reason, run_simulation, source

HERE = Path(__file__).parent
COMPARISON = HERE.parent / "results" / "comparison.json"

ABOUT = {
    PREMIUM: "Its customers pay well, so it can bid high.",
    BUDGET: "Its customers want low prices, so it hunts for bargains.",
}

STORY = st.components.v2.component(
    "price_wars_story",
    html='<div class="story"></div>',
    css=(HERE / "story.css").read_text(encoding="utf-8"),
    js="\n".join(
        (HERE / name).read_text(encoding="utf-8")
        for name in ("vendor/three.js", "scene.js", "story.js")
    ),
)


def what_ifs(settings: dict) -> list[dict]:
    """Replay the same market with one change at a time, using the rules only."""
    changes = [
        ("the shops took turns instead of competing?", {"competition": False}),
        ("twice as many customers came?", {
            key: settings[key] * 2 for key in ("premium_customers", "budget_customers")
        }),
        ("the shops had double the money and storage?", {
            key: settings[key] * 2 for key in (
                "premium_capacity", "budget_capacity", "premium_budget", "budget_budget"
            )
        }),
        ("the seller asked for 20% less?", {
            key: settings[key] * 0.8
            for key in ("initial_reservation_price", "minimum_reservation_price")
        }),
    ]
    base = {**settings, "ai_enabled": False}
    rows = []
    for title, change in [("today", {}), *changes]:
        status = run_simulation({**base, **change})["status"]
        rows.append({
            "title": title,
            "wasted": status["total_waste"],
            "earned": status["metrics"]["total_revenue"],
        })
    return rows


def load_comparison() -> dict | None:
    """The last saved experiment, if there is a readable one."""
    try:
        return json.loads(COMPARISON.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _lot(result) -> dict:
    deal = result.deal_result if result.success else None
    return {
        "lines": [
            {
                "who": "seller" if event.actor == "distributor" else event.actor,
                "action": event.action.value,
                "price": event.price_per_unit,
                "units": event.quantity,
                "ai": source(event.reason) == "AI",
                "why": clean_reason(event.reason),
            }
            for event in result.events
        ],
        "deal": deal and {
            "shop": result.buyer_id,
            "units": deal.quantity,
            "price": deal.unit_price,
        },
    }


def story_data(run: dict, run_id: str) -> dict:
    settings = run["settings"]
    ai = run["ai_metrics"]
    return {
        "id": run_id,
        "product": settings["product_name"],
        "stock": settings["initial_inventory"],
        "life": settings["shelf_life_days"],
        "days": [
            {
                "day": day["day"],
                "floor": day["floor"],
                "lots": [_lot(result) for result in day["results"]],
                "missed": day["missed"],
                "customers": day["customers"],
            }
            for day in run["days"]
        ],
        "shops": {
            rid: {
                "name": NAMES[rid],
                "about": ABOUT[rid],
                "limit": state.max_willingness_to_pay,
                "space": state.capacity,
                "money": run["starting_budgets"][rid],
                "freshness": state.minimum_shelf_life_days,
                "customerPrice": state.customer_price,
                "spoiled": state.spoiled,
            }
            for rid, state in run["retailers"].items()
        },
        "expired": run["status"]["expired_inventory"],
        "wasted": run["status"]["total_waste"],
        "whatIfs": what_ifs(settings),
        "comparison": load_comparison(),
        "ai": {
            "asked": settings["ai_enabled"],
            "used": ai["ai_decisions_used"],
            "rules": ai["fallbacks"] + ai["rule_based_decisions"],
        },
    }
