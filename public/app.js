const state = {
  config: null,
  summary: { total: 0, withEmail: 0, withPhone: 0, qualified: 0, contacted: 0, target: 200 },
  leads: [],
  leadsLoaded: false,
  filtered: [],
  selectedLeadIds: new Set(),
  leadPage: 1,
  leadPageSize: 50,
  currentLead: null,
  scan: { discovered: 0 },
  scanTimer: null,
  outreachChannel: "email",
  outreachView: "pending",
  outreachIndex: 0,
  outreachLimit: 100
};

const signOutButton = document.querySelector("#signOut");
if (signOutButton) signOutButton.addEventListener("click", async () => {
  signOutButton.disabled = true;
  try {
    await fetch("/api/auth/sign-out", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}" });
  } finally {
    window.location.replace("/auth.html");
  }
});

const manageUsersButton = document.querySelector("#manageUsers");
if (manageUsersButton) {
  manageUsersButton.hidden = true;
  manageUsersButton.addEventListener("click", () => window.location.assign("/admin.html"));
}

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
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Accept": "application/json", "Content-Type": "application/json", ...(options.headers || {}) }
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

function openMobileSidebar(){ $("#sidebar").classList.add("open"); $("#sidebarScrim").hidden=false; $("#mobileMenu").setAttribute("aria-expanded","true"); $("#mobileMenu").setAttribute("aria-label","Close navigation"); document.body.classList.add("sidebar-open"); }
function closeMobileSidebar(){ const sidebar=$("#sidebar"),scrim=$("#sidebarScrim"); if(!sidebar||!scrim)return; sidebar.classList.remove("open");scrim.hidden=true;$("#mobileMenu").setAttribute("aria-expanded","false");$("#mobileMenu").setAttribute("aria-label","Open navigation");document.body.classList.remove("sidebar-open"); }

function saveWorkspacePosition() {
  try {
    localStorage.setItem("cropptech-workspace-position", JSON.stringify({
      page: document.querySelector(".page-view.active")?.id?.replace("page-", "") || "overview",
      scrollY: Math.max(0, window.scrollY || window.pageYOffset || 0),
      savedAt: Date.now()
    }));
  } catch {}
}

function showPage(name) {
  $$(".page-view").forEach((page) => page.classList.toggle("active", page.id === `page-${name}`));
  $$(".nav-link, .mobile-nav-link").forEach((link) => link.classList.toggle("active", link.dataset.page === name));
  const labels = { overview: "Overview", discover: "Discover prospects", leads: "All prospects", pipeline: "Outreach pipeline", outreach: "Email & contact outreach", career: "Tech opportunities" };
  $("#pageCrumb").textContent = labels[name] || "Overview";
  closeMobileSidebar();
  window.scrollTo(0, 0);
  saveWorkspacePosition();
  if (name === "discover") populateDiscoveryInfo();
  if (name === "leads") loadLeads().catch((error) => toast(error.message));
  if (name === "pipeline") renderPipeline();
  if (name === "outreach") loadOutreach().catch((error) => toast("Could not load prospects: " + error.message));
  if (name === "career" && typeof careerLoad === "function") careerLoad().catch((error) => toast(error.message));
}

function populateDiscoveryInfo() {
  if (!state.config) return;
}

function renderSummary() {
  const s = state.summary;
  $("#metricDiscovered").textContent = (state.scan?.discovered || 0).toLocaleString();
  $("#metricTotal").textContent = s.total.toLocaleString();
  $("#metricEmails").textContent = s.withEmail.toLocaleString();
  $("#metricPhones").textContent = s.withPhone.toLocaleString();
  $("#metricQualified").textContent = s.qualified.toLocaleString();
  $("#metricVerified").textContent = (s.verified || 0).toLocaleString();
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
  state.scan = data.scan || { discovered: 0 };
  renderSummary();
  updateScanStatus(data.scan);
}

async function loadHome() {
  const [summary, leads] = await Promise.all([
    api("/api/summary"),
    api("/api/leads")
  ]);
  if (!summary?.summary || !Array.isArray(leads?.leads)) throw new Error("The database returned an incomplete response. Please retry.");
  state.summary = summary.summary;
  state.scan = summary.scan || { discovered: 0 };
  state.leads = leads.leads;
  state.leadsLoaded = true;
  renderSummary();
  renderRecent();
  updateScanStatus(summary.scan);
}

