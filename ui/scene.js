// The 3D game board. Height is price: the shelf of bottles hangs at the
// seller's lowest price, and each shop's lift rises to the price it bids.
function createScene(THREE, stage, { steps, shops, ids, colors, count, onLabel }) {
  const canvas = document.createElement("canvas");
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); } catch { return null; }
  stage.prepend(canvas);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  // ---------- where every bottle is at every step ----------
  const total = count(steps[0].stock);
  const frames = [];
  let spot = Array(total).fill("shelf");
  const lift = {};
  steps.forEach((s) => {
    spot = spot.map((w) => (w.startsWith("lift:") ? w.slice(5) : w));
    const take = (from, to, left) => {
      const have = spot.flatMap((w, i) => (w === from ? [i] : []));
      have.slice(left).forEach((i) => { spot[i] = to; });
    };
    if (s.fresh_lot || s.morning || s.customers || s.bin || !s.bubble) ids.forEach((id) => { lift[id] = null; });
    if (s.bid) lift[s.bubble.who] = s.bid;
    if (s.sad) lift[s.sad] = null;
    if (s.fly) {
      lift[s.fly] = s.at;
      const before = spot.filter((w) => w === "shelf").length, after = count(s.stock);
      take("shelf", `lift:${s.fly}`, Math.min(after, before - 1));
    }
    if (s.customers) s.customers.forEach((id) => take(id, "sold", count(s.shelf[id])));
    if (s.end) spot = spot.map((w) => (w === "sold" ? w : "bin"));
    frames.push({ spot: [...spot], lift: { ...lift }, floor: s.floor, fresh: s.fresh, end: s.end });
  });

  // ---------- price to height ----------
  const prices = [...steps.map((s) => s.floor), ...steps.filter((s) => s.bid).map((s) => s.bid), ...ids.map((id) => shops[id].limit)];
  const low = Math.min(...prices), high = Math.max(...prices);
  const Y = (p) => 1.5 + (4.4 * (p - low)) / (high - low || 1);
  const REST = 0.16, LX = 4.75, side = (id) => (ids.indexOf(id) ? 1 : -1);

  // ---------- the room ----------
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  const camera = new THREE.PerspectiveCamera(26, 2, 1, 90);
  const mat = (color, roughness = 0.6, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const add = (geometry, material, x, y, z, parent = scene, shadow = true) => {
    const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m; };
  const box = (w, h, d, r = 0.05) => new THREE.RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1));

  const room = mat("#1F5FA8", 0.82), trim = mat("#1F5FA8", 0.55);
  add(new THREE.PlaneGeometry(80, 40), room, 0, 12, -3.4, scene, false);
  const ground = add(new THREE.PlaneGeometry(80, 40), room, 0, 0, 10, scene, false); ground.rotation.x = -Math.PI / 2;
  // Price lines on the wall
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((n) => (high - low) / n <= 6) || 5000;
  const lines = [];
  for (let p = Math.ceil(low / step) * step; p <= high + 0.01; p += step) {
    add(new THREE.BoxGeometry(80, 0.025, 0.02), trim, 0, Y(p), -3.38, scene, false);
    const mark = document.createElement("div"); mark.className = "lab-line"; mark.textContent = "₹" + p.toLocaleString("en-IN"); stage.append(mark); lines.push([p, mark]);
  }

  const key = new THREE.DirectionalLight("#fff4e2", 2.9); key.position.set(-6, 13, 11); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 5; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03;
  Object.assign(key.shadow.camera, { left: -11, right: 11, top: 10, bottom: -8, near: 1, far: 40 });
  scene.add(key, new THREE.HemisphereLight("#ffffff", "#30405f", 0.7));

  // The hanging shelf
  const steel = mat("#DDE4EA", 0.28, 0.75);
  const shelf = new THREE.Group(); scene.add(shelf);
  add(box(5.5, 0.2, 3.1, 0.08), mat("#F4F6F8", 0.35, 0.1), 0, -0.1, 0, shelf);
  [[-2.6, -1.4], [2.6, -1.4], [-2.6, 1.4], [2.6, 1.4]].forEach(([x, z]) => {
    add(new THREE.CylinderGeometry(0.022, 0.022, 14, 8), steel, x, 7, z, shelf, false); });
  // The waste tray under it
  const tray = mat("#8E9BA8", 0.5, 0.5);
  add(box(5.5, 0.08, 2.9, 0.03), tray, 0, 0.04, 0);
  [[0, 1.42, 5.5, 0.06], [0, -1.42, 5.5, 0.06], [-2.72, 0, 0.06, 2.9], [2.72, 0, 0.06, 2.9]].forEach(([x, z, w, d]) => { const h = z > 0 ? 0.16 : 0.42; add(box(w, h, d, 0.02), tray, x, h / 2, z); });

  // The two lifts and their store areas
  const lifts = {};
  ids.forEach((id) => {
    const paint = mat(colors[id], 0.38, 0.05), x = side(id) * LX, g = new THREE.Group();
    g.position.set(x, REST, 0); scene.add(g);
    add(box(2.5, 0.22, 2.3, 0.07), paint, 0, -0.05, 0, g);
    add(box(0.9, 0.7, 0.24, 0.05), paint, 0, 0.2, -1.32, g);
    [-0.38, 0.38].forEach((dx) => add(box(0.15, 7.4, 0.15, 0.02), steel, x + dx, 3.7, -1.55));
    add(box(1.3, 0.13, 0.5, 0.03), paint, x, Y(shops[id].limit) + 0.62, -1.5); // the stop: the most it will pay
    add(box(2.9, 0.07, 2.5, 0.03), paint, x, 0.035, 2.75, scene, false);
    lifts[id] = g;
  });

  // ---------- the bottles ----------
  const profile = (r, h) => [[0, 0], [r * 0.92, 0], [r, 0.03], [r, h * 0.56], [r * 0.93, h * 0.66], [r * 0.56, h * 0.82], [r * 0.52, h * 0.95], [r * 0.6, h * 0.96], [r * 0.6, h], [0, h]].map(([x, y]) => new THREE.Vector2(x, y));
  const R = 0.2, H = 0.86;
  const milkMat = mat("#ffffff", 0.32), capMat = mat("#D9E0E6", 0.25, 0.85);
  const glassMat = new THREE.MeshPhysicalMaterial({ color: "#ffffff", transparent: true, opacity: 0.2, roughness: 0.04, clearcoat: 1, depthWrite: false });
  const batch = (geometry, material, shadow) => { const m = new THREE.InstancedMesh(geometry, material, total); m.castShadow = shadow; m.receiveShadow = shadow; m.frustumCulled = false; scene.add(m); return m; };
  const milk = batch(new THREE.LatheGeometry(profile(R * 0.93, H * 0.93), 28), milkMat, true);
  const glass = batch(new THREE.LatheGeometry(profile(R, H), 28), glassMat, false);
  const caps = batch(new THREE.CylinderGeometry(R * 0.66, R * 0.66, 0.08, 24), capMat, true);

  const grid = (k, cols, rows, gap) => { const layer = Math.floor(k / (cols * rows)), n = k % (cols * rows);
    return [((n % cols) - (cols - 1) / 2) * gap, layer * (H + 0.02), ((rows - 1) / 2 - Math.floor(n / cols)) * gap]; };
  const place = (where, k, out) => {
    if (where === "shelf") { const [x, y, z] = grid(k, 11, 6, 0.48); return out.set(x, shelf.position.y + y, z); }
    if (where.startsWith("lift:")) { const id = where.slice(5), [x, y, z] = grid(k, 5, 4, 0.47); return out.set(lifts[id].position.x + x, lifts[id].position.y + 0.06 + y, z); }
    if (where === "bin") return out.set(-1.8 + (k % 4) * 1.2, 0.28 + Math.floor(k / 20) * 0.38, 1.05 - (Math.floor(k / 4) % 5) * 0.5);
    if (where === "sold") return out.set((k % 7) - 3, -3, 12);
    const [x, y, z] = grid(k, 5, 5, 0.48); return out.set(side(where) * LX + x, 0.07 + y, 2.75 + z);
  };
  const slots = (spots) => { const seen = {}; return spots.map((w) => (seen[w] = (seen[w] ?? -1) + 1)); };

  // ---------- movement ----------
  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  const glide = (from, to, a, b, now) => { const t = Math.min(1, Math.max(0, (now - a) / (b - a || 1))); return from + (to - from) * ease(t); };
  const ROOMS = [[0, "#5A1F46"], [0.3, "#7A2E5C"], [0.6, "#4A4A9C"], [1, "#1F6DB5"]].map(([t, c]) => [t, new THREE.Color(c)]);
  const roomAt = (t) => { const i = Math.max(1, ROOMS.findIndex((r) => r[0] >= t)); return ROOMS[i - 1][1].clone().lerp(ROOMS[i][1], (t - ROOMS[i - 1][0]) / (ROOMS[i][0] - ROOMS[i - 1][0])); };
  const sour = new THREE.Color("#A9A63A"), creamy = new THREE.Color("#ffffff");
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), P2 = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3();
  let bottles = frames[0].spot.map((w, i) => ({ from: null, where: w, slot: slots(frames[0].spot)[i] }));
  let moves = null, raf = 0, clock = 0, freshNow = 1;

  const heights = (f) => ({ shelf: Y(f.floor), ...Object.fromEntries(ids.map((id) => [id, f.lift[id] == null ? REST : Y(f.lift[id])])) });
  function draw(t) {
    if (moves) {
      const { a, from, to } = moves;
      shelf.position.y = glide(from.shelf, to.shelf, a, a + 900, t);
      ids.forEach((id) => { lifts[id].position.y = glide(from[id], to[id], a, a + 700, t); });
      freshNow = glide(from.fresh, to.fresh, a, a + 1100, t);
    }
    const color = roomAt(freshNow); room.color.copy(color); trim.color.copy(color).lerp(creamy, 0.28);
    renderer.setClearColor(color);
    const milkColor = creamy.clone().lerp(sour, Math.min(1, Math.max(0, 1 - freshNow * 1.45)) ** 1.4);
    bottles.forEach((b, i) => {
      let k = 1, tip = b.where === "bin" ? 1 : 0;
      place(b.where, b.slot, P);
      if (b.from) {
        const u = (t - b.start) / b.time;
        if (u < 1) {
          k = ease(Math.max(0, u)); place(b.from, b.was, P2);
          const x = P2.x + (P.x - P2.x) * k, z = P2.z + (P.z - P2.z) * k, arc = b.where === "bin" ? 0 : b.where === "sold" || b.from.startsWith("lift:") ? 0.5 : 1.1;
          P.set(x, P2.y + (P.y - P2.y) * (b.where === "bin" ? Math.max(0, u) ** 2 : k) + Math.sin(k * Math.PI) * arc, z); tip *= k;
        } else b.from = null;
      }
      const gone = b.where === "sold" && !b.from;
      E.set(0, b.where === "bin" ? 0 : i * 1.7, tip * (Math.PI / 2) * (i % 2 ? 1 : -1)); Q.setFromEuler(E);
      if (tip) P.x -= tip * (i % 2 ? -0.43 : 0.43);
      M.compose(P, Q, S.setScalar(gone ? 0.0001 : 1));
      milk.setMatrixAt(i, M); glass.setMatrixAt(i, M);
      UP.set(0, H, 0).applyQuaternion(Q).add(P); M.compose(UP, Q, S); caps.setMatrixAt(i, M);
      milk.setColorAt(i, b.where === "shelf" || b.where === "bin" ? milkColor : creamy);
    });
    [milk, glass, caps].forEach((m) => { m.instanceMatrix.needsUpdate = true; }); milk.instanceColor.needsUpdate = true;
    renderer.render(scene, camera);
    labels();
  }
  function tick(t) {
    clock = t; draw(t);
    raf = moves && t < moves.end ? requestAnimationFrame(tick) : 0;
  }

  // ---------- labels that follow the 3D objects ----------
  const spotOnScreen = (x, y, z) => { P.set(x, y, z).project(camera); return [(P.x + 1) * 50, (1 - P.y) * 50]; };
  function labels() {
    onLabel("floor", ...spotOnScreen(0, shelf.position.y - 0.12, 1.6));
    ids.forEach((id) => {
      onLabel(id, ...spotOnScreen(side(id) * LX, lifts[id].position.y + 1.2, 0));
      onLabel(`${id}-name`, ...spotOnScreen(side(id) * LX, 0, 4.1));
      onLabel(`${id}-limit`, ...spotOnScreen(side(id) * (LX + 1.85), Y(shops[id].limit) + 0.62, -1.4));
    });
    lines.forEach(([p, mark]) => { mark.style.top = `${spotOnScreen(0, Y(p), -3.38)[1]}%`; });
    onLabel("tray", ...spotOnScreen(0, 0, 1.6));
  }
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const need = Math.max((camera.aspect < 1.3 ? 15.4 : 13.8) / camera.aspect, 9.5), dist = need / (2 * Math.tan((13 * Math.PI) / 180)) + 2;
    camera.position.set(0, 3.4 + dist * 0.17, dist); camera.lookAt(0, 3.02, 0); camera.updateProjectionMatrix();
    draw(clock);
  }
  const watch = new ResizeObserver(resize); watch.observe(stage);

  return {
    show(i, animate) {
      const f = frames[i], next = slots(f.spot), t = performance.now(), to = { ...heights(f), fresh: f.fresh };
      const from = animate ? { shelf: shelf.position.y, ...Object.fromEntries(ids.map((id) => [id, lifts[id].position.y])), fresh: freshNow } : to;
      let n = 0;
      bottles = bottles.map((b, k) => { const moved = b.where !== f.spot[k];
        return { where: f.spot[k], slot: next[k], from: animate && moved ? b.where : null, was: b.slot, start: t + (f.spot[k].startsWith("lift:") ? 350 : 60) + (moved ? n++ * 32 : 0), time: 720 }; });
      moves = { a: animate ? t : t - 5000, from, to, end: animate ? t + 1500 + n * 32 : t };
      cancelAnimationFrame(raf); tick(t);
    },
    dispose() { cancelAnimationFrame(raf); watch.disconnect(); renderer.dispose(); pm.dispose(); renderer.forceContextLoss(); canvas.remove(); lines.forEach(([, mark]) => mark.remove()); },
  };
}
