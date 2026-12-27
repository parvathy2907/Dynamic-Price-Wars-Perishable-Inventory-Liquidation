# Dynamic Price Wars & Perishable Inventory Liquidation

A Python multi-agent simulation of price negotiation for perishable inventory. A distributor negotiates with two retailers—`premium_grocery` and `budget_mart`—whose budgets, storage capacities, willingness to pay, and freshness requirements differ. The simulation tracks deals, revenue, sold and expired inventory, failed negotiations, and negotiation history.

The project supports optional local AI-assisted negotiation through Ollama. AI responses are parsed into structured decisions and validated; when a usable response is not available, the provider can use a deterministic fallback supplied by the agent. Business-rule checks and market validation remain important parts of the transaction flow.

![The dashboard: two shops bid for milk that is about to spoil](docs/dashboard.png)

## Features

- Three negotiating agents: distributor, premium retailer, and budget retailer.
- Shared market state for inventory, shelf life, reservation price, retailer state, and simulation rounds.
- Opening offers, counteroffers, acceptance, rejection, and walk-away actions.
- Deal validation and inventory updates through the market environment.
- Revenue, units sold, successful deals, failed negotiations, rejected offers, and expired-inventory metrics.
- Optional Ollama model support, configured by environment variables.
- Command-line simulation and an animated Streamlit dashboard that plays each negotiation as a 3D game where height is price: the stock hangs at the seller's lowest price and the shops' lifts rise as they bid.
- Automated tests for agents, pricing, negotiation, inventory, market behavior, validation, and end-to-end behavior.

## Technology stack

- Python (the project was developed for Python 3.13)
- Pydantic for structured models and validation
- Ollama local HTTP API for optional AI decisions
- `python-dotenv` for loading environment variables
- Streamlit for the interactive dashboard
- JavaScript with a bundled copy of three.js (MIT) for the 3D game
- pytest for automated tests

The dependencies in `requirements.txt` are `pydantic`, `pytest`, `streamlit` and `python-dotenv`. Ollama is called with Python's standard library.

## Project structure

```text
Dynamic-Price-Wars-Perishable-Inventory-Liquidation/
├── agents/
│   ├── __init__.py
│   ├── base_agent.py
│   ├── distributor.py
│   ├── premium_retailer.py
│   └── budget_retailer.py
├── ai_strategy/
│   ├── __init__.py
│   ├── provider.py
│   └── prompts.py
├── environment/
│   ├── __init__.py
│   ├── market.py
│   ├── inventory.py
│   ├── metrics.py
│   ├── pricing.py
│   └── validation.py
├── integration/
│   ├── __init__.py
│   └── simulation.py
├── models/
│   ├── __init__.py
│   └── schemas.py
├── negotiation/
│   ├── __init__.py
│   ├── bidding.py
│   ├── manager.py
│   └── protocol.py
├── tests/
│   ├── __init__.py
│   ├── test_agents.py
│   ├── test_end_to_end.py
│   ├── test_bidding.py
│   ├── test_dashboard.py
│   ├── test_provider.py
│   ├── test_inventory.py
│   ├── test_market.py
│   ├── test_negotiation.py
│   ├── test_pricing.py
│   └── test_validation.py
├── ui/
│   ├── __init__.py
│   ├── data.py
│   ├── views.py
│   ├── scene.js
│   ├── story.js
│   ├── vendor/
│   └── story.css
├── static/
├── docs/
├── experiments/
│   ├── __init__.py
│   └── compare.py
├── results/
│   └── comparison.json
├── dashboard.py
├── main.py
├── requirements.txt
├── pytest.ini
├── .env.example
├── .gitignore
└── README.md
```

`agents/.backup` and Python/cache/Git metadata are omitted from this overview because they are not part of the normal runtime flow.

## How the components work