async function loadOutreach() {
  const [summary, leads] = await Promise.all([api("/api/summary"), api("/api/leads")]);
  state.summary = summary.summary;
  state.scan = summary.scan || { discovered: 0 };
  state.leads = Array.isArray(leads.leads) ? leads.leads : [];
  state.leadsLoaded = true;
  renderSummary();
  renderOutreach();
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

async function loadLeads(forceRefresh = false) {
  const body = $("#leadsTable");
  if (!state.leadsLoaded || forceRefresh) {
    body.setAttribute("aria-busy","true");
    body.innerHTML = Array.from({length:6},()=>`<tr class="lead-row-skeleton" aria-hidden="true"><td colspan="8"><span></span><span></span></td></tr>`).join("");
    try {
      const data = await api("/api/leads");
      state.leads = Array.isArray(data.leads) ? data.leads : [];
      state.leadsLoaded = true;
      populateFilters();
    } catch(error) {
      body.innerHTML = `<tr><td colspan="8" class="table-empty">Could not load prospects. Please try again.</td></tr>`;
      throw error;
    } finally {
      body.setAttribute("aria-busy","false");
    }
  }
  const q = $("#searchInput").value.trim().toLowerCase();
  const city = $("#cityFilter").value;
  const industry = $("#industryFilter").value;
  const qualification = $("#qualificationFilter").value;
  const outreach = $("#outreachFilter").value;
  const emailOnly = $("#emailOnly").checked;
  state.filtered = state.leads.filter((lead) => {
    const searchable = [lead.name,lead.publicEmail,lead.phone,lead.city,lead.industry,lead.address].join(" ").toLowerCase();
    return (!q || searchable.includes(q))
      && (!city || lead.city === city)
      && (!industry || lead.industry === industry)
      && (!qualification || (lead.qualification || "New") === qualification)
      && (!outreach || (lead.outreachStatus || "Not contacted") === outreach)
      && (!emailOnly || Boolean(lead.publicEmail || (lead.emailCandidates || []).length));
  });
  state.leadPage = 1;
  renderLeads();
}
function updateLeadSelectionUI() {
  $("#selectionCount").textContent = `${state.selectedLeadIds.size} selected`;
  const offset=(state.leadPage-1)*state.leadPageSize;
  const rows=state.filtered.slice(offset,offset+state.leadPageSize);
  const selected=rows.filter(lead=>state.selectedLeadIds.has(lead.id)).length;
  const all=state.filtered.length>0&&state.filtered.every(lead=>state.selectedLeadIds.has(lead.id));
  $("#selectAllLeadRows").checked=rows.length>0&&selected===rows.length;
  $("#selectAllLeadRows").indeterminate=selected>0&&selected<rows.length;
  $("#selectVisibleLeads").checked=all;
  $("#selectVisibleLeads").indeterminate=!all&&state.filtered.some(lead=>state.selectedLeadIds.has(lead.id));
}
function renderLeadPagination(count) {
  const node=$("#leadPagination");
  node.innerHTML=count>1?'<button type="button" class="button button-outline button-small" data-lead-page="prev" '+(state.leadPage===1?'disabled':'')+'>Previous</button><span>Page '+state.leadPage+' of '+count+'</span><button type="button" class="button button-outline button-small" data-lead-page="next" '+(state.leadPage===count?'disabled':'')+'>Next</button>':(state.filtered.length?'Showing all '+state.filtered.length+' prospects':'');
}
function renderLeads() {
  $("#resultCount").textContent=`${state.filtered.length} prospect${state.filtered.length===1?"":"s"}`;
  const pages=Math.max(1,Math.ceil(state.filtered.length/state.leadPageSize));
  state.leadPage=Math.min(Math.max(1,state.leadPage),pages);
  updateLeadSelectionUI();
  const tbody=$("#leadsTable");
  if(!state.filtered.length){tbody.innerHTML='<tr><td colspan="8" class="table-empty">No matching prospects. Try changing your filters or run another discovery.</td></tr>';renderLeadPagination(0);return;}
  const offset=(state.leadPage-1)*state.leadPageSize;
  const rows=state.filtered.slice(offset,offset+state.leadPageSize);
  tbody.innerHTML=rows.map(lead=>`
    <tr>
      <td class="select-column"><input type="checkbox" class="lead-row-check" data-select-lead="${escapeHtml(lead.id)}" aria-label="Select ${escapeHtml(lead.name)}" ${state.selectedLeadIds.has(lead.id)?"checked":""}></td>
      <td><strong>${escapeHtml(lead.name)}</strong><small>${escapeHtml(lead.industry)}</small></td>
      <td>${escapeHtml(lead.city)}<small>${escapeHtml(lead.address||"Address not mapped")}</small></td>
      <td>${lead.publicEmail?`<a class="email-link" href="mailto:${escapeHtml(lead.publicEmail)}">${escapeHtml(lead.publicEmail)}</a>`:'<span class="email-missing">No public email mapped</span>'}<small>${lead.phone?escapeHtml(lead.phone):"No phone mapped"}</small></td>
      <td><span class="status-pill">${lead.verifiedWebsite?"Website found":"Not recorded"}</span><small>${lead.verifiedWebsite?"Verified manually":"Verify independently"}</small></td>
      <td><span class="status-pill ${qualificationClass(lead.qualification)}">${escapeHtml(lead.qualification||"New")}</span></td>
      <td><select class="table-outreach" data-outreach-id="${escapeHtml(lead.id)}" aria-label="Outreach status for ${escapeHtml(lead.name)}">${["Not contacted","Contacted","Follow-up","Replied","Won","Not interested"].map(value=>'<option '+((lead.outreachStatus||"Not contacted")===value?"selected":"")+'>'+value+'</option>').join("")}</select></td>
      <td><button class="table-action" data-open-lead="${escapeHtml(lead.id)}">Open →</button></td>
    </tr>`).join("");
  renderLeadPagination(pages);
}


function normaliseContactPhone(value) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) digits = "234" + digits.slice(1);
  if (digits.startsWith("2340") && digits.length === 14) digits = "234" + digits.slice(4);
  return digits;
}

