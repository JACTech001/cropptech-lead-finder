import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readConfig, searchCity, deduplicate } from "./index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "leads.json");
const PORT = Number(process.env.PORT || 4173);
const HOST = "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const allowedQualification = ["New", "Researching", "Qualified", "Not a fit"];
const allowedOutreach = ["Not contacted", "Contacted", "Follow-up", "Replied", "Won", "Not interested"];

let scanState = {
  running: false,
  discovered: 0,
  completed: 0,
  total: 0,
  currentCity: "",
  message: "Ready to discover prospects.",
  startedAt: null,
  finishedAt: null,
  errors: []
};

function readLeads() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch {
    return [];
  }
}

function saveLeads(leads) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const temp = DATA_FILE + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(leads, null, 2), "utf8");
  fs.renameSync(temp, DATA_FILE);
}

function leadId(lead) {
  return `${lead.osmType}-${lead.osmId}`;
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 100_000) throw new Error("Request body is too large.");
  }
  return body ? JSON.parse(body) : {};
}

function getSummary(leads) {
  const emailCount = leads.filter((lead) => lead.publicEmail).length;
  const phoneCount = leads.filter((lead) => lead.phone).length;
  const qualified = leads.filter((lead) => lead.qualification === "Qualified").length;
  const verified = leads.filter((lead) => lead.activeBusiness === true).length;
  const contacted = leads.filter((lead) => !["Not contacted", undefined, null].includes(lead.outreachStatus)).length;
  return {
    total: leads.length,
    withEmail: emailCount,
    withPhone: phoneCount,
    qualified,
    verified,
    contacted,
    target: 200,
    cities: new Set(leads.map((lead) => lead.city)).size
  };
}

async function runScan(cities) {
  scanState = {
    running: true,
    discovered: 0,
    completed: 0,
    total: cities.length,
    currentCity: "",
    message: "Starting your discovery run.",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    errors: []
  };

  let existing = readLeads();
  for (const city of cities) {
    scanState.currentCity = city;
    scanState.message = `Searching ${city} on OpenStreetMap…`;
    try {
      console.log(`\n[Lead Finder] Starting prospect search for ${city}, Nigeria.`);
      const discovered = await searchCity(city, "Nigeria", readConfig());
      scanState.discovered += discovered.length;
      const byId = new Map(existing.map((lead) => [leadId(lead), lead]));
      let newRecords = 0;
      let refreshedRecords = 0;

      for (const fresh of discovered) {
        const id = leadId(fresh);
        const previous = byId.get(id);
        if (previous) refreshedRecords += 1;
        else newRecords += 1;

        byId.set(id, {
          ...fresh,
          id,
          qualification: previous?.qualification || "New",
          outreachStatus: previous?.outreachStatus || "Not contacted",
          notes: previous?.notes || "",
          verifiedWebsite: previous?.verifiedWebsite || "",
          activeBusiness: previous?.activeBusiness || false,
          businessDescription: previous?.businessDescription || "",
          serviceRationale: previous?.serviceRationale || "",
          recommendedServices: previous?.recommendedServices || [],
          lastDiscoveredAt: new Date().toISOString()
        });
      }

      existing = [...byId.values()];
      saveLeads(existing);

      console.log(`[Lead Finder] ${city}: ${discovered.length} potential listings returned.`);
      console.log(`[Lead Finder] ${newRecords} new records saved; ${refreshedRecords} existing records refreshed.`);
      if (discovered.length) {
        console.log("[Lead Finder] Sample businesses found:");
        for (const lead of discovered.slice(0, 8)) {
          console.log(`  • ${lead.name} | ${lead.industry} | Email: ${lead.publicEmail || "not listed"} | Phone: ${lead.phone || "not listed"}`);
        }
        if (discovered.length > 8) console.log(`  ...and ${discovered.length - 8} more listings in this city.`);
      } else {
        console.log(`[Lead Finder] No eligible listings returned for ${city} in this search.`);
      }
      console.log(`[Lead Finder] Total saved prospect records: ${existing.length}.`);
    } catch (error) {
      console.error(`[Lead Finder] Search failed for ${city}: ${error.message}`);
      scanState.errors.push({ city, message: error.message });
    }

    scanState.completed += 1;
    scanState.message = `Finished ${city}. ${existing.length} saved prospect records in your database.`;
    if (scanState.completed < cities.length) {
      await sleep(readConfig().overpassDelayMs || 10000);
    }
  }

  scanState.running = false;
  scanState.currentCity = "";
  scanState.finishedAt = new Date().toISOString();
  scanState.message = scanState.errors.length
    ? "Discovery finished with some city errors. Your successful results are saved."
    : "Discovery completed. Your prospects are saved.";
}