- **`agents/`** — Agent behavior for the distributor and both retailer types. Each agent evaluates offers according to its role and constraints.
- **`negotiation/bidding.py`** — Runs the daily bidding war between the shops and records every bid.
- **`negotiation/manager.py`** — One-to-one negotiation between a single retailer and the distributor, and AI usage totals.
- **`experiments/compare.py`** — Compares strategies over many random markets.
- **`negotiation/protocol.py`** — Defines negotiation protocol constants and shared protocol behavior.
- **`environment/market.py`** — Owns the shared market state, retailer states, deal execution, and round/day progression.
- **`environment/validation.py`** — Validates proposed deals against market and retailer constraints.
- **`environment/inventory.py`** — Tracks inventory availability and expiry-related state.
- **`environment/pricing.py`** — Calculates the distributor's reservation price as shelf life changes.
- **`environment/metrics.py`** — Tracks revenue, units sold, successful deals, failed negotiations, and rejected offers.
- **`models/schemas.py`** — Pydantic models and enums for market/retailer state, offers, decisions, deal results, and negotiation history events.
- **`ai_strategy/provider.py`** — Calls the local Ollama API, validates structured model responses, and uses the supplied fallback when necessary.
- **`ai_strategy/prompts.py`** — Prompt construction for AI-assisted strategy decisions.
- **`integration/simulation.py`** — Builds the default market and agents and runs the simulation.
- **`dashboard.py`** — Streamlit entry point: ready-made situations, detailed settings, and the market story.
- **`ui/`** — Runs the simulation for the dashboard, compares what-if scenarios, and draws the 3D game (`scene.js`), the story text (`story.js`), result, price chart, and conversations.
- **`tests/`** — Automated tests for the main simulation components.

## Default simulation setup

Unless changed through the dashboard or constructor arguments, `PriceWarSimulation` uses these starting values:

| Setting | Default |
|---|---:|
| Product | Fresh Milk |
| Initial inventory | 500 units |
| Total shelf life | 5 days |
| Initial distributor reservation price | ₹100 per unit |
| Minimum distributor reservation price | ₹60 per unit |
| Premium retailer capacity | 150 units |
| Premium retailer maximum willingness to pay | ₹105 per unit |
| Premium retailer budget | ₹15,000 |
| Premium retailer minimum shelf life | 2 days |
| Premium retailer sales velocity | 50 units/day |
| Budget retailer capacity | 250 units |
| Budget retailer maximum willingness to pay | ₹90 per unit |
| Budget retailer budget | ₹18,000 |
| Budget retailer minimum shelf life | 1 day |
| Budget retailer sales velocity | 70 units/day |

The dashboard allows several of these values to be changed before running a simulation. Results depend on the selected settings and, when enabled, the AI model's responses.

## Business constraints and decision flow

The project models the following business considerations:

- The distributor considers its current reservation price and remaining shelf life.
- Retailers consider their budgets, available capacity, maximum willingness to pay, and minimum required shelf life.
- Offers must be feasible for the buyer and seller and are checked by the market before a deal is committed.
- The negotiation manager coordinates offer/counteroffer turns and records decisions.
- Negotiations can succeed or end without a deal when the agents cannot agree.
- The simulation tracks inventory and expiry as time advances.

The current project constraint for a completed deal is a maximum quantity of **100 units per deal**. The deal validator and negotiation flow should be used as the source of truth for whether an offer is accepted by the environment.

At a high level, the flow is:

1. Initialize the market, distributor, and retailer agents.
2. Read the current market and retailer state.
3. A retailer proposes an opening offer.
4. The distributor evaluates it and accepts, counters, or ends the negotiation.
5. The retailer responds to a counteroffer.
6. The negotiation manager and market validation determine whether a deal can be committed.
7. A successful deal updates the shared state and metrics; otherwise the negotiation is recorded as unsuccessful.
8. The simulation advances time and tracks remaining inventory and shelf life.

### How the price war works

Each day the distributor sells its stock in lots of up to 100 units. For every lot:

1. Each shop decides how many units it wants and the most it will pay today. Fixed rules or the AI model make this plan.
2. The shops outbid each other until one drops out.
3. The distributor accepts the winning bid, or asks for its reservation price if the bid is too low.

At the end of the day each shop sells to its own customers (50 a day for the premium shop and 70 for the budget shop by default) at 20% above its maximum purchase price. That frees storage and brings in money for the next day. Units still on a shop's shelves at expiry count as waste too.

Simplifications: a rule-based shop bids up to its limit without guessing how much its rival still needs, and customer demand is the same every day.

## Comparing strategies

```bash
python -m experiments.compare          # rules only, 500 markets, takes seconds
python -m experiments.compare --ai     # adds AI, 30 markets, needs Ollama running
```

Every strategy plays the same randomly generated markets. The script prints average earnings, shop profit and waste with 95% bootstrap intervals, and saves them to `results/comparison.json`, which the dashboard displays. If fewer than 80% of the AI's answers were usable, it says the run is inconclusive.

With rules only (500 markets, seed 1), competition raised the seller's earnings by 2.7% and cut the shops' profit by 8.3%. Waste stayed at 26.0%.

## Findings

