/* TokenTally UI — wires the cost engine to the page.
   No framework, no build step: an ES module the browser loads directly. */
import { compute, compareModels, estimateTokens, SCENARIOS } from "./engine.js";
import {
  MODELS, byId, DEFAULT_MODEL_ID, DEFAULT_COMPARE_IDS, PROVIDERS,
  PRICING_UPDATED, PRICING_SOURCES, supportsCaching, supportsBatch,
} from "./pricing.js";

const $ = (id) => document.getElementById(id);
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// --------------------------------------------------------------- formatting
function fmtNum(n) {
  if (!isFinite(n) || n === 0) return "0";
  const a = Math.abs(n);
  if (a >= 100) return Math.round(n).toLocaleString("en-US");
  if (a >= 1) return n.toFixed(2);
  if (a >= 0.01) return n.toFixed(2);
  if (a >= 0.0001) return n.toFixed(4);
  return n.toPrecision(2);
}
const usd = (n) => "$" + fmtNum(n);
function fmtTokens(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + "k";
  return Math.round(n).toLocaleString("en-US");
}
const pct = (x) => Math.round(x * 100) + "%";

// --------------------------------------------------------------- field maps
const FIELDS = {
  simple: ["s_in", "s_out", "s_prefix", "s_hit", "s_vol"],
  chat: ["c_sys", "c_user", "c_asst", "c_turns", "c_vol"],
  agent: ["a_sys", "a_user", "a_asst", "a_turns", "a_vol"],
  rag: ["r_sys", "r_ret", "r_q", "r_a", "r_hit", "r_vol"],
  batch: ["b_tpl", "b_item", "b_out", "b_hit", "b_vol"],
};
const ESTIMATOR_TARGET = { simple: "s_in", chat: "c_user", agent: "a_user", rag: "r_ret", batch: "b_item" };

const num = (id) => Math.max(0, parseFloat($(id).value) || 0);
const scn = () => document.querySelector('input[name="scn"]:checked').value;

let compareSet = new Set(DEFAULT_COMPARE_IDS);

function readInputs() {
  const s = scn();
  const input = { scenario: s, caching: $("cacheToggle").checked, batch: $("batchToggle").checked };
  if (s === "simple") {
    input.volume = num("s_vol");
    input.simple = { inputTokens: num("s_in"), outputTokens: num("s_out"), cachedPrefixTokens: num("s_prefix"), cacheHitRate: num("s_hit") / 100 };
  } else if (s === "chat") {
    input.volume = num("c_vol");
    input.chat = { systemTokens: num("c_sys"), userTokens: num("c_user"), assistantTokens: num("c_asst"), turns: Math.round(num("c_turns")) };
  } else if (s === "agent") {
    input.volume = num("a_vol");
    input.agent = { systemTokens: num("a_sys"), userTokens: num("a_user"), assistantTokens: num("a_asst"), turns: Math.round(num("a_turns")) };
  } else if (s === "rag") {
    input.volume = num("r_vol");
    input.rag = { systemTokens: num("r_sys"), retrievedTokens: num("r_ret"), questionTokens: num("r_q"), answerTokens: num("r_a"), cacheHitRate: num("r_hit") / 100 };
  } else {
    input.volume = num("b_vol");
    input.batch = { templateTokens: num("b_tpl"), itemTokens: num("b_item"), outputTokens: num("b_out"), cacheHitRate: num("b_hit") / 100 };
  }
  return input;
}

// --------------------------------------------------------------- count-up
let shownMonthly = 0;
let raf = null;
function animateMonthly(to) {
  const from = shownMonthly;
  shownMonthly = to;
  if (raf) cancelAnimationFrame(raf);
  if (reduceMotion || document.hidden || from === to) {
    $("roMonthly").textContent = fmtNum(to);
    return;
  }
  const t0 = performance.now();
  const dur = 420;
  const tick = (now) => {
    const t = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - t, 3);
    $("roMonthly").textContent = fmtNum(from + (to - from) * e);
    raf = t < 1 ? requestAnimationFrame(tick) : null;
  };
  raf = requestAnimationFrame(tick);
}

