const state = {
  config: null,
  summary: { total: 0, withEmail: 0, withPhone: 0, qualified: 0, contacted: 0, target: 200 },
  leads: [],
  filtered: [],
  currentLead: null,
  scanTimer: null
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const data = response.headers.get("content-type")?.includes("application/json")
    ? await response.json()
    : await response.text();
  if (!response.ok) throw new Error(data.error || data || "Something went wrong.");
  return data;
}

function toast(message) {
  const element = $("#toast");
  element.textContent = message;
  element.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove("show"), 2800);
}

function showPage(name) {
  $$(".page-view").forEach((page) => page.classList.toggle("active", page.id === `page-${name}`));
  $$(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.page === name));
  const labels = { overview: "Overview", discover: "Discover prospects", leads: "All prospects", pipeline: "Outreach pipeline" };
  $("#pageCrumb").textContent = labels[name] || "Overview";
  $("#sidebar").classList.remove("open");
  if (name === "discover") populateDiscoveryInfo();
  if (name === "leads") loadLeads();
  if (name === "pipeline") renderPipeline();
}

function populateDiscoveryInfo() {\n  if (!state.config) return;\n}\n\nfunction renderSummary() {
  const s = state.summary;
  $("#metricTotal").textContent = s.total.toLocaleString();
  $("#metricEmails").textContent = s.withEmail.toLocaleString();
  $("#metricPhones").textContent = s.withPhone.toLocaleString();
  $("#metricQualified").textContent = s.qualified.toLocaleString();
  $("#navLeadCount").textContent = s.total.toLocaleString();
  $("#targetCount").textContent = s.total.toLocaleString();
  const percent = Math.min(100, Math.round((s.total / (s.target || 200)) * 100));
  $("#targetProgress").style.width = percent + "%";
  $("#targetPercent").textContent = percent + "%";
}

function qualificationClass(value) {
  if (value === "Qualified") return "qualified";
  if (value === "Researching") return "researching";
  if (value === "Not a fit") return "not-fit";
  return "";
}

function renderRecent() {
  const leads = [...state.leads].sort((a, b) => String(b.lastDiscoveredAt || "").localeCompare(String(a.lastDiscoveredAt || ""))).slice(0, 5);
  $("#recentLeads").innerHTML = leads.length ? leads.map((lead) => `
    <div class="recent-row">
      <strong>${escapeHtml(lead.name)}</strong>
      <span>${escapeHtml(lead.industry)}</span>
      <span>${escapeHtml(lead.city)}</span>
      <button data-open-lead="${escapeHtml(lead.id)}">Review →</button>
    </div>`).join("") : '<div class="empty-state">No prospects yet. Start a discovery run to populate your database.</div>';
}

async function refreshSummary() {
  const data = await api("/api/summary");
  state.summary = data.summary;
  renderSummary();
  updateScanStatus(data.scan);
}

async function loadHome() {
  const [summary, leads] = await Promise.all([
    api("/api/summary"),
    api("/api/leads")
  ]);
  state.summary = summary.summary;
  state.leads = leads.leads;
  renderSummary();
  renderRecent();
  updateScanStatus(summary.scan);
}

function populateFilters() {
  if (!state.config) return;
  const citySelect = $("#cityFilter");
  const industrySelect = $("#industryFilter");
  const oldCity = citySelect.value;
  const oldIndustry = industrySelect.value;
  citySelect.innerHTML = '<option value="">All cities</option>' + state.config.cities.map((city) => `<option value="${escapeHtml(city)}">${escapeHtml(city)}</option>`).join("");
  const industries = [...new Set(state.leads.map((lead) => lead.industry).filter(Boolean))].sort();
  industrySelect.innerHTML = '<option value="">All industries</option>' + industries.map((industry) => `<option value="${escapeHtml(industry)}">${escapeHtml(industry)}</option>`).join("");
  citySelect.value = oldCity;
  industrySelect.value = oldIndustry;
}

async function loadLeads() {
  const params = new URLSearchParams();
  const q = $("#searchInput").value.trim();
  const city = $("#cityFilter").value;
  const industry = $("#industryFilter").value;
  const qualification = $("#qualificationFilter").value;
  if (q) params.set("q", q);
  if (city) params.set("city", city);
  if (industry) params.set("industry", industry);
  if (qualification) params.set("qualification", qualification);
  if ($("#emailOnly").checked) params.set("email", "1");
  const data = await api("/api/leads?" + params.toString());
  state.filtered = data.leads;
  renderLeads();
}

