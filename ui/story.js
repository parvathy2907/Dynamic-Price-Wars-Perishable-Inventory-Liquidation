export default function (component) {
  const { data, parentElement } = component;
  const root = parentElement.querySelector(".story");
  if (root.dataset.run === data.id) return root._stop;
  if (root._stop) root._stop();
  root.dataset.run = data.id;

  // ---------- words and numbers ----------
  const SHOPS = ["premium_grocery", "budget_mart"];
  const COLOR = { premium_grocery: "#E5A50A", budget_mart: "#E8432D", seller: "#1F5FA8" };
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const rs = (n) => "₹" + Number(n).toLocaleString("en-IN", {
    minimumFractionDigits: Math.round(n * 100) % 100 ? 2 : 0, maximumFractionDigits: 2 });
  const money = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
  const packs = (n) => `${n.toLocaleString("en-IN")} ${n === 1 ? "pack" : "packs"}`;
  const product = esc(data.product);
  const plain = (t) => t.replace(/(the )?distributor reservation price/gi, "the seller's lowest price").replace(/(the )?distributor('s)?/gi, (_, the, own, i) => (i ? "the seller" : "The seller") + (own || ""))
    .replace(/(its |the )?reservation price/gi, (_, w) => (w || "the ") + "lowest price");
  const shopName = (id) => data.shops[id].name;

  // ---------- turn the run into a list of story steps ----------
  const steps = [];
  const both = (value) => ({ premium_grocery: value, budget_mart: value });
  const now = { day: 1, floor: data.days[0].floor, stock: data.stock, earned: 0, fresh: 1, end: false,
    shelf: both(0), bought: both(0), sold: both(0), paid: both(0),
    cash: { premium_grocery: data.shops.premium_grocery.money, budget_mart: data.shops.budget_mart.money } };
  const add = (tell, extra = {}) => steps.push({ ...structuredClone(now), tell, ...extra });
  const MISSED = {
    full: (s) => `${s} has no space left, so it doesn't bid today.`,
    enough: (s) => `${s} already has all it can sell in time, so it doesn't bid.`,
    sold_out: () => `The seller has nothing left to sell.`,
    too_old: (s, i) => `${s} only takes stock with at least ${i.freshness} days left, so it doesn't bid.`,
    no_money: (s) => `${s} has run out of money, so it can't bid.`,
    waits: (s) => `${s} chooses to wait for a lower price. (The AI chose this.)`,
    none: (s) => `${s} doesn't bid today.`,
  };
  const spoken = (l, k, lot) => {
    const each = l.price != null ? rs(l.price) : "";
    if (l.who === "seller") return l.action === "accept" ? "Sold!" : l.action === "counter" ? `${each} is my lowest.` : "No, thanks.";
    if (l.action === "accept") return "Deal!";
    if (l.action === "walk_away") return "Too much for me. I'm out.";
    return k === 0 ? `${each} each for ${packs(l.units)}?` : `I'll pay ${each}!`;
  };
  const best = (lot, k) => lot.lines.slice(0, k).filter((l) => l.who !== "seller" && l.price).at(-1);

  add(`The seller has ${packs(data.stock)} of ${product.toLowerCase()} and ${data.life} ${data.life === 1 ? "day" : "days"} to sell them. After that, whatever is left goes in the bin.`);
  data.days.forEach((d, i) => {
    now.day = d.day; now.floor = d.floor; now.fresh = 1 - i / Math.max(1, data.life);
    const lastDay = d.day === data.life && data.life > 1, open = now.stock > 0;
    add(i === 0 ? `Day 1. Everything is fresh, so the seller won't take less than ${rs(d.floor)} a pack.`
      : !open ? `Day ${d.day}. The seller has sold everything. The shops keep selling to their customers.`
      : `Day ${d.day}. ${lastDay ? "This is the last day!" : "The stock is a day older."} The seller drops the lowest price to ${rs(d.floor)}.`, { morning: true });
    if (open) SHOPS.forEach((id) => { const why = d.missed[id], prev = i && data.days[i - 1].missed[id];
      if (why && why !== prev) add(MISSED[why](shopName(id), data.shops[id]), { quiet: id }); });
    d.lots.forEach((lot, n) => {
      const seal = (tell, extra) => {
        const before = structuredClone(now), { shop, units, price } = lot.deal, value = units * price;
        now.stock -= units; now.earned += value; now.shelf[shop] += units; now.bought[shop] += units; now.paid[shop] += value; now.cash[shop] -= value;
        add(tell(shopName(shop), value), { ...extra, fly: shop, at: price, before, fresh_lot: extra.again });
      };
      const bidders = new Set(lot.lines.filter((l) => l.who !== "seller").map((l) => l.who));
      const prev = d.lots[n - 1];
      if (n && lot.deal && bidders.size === 1 && prev.deal?.shop === lot.deal.shop) {
        seal((name) => `${name} takes ${lot.deal.units} more at ${rs(lot.deal.price)} each.`, { bubble: { who: lot.deal.shop, text: `Another ${lot.deal.units}, please!`, deal: true }, again: true });
        return;
      }
      lot.lines.forEach((l, k) => {
        const name = l.who === "seller" ? "The seller" : shopName(l.who), mind = l.ai ? " (The AI chose this.)" : "", lead = best(lot, k);
        const bubble = { who: l.who, text: spoken(l, k, lot), deal: l.action === "accept" };
        if (l.action === "accept" && lot.deal) seal((shop, value) => {
          const extra = lot.deal.price - d.floor;
          return `Deal! ${shop} gets ${packs(lot.deal.units)} at ${rs(lot.deal.price)} each.` + (extra >= 1 ? ` The bidding pushed the price ${rs(+extra.toFixed(2))} above the lowest price!` : ` The seller earns ${money(value)}.`) + mind;
        }, { bubble });
        else if (l.action === "accept") add("They shook hands, but the deal broke a market rule, so nothing was sold.", { bubble });
        else if (l.action === "walk_away") add(lead && lead.who !== l.who ? `${name} won't go any higher, so ${shopName(lead.who)} wins the bidding.` : `No deal. The price is more than ${name} can pay.`, { bubble, sad: l.who });
        else if (l.who === "seller") add(l.action === "counter" ? `The best bid is still below the lowest price, so the seller asks for ${rs(l.price)}.${mind}` : `The seller turns the bid down.${mind}`, { bubble });
        else add(!lead ? `${name} opens with ${rs(l.price)}.${mind}` : k === 1 ? `${name} wants it too, and beats that with ${rs(l.price)}.${mind}` : `${name} hits back with ${rs(l.price)}!${mind}`, { bubble, bid: l.price, fresh_lot: k === 0 });
      });
    });
    const busy = SHOPS.filter((id) => d.customers[id].units);
    if (busy.length) {
      const before = structuredClone(now);
      busy.forEach((id) => { const { units, income } = d.customers[id]; now.shelf[id] -= units; now.sold[id] += units; now.cash[id] += income; });
      add(`Customers arrive. They buy ${busy.map((id) => `${packs(d.customers[id].units)} from ${shopName(id)}`).join(" and ")}.`, { customers: busy, before });
    }
  });
  now.fresh = data.wasted ? 0 : now.fresh; now.end = true; now.stock = 0; now.shelf = both(0);
  const shopWaste = data.wasted - data.expired;
  add(data.wasted ? `Time is up. ${packs(data.wasted)} went bad and had to be thrown away${shopWaste ? `, ${shopWaste} of them on the shops' shelves` : ""}. The seller earned ${money(now.earned)}.`
    : `Every single pack reached a customer. Nothing was wasted, and the seller earned ${money(now.earned)}.`, { bin: data.wasted });
  const final = steps.at(-1);

  // ---------- the page ----------
  const PER = [1, 2, 5, 10, 20, 50, 100, 200].find((n) => data.stock / n <= 60);
  const drawn = (n) => (n > 0 ? Math.max(1, Math.round(n / PER)) : 0);
  root.innerHTML = `
  <h1>Sell the ${product.toLowerCase()} before it spoils</h1>
  <p class="lead">A seller has ${packs(data.stock)} that go bad in ${data.life} ${data.life === 1 ? "day" : "days"}. The lowest price comes down every day. Two shops bid against each other for the packs, then sell them to their customers.</p>
  ${data.ai.asked ? `<p class="note">${data.ai.used ? `AI made ${data.ai.used} of the choices in this story. Fixed rules made the other ${data.ai.rules}.`
    : "You switched AI on, but it gave no usable answers, so fixed rules made every choice. Check that Ollama is running and that the model in your .env file is installed."}</p>` : ""}
  <section class="show" aria-label="The market story">
    <div class="hud"><div class="pips"><span>Day</span>${data.days.map((d) => `<button data-day="${d.day}" aria-label="Go to day ${d.day}">${d.day}</button>`).join("")}<button data-day="end">Result</button></div>
      <div class="earned">Seller has earned<span class="num" data-earned></span></div></div>
    <div class="stage" role="img" aria-label="A shelf of milk bottles hangs between two lifts. Height shows the price.">
      <div class="lab-floor" data-l="floor"><span>Seller's lowest price</span><b></b></div>
      ${SHOPS.map((id) => `<div class="lab-bid" data-l="${id}" style="--c:${COLOR[id]}"><b></b></div><div class="lab-name" data-l="${id}-name"><b>${shopName(id)}</b><span></span></div><div class="lab-limit ${id}" data-l="${id}-limit">Stops at ${rs(data.shops[id].limit)}</div>`).join("")}
      <div class="lab-tray" data-l="tray"></div>
      <div class="how"><h2>The higher the lift, the higher the bid.</h2><p>The milk hangs at the seller's lowest price and sinks every day as it ages. Two shops raise their lifts to win it. What nobody buys falls in the tray.</p><button data-act="play">Start day 1</button></div></div>
    <div class="tell"><p aria-live="polite"></p><div class="ctl"><button class="quiet" data-act="back">Back</button><button data-act="play"></button><button class="quiet" data-act="next">Next</button></div></div>
  </section>
  <p class="fine">Each bottle stands for ${packs(PER)}.</p>
  <section class="cast">
    <div style="--c:${COLOR.seller}"><h3>The seller</h3><p class="wants">Wants to sell everything before it spoils, without giving it away.</p>
      <div class="meter"><div><span>Packs still to sell</span><span data-t="stock"></span></div><i><b data-m="stock"></b></i></div></div>
    ${SHOPS.map((id) => `<div style="--c:${COLOR[id]}"><h3>${shopName(id)}</h3><p class="wants">${data.shops[id].about} Pays up to ${rs(data.shops[id].limit)} a pack and sells at ${rs(data.shops[id].customerPrice)}.</p>
      <div class="meter"><div><span>On its shelves</span><span data-t="${id}-room"></span></div><i><b data-m="${id}-room"></b></i></div>
      <dl><div><dt>Sold to customers</dt><dd data-t="${id}-sold"></dd></div><div><dt>Money it has now</dt><dd data-t="${id}-cash"></dd></div></dl></div>`).join("")}
  </section>
  <section class="block end"></section><section class="block chart"></section><section class="block what"></section><section class="block test"></section><section class="block log"></section>`;

  const $ = (q) => root.querySelector(q), $$ = (q) => [...root.querySelectorAll(q)];

  // ---------- showing one step ----------
  const scene = createScene(THREE, $(".stage"), { steps, shops: data.shops, ids: SHOPS, colors: COLOR, count: drawn,
    onLabel: (name, x, y) => { const l = $(`[data-l="${name}"]`); l.style.left = `${x}%`; l.style.top = `${y}%`; } });
  if (!scene) $(".stage").classList.add("flat");
  let at = 0, playing = false, timer = 0, started = false;

  const offer = {};
  const shelves = (s) => {
    $("[data-earned]").textContent = money(s.earned);
    const put = (key, text, share) => { $(`[data-t="${key}"]`).textContent = text; $(`[data-m="${key}"]`).style.width = `${100 * share}%`; };
    put("stock", `${s.stock.toLocaleString("en-IN")} of ${data.stock.toLocaleString("en-IN")}`, s.stock / data.stock);
    SHOPS.forEach((id) => { const i = data.shops[id];
      put(`${id}-room`, `${s.shelf[id]} of ${i.space} packs`, s.shelf[id] / i.space);
      $(`[data-t="${id}-sold"]`).textContent = packs(s.sold[id]); $(`[data-t="${id}-cash"]`).textContent = money(s.cash[id]); });
  };
  function show(i, animate) {
    clearTimeout(timer);
    at = i; const s = steps[i], go = animate && !still;
    shelves(s);
    scene?.show(i, go);
    $(".stage").classList.toggle("over", s.end); $(".stage").classList.toggle("empty", !s.stock);
    $(".lab-floor b").textContent = rs(s.floor);
    $(".lab-floor span").textContent = s.end ? "Closed" : !s.stock ? "Sold out" : "Seller's lowest price";
    if (i === 0 || s.morning || s.fresh_lot || !s.bubble) SHOPS.forEach((id) => { offer[id] = null; });
    for (let k = i; k >= 0 && (s.bubble || s.sad); k--) { // the bids still standing in this sale
      if (k === i) SHOPS.forEach((id) => { offer[id] = null; });
      const q = steps[k]; if (!q.bubble) break;
      if (q.sad) offer[q.sad] ??= "Out";
      if (q.fly) offer[q.fly] ??= rs(q.at);
      if (q.bid) offer[q.bubble.who] ??= rs(q.bid);
      if (q.fresh_lot) break;
    }
    SHOPS.forEach((id) => { const l = $(`[data-l="${id}"]`); l.firstChild.textContent = offer[id] || ""; l.hidden = !offer[id];
      l.classList.toggle("won", s.fly === id); l.classList.toggle("out", offer[id] === "Out");
      $(`[data-l="${id}-name"] span`).textContent = s.customers?.includes(id) ? `${s.before.shelf[id] - s.shelf[id]} sold to customers` : `${packs(s.shelf[id])} in store`; });
    $(".lab-tray").textContent = s.bin ? `${packs(s.bin)} wasted` : ""; $(".lab-tray").hidden = !s.bin;
    $(".tell p").textContent = s.tell.replace(/&#(\d+);/g, (_, c) => String.fromCharCode(c));
    $$(".pips button").forEach((p) => { const d = +p.dataset.day, on = s.end ? p.dataset.day === "end" : d === s.day && started;
      p.className = on ? "on" : d < s.day || (s.end && d) ? "past" : ""; });
    $(".how").hidden = started; $(".stage").classList.toggle("intro", !started);
    $('.ctl [data-act="play"]').textContent = playing ? "Pause" : i === steps.length - 1 ? "Play again" : "Play";
    $('[data-act="back"]').disabled = !i; $('[data-act="next"]').disabled = i === steps.length - 1;
    if (playing) { if (i < steps.length - 1) timer = setTimeout(() => show(i + 1, true), 900 + s.tell.length * 26 + (s.fly || s.customers ? 900 : 250)); else { playing = false; $('.ctl [data-act="play"]').textContent = "Play again"; } }
  }
  root.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    started = true;
    if (b.dataset.day) { playing = false; show(b.dataset.day === "end" ? steps.length - 1 : steps.findIndex((s) => s.morning && s.day === +b.dataset.day), true); }
    else if (b.dataset.act === "play") { playing = !playing; show(playing ? (at === steps.length - 1 ? 0 : at === 0 ? 0 : at) : at, false); }
    else if (b.dataset.act) { playing = false; show(at + (b.dataset.act === "next" ? 1 : -1), b.dataset.act === "next"); }
  };

  // ---------- the result ----------
  const share = (n) => `${100 * n / data.stock}%`;
  $(".end").innerHTML = `<h2>${data.wasted ? `The seller earned <em>${money(final.earned)}</em>, but ${packs(data.wasted)} went in the bin.` : `The seller earned <em>${money(final.earned)}</em> and nothing was wasted.`}</h2>
    <div class="split" role="img" aria-label="Share of packs by where they ended up">${SHOPS.map((id) => final.sold[id] ? `<div style="width:${share(final.sold[id])};background:${COLOR[id]}"></div>` : "").join("")}${data.wasted ? `<div class="bin" style="width:${share(data.wasted)}"></div>` : ""}</div>
    <div class="legend">${SHOPS.map((id) => { const gain = Math.round(final.cash[id] - data.shops[id].money);
      return `<div><span class="num">${packs(final.sold[id])}</span><h3><i style="background:${COLOR[id]}"></i>Sold by ${shopName(id)}</h3><p>${final.bought[id] ? `Paid ${rs(+(final.paid[id] / final.bought[id]).toFixed(2))} a pack on average and ${gain >= 0 ? `made ${money(gain)} profit` : `lost ${money(-gain)}`}.` : "It never bought anything."}</p></div>`; }).join("")}
    <div><span class="num">${packs(data.wasted)}</span><h3><i style="background:#A9B975"></i>Thrown away</h3><p>${data.wasted ? `That is ${Math.max(1, Math.round(100 * data.wasted / data.stock))} out of every 100 packs.` : "Every pack found a home."}</p></div></div>`;

  // ---------- the price picture ----------
  const buys = data.days.flatMap((d) => d.lots.filter((l) => l.deal).map((l) => ({ ...l.deal, day: d.day, floor: d.floor })));
  const war = [...buys].sort((a, b) => (b.price - b.floor) - (a.price - a.floor))[0];
  const fought = war && war.price - war.floor >= 1;
  const firstBuy = (id) => buys.find((b) => b.shop === id);
  const patient = SHOPS.find((id) => firstBuy(id)?.day > 1 && data.days[0].floor > data.shops[id].limit);
  const chart = $(".chart");
  chart.style.position = "relative";
  chart.innerHTML = `<h2>${fought ? "When the shops fight, the price goes up" : patient ? `Why did ${shopName(patient)} wait until day ${firstBuy(patient).day}?` : "How the price fell"}</h2>
    <p class="lead">${fought ? `On day ${war.day} both shops wanted the stock, so ${shopName(war.shop)} had to pay ${rs(war.price)} instead of the seller's lowest price of ${rs(war.floor)}.${patient ? ` ${shopName(patient)} waited until day ${firstBuy(patient).day}, because it never pays more than ${rs(data.shops[patient].limit)}.` : ""}` : patient ? `It never pays more than ${rs(data.shops[patient].limit)}. The steps show the seller's lowest price coming down each day. Once a step reaches the shop's line, it can buy.` : "The steps show the seller's lowest price each day. A shop can buy only when that step is at or under the most it will pay."}</p>
    <div class="plot"></div><div class="key">
    <span><svg viewBox="0 0 26 16"><rect width="26" height="16" rx="3" fill="#DCE8F5"/><rect width="26" height="4" fill="#1F5FA8"/></svg>Seller's lowest price</span>
    ${SHOPS.map((id) => `<span><svg viewBox="0 0 26 16"><circle cx="13" cy="8" r="7" fill="${COLOR[id]}"/></svg>${shopName(id)} bought</span>`).join("")}
    <span><svg viewBox="0 0 26 16"><circle cx="13" cy="8" r="5.500" fill="#fff" stroke="#5A6676" stroke-width="2.500"/></svg>First bid</span></div><div class="tip" hidden></div>`;
  function draw() {
    const box = $(".plot"), W = box.clientWidth; if (!W) return;
    const H = 400, n = data.days.length, L = 4, R = 4, cw = (W - L - R) / n, few = cw > 92;
    const vals = data.days.flatMap((d) => [d.floor, ...d.lots.flatMap((t) => t.lines.filter((l) => l.price).map((l) => l.price))]).concat(SHOPS.map((id) => data.shops[id].limit));
    const hi = Math.max(...vals), lo = Math.min(...vals), pad = (hi - lo || hi) * 0.13;
    const y = (v) => 24 + (H - 70) * (hi + pad * 0.6 - v) / (hi - lo + pad * 1.9 || 1);
    let out = "";
    data.days.forEach((d, i) => { const x = L + i * cw, g = n > 12 ? 1 : 4;
      out += `<rect x="${x}" y="${y(d.floor)}" width="${cw - g}" height="${H - 34 - y(d.floor)}" fill="#DCE8F5"/><rect x="${x}" y="${y(d.floor)}" width="${cw - g}" height="6" fill="#1F5FA8"/>`;
      if (few) out += `<text class="num" x="${x + 12}" y="${y(d.floor) + 30}">${rs(d.floor)}</text>`;
      if (few || i % Math.ceil(46 / cw) === 0) out += `<text class="sm" x="${x + cw / 2}" y="${H - 10}" text-anchor="middle">${few ? "Day " : ""}${d.day}</text>`; });
    SHOPS.forEach((id) => { const v = data.shops[id].limit; out += `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="${COLOR[id]}" stroke-width="3" stroke-dasharray="3 7" stroke-linecap="round"/>
      <text x="${W - 4}" y="${y(v) - 8}" text-anchor="end">Most ${shopName(id)} pays: ${rs(v)}</text>`; });
    data.days.forEach((d, i) => SHOPS.forEach((id, k) => {
      const x = L + i * cw + cw * (k ? 0.64 : 0.34), c = COLOR[id], open = d.lots.flatMap((t) => t.lines).find((l) => l.who === id && l.price != null);
      if (!open) return;
      const mine = d.lots.filter((t) => t.deal?.shop === id).map((t) => t.deal), units = mine.reduce((n, t) => n + t.units, 0);
      const top = mine.length ? mine[0].price : Math.max(...d.lots[0].lines.filter((l) => l.who === id && l.action === "offer").map((l) => l.price));
      if (y(open.price) - y(top) > 4) out += `<line x1="${x}" x2="${x}" y1="${y(open.price)}" y2="${y(top)}" stroke="${c}" stroke-width="3"/>`;
      out += `<circle cx="${x}" cy="${y(open.price)}" r="${few ? 7 : 4}" fill="#fff" stroke="${c}" stroke-width="3" data-tip="Day ${d.day}: ${shopName(id)} first bid ${rs(open.price)}${mine.length ? "" : ` and stopped at ${rs(top)}`}"/>`;
      if (mine.length) out += `<circle cx="${x}" cy="${y(top)}" r="${few ? 11 : 6}" fill="${c}" stroke="#fff" stroke-width="2.500" data-tip="Day ${d.day}: ${shopName(id)} bought ${packs(units)} at ${rs(top)}"/>`
        + (few ? `<text x="${x + 16}" y="${y(top) + (k ? 24 : -10)}">${cw > 165 ? packs(units) : units}</text>` : "");
    }));
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Seller's lowest price each day with offers and deals">${out}</svg>`;
  }
  chart.onpointermove = (e) => { const tip = $(".tip"), c = e.target.closest?.("[data-tip]"); tip.hidden = !c; if (!c) return;
    const a = c.getBoundingClientRect(), b = chart.getBoundingClientRect(); tip.textContent = c.dataset.tip;
    tip.style.left = `${Math.min(b.width - 135, Math.max(135, a.x - b.x + a.width / 2))}px`; tip.style.top = `${a.y - b.y - 8}px`; };
  chart.onpointerleave = () => { $(".tip").hidden = true; };
  const watch = new ResizeObserver(draw); watch.observe($(".plot"));

  // ---------- what if ----------
  const [base, ...ifs] = data.whatIfs;
  const top = [...ifs].sort((a, b) => a.wasted - b.wasted || b.earned - a.earned)[0];
  $(".what").innerHTML = `<h2>${data.wasted ? "How could less be wasted?" : "What would change the result?"}</h2>
    <p class="lead">We replayed the same market four more times, with one change each time.</p>
    <div class="ifs">${ifs.map((w) => { const diff = Math.round(w.earned - base.earned);
      return `<div class="${w === top && w.wasted < base.wasted ? "best" : ""}"><h3>What if ${w.title}</h3>
      <p>${w.wasted ? `<b>${packs(w.wasted)}</b> wasted, ${w.wasted === base.wasted ? "the same as before" : `instead of ${base.wasted.toLocaleString("en-IN")}`}.` : "<b>Nothing</b> wasted."}
      The seller earns ${money(w.earned)}${diff ? `, ${money(Math.abs(diff))} ${diff > 0 ? "more" : "less"}` : ", the same as before"}.</p></div>`; }).join("")}</div>
    ${data.ai.asked ? '<p class="fine">These replays use fixed rules, not AI, so compare them with each other.</p>' : ""}`;

  // ---------- the experiment ----------
  const lab = data.comparison;
  if (lab) {
    const most = Math.max(...lab.strategies.map((x) => x.earned)), bad = Math.max(...lab.strategies.map((x) => x.waste_percent), 1);
    const LABEL = { "Rules, shops take turns": ["Shops take turns", "Fixed rules"], "Rules, shops compete": ["Shops compete", "Fixed rules"], "AI, shops compete": ["Shops compete", "AI decides"] };
    $(".test").innerHTML = `<h2>${lab.model ? "Does AI bargain better?" : "Is one story enough? We tried " + lab.markets}</h2>
      <p class="lead">Each way of trading played the same ${lab.markets} made-up markets, with different stock, prices and shops. ${esc(lab.finding)}</p>
      <div class="lab"><div class="head"><span></span><span>Seller earns, average</span><span>Packs wasted</span></div>${lab.strategies.map((x) => { const [a, b] = LABEL[x.name] || [x.name, ""];
        return `<div><p><b>${esc(a)}</b><br>${esc(b)}</p><p><i style="width:${70 * x.earned / most}%;background:${COLOR.seller}"></i>${money(x.earned)}</p><p><i style="width:${70 * x.waste_percent / bad}%;background:#8FA05A"></i>${x.waste_percent}%</p></div>`; }).join("")}</div>
      <p class="fine">${lab.model ? `AI model: ${esc(lab.model)}. ${Math.round(100 * lab.ai_share)}% of its answers could be used.` : "AI has not been tested yet. With Ollama running, use: python -m experiments.compare --ai"}</p>`;
  } else $(".test").remove();

  // ---------- every conversation ----------
  $(".log").innerHTML = `<h2>Every conversation, word for word</h2><p class="lead">Open a day to see who bid what, and why.</p>` + data.days.map((d) => {
    const n = d.lots.reduce((sum, t) => sum + (t.deal ? t.deal.units : 0), 0), quiet = Object.entries(d.missed).filter(([, why]) => why !== "sold_out");
    return `<details><summary>Day ${d.day}<span>lowest price ${rs(d.floor)}, ${n ? `${packs(n)} sold to shops` : "nothing sold to shops"}</span></summary><div class="two">${d.lots.map((lot, i) => `<div><h3>${d.lots.length > 1 ? `Sale ${i + 1}: ` : ""}${lot.deal ? `${packs(lot.deal.units)} to ${shopName(lot.deal.shop)} at ${rs(lot.deal.price)}` : "no deal"}</h3>
      ${lot.lines.map((l, k) => `<div class="say${l.who === "seller" ? " seller" : ""}" style="--c:${COLOR[l.who]}"><b>${l.who === "seller" ? "Seller" : shopName(l.who)}:</b> ${spoken(l, k, lot)}${k ? `<small>${esc(plain(l.why))}</small>` : ""}</div>`).join("")}</div>`).join("")}
      ${quiet.map(([id, why]) => `<p>${MISSED[why](shopName(id), data.shops[id])}</p>`).join("")}${!d.lots.length && !quiet.length ? "<p>The seller had nothing left to sell.</p>" : ""}</div></details>`; }).join("");

  root._stop = () => { clearTimeout(timer); watch.disconnect(); scene?.dispose(); delete root.dataset.run; };
  show(0, false);
  return root._stop;
}