// --------------------------------------------------------------- main render
function render() {
  const s = scn();
  const model = byId($("modelSel").value);

  // toggle field groups + form caching class
  document.querySelectorAll(".scn-fields").forEach((el) => { el.hidden = el.dataset.scn !== s; });
  $("calcForm").classList.toggle("caching", $("cacheToggle").checked);

  // caching / batch availability for this model + scenario
  const canCache = supportsCaching(model);
  const interactiveBatch = s !== "chat" && s !== "agent";
  const canBatch = supportsBatch(model) && interactiveBatch;
  setToggleState("cacheToggleWrap", "cacheToggle", canCache, "cacheHint",
    canCache ? "reuse a cached prefix at the read rate" : "this model has no prompt caching");
  setToggleState("batchToggleWrap", "batchToggle", canBatch, "batchHint",
    !interactiveBatch ? "batch is for offline jobs, not live chat/agent" :
      supportsBatch(model) ? "async, ~50% off where offered" : "this model has no batch discount");

  const input = readInputs();
  const res = compute(input, model);
  const unit = SCENARIOS[s].unit;
  const unitPlural = SCENARIOS[s].verb;

  renderReadout(res, model, unit, unitPlural);
  renderCompare(input, model, unit);
  renderGrowth(input, model, res, unit);
  renderLedger(res, unit);
  renderAdvice(input, model, res, unit);

  syncURL(input, model);
}

function setToggleState(wrapId, inputId, enabled, hintId, hint) {
  const wrap = $(wrapId), cb = $(inputId);
  wrap.classList.toggle("disabled", !enabled);
  cb.disabled = !enabled;
  if (!enabled) cb.checked = false;
  $(hintId).textContent = hint;
}

function renderReadout(res, model, unit, unitPlural) {
  $("roModel").textContent = model.name;
  $("roUnverified").hidden = model.verified;
  animateMonthly(res.monthly.usd);
  $("roPerUnit").textContent = usd(res.perUnit.usd);
  $("roPerUnitLabel").textContent = "per " + unit;
  $("roVolume").textContent = fmtTokens(res.volume);
  $("roVolumeUnit").textContent = unitPlural;
  $("roLK1").textContent = "per " + unit;
  $("roL1").textContent = usd(res.perUnit.usd);
  $("roDaily").textContent = usd(res.daily);
  $("roAnnual").textContent = usd(res.annual);

  // cost bar (per-unit composition)
  const p = res.perUnit.parts;
  const total = res.perUnit.usd || 1;
  setBar("roBar", [
    ["seg-input", p.input], ["seg-output", p.output],
    ["seg-read", p.cacheRead], ["seg-write", p.cacheWrite],
  ], total);
  const key = $("roBarKey");
  key.innerHTML = "";
  const labels = [["input", "c-input", p.input], ["output", "c-output", p.output],
    ["cache read", "c-read", p.cacheRead], ["cache write", "c-write", p.cacheWrite]];
  for (const [name, cls, v] of labels) {
    if (v <= 0) continue;
    const span = document.createElement("span");
    span.innerHTML = `<i style="background:var(--${cls})"></i>${name} ${usd(v)}`;
    key.appendChild(span);
  }
}

function setBar(id, segments, total) {
  const el = $(id);
  el.innerHTML = "";
  if (total <= 0) return;
  for (const [cls, value] of segments) {
    if (value <= 0) continue;
    const span = document.createElement("span");
    span.className = cls;
    span.style.width = (value / total) * 100 + "%";
    el.appendChild(span);
  }
}

// --------------------------------------------------------------- comparison
function renderCompare(input, mainModel, unit) {
  $("cmpUnit").textContent = unit;
  // ensure the active model is always in the comparison
  compareSet.add(mainModel.id);
  const models = MODELS.filter((m) => compareSet.has(m.id));
  const { rows, cheapest } = compareModels(input, models);
  const maxMonthly = rows.length ? Math.max(...rows.map((r) => r.monthlyUsd), 1e-9) : 1;

  const tbody = $("cmpRows");
  tbody.innerHTML = "";
  for (const row of rows) {
    const m = row.model;
    const tr = document.createElement("tr");
    if (row.isCheapest) tr.className = "best";
    const vs = row.isCheapest ? `<span class="best-pill">best</span>` : `<span class="vs">${row.vsCheapest}x</span>`;
    const w = (row.monthlyUsd / maxMonthly) * 100;
    tr.innerHTML =
      `<td><div class="cmp-model"><span class="nm">${m.name}${m.verified ? "" : ' <span class="unverified">?</span>'}` +
      `${m.id === mainModel.id ? ' <span class="best-pill" style="background:var(--text-3)">selected</span>' : ""}</span>` +
      `<span class="pv">${PROVIDERS[m.provider].name}</span></div></td>` +
      `<td class="num">${usd(row.perUnitUsd)}</td>` +
      `<td class="cmp-bar-cell"><div class="cmp-bar-track"><div class="cmp-bar-fill" style="width:${w}%"></div></div></td>` +
      `<td class="num">${usd(row.monthlyUsd)}</td>` +
      `<td class="num">${vs}</td>`;
    tr.addEventListener("click", () => { $("modelSel").value = m.id; render(); });
    tr.style.cursor = "pointer";
    tbody.appendChild(tr);
  }
  const dearest = rows[rows.length - 1];
  $("cmpNote").textContent = rows.length > 1 && cheapest
    ? `${cheapest.model.name} is the cheapest here at ${usd(cheapest.monthlyUsd)}/mo, ${usd(dearest.monthlyUsd - cheapest.monthlyUsd)}/mo less than ${dearest.model.name}. Click any row to price it as your main model.`
    : "Add models above to compare them on this exact workload.";
}