function renderLeads() {
  $("#resultCount").textContent = `${state.filtered.length} prospect${state.filtered.length === 1 ? "" : "s"}`;
  const tbody = $("#leadsTable");
  if (!state.filtered.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="table-empty">No matching prospects. Try changing your filters or run another discovery.</td></tr>';
    return;
  }
  tbody.innerHTML = state.filtered.map((lead) => `
    <tr>
      <td><strong>${escapeHtml(lead.name)}</strong><small>${escapeHtml(lead.industry)}</small></td>
      <td>${escapeHtml(lead.city)}<small>${escapeHtml(lead.address || "Address not mapped")}</small></td>
      <td>${lead.publicEmail ? `<a class="email-link" href="mailto:${escapeHtml(lead.publicEmail)}">${escapeHtml(lead.publicEmail)}</a>` : '<span class="email-missing">No public email mapped</span>'}
        <small>${lead.phone ? escapeHtml(lead.phone) : "No phone mapped"}</small></td>
      <td><span class="status-pill">${lead.verifiedWebsite ? "Website found" : "Not recorded"}</span><small>${lead.verifiedWebsite ? "Verified manually" : "Verify independently"}</small></td>
      <td><span class="status-pill ${qualificationClass(lead.qualification)}">${escapeHtml(lead.qualification || "New")}</span></td>
      <td><button class="table-action" data-open-lead="${escapeHtml(lead.id)}">Open →</button></td>
    </tr>`).join("");
}

function renderPipeline() {
  const groups = [
    { title: "Not contacted", status: "Not contacted" },
    { title: "Contacted / follow-up", statuses: ["Contacted", "Follow-up"] },
    { title: "Replied / won", statuses: ["Replied", "Won"] },
    { title: "Not interested", statuses: ["Not interested"] }
  ];
  const leads = state.leads;
  $("#pipelineGrid").innerHTML = groups.map((group) => {
    const items = leads.filter((lead) => group.status ? (lead.outreachStatus || "Not contacted") === group.status : group.statuses.includes(lead.outreachStatus));
    return `<section class="pipeline-column">
      <div class="pipeline-column-head">${group.title}<span>${items.length}</span></div>
      ${items.length ? items.slice(0, 12).map((lead) => `<div class="pipeline-item" data-open-lead="${escapeHtml(lead.id)}"><strong>${escapeHtml(lead.name)}</strong><small>${escapeHtml(lead.city)} · ${escapeHtml(lead.industry)}</small></div>`).join("") : '<div class="pipeline-empty">No prospects in this stage yet.</div>'}
    </section>`;
  }).join("");
}