With fixed rules, over 500 random markets (seed 1), making the shops compete:

| Measure | Change | 95% range |
|---|---:|---:|
| Seller's earnings | +2.7% | +2.5% to +3.0% |
| Shops' profit | -8.3% | -9.0% to -7.6% |
| Waste | +0.2% | +0.0% to +0.3% |

Waste was 26.0% either way, so competition moves money from the shops to the seller but does not save stock. Whether AI bidding does better than the rules is measured with `python -m experiments.compare --ai`.

## Requirements

- Python 3.13 recommended for reproducing the development setup.
- `pip`.
- Ollama installed and running if AI-assisted negotiation is enabled.
- The model configured in `OLLAMA_MODEL` pulled into Ollama.

## Installation

Run commands from the project root—the directory containing `main.py`, `dashboard.py`, and `requirements.txt`.

### 1. Create and activate a virtual environment

macOS/Linux:

```bash
python3 -m venv .venv
source .venv/bin/activate
```

Windows PowerShell:

```powershell
py -3.13 -m venv .venv
.venv\Scripts\Activate.ps1
```

### 2. Install dependencies

```bash
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

### 3. Configure Ollama

Install Ollama from its official distribution and ensure the Ollama service is running. Pull the configured model:

```bash
ollama pull qwen2.5:3b
```

Check that Ollama is reachable locally at `http://localhost:11434` and that the model is available before running with AI enabled.

### 4. Configure environment variables

Create a `.env` file in the project root. The active Ollama provider reads these variables:

```dotenv
AI_ENABLED=true
OLLAMA_MODEL=qwen2.5:3b
OLLAMA_BASE_URL=http://localhost:11434
```

To use deterministic fallback/rule-based behavior without requesting AI decisions, set:

```dotenv
AI_ENABLED=false
```

The provider defaults to AI disabled if `AI_ENABLED` is not set. The dashboard also has an Enable AI toggle and passes its selected value to the simulation.

`.env.example` lists these variables; copy it to `.env`.

Do not commit `.env` or API keys/secrets. The supplied `.gitignore` already excludes `.env`.

## Run the simulation

### Command-line mode

Run the simulation using the entry point:

```bash
python main.py
```

This creates a `PriceWarSimulation` with its default settings and runs it in the terminal. The simulation prints round information, negotiation results, and summary metrics.

### Interactive dashboard

Run the Streamlit dashboard:

```bash
python -m streamlit run dashboard.py
```

In the dashboard:

1. Pick a situation in the sidebar, or open **Change the details** to set your own numbers.
2. To use the model, turn on **Let AI do the talking** (Ollama must be running), then click **Run simulation**.
3. Press **Start day 1** and follow the bidding day by day to the result.
4. **For developers: raw simulation data** at the bottom shows every bid and the console output.

AI is off unless you turn it on.

## Run tests

From the project root with the virtual environment activated:

```bash
python -m pytest -v
```

The tests cover the agents, bidding, dashboard, inventory, market, pricing and validation. A stand-in server takes the place of Ollama, and the one test that calls a real model is skipped unless `RUN_LIVE_OLLAMA_TESTS=1`.

## Results and metrics

The application reports metrics such as:

- **Total revenue** — sum of successful deal values.
- **Units sold** — total quantity sold in successful deals.
- **Successful deals** — count of completed transactions.
- **Failed negotiations** — count of negotiations that end without a successful deal.
- **Rejected offers** — count of offers recorded as rejected.
- **Expired inventory** — inventory that expires during the simulation.
- **Negotiation history** — round, turn, actor, action, price, quantity, reason, and inferred source label.

Simulation results can vary with configuration and AI responses. Use the values displayed by the current run rather than treating any single run as a guaranteed outcome.

## Troubleshooting

- **Ollama connection error:** Ensure Ollama is running and `OLLAMA_BASE_URL` points to the local service.
- **Model not found:** Run `ollama pull qwen2.5:3b` or pull the model named in `OLLAMA_MODEL`.
- **AI responses fall back:** Inspect the terminal/dashboard console output. Invalid model JSON, a timeout, connection failure, or schema validation failure can cause fallback behavior.
- **Import errors:** Ensure the virtual environment is activated and `requirements.txt` has been installed from the project root.
- **Dashboard does not show a result:** Click **Run simulation** after changing settings.

## Limitations

- A rule-based shop bids up to its limit without guessing how much its rival still needs.
- Customer demand is the same every day.
- AI answers vary between models, and a short run cannot show that AI improves results.