// --------------------------------------------------------------- growth curve
function renderGrowth(input, model, res, unit) {
  const section = $("growth");
  const isMulti = input.scenario === "chat" || input.scenario === "agent";
  section.hidden = !isMulti;
  if (!isMulti) return;

  $("curveUnit").textContent = unit;
  $("growthTitle").textContent = input.scenario === "agent" ? "The agent tax: context that compounds" : "Chat cost compounds with the thread";
  const off = compute({ ...input, caching: false }, model).curve;
  const on = compute({ ...input, caching: true }, model).curve;
  $("curveSvg").innerHTML = drawCurve(off, on, supportsCaching(model));

  const n = off.length;
  const real = off[n - 1].cumulativeUsd;
  const firstTurn = off[0].usd;
  const naive = firstTurn * n;
  const ratio = naive > 0 ? real / naive : 1;
  const cacheSave = supportsCaching(model) ? (real - on[n - 1].cumulativeUsd) / (real || 1) : 0;

  const insights = [
    { n: ratio.toFixed(1) + "x", t: `what a flat per-step estimate would predict for this ${unit} (${usd(naive)} guessed vs ${usd(real)} real)`, green: false },
    { n: pct(cacheSave), t: cacheSave > 0.01 ? `cut from each ${unit} by prompt caching` : "saved by caching (this model has none)", green: cacheSave > 0.01 },
    { n: usd(res.monthly.usd), t: `estimated monthly across ${fmtTokens(res.volume)} ${SCENARIOS[input.scenario].verb}`, green: false },
  ];
  $("insights").innerHTML = insights.map((i) =>
    `<div class="insight${i.green ? " green" : ""}"><div class="ins-n">${i.n}</div><div class="ins-t">${i.t}</div></div>`).join("");
}

function drawCurve(off, on, hasCache) {
  const W = 560, H = 210, padL = 50, padR = 16, padT = 14, padB = 30;
  const n = off.length;
  const maxY = Math.max(off[n - 1].cumulativeUsd, 1e-9);
  const X = (i) => padL + (n <= 1 ? 0 : (i / (n - 1)) * (W - padL - padR));
  const Y = (v) => padT + (1 - v / maxY) * (H - padT - padB);
  const pts = (arr) => arr.map((p, i) => `${X(i).toFixed(1)},${Y(p.cumulativeUsd).toFixed(1)}`).join(" ");

  const gridY = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const yy = padT + f * (H - padT - padB);
    const val = maxY * (1 - f);
    return `<line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" style="stroke:var(--border)" stroke-width="1"/>` +
      `<text x="${padL - 8}" y="${yy + 3}" text-anchor="end" style="fill:var(--text-3);font:11px var(--font-mono)">${usd(val)}</text>`;
  }).join("");

  // anchor the end labels inward so "turn N" never clips at the SVG edge
  const xLabels =
    `<text x="${padL}" y="${H - 10}" text-anchor="start" style="fill:var(--text-3);font:11px var(--font-mono)">turn 1</text>` +
    `<text x="${W - padR}" y="${H - 10}" text-anchor="end" style="fill:var(--text-3);font:11px var(--font-mono)">turn ${n}</text>`;

  const areaOn = `${X(0).toFixed(1)},${Y(0).toFixed(1)} ${pts(on)} ${X(n - 1).toFixed(1)},${Y(0).toFixed(1)}`;
  const lastOff = off[n - 1].cumulativeUsd, lastOn = on[n - 1].cumulativeUsd;

  return `<svg class="curve-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative cost per turn">
    ${gridY}${xLabels}
    ${hasCache ? `<polygon points="${areaOn}" style="fill:var(--accent-soft)"/>` : ""}
    <polyline points="${pts(off)}" style="fill:none;stroke:var(--c-input);stroke-width:2.5;stroke-linejoin:round"/>
    ${hasCache ? `<polyline points="${pts(on)}" style="fill:none;stroke:var(--accent);stroke-width:2.5;stroke-linejoin:round"/>` : ""}
    <circle cx="${X(n - 1).toFixed(1)}" cy="${Y(lastOff).toFixed(1)}" r="3.5" style="fill:var(--c-input)"/>
    ${hasCache ? `<circle cx="${X(n - 1).toFixed(1)}" cy="${Y(lastOn).toFixed(1)}" r="3.5" style="fill:var(--accent)"/>` : ""}
  </svg>`;
}

