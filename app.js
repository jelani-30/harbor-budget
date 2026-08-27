const STORE_KEY = "harbor-budget-v1";

const DEFAULT_GROUPS = [
  { id: "g-bills", name: "Bills" },
  { id: "g-needs", name: "Needs" },
  { id: "g-wants", name: "Wants" },
  { id: "g-goals", name: "Savings & goals" },
];

const DEFAULT_CATEGORIES = [
  ["g-bills", "Rent / mortgage"],
  ["g-bills", "Council tax / utilities"],
  ["g-bills", "Phone & internet"],
  ["g-bills", "Insurance"],
  ["g-needs", "Groceries"],
  ["g-needs", "Transport"],
  ["g-needs", "Health"],
  ["g-wants", "Eating out"],
  ["g-wants", "Fun"],
  ["g-wants", "Shopping"],
  ["g-goals", "Emergency fund"],
  ["g-goals", "Holiday"],
];

function uid(prefix = "id") {
  return prefix + "-" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
}

function monthKey(d = new Date()) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}

function parseMonth(key) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1);
}

function addMonth(key, n) {
  const d = parseMonth(key);
  d.setMonth(d.getMonth() + n);
  return monthKey(d);
}

function formatMonth(key) {
  return parseMonth(key).toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function todayISO() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

/** Accept 1200, 1,200.50, £1,200, 1200.50, 1 200 */
function parseAmount(raw) {
  if (raw == null || raw === "") return 0;
  let s = String(raw).trim();
  if (!s) return 0;
  const negative = /^\(.*\)$/.test(s) || s.startsWith("-");
  s = s.replace(/[()]/g, "");
  s = s.replace(/[£$€A-Za-z]/g, "");
  s = s.replace(/\s/g, "");
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (lastComma > -1) {
    const decimals = s.length - lastComma - 1;
    s = decimals === 3 && lastComma > 0 ? s.replace(/,/g, "") : s.replace(",", ".");
  } else {
    s = s.replace(/,/g, "");
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return 0;
  return negative ? -Math.abs(n) : n;
}

function seedState() {
  const categories = DEFAULT_CATEGORIES.map(([groupId, name]) => ({
    id: uid("cat"),
    groupId,
    name,
  }));
  return {
    version: 1,
    currency: "GBP",
    theme: "dark",
    currentMonth: monthKey(),
    accounts: [
      { id: uid("acc"), name: "Current account", type: "checking", balance: 0 },
      { id: uid("acc"), name: "Savings", type: "savings", balance: 0 },
      { id: uid("acc"), name: "Cash", type: "cash", balance: 0 },
    ],
    groups: DEFAULT_GROUPS.map((g) => ({ ...g })),
    categories,
    assignments: {},
    transactions: [],
    goals: [],
    templates: [],
  };
}

function normalize(data) {
  if (!data || typeof data !== "object") return seedState();
  const base = seedState();
  return {
    ...base,
    ...data,
    currentMonth: data.currentMonth || monthKey(),
    groups: Array.isArray(data.groups) && data.groups.length ? data.groups : base.groups,
    categories: Array.isArray(data.categories) ? data.categories : [],
    accounts: Array.isArray(data.accounts) ? data.accounts : [],
    assignments: data.assignments && typeof data.assignments === "object" ? data.assignments : {},
    transactions: Array.isArray(data.transactions) ? data.transactions : [],
    goals: Array.isArray(data.goals) ? data.goals : [],
    templates: Array.isArray(data.templates) ? data.templates : [],
  };
}

let storageMode = "unknown";
let storageError = "";

function canUseLocalStorage() {
  try {
    const k = STORE_KEY + "-probe";
    localStorage.setItem(k, "1");
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

function readLocalStorage() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    return normalize(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeLocalStorage(raw) {
  localStorage.setItem(STORE_KEY, raw);
}

function openIdb() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("no idb"));
      return;
    }
    const req = indexedDB.open("harbor-db", 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGet() {
  return openIdb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction("kv", "readonly");
    const req = tx.objectStore("kv").get(STORE_KEY);
    req.onsuccess = () => {
      try {
        resolve(req.result ? normalize(JSON.parse(req.result)) : null);
      } catch {
        resolve(null);
      }
    };
    req.onerror = () => reject(req.error);
  }));
}

function idbSet(raw) {
  return openIdb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction("kv", "readwrite");
    tx.objectStore("kv").put(raw, STORE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }));
}

let state = seedState();

