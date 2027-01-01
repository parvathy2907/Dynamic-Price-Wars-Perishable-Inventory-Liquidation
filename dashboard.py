"""
Streamlit dashboard for the price-wars simulation.

Run with:

    streamlit run dashboard.py
"""

from uuid import uuid4

import streamlit as st

from ui.data import event_rows, run_simulation
from ui.views import STORY, story_data

st.set_page_config(page_title="Dynamic Price Wars", page_icon="🥛", layout="wide")
st.html(
    "<style>.block-container{max-width:1240px;padding-top:4.5rem;"
    "padding-bottom:4rem}</style>"
)

DEFAULTS = {
    "product_name": "Fresh Milk",
    "initial_inventory": 500,
    "shelf_life_days": 5,
    "initial_reservation_price": 100.0,
    "minimum_reservation_price": 60.0,
    "premium_capacity": 150,
    "premium_max_price": 105.0,
    "premium_budget": 15000.0,
    "budget_capacity": 250,
    "budget_max_price": 90.0,
    "budget_budget": 18000.0,
    "premium_customers": 50,
    "budget_customers": 70,
}

SITUATIONS = {
    "A normal week": {},
    "Far too much milk": {"initial_inventory": 1200},
    "It spoils in 2 days": {"shelf_life_days": 2},
    "A fiercer price war": {
        "initial_reservation_price": 80.0, "minimum_reservation_price": 48.0,
    },
    "Twice as many customers": {"premium_customers": 100, "budget_customers": 140},
    "Just enough milk": {"initial_inventory": 300},
}

for name, value in DEFAULTS.items():
    st.session_state.setdefault(name, value)


def use_situation() -> None:
    st.session_state.update({**DEFAULTS, **SITUATIONS[st.session_state["situation"]]})
    st.session_state.pop("run", None)


with st.sidebar:
    st.subheader("Try a situation")
    st.radio(
        "Situation", list(SITUATIONS), key="situation",
        on_change=use_situation, label_visibility="collapsed",
    )
    with st.expander("Change the details"), st.form("settings", border=False):
        st.text_input("What is being sold", key="product_name")
        st.number_input("How many packs", 1, 10000, step=50, key="initial_inventory")
        st.number_input("Days until it spoils", 1, 30, key="shelf_life_days")
        st.number_input("Lowest price on day 1 (₹)", 1.0, 100000.0, step=5.0,
                        key="initial_reservation_price")
        st.number_input("Lowest price once it spoils (₹)", 1.0, 100000.0, step=5.0,
                        key="minimum_reservation_price",
                        help="The price comes down in equal steps towards this.")
        for shop, key in (("Premium Grocery", "premium"), ("Budget Mart", "budget")):
            st.markdown(f"**{shop}**")
            st.number_input("Space for packs", 1, 10000, step=10, key=f"{key}_capacity")
            st.number_input("Most it pays per pack (₹)", 1.0, 100000.0, step=5.0,
                            key=f"{key}_max_price")
            st.number_input("Money to spend (₹)", 0.0, 100000000.0, step=1000.0,
                            key=f"{key}_budget")
            st.number_input("Packs its customers buy a day", 0, 10000, step=10,
                            key=f"{key}_customers")
        st.toggle("Let AI do the talking", key="ai_enabled",
                  help="Needs Ollama running on this computer. Otherwise fixed rules decide.")
        run_clicked = st.form_submit_button("Run simulation", type="primary", width="stretch")

if run_clicked or "run" not in st.session_state:
    settings = {name: st.session_state[name] for name in DEFAULTS}
    settings["product_name"] = settings["product_name"].strip() or "Stock"
    settings["ai_enabled"] = st.session_state["ai_enabled"]
    if settings["minimum_reservation_price"] > settings["initial_reservation_price"]:
        st.error(
            "The lowest price once it spoils is higher than on day 1. "
            "Lower it in the sidebar, then run again."
        )
        st.stop()
    with st.spinner("The shops are bargaining"):
        run = run_simulation(settings)
        st.session_state["story"] = story_data(run, uuid4().hex)
        st.session_state["run"] = run

run = st.session_state["run"]
STORY(data=st.session_state["story"], key="story_view")

with st.expander("For developers: raw simulation data"):
    st.dataframe(event_rows(run), width="stretch", hide_index=True)
    st.json(run["status"], expanded=False)
    st.code(run["console"], language=None)