function isOutreachCompleted(lead, channel = state.outreachChannel) {
  return (lead.outreachHistory || []).some((item) => item.channel === channel && item.action === "marked_sent");
}
function outreachSelected() {
  return state.leads.filter((lead) => state.selectedLeadIds.has(lead.id) && !isOutreachCompleted(lead));
}
function createOutreachDraft(lead, channel) {
  const name = lead.name || "your team";
  const industry = (lead.industry || "business").toLowerCase();
  const place = lead.city ? " in " + lead.city : "";
  if (channel === "email") return {
    subject: "A business growth introduction for " + name,
    body: "Hello " + name + " team,\n\nI am reaching out from CroppTech, a commerce-driven technology and business company. We work with businesses to strengthen their digital presence, improve how they connect with customers and identify practical opportunities for growth.\n\nI came across " + name + ", a " + industry + " business" + place + ", and thought it may be useful to introduce CroppTech and the services we offer. We would welcome the opportunity to understand your current priorities and explore whether CroppTech could support your next stage of growth.\n\nWould you be available for a brief introductory conversation? You can reply directly to this email, message us on WhatsApp, or message either of our WhatsApp numbers below.\n\nCroppTech contact details:\nEmail: cropptechnologieswithcommerce@gmail.com\nWhatsApp: +234 906 841 7314 (https://wa.me/2349068417314)\nWhatsApp: +234 902 185 1554 (https://wa.me/2349021851554)\nWebsite: https://cropptech.vercel.app/\n\nKind regards,\nBusiness Development Team\nCroppTech"
  };
  if (channel === "whatsapp") return {
    subject: "",
    body: "Hello " + name + " team! I am reaching out from CroppTech, a commerce-driven technology and business company. We help businesses strengthen their digital presence and explore practical growth opportunities. I came across your " + industry + " business" + place + " and wanted to introduce CroppTech and see whether our services could support your goals. Would you be open to a brief conversation? You can reply directly here on WhatsApp, email us at cropptechnologieswithcommerce@gmail.com, or reach us on WhatsApp at +234 902 185 1554 (https://wa.me/2349021851554). You can also learn more at https://cropptech.vercel.app/.\n\nBusiness Development Team\nCroppTech\nCroppTech contact: cropptechnologieswithcommerce@gmail.com | WhatsApp: +234 906 841 7314 (https://wa.me/2349068417314) | +234 902 185 1554 (https://wa.me/2349021851554)"
  };
  return { subject: "", body: "" };
}
function renderOutreach() {
  const query = ($("#outreachSearch").value || "").trim().toLowerCase();
  const matches = state.leads.filter((lead) => [lead.name, lead.city, lead.industry].some((value) => String(value || "").toLowerCase().includes(query)));
  const visible = matches.filter((lead) => state.outreachView === "completed" ? isOutreachCompleted(lead) : !isOutreachCompleted(lead));
  const selected = outreachSelected();
  const completed = (channel) => state.leads.filter((lead) => isOutreachCompleted(lead, channel)).length;
  $("#outreachMetrics").innerHTML = "<article><span>Selected prospects</span><strong>" + selected.length + "</strong></article><article><span>With public email</span><strong>" + state.leads.filter((lead) => lead.publicEmail || (lead.emailCandidates || []).length).length + "</strong></article><article><span>With phone number</span><strong>" + state.leads.filter((lead) => lead.phone || (lead.contactCandidates || []).length).length + "</strong></article><article><span>Emails marked sent</span><strong>" + completed("email") + "</strong></article><article><span>WhatsApp messages marked sent</span><strong>" + completed("whatsapp") + "</strong></article>";
  $$(".outreach-view-tab").forEach((button) => {
    const active = button.dataset.outreachView === state.outreachView;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  const pageLeads = visible.slice(0, state.outreachLimit);
  const moreButton = visible.length > pageLeads.length ? '<button type="button" class="outreach-load-more" data-outreach-more>Show next ' + Math.min(100, visible.length - pageLeads.length) + ' (' + (visible.length - pageLeads.length).toLocaleString() + ' remaining)</button>' : "";
  $("#outreachList").innerHTML = visible.length ? pageLeads.map((lead) => '<label class="outreach-prospect"><input type="checkbox" data-outreach-select="' + escapeHtml(lead.id) + '" ' + (state.selectedLeadIds.has(lead.id) && state.outreachView === "pending" ? "checked" : "") + (state.outreachView === "completed" ? " disabled" : "") + '><span><strong>' + escapeHtml(lead.name) + '</strong><small>' + escapeHtml(lead.industry) + ' · ' + escapeHtml(lead.city) + '</small><small>' + (lead.publicEmail ? "Email available" : "No email") + ' · ' + ((lead.phone || (lead.contactCandidates || []).length) ? "Phone available" : "No phone") + '</small></span></label>').join("") + moreButton : '<div class="empty-state">' + (state.outreachView === "completed" ? "No completed prospects for this channel yet." : "No pending prospects match your search.") + '</div>';
  if (visible.length) $("#outreachList").insertAdjacentHTML("afterbegin", '<div class="outreach-result-count">' + (state.outreachView === "completed" ? "Completed" : "Pending") + ': showing ' + pageLeads.length.toLocaleString() + ' of ' + visible.length.toLocaleString() + ' prospects</div>');
  $("#selectOutreachVisible").hidden = state.outreachView === "completed";
  $("#clearOutreachSelection").hidden = state.outreachView === "completed";
  $("#outreachSelectionCount").textContent = selected.length + " selected";
  if (!selected.length) {
    state.outreachIndex = 0;
    $("#previewPosition").textContent = "No prospect selected";
    $("#previewRecipient").innerHTML = "<strong>Select a prospect</strong><small>" + (state.outreachView === "completed" ? "Completed businesses are kept in the Completed list." : "Choose businesses from the pending list.") + "</small>";
    $("#draftTo").value = ""; $("#draftSubject").value = ""; $("#draftBody").value = "";
    $("#openCommunication").disabled = true; $("#markCommunication").disabled = true;
    return;
  }
  state.outreachIndex = Math.min(state.outreachIndex, selected.length - 1);
  const lead = selected[state.outreachIndex];
  const draft = createOutreachDraft(lead, state.outreachChannel);
  const phone = lead.phone || (lead.contactCandidates || [])[0] || "";
  $("#previewPosition").textContent = (state.outreachIndex + 1) + " of " + selected.length;
  $("#previewRecipient").innerHTML = "<strong>" + escapeHtml(lead.name) + "</strong><small>" + escapeHtml(lead.city) + " · " + escapeHtml(lead.industry) + "</small>";
  $("#emailFields").hidden = state.outreachChannel !== "email";
  $("#draftTo").value = lead.publicEmail || "";
  $("#draftSubject").value = draft.subject;
  $("#draftBody").value = draft.body;
  $("#openCommunication").disabled = state.outreachChannel === "email" ? !lead.publicEmail : !phone;
  $("#markCommunication").disabled = state.outreachChannel === "email" ? !lead.publicEmail : !phone;
  const notices = { email: "Gmail opens with the recipient, subject and message filled in. Review and press Send yourself.", whatsapp: "WhatsApp opens with the prospect number and message prepared. You must press Send in WhatsApp." };
  $("#channelNotice").textContent = notices[state.outreachChannel];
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

const opportunityRecommendations = (lead) => {
  const kind = String(lead.industry || "").toLowerCase();
  const items = [];
  const add = (gap, service, reason) => items.push({gap,service,reason});
  if (!lead.website && !lead.verifiedWebsite) add("No website is recorded in the map listing","Website design and development","Verify the business online first; a website may improve credibility and make services easier to discover.");
  if (!lead.facebook && !lead.instagram && !lead.linkedin && !lead.tiktok) add("No social profile is recorded in this directory","Digital presence and social media setup","Search the business name on relevant platforms before concluding it has no social presence.");
  if (/restaurant|food|cafe|hotel|accommodation/.test(kind)) add("Online ordering or booking journey may be worth reviewing","Ordering, booking or enquiry system","Ask how customers currently place orders or make bookings.");
  else if (/school|college|education/.test(kind)) add("Admissions information and enquiries may be handled manually","School website and admissions enquiry system","Review the current admissions process before proposing a solution.");
  else if (/clinic|medical|health|dental|pharmacy|hospital/.test(kind)) add("Appointment information may be difficult to access online","Healthcare website and appointment enquiry system","Confirm current booking processes and applicable requirements.");
  else if (/real estate|property/.test(kind)) add("Property listings and enquiries may be spread across channels","Property listing website and lead management","Review existing listing channels and enquiry handling.");
  else if (/retail|fashion|clothes|electronics|furniture|shop/.test(kind)) add("Customers may have limited ways to browse products remotely","E-commerce website or online catalogue","Check whether the business already sells through social commerce or marketplaces.");
  else add("Online visibility and customer enquiry routes should be reviewed","Business website, digital marketing or automation","Ask how the business currently attracts and manages customers.");
  return items;
};

function renderDetailTab(tab = "overview") {
  const lead = state.currentLead;
  if (!lead) return;
  const tabs = [["overview","Overview"],["presence","Digital presence"],["opportunities","Opportunity analysis"],["services","Recommended services"],["notes","Research notes"],["history","Outreach history"]];
  const recommendations = opportunityRecommendations(lead);
  let content = "";
  if (tab === "overview") {
    const rows = [["Category",lead.industry],["Address",lead.address],["City",lead.city],["Phone",lead.phone],["Extracted phone candidates",(lead.contactCandidates || []).join(", ")],["Public email",lead.publicEmail],["Extracted email candidates",(lead.emailCandidates || []).join(", ")],["Opening hours",lead.openingHours]];
    content = '<section class="detail-section"><h3>BUSINESS INFORMATION</h3>' + rows.map(row => '<div class="detail-field"><span>'+escapeHtml(row[0])+'</span><span>'+escapeHtml(row[1] || "Not recorded")+'</span></div>').join("") + '<p class="detail-description">'+escapeHtml(lead.businessDescription || ("Directory classification: "+(lead.industry || "Business")+". A verified description has not yet been added. Research its actual products and services before outreach."))+'</p></section><section class="detail-section"><h3>ONLINE PROFILES & SOURCES</h3><div class="detail-links">'+(lead.website?'<a target="_blank" rel="noreferrer" href="'+escapeHtml(lead.website)+'">Website ↗</a>':"")+(lead.facebook?'<a target="_blank" rel="noreferrer" href="'+escapeHtml(lead.facebook)+'">Facebook ↗</a>':"")+(lead.instagram?'<a target="_blank" rel="noreferrer" href="'+escapeHtml(lead.instagram)+'">Instagram ↗</a>':"")+(lead.linkedin?'<a target="_blank" rel="noreferrer" href="'+escapeHtml(lead.linkedin)+'">LinkedIn ↗</a>':"")+(lead.tiktok?'<a target="_blank" rel="noreferrer" href="'+escapeHtml(lead.tiktok)+'">TikTok ↗</a>':"")+'<a target="_blank" rel="noreferrer" href="'+escapeHtml(lead.osmUrl || "#")+'">OpenStreetMap source ↗</a></div></section>';
  } else if (tab === "presence") {
    content = '<section class="detail-section"><h3>DIGITAL PRESENCE REVIEW</h3><div class="detail-field"><span>Website in map data</span><span>'+(lead.website?"Recorded":"Not recorded — verify independently")+'</span></div><div class="detail-field"><span>Website verification</span><span>'+(lead.verifiedWebsite?"Yes":"Not yet")+'</span></div><div class="detail-field"><span>Public email</span><span>'+(lead.publicEmail?"Available":"Not recorded")+'</span></div><div class="detail-field"><span>Social profiles recorded</span><span>'+[lead.facebook&&"Facebook",lead.instagram&&"Instagram",lead.linkedin&&"LinkedIn",lead.tiktok&&"TikTok"].filter(Boolean).join(", ")+'</span></div><p class="detail-muted">These are directory-data observations, not a live audit of the business website, search ranking or social activity. Verify before treating an item as a weakness.</p><label class="detail-label">Verified website<input class="detail-wide-input" id="verifiedWebsiteInput" type="url" placeholder="https://example.com" value="'+escapeHtml(lead.verifiedWebsite || "")+'"></label><button class="button button-red" id="saveWebsite" type="button">Save website</button></section>';
  } else if (tab === "opportunities") {
    content = '<section class="detail-section"><h3>POTENTIAL BUSINESS GAPS</h3><p class="detail-muted">These are research prompts inferred from category and directory fields, not confirmed shortcomings.</p><div class="opportunity-list">'+recommendations.map((item,i)=>'<article class="opportunity-card"><b class="opportunity-number">'+(i+1)+'</b><div><strong>'+escapeHtml(item.gap)+'</strong><p>'+escapeHtml(item.reason)+'</p><span class="opportunity-service">Possible service: '+escapeHtml(item.service)+'</span></div></article>').join("")+'</div></section>';
  } else if (tab === "services") {
    const services = [...new Set(recommendations.map(item=>item.service))];
    content = '<section class="detail-section"><h3>SERVICE FIT</h3><p class="detail-muted">Select services worth exploring after verifying the business needs.</p><div class="service-check-list">'+services.map(service=>'<label><input type="checkbox" name="recommendedServices" value="'+escapeHtml(service)+'" '+((lead.recommendedServices || []).includes(service)?"checked":"")+'><span><strong>'+escapeHtml(service)+'</strong><small>Potential fit — discuss needs before making a proposal.</small></span></label>').join("")+'</div><label class="detail-label">Service rationale<textarea id="serviceRationale" class="detail-wide-textarea" placeholder="Record verified needs and why this service may help…">'+escapeHtml(lead.serviceRationale || "")+'</textarea></label><button class="button button-red" id="saveOpportunity" type="button">Save service assessment</button></section>';
  } else if (tab === "history") {
    const history = [...(lead.outreachHistory || [])].reverse();
    content = '<section class="detail-section"><h3>OUTREACH ACTIVITY</h3>' + (history.length ? history.map((item) => '<div class="detail-field"><span>'+escapeHtml(item.channel.toUpperCase())+' · '+escapeHtml(item.action.replace(/_/g," "))+'</span><span>'+escapeHtml(new Date(item.at).toLocaleString())+'</span></div>').join("") : '<p class="detail-muted">No outreach activity has been recorded for this prospect yet.</p>') + '</section>';
  } else {
    content = '<section class="detail-section"><h3>RESEARCH NOTES</h3><label class="detail-confirm"><input type="checkbox" id="activeBusinessInput" '+(lead.activeBusiness===true?"checked":"")+'><span><strong>Confirmed active business</strong><small>Tick only after checking a reliable, recent source or contacting the business.</small></span></label><label class="detail-label">Verified business description<textarea id="businessDescriptionInput" class="detail-wide-textarea" placeholder="What does the business actually do? Add only verified information…">'+escapeHtml(lead.businessDescription || "")+'</textarea></label><label class="detail-label">Research notes<textarea id="researchNotesInput" class="detail-wide-textarea" placeholder="Decision maker, evidence, questions to ask, follow-up date…">'+escapeHtml(lead.notes || "")+'</textarea></label><label class="detail-label">Qualification<select id="qualificationInput">'+["New","Researching","Qualified","Not a fit"].map(v=>'<option '+((lead.qualification||"New")===v?"selected":"")+'>'+v+'</option>').join("")+'</select></label><label class="detail-label">Outreach status<select id="outreachStatusInput">'+["Not contacted","Contacted","Follow-up","Replied","Won","Not interested"].map(v=>'<option '+((lead.outreachStatus||"Not contacted")===v?"selected":"")+'>'+v+'</option>').join("")+'</select></label><button class="button button-red" id="saveResearch" type="button">Save research and tracking</button></section><p class="fine-print">Save relevant information supported by reliable sources.</p>';
  }
  $("#detailContent").innerHTML = '<h2 class="detail-title" id="detailName">'+escapeHtml(lead.name)+'</h2><p class="detail-subtitle">'+escapeHtml(lead.industry)+' · '+escapeHtml(lead.city)+', Nigeria</p><div class="detail-tabs" role="tablist">'+tabs.map(([id,label])=>'<button type="button" class="detail-tab '+(id===tab?"active":"")+'" data-detail-tab="'+id+'">'+label+'</button>').join("")+'</div><div class="detail-tab-panel">'+content+'</div>';
}

function openDetail(id) {
  const lead = state.leads.find(item=>item.id===id) || state.filtered.find(item=>item.id===id);
  if (!lead) return;
  state.currentLead = lead;
  renderDetailTab("overview");
  $("#detailBackdrop").hidden = false;
}

async function updateCurrentLead(payload) {
  const lead = state.currentLead;
  if (!lead) return;
  try {
    const result = await api("/api/leads/" + encodeURIComponent(lead.id), {method:"PATCH",body:JSON.stringify(payload)});
    const index = state.leads.findIndex(item=>item.id===lead.id);
    if (index>=0) state.leads[index]=result.lead;
    state.currentLead=result.lead;
    const tab=document.querySelector(".detail-tab.active")?.dataset.detailTab || "overview";
    renderDetailTab(tab);
    renderRecent();
    if ($("#page-leads").classList.contains("active")) await loadLeads();
    if ($("#page-pipeline").classList.contains("active")) renderPipeline();
    toast("Business profile updated.");
  } catch(error) { toast(error.message); }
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
    state.scan = data.scan || { discovered: 0 };
    renderSummary();
    updateScanStatus(data.scan);
    const leads = await api("/api/leads");
    state.leads = leads.leads;
    state.leadsLoaded = true;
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
  $$(".nav-link, .mobile-nav-link").forEach((link) => link.addEventListener("click", () => showPage(link.dataset.page)));
  let positionSaveTimer;
  window.addEventListener("scroll", () => {
    clearTimeout(positionSaveTimer);
    positionSaveTimer = setTimeout(saveWorkspacePosition, 180);
  }, { passive: true });
  window.addEventListener("pagehide", saveWorkspacePosition);
  $$("[data-goto]").forEach((button) => button.addEventListener("click", () => showPage(button.dataset.goto)));
  ["#topScan", "#discoveryScan", "#openCityPicker"].forEach((selector) => $(selector).addEventListener("click", openScanModal));
  $("#mobileMenu").addEventListener("click", () => $("#sidebar").classList.contains("open") ? closeMobileSidebar() : openMobileSidebar());
  $("#sidebarScrim").addEventListener("click", closeMobileSidebar);
  document.addEventListener("keydown", (event) => { if(event.key==="Escape") closeMobileSidebar(); });
  $("#selectAllCities").addEventListener("click", () => { $$("#cityGrid input").forEach((input) => input.checked = true); updateSelectedCityCount(); });
  $("#clearCities").addEventListener("click", () => { $$("#cityGrid input").forEach((input) => input.checked = false); updateSelectedCityCount(); });
  $("#cityGrid").addEventListener("change", updateSelectedCityCount);
  $("#runScan").addEventListener("click", startScan);
  $$("[data-close]").forEach((button) => button.addEventListener("click", () => { $("#" + button.dataset.close).hidden = true; }));
  $("#closeDetail").addEventListener("click", () => $("#detailBackdrop").hidden = true);
  $("#detailBackdrop").addEventListener("click", (event) => { if (event.target === $("#detailBackdrop")) $("#detailBackdrop").hidden = true; });
  $("#detailContent").addEventListener("click", async (event) => {
    const tab=event.target.closest("[data-detail-tab]");
    if(tab) return renderDetailTab(tab.dataset.detailTab);
    if(event.target.closest("#saveWebsite")) await updateCurrentLead({verifiedWebsite:$("#verifiedWebsiteInput").value});
    if(event.target.closest("#saveResearch")) await updateCurrentLead({businessDescription:$("#businessDescriptionInput").value,notes:$("#researchNotesInput").value,qualification:$("#qualificationInput").value,outreachStatus:$("#outreachStatusInput").value,activeBusiness:$("#activeBusinessInput").checked});
    if(event.target.closest("#saveOpportunity")) await updateCurrentLead({recommendedServices:$('input[name="recommendedServices"]:checked').map(input=>input.value),serviceRationale:$("#serviceRationale").value});
  });
  $("#leadsTable").addEventListener("change", async (event) => {
    const rowCheck = event.target.closest("[data-select-lead]");
    if (rowCheck) {
      if (rowCheck.checked) state.selectedLeadIds.add(rowCheck.dataset.selectLead);
      else state.selectedLeadIds.delete(rowCheck.dataset.selectLead);
      updateLeadSelectionUI();
      return;
    }
    const select = event.target.closest("[data-outreach-id]");
    if (!select) return;
    select.disabled = true;
    try {
      const result = await api("/api/leads/" + encodeURIComponent(select.dataset.outreachId), {method:"PATCH", body:JSON.stringify({outreachStatus:select.value})});
      const index = state.leads.findIndex(item=>item.id===result.lead.id);
      if(index>=0) state.leads[index]=result.lead;
      const filteredIndex = state.filtered.findIndex(item=>item.id===result.lead.id);
      if(filteredIndex>=0) state.filtered[filteredIndex]=result.lead;
      toast("Outreach status updated.");
    } catch(error) { toast(error.message); await loadLeads(); }
    finally { select.disabled = false; }
  });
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
  ["#searchInput", "#cityFilter", "#industryFilter", "#qualificationFilter", "#outreachFilter", "#emailOnly"].forEach((selector) => {
    $(selector).addEventListener(selector === "#searchInput" ? "input" : "change", () => loadLeads().catch((error) => toast(error.message)));
  });
  const toggleVisibleSelection = (checked) => {
    state.filtered.forEach((lead) => checked ? state.selectedLeadIds.add(lead.id) : state.selectedLeadIds.delete(lead.id));
    renderLeads();
  };
  $("#selectVisibleLeads").addEventListener("change", (event) => toggleVisibleSelection(event.target.checked));
  $("#selectAllLeadRows").addEventListener("change", (event) => {
    const offset=(state.leadPage-1)*state.leadPageSize;
    state.filtered.slice(offset,offset+state.leadPageSize).forEach(lead=>event.target.checked?state.selectedLeadIds.add(lead.id):state.selectedLeadIds.delete(lead.id));
    renderLeads();
  });
  $("#leadPagination").addEventListener("click",event=>{const button=event.target.closest("[data-lead-page]");if(!button||button.disabled)return;state.leadPage+=button.dataset.leadPage==="next"?1:-1;renderLeads();});
  $("#clearLeadSelection").addEventListener("click", () => { state.selectedLeadIds.clear(); renderLeads(); });

  $$(".outreach-view-tab").forEach((button) => button.addEventListener("click", () => {
    state.outreachView = button.dataset.outreachView;
    state.outreachLimit = 100;
    renderOutreach();
  }));
  $("#outreachList").addEventListener("click", (event) => {
    if (!event.target.closest("[data-outreach-more]")) return;
    state.outreachLimit += 100;
    renderOutreach();
  });
  $("#outreachList").addEventListener("change", (event) => {
    const check = event.target.closest("[data-outreach-select]");
    if (!check || state.outreachView === "completed") return;
    if (check.checked) state.selectedLeadIds.add(check.dataset.outreachSelect);
    else state.selectedLeadIds.delete(check.dataset.outreachSelect);
    renderOutreach();
  });
  $("#outreachSearch").addEventListener("input", () => { state.outreachLimit = 100; renderOutreach(); });
  $("#selectOutreachVisible").addEventListener("click", () => {
    const q = ($("#outreachSearch").value || "").trim().toLowerCase();
    state.leads.filter((lead) => !isOutreachCompleted(lead) && [lead.name, lead.city, lead.industry].some((value) => String(value || "").toLowerCase().includes(q))).slice(0, state.outreachLimit).forEach((lead) => state.selectedLeadIds.add(lead.id));
    renderOutreach();
  });
  $("#clearOutreachSelection").addEventListener("click", () => { state.selectedLeadIds.clear(); renderOutreach(); });
  $$(".channel-tab").forEach((button) => button.addEventListener("click", () => {
    state.outreachChannel = button.dataset.channel;
    state.outreachLimit = 100;
    $$(".channel-tab").forEach((tab) => tab.classList.toggle("active", tab === button));
    renderOutreach();
  }));
  $("#previewPrevious").addEventListener("click", () => { const n = outreachSelected().length; if (n) { state.outreachIndex = (state.outreachIndex - 1 + n) % n; renderOutreach(); } });
  $("#previewNext").addEventListener("click", () => { const n = outreachSelected().length; if (n) { state.outreachIndex = (state.outreachIndex + 1) % n; renderOutreach(); } });
  $("#regenerateDraft").addEventListener("click", renderOutreach);
  $("#refreshOutreach").addEventListener("click", async () => { const data = await api("/api/leads"); state.leads = data.leads; state.leadsLoaded = true; renderOutreach(); toast("Prospects refreshed."); });
  $("#refreshLeads").addEventListener("click", async () => { try { await loadLeads(true); toast("Prospects refreshed."); } catch(error) { toast(error.message); } });
  $("#openCommunication").addEventListener("click", async () => {
    const lead = outreachSelected()[state.outreachIndex]; if (!lead) return;
    const body = $("#draftBody").value;
    const subject = $("#draftSubject").value;
    const phone = lead.phone || (lead.contactCandidates || [])[0] || "";
    if (state.outreachChannel === "email") {
      const mailtoUri = "mailto:" + encodeURIComponent(lead.publicEmail || "") +
        "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
      const isAndroid = /Android/i.test(navigator.userAgent);
      if (isAndroid) {
        // Use Android's SENDTO action with a real mailto data URI.
        // The previous googlegmail://co route opened Gmail's inbox instead
        // of reliably passing the recipient and draft fields to Compose.
        const gmailIntent = "intent:" + mailtoUri +
          "#Intent;scheme=mailto;package=com.google.android.gm;" +
          "action=android.intent.action.SENDTO;end";
        window.location.href = gmailIntent;
      } else {
        // On desktop, open Gmail's web compose directly rather than relying
        // on the operating system having a mailto handler configured.
        const gmailParams = new URLSearchParams({
          view: "cm",
          fs: "1",
          to: lead.publicEmail || "",
          su: subject,
          body
        });
        window.open("https://mail.google.com/mail/u/0/?" + gmailParams.toString(), "_blank", "noopener,noreferrer");
      }
    } else if (state.outreachChannel === "whatsapp") {
      if (normaliseContactPhone(phone).length < 8) return toast("A usable contact detail is not available for this channel.");
      window.open("https://wa.me/" + normaliseContactPhone(phone) + "?text=" + encodeURIComponent(body), "_blank", "noopener");
    } else {
      return toast("Choose a communication channel first.");
    }
    await api("/api/leads/" + encodeURIComponent(lead.id) + "/activity", { method: "POST", body: JSON.stringify({ channel: state.outreachChannel, action: "opened" }) });
    toast(state.outreachChannel === "email" ? "Opening the Gmail app…" : "WhatsApp opened.");
  });
  $("#markCommunication").addEventListener("click", async () => {
    const lead = outreachSelected()[state.outreachIndex]; if (!lead) return;
    const action = "marked_sent";
    await api("/api/leads/" + encodeURIComponent(lead.id) + "/activity", { method: "POST", body: JSON.stringify({ channel: state.outreachChannel, action, note: "Manually confirmed by user." }) });
    await api("/api/leads/" + encodeURIComponent(lead.id), { method: "PATCH", body: JSON.stringify({ outreachStatus: "Contacted" }) });
    const index = state.leads.findIndex((item) => item.id === lead.id);
    if (index >= 0) state.leads[index] = { ...state.leads[index], outreachStatus: "Contacted" };
    toast("Activity recorded. Move to the next prospect.");
    state.selectedLeadIds.delete(lead.id);
    state.outreachIndex = Math.min(state.outreachIndex, Math.max(0, outreachSelected().length - 1));
    renderOutreach();
  });
  $("#extractSelected").addEventListener("click", async () => {
    const selected = outreachSelected().filter((lead) => lead.verifiedWebsite || lead.website);
    if (!selected.length) return toast("Select prospects with a recorded website first.");
    const output = []; const button = $("#extractSelected"); button.disabled = true;
    $("#extractionResults").textContent = "Checking selected public business websites…";
    try {
      for (const lead of selected) {
        try {
          const result = await api("/api/leads/" + encodeURIComponent(lead.id) + "/extract-contacts", { method: "POST", body: JSON.stringify({}) });
          const i = state.leads.findIndex((item) => item.id === lead.id); if (i >= 0) state.leads[i] = result.lead;
          output.push("<div class='extraction-result'><strong>" + escapeHtml(lead.name) + "</strong><span>" + result.foundPhones.length + " phone(s), " + result.foundEmails.length + " email(s) found</span>" + result.foundPhones.map((v) => "<small>Unverified phone candidate: " + escapeHtml(v) + "</small>").join("") + result.foundEmails.map((v) => "<small>Unverified email candidate: " + escapeHtml(v) + "</small>").join("") + result.sources.map((v) => "<small>Source: <a href='" + escapeHtml(v) + "' target='_blank' rel='noreferrer'>" + escapeHtml(v) + "</a></small>").join("") + (result.errors.length ? "<small>Some pages could not be checked: " + escapeHtml(result.errors.join(" · ")) + "</small>" : "") + "</div>");
        } catch (error) { output.push("<div class='extraction-result'><strong>" + escapeHtml(lead.name) + "</strong><small>" + escapeHtml(error.message) + "</small></div>"); }
      }
      $("#extractionResults").innerHTML = output.join("");
      renderOutreach();
      toast("Contact lookup finished. Review each source before using a number.");
    } finally { button.disabled = false; }
  });

  $("#openExport").addEventListener("click", () => {
    $("#exportScope option[value=selected]").textContent = `Selected prospects (${state.selectedLeadIds.size})`;
    $("#exportScope").value = state.selectedLeadIds.size ? "selected" : "filtered";
    $("#exportModal").hidden = false;
  });
  $("#exportAllFields").addEventListener("click", () => { $$("#exportFields input").forEach(input=>input.checked=true); });
  $("#exportClearFields").addEventListener("click", () => { $$("#exportFields input").forEach(input=>input.checked=false); });
  $("#exportRun").addEventListener("click", async () => {
    const fields = $$("#exportFields input:checked").map((input) => input.value);
    if (!fields.length) return toast("Choose at least one field.");
    const scope = $("#exportScope").value;
    const ids = scope === "selected" ? [...state.selectedLeadIds] : scope === "filtered" ? state.filtered.map((lead) => lead.id) : null;
    if (scope === "selected" && !ids.length) return toast("Select at least one prospect first.");
    if (scope === "filtered" && !ids.length) return toast("There are no filtered prospects to export.");
    const format = $("#exportFormat").value;
    const button = $("#exportRun");
    button.disabled = true;
    try {
      const response = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, fields, ids })
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Export failed.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = format === "json" ? "cropptech-prospects.json" : format === "pdf" ? "cropptech-prospects.pdf" : "cropptech-prospects.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      $("#exportModal").hidden = true;
      toast("Downloaded " + (ids ? ids.length : state.leads.length) + " prospect(s) as " + format.toUpperCase() + ".");
    } catch (error) {
      toast(error.message);
    } finally {
      button.disabled = false;
    }
  });
  $("#hideScanStatus").addEventListener("click", () => {
    $("#scanStatus").hidden = true;
    $("#scanStatus").dataset.dismissed = "1";
  });
}

function showWorkspaceDataError(message, onRetry) {
  let banner = $("#workspaceDataError");
  if (!banner) {
    banner = document.createElement("section");
    banner.id = "workspaceDataError";
    banner.className = "workspace-data-error";
    banner.setAttribute("role", "alert");
    const shell = document.querySelector(".main-area");
    const topbar = document.querySelector(".topbar");
    shell.insertBefore(banner, topbar ? topbar.nextSibling : shell.firstChild);
  }
  banner.replaceChildren();
  const copy = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = "Your workspace is connected, but its data did not finish loading.";
  const detail = document.createElement("p");
  detail.textContent = message || "Please check your connection and try again.";
  copy.append(title, detail);
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "button button-red";
  retry.textContent = "Retry database connection";
  retry.addEventListener("click", async () => {
    retry.disabled = true;
    retry.textContent = "Retrying…";
    try {
      await onRetry();
      banner.remove();
    } catch (error) {
      detail.textContent = error.message || "The database request failed. Please try again.";
      retry.disabled = false;
      retry.textContent = "Retry database connection";
    }
  });
  banner.append(copy, retry);
}

async function init() {
  let authenticated = false;
  let canLeads = false;
  let canCareer = false;
  const loadWorkspaceData = async () => {
    if (canLeads) {
      const [config] = await Promise.all([api("/api/config")]);
      state.config = config;
      await loadHome();
      populateFilters();
    }
    if (canCareer) await careerLoad();
    if (window.lucide) window.lucide.createIcons();
  };

  try {
    bindEvents();
    const session = await api("/api/auth/session");
    if (!session.user || !session.access?.active) {
      window.location.replace("/auth.html");
      return;
    }
    authenticated = true;
    let savedPosition = null;
    try { savedPosition = JSON.parse(localStorage.getItem("cropptech-workspace-position") || "null"); } catch {}
    const isOwner = session.access.role === "owner";
    const canManageUsers = ["owner", "administrator"].includes(session.access.role);
    canLeads = isOwner || ["read", "manage"].includes(session.access.lead_access);
    canCareer = isOwner || ["read", "manage"].includes(session.access.career_access);
    if (manageUsersButton) manageUsersButton.hidden = !canManageUsers;
    const mobileBottomNav = document.querySelector(".mobile-bottom-nav");
    if (mobileBottomNav) mobileBottomNav.hidden = !canLeads;
    if (!canLeads && !canCareer) {
      toast("Your account has no workspace access. Contact the administrator.");
      window.location.replace("/auth.html");
      return;
    }
    document.querySelectorAll('[data-page="discover"],[data-page="leads"],[data-page="pipeline"],[data-page="outreach"]').forEach(node => { node.hidden = !canLeads; });
    document.querySelectorAll('[data-page="career"]').forEach(node => { node.hidden = !canCareer; });
    const careerNavLabel = document.querySelector(".nav-divider-label");
    if (careerNavLabel) careerNavLabel.hidden = !canCareer;
    const topScan = document.querySelector("#topScan");
    if (topScan) topScan.hidden = !canLeads;
    const switcher = document.querySelector(".overview-switcher");
    if (switcher) switcher.hidden = !(canLeads && canCareer);
    const businessPanel = document.querySelector("#overview-business");
    const careerPanel = document.querySelector("#overview-career");
    if (businessPanel) businessPanel.hidden = !canLeads;
    if (careerPanel) careerPanel.hidden = !canCareer || canLeads;
    if (!canLeads) {
      const businessSwitch = document.querySelector('[data-overview-structure="business"]');
      if (businessSwitch) businessSwitch.hidden = true;
      showPage("overview");
    }
    const allowedPages = canLeads ? ["overview", "discover", "leads", "pipeline", "outreach"] : ["overview", "career"];
    const restorePage = savedPosition?.page && allowedPages.includes(savedPosition.page) ? savedPosition.page : (!canLeads && canCareer ? "career" : "overview");
    showPage(restorePage);
    document.body.classList.remove("auth-pending");
    try {
      await loadWorkspaceData();
      if (savedPosition && restorePage === savedPosition.page) {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          window.scrollTo(0, Math.max(0, Number(savedPosition.scrollY) || 0));
          saveWorkspacePosition();
        }));
      }
    } catch (error) {
      console.error("[Workspace data loading]", error);
      showWorkspaceDataError(error.message, loadWorkspaceData);
    }
  } catch (error) {
    console.error("[Workspace initialization]", error);
    if (!authenticated) {
      toast(error.message || "Could not validate your session. Please sign in again.");
      window.location.replace("/auth.html");
      return;
    }
    document.body.classList.remove("auth-pending");
    showWorkspaceDataError(error.message, loadWorkspaceData);
  }
}

init();
