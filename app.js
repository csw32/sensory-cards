// My cards: the sensory check-in pack as a phone and iPad app.
// Everything stays on this device (localStorage). The only thing that ever leaves it is a message the person
// chooses to send to a grown-up, through ntfy. No accounts, no analytics, no other servers.
"use strict";

const SERVER = "https://ntfy.sh";   // to self-host later, change this and connect-src in index.html
const STORE = "cards.v1";
const SEND_GAP_MS = 30000;          // one message every 30 seconds at most
const DID_DELAY_MS = 3 * 60000;     // ask "Did it help?" from 3 minutes later
const HOLD_MS = 3000;               // press and hold to open the grown-ups' area
const REPLIES = ["Seen", "Coming", "In 10 minutes"];   // the only replies a child's screen will show
const app = document.getElementById("app");
let D = null;                       // data.json
let S = load();                     // settings and local state for this device
let listener = null;                // reply stream from a grown-up
let audio = null;                   // quiet sounds

// ---------- storage ----------
function load() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; }
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) { /* private mode: works until closed */ }
}
function log(what, labels, how) {
  if (!S.history) return;
  S.log = (S.log || []).concat([{t: Date.now(), what, labels, how}]).slice(-300);
  save();
}

// ---------- small helpers ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "c") el.style.setProperty("--c", v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false)
    el.append(kid instanceof Node ? kid : document.createTextNode(kid));
  return el;
}
function screen(...kids) {
  stopListening();
  stopSound();
  app.replaceChildren(h("div", {class: "fade"}, ...kids));
  window.scrollTo(0, 0);
  const t = app.querySelector("h1");
  if (t) { t.setAttribute("tabindex", "-1"); t.focus({preventScroll: true}); }
}
const mode = () => S.mode;
const P = () => D.profiles[S.mode];
const kid = () => S.mode === "younger" || S.mode === "older";
const paired = () => kid() && !!S.code;
const icon = (name, alt = "") => name ? h("img", {class: "pic", src: `icons/${name}.png`, alt, width: 256, height: 256}) : null;
// {younger}/{older} stand for the children's names, which only exist on the devices
function fill(text) {
  return (text || "").replace(/(^|[.!?]\s+)?\{(younger|older)\}/g, (m, start) => {
    const n = S.other || "your brother or sister";
    return (start || "") + (start !== undefined ? n[0].toUpperCase() + n.slice(1) : n);
  });
}
function generic(text) {
  return (text || "").replace(/(^|[.!?]\s+)?\{(younger|older)\}/g, (m, start) => (start || "") + (start !== undefined ? "Your brother or sister" : "your brother or sister"));
}
function speak(text) {
  if (!S.speak || !("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-GB"; u.rate = 0.9;
  const v = speechSynthesis.getVoices().find(x => x.lang === "en-GB");
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}
function homeButton() {
  return h("button", {class: "btn", onclick: home}, "‹ Home");
}
function header(title, sub, extra) {
  return [h("div", {class: "bar"}, homeButton(), h("span", {class: "grow"}), extra || null),
          h("h1", {}, title), sub ? h("p", {class: "sub"}, sub) : null];
}
function tile(c, opts = {}) {
  const pressed = opts.selected ? "true" : (opts.selectable ? "false" : null);
  return h("button", {class: "tile" + (opts.cls ? " " + opts.cls : ""), c: c.colour, "aria-pressed": pressed,
                      onclick: opts.onclick, "aria-label": fill(c.label) + (c.category ? ", " + c.category : "")},
           opts.tag && c.category ? h("span", {class: "tag"}, c.category) : null,
           icon(c.icon), h("span", {class: "lab"}, fill(c.label)), h("span", {class: "tick", "aria-hidden": "true"}, "✓"),
           opts.star ? h("span", {class: "star", "aria-hidden": "true"}, "★") : null);
}

// ---------- start ----------
async function start() {
  try {
    D = await (await fetch("data.json")).json();
  } catch (e) {
    app.replaceChildren(h("p", {}, "Couldn't load the cards. Check the internet connection once, then they work offline."));
    return;
  }
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js");
  if (!S.mode) return setup(true);
  if (!S.introDone && kid()) return intro(0);
  home();
}

// ---------- home ----------
function home() {
  document.body.className = S.mode;
  const kidMode = kid();
  const items = [];
  if (S.mode === "adult") {
    items.push(["How’s my body?", "body-ok", () => deck("body")],
               ["What might help?", "quiet-place", () => deck("help")],
               ["Messages from children", "grown-up-helps", messages],
               ["Now and next", "whats-next", nownext],
               ["Body map", "point-card", bodymap],
               ["Quiet sounds", "music", sounds],
               [P().intro_title, "look-cards", () => intro(0)]);
  } else {
    items.push([P().titles.body, "body-ok", () => deck("body")],
               [P().titles.help, "quiet-place", () => deck("help")]);
    if (paired()) items.push(["Tell a grown-up", "grown-up-helps", tell]);
    items.push(["Now and next", "whats-next", nownext],
               [D.battery.title, "low-battery", battery]);
    if (S.mode === "older" || S.bodymap) items.push(["Body map", "point-card", bodymap]);
    if (S.sounds) items.push(["Quiet sounds", "music", sounds]);
    items.push([P().intro_title, "look-cards", () => intro(0)]);
  }
  const did = didPanel();
  screen(h("h1", {}, S.mode === "adult" ? "Grown-ups’ cards" : "My cards"),
         did,
         h("div", {class: "home"}, items.map(([label, ic, fn]) =>
           h("button", {class: "big", onclick: () => { speak(label); fn(); }}, h("img", {src: `icons/${ic}.png`, alt: ""}), label))),
         h("div", {class: "foot"}, h("span", {}, kidMode ? D.footer : ""), grownUpsButton()));
}

function grownUpsButton() {
  if (!kid()) return h("button", {class: "hold", onclick: grownups}, h("span", {}, "Settings"));
  // press and hold: hard to open by accident, easy for an adult who knows
  let timer = null;
  const bar = h("div", {class: "fill"});
  const b = h("button", {class: "hold", "aria-label": "Grown-ups: press and hold for 3 seconds"}, bar, h("span", {}, "Grown-ups: press and hold"));
  const stop = () => { clearTimeout(timer); bar.style.transition = "none"; bar.style.width = "0"; };
  b.addEventListener("pointerdown", e => {
    e.preventDefault();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      bar.style.transition = `width ${HOLD_MS}ms linear`; requestAnimationFrame(() => { bar.style.width = "100%"; });
    }
    timer = setTimeout(() => { stop(); pin(grownups); }, HOLD_MS);
  });
  ["pointerup", "pointerleave", "pointercancel"].forEach(ev => b.addEventListener(ev, stop));
  b.addEventListener("contextmenu", e => e.preventDefault());
  b.addEventListener("keydown", e => { if (e.key === "Enter" && e.repeat) { stop(); pin(grownups); } });
  return b;
}

// ---------- decks: pick cards, then show or send ----------
function deckCards(which) {
  const p = P();
  const src = (S.mode === "younger" && !S.fullDeck && p.starter) ? p.starter : p.full;
  const own = ((S.own || {})[which] || []).map(label => ({label, category: "My own", colour: "#BBBBBB", own: true}));
  return src[which].filter(c => !c.blank && c.category !== "My choice").concat(own);
}

function deck(which, preset) {
  const cards = deckCards(which);
  const sel = new Set(preset || []);
  const five = S.mode === "older" && which === "help" ? (S.five || []) : [];
  let editing = false;
  const title = which === "body" ? P().titles.body : P().titles.help;
  const sub = S.mode === "adult" ? "" : (which === "body" ? D.checkin_subtitle : D.help_subtitle);

  function toggle(label) {
    if (editing) {
      const f = new Set(S.five || []);
      f.has(label) ? f.delete(label) : (f.size < 5 && f.add(label));
      S.five = [...f]; save(); return draw();
    }
    sel.has(label) ? sel.delete(label) : sel.add(label);
    if (sel.has(label)) speak(fill(label));
    draw();
  }
  function draw() {
    const groups = [];
    const pinned = cards.filter(c => five.includes(c.label));
    if (pinned.length && !editing) groups.push(["My five", "#0072B2", pinned]);
    for (const c of cards) {
      let g = groups.find(x => x[0] === c.category && x[0] !== "My five");
      if (!g) { g = [c.category, c.colour, []]; groups.push(g); }
      g[2].push(c);
    }
    const choices = h("div", {class: "row"}, D.choices.map(c =>
      h("button", {class: "chip", "aria-pressed": sel.has(c.label) ? "true" : "false",
                   onclick: () => S.mode === "younger" && !editing ? show([c.label], which) : toggle(c.label)},
        h("img", {src: `icons/${c.icon}.png`, alt: ""}), c.label)));
    const body = [header(title, sub, null), choices];
    if (S.mode === "younger") {
      // few cards: one grid, with the category named on each card instead of a heading per group
      body.push(h("div", {class: "grid", style: null}, cards.map(c => tile(c, {selectable: true, selected: sel.has(c.label),
                                                                              onclick: () => toggle(c.label), tag: true}))));
      groups.length = 0;
    }
    for (const [name, colour, list] of groups) {
      body.push(h("div", {class: "cat", c: colour}, name));
      body.push(h("div", {class: "grid"}, list.map(c => tile(c, {selectable: true, selected: editing ? (S.five || []).includes(c.label) : sel.has(c.label),
                                                                  onclick: () => toggle(c.label), star: !editing && five.includes(c.label) && name !== "My five"}))));
    }
    if (S.mode !== "younger") body.push(ownCardAdder(which, draw, cards));
    if (S.mode === "older" && which === "help")
      body.push(h("p", {}, h("button", {class: "btn", onclick: () => { editing = !editing; draw(); }},
                              editing ? "Finished choosing" : "Choose my five")),
                editing ? h("p", {class: "sub"}, "Tap up to five cards you’d actually use. They go at the top.") : null);
    if (sel.size && !editing) body.push(actionBar([...sel], which));
    app.replaceChildren(h("div", {}, ...body));
  }
  stopListening();
  window.scrollTo(0, 0);
  draw();
}

function ownCardAdder(which, redraw, cards) {
  const input = h("input", {type: "text", maxlength: 40, "aria-label": "My own card", placeholder: "My own card"});
  const add = () => {
    const v = input.value.trim();
    if (!v) return;
    S.own = S.own || {}; S.own[which] = (S.own[which] || []).concat([v]); save();
    cards.push({label: v, category: "My own", colour: "#BBBBBB", own: true});
    redraw();
  };
  return h("div", {class: "panel form"}, h("label", {}, "Add my own card"),
           h("div", {class: "row"}, input, h("button", {class: "btn", onclick: add}, "Add")),
           h("p", {class: "hint"}, "It stays on this device only. Remove it in Settings."));
}

function actionBar(labels, what) {
  return h("div", {class: "actions"},
           h("button", {class: "btn primary", onclick: () => show(labels, what)}, "Show"),
           paired() ? h("button", {class: "btn", onclick: () => confirmSend(labels, what)}, "Send") : null);
}

function confirmSend(labels, what) {
  // one more tap, so nothing goes by accident (or by someone else's finger)
  const nearby = h("p", {class: "sub"}, "Need help now? Go to a grown-up nearby.");
  screen(...header("Send to my grown-up?", null),
         h("div", {class: "show" + (labels.length > 1 ? " many" : "")}, labels.map(l => {
           const c = findCard(l);
           return h("div", {class: "tile", c: c.colour}, icon(c.icon), h("span", {class: "lab"}, fill(c.label)));
         })),
         h("div", {class: "actions"}, h("button", {class: "btn primary", onclick: e => { e.target.disabled = true; send(labels, what); }}, "Send"),
           h("button", {class: "btn", onclick: home}, "Cancel")), nearby);
  speak("Send to my grown-up?");
}

function findCard(label) {
  const all = [D.choices, D.nownext.cards, ...["body", "help"].map(w => deckCards(w))].flat();
  return all.find(c => c.label === label) || {label, colour: "#BBBBBB"};
}

function show(labels, what) {
  log(what, labels, "show");
  if (what === "help" && labels.some(l => !D.choices.some(c => c.label === l))) setDid(labels);
  const many = labels.length > 1;
  screen(h("div", {class: "bar"}, h("button", {class: "btn primary", onclick: finished}, "Done"), h("span", {class: "grow"})),
         h("h1", {class: "sr"}, labels.join(", ")),
         h("div", {class: "show" + (many ? " many" : "")}, labels.map(l => {
           const c = findCard(l);
           return h("div", {class: "tile", c: c.colour}, icon(c.icon), h("span", {class: "lab"}, fill(c.label)));
         })));
  speak(labels.map(fill).join(". "));
}

function finished() {
  if (S.mode === "adult") return home();
  screen(h("div", {class: "done"}, h("h1", {}, "Done."), h("p", {}, "You can put me down now."),
           h("button", {class: "btn", onclick: home}, "Home")));
}

// ---------- "Did it help?" (asked quietly next time, never as a notification) ----------
function setDid(labels) {
  const want = S.mode === "older" ? S.askDid !== false : !!S.askDid;
  if (!want) return;
  S.did = {labels: labels.filter(l => !D.choices.some(c => c.label === l)), t: Date.now()};
  save();
}
function didPanel() {
  if (!S.did || Date.now() - S.did.t < DID_DELAY_MS || Date.now() - S.did.t > 12 * 3600000) return null;
  const answer = label => { log("did", S.did.labels.concat([label]), "answer"); S.did = null; save(); home(); };
  const syms = {up: "↑", same: "→", down: "↓", question: "?"};
  return h("div", {class: "panel"}, h("p", {}, `${D.did_it_help.title} `, h("b", {}, S.did.labels.map(fill).join(", "))),
           h("div", {class: "row"}, D.did_it_help.options.map(o =>
             h("button", {class: "opt", onclick: () => answer(o.label)}, `${syms[o.symbol] || ""} ${o.label}`)),
             h("button", {class: "opt", onclick: () => { S.did = null; save(); home(); }}, "Skip")));
}

// ---------- messaging a grown-up (ntfy) ----------
const topic = code => "sc" + code.toLowerCase().replace(/[^a-z0-9]/g, "");
function newCode() {
  const a = "abcdefghjkmnpqrstuvwxyz23456789";   // no 0/o, 1/l/i: easy to read aloud and type
  const r = crypto.getRandomValues(new Uint8Array(20));
  const s = [...r].map(x => a[x % a.length]).join("");
  return s.match(/.{4}/g).join("-");
}

async function send(labels, what) {
  const wait = SEND_GAP_MS - (Date.now() - (S.lastSend || 0));
  if (wait > 0) {
    return screen(...header("Just sent", null),
                  h("div", {class: "status"}, "You sent one a moment ago. Wait a little, or go and find a grown-up."));
  }
  const t = topic(S.code);
  const titles = {body: "How my body feels", help: "What might help", battery: "My battery", bodymap: "Body map",
                  tell: "Message", nownext: "Now and next"};
  const msg = {
    topic: t,
    // no names and no typed words leave the device: the grown-up knows whose device it is from the code
    title: titles[what] || "Cards",
    message: labels.map(l => ownLabels().has(l) ? "My own card" : generic(l)).join(", "),
    priority: 3,
    actions: REPLIES.map(r => ({action: "http", label: r, url: `${SERVER}/${t}-r`,
                                                             method: "POST", body: r, clear: true})),
  };
  const status = h("div", {class: "status"}, "Sending…");
  const reply = h("div", {});
  screen(...header("Tell a grown-up", null), status, reply,
         h("button", {class: "btn", onclick: home}, "Home"));
  const since = Math.floor(Date.now() / 1000);
  try {
    // text/plain body keeps this a simple request (no CORS preflight); ntfy reads it as JSON
    const r = await fetch(SERVER, {method: "POST", body: JSON.stringify(msg), cache: "no-store"});
    if (!r.ok) throw new Error(r.status);
    S.lastSend = Date.now(); save();
    log(what, labels, "send");
    if (what === "help") setDid(labels);
    status.textContent = "Sent. They may not have seen it yet.";
    reply.append(h("p", {class: "sub"}, "If nobody answers soon, go and find a grown-up."));
    speak("Sent.");
    listen(t + "-r", since, text => {
      reply.replaceChildren(h("div", {class: "status"}, "A grown-up says: " + text));
      speak("A grown-up says: " + text);
    });
  } catch (e) {
    status.className = "status fail";
    status.textContent = "Not sent. Go and find a grown-up.";
    speak("Not sent. Go and find a grown-up.");
  }
}

function listen(t, since, onMessage) {
  stopListening();
  try {
    listener = new EventSource(`${SERVER}/${t}/sse?since=${since}`);
    listener.addEventListener("message", e => {
      try { const m = JSON.parse(e.data); if (m.event === "message" && REPLIES.includes(m.message)) onMessage(m.message); } catch (x) { /* ignore */ }
    });
    setTimeout(stopListening, 30 * 60000);
  } catch (e) { listener = null; }
}
function stopListening() { if (listener) { listener.close(); listener = null; } }

function ownLabels() { return new Set(Object.values(S.own || {}).flat()); }

function tell() {
  const opts = [{label: "Please come", icon: "grown-up-helps", colour: "#56B4E9"},
                {label: "I need help", icon: "help-me", colour: "#E69F00"},
                {label: "I’m OK", icon: "body-ok", colour: "#009E73"}];
  screen(...header("Tell a grown-up", "Pick one. It goes to a grown-up’s phone."),
         h("div", {class: "grid"}, opts.map(o => tile(o, {onclick: () => { speak(o.label); confirmSend([o.label], "tell"); }}))),
         h("p", {}, h("button", {class: "btn", onclick: () => deck("body")}, "Or pick cards")),
         h("p", {class: "sub"}, "If it’s urgent, go and find a grown-up or use a phone."));
}

function messages() {
  // grown-up's phone: pair children's devices, reply by hand
  const list = S.kids || [];
  const add = () => { S.kids = list.concat([{label: "", code: newCode()}]); save(); messages(); };
  screen(...header("Messages from children", "Each child’s device gets its own code. Nothing else is shared."),
         h("div", {class: "panel warn"}, h("p", {}, h("b", {}, "Not for emergencies. "),
           "Messages can be delayed or lost, and the app can’t tell a child if your phone is off. Children should still find a grown-up or use a phone when it matters.")),
         list.map((k, i) => {
           const t = topic(k.code);
           const lab = h("input", {type: "text", value: k.label, maxlength: 30, placeholder: "Who is this? (stays on this phone)",
                                   "aria-label": "Who is this?", onchange: e => { k.label = e.target.value; save(); }});
           const out = h("span", {class: "sub"});
           const reply = async r => {
             try { const res = await fetch(`${SERVER}/${t}-r`, {method: "POST", body: r, cache: "no-store"}); out.textContent = res.ok ? `Sent: ${r}` : "Not sent"; }
             catch (e) { out.textContent = "Not sent: no connection"; }
           };
           return h("div", {class: "panel form"}, h("label", {}, `Child device ${i + 1}`), lab,
             h("p", {}, "Code for their device: ", h("span", {class: "code"}, k.code)),
             h("div", {class: "row"},
               h("button", {class: "btn", onclick: () => navigator.clipboard && navigator.clipboard.writeText(k.code)}, "Copy code"),
               h("a", {class: "btn", href: `ntfy://ntfy.sh/${t}`}, "Get messages in the ntfy app")),
             h("p", {class: "hint"}, `If that button doesn’t work: in the ntfy app, tap +, and subscribe to the topic ${t}`),
             h("p", {}, "Reply by hand: "), h("div", {class: "row"}, REPLIES.map(r =>
               h("button", {class: "opt", onclick: () => reply(r)}, r)), out),
             h("p", {}, h("button", {class: "opt", onclick: () => { list.splice(i, 1); S.kids = list; save(); messages(); }}, "Remove this device")));
         }),
         h("p", {}, h("button", {class: "btn primary", onclick: add}, "Add a child’s device")));
}

// ---------- now and next ----------
function nownext() {
  const N = D.nownext;
  S.nn = S.nn || {now: null, next: null, done: [], end: null, mins: 0};
  const st = S.nn;
  const minutes = S.mode === "younger" ? [["Short", 5], ["Medium", 10], ["Long", 20]] : [["5 min", 5], ["10 min", 10], ["15 min", 15], ["20 min", 20]];
  let timer = null;
  function pick(slot) {
    screen(...header(`Pick: ${slot === "now" ? N.slots[0] : N.slots[1]}`, null),
           h("div", {class: "grid"}, N.cards.map(c => tile(c, {onclick: () => { st[slot] = c.label; if (slot === "now") st.end = null; save(); draw(); }}))),
           S.mode !== "younger" ? ownNN(slot) : null);
  }
  function ownNN(slot) {
    const input = h("input", {type: "text", maxlength: 30, "aria-label": "My own card", placeholder: "Something else"});
    return h("div", {class: "panel form"}, h("label", {}, "Or type one"),
             h("div", {class: "row"}, input, h("button", {class: "btn", onclick: () => { if (input.value.trim()) { st[slot] = input.value.trim(); save(); draw(); } }}, "Use this")));
  }
  function slotBox(slot, name) {
    const label = st[slot];
    const content = label ? tile(findCard(label), {onclick: () => pick(slot)})
                          : h("button", {class: "empty", onclick: () => pick(slot)}, "Tap to choose");
    return h("div", {class: "slot"}, h("h2", {}, name), content);
  }
  function draw() {
    clearInterval(timer);
    const nowBox = slotBox("now", N.slots[0]);
    if (st.now) {
      if (st.end) {
        const bar = h("div", {});
        nowBox.append(h("div", {class: "timebar", role: "img", "aria-label": "Time left"}, bar));
        const tick = () => {
          const left = Math.max(0, st.end - Date.now()), frac = left / (st.mins * 60000);
          bar.style.width = `${frac * 100}%`;
          if (!left) clearInterval(timer);
        };
        tick(); timer = setInterval(tick, 1000);
      } else {
        nowBox.append(h("div", {class: "row"}, h("span", {}, "Time:"), minutes.map(([lab, m]) =>
          h("button", {class: "opt", onclick: () => { st.mins = m; st.end = Date.now() + m * 60000; save(); draw(); }}, lab))));
      }
      nowBox.append(h("button", {class: "btn primary", onclick: () => {
        st.done = [st.now].concat(st.done).slice(0, 4); st.now = st.next; st.next = null; st.end = null; save(); draw();
      }}, `Finished → ${N.slots[1]}`));
    }
    app.replaceChildren(h("div", {}, ...header(N.title, N.subtitle,
                                              h("button", {class: "btn", onclick: () => { S.nn = null; save(); nownext(); }}, "Clear")),
      h("div", {class: "slots"}, nowBox, slotBox("next", N.slots[1])),
      st.done.length ? h("div", {}, h("h2", {}, N.slots[2]), h("div", {class: "finished"}, st.done.map(l => h("span", {class: "chip"}, fill(l))))) : null));
  }
  stopListening();
  draw();
}

// ---------- battery ----------
function battery() {
  const B = D.battery;
  let sel = null;
  function draw() {
    const opts = B.levels.map((lab, i) => h("button", {class: "batt", "aria-pressed": sel === lab ? "true" : "false",
                                                       onclick: () => { sel = lab; speak(lab); draw(); }},
      h("div", {class: "cell", "aria-hidden": "true"}, [0, 1, 2].map(j => h("div", {class: "lvl" + (j <= i ? "" : " off")}))), lab));
    opts.push(h("button", {class: "batt", "aria-pressed": sel === B.not_sure.label ? "true" : "false",
                           onclick: () => { sel = B.not_sure.label; speak(sel); draw(); }},
                h("img", {src: `icons/${B.not_sure.icon}.png`, alt: ""}), B.not_sure.label));
    app.replaceChildren(h("div", {}, ...header(B.title, B.subtitle),
      h("div", {class: "batteries"}, opts),
      h("p", {}, h("button", {class: "btn", onclick: () => deck("help")}, B.pocket)),
      sel ? actionBar([`${B.title}: ${sel}`], "battery") : null));
  }
  stopListening();
  draw();
}

// ---------- body map ----------
const SHAPES = [["head", "c", 0, 91, 8.5], ["neck", "r", -3.5, 78, 7, 6, 1], ["chest", "r", -15, 64, 30, 17, 6],
                ["tummy", "r", -15, 47, 30, 18, 6], ["shoulders", "r", -24, 68, 48, 13, 6],
                ["arm", "r", -24, 44, 8, 35, 4], ["arm", "r", 16, 44, 8, 35, 4], ["hand", "c", -20, 41, 4.6], ["hand", "c", 20, 41, 4.6],
                ["leg", "r", -14, 6, 12.5, 46, 5], ["leg", "r", 1.5, 6, 12.5, 46, 5], ["foot", "r", -16, 1, 14.5, 7, 3.5], ["foot", "r", 1.5, 1, 14.5, 7, 3.5]];
const BACK_NAMES = {chest: "upper back", tummy: "lower back"};
const NS = "http://www.w3.org/2000/svg";
function svg(tag, attrs) { const el = document.createElementNS(NS, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); return el; }
function figure(view, marks, onTap) {
  // viewBox in figure units, y flipped (the print version measures up from the feet)
  const s = svg("svg", {viewBox: "-30 -2 60 104", role: "img", "aria-label": `Body, ${view}`});
  const shape = (sh, cls) => sh[1] === "c" ? svg("circle", {cx: sh[2], cy: 100 - sh[3], r: sh[4], class: cls})
                                          : svg("rect", {x: sh[2], y: 100 - sh[3] - sh[5], width: sh[4], height: sh[5], rx: sh[6], class: cls});
  const ink = getComputedStyle(document.body).getPropertyValue("--ink").trim() || "#222";
  const g1 = svg("g", {fill: ink, stroke: ink, "stroke-width": 1.6}), g2 = svg("g", {fill: "#fff"});
  SHAPES.forEach(sh => { g1.append(shape(sh)); g2.append(shape(sh)); });
  s.append(g1, g2);
  if (view === "front") s.append(svg("circle", {cx: 0, cy: 42, r: 0.7, fill: "#999"}));
  else s.append(svg("line", {x1: 0, y1: 21, x2: 0, y2: 50, stroke: "#999", "stroke-width": 0.4, "stroke-dasharray": "1.4 1.4"}));
  for (const m of marks.filter(m => m.view === view)) {
    s.append(svg("circle", {cx: m.x, cy: m.y, r: 3.2, fill: m.colour, stroke: "#222", "stroke-width": 0.8}));
  }
  s.addEventListener("click", e => {
    const pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(s.getScreenCTM().inverse());
    const yy = 100 - p.y;
    const hit = SHAPES.find(sh => sh[1] === "c" ? Math.hypot(p.x - sh[2], yy - sh[3]) <= sh[4]
                                               : p.x >= sh[2] && p.x <= sh[2] + sh[4] && yy >= sh[3] && yy <= sh[3] + sh[5]);
    if (hit) onTap({x: p.x, y: p.y, view, part: view === "back" ? (BACK_NAMES[hit[0]] || hit[0]) : hit[0]});
  });
  return s;
}
function bodymap() {
  const page = D.bodymap[S.mode === "younger" ? 0 : 1];
  const marks = [];
  let word = null;
  const words = page.words.filter(w => w.label);
  function draw() {
    const chips = words.map(w => h("button", {class: "chip", "aria-pressed": word === w ? "true" : "false",
                                              onclick: () => { word = word === w ? null : w; speak(w.label); draw(); }},
                                   h("span", {class: "dot", c: w.colour}), w.label));
    const tap = m => { marks.push(Object.assign(m, {word: word ? word.label : "", colour: word ? word.colour : "#999999"})); draw(); };
    const summary = marks.map(m => m.word ? `${m.word}: ${m.part}` : m.part);
    app.replaceChildren(h("div", {}, ...header(page.title, page.subtitle,
                                              marks.length ? h("button", {class: "btn", onclick: () => { marks.length = 0; draw(); }}, "Clear") : null),
      h("div", {class: "bodymap"},
        h("div", {class: "figs"}, figure("front", marks, tap), figure("back", marks, tap),
          h("div", {class: "lbl"}, page.front), h("div", {class: "lbl"}, page.back)),
        h("div", {}, h("div", {class: "words", role: "group", "aria-label": "Words"}, chips),
          marks.length ? h("ul", {class: "marks"}, summary.map(s => h("li", {}, s))) : null)),
      marks.length ? actionBar(summary, "bodymap") : null));
  }
  stopListening();
  draw();
}

// ---------- quiet sounds (made on the device: no audio files, nothing streamed) ----------
function sounds() {
  const kinds = [["Low rumble", "brown"], ["Rain", "rain"], ["Soft hum", "hum"]];
  let kind = S.soundKind || "brown", mins = S.soundMins || 20, vol = S.soundVol ?? 0.5;
  function draw(note) {
    app.replaceChildren(h("div", {}, ...header("Quiet sounds", "A steady, quiet sound. It fades in and stops by itself."),
      h("div", {class: "opts", role: "group", "aria-label": "Sound"}, kinds.map(([lab, k]) =>
        h("button", {class: "opt", "aria-pressed": kind === k ? "true" : "false", onclick: () => { kind = k; S.soundKind = k; save(); if (audio) play(); draw(); }}, lab))),
      h("h2", {}, "Stop after"),
      h("div", {class: "opts"}, [10, 20, 30].map(m =>
        h("button", {class: "opt", "aria-pressed": mins === m ? "true" : "false", onclick: () => { mins = m; S.soundMins = m; save(); if (audio) play(); draw(); }}, `${m} minutes`))),
      h("h2", {}, "Volume"),
      h("input", {class: "range", type: "range", min: 0.1, max: 1, step: 0.1, value: vol, "aria-label": "Volume",
                  oninput: e => { vol = +e.target.value; S.soundVol = vol; save(); if (audio) audio.out.gain.setTargetAtTime(vol * 0.25, audio.ctx.currentTime, 0.3); }}),
      h("p", {}, audio ? h("button", {class: "btn primary", onclick: () => { stopSound(); draw(); }}, "Stop")
                       : h("button", {class: "btn primary", onclick: () => { play(); draw(); }}, "Play")),
      h("p", {class: "sub"}, note || "The screen can go dark; the sound carries on until it stops.")));
  }
  function play() {
    stopSound(true);
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const out = ctx.createGain(); out.gain.value = 0; out.connect(ctx.destination);
    const len = ctx.sampleRate * 8, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === "brown") { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w * 0.5;
    }
    const nodes = [];
    if (kind === "hum") {
      [110, 165].forEach((f, i) => { const o = ctx.createOscillator(); o.frequency.value = f; const g = ctx.createGain(); g.gain.value = i ? 0.15 : 0.3; o.connect(g).connect(out); o.start(); nodes.push(o); });
    } else {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = kind === "rain" ? 2500 : 600;
      src.connect(f).connect(out); src.start(); nodes.push(src);
    }
    const now = ctx.currentTime, level = vol * 0.25;   // capped: the loudest setting is still quiet
    out.gain.setValueAtTime(0, now); out.gain.linearRampToValueAtTime(level, now + 5);
    const stopAt = setTimeout(() => { const here = !!app.querySelector(".range"); stopSound(); if (here) draw("Finished."); }, mins * 60000);
    audio = {ctx, out, nodes, stopAt};
  }
  stopListening();
  draw();
}
function stopSound(now) {
  if (!audio) return;
  const a = audio; audio = null;
  clearTimeout(a.stopAt);
  const t = a.ctx.currentTime;
  a.out.gain.cancelScheduledValues(t); a.out.gain.setValueAtTime(a.out.gain.value, t);
  a.out.gain.linearRampToValueAtTime(0, t + (now ? 0.2 : 5));
  setTimeout(() => a.ctx.close(), now ? 300 : 5200);
}