async function boot() {
  const fromLs = readLocalStorage();
  if (fromLs) {
    state = fromLs;
    storageMode = "localStorage";
  } else {
    try {
      const fromIdb = await idbGet();
      if (fromIdb) {
        state = fromIdb;
        storageMode = "indexedDB";
        if (canUseLocalStorage()) {
          try { writeLocalStorage(JSON.stringify(state)); } catch { /* ignore */ }
        }
      } else {
        storageMode = canUseLocalStorage() ? "localStorage" : "indexedDB";
      }
    } catch {
      storageMode = canUseLocalStorage() ? "localStorage" : "memory";
      if (storageMode === "memory") {
        storageError = "This browser is blocking saves. Use http://127.0.0.1:8765 from start.bat / start.sh — do not double-click the HTML file. Chrome works best.";
      }
    }
  }
  if (location.protocol === "file:") {
    storageError = "Opened as a file, so some browsers will not keep your numbers. Close this tab, run start.bat (Windows) or ./start.sh (Mac), then open http://127.0.0.1:8765";
  }
  applyTheme();
  render();
  updateStorageBanner();
}

function save() {
  const raw = JSON.stringify(state);
  let wrote = false;
  try {
    if (canUseLocalStorage()) {
      writeLocalStorage(raw);
      wrote = true;
      storageMode = "localStorage";
    }
  } catch (e) {
    storageError = "Could not write localStorage: " + (e && e.message ? e.message : "blocked");
  }
  idbSet(raw).then(() => {
    if (!wrote) {
      wrote = true;
      storageMode = "indexedDB";
      storageError = "";
      updateStorageBanner();
    }
  }).catch(() => {
    if (!wrote) {
      storageMode = "memory";
      storageError = "Nothing is being stored. Run the local server (start.bat / start.sh) and use http://127.0.0.1:8765 in Chrome.";
      updateStorageBanner();
    }
  });
  if (wrote) {
    storageError = location.protocol === "file:"
      ? "Opened as a file. Switch to http://127.0.0.1:8765 so saves survive a refresh."
      : "";
    flashSaved();
  }
  updateStorageBanner();
}

function updateStorageBanner() {
  const elBanner = qs("#storageBanner");
  const status = qs("#saveStatus");
  if (!elBanner) return;
  if (storageError) {
    elBanner.classList.remove("hidden", "ok");
    elBanner.textContent = storageError;
    if (status) {
      status.textContent = "Not saving reliably";
      status.classList.add("bad");
    }
  } else {
    elBanner.classList.add("hidden");
    if (status && !status.classList.contains("flash")) {
      status.textContent = "Saved on this computer";
      status.classList.remove("bad");
    }
  }
}

let saveFlashTimer = 0;
function flashSaved() {
  const status = qs("#saveStatus");
  if (!status) return;
  status.textContent = "Saved";
  status.classList.add("flash");
  status.classList.remove("bad");
  clearTimeout(saveFlashTimer);
  saveFlashTimer = setTimeout(() => {
    status.textContent = "Saved on this computer";
    status.classList.remove("flash");
  }, 1200);
}

const CURRENCY = {
  GBP: { symbol: "£", locale: "en-GB" },
  USD: { symbol: "$", locale: "en-US" },
  EUR: { symbol: "€", locale: "de-DE" },
  AUD: { symbol: "A$", locale: "en-AU" },
  CAD: { symbol: "C$", locale: "en-CA" },
};

function money(n) {
  const cfg = CURRENCY[state.currency] || CURRENCY.GBP;
  const num = Number(n) || 0;
  try {
    return new Intl.NumberFormat(cfg.locale, {
      style: "currency",
      currency: state.currency,
    }).format(num);
  } catch {
    return cfg.symbol + num.toFixed(2);
  }
}

function accountBalance(acc) {
  const tx = state.transactions
    .filter((t) => t.accountId === acc.id)
    .reduce((s, t) => s + Number(t.amount), 0);
  return Number(acc.balance || 0) + tx;
}

function monthActivity(catId, month) {
  return state.transactions
    .filter((t) => t.categoryId === catId && t.date && t.date.slice(0, 7) === month && t.type !== "transfer")
    .reduce((s, t) => s + Number(t.amount), 0);
}

function assigned(catId, month) {
  return Number((state.assignments[month] || {})[catId] || 0);
}

function available(catId, month) {
  let prior = 0;
  const months = new Set(Object.keys(state.assignments));
  state.transactions.forEach((t) => { if (t.date) months.add(t.date.slice(0, 7)); });
  [...months]
    .filter((m) => m < month)
    .sort()
    .forEach((m) => {
      prior += assigned(catId, m) + monthActivity(catId, m);
    });
  return prior + assigned(catId, month) + monthActivity(catId, month);
}

function totalAssigned(month) {
  return state.categories.reduce((s, c) => s + assigned(c.id, month), 0);
}

function inflow(month) {
  return state.transactions
    .filter((t) => t.date && t.date.slice(0, 7) === month && Number(t.amount) > 0 && t.type !== "transfer")
    .reduce((s, t) => s + Number(t.amount), 0);
}

function outflow(month) {
  return state.transactions
    .filter((t) => t.date && t.date.slice(0, 7) === month && Number(t.amount) < 0 && t.type !== "transfer")
    .reduce((s, t) => s + Number(t.amount), 0);
}

