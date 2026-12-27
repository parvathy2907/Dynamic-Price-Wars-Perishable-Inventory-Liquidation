import json

import pytest
from streamlit.testing.v1 import AppTest

from ui.data import deals, run_simulation
from ui.views import story_data

BASE = {
    "ai_enabled": False, "product_name": "Fresh Milk", "initial_inventory": 500,
    "shelf_life_days": 5, "initial_reservation_price": 100.0,
    "minimum_reservation_price": 60.0, "premium_capacity": 150,
    "premium_max_price": 105.0, "premium_budget": 15000.0, "budget_capacity": 250,
    "budget_max_price": 90.0, "budget_budget": 18000.0,
    "premium_customers": 50, "budget_customers": 70,
}


@pytest.mark.parametrize("change", [
    {}, {"initial_inventory": 1200}, {"shelf_life_days": 1},
    {"shelf_life_days": 30}, {"premium_max_price": 5.0, "budget_max_price": 5.0},
    {"premium_budget": 0.0, "budget_budget": 0.0},
])
def test_story_matches_the_engine(change):
    run = run_simulation({**BASE, **change})
    metrics = run["status"]["metrics"]
    assert sum(d["quantity"] for d in deals(run)) == metrics["units_sold"]
    story = story_data(run, "id")
    json.dumps(story)
    sold = [t["deal"] for d in story["days"] for t in d["lots"] if t["deal"]]
    assert sum(d["units"] for d in sold) == metrics["units_sold"]
    assert sum(d["units"] * d["price"] for d in sold) == pytest.approx(
        metrics["total_revenue"]
    )
    assert story["whatIfs"][0]["earned"] == metrics["total_revenue"]


def test_dashboard_runs_every_situation():
    app = AppTest.from_file("../dashboard.py", default_timeout=30).run()
    assert not app.exception
    for option in app.sidebar.radio[0].options:
        app.sidebar.radio[0].set_value(option).run()
        assert not app.exception


def test_inverted_prices_show_an_error():
    app = AppTest.from_file("../dashboard.py", default_timeout=30).run()
    app.sidebar.number_input(key="minimum_reservation_price").set_value(500.0)
    app.sidebar.button[0].click().run()
    assert app.error and not app.exception