// --------------------------------------------------------------- ledger
function renderLedger(res, unit) {
  $("ledUnit").textContent = unit;
  const rows = (parts) => [
    ["Input", "c-input", parts.input],
    ["Output", "c-output", parts.output],
    ["Cache read", "c-read", parts.cacheRead],
    ["Cache write", "c-write", parts.cacheWrite],
  ];
  paintLedger($("ledPerUnit"), rows(res.perUnit.parts), res.perUnit.usd);
  paintLedger($("ledMonthly"), rows(res.monthly.parts), res.monthly.usd);
}

function paintLedger(container, rows, total) {
  container.innerHTML = "";
  for (const [label, cls, v] of rows) {
    if (v <= 0) continue;
    const row = document.createElement("div");
    row.className = "lrow";
    row.innerHTML = `<span class="lbl"><i style="background:var(--${cls})"></i>${label}</span><span class="amt">${usd(v)}</span>`;
    container.appendChild(row);
  }
  const t = document.createElement("div");
  t.className = "lrow total";
  t.innerHTML = `<span class="lbl">Total</span><span class="amt">${usd(total)}</span>`;
  container.appendChild(t);
}

// --------------------------------------------------------------- advice
function renderAdvice(input, model, res, unit) {
  const el = $("roAdvice");
  el.classList.remove("savings");
  if (!(res.volume > 0) || res.monthly.usd === 0) {
    el.textContent = "Enter a volume above to see the monthly estimate.";
    return;
  }
  const monthly = (over) => compute({ ...input, ...over }, model).monthly.usd;
  const baseline = monthly({ caching: false, batch: false });
  const saved = baseline - res.monthly.usd;

  // caching is actively hurting (write premium beats reuse on a low-reuse workload)
  if (input.caching && supportsCaching(model) && saved < -0.005 * baseline && Math.abs(saved) > 0.01) {
    el.innerHTML = `Caching is <b>adding</b> <span class="mono">${usd(-saved)}/mo</span> here: the write premium beats the reuse on this workload. Turn it off.`;
    return;
  }
  if (saved > 0.01 && (input.caching || input.batch)) {
    el.classList.add("savings");
    el.innerHTML = `Your toggles save <span class="mono">${usd(saved)}/mo</span> (${pct(saved / baseline)}) versus naive usage on <span class="mono">${model.name}</span>.`;
    return;
  }
  // suggest the biggest unused lever
  const levers = [];
  if (supportsCaching(model) && !input.caching) levers.push(["prompt caching", baseline - monthly({ caching: true, batch: input.batch })]);
  if (supportsBatch(model) && !input.batch && input.scenario !== "chat" && input.scenario !== "agent")
    levers.push(["the batch API", baseline - monthly({ caching: input.caching, batch: true })]);
  levers.sort((a, b) => b[1] - a[1]);
  if (levers.length && levers[0][1] > 0.01) {
    el.innerHTML = `Turn on <b>${levers[0][0]}</b> to cut about <span class="mono">${usd(levers[0][1])}/mo</span> (${pct(levers[0][1] / baseline)}) on this workload.`;
  } else {
    el.innerHTML = `No caching or batch discount applies here. The <a href="#compare">comparison table</a> shows cheaper models for this exact workload.`;
  }
}