function readyToAssign(month) {
  const onBudget = state.accounts
    .filter((a) => a.type !== "tracking")
    .reduce((s, a) => s + accountBalance(a), 0);
  const leftoverInEnvelopes = state.categories.reduce((s, c) => s + available(c.id, month), 0);
  return onBudget - leftoverInEnvelopes;
}

function setAssignment(catId, month, value) {
  state.assignments[month] = state.assignments[month] || {};
  state.assignments[month][catId] = parseAmount(value);
  save();
}

function qs(sel) { return document.querySelector(sel); }
function el(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function applyTheme() {
  document.documentElement.dataset.theme = state.theme || "dark";
}

function setView(name) {
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
  ["budget", "transactions", "accounts", "goals", "reports", "settings"].forEach((v) => {
    qs("#view-" + v).classList.toggle("hidden", v !== name);
  });
  render();
}

function renderReady() {
  const ready = readyToAssign(state.currentMonth);
  const pill = qs("#readyPill");
  if (!pill) return;
  pill.classList.toggle("neg", ready < -0.005);
  pill.innerHTML = `Ready to assign<b>${money(ready)}</b>`;
  const label = qs("#monthLabel");
  if (label) label.textContent = formatMonth(state.currentMonth);
}

function refreshBudgetFigures() {
  const month = state.currentMonth;
  renderReady();
  const ready = readyToAssign(month);
  const inc = inflow(month);
  const out = outflow(month);
  const leftover = state.categories.reduce((s, c) => s + Math.max(0, available(c.id, month)), 0);
  const cards = qs("#view-budget")?.querySelectorAll(".card .value");
  if (cards && cards.length >= 4) {
    cards[0].textContent = money(ready);
    cards[0].className = "value " + (ready < 0 ? "neg" : "pos");
    cards[1].textContent = money(inc);
    cards[2].textContent = money(out);
    cards[3].textContent = money(leftover);
  }
  qs("#view-budget")?.querySelectorAll("tr[data-cat]").forEach((row) => {
    const id = row.dataset.cat;
    const act = monthActivity(id, month);
    const asg = assigned(id, month);
    const av = available(id, month);
    const spent = Math.abs(Math.min(0, act));
    const pct = asg + spent > 0 ? Math.min(100, (spent / Math.max(asg + Math.max(0, av), 0.01)) * 100) : 0;
    const avCell = row.querySelector("[data-avail]");
    const actCell = row.querySelector("[data-act]");
    const bar = row.querySelector(".avail-bar");
    if (avCell) {
      avCell.textContent = money(av);
      avCell.className = "right money " + (av < -0.005 ? "neg" : "pos");
    }
    if (actCell) {
      actCell.textContent = money(act);
      actCell.className = "right money " + (act < 0 ? "neg" : "");
    }
    if (bar) {
      bar.classList.toggle("over", av < -0.005);
      const span = bar.querySelector("span");
      if (span) span.style.width = pct + "%";
    }
  });
}

function bindAssignInput(input, month) {
  const commit = () => {
    setAssignment(input.dataset.id, month, input.value);
    refreshBudgetFigures();
  };
  input.addEventListener("change", commit);
  input.addEventListener("blur", commit);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
      input.blur();
    }
  });
}

