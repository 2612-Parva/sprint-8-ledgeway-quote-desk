const config = window.LEDGEWAY_CONFIG || {};
const SUPABASE_URL = String(config.SUPABASE_URL || "").trim();
const SUPABASE_ANON_KEY = String(config.SUPABASE_ANON_KEY || "").trim();
const pageParams = new URLSearchParams(window.location.search);
const DEMO_ACCESS_TOKEN = pageParams.get("access") || "";

const PRICE_HELPERS = [
  { label: "Pot light retrofit", each: 185 },
  { label: "Outdoor outlet", each: 290 },
  { label: "Smoke/CO hardwired", each: 175 },
  { label: "GFCI replace", each: 120 },
  { label: "Fixture swap", each: 110 },
  { label: "Service call / hr", each: 135 },
];

const LIMITS = {
  customer: 80,
  phone: 30,
  email: 120,
  address: 140,
  jobType: 80,
  job: 600,
  notes: 1000,
  promise: 500,
  amount: 500000,
  quantity: 100,
};

const viewMeta = {
  overview: {
    title: "Spring readiness",
    eyebrow: "Joanne",
    lede: "See waiting and overdue quotes before the heat-pump rush. This is the number-and-timing picture, not a polished proposal.",
    who: "Joanne Pike",
    role: "Owner",
  },
  wes: {
    title: "Office desk",
    eyebrow: "Wes",
    lede: "Answer chases with Tom’s ownership and planned day. Update quote-out, amount, and won/lost without retyping the whole request.",
    who: "Wes Arsenault",
    role: "Office manager",
  },
  tom: {
    title: "Quote pile",
    eyebrow: "Tom",
    lede: "Draft a number from a waiting request, mark it sent, and log texts that never reached the old sheet.",
    who: "Tom Doucette",
    role: "Lead electrician",
  },
  customer: {
    title: "Customer",
    eyebrow: "Request / status",
    lede: "Submit a quote request, or look up a number and timing. No login. Simulated only — nothing is emailed for real.",
    who: "Customer",
    role: "Homeowner",
  },
};

const state = {
  activeView: "overview",
  quotes: [],
  sourceLabel: "Connecting…",
  databaseReady: false,
  canEdit: false,
  saving: false,
  formDirty: false,
  deferredRender: false,
  search: "",
  statusFilter: "attention",
  selectedId: null,
  lookupResult: null,
  lookupId: null,
  searchTimer: null,
  toastTimer: null,
};

let database = null;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeText(value) {
  return String(value ?? "").trim();
}

function compactText(value) {
  return normalizeText(value).replace(/\s+/g, " ");
}