// ---------- intro: the "how my cards work" cards, one at a time ----------
function intro(i) {
  const cards = P().intro;
  if (!cards.length || i >= cards.length) { S.introDone = true; save(); return home(); }
  const c = cards[i];
  const card = c.text ? h("div", {class: "textcard", c: c.colour}, h("h3", {}, fill(c.label)),
                          fill(c.text).split("\n").map(p => h("p", {}, p)))
                      : h("div", {class: "tile", c: c.colour}, icon(c.icon), h("span", {class: "lab"}, fill(c.label)));
  document.body.className = S.mode;
  screen(h("div", {class: "intro"}, h("h1", {}, P().intro_title), h("p", {class: "sub"}, `${i + 1} of ${cards.length}`), card,
         h("div", {class: "row", style: null}, h("button", {class: "btn primary", onclick: () => intro(i + 1)}, i + 1 < cards.length ? "Next" : "Start"),
           h("button", {class: "btn", onclick: () => { S.introDone = true; save(); home(); }}, "Skip"))));
  speak(fill(c.label));
}

// ---------- grown-ups: PIN, settings, history ----------
async function hash(pinText) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("cards:" + pinText));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function pin(then, setting) {
  let entered = "", first = null;
  const dots = h("div", {class: "pindots", "aria-live": "polite"});
  const msg = h("p", {class: "sub"}, setting ? "Choose a 4-digit PIN for grown-ups." : "Grown-ups’ PIN");
  async function key(k) {
    if (k === "‹") entered = entered.slice(0, -1); else if (entered.length < 4) entered += k;
    dots.textContent = "●".repeat(entered.length) + "○".repeat(4 - entered.length);
    if (entered.length < 4) return;
    const hh = await hash(entered);
    if (setting) {
      if (!first) { first = hh; entered = ""; msg.textContent = "Type it again."; dots.textContent = "○○○○"; return; }
      if (first !== hh) { first = null; entered = ""; msg.textContent = "They didn’t match. Choose a PIN again."; dots.textContent = "○○○○"; return; }
      S.pinHash = hh; save(); return then();
    }
    if (Date.now() < (S.pinWait || 0)) { entered = ""; dots.textContent = "○○○○"; msg.textContent = "Wait a minute, then try again."; return; }
    if (hh === S.pinHash) { S.pinFails = 0; save(); return then(); }
    S.pinFails = (S.pinFails || 0) + 1;
    if (S.pinFails >= 5) { S.pinFails = 0; S.pinWait = Date.now() + 60000; }
    save();
    entered = ""; dots.textContent = "○○○○"; msg.textContent = "Not that one. Try again.";
  }
  if (!setting && !S.pinHash) return kid() ? pin(then, true) : then();
  document.body.className = "adult";
  screen(...header("Grown-ups", null), msg, dots,
         h("div", {class: "keypad"}, ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "‹"].map(k =>
           k ? h("button", {onclick: () => key(k), "aria-label": k === "‹" ? "Delete" : k}, k) : h("span", {}))));
  dots.textContent = "○○○○";
}