// --------------------------------------------------------------- model select + chips
function populateModels() {
  const sel = $("modelSel");
  sel.innerHTML = "";
  for (const key of Object.keys(PROVIDERS)) {
    const group = MODELS.filter((m) => m.provider === key);
    if (!group.length) continue;
    const og = document.createElement("optgroup");
    og.label = PROVIDERS[key].name;
    for (const m of group) {
      const opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = `${m.name}  ·  $${m.inputPerM}/$${m.outputPerM}`;
      og.appendChild(opt);
    }
    sel.appendChild(og);
  }
  sel.value = DEFAULT_MODEL_ID;
}

function buildCompareChips() {
  const wrap = $("cmpControls");
  wrap.innerHTML = "";
  for (const m of MODELS) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "mchip";
    chip.setAttribute("aria-pressed", String(compareSet.has(m.id)));
    chip.innerHTML = `<span class="pdot"></span>${m.name}`;
    chip.addEventListener("click", () => {
      if (compareSet.has(m.id)) compareSet.delete(m.id);
      else compareSet.add(m.id);
      chip.setAttribute("aria-pressed", String(compareSet.has(m.id)));
      render();
    });
    wrap.appendChild(chip);
  }
}
function refreshChips() {
  $("cmpControls").querySelectorAll(".mchip").forEach((chip, i) => {
    chip.setAttribute("aria-pressed", String(compareSet.has(MODELS[i].id)));
  });
}

// --------------------------------------------------------------- URL state
function syncURL(input, model) {
  const p = new URLSearchParams();
  p.set("s", input.scenario);
  p.set("m", model.id);
  p.set("c", input.caching ? "1" : "0");
  p.set("b", input.batch ? "1" : "0");
  p.set("f", FIELDS[input.scenario].map((id) => $(id).value).join(","));
  const nonDefault = [...compareSet].sort().join(",") !== [...DEFAULT_COMPARE_IDS].sort().join(",");
  if (nonDefault) p.set("cmp", [...compareSet].join(","));
  history.replaceState(null, "", "?" + p.toString());
}

function applyURL() {
  const p = new URLSearchParams(location.search);
  if (![...p.keys()].length) return;
  const s = p.get("s");
  if (s && FIELDS[s]) {
    const radio = document.querySelector(`input[name="scn"][value="${s}"]`);
    if (radio) radio.checked = true;
    if (p.has("f")) {
      const vals = p.get("f").split(",");
      FIELDS[s].forEach((id, i) => { if (vals[i] !== undefined && vals[i] !== "") $(id).value = vals[i]; });
    }
  }
  if (p.has("m") && byId(p.get("m")).id === p.get("m")) $("modelSel").value = p.get("m");
  if (p.get("c") === "0") $("cacheToggle").checked = false;
  if (p.get("c") === "1") $("cacheToggle").checked = true;
  if (p.get("b") === "1") $("batchToggle").checked = true;
  if (p.has("cmp")) {
    const ids = p.get("cmp").split(",").filter((id) => byId(id).id === id);
    if (ids.length) compareSet = new Set(ids);
  }
}

// --------------------------------------------------------------- wiring
function wire() {
  $("calcForm").addEventListener("input", render);
  $("calcForm").addEventListener("change", render);

  $("estText").addEventListener("input", () => {
    $("estCount").textContent = estimateTokens($("estText").value).toLocaleString("en-US") + " tokens";
  });
  $("estApply").addEventListener("click", () => {
    const t = estimateTokens($("estText").value);
    if (t > 0) { $(ESTIMATOR_TARGET[scn()]).value = t; render(); }
  });

  $("shareBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      const b = $("shareBtn");
      b.classList.add("copied"); b.textContent = "Link copied";
      setTimeout(() => { b.classList.remove("copied"); b.textContent = "Copy share link"; }, 1700);
    } catch { /* clipboard blocked */ }
  });
  $("printBtn").addEventListener("click", () => window.print());

  $("themeToggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("tokentally-theme", next); } catch {}
  });
}

function initTheme() {
  let theme;
  try { theme = localStorage.getItem("tokentally-theme"); } catch {}
  if (!theme) theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = theme;
}

function initStatic() {
  $("stampDate").textContent = PRICING_UPDATED;
  $("srcDate").textContent = PRICING_UPDATED;
  $("srcLinks").innerHTML = "Sources: " + PRICING_SOURCES.map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener">${n}</a>`).join(", ") + ".";
}

// --------------------------------------------------------------- boot
initTheme();
populateModels();
applyURL();
buildCompareChips();
initStatic();
wire();
render();