function renderBudget() {
  const month = state.currentMonth;
  const ready = readyToAssign(month);
  const inc = inflow(month);
  const out = outflow(month);
  const leftover = state.categories.reduce((s, c) => s + Math.max(0, available(c.id, month)), 0);

  let rows = "";
  state.groups.forEach((g) => {
    const cats = state.categories.filter((c) => c.groupId === g.id);
    if (!cats.length) return;
    const gAvail = cats.reduce((s, c) => s + available(c.id, month), 0);
    rows += `<tr class="group-row"><td colspan="2">${escapeHtml(g.name)}</td><td class="right money">${money(gAvail)}</td><td></td><td></td></tr>`;
    cats.forEach((c) => {
      const act = monthActivity(c.id, month);
      const asg = assigned(c.id, month);
      const av = available(c.id, month);
      const spent = Math.abs(Math.min(0, act));
      const pct = asg + spent > 0 ? Math.min(100, (spent / Math.max(asg + Math.max(0, av), 0.01)) * 100) : 0;
      rows += `<tr data-cat="${c.id}">
        <td>${escapeHtml(c.name)}</td>
        <td><input class="input assign" data-id="${c.id}" inputmode="decimal" value="${asg ? asg.toFixed(2) : ""}" placeholder="0.00" style="width:110px"></td>
        <td class="right money ${av < -0.005 ? "neg" : "pos"}" data-avail>${money(av)}</td>
        <td class="right money ${act < 0 ? "neg" : ""}" data-act>${money(act)}</td>
        <td><div class="avail-bar ${av < -0.005 ? "over" : ""}"><span style="width:${pct}%"></span></div></td>
      </tr>`;
    });
  });

  qs("#view-budget").innerHTML = `
    <div class="topbar">
      <div>
        <h2>Budget</h2>
        <p>Type an amount, then press Enter or click the next box. Look for “Saved” in the sidebar.</p>
      </div>
      <div class="row">
        <button class="btn" id="btnMove">Move money</button>
        <button class="btn primary" id="btnAddTx">Add transaction</button>
      </div>
    </div>
    <div class="cards">
      <div class="card"><div class="label">Ready to assign</div><div class="value ${ready < 0 ? "neg" : "pos"}">${money(ready)}</div></div>
      <div class="card"><div class="label">Income this month</div><div class="value">${money(inc)}</div></div>
      <div class="card"><div class="label">Spent this month</div><div class="value neg">${money(out)}</div></div>
      <div class="card"><div class="label">Left in envelopes</div><div class="value">${money(leftover)}</div></div>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Category</th><th>Assigned</th><th class="right">Available</th><th class="right">Activity</th><th>Used</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="5" class="empty">Add categories in Settings.</td></tr>`}</tbody>
      </table>
    </div>
  `;

  qs("#view-budget").querySelectorAll(".assign").forEach((input) => bindAssignInput(input, month));
  qs("#btnAddTx").onclick = () => openTransactionModal();
  qs("#btnMove").onclick = openMoveModal;
}

function renderTransactions() {
  const q = (qs("#txSearch")?.value || "").toLowerCase();
  const filterCat = qs("#txCat")?.value || "";
  const filterAcc = qs("#txAcc")?.value || "";
  let list = [...state.transactions].sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id.localeCompare(a.id));
  if (q) list = list.filter((t) => (t.payee + " " + (t.notes || "")).toLowerCase().includes(q));
  if (filterCat) list = list.filter((t) => t.categoryId === filterCat);
  if (filterAcc) list = list.filter((t) => t.accountId === filterAcc);

  const catOpts = `<option value="">All categories</option>` + state.categories.map((c) => `<option value="${c.id}" ${filterCat===c.id?"selected":""}>${escapeHtml(c.name)}</option>`).join("");
  const accOpts = `<option value="">All accounts</option>` + state.accounts.map((a) => `<option value="${a.id}" ${filterAcc===a.id?"selected":""}>${escapeHtml(a.name)}</option>`).join("");

  const rows = list.map((t) => {
    const cat = state.categories.find((c) => c.id === t.categoryId);
    const acc = state.accounts.find((a) => a.id === t.accountId);
    return `<tr>
      <td>${t.date || ""}</td>
      <td>${escapeHtml(t.payee || "")}</td>
      <td>${escapeHtml(cat?.name || (t.type === "inflow" ? "Income" : "—"))}</td>
      <td>${escapeHtml(acc?.name || "—")}</td>
      <td class="right money ${Number(t.amount) < 0 ? "neg" : "pos"}">${money(t.amount)}</td>
      <td class="right">
        <button class="btn ghost" data-edit="${t.id}">Edit</button>
        <button class="btn ghost danger" data-del="${t.id}">Delete</button>
      </td>
    </tr>`;
  }).join("");

  qs("#view-transactions").innerHTML = `
    <div class="topbar">
      <div>
        <h2>Transactions</h2>
        <p>${list.length} shown. Amounts can use commas: 1,200 or 12.50</p>
      </div>
      <div class="row">
        <button class="btn" id="btnApplyRecurring">Apply recurring</button>
        <button class="btn primary" id="btnAddTx2">Add transaction</button>
      </div>
    </div>
    <div class="row" style="margin-bottom:12px">
      <input class="input" id="txSearch" placeholder="Search payee or notes" value="${escapeAttr(q)}" style="min-width:220px">
      <select class="input" id="txCat">${catOpts}</select>
      <select class="input" id="txAcc">${accOpts}</select>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Date</th><th>Payee</th><th>Category</th><th>Account</th><th class="right">Amount</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="6" class="empty">No transactions yet.</td></tr>`}</tbody>
      </table>
    </div>
  `;

  ["txSearch", "txCat", "txAcc"].forEach((id) => {
    qs("#" + id).addEventListener(id === "txSearch" ? "input" : "change", renderTransactions);
  });
  qs("#btnAddTx2").onclick = () => openTransactionModal();
  qs("#btnApplyRecurring").onclick = applyRecurring;
  qs("#view-transactions").querySelectorAll("[data-edit]").forEach((b) => { b.onclick = () => openTransactionModal(b.dataset.edit); });
  qs("#view-transactions").querySelectorAll("[data-del]").forEach((b) => {
    b.onclick = () => {
      if (confirm("Delete this transaction?")) {
        state.transactions = state.transactions.filter((t) => t.id !== b.dataset.del);
        save(); render();
      }
    };
  });
}