function grownups() {
  document.body.className = "adult";
  const rows = (S.log || []).slice().reverse().slice(0, 60);
  screen(...header("Grown-ups", "Settings for this device. Nothing here leaves it."),
         h("div", {class: "row"}, h("button", {class: "btn", onclick: () => setup(false)}, "Change settings"),
           kid() ? h("button", {class: "btn", onclick: () => pin(grownups, true)}, "Change PIN") : null),
         paired() ? h("p", {}, h("button", {class: "btn", onclick: () => send(["Test message: please ignore"], "tell")}, "Send a test message"),
                      h("span", {class: "sub"}, " Check it arrives on your phone while it’s locked.")) : null,
         h("h2", {}, "My own cards on this device"),
         ["body", "help"].map(w => h("div", {class: "row"}, ((S.own || {})[w] || []).map((l, i) =>
           h("button", {class: "opt", onclick: () => { S.own[w].splice(i, 1); save(); grownups(); }}, `Remove “${l}”`)))),
         ownAdmin(),
         h("h2", {}, "History"),
         S.history ? (rows.length ? h("table", {class: "log"}, rows.map(r => h("tr", {},
             h("td", {}, new Date(r.t).toLocaleString("en-GB", {weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"})),
             h("td", {}, `${r.what} (${r.how})`), h("td", {}, r.labels.map(fill).join(", ")))))
           : h("p", {class: "sub"}, "Nothing yet."))
           : h("p", {class: "sub"}, "History is off. Turn it on in settings to see what gets picked and what helps."),
         h("h2", {}, "Delete everything"),
         h("p", {class: "sub"}, "Removes all settings, own cards, history and the message code from this device."),
         h("button", {class: "btn", onclick: wipe}, "Delete everything on this device"));
}
function ownAdmin() {
  if (S.mode !== "younger") return null;
  const input = h("input", {type: "text", maxlength: 30, placeholder: "Card words", "aria-label": "Card words"});
  const add = w => { const v = input.value.trim(); if (!v) return; S.own = S.own || {}; S.own[w] = (S.own[w] || []).concat([v]); save(); grownups(); };
  return h("div", {class: "panel form"}, h("label", {}, "Add a card (words only, no picture)"), input,
           h("div", {class: "row"}, h("button", {class: "btn", onclick: () => add("body")}, "Add to body cards"),
             h("button", {class: "btn", onclick: () => add("help")}, "Add to help cards")));
}
function wipe() {
  const b = app.querySelector(".wipe-confirm");
  if (!b) {
    app.querySelector("div").append(h("p", {class: "wipe-confirm"}, h("button", {class: "btn primary", onclick: () => {
      try { localStorage.removeItem(STORE); } catch (e) { /* nothing to remove */ }
      S = {}; stopSound(true); setup(true);
    }}, "Yes, delete everything")));
  }
}

function setup(first) {
  document.body.className = "adult";
  const draft = Object.assign({mode: "younger", name: "", other: "", code: "", speak: false, fullDeck: false,
                               history: false, askDid: undefined, bodymap: false, sounds: false}, S);
  const modes = [["younger", "Younger child", "Big pictures, fewer cards, simple words"],
                 ["older", "Older child", "Words first, all the cards, “My five”, Did it help?"],
                 ["adult", "Grown-up", "Grown-ups’ cards, and messages from the children’s devices"]];
  const err = h("p", {class: "sub", role: "alert"});
  const field = (label, key, hint, attrs = {}) => [h("label", {for: "f-" + key}, label),
    h("input", Object.assign({id: "f-" + key, type: "text", value: draft[key] || "", maxlength: 40, autocomplete: "off",
                              oninput: e => { draft[key] = e.target.value; }}, attrs)), hint ? h("p", {class: "hint"}, hint) : null];
  const box = (label, key, hint) => h("label", {class: "check"},
    h("input", {type: "checkbox", checked: !!draft[key], onchange: e => { draft[key] = e.target.checked; }}),
    h("span", {}, label, hint ? h("span", {class: "hint", style: null}, " " + hint) : null));
  function draw() {
    const isKid = draft.mode !== "adult";
    screen(first ? h("h1", {}, "Set up this device") : h("div", {}, ...header("Settings", null)),
      first ? h("p", {class: "sub"}, "For a grown-up. Takes two minutes. Everything you type stays on this device.") : null,
      h("div", {class: "form"},
        h("label", {}, "Who uses this device?"),
        h("div", {class: "opts"}, modes.map(([m, lab, hint]) => h("button", {class: "opt", "aria-pressed": draft.mode === m ? "true" : "false",
                                                                          onclick: () => { draft.mode = m; draw(); }}, lab, h("br"), h("small", {}, hint)))),
        isKid ? [
          field("Brother’s or sister’s name (optional)", "other", "Used in a couple of cards. Leave blank for “your brother or sister”."),
          field("Message code from the grown-up’s phone (optional)", "code",
                "On the grown-up’s phone, open this app in Grown-up mode, then Messages from children, then Add a child’s device. Type or paste the code here. Leave blank to turn messages off.",
                {autocapitalize: "none", spellcheck: "false", placeholder: "abcd-efgh-…"}),
          h("label", {}, "Options"),
          box("Read cards out loud when tapped", "speak", "(uses the device’s own voice)"),
          draft.mode === "younger" ? box("Show all the cards, not just the starter set", "fullDeck") : null,
          draft.mode === "younger" ? box("Show the body map", "bodymap") : null,
          box("Show quiet sounds", "sounds", "(off unless you tick it)"),
          box("Ask “Did it help?” afterwards", "askDid", draft.mode === "older" ? "(on unless you untick it)" : null),
          box("Keep a history on this device", "history", "(only a grown-up with the PIN can see it)"),
        ] : [
          h("p", {class: "hint"}, "You’ll get the grown-ups’ cards, and can pair each child’s device under Messages from children."),
        ],
        err,
        h("p", {}, h("button", {class: "btn primary", onclick: done}, first ? "Next" : "Save"),
          first ? null : h("button", {class: "btn", onclick: grownups}, "Cancel"))));
    if (draft.mode === "older" && draft.askDid === undefined) draft.askDid = true;
  }
  function done() {
    const c = (draft.code || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if (draft.mode !== "adult" && c && c.length !== 20) { err.textContent = "That code doesn’t look right: it should be 20 letters and numbers."; return; }
    draft.code = c ? c.match(/.{4}/g).join("-") : "";
    const changedMode = draft.mode !== S.mode;
    if (changedMode) { draft.introDone = false; draft.nn = null; draft.did = null; }
    delete draft.name;
    const commit = () => { S = Object.assign(draft, {pinHash: S.pinHash}); save(); };
    // a child's device is only saved once its PIN is confirmed, so nobody else can claim the PIN later
    if (draft.mode !== "adult" && !S.pinHash) return pin(() => { commit(); S.introDone ? home() : intro(0); }, true);
    commit();
    if (kid() && !S.introDone) return intro(0);
    home();
  }
  draw();
}

// refuse to run inside another site's frame (GitHub Pages can't send frame-ancestors)
if (window.top !== window.self) app.replaceChildren(h("p", {}, "Open this app directly, not inside another page."));
else start();