function comparableText(value) {
  return compactText(value).toLowerCase().replace(/[.,#]/g, "");
}

function phoneDigits(value) {
  return String(value ?? "").replace(/\D/g, "");
}

function requireText(label, value, min, max) {
  const text = compactText(value);
  if (text.length < min) throw new Error(`${label} must be at least ${min} characters.`);
  if (text.length > max) throw new Error(`${label} must be ${max} characters or fewer.`);
  return text;
}

function optionalText(label, value, max) {
  const text = compactText(value);
  if (text.length > max) throw new Error(`${label} must be ${max} characters or fewer.`);
  return text;
}

function validPhone(value) {
  const text = compactText(value);
  const digits = phoneDigits(text);
  if (digits.length !== 10) throw new Error("Phone must contain exactly 10 digits.");
  return text;
}

function validEmail(value) {
  const text = compactText(value);
  if (!text) return "";
  if (text.length > LIMITS.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
    throw new Error("Enter a valid email address.");
  }
  return text;
}

function validAmount(value) {
  const text = normalizeText(value).replace(/[$,\s]/g, "");
  const amount = Number(text);
  if (!/^\d+(\.\d{1,2})?$/.test(text) || !Number.isFinite(amount) || amount <= 0 || amount > LIMITS.amount) {
    throw new Error(`Amount must be between $0.01 and $${LIMITS.amount.toLocaleString("en-CA")}.`);
  }
  return String(amount);
}

function inferQuantity(job) {
  const match = normalizeText(job).match(
    /\b(\d{1,2})\s+(?:pot\s*lights?|lights?|outlets?|switches?|fixtures?|pendants?|alarms?|smoke detectors?|gfcis?)\b/i
  );
  const quantity = Number(match?.[1] || 1);
  return Math.min(LIMITS.quantity, Math.max(1, quantity));
}

function isFutureDate(value) {
  const date = parseDate(value);
  return date ? daysBetween(new Date(), date) > 0 : false;
}

function isPastDate(value) {
  const date = parseDate(value);
  return date ? daysBetween(date, new Date()) > 0 : false;
}

function parseDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const text = String(value).trim();
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T12:00:00` : text.replace(" ", "T"));
  return Number.isNaN(date.getTime()) ? null : date;
}

function dateInputValue(value = new Date()) {
  const date = value instanceof Date ? value : parseDate(value) || new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatShortDate(value) {
  const date = parseDate(value);
  if (!date) return "—";
  return date.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
}

function daysBetween(from, to = new Date()) {
  const start = parseDate(from);
  const end = parseDate(to) || new Date();
  if (!start) return null;
  const a = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
  const b = new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime();
  return Math.floor((b - a) / 86400000);
}

function money(value) {
  const n = Number(String(value).replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return "—";
  return `$${n.toLocaleString("en-CA")}`;
}

function isWaiting(quote) {
  const status = normalizeText(quote.status).toLowerCase();
  return !normalizeText(quote.quote_sent) && (status.includes("waiting") || !status);
}

function isChasing(quote) {
  return isWaiting(quote) && normalizeText(quote.chase_flag).toLowerCase() === "chasing";
}

function isOverdue(quote) {
  if (!isWaiting(quote) && normalizeText(quote.quote_sent)) return false;
  if (!isWaiting(quote)) return false;
  const days = daysBetween(quote.received);
  return days != null && days > 2;
}

function isPlanOverdue(quote) {
  return isWaiting(quote) && normalizeText(quote.tom_plan_date) && isPastDate(quote.tom_plan_date);
}

function needsAttention(quote) {
  return (
    isChasing(quote) ||
    isOverdue(quote) ||
    isPlanOverdue(quote) ||
    (isWaiting(quote) && !normalizeText(quote.tom_plan_date)) ||
    (isWaiting(quote) && !normalizeText(quote.tom_has_it))
  );
}

function normalizeQuote(row) {
  return {
    id: String(row.id || ""),
    received: row.received || "",
    channel: row.channel || "",
    customer: row.customer || "",
    address: row.address || "",
    phone: row.phone || "",
    email: row.email || "",
    job_type: row.job_type || row.jobType || "",
    job: row.job || "",
    forwarded_to_tom: row.forwarded_to_tom || row.forwardedToTom || "",
    quote_sent: row.quote_sent || row.quoteSent || "",
    quote_amount: row.quote_amount || row.quoteAmount || "",
    status: row.status || "",
    notes: row.notes || "",
    tom_has_it: row.tom_has_it || row.tomHasIt || "",
    tom_plan_date: row.tom_plan_date || row.tomPlanDate || "",
    chase_flag: row.chase_flag || row.chaseFlag || "",
    customer_promise: row.customer_promise || row.customerPromise || "",
    promised_by: row.promised_by || row.promisedBy || "",
    updated_at: row.updated_at || row.updatedAt || "",
  };
}

function quoteToRow(quote) {
  return {
    id: quote.id,
    received: quote.received || null,
    channel: quote.channel || "",
    customer: quote.customer || "",
    address: quote.address || "",
    phone: quote.phone || "",
    email: quote.email || "",
    job_type: quote.job_type || "",
    job: quote.job || "",
    forwarded_to_tom: quote.forwarded_to_tom || "",
    quote_sent: quote.quote_sent || "",
    quote_amount: quote.quote_amount || "",
    status: quote.status || "",
    notes: quote.notes || "",
    tom_has_it: quote.tom_has_it || "",
    tom_plan_date: quote.tom_plan_date || "",
    chase_flag: quote.chase_flag || "",
    customer_promise: quote.customer_promise || "",
    promised_by: quote.promised_by || "",
  };
}

function nextQuoteId() {
  let max = 0;
  for (const quote of state.quotes) {
    const match = String(quote.id).match(/(\d+)/);
    if (match) max = Math.max(max, Number(match[1]));
  }
  const random = Array.from(crypto.getRandomValues(new Uint8Array(2)), (byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `Q-${String(max + 1).padStart(3, "0")}-${random}`;
}

function findActiveDuplicate(candidate) {
  const phone = phoneDigits(candidate.phone);
  const address = comparableText(candidate.address);
  const job = comparableText(candidate.job);
  return state.quotes.find(
    (quote) =>
      isWaiting(quote) &&
      phoneDigits(quote.phone) === phone &&
      comparableText(quote.address) === address &&
      comparableText(quote.job) === job
  );
}

function metrics() {
  const waiting = state.quotes.filter(isWaiting);
  const overdue = waiting.filter(isOverdue);
  const chasing = state.quotes.filter(isChasing);
  const noPlan = waiting.filter((q) => !normalizeText(q.tom_plan_date));
  const missedPlan = waiting.filter(isPlanOverdue);
  return {
    waiting: waiting.length,
    overdue: overdue.length,
    chasing: chasing.length,
    noPlan: noPlan.length,
    missedPlan: missedPlan.length,
  };
}

function showToast(title, detail = "") {
  let el = document.querySelector("#toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.className = "toast hidden";
    document.body.appendChild(el);
  }
  el.innerHTML = `<strong>${escapeHtml(title)}</strong>${detail ? `<span>${escapeHtml(detail)}</span>` : ""}`;
  el.classList.remove("hidden");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => el.classList.add("hidden"), 3200);
}

function closeModal() {
  const root = document.querySelector("#modal-root");
  if (root) root.innerHTML = "";
  state.formDirty = false;
  flushDeferredRender();
}

function openModal(html) {
  let root = document.querySelector("#modal-root");
  if (!root) {
    root = document.createElement("div");
    root.id = "modal-root";
    root.className = "modal-root";
    document.body.appendChild(root);
  }
  root.innerHTML = html;
}

async function checkAccess() {
  if (!DEMO_ACCESS_TOKEN || !database) return false;
  const { data, error } = await database.rpc("demo_has_access", { access_token: DEMO_ACCESS_TOKEN });
  if (error) {
    console.warn(error);
    return false;
  }
  return Boolean(data);
}

async function loadQuotes() {
  const { data, error } = await database.from("quotes").select("*").order("received", { ascending: true });
  if (error) throw error;
  state.quotes = (data || []).map(normalizeQuote);
  state.databaseReady = true;
  state.sourceLabel = `Shared database · ${state.quotes.length} rows · ${state.canEdit ? "private edit" : "read only"}`;
}

async function saveQuote(quote) {
  if (!state.canEdit) throw new Error("Open the private team link to make changes.");
  state.saving = true;
  try {
    const { data, error } = await database.rpc("demo_save_quote", {
      access_token: DEMO_ACCESS_TOKEN,
      quote_row: quoteToRow(quote),
    });
    if (error) throw error;
    const saved = normalizeQuote(Array.isArray(data) ? data[0] : data);
    const index = state.quotes.findIndex((item) => item.id === saved.id);
    if (index >= 0) state.quotes[index] = saved;
    else state.quotes.push(saved);
    state.quotes.sort((a, b) => String(a.received).localeCompare(String(b.received)));
    state.sourceLabel = `Shared database · ${state.quotes.length} rows · private edit`;
    return saved;
  } finally {
    state.saving = false;
  }
}

async function seedFromFile() {
  if (!state.canEdit) {
    showToast("Private link required", "Open the private team link to load the Wes sheet seed.");
    return;
  }
  const response = await fetch("quotes-seed.json");
  if (!response.ok) throw new Error("Could not read quotes-seed.json");
  const rows = await response.json();
  showToast("Loading seed…", `${rows.length} quote rows`);
  for (const row of rows) {
    await saveQuote(normalizeQuote(row));
  }
  showToast("Seed loaded", `${state.quotes.length} rows in shared database`);
  renderApp();
}

async function resetFromFile() {
  if (!state.canEdit) {
    showToast("Private link required", "Open the private team link to restore practice data.");
    return;
  }
  if (!window.confirm("Restore the 85-row practice baseline? This removes practice changes and extra test requests.")) return;
  showToast("Restoring baseline…", "Clearing practice changes");
  const { error } = await database.rpc("demo_reset_quotes", { access_token: DEMO_ACCESS_TOKEN });
  if (error) throw error;
  state.quotes = [];
  await seedFromFile();
}

function applyRealtimePayload(payload) {
  const incoming = payload.new?.id ? normalizeQuote(payload.new) : null;
  const oldId = String(payload.old?.id || "");
  const currentIndex = incoming
    ? state.quotes.findIndex((q) => q.id === incoming.id)
    : state.quotes.findIndex((q) => q.id === oldId);
  if (payload.eventType === "DELETE") {
    if (currentIndex >= 0) state.quotes.splice(currentIndex, 1);
  } else if (incoming && currentIndex >= 0) {
    state.quotes[currentIndex] = incoming;
  } else if (incoming) {
    state.quotes.push(incoming);
  }
  state.quotes.sort((a, b) => String(a.received).localeCompare(String(b.received)));
  state.sourceLabel = `Shared database · ${state.quotes.length} rows · ${state.canEdit ? "private edit" : "read only"}`;
}

let realtimeTimer = null;
function scheduleRealtimeRender() {
  clearTimeout(realtimeTimer);
  realtimeTimer = setTimeout(() => {
    const modalOpen = Boolean(document.querySelector("#modal-root .modal"));
    if (state.formDirty || modalOpen) {
      state.deferredRender = true;
      const label = document.querySelector("#data-state");
      if (label) label.textContent = state.sourceLabel;
      return;
    }
    renderApp();
  }, 160);
}

function flushDeferredRender() {
  if (!state.deferredRender) return;
  state.deferredRender = false;
  renderApp();
}

function subscribeToDatabase() {
  database
    .channel("quotes-live")
    .on("postgres_changes", { event: "*", schema: "public", table: "quotes" }, (payload) => {
      applyRealtimePayload(payload);
      scheduleRealtimeRender();
      if (payload.eventType === "INSERT") {
        showToast("New request on shared list", `${payload.new?.customer || "Customer"} · ${payload.new?.id || ""}`);
      }
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        state.databaseReady = true;
        const label = document.querySelector("#data-state");
        if (label) label.textContent = state.sourceLabel;
      }
    });
}

function statusBadge(quote) {
  const status = normalizeText(quote.status).toLowerCase();
  if (status === "won") return `<span class="badge green">Won</span>`;
  if (status === "lost") return `<span class="badge red">Lost</span>`;
  if (normalizeText(quote.quote_sent)) return `<span class="badge blue">Quote out</span>`;
  if (normalizeText(quote.chase_flag).toLowerCase() === "chasing") return `<span class="badge red">Chasing</span>`;
  if (isPlanOverdue(quote)) return `<span class="badge red">Plan day missed</span>`;
  if (isOverdue(quote)) return `<span class="badge amber">Over 2 days</span>`;
  if (status.includes("waiting for quote") || isWaiting(quote)) return `<span class="badge amber">Waiting quote</span>`;
  return `<span class="badge grey">${escapeHtml(quote.status || "Open")}</span>`;
}

function filteredQuotes() {
  const q = state.search.trim().toLowerCase();
  return state.quotes.filter((quote) => {
    if (state.statusFilter === "attention" && !needsAttention(quote)) return false;
    if (state.statusFilter === "waiting" && !isWaiting(quote)) return false;
    if (state.statusFilter === "chasing" && !isChasing(quote)) return false;
    if (state.statusFilter === "sent" && !normalizeText(quote.quote_sent)) return false;
    if (!q) return true;
    const hay = [quote.id, quote.customer, quote.address, quote.phone, quote.job, quote.notes, quote.status]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

function renderSetupMissingKeys() {
  document.body.classList.remove("booting");
  document.body.innerHTML = `
    <main class="main" style="margin:0">
      <div class="panel access-panel">
        <p class="eyebrow">Setup</p>
        <h1>Add the new Supabase project keys</h1>
        <p class="lede">Create a free Supabase project, run <code>supabase-setup.sql</code>, then paste the project URL and anon key into <code>config.js</code>.</p>
        <div class="notice blue" style="margin-top:16px;text-align:left">
          1. Organization + project on Free plan<br />
          2. SQL editor → run supabase-setup.sql<br />
          3. Settings → API → copy URL + anon key into config.js<br />
          4. Reload with your private ?access= token, then load the Wes sheet seed
        </div>
      </div>
    </main>`;
}

function renderShell(content) {
  const meta = viewMeta[state.activeView];
  const m = metrics();
  const initials = meta.who
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  document.body.classList.remove("booting");
  document.body.innerHTML = `
    <div class="app">
      <aside class="sidebar" aria-label="Roles">
        <div class="brand">
          <div class="brand-mark">LE</div>
          <div>
            <strong>Ledgeway</strong>
            <span>Quote Desk</span>
          </div>
        </div>
        <nav class="nav">
          ${navButton("overview", "Joanne", m.overdue)}
          ${navButton("wes", "Wes desk", m.chasing)}
          ${navButton("tom", "Tom pile", m.waiting)}
          ${navButton("customer", "Customer", "")}
        </nav>
        <div class="scope-card">
          <strong>${state.canEdit ? "Private team workspace" : "Public read-only"}</strong>
          <p id="data-state">${escapeHtml(state.sourceLabel)}</p>
        </div>
        <div class="profile">
          <div class="avatar">${escapeHtml(initials)}</div>
          <div>
            <strong>${escapeHtml(meta.who)}</strong>
            <span>${escapeHtml(meta.role)}</span>
          </div>
        </div>
      </aside>
      <main class="main">
        <div class="topbar">
          <div>
            <p class="eyebrow">${escapeHtml(meta.eyebrow)}</p>
            <h1>${escapeHtml(meta.title)}</h1>
            <p class="lede">${escapeHtml(meta.lede)}</p>
          </div>
          <div class="topbar-actions">
            ${state.canEdit ? "" : `<span class="access-pill">Read only</span>`}
            ${
              state.canEdit && state.quotes.length === 0
                ? `<button class="button copper" type="button" data-action="seed">Load Wes sheet seed</button>`
                : ""
            }
          </div>
        </div>
        ${content}
      </main>
      <nav class="mobile-nav" aria-label="Mobile roles">
        <button type="button" class="${state.activeView === "overview" ? "active" : ""}" data-view="overview">Joanne</button>
        <button type="button" class="${state.activeView === "wes" ? "active" : ""}" data-view="wes">Wes</button>
        <button type="button" class="${state.activeView === "tom" ? "active" : ""}" data-view="tom">Tom</button>
        <button type="button" class="${state.activeView === "customer" ? "active" : ""}" data-view="customer">Customer</button>
      </nav>
      <div id="modal-root" class="modal-root"></div>
      <div id="toast" class="toast hidden"></div>
    </div>`;
  bindShellEvents();
}

function navButton(view, label, badge) {
  return `<button class="nav-button ${state.activeView === view ? "active" : ""}" type="button" data-view="${view}">
    <span class="nav-icon">•</span><span>${label}</span>
    ${badge === "" || badge == null ? "" : `<span class="nav-badge">${badge}</span>`}
  </button>`;
}

function renderOverview() {
  const m = metrics();
  const stuck = state.quotes
    .filter((q) => isWaiting(q) || isChasing(q))
    .sort((a, b) => String(a.received).localeCompare(String(b.received)))
    .slice(0, 12);
  renderShell(`
    <div class="metrics">
      <div class="panel metric"><span>Waiting for quote</span><strong>${m.waiting}</strong><em>Still no quote_sent</em></div>
      <div class="panel metric"><span>Over 2 days</span><strong>${m.overdue}</strong><em>Misses Joanne’s timing goal</em></div>
      <div class="panel metric"><span>Chasing</span><strong>${m.chasing}</strong><em>Customer called back</em></div>
      <div class="panel metric"><span>Timing problems</span><strong>${m.noPlan + m.missedPlan}</strong><em>${m.noPlan} missing · ${m.missedPlan} missed</em></div>
    </div>
    <div class="grid-2">
      <section class="panel panel-pad">
        <h2>Stuck before spring</h2>
        <p>Oldest waiting and chase jobs. Target: drafted and sent in about two days.</p>
        <div class="table-wrap" style="margin-top:12px">
          <table>
            <thead><tr><th>Request</th><th>Wait</th><th>Tom</th><th>Status</th></tr></thead>
            <tbody>
              ${
                stuck.length
                  ? stuck
                      .map(
                        (q) => `<tr>
                    <td><strong>${escapeHtml(q.customer)}</strong><br /><span>${escapeHtml(q.address)}</span><br /><span>${escapeHtml(q.job)}</span></td>
                    <td>${daysBetween(q.received) ?? "—"}d<br /><span>${escapeHtml(formatShortDate(q.received))}</span></td>
                    <td>${normalizeText(q.tom_has_it) ? "Has it" : "Not on Tom"}<br /><span>${
                      normalizeText(q.tom_plan_date)
                        ? `${isPlanOverdue(q) ? "Missed " : ""}${formatShortDate(q.tom_plan_date)}`
                        : "No plan day"
                    }</span></td>
                    <td>${statusBadge(q)}</td>
                  </tr>`
                      )
                      .join("")
                  : `<tr><td colspan="4">No waiting quotes in the shared database yet.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </section>
      <section class="panel panel-pad stack">
        <h2>What this cannot fix</h2>
        <div class="notice">Cannot give Tom more daytime energy after tools and family.</div>
        <div class="notice">Cannot stop March–May heat-pump volume from piling up.</div>
        <div class="notice ok">Can track ownership, plan a day, draft a number, and show customers timing so jobs are not quiet for ~9 days.</div>
        <div class="notice blue">Set prices for others, auto-texts, and site photos still need Joanne’s approval before going live.</div>
        ${
          state.canEdit
            ? `<div class="row-actions" style="margin-top:8px"><button class="button secondary" type="button" data-action="reset">Restore practice baseline</button></div>`
            : ""
        }
      </section>
    </div>`);
}

function renderWes() {
  const chasing = state.quotes.filter(isChasing);
  const rows = filteredQuotes();
  renderShell(`
    ${
      chasing.length
        ? `<section class="panel panel-pad chase-card" style="margin-bottom:14px">
        <h2>Can’t-wait / chase first</h2>
        <p>Customers already calling back. Use Tom’s plan day before promising anything.</p>
        <div class="stack" style="margin-top:12px">
          ${chasing
            .map(
              (q) => `<div class="panel panel-pad" style="background:var(--red-soft)">
              <strong>${escapeHtml(q.customer)}</strong> · ${escapeHtml(q.address)} · ${escapeHtml(q.phone || "no phone")}
              <div>${escapeHtml(q.job)}</div>
              <div style="margin-top:8px">Tom ${normalizeText(q.tom_has_it) ? "has it" : "missing"} · plan ${
                normalizeText(q.tom_plan_date)
                  ? `${isPlanOverdue(q) ? "missed " : ""}${formatShortDate(q.tom_plan_date)}`
                  : "none yet"
              }</div>
              <div class="row-actions" style="margin-top:10px">
                <button class="small-button" type="button" data-action="wes-chase" data-id="${escapeHtml(q.id)}">Answer chase</button>
                <button class="small-button secondary" type="button" data-action="open-quote" data-id="${escapeHtml(q.id)}">Open</button>
              </div>
            </div>`
            )
            .join("")}
        </div>
      </section>`
        : `<div class="notice ok" style="margin-bottom:14px">No active chase flags right now.</div>`
    }
    <section class="panel panel-pad">
      <div class="toolbar">
        <input type="search" placeholder="Search customer, address, phone…" value="${escapeHtml(state.search)}" data-input="search" />
        <select data-input="statusFilter">
          <option value="attention" ${state.statusFilter === "attention" ? "selected" : ""}>Needs attention</option>
          <option value="waiting" ${state.statusFilter === "waiting" ? "selected" : ""}>Waiting for quote</option>
          <option value="chasing" ${state.statusFilter === "chasing" ? "selected" : ""}>Chasing</option>
          <option value="sent" ${state.statusFilter === "sent" ? "selected" : ""}>Quote sent</option>
          <option value="all" ${state.statusFilter === "all" ? "selected" : ""}>All</option>
        </select>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Request</th><th>In</th><th>Tom</th><th>Quote</th><th>Status</th><th></th></tr></thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map(
                      (q) => `<tr>
                  <td><strong>${escapeHtml(q.customer)}</strong><br />${escapeHtml(q.address)}<br /><span>${escapeHtml(q.channel)} · ${escapeHtml(q.id)}</span></td>
                  <td>${escapeHtml(formatShortDate(q.received))}<br /><span>${daysBetween(q.received) ?? "—"}d</span></td>
                  <td>${normalizeText(q.tom_has_it) ? "Has it" : "—"}<br /><span>${
                    normalizeText(q.tom_plan_date)
                      ? `${isPlanOverdue(q) ? "Missed " : ""}${formatShortDate(q.tom_plan_date)}`
                      : "No day"
                  }</span></td>
                  <td>${escapeHtml(money(q.quote_amount))}<br /><span>${normalizeText(q.quote_sent) ? formatShortDate(q.quote_sent) : "Not sent"}</span></td>
                  <td>${statusBadge(q)}</td>
                  <td><button class="small-button" type="button" data-action="open-quote" data-id="${escapeHtml(q.id)}">Open</button></td>
                </tr>`
                    )
                    .join("")
                : `<tr><td colspan="6">No rows match this filter.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </section>`);
}

function renderTom() {
  const pile = state.quotes
    .filter(isWaiting)
    .filter((q) => normalizeText(q.status).toLowerCase() !== "won" && normalizeText(q.status).toLowerCase() !== "lost")
    .sort((a, b) => String(a.received).localeCompare(String(b.received)));
  renderShell(`
    <div class="grid-2">
      <section class="panel panel-pad">
        <div class="topbar-actions" style="justify-content:space-between;margin-bottom:12px">
          <div>
            <h2>Quotes to do</h2>
            <p>Copy-and-change faster than a blank Word file. Mark sent so Wes sees it.</p>
          </div>
          ${state.canEdit ? `<button class="button" type="button" data-action="log-text">Log text to Tom</button>` : ""}
        </div>
        <div class="stack">
          ${
            pile.length
              ? pile
                  .map(
                    (q) => `<div class="panel panel-pad">
                <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
                  <div>
                    <strong>${escapeHtml(q.address)}</strong>
                    <div>${escapeHtml(q.job)} · ${escapeHtml(q.customer)}</div>
                    <div style="margin-top:6px">${statusBadge(q)} <span class="badge grey">${escapeHtml(q.channel)}</span></div>
                  </div>
                  <div style="text-align:right">
                    <div>${daysBetween(q.received) ?? "—"} days waiting</div>
                    <div>Plan ${
                      normalizeText(q.tom_plan_date)
                        ? `${isPlanOverdue(q) ? "missed " : ""}${formatShortDate(q.tom_plan_date)}`
                        : "—"
                    }</div>
                  </div>
                </div>
                <div class="row-actions" style="margin-top:12px">
                  <button class="small-button" type="button" data-action="tom-draft" data-id="${escapeHtml(q.id)}">Draft + send</button>
                  <button class="small-button secondary" type="button" data-action="tom-plan" data-id="${escapeHtml(q.id)}">Set plan day</button>
                </div>
              </div>`
                  )
                  .join("")
              : `<div class="notice ok">No waiting quotes in the pile.</div>`
          }
        </div>
      </section>
      <section class="panel panel-pad">
        <h2>Easy price helpers</h2>
        <p>From Tom’s unfinished list. Hard jobs still need his judgement. Joanne must approve before others send set prices live.</p>
        <div style="margin-top:12px">
          ${PRICE_HELPERS.map((p) => `<span class="price-chip">${escapeHtml(p.label)} · $${p.each}</span>`).join("")}
        </div>
        <div class="notice" style="margin-top:16px">Weeknights stay empty after tools and family. This only helps Sunday pile and tracking — it does not create more hours.</div>
      </section>
    </div>`);
}


function lookupTone(quote) {
  const status = normalizeText(quote.status).toLowerCase();
  if (status === "lost" || status === "no quote") return "danger";
  if (normalizeText(quote.quote_sent) || status === "won") return "ok";
  return "blue";
}

function lookupStatusText(quote) {
  const status = normalizeText(quote.status).toLowerCase();
  if (status === "won") {
    return `Job won${normalizeText(quote.quote_amount) ? ` at ${money(quote.quote_amount)}` : ""}${normalizeText(quote.quote_sent) ? ` · quote sent ${formatShortDate(quote.quote_sent)}` : ""}.`;
  }
  if (status === "lost") {
    return `This request was lost${normalizeText(quote.quote_sent) ? ` after a quote sent ${formatShortDate(quote.quote_sent)}` : ""}.`;
  }
  if (status === "no quote") {
    return "No quote went out for this request.";
  }
  if (normalizeText(quote.quote_sent)) {
    return `Quote ${money(quote.quote_amount)} sent ${formatShortDate(quote.quote_sent)}.`;
  }
  if (normalizeText(quote.tom_plan_date)) {
    return `Still waiting on a number. Tom plans to get to it by ${formatShortDate(quote.tom_plan_date)}.`;
  }
  return "Still waiting on a number. No day promised yet.";
}

function renderCustomer() {
  const result = state.lookupId
    ? state.quotes.find((quote) => quote.id === state.lookupId) || state.lookupResult
    : state.lookupResult;
  renderShell(`
    <div class="grid-2">
      <section class="panel panel-pad">
        <h2>Request a quote</h2>
        <p>Simulated website form. Creates a shared row Wes and Tom can see on another device.</p>
        <form id="customer-request" class="form-grid" style="margin-top:14px">
          <label>Name<input name="customer" required minlength="2" maxlength="${LIMITS.customer}" autocomplete="name" placeholder="Your name" /></label>
          <label>Phone<input name="phone" required maxlength="${LIMITS.phone}" inputmode="tel" autocomplete="tel" placeholder="902-555-0100" /></label>
          <label class="full">Address<input name="address" required minlength="5" maxlength="${LIMITS.address}" autocomplete="street-address" placeholder="Street address" /></label>
          <label>Job type
            <select name="job_type">
              <option>pot lights</option>
              <option>outlets and switches</option>
              <option>light fixtures</option>
              <option>smoke and CO alarms</option>
              <option>heat pump wiring</option>
              <option>EV charger</option>
              <option>troubleshooting</option>
              <option>other</option>
            </select>
          </label>
          <label>Email<input name="email" type="email" maxlength="${LIMITS.email}" autocomplete="email" placeholder="optional" /></label>
          <label class="full">What do you need?<textarea name="job" required minlength="5" maxlength="${LIMITS.job}" placeholder="Short description"></textarea></label>
          <div class="full row-actions">
            <button class="button" type="submit" ${state.canEdit ? "" : "disabled"}>Submit request</button>
            ${state.canEdit ? "" : `<span class="access-pill">Private link needed to submit</span>`}
          </div>
        </form>
      </section>
      <section class="panel panel-pad">
        <h2>Check number + timing</h2>
        <p>Use the full phone number or exact street address so the right request is shown.</p>
        <form id="customer-lookup" class="stack" style="margin-top:14px">
          <label>Phone or address<input name="query" required minlength="5" maxlength="${LIMITS.address}" placeholder="902-555-0173 or 88 Sumac Lane" /></label>
          <button class="button secondary" type="submit">Look up</button>
        </form>
        <div style="margin-top:16px">
          ${
            result?._message
              ? `<div class="notice ${result._error ? "danger" : "blue"}">${escapeHtml(result._message)}</div>`
              : result
                ? `<div class="notice ${lookupTone(result)}">
                <strong>${escapeHtml(result.customer)}</strong> · ${escapeHtml(result.address)}<br />
                ${escapeHtml(result.job)}<br /><br />
                ${escapeHtml(lookupStatusText(result))}
                ${
                  normalizeText(result.customer_promise)
                    ? `<br />Promise on file: ${escapeHtml(result.customer_promise)}`
                    : ""
                }
                </div>`
                : `<div class="notice">No lookup yet.</div>`
          }
        </div>
      </section>
    </div>`);
  document.querySelector("#customer-request")?.addEventListener("submit", onCustomerRequest);
  document.querySelector("#customer-lookup")?.addEventListener("submit", onCustomerLookup);
}

function renderApp() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    renderSetupMissingKeys();
    return;
  }
  if (state.activeView === "overview") return renderOverview();
  if (state.activeView === "wes") return renderWes();
  if (state.activeView === "tom") return renderTom();
  if (state.activeView === "customer") return renderCustomer();
  state.activeView = "overview";
  return renderOverview();
}

function bindShellEvents() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      state.formDirty = false;
      state.deferredRender = false;
      state.activeView = button.getAttribute("data-view");
      renderApp();
    });
  });
  document.querySelectorAll("form input, form textarea, form select").forEach((input) => {
    input.addEventListener("input", () => {
      state.formDirty = true;
    });
  });
  document.querySelectorAll("[data-input]").forEach((input) => {
    input.addEventListener("input", () => {
      state[input.getAttribute("data-input")] = input.value;
      if (input.tagName === "SELECT") {
        renderApp();
        return;
      }
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => renderApp(), 180);
    });
    input.addEventListener("change", () => {
      state[input.getAttribute("data-input")] = input.value;
      renderApp();
    });
  });
  document.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => handleAction(button.getAttribute("data-action"), button.getAttribute("data-id")));
  });
}

async function handleAction(action, id) {
  try {
    if (action === "seed") return await seedFromFile();
    if (action === "reset") return await resetFromFile();
    if (action === "open-quote") return openQuoteEditor(id);
    if (action === "wes-chase") return openChaseModal(id);
    if (action === "tom-draft") return openDraftModal(id);
    if (action === "tom-plan") return openPlanModal(id);
    if (action === "log-text") return openLogTextModal();
  } catch (error) {
    showToast("Could not complete action", error.message || String(error));
  }
}

function findQuote(id) {
  return state.quotes.find((q) => q.id === id);
}

function openChaseModal(id) {
  const quote = findQuote(id);
  if (!quote) return;
  if (!state.canEdit) return showToast("Private link required");
  const plan = normalizeText(quote.tom_plan_date);
  const promise = plan
    ? `Tom has your request and plans to get you a number by ${formatShortDate(plan)}.`
    : "Tom has your request; we will confirm the day he can get you a number.";
  openModal(`
    <div class="modal">
      <div class="modal-head"><h2>Answer chase</h2><button class="small-button secondary" type="button" data-close>Close</button></div>
      <div class="modal-body stack">
        <div><strong>${escapeHtml(quote.customer)}</strong> · ${escapeHtml(quote.phone || "no phone")}<br />${escapeHtml(quote.job)}</div>
        <div class="notice ${plan ? "ok" : "danger"}">Tom ${normalizeText(quote.tom_has_it) ? "has it" : "may not have it yet"} · plan day ${plan ? formatShortDate(plan) : "missing"}</div>
        <label class="full">What Wes tells the customer
          <textarea id="chase-promise" required minlength="10" maxlength="${LIMITS.promise}">${escapeHtml(quote.customer_promise || promise)}</textarea>
        </label>
      </div>
      <div class="modal-foot">
        <button class="button secondary" type="button" data-close>Cancel</button>
        <button class="button" type="button" id="save-chase">Save promise</button>
      </div>
    </div>`);
  document.querySelector("[data-close]")?.addEventListener("click", closeModal);
  document.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
  document.querySelector("#save-chase")?.addEventListener("click", async () => {
    try {
      if (state.saving) return;
      const updated = { ...quote };
      updated.customer_promise = requireText(
        "Customer promise",
        document.querySelector("#chase-promise").value,
        10,
        LIMITS.promise
      );
      updated.promised_by = "Wes";
      updated.chase_flag = "promised";
      updated.notes = optionalText(
        "Notes",
        [quote.notes, "Chase answered with Tom timing"].filter(Boolean).join(" · "),
        LIMITS.notes
      );
      await saveQuote(updated);
      closeModal();
      showToast("Chase answer saved", "Wes can repeat the day with confidence");
      renderApp();
    } catch (error) {
      showToast("Could not save chase", error.message || String(error));
    }
  });
}

function openDraftModal(id) {
  const quote = findQuote(id);
  if (!quote) return;
  if (!state.canEdit) return showToast("Private link required");
  const inferredQuantity = inferQuantity(quote.job);
  openModal(`
    <div class="modal">
      <div class="modal-head"><h2>Draft + mark sent</h2><button class="small-button secondary" type="button" data-close>Close</button></div>
      <div class="modal-body stack">
        <div><strong>${escapeHtml(quote.address)}</strong><br />${escapeHtml(quote.job)} · ${escapeHtml(quote.customer)}</div>
        <div>${PRICE_HELPERS.map((p) => `<button class="price-chip" type="button" data-price="${p.each}">${escapeHtml(p.label)} · $${p.each}</button>`).join("")}</div>
        <label>Quantity
          <input id="draft-quantity" inputmode="numeric" min="1" max="${LIMITS.quantity}" step="1" type="number" value="${inferredQuantity}" />
        </label>
        <label>Amount ($)
          <input id="draft-amount" inputmode="decimal" min="0.01" max="${LIMITS.amount}" step="0.01" type="number" required value="${escapeHtml(quote.quote_amount || "")}" />
        </label>
        <label>Quote sent date
          <input id="draft-sent" type="date" value="${escapeHtml(quote.quote_sent || dateInputValue())}" />
        </label>
        <label>Tom plan day
          <input id="draft-plan" type="date" value="${escapeHtml(quote.tom_plan_date || dateInputValue())}" />
        </label>
        <label>Note<textarea id="draft-notes" maxlength="${LIMITS.notes}">${escapeHtml(quote.notes || "")}</textarea></label>
      </div>
      <div class="modal-foot">
        <button class="button secondary" type="button" data-close>Cancel</button>
        <button class="button" type="button" id="save-draft">Mark quote sent</button>
      </div>
    </div>`);
  document.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
  document.querySelectorAll("[data-price]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const quantity = Math.min(
        LIMITS.quantity,
        Math.max(1, Math.floor(Number(document.querySelector("#draft-quantity").value) || 1))
      );
      document.querySelector("#draft-quantity").value = quantity;
      document.querySelector("#draft-amount").value = Number(chip.getAttribute("data-price")) * quantity;
    });
  });
  document.querySelector("#save-draft")?.addEventListener("click", async () => {
    try {
      if (state.saving) return;
      const updated = { ...quote };
      const quantity = Number(document.querySelector("#draft-quantity").value);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > LIMITS.quantity) {
        throw new Error(`Quantity must be a whole number from 1 to ${LIMITS.quantity}.`);
      }
      updated.quote_amount = validAmount(document.querySelector("#draft-amount").value);
      updated.quote_sent = document.querySelector("#draft-sent").value;
      if (!parseDate(updated.quote_sent)) throw new Error("Choose the date the quote was sent.");
      if (isFutureDate(updated.quote_sent)) throw new Error("Quote sent date cannot be in the future.");
      if (daysBetween(quote.received, updated.quote_sent) < 0) {
        throw new Error("Quote sent date cannot be before the request was received.");
      }
      updated.tom_plan_date = document.querySelector("#draft-plan").value;
      updated.tom_has_it = "yes";
      updated.forwarded_to_tom = updated.forwarded_to_tom || dateInputValue();
      updated.status = "waiting";
      updated.notes = optionalText("Notes", document.querySelector("#draft-notes").value, LIMITS.notes);
      if (["chasing", "promised"].includes(normalizeText(updated.chase_flag).toLowerCase())) {
        updated.chase_flag = "quoted";
      }
      await saveQuote(updated);
      closeModal();
      showToast("Quote marked sent", `${updated.id} · ${money(updated.quote_amount)}`);
      renderApp();
    } catch (error) {
      showToast("Could not mark quote sent", error.message || String(error));
    }
  });
}

function openPlanModal(id) {
  const quote = findQuote(id);
  if (!quote) return;
  if (!state.canEdit) return showToast("Private link required");
  openModal(`
    <div class="modal">
      <div class="modal-head"><h2>Set Tom plan day</h2><button class="small-button secondary" type="button" data-close>Close</button></div>
      <div class="modal-body stack">
        <div>${escapeHtml(quote.customer)} · ${escapeHtml(quote.address)}</div>
        <label>When will you get to this quote?
          <input id="plan-date" type="date" min="${dateInputValue()}" required value="${escapeHtml(
            isPlanOverdue(quote) ? dateInputValue() : quote.tom_plan_date || dateInputValue()
          )}" />
        </label>
      </div>
      <div class="modal-foot">
        <button class="button secondary" type="button" data-close>Cancel</button>
        <button class="button" type="button" id="save-plan">Save plan day</button>
      </div>
    </div>`);
  document.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
  document.querySelector("#save-plan")?.addEventListener("click", async () => {
    try {
      if (state.saving) return;
      const planDate = document.querySelector("#plan-date").value;
      if (!parseDate(planDate) || isPastDate(planDate)) throw new Error("Plan day must be today or later.");
      const updated = {
        ...quote,
        tom_plan_date: planDate,
        tom_has_it: "yes",
        forwarded_to_tom: quote.forwarded_to_tom || dateInputValue(),
      };
      await saveQuote(updated);
      closeModal();
      showToast("Plan day saved", "Wes can see timing on the shared list");
      renderApp();
    } catch (error) {
      showToast("Could not save plan day", error.message || String(error));
    }
  });
}

function openLogTextModal() {
  if (!state.canEdit) return showToast("Private link required");
  openModal(`
    <div class="modal">
      <div class="modal-head"><h2>Log text to Tom</h2><button class="small-button secondary" type="button" data-close>Close</button></div>
      <div class="modal-body">
        <form id="log-text-form" class="form-grid">
          <label>Customer<input name="customer" required minlength="2" maxlength="${LIMITS.customer}" /></label>
          <label>Phone<input name="phone" required maxlength="${LIMITS.phone}" inputmode="tel" /></label>
          <label class="full">Address<input name="address" required minlength="5" maxlength="${LIMITS.address}" /></label>
          <label>Job type<input name="job_type" required maxlength="${LIMITS.jobType}" value="smoke and CO alarms" /></label>
          <label>Plan day<input name="tom_plan_date" type="date" min="${dateInputValue()}" value="${dateInputValue()}" required /></label>
          <label class="full">Job<textarea name="job" required minlength="5" maxlength="${LIMITS.job}" placeholder="What they texted"></textarea></label>
        </form>
      </div>
      <div class="modal-foot">
        <button class="button secondary" type="button" data-close>Cancel</button>
        <button class="button" type="submit" form="log-text-form">Save to shared list</button>
      </div>
    </div>`);
  document.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
  document.querySelector("#log-text-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      if (state.saving) return;
      const form = new FormData(event.target);
      const planDate = String(form.get("tom_plan_date") || "");
      if (!parseDate(planDate) || isPastDate(planDate)) throw new Error("Plan day must be today or later.");
      const quote = normalizeQuote({
        id: nextQuoteId(),
        received: new Date().toISOString(),
        channel: "text to Tom",
        customer: requireText("Customer", form.get("customer"), 2, LIMITS.customer),
        phone: validPhone(form.get("phone")),
        address: requireText("Address", form.get("address"), 5, LIMITS.address),
        job_type: requireText("Job type", form.get("job_type"), 2, LIMITS.jobType),
        job: requireText("Job", form.get("job"), 5, LIMITS.job),
        forwarded_to_tom: dateInputValue(),
        status: "waiting for quote",
        tom_has_it: "yes",
        tom_plan_date: planDate,
        notes: "Logged from Tom so Wes can see it",
      });
      const duplicate = findActiveDuplicate(quote);
      if (duplicate) throw new Error(`This request already appears as ${duplicate.id}.`);
      await saveQuote(quote);
      closeModal();
      showToast("Text logged", `${quote.id} now visible to Wes`);
      state.activeView = "wes";
      renderApp();
    } catch (error) {
      showToast("Could not log text", error.message || String(error));
    }
  });
}

function openQuoteEditor(id) {
  const quote = findQuote(id);
  if (!quote) return;
  openModal(`
    <div class="modal">
      <div class="modal-head"><h2>${escapeHtml(quote.id)}</h2><button class="small-button secondary" type="button" data-close>Close</button></div>
      <div class="modal-body">
        <form id="quote-edit" class="form-grid">
          <label>Customer<input name="customer" required minlength="2" maxlength="${LIMITS.customer}" value="${escapeHtml(quote.customer)}" /></label>
          <label>Phone<input name="phone" required maxlength="${LIMITS.phone}" inputmode="tel" value="${escapeHtml(quote.phone)}" /></label>
          <label class="full">Address<input name="address" required minlength="5" maxlength="${LIMITS.address}" value="${escapeHtml(quote.address)}" /></label>
          <label class="full">Job<textarea name="job" required minlength="5" maxlength="${LIMITS.job}">${escapeHtml(quote.job)}</textarea></label>
          <label>Tom has it
            <select name="tom_has_it">
              <option value="" ${!quote.tom_has_it ? "selected" : ""}>No</option>
              <option value="yes" ${quote.tom_has_it === "yes" ? "selected" : ""}>Yes</option>
            </select>
          </label>
          <label>Tom plan day<input name="tom_plan_date" type="date" value="${escapeHtml(quote.tom_plan_date)}" /></label>
          <label>Quote sent<input name="quote_sent" type="date" value="${escapeHtml(quote.quote_sent)}" /></label>
          <label>Amount<input name="quote_amount" inputmode="decimal" min="0.01" max="${LIMITS.amount}" step="0.01" type="number" value="${escapeHtml(quote.quote_amount)}" /></label>
          <label>Status
            <select name="status">
              ${["waiting for quote", "waiting", "won", "lost", "no quote"].map((s) => `<option value="${s}" ${quote.status === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </label>
          <label>Chase flag
            <select name="chase_flag">
              ${["", "chasing", "promised", "quoted", "waiting"].map((s) => `<option value="${s}" ${quote.chase_flag === s ? "selected" : ""}>${s || "none"}</option>`).join("")}
            </select>
          </label>
          <label class="full">Customer promise<textarea name="customer_promise" maxlength="${LIMITS.promise}">${escapeHtml(quote.customer_promise)}</textarea></label>
          <label class="full">Notes<textarea name="notes" maxlength="${LIMITS.notes}">${escapeHtml(quote.notes)}</textarea></label>
        </form>
      </div>
      <div class="modal-foot">
        <button class="button secondary" type="button" data-close>Cancel</button>
        <button class="button" type="submit" form="quote-edit" ${state.canEdit ? "" : "disabled"}>Save</button>
      </div>
    </div>`);
  document.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
  document.querySelector("#quote-edit")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!state.canEdit) return;
    try {
      if (state.saving) return;
      const form = new FormData(event.target);
      const updated = { ...quote };
      for (const key of form.keys()) updated[key] = String(form.get(key) || "");
      updated.customer = requireText("Customer", updated.customer, 2, LIMITS.customer);
      updated.phone = validPhone(updated.phone);
      updated.address = requireText("Address", updated.address, 5, LIMITS.address);
      updated.job = requireText("Job", updated.job, 5, LIMITS.job);
      updated.customer_promise = optionalText("Customer promise", updated.customer_promise, LIMITS.promise);
      updated.notes = optionalText("Notes", updated.notes, LIMITS.notes);
      const hasSentDate = Boolean(normalizeText(updated.quote_sent));
      const hasAmount = Boolean(normalizeText(updated.quote_amount));
      if (hasSentDate !== hasAmount) throw new Error("Quote sent date and amount must be entered together.");
      if (hasSentDate) {
        updated.quote_amount = validAmount(updated.quote_amount);
        if (isFutureDate(updated.quote_sent)) throw new Error("Quote sent date cannot be in the future.");
        if (daysBetween(updated.received, updated.quote_sent) < 0) {
          throw new Error("Quote sent date cannot be before the request was received.");
        }
      }
      if (["waiting", "won", "lost"].includes(updated.status) && !hasSentDate) {
        throw new Error(`Status "${updated.status}" requires a sent date and amount.`);
      }
      if (["waiting for quote", "no quote"].includes(updated.status) && hasSentDate) {
        throw new Error(`Status "${updated.status}" cannot have a sent quote.`);
      }
      if (normalizeText(updated.chase_flag).toLowerCase() === "chasing" && hasSentDate) {
        throw new Error("A sent quote cannot still be marked chasing. Use promised or quoted.");
      }
      if (normalizeText(updated.chase_flag).toLowerCase() === "chasing" && ["won", "lost", "no quote"].includes(updated.status)) {
        throw new Error("Closed requests cannot stay on chasing.");
      }
      if (updated.tom_plan_date && !parseDate(updated.tom_plan_date)) {
        throw new Error("Tom plan day is not a valid date.");
      }
      if (updated.tom_plan_date && daysBetween(updated.received, updated.tom_plan_date) < 0) {
        throw new Error("Tom plan day cannot be before the request was received.");
      }
      if (normalizeText(updated.tom_plan_date) && !normalizeText(updated.tom_has_it)) {
        updated.tom_has_it = "yes";
      }
      await saveQuote(updated);
      closeModal();
      showToast("Saved", updated.id);
      renderApp();
    } catch (error) {
      showToast("Could not save request", error.message || String(error));
    }
  });
}