async function handleApi(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/summary") {
    const leads = readLeads();
    return sendJson(res, 200, { summary: getSummary(leads), scan: scanState });
  }

  if (req.method === "GET" && url.pathname === "/api/config") {
    const config = readConfig();
    return sendJson(res, 200, {
      cities: config.cities,
      maxCitiesPerRun: config.maxCitiesPerRun,
      target: 200,
      attribution: "© OpenStreetMap contributors"
    });
  }

  if (req.method === "GET" && url.pathname === "/api/leads") {
    const params = url.searchParams;
    let leads = readLeads();
    const q = (params.get("q") || "").toLowerCase();
    const city = params.get("city") || "";
    const industry = params.get("industry") || "";
    const qualification = params.get("qualification") || "";
    const outreach = params.get("outreach") || "";
    const emailOnly = params.get("email") === "1";
    if (q) leads = leads.filter((lead) => [lead.name, lead.industry, lead.city, lead.address, lead.phone, lead.publicEmail].some((value) => String(value || "").toLowerCase().includes(q)));
    if (city) leads = leads.filter((lead) => lead.city === city);
    if (industry) leads = leads.filter((lead) => lead.industry === industry);
    if (qualification) leads = leads.filter((lead) => (lead.qualification || "New") === qualification);
    if (outreach) leads = leads.filter((lead) => (lead.outreachStatus || "Not contacted") === outreach);
    if (emailOnly) leads = leads.filter((lead) => Boolean(lead.publicEmail));
    leads.sort((a, b) => Number(Boolean(b.publicEmail)) - Number(Boolean(a.publicEmail)) || a.name.localeCompare(b.name));
    return sendJson(res, 200, { leads, total: leads.length });
  }

  if (req.method === "POST" && url.pathname === "/api/export") {
    const body = await readBody(req);
    const format = body.format === "json" ? "json" : "csv";
    const fields = Array.isArray(body.fields) ? body.fields : [];
    const allowedFields = {
      name: "Business Name", industry: "Industry", city: "City", address: "Address",
      phone: "Phone", publicEmail: "Public Email", website: "Website recorded",
      verifiedWebsite: "Verified website", websiteStatus: "Website status",
      facebook: "Facebook", instagram: "Instagram", linkedin: "LinkedIn", tiktok: "TikTok",
      qualification: "Qualification", outreachStatus: "Outreach status",
      activeBusiness: "Verified active", businessDescription: "Business description",
      serviceRationale: "Service rationale", recommendedServices: "Recommended services",
      notes: "Research notes", osmUrl: "Source URL"
    };
    const selectedFields = [...new Set(fields)].filter((field) => Object.hasOwn(allowedFields, field));
    if (!selectedFields.length) return sendJson(res, 400, { error: "Choose at least one field to export." });
    const requestedIds = Array.isArray(body.ids) ? new Set(body.ids.map(String)) : null;
    const leads = readLeads().filter((lead) => !requestedIds || requestedIds.has(lead.id));
    if (format === "json") {
      const rows = leads.map((lead) => Object.fromEntries(selectedFields.map((field) => [field, lead[field] ?? ""])));
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="cropptech-prospects.json"', "Cache-Control": "no-store" });
      return res.end(JSON.stringify(rows, null, 2));
    }
    const quote = (value) => '"' + String(Array.isArray(value) ? value.join("; ") : value ?? "").replace(/"/g, '""') + '"';
    const rows = leads.map((lead) => selectedFields.map((field) => quote(lead[field])).join(","));
    res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="cropptech-prospects.csv"', "Cache-Control": "no-store" });
    return res.end([selectedFields.map((field) => quote(allowedFields[field])).join(","), ...rows].join("\r\n"));
  }

  if (req.method === "POST" && url.pathname === "/api/scan") {
    if (scanState.running) return sendJson(res, 409, { error: "A discovery run is already in progress." });
    const body = await readBody(req);
    const config = readConfig();
    const requested = Array.isArray(body.cities) ? body.cities : config.cities.slice(0, config.maxCitiesPerRun || 5);
    const cities = [...new Set(requested)].filter((city) => config.cities.includes(city));
    if (!cities.length) return sendJson(res, 400, { error: "Choose at least one valid Nigerian city." });
    if (cities.length > 30) return sendJson(res, 400, { error: "Choose no more than 30 cities per run." });
    runScan(cities).catch((error) => {
      scanState.running = false;
      scanState.message = error.message;
      scanState.errors.push({ city: scanState.currentCity, message: error.message });
    });
    return sendJson(res, 202, { message: "Discovery started.", cities });
  }

  const match = url.pathname.match(/^\/api\/leads\/([^/]+)$/);
  if (req.method === "PATCH" && match) {
    const id = decodeURIComponent(match[1]);
    const body = await readBody(req);
    const leads = readLeads();
    const index = leads.findIndex((lead) => lead.id === id || leadId(lead) === id);
    if (index < 0) return sendJson(res, 404, { error: "Prospect not found." });

    const updates = {};
    if (typeof body.qualification === "string" && allowedQualification.includes(body.qualification)) updates.qualification = body.qualification;
    if (typeof body.outreachStatus === "string" && allowedOutreach.includes(body.outreachStatus)) updates.outreachStatus = body.outreachStatus;
    if (typeof body.notes === "string") updates.notes = body.notes.slice(0, 5000);
    if (typeof body.verifiedWebsite === "string") updates.verifiedWebsite = body.verifiedWebsite.slice(0, 500);
    if (typeof body.activeBusiness === "boolean") updates.activeBusiness = body.activeBusiness;
    if (typeof body.businessDescription === "string") updates.businessDescription = body.businessDescription.slice(0, 5000);
    if (typeof body.serviceRationale === "string") updates.serviceRationale = body.serviceRationale.slice(0, 5000);
    if (Array.isArray(body.recommendedServices)) updates.recommendedServices = body.recommendedServices.filter((item) => typeof item === "string").slice(0, 20);
    leads[index] = { ...leads[index], ...updates, updatedAt: new Date().toISOString() };
    saveLeads(leads);
    return sendJson(res, 200, { lead: leads[index] });
  }

  return sendJson(res, 404, { error: "API route not found." });
}

function serveStatic(req, res, url) {
  const requested = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
  const resolved = path.resolve(PUBLIC_DIR, requested);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== path.join(PUBLIC_DIR, "index.html")) {
    res.writeHead(403); return res.end("Forbidden");
  }
  fs.readFile(resolved, (error, data) => {
    if (error) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(resolved)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-cache"
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  if (url.pathname.startsWith("/api/")) {
    try { await handleApi(req, res, url); }
    catch (error) { sendJson(res, 500, { error: error.message || "Unexpected server error." }); }
    return;
  }
  serveStatic(req, res, url);
});

server.listen(PORT, HOST, () => {
  console.log("\nCroppTech Lead Finder dashboard");
  console.log(`Open http://localhost:${PORT} in your browser.`);
  console.log("This dashboard is bound to your computer only (127.0.0.1).");
});