function openDetail(id) {
  const lead = state.leads.find((item) => item.id === id) || state.filtered.find((item) => item.id === id);
  if (!lead) return;
  state.currentLead = lead;
  const social = [
    ["Facebook", lead.facebook], ["Instagram", lead.instagram], ["LinkedIn", lead.linkedin], ["TikTok", lead.tiktok]
  ].filter(([, url]) => url);
  $("#detailContent").innerHTML = `
    <h2 class="detail-title" id="detailName">${escapeHtml(lead.name)}</h2>
    <p class="detail-subtitle">${escapeHtml(lead.industry)} · ${escapeHtml(lead.city)}, Nigeria</p>
    <div class="detail-links">
      <a href="${escapeHtml(lead.osmUrl)}" target="_blank" rel="noreferrer">OpenStreetMap source ↗</a>
      ${lead.publicEmail ? `<a href="mailto:${escapeHtml(lead.publicEmail)}">Email business ↗</a>` : ""}
      ${lead.phone ? `<a href="tel:${escapeHtml(lead.phone)}">Call business ↗</a>` : ""}
      ${social.map(([label, url]) => `<a href="${escapeHtml(url.startsWith("http") ? url : "https://" + url)}" target="_blank" rel="noreferrer">${label} ↗</a>`).join("")}
    </div>
    <section class="detail-section"><h3>BUSINESS INFORMATION</h3>
      <div class="detail-field"><span>Address</span><span>${escapeHtml(lead.address || "Not mapped")}</span></div>
      <div class="detail-field"><span>Phone</span><span>${escapeHtml(lead.phone || "Not mapped")}</span></div>
      <div class="detail-field"><span>Public email</span><span>${escapeHtml(lead.publicEmail || "Not mapped")}</span></div>
      <div class="detail-field"><span>Website in map</span><span>${lead.website ? escapeHtml(lead.website) : "No website recorded — verify independently"}</span></div>
      <div class="detail-field"><span>Source</span><span>OpenStreetMap</span></div>
    </section>
    <section class="detail-section"><h3>RESEARCH & OUTREACH TRACKING</h3>
      <form class="detail-form" id="leadEditForm">
        <label>Qualification
          <select name="qualification">
            ${["New", "Researching", "Qualified", "Not a fit"].map((v) => `<option ${(lead.qualification || "New") === v ? "selected" : ""}>${v}</option>`).join("")}
          </select>
        </label>
        <label>Outreach status
          <select name="outreachStatus">
            ${["Not contacted", "Contacted", "Follow-up", "Replied", "Won", "Not interested"].map((v) => `<option ${(lead.outreachStatus || "Not contacted") === v ? "selected" : ""}>${v}</option>`).join("")}
          </select>
        </label>
        <label>Verified website (if you find one)
          <input name="verifiedWebsite" type="url" placeholder="https://example.com" value="${escapeHtml(lead.verifiedWebsite || "")}">
        </label>
        <label>Research notes
          <textarea name="notes" placeholder="Business activity, decision maker, opportunity, follow-up date…">${escapeHtml(lead.notes || "")}</textarea>
        </label>
        <button class="button button-red" type="submit">Save prospect updates</button>
      </form>
    </section>
    <p class="fine-print">A missing OpenStreetMap website tag is not confirmation that this business has no website. Verify its online presence before qualifying or contacting it.</p>`;
  $("#detailBackdrop").hidden = false;
}

async function saveLead(event) {
  event.preventDefault();
  const lead = state.currentLead;
  if (!lead) return;
  const form = new FormData(event.currentTarget);
  const payload = Object.fromEntries(form.entries());
  try {
    const result = await api("/api/leads/" + encodeURIComponent(lead.id), {
      method: "PATCH",
      body: JSON.stringify(payload)
    });
    const index = state.leads.findIndex((item) => item.id === lead.id);
    if (index >= 0) state.leads[index] = result.lead;
    state.currentLead = result.lead;
    $("#detailBackdrop").hidden = true;
    renderRecent();
    renderSummary();
    if ($("#page-leads").classList.contains("active")) await loadLeads();
    if ($("#page-pipeline").classList.contains("active")) renderPipeline();
    toast("Prospect updates saved.");
  } catch (error) {
    toast(error.message);
  }
}

function openScanModal() {
  if (!state.config) return;
  const selected = state.config.cities.slice(0, 5);
  $("#cityGrid").innerHTML = state.config.cities.map((city) => `
    <label class="city-option"><input type="checkbox" value="${escapeHtml(city)}" ${selected.includes(city) ? "checked" : ""}> ${escapeHtml(city)}</label>
  `).join("");
  updateSelectedCityCount();
  $("#scanModal").hidden = false;
}

function updateSelectedCityCount() {
  const count = $$("#cityGrid input:checked").length;
  $("#selectedCityCount").textContent = `${count} cit${count === 1 ? "y" : "ies"} selected`;
  $("#runScan").disabled = count === 0;
  $("#runScan").style.opacity = count === 0 ? ".5" : "1";
}

async function startScan() {
  const cities = $$("#cityGrid input:checked").map((input) => input.value);
  if (!cities.length) return;
  const button = $("#runScan");
  button.disabled = true;
  button.textContent = "Starting…";
  try {
    await api("/api/scan", { method: "POST", body: JSON.stringify({ cities }) });
    $("#scanModal").hidden = true;
    delete $("#scanStatus").dataset.dismissed;
    $("#scanStatus").hidden = false;
    toast("Discovery run started.");
    await pollScan();
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Start discovery";
  }
}

function updateScanStatus(scan) {
  if (!scan) return;
  const status = $("#scanStatus");
  if (scan.running || (scan.finishedAt && !status.dataset.dismissed)) status.hidden = false;
  $("#scanStatusTitle").textContent = scan.running ? "Discovery in progress" : "Discovery update";
  $("#scanStatusMessage").textContent = scan.message || "Ready.";
  const percent = scan.total ? Math.round((scan.completed / scan.total) * 100) : 0;
  $("#scanProgress").style.width = percent + "%";
  $("#scanProgressText").textContent = `${scan.completed || 0} of ${scan.total || 0} cities completed`;
  if (!scan.running && scan.finishedAt) {
    $("#scanStatusTitle").textContent = scan.errors?.length ? "Discovery finished with errors" : "Discovery completed";
    if (scan.errors?.length) $("#scanStatusMessage").textContent += " " + scan.errors.map((item) => item.city + ": " + item.message).join(" · ");
  }
}

async function pollScan() {
  clearTimeout(state.scanTimer);
  try {
    const data = await api("/api/summary");
    state.summary = data.summary;
    renderSummary();
    updateScanStatus(data.scan);
    const leads = await api("/api/leads");
    state.leads = leads.leads;
    renderRecent();
    if ($("#page-leads").classList.contains("active")) await loadLeads();
    if ($("#page-pipeline").classList.contains("active")) renderPipeline();
    if (data.scan.running) state.scanTimer = setTimeout(pollScan, 2500);
    else toast(data.scan.message || "Discovery run finished.");
  } catch (error) {
    toast(error.message);
  }
}

function bindEvents() {
  $$(".nav-link").forEach((link) => link.addEventListener("click", () => showPage(link.dataset.page)));
  $$("[data-goto]").forEach((button) => button.addEventListener("click", () => showPage(button.dataset.goto)));
  ["#topScan", "#discoveryScan", "#openCityPicker"].forEach((selector) => $(selector).addEventListener("click", openScanModal));
  $("#mobileMenu").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  $("#selectAllCities").addEventListener("click", () => { $$("#cityGrid input").forEach((input) => input.checked = true); updateSelectedCityCount(); });
  $("#clearCities").addEventListener("click", () => { $$("#cityGrid input").forEach((input) => input.checked = false); updateSelectedCityCount(); });
  $("#cityGrid").addEventListener("change", updateSelectedCityCount);
  $("#runScan").addEventListener("click", startScan);
  $$("[data-close]").forEach((button) => button.addEventListener("click", () => { $("#" + button.dataset.close).hidden = true; }));
  $("#closeDetail").addEventListener("click", () => $("#detailBackdrop").hidden = true);
  $("#detailBackdrop").addEventListener("click", (event) => { if (event.target === $("#detailBackdrop")) $("#detailBackdrop").hidden = true; });
  $("#detailContent").addEventListener("submit", saveLead);
  $("#leadsTable").addEventListener("click", (event) => {
    const button = event.target.closest("[data-open-lead]");
    if (button) openDetail(button.dataset.openLead);
  });
  $("#recentLeads").addEventListener("click", (event) => {
    const button = event.target.closest("[data-open-lead]");
    if (button) openDetail(button.dataset.openLead);
  });
  $("#pipelineGrid").addEventListener("click", (event) => {
    const item = event.target.closest("[data-open-lead]");
    if (item) openDetail(item.dataset.openLead);
  });
  ["#searchInput", "#cityFilter", "#industryFilter", "#qualificationFilter", "#emailOnly"].forEach((selector) => {
    $(selector).addEventListener(selector === "#searchInput" ? "input" : "change", () => loadLeads().catch((error) => toast(error.message)));
  });
  $("#hideScanStatus").addEventListener("click", () => {
    $("#scanStatus").hidden = true;
    $("#scanStatus").dataset.dismissed = "1";
  });
}

async function init() {
  bindEvents();
  try {
    state.config = await api("/api/config");
    await loadHome();
    populateFilters();\n    if (window.lucide) window.lucide.createIcons();
  } catch (error) {
    toast(error.message);
  }
  setInterval(async () => {
    try {
      const data = await api("/api/summary");
      state.summary = data.summary;
      renderSummary();
      if (data.scan?.running) updateScanStatus(data.scan);
    } catch {}
  }, 10000);
}

init();