async function onCustomerRequest(event) {
  event.preventDefault();
  if (!state.canEdit) return showToast("Private link required");
  try {
    if (state.saving) return;
    const form = new FormData(event.target);
    const quote = normalizeQuote({
      id: nextQuoteId(),
      received: new Date().toISOString(),
      channel: "web form",
      customer: requireText("Name", form.get("customer"), 2, LIMITS.customer),
      phone: validPhone(form.get("phone")),
      email: validEmail(form.get("email")),
      address: requireText("Address", form.get("address"), 5, LIMITS.address),
      job_type: requireText("Job type", form.get("job_type"), 2, LIMITS.jobType),
      job: requireText("Job description", form.get("job"), 5, LIMITS.job),
      status: "waiting for quote",
      notes: "Submitted on customer form",
    });
    const duplicate = findActiveDuplicate(quote);
    if (duplicate) throw new Error(`This request is already on the shared list as ${duplicate.id}.`);
    await saveQuote(quote);
    event.target.reset();
    state.formDirty = false;
    flushDeferredRender();
    showToast("Request submitted", `${quote.id} is on the shared list for Wes and Tom`);
    state.lookupResult = {
      _message: `${quote.id} saved. Wes and Tom can see it on the shared list.`,
    };
    renderApp();
  } catch (error) {
    showToast("Could not submit request", error.message || String(error));
  }
}