function renderAccounts() {
  const rows = state.accounts.map((a) => {
    const bal = accountBalance(a);
    return `<tr>
      <td>${escapeHtml(a.name)}</td>
      <td><span class="chip">${a.type}</span></td>
      <td class="right money ${bal < 0 ? "neg" : ""}">${money(bal)}</td>
      <td class="right">
        <button class="btn ghost" data-edit="${a.id}">Edit</button>
        <button class="btn ghost danger" data-del="${a.id}">Delete</button>
      </td>
    </tr>`;
  }).join("");

  const total = state.accounts.reduce((s, a) => s + accountBalance(a), 0);

  qs("#view-accounts").innerHTML = `
    <div class="topbar">
      <div>
        <h2>Accounts</h2>
        <p>Starting balances plus every transaction posted to the account.</p>
      </div>
      <button class="btn primary" id="btnAddAcc">Add account</button>
    </div>
    <div class="cards">
      <div class="card span-2"><div class="label">All accounts</div><div class="value">${money(total)}</div></div>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Name</th><th>Type</th><th class="right">Balance</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="4" class="empty">Add an account to start.</td></tr>`}</tbody>
      </table>
    </div>
  `;

  qs("#btnAddAcc").onclick = () => openAccountModal();
  qs("#view-accounts").querySelectorAll("[data-edit]").forEach((b) => { b.onclick = () => openAccountModal(b.dataset.edit); });
  qs("#view-accounts").querySelectorAll("[data-del]").forEach((b) => {
    b.onclick = () => {
      if (confirm("Delete this account? Transactions stay, but lose their account link.")) {
        state.accounts = state.accounts.filter((a) => a.id !== b.dataset.del);
        save(); render();
      }
    };
  });
}

function renderGoals() {
  const cards = state.goals.map((g) => {
    const cat = state.categories.find((c) => c.id === g.categoryId);
    const have = cat ? Math.max(0, available(cat.id, state.currentMonth)) : 0;
    const target = Number(g.target) || 0;
    const pct = target > 0 ? Math.min(100, (have / target) * 100) : 0;
    return `<div class="card goal-card">
      <div class="label">${escapeHtml(g.name)}</div>
      <div class="value">${money(have)} <span class="muted">/ ${money(target)}</span></div>
      <div class="meter"><span style="width:${pct}%"></span></div>
      <div class="muted">${Math.round(pct)}% · tied to ${escapeHtml(cat?.name || "no category")}</div>
      <div class="row" style="margin-top:10px">
        <button class="btn ghost" data-edit="${g.id}">Edit</button>
        <button class="btn ghost danger" data-del="${g.id}">Delete</button>
      </div>
    </div>`;
  }).join("");

  qs("#view-goals").innerHTML = `
    <div class="topbar">
      <div>
        <h2>Goals</h2>
        <p>Sinking funds. Assign money to the linked category and watch the bar fill.</p>
      </div>
      <button class="btn primary" id="btnAddGoal">Add goal</button>
    </div>
    <div class="goal-grid">${cards || `<div class="empty">No goals yet. Emergency fund first.</div>`}</div>
  `;
  qs("#btnAddGoal").onclick = () => openGoalModal();
  qs("#view-goals").querySelectorAll("[data-edit]").forEach((b) => { b.onclick = () => openGoalModal(b.dataset.edit); });
  qs("#view-goals").querySelectorAll("[data-del]").forEach((b) => {
    b.onclick = () => {
      state.goals = state.goals.filter((g) => g.id !== b.dataset.del);
      save(); render();
    };
  });
}

function renderReports() {
  const month = state.currentMonth;
  const byCat = state.categories.map((c) => ({
    name: c.name,
    spent: Math.abs(Math.min(0, monthActivity(c.id, month))),
  })).filter((x) => x.spent > 0).sort((a, b) => b.spent - a.spent);

  const months = [];
  for (let i = 5; i >= 0; i--) months.push(addMonth(month, -i));
  const series = months.map((m) => ({
    label: parseMonth(m).toLocaleDateString(undefined, { month: "short" }),
    in: inflow(m),
    out: Math.abs(outflow(m)),
  }));

  qs("#view-reports").innerHTML = `
    <div class="topbar">
      <div>
        <h2>Reports</h2>
        <p>${formatMonth(month)}</p>
      </div>
    </div>
    <div class="report-grid">
      <div class="card">
        <div class="label">Income vs spending — last 6 months</div>
        <canvas id="barChart" width="640" height="240"></canvas>
      </div>
      <div class="card">
        <div class="label">Where it went this month</div>
        <div style="margin-top:12px">
          ${byCat.slice(0, 8).map((c) => {
            const max = byCat[0]?.spent || 1;
            return `<div style="margin:8px 0">
              <div style="display:flex;justify-content:space-between"><span>${escapeHtml(c.name)}</span><b>${money(c.spent)}</b></div>
              <div class="avail-bar"><span style="width:${(c.spent/max)*100}%"></span></div>
            </div>`;
          }).join("") || `<div class="muted">No spending yet this month.</div>`}
        </div>
      </div>
    </div>
  `;
  drawBars(qs("#barChart"), series);
}

function drawBars(canvas, series) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const max = Math.max(1, ...series.flatMap((s) => [s.in, s.out]));
  const pad = 28;
  const groupW = (w - pad * 2) / series.length;
  series.forEach((s, i) => {
    const x = pad + i * groupW;
    const inH = (s.in / max) * (h - 50);
    const outH = (s.out / max) * (h - 50);
    ctx.fillStyle = "#8fbf9a";
    ctx.fillRect(x + 10, h - 24 - inH, groupW * 0.32, inH);
    ctx.fillStyle = "#e07a5f";
    ctx.fillRect(x + 10 + groupW * 0.36, h - 24 - outH, groupW * 0.32, outH);
    ctx.fillStyle = "#8ea197";
    ctx.font = "12px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(s.label, x + groupW / 2, h - 8);
  });
}

function renderSettings() {
  const catRows = state.categories.map((c) => {
    const g = state.groups.find((x) => x.id === c.groupId);
    return `<tr>
      <td>${escapeHtml(c.name)}</td>
      <td>${escapeHtml(g?.name || "")}</td>
      <td class="right"><button class="btn ghost danger" data-del="${c.id}">Delete</button></td>
    </tr>`;
  }).join("");

  const tplRows = state.templates.map((t) => {
    const cat = state.categories.find((c) => c.id === t.categoryId);
    return `<tr>
      <td>${escapeHtml(t.payee)}</td>
      <td>${escapeHtml(cat?.name || "Income")}</td>
      <td class="right money">${money(t.amount)}</td>
      <td class="right"><button class="btn ghost danger" data-tdel="${t.id}">Delete</button></td>
    </tr>`;
  }).join("");

  qs("#view-settings").innerHTML = `
    <div class="topbar">
      <div>
        <h2>Settings</h2>
        <p>Local only. Export a JSON backup if this browser matters to you.</p>
      </div>
    </div>
    <div class="cards">
      <div class="card">
        <div class="label">Currency</div>
        <select class="input" id="currencySel" style="margin-top:8px;width:100%">
          ${Object.keys(CURRENCY).map((c) => `<option ${state.currency===c?"selected":""}>${c}</option>`).join("")}
        </select>
      </div>
      <div class="card">
        <div class="label">Theme</div>
        <select class="input" id="themeSel" style="margin-top:8px;width:100%">
          <option value="dark" ${state.theme==="dark"?"selected":""}>Dark</option>
          <option value="light" ${state.theme==="light"?"selected":""}>Light</option>
        </select>
      </div>
      <div class="card">
        <div class="label">Backup</div>
        <div class="row" style="margin-top:8px">
          <button class="btn" id="btnExport">Export JSON</button>
          <button class="btn" id="btnCsv">Export CSV</button>
        </div>
        <label class="btn" style="margin-top:8px;display:inline-block">Import JSON
          <input type="file" id="importFile" accept="application/json" hidden>
        </label>
      </div>
      <div class="card">
        <div class="label">Danger</div>
        <button class="btn danger" id="btnReset" style="margin-top:8px">Reset all data</button>
      </div>
    </div>

    <h3 style="font-family:var(--font);margin:28px 0 10px">Categories</h3>
    <div class="row" style="margin-bottom:10px">
      <input class="input" id="newCatName" placeholder="New category name">
      <select class="input" id="newCatGroup">
        ${state.groups.map((g) => `<option value="${g.id}">${escapeHtml(g.name)}</option>`).join("")}
      </select>
      <button class="btn primary" id="btnAddCat">Add</button>
    </div>
    <div class="table-wrap"><table><thead><tr><th>Name</th><th>Group</th><th></th></tr></thead><tbody>${catRows}</tbody></table></div>

    <h3 style="font-family:var(--font);margin:28px 0 10px">Recurring templates</h3>
    <p class="muted">Paycheque, rent, subscriptions. Apply them from the Transactions page each month.</p>
    <div class="row" style="margin:10px 0">
      <input class="input" id="tplPayee" placeholder="Payee">
      <input class="input" id="tplAmount" inputmode="decimal" placeholder="Amount (+ in, − out)">
      <select class="input" id="tplCat">
        <option value="">Income (no category)</option>
        ${state.categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("")}
      </select>
      <select class="input" id="tplAcc">
        ${state.accounts.map((a) => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join("")}
      </select>
      <button class="btn primary" id="btnAddTpl">Add template</button>
    </div>
    <div class="table-wrap"><table><thead><tr><th>Payee</th><th>Category</th><th class="right">Amount</th><th></th></tr></thead><tbody>${tplRows || `<tr><td colspan="4" class="empty">None yet.</td></tr>`}</tbody></table></div>
  `;

  qs("#currencySel").onchange = (e) => { state.currency = e.target.value; save(); render(); };
  qs("#themeSel").onchange = (e) => { state.theme = e.target.value; save(); applyTheme(); };
  qs("#btnAddCat").onclick = () => {
    const name = qs("#newCatName").value.trim();
    if (!name) return;
    state.categories.push({ id: uid("cat"), groupId: qs("#newCatGroup").value, name });
    save(); render();
  };
  qs("#view-settings").querySelectorAll("[data-del]").forEach((b) => {
    b.onclick = () => {
      state.categories = state.categories.filter((c) => c.id !== b.dataset.del);
      save(); render();
    };
  });
  qs("#btnAddTpl").onclick = () => {
    const payee = qs("#tplPayee").value.trim();
    const amount = parseAmount(qs("#tplAmount").value);
    if (!payee || !amount) return;
    state.templates.push({
      id: uid("tpl"),
      payee,
      amount,
      categoryId: qs("#tplCat").value || null,
      accountId: qs("#tplAcc").value,
    });
    save(); render();
  };
  qs("#view-settings").querySelectorAll("[data-tdel]").forEach((b) => {
    b.onclick = () => {
      state.templates = state.templates.filter((t) => t.id !== b.dataset.tdel);
      save(); render();
    };
  });
  qs("#btnExport").onclick = exportJson;
  qs("#btnCsv").onclick = exportCsv;
  qs("#importFile").onchange = importJson;
  qs("#btnReset").onclick = () => {
    if (confirm("Erase this local budget? Export first if you might want it back.")) {
      state = seedState();
      save();
      render();
    }
  };
}

function openModal(title, bodyHtml, onSubmit, submitLabel = "Save") {
  const root = qs("#modalRoot");
  root.innerHTML = "";
  const wrap = el(`<div class="modal-back"><div class="modal">
    <h3>${title}</h3>
    <form class="form-grid">${bodyHtml}
      <div class="modal-actions">
        <button type="button" class="btn" id="mCancel">Cancel</button>
        <button type="submit" class="btn primary">${submitLabel}</button>
      </div>
    </form>
  </div></div>`);
  root.appendChild(wrap);
  const cancel = wrap.querySelector("#mCancel");
  if (cancel) cancel.onclick = () => { root.innerHTML = ""; };
  wrap.addEventListener("click", (e) => {
    if (e.target === wrap) root.innerHTML = "";
  });
  const form = wrap.querySelector("form");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    onSubmit(new FormData(form));
    root.innerHTML = "";
  });
  const first = wrap.querySelector("input, select");
  if (first) setTimeout(() => first.focus(), 30);
}

function catSelect(selected, includeIncome = true) {
  let html = includeIncome ? `<option value="">Income / uncategorized</option>` : "";
  state.groups.forEach((g) => {
    const cats = state.categories.filter((c) => c.groupId === g.id);
    if (!cats.length) return;
    html += `<optgroup label="${escapeAttr(g.name)}">`;
    cats.forEach((c) => {
      html += `<option value="${c.id}" ${c.id === selected ? "selected" : ""}>${escapeHtml(c.name)}</option>`;
    });
    html += `</optgroup>`;
  });
  return html;
}

function accSelect(selected) {
  return state.accounts.map((a) => `<option value="${a.id}" ${a.id === selected ? "selected" : ""}>${escapeHtml(a.name)}</option>`).join("");
}

function openTransactionModal(id) {
  const t = state.transactions.find((x) => x.id === id) || {
    date: todayISO(),
    payee: "",
    amount: "",
    categoryId: "",
    accountId: state.accounts[0]?.id || "",
    notes: "",
    type: "outflow",
  };
  openModal(id ? "Edit transaction" : "Add transaction", `
    <label>Date <input class="input" name="date" type="date" value="${t.date}" required></label>
    <label>Payee <input class="input" name="payee" value="${escapeAttr(t.payee)}" required></label>
    <label>Amount <input class="input" name="amount" inputmode="decimal" value="${t.amount === "" || t.amount == null ? "" : t.amount}" required>
      <span class="muted">Spending: -12.50 or (12.50). Income: 2500 or 2,500. Click Add at the bottom.</span>
    </label>
    <label>Category <select class="input" name="categoryId">${catSelect(t.categoryId)}</select></label>
    <label>Account <select class="input" name="accountId">${accSelect(t.accountId)}</select></label>
    <label>Notes <input class="input" name="notes" value="${escapeAttr(t.notes || "")}"></label>
  `, (fd) => {
    const amount = parseAmount(fd.get("amount"));
    const rec = {
      id: id || uid("tx"),
      date: fd.get("date"),
      payee: String(fd.get("payee") || "").trim(),
      amount,
      categoryId: fd.get("categoryId") || null,
      accountId: fd.get("accountId"),
      notes: fd.get("notes"),
      type: amount >= 0 ? "inflow" : "outflow",
    };
    if (id) {
      state.transactions = state.transactions.map((x) => x.id === id ? rec : x);
    } else {
      state.transactions.push(rec);
    }
    save();
    render();
  }, id ? "Save" : "Add");
}

function openAccountModal(id) {
  const a = state.accounts.find((x) => x.id === id) || { name: "", type: "checking", balance: 0 };
  openModal(id ? "Edit account" : "Add account", `
    <label>Name <input class="input" name="name" value="${escapeAttr(a.name)}" required></label>
    <label>Type
      <select class="input" name="type">
        ${["checking","savings","cash","credit","tracking"].map((t) => `<option ${a.type===t?"selected":""}>${t}</option>`).join("")}
      </select>
    </label>
    <label>Starting balance <input class="input" name="balance" inputmode="decimal" value="${a.balance || 0}">
      <span class="muted">Opening amount only. Click Save.</span>
    </label>
  `, (fd) => {
    const rec = {
      id: id || uid("acc"),
      name: String(fd.get("name") || "").trim(),
      type: fd.get("type"),
      balance: parseAmount(fd.get("balance")),
    };
    if (id) state.accounts = state.accounts.map((x) => x.id === id ? rec : x);
    else state.accounts.push(rec);
    save(); render();
  });
}

function openGoalModal(id) {
  const g = state.goals.find((x) => x.id === id) || { name: "", target: 0, categoryId: state.categories[0]?.id || "" };
  openModal(id ? "Edit goal" : "Add goal", `
    <label>Name <input class="input" name="name" value="${escapeAttr(g.name)}" required></label>
    <label>Target <input class="input" name="target" inputmode="decimal" value="${g.target || 0}" required></label>
    <label>Linked category <select class="input" name="categoryId">${catSelect(g.categoryId, false)}</select></label>
  `, (fd) => {
    const rec = {
      id: id || uid("goal"),
      name: String(fd.get("name") || "").trim(),
      target: parseAmount(fd.get("target")),
      categoryId: fd.get("categoryId"),
    };
    if (id) state.goals = state.goals.map((x) => x.id === id ? rec : x);
    else state.goals.push(rec);
    save(); render();
  });
}

function openMoveModal() {
  openModal("Move money", `
    <label>From <select class="input" name="from">${catSelect("", false)}</select></label>
    <label>To <select class="input" name="to">${catSelect("", false)}</select></label>
    <label>Amount <input class="input" name="amount" inputmode="decimal" required></label>
  `, (fd) => {
    const from = fd.get("from");
    const to = fd.get("to");
    const amount = parseAmount(fd.get("amount"));
    if (!from || !to || from === to || !(amount > 0)) return;
    setAssignment(from, state.currentMonth, assigned(from, state.currentMonth) - amount);
    setAssignment(to, state.currentMonth, assigned(to, state.currentMonth) + amount);
    render();
  }, "Move");
}

function applyRecurring() {
  if (!state.templates.length) {
    alert("Add recurring templates in Settings first.");
    return;
  }
  const day = todayISO();
  state.templates.forEach((tpl) => {
    state.transactions.push({
      id: uid("tx"),
      date: state.currentMonth + day.slice(7),
      payee: tpl.payee,
      amount: Number(tpl.amount),
      categoryId: tpl.categoryId,
      accountId: tpl.accountId,
      notes: "Recurring",
      type: Number(tpl.amount) >= 0 ? "inflow" : "outflow",
    });
  });
  save();
  setView("transactions");
}

function exportJson() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  download(blob, "harbor-backup.json");
}

function exportCsv() {
  const header = "date,payee,category,account,amount,notes\n";
  const lines = state.transactions.map((t) => {
    const cat = state.categories.find((c) => c.id === t.categoryId)?.name || "";
    const acc = state.accounts.find((a) => a.id === t.accountId)?.name || "";
    return [t.date, csv(t.payee), csv(cat), csv(acc), t.amount, csv(t.notes || "")].join(",");
  });
  download(new Blob([header + lines.join("\n")], { type: "text/csv" }), "harbor-transactions.csv");
}

function csv(s) { return `"${String(s).replaceAll('"', '""')}"`; }

function importJson(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!data || !Array.isArray(data.categories)) throw new Error("bad file");
      state = normalize(data);
      save();
      render();
      alert("Imported.");
    } catch {
      alert("That file does not look like a Harbor backup.");
    }
  };
  reader.readAsText(file);
}

function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => {
    if (c === "&") return "&" + "amp;";
    if (c === "<") return "&" + "lt;";
    if (c === ">") return "&" + "gt;";
    if (c === '"') return "&" + "quot;";
    return "&#39;";
  });
}
function escapeAttr(s) { return escapeHtml(s); }

function render() {
  applyTheme();
  renderReady();
  const visible = [...document.querySelectorAll("main > section")].find((s) => !s.classList.contains("hidden"));
  const id = visible?.id || "view-budget";
  if (id === "view-budget") renderBudget();
  if (id === "view-transactions") renderTransactions();
  if (id === "view-accounts") renderAccounts();
  if (id === "view-goals") renderGoals();
  if (id === "view-reports") renderReports();
  if (id === "view-settings") renderSettings();
  updateStorageBanner();
}

document.querySelectorAll(".nav-btn").forEach((b) => {
  b.addEventListener("click", () => setView(b.dataset.view));
});
qs("#prevMonth").onclick = () => { state.currentMonth = addMonth(state.currentMonth, -1); save(); render(); };
qs("#nextMonth").onclick = () => { state.currentMonth = addMonth(state.currentMonth, 1); save(); render(); };

boot();
