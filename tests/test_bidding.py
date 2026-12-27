import json
import threading
from contextlib import redirect_stdout
from http.server import BaseHTTPRequestHandler, HTTPServer
from io import StringIO

import pytest

from experiments.compare import compare, finding
from integration.simulation import PriceWarSimulation


def play(**settings):
    sim = PriceWarSimulation(**{"ai_enabled": False, **settings})
    with redirect_stdout(StringIO()):
        sim.run()
    return sim


def test_competition_pushes_the_price_above_the_floor():
    fought = play().environment.metrics.total_revenue
    turns = play(competition=False).environment.metrics.total_revenue
    assert fought > turns


@pytest.mark.parametrize("settings", [
    {}, {"competition": False}, {"initial_inventory": 1200}, {"shelf_life_days": 1},
    {"shelf_life_days": 30}, {"premium_budget": 0.0, "budget_budget": 50.0},
    {"premium_customers": 0, "budget_customers": 0},
])
def test_every_unit_and_rupee_is_accounted_for(settings):
    sim = play(**settings)
    env = sim.environment
    stock = settings.get("initial_inventory", 500)
    shops = env.retailers.values()
    assert sum(s.sold_to_customers for s in shops) + env.total_waste() == stock
    start = settings.get("premium_budget", 15000) + settings.get("budget_budget", 18000)
    earned = sum(s.customer_revenue for s in shops)
    assert sum(s.budget for s in shops) == pytest.approx(
        start + earned - env.metrics.total_revenue
    )
    assert all(s.budget >= 0 for s in shops)


def test_no_deal_breaks_a_limit():
    sim = play()
    limits = {k: s.max_willingness_to_pay for k, s in sim.environment.retailers.items()}
    for result in sim.results:
        if result.success:
            assert result.deal_result.unit_price <= limits[result.buyer_id]
            assert result.deal_result.quantity <= 100


@pytest.fixture
def stand_in_ollama(monkeypatch):
    """A tiny fake Ollama, so the AI path is tested without a real model."""
    replies = {}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            prompt = json.loads(self.rfile.read(int(self.headers["Content-Length"])))["prompt"]
            body = json.dumps({"response": json.dumps(replies["make"](prompt))}).encode()
            self.send_response(200)
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("OLLAMA_BASE_URL", f"http://127.0.0.1:{server.server_port}")
    yield replies
    server.shutdown()


def bid(price, quantity):
    """Answers for both the shops' and the seller's questions."""
    def make(prompt):
        if "You sell perishable stock" in prompt:
            floor = float(prompt.split("Your lowest price today: ")[1].split()[0])
            return {"decision": "counter", "price": floor, "reason": "test"}
        return {"decision": "bid", "quantity": quantity, "max_price": price,
                "reason": "test"}
    return make


def test_ai_plan_sets_the_highest_bid(stand_in_ollama):
    stand_in_ollama["make"] = bid(85, 30)
    sim = play(ai_enabled=True, max_ai_calls=100)
    prices = [r.deal_result.unit_price for r in sim.results if r.success]
    assert prices and max(prices) <= 85
    assert sim.negotiation_manager.get_ai_metrics()["ai_decisions_used"] > 0


def test_ai_may_wait_and_bad_plans_fall_back(stand_in_ollama):
    stand_in_ollama["make"] = lambda p: {"decision": "wait", "quantity": 0, "max_price": 0, "reason": "wait"}
    assert not play(ai_enabled=True).results
    # A shop's bid above its limit is thrown away, and so is a broken seller reply.
    stand_in_ollama["make"] = lambda p: (
        bid(9999, 30)(p) if "You run a shop" in p else {"decision": "counter"}
    )
    sim = play(ai_enabled=True, max_ai_calls=100)
    assert sim.environment.metrics.total_revenue == play().environment.metrics.total_revenue


def test_comparison_reports_ai_and_flags_a_run_without_enough_of_it(stand_in_ollama):
    stand_in_ollama["make"] = bid(60, 50)
    report = compare(4, seed=1, ai=True, log=lambda *_: None)
    assert [s["name"] for s in report["strategies"]][-1].startswith("AI")
    assert "AI" in finding(report)
    report["ai_share"] = 0.1
    assert "can't tell" in finding(report)