function onCustomerLookup(event) {
  event.preventDefault();
  const query = compactText(new FormData(event.target).get("query"));
  const digits = phoneDigits(query);
  const isPhoneQuery = !/[a-z]/i.test(query);
  if ((isPhoneQuery && digits.length !== 10) || (!isPhoneQuery && query.length < 5)) {
    state.lookupId = null;
    state.lookupResult = {
      _error: true,
      _message: "Enter the full 10-digit phone number or the exact street address.",
    };
    state.formDirty = false;
    return renderApp();
  }
  const matches = state.quotes.filter((quote) =>
    isPhoneQuery
      ? phoneDigits(quote.phone) === digits
      : comparableText(quote.address) === comparableText(query)
  );
  if (matches.length === 1) {
    state.lookupId = matches[0].id;
    state.lookupResult = matches[0];
  } else {
    state.lookupId = null;
    state.lookupResult = {
      _error: true,
      _message:
        matches.length > 1
          ? "More than one request matches. Use the full phone number."
          : "No request matched that full phone number or exact address.",
    };
  }
  state.formDirty = false;
  renderApp();
}

async function boot() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    renderSetupMissingKeys();
    return;
  }
  database = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  try {
    state.canEdit = await checkAccess();
    await loadQuotes();
    subscribeToDatabase();
    renderApp();
    if (state.quotes.length === 0 && state.canEdit) {
      showToast("Database empty", "Click Load Wes sheet seed on Joanne view");
    }
  } catch (error) {
    document.body.classList.remove("booting");
    document.body.innerHTML = `<main class="main" style="margin:0"><div class="panel access-panel"><h1>Could not open shared database</h1><p>${escapeHtml(error.message || error)}</p><p class="lede">Check config.js keys and that supabase-setup.sql was run.</p></div></main>`;
  }
}

boot();
