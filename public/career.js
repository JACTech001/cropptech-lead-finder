const careerState = { opportunities: [], saved: [], applications: [], profile: {}, activeTab: "jobs", selectedJobIds: new Set(), visibleJobs: [], selectedApplicationIds: new Set(), loaded: false };
let careerLoadPromise = null;
const career$ = (selector) => document.querySelector(selector);
const careerEscape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function careerApi(url, options={}) {
  const response = await fetch(url, { ...options, headers: { "Content-Type":"application/json", ...(options.headers||{}) } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Career workspace request failed.");
  return data;
}
async function careerPersist() {
  await careerApi("/api/career/data", { method:"POST", body:JSON.stringify({ saved:careerState.saved, applications:careerState.applications, profile:careerState.profile }) });
}
function careerShowTab(tab) {
  careerState.activeTab = tab;
  document.querySelectorAll(".career-tab").forEach((button) => button.classList.toggle("active", button.dataset.careerTab === tab));
  document.querySelectorAll(".career-panel").forEach((panel) => panel.classList.toggle("active", panel.id === "career-" + tab));
  if (tab === "applications") careerRenderApplications();
  if (tab === "jobs") careerRenderJobs();
}
function careerClassify(job) {
  const text = (job.title + " " + job.description + " " + job.tags.join(" ")).toLowerCase();
  if (/cyber|security|penetration|soc analyst|infosec/.test(text)) return "security";
  if (/data|database|sql|analyst|business intelligence/.test(text)) return "data";
  if (/support|help desk|helpdesk|it technician|technical support/.test(text)) return "support";
  if (/devops|cloud|site reliability|sre|infrastructure/.test(text)) return "devops";
  if (/design|ux|ui/.test(text)) return "design";
  return "software";
}
function careerMatchScore(job) {
  const skills = String(careerState.profile.skills || "").split(",").map((item)=>item.trim().toLowerCase()).filter((item)=>item.length>1);
  if (!skills.length) return null;
  const haystack = [job.title,job.description,job.company,...job.tags].join(" ").toLowerCase();
  const hits = skills.filter((skill)=>haystack.includes(skill));
  return Math.round((hits.length / Math.min(skills.length, 8)) * 100);
}
function careerRenderJobs() {
  const q = (career$("#careerSearch").value || "").trim().toLowerCase();
  const type = career$("#careerType").value;
  const remote = career$("#careerRemote").value;
  const level = career$("#careerLevel").value;
  const rows = careerState.opportunities.filter((job) => {
    const text = [job.title,job.company,job.location,job.description,...job.tags].join(" ").toLowerCase();
    return (!q || text.includes(q)) && (!type || careerClassify(job) === type) && (remote !== "remote" || job.remote) && (level !== "entry" || /junior|entry|graduate|intern|associate|trainee/i.test(job.title + " " + job.description));
  });
  careerState.visibleJobs = rows;
  career$("#careerSelectionCount").textContent = careerState.selectedJobIds.size + " selected";
  const selectedVisible = rows.filter((job)=>careerState.selectedJobIds.has(job.id)).length;
  career$("#careerSelectVisible").checked = rows.length > 0 && selectedVisible === rows.length;
  career$("#careerSelectVisible").indeterminate = selectedVisible > 0 && selectedVisible < rows.length;
  career$("#careerJobList").innerHTML = rows.length ? rows.map((job) => {
    const saved = careerState.saved.some((item) => item.id === job.id);
    const snippet = job.description.replace(/\s+/g," ").slice(0,230);
    const matchScore = careerMatchScore(job);
    return '<article class="career-job-card"><input class="career-job-select" type="checkbox" data-select-career-job="'+careerEscape(job.id)+'" aria-label="Select job" '+(careerState.selectedJobIds.has(job.id)?"checked":"")+'><div><h3>'+careerEscape(job.title)+'</h3><div class="career-job-company">'+careerEscape(job.company)+' · '+careerEscape(job.location)+'</div><div class="career-job-meta"><a class="career-source-link" href="'+careerEscape(job.sourceUrl || job.url)+'" target="_blank" rel="noreferrer">'+careerEscape(job.source)+'</a><span>'+careerEscape(job.type || "Employment")+'</span><span>'+careerEscape(job.remote ? "Remote indicated" : "Location-based / unspecified")+'</span>'+(matchScore===null?"":'<span class="career-match">Skills match · '+matchScore+'%</span>')+'</div><p class="career-job-description">'+careerEscape(snippet)+(snippet.length>=230?"…":"")+'</p></div><div class="career-job-actions"><button class="career-save" data-save-job="'+careerEscape(job.id)+'">'+(saved?"Saved ✓":"Save role")+'</button><button class="career-ai-job" type="button" data-career-ai-job="'+careerEscape(job.id)+'">Generate application</button><a href="'+careerEscape(job.url)+'" target="_blank" rel="noreferrer">View original ↗</a></div></article>';
  }).join("") : '<div class="career-empty">No listings match these filters. Try a broader search or refresh the public feeds.</div>';
}


function careerDownloadRecords(records,format,filename,title){
 if(!records.length){alert("There are no records to download.");return;}
 if(format==="pdf"){
  const win=window.open("","_blank");if(!win){alert("Allow pop-ups to create the PDF report.");return;}
  const keys=Object.keys(records[0]||{}),esc=value=>careerEscape(Array.isArray(value)?value.join("; "):value&&typeof value==="object"?JSON.stringify(value):value);
  const rows=records.map(record=>'<article><h2>'+esc(record.title||record.name||"Record")+'</h2>'+keys.filter(key=>key!=="title"&&record[key]!==""&&record[key]!==null&&record[key]!==undefined).map(key=>'<p><strong>'+esc(key)+':</strong> '+esc(record[key])+'</p>').join("")+'</article>').join("");
  win.document.write('<!doctype html><html><head><meta charset="utf-8"><title>'+careerEscape(title)+'</title><style>body{font:12px Arial;color:#172235;padding:28px}article{border-bottom:1px solid #ddd;padding:12px 0;break-inside:avoid}h2{font-size:15px}p{line-height:1.45;overflow-wrap:anywhere}</style></head><body><h1>'+careerEscape(title)+'</h1><p>'+records.length+' records · Generated '+new Date().toLocaleString()+'</p>'+rows+'<script>window.onload=()=>window.print();<\\/script></body></html>');
  win.document.close();return;
 }
 const keys=Object.keys(records[0]||{}),quote=value=>'"'+String(Array.isArray(value)?value.join("; "):value??"").replace(/"/g,'""')+'"';
 const content=format==="json"?JSON.stringify(records,null,2):[keys.map(quote).join(","),...records.map(row=>keys.map(key=>quote(row[key])).join(","))].join("\r\n");
 const blob=new Blob([content],{type:format==="json"?"application/json;charset=utf-8":"text/csv;charset=utf-8"});
 const url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download=filename+"."+format;document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
}
function careerDownloadSelected(){
 const scope=career$("#careerJobExportScope").value,rows=scope==="all"?careerState.opportunities:careerState.opportunities.filter(job=>careerState.selectedJobIds.has(job.id));
 const keys=["title","company","location","type","source","remote","date","url","description","tags"];
 const records=rows.map(job=>Object.fromEntries(keys.map(key=>[key,job[key]??""])));
 if(scope==="selected"&&!records.length){alert("Select at least one job first.");return;}
 careerDownloadRecords(records,career$("#careerExportFormat").value,"tech-opportunities","Tech opportunities");
}
function careerDownloadApplications(){
 const scope=career$("#careerApplicationExportScope").value,rows=scope==="all"?careerState.applications:careerState.applications.filter(item=>careerState.selectedApplicationIds.has(item.id));
 const keys=["title","company","platform","kind","status","deadline","url","notes","id"];
 const records=rows.map(item=>Object.fromEntries(keys.map(key=>[key,item[key]??""])));
 if(scope==="selected"&&!records.length){alert("Select at least one application first.");return;}
 careerDownloadRecords(records,career$("#careerApplicationExportFormat").value,"career-applications","Applications and proposals");
}

function careerUpdateJobSelectionUI() {
 const rows=careerState.visibleJobs||[];
 const selectedVisible=rows.filter(job=>careerState.selectedJobIds.has(job.id)).length;
 career$("#careerSelectionCount").textContent=careerState.selectedJobIds.size+" selected";
 const all=career$("#careerSelectVisible");
 all.checked=rows.length>0&&selectedVisible===rows.length;
 all.indeterminate=selectedVisible>0&&selectedVisible<rows.length;
}
function careerUpdateApplicationSelectionUI() {
 const apps=careerState.applications||[];
 const selected=apps.filter(item=>careerState.selectedApplicationIds.has(item.id)).length;
 career$("#careerApplicationSelectionCount").textContent=careerState.selectedApplicationIds.size+" selected";
 const all=career$("#careerSelectAllApplications");
 all.checked=apps.length>0&&selected===apps.length;
 all.indeterminate=selected>0&&selected<apps.length;
}

function careerRenderApplications(){
 const stages=["Saved","Reviewing","Applied / proposal sent","Interview / client response","Won","Rejected"];
 const apps=careerState.applications.slice().sort((a,b)=>(a.deadline||"9999").localeCompare(b.deadline||"9999"));
 career$("#careerStageSummary").innerHTML=stages.slice(0,5).map(stage=>'<div class="career-stage"><span>'+careerEscape(stage)+'</span><strong>'+careerState.applications.filter(item=>item.status===stage).length+'</strong></div>').join("");
 career$("#careerApplicationSelectionCount").textContent=careerState.selectedApplicationIds.size+" selected";
 career$("#careerSelectAllApplications").checked=apps.length>0&&apps.every(item=>careerState.selectedApplicationIds.has(item.id));
 career$("#careerSelectAllApplications").indeterminate=apps.some(item=>careerState.selectedApplicationIds.has(item.id))&&!career$("#careerSelectAllApplications").checked;
 career$("#careerApplicationList").innerHTML=apps.length?apps.map(item=>'<article class="career-application"><input class="career-application-select" type="checkbox" data-select-application="'+careerEscape(item.id)+'" aria-label="Select application: '+careerEscape(item.title)+'" '+(careerState.selectedApplicationIds.has(item.id)?"checked":"")+'><div><h3>'+careerEscape(item.title)+'</h3><p>'+careerEscape(item.company||item.platform||"Opportunity")+' · '+careerEscape(item.kind||"Job")+(item.deadline?" · Deadline: "+careerEscape(item.deadline):"")+'</p>'+(item.url?'<p><a href="'+careerEscape(item.url)+'" target="_blank" rel="noreferrer">Open source listing ↗</a></p>':"")+(item.notes?'<p>'+careerEscape(item.notes)+'</p>':"")+'</div><div class="career-application-controls"><select data-application-status="'+careerEscape(item.id)+'">'+stages.map(stage=>'<option '+(item.status===stage?"selected":"")+'>'+stage+'</option>').join("")+'</select><button data-delete-application="'+careerEscape(item.id)+'" aria-label="Delete application">Delete</button></div></article>').join(""):'<div class="career-empty">No applications tracked yet. Save a job or add a freelance project to begin.</div>';
}
function careerSaveProfileForm() {
  const form = career$("#careerProfileForm");
  careerState.profile = { ...careerState.profile, ...Object.fromEntries(new FormData(form).entries()) };
}

function careerJobSkeletons(count=4) {
  return Array.from({length:count},()=>'<article class="career-job-skeleton" aria-hidden="true"><div class="skeleton-line skeleton-title"></div><div class="skeleton-line skeleton-company"></div><div class="skeleton-chip-row"><span class="skeleton-chip"></span><span class="skeleton-chip"></span><span class="skeleton-chip"></span></div><div class="skeleton-line skeleton-description"></div><div class="skeleton-line skeleton-description short"></div></article>').join("");
}
function careerRowSkeletons(count=3) {
  return Array.from({length:count},()=>'<div class="career-row-skeleton" aria-hidden="true"><span class="skeleton-line skeleton-row-title"></span><span class="skeleton-line skeleton-row-meta"></span><span class="skeleton-line skeleton-row-status"></span></div>').join("");
}
function careerSetLoading(loading) {
  const jobs = career$("#careerJobList");
  const applications = career$("#careerApplicationList");
  const stages = career$("#careerStageSummary");
  const recent = career$("#overviewCareerRecent");
  if (jobs) { jobs.setAttribute("aria-busy",String(loading)); if (loading) jobs.innerHTML=careerJobSkeletons(); }
  if (applications) { applications.setAttribute("aria-busy",String(loading)); if (loading) applications.innerHTML=careerRowSkeletons(3); }
  if (stages && loading) stages.innerHTML=Array.from({length:5},()=>'<div class="career-stage career-stage-skeleton"><span class="skeleton-line"></span><strong class="skeleton-line"></strong></div>').join("");
  if (recent) { recent.setAttribute("aria-busy",String(loading)); if (loading) recent.innerHTML=careerRowSkeletons(3); }
  const metricIds=["overviewCareerJobs","overviewCareerSaved","overviewCareerApplications","overviewCareerReviewing","overviewCareerApplied","overviewCareerInterviews","overviewCareerWon"];
  metricIds.forEach((id)=>{const node=career$("#"+id);if(node){node.classList.toggle("skeleton-metric",loading);if(loading)node.textContent="";}});
  const feed=career$("#careerFeedNote");
  if(feed && loading) feed.textContent="Loading current opportunities…";
  const overviewFeed=career$("#overviewCareerFeed");
  if(overviewFeed && loading) overviewFeed.textContent="Loading your career workspace…";
}

async function careerLoad(refresh=false) {
  if (careerLoadPromise) return careerLoadPromise;
  if (careerState.loaded && !refresh) {
    careerRenderJobs();
    careerRenderApplications();
    careerRenderOverview();
    return;
  }
  careerLoadPromise = (async () => {
    careerSetLoading(true);
    career$("#careerFeedNote").textContent = refresh ? "Refreshing public job-board feeds…" : "Checking public job-board feeds…";
    try {
      const [feed,data] = await Promise.all([
        careerApi("/api/career/opportunities"+(refresh?"?refresh=1":"")),
        careerApi("/api/career/data")
      ]);
      careerState.opportunities = feed.opportunities || [];
      careerState.saved = data.saved || [];
      careerState.applications = data.applications || [];
      careerState.profile = data.profile || {};
      const cvStatus = document.querySelector("#careerCvStatus");
      const cvMeta = document.querySelector("#careerCvMeta");
      if (cvStatus && careerState.profile.cvFileName) { cvStatus.textContent = careerState.profile.cvFileName; cvMeta.textContent = "Saved privately · " + (careerState.profile.cvUploadedAt ? new Date(careerState.profile.cvUploadedAt).toLocaleDateString() : "CV available"); }
      careerState.loaded = true;
      const form = career$("#careerProfileForm");
      for (const [key,value] of Object.entries(careerState.profile)) if (form.elements[key]) form.elements[key].value = value;
      career$("#careerFeedNote").textContent = careerState.opportunities.length+" public listings loaded · Updated "+(feed.updatedAt?new Date(feed.updatedAt).toLocaleString():"just now")+(feed.errors?.length?" · Some sources unavailable: "+feed.errors.join(" / "):"");
      careerRenderJobs();
      careerRenderApplications();
      careerRenderOverview();
    } catch(error) {
      career$("#careerFeedNote").textContent = "Could not load listings: "+error.message+". You can still use freelance channels and manually track opportunities.";
      career$("#careerJobList").innerHTML = '<div class="career-empty">Public job feeds are temporarily unavailable. Try Refresh opportunities later.</div>';
    } finally {
      careerSetLoading(false);
    }
  })();
  try {
    return await careerLoadPromise;
  } finally {
    careerLoadPromise = null;
  }
}
function careerOpenManual() {
  careerShowTab("applications");
  career$("#careerManualForm").hidden = false;
  career$("#careerManualForm").elements.title.focus();
}
document.addEventListener("click", async (event) => {
 if(event.target.closest("#careerExportSelected")) careerDownloadSelected();
 if(event.target.closest("#careerExportApplications")) careerDownloadApplications();
 if(event.target.closest("#careerClearSelection")){careerState.selectedJobIds.clear();careerRenderJobs();}
 if(event.target.closest("#careerClearApplicationSelection")){careerState.selectedApplicationIds.clear();careerRenderApplications();}
  const nav = event.target.closest('[data-page="career"]');
  if (nav) { setTimeout(() => careerLoad(), 0); careerShowTab("jobs"); }
  const tab = event.target.closest("[data-career-tab]");
  if (tab) careerShowTab(tab.dataset.careerTab);
  const save = event.target.closest("[data-save-job]");
  if (save) {
    const job = careerState.opportunities.find((item)=>item.id===save.dataset.saveJob);
    if (!job) return;
    if (careerState.saved.some((item)=>item.id===job.id)) return;
    careerState.saved.push(job);
    careerState.applications.unshift({id:job.id,title:job.title,company:job.company,url:job.url,kind:"Job",status:"Saved",notes:"",deadline:""});
    try { await careerPersist(); careerRenderJobs(); careerRenderApplications(); } catch(error) { alert(error.message); }
  }
  if (event.target.closest("#careerRefresh")) await careerLoad(true);
  if (event.target.closest("#addManualOpportunity") || event.target.closest("#addCareerApplication")) careerOpenManual();
  if (event.target.closest("#cancelCareerManual")) career$("#careerManualForm").hidden = true;
  const del = event.target.closest("[data-delete-application]");
  if (del) { careerState.applications=careerState.applications.filter((item)=>item.id!==del.dataset.deleteApplication); careerState.saved=careerState.saved.filter((item)=>item.id!==del.dataset.deleteApplication); await careerPersist(); careerRenderApplications(); careerRenderJobs(); }
});
document.addEventListener("change", async (event) => {
 const appCheck=event.target.closest("[data-select-application]");
 if(appCheck){if(appCheck.checked)careerState.selectedApplicationIds.add(appCheck.dataset.selectApplication);else careerState.selectedApplicationIds.delete(appCheck.dataset.selectApplication);careerUpdateApplicationSelectionUI();return;}
 if(event.target.id==="careerSelectAllApplications"){careerState.applications.forEach(item=>event.target.checked?careerState.selectedApplicationIds.add(item.id):careerState.selectedApplicationIds.delete(item.id));career$("#careerApplicationList").querySelectorAll("[data-select-application]").forEach(input=>{input.checked=event.target.checked;});careerUpdateApplicationSelectionUI();return;}
 const jobCheck=event.target.closest("[data-select-career-job]");
 if(jobCheck){if(jobCheck.checked)careerState.selectedJobIds.add(jobCheck.dataset.selectCareerJob);else careerState.selectedJobIds.delete(jobCheck.dataset.selectCareerJob);careerUpdateJobSelectionUI();return;}
 if(event.target.id==="careerSelectVisible"){careerState.visibleJobs.forEach(job=>event.target.checked?careerState.selectedJobIds.add(job.id):careerState.selectedJobIds.delete(job.id));career$("#careerJobList").querySelectorAll("[data-select-career-job]").forEach(input=>{input.checked=event.target.checked;});careerUpdateJobSelectionUI();return;}
  const status = event.target.closest("[data-application-status]");
  if (status) { const item=careerState.applications.find((row)=>row.id===status.dataset.applicationStatus); if(item){item.status=status.value;await careerPersist();careerRenderApplications();} }
});
["careerSearch","careerType","careerRemote","careerLevel"].forEach((id)=>document.addEventListener(id==="careerSearch"?"input":"change",(event)=>{if(event.target.id===id)careerRenderJobs();}));
document.addEventListener("submit", async (event) => {
  if (event.target.id === "careerManualForm") {
    event.preventDefault();
    const form = event.target;
    const values = Object.fromEntries(new FormData(form).entries());
    try {
      const parsed = values.url ? new URL(values.url) : null;
      if (parsed && !["https:","http:"].includes(parsed.protocol)) throw new Error("Use a valid HTTP or HTTPS source link.");
    } catch(error) { alert(error.message || "Enter a valid source link."); return; }
    careerState.applications.unshift({ id:"manual-"+Date.now(), ...values, status:"Saved" });
    try { await careerPersist(); form.reset(); form.hidden = true; careerRenderApplications(); }
    catch(error) { alert(error.message); }
    return;
  }
  if (event.target.id !== "careerProfileForm") return;
  event.preventDefault();
  careerSaveProfileForm();
  try { await careerPersist(); careerRenderJobs(); alert("Professional profile saved to your Career workspace."); }
  catch(error) { alert(error.message); }
});


function careerRenderOverview() {
  const set = (id, value) => { const node = career$("#" + id); if (node) { node.textContent = String(value ?? 0); node.classList.remove("skeleton-metric"); } };
  const apps = careerState.applications || [];
  const count = (status) => apps.filter((item) => item.status === status).length;
  set("overviewCareerJobs", careerState.opportunities.length);
  set("overviewCareerSaved", careerState.saved.length);
  set("overviewCareerApplications", apps.length);
  set("overviewCareerReviewing", count("Reviewing"));
  set("overviewCareerApplied", count("Applied / proposal sent"));
  set("overviewCareerInterviews", count("Interview / client response"));
  set("overviewCareerWon", count("Won"));
  const note = career$("#overviewCareerFeed");
  if (note) note.textContent = career$("#careerFeedNote")?.textContent || "Open Tech Opportunities to refresh public listings.";
  const recent = career$("#overviewCareerRecent");
  if (recent) {
    const rows = apps.slice(0,5);
    recent.innerHTML = rows.length ? rows.map((item) => '<div class="recent-row"><strong>'+careerEscape(item.title)+'</strong><span>'+careerEscape(item.company||item.platform||item.kind||"Opportunity")+'</span><span>'+careerEscape(item.status||"Saved")+'</span></div>').join("") : '<div class="empty-state">No saved opportunities yet. Save a role or add a freelance project to begin.</div>';
  }
}
document.addEventListener("click", (event) => {
  const toggle = event.target.closest("[data-overview-structure]");
  if (toggle) {
    const selected = toggle.dataset.overviewStructure;
    document.querySelectorAll("[data-overview-structure]").forEach((button) => {
      const active = button.dataset.overviewStructure === selected;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll("[data-overview-panel]").forEach((panel) => {
      const active = panel.dataset.overviewPanel === selected;
      panel.hidden = !active;
      panel.classList.toggle("active", active);
    });
    if (selected === "career") careerLoad().then(careerRenderOverview).catch(() => careerRenderOverview());
  }
  const openCareer = event.target.closest("[data-open-career]");
  if (openCareer) {
    const nav = document.querySelector('[data-page="career"]');
    if (nav) nav.click();
    careerShowTab(openCareer.dataset.openCareer);
  }
});
