import dns from "node:dns/promises";
import { randomBytes } from "node:crypto";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readConfig, searchCity, deduplicate } from "./index.js";
import { getAuthSession, getUserAccess, authenticateRequest, hasWorkspaceAccess, getDatabasePool, recordAudit } from "./auth.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "leads.json");
const CAREER_FILE = path.join(DATA_DIR, "career.json");
const CAREER_FEED_CACHE_KEY = "public-opportunities";
let careerFeedCache = { at: 0, items: [], errors: [] };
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



function buildCareerDraft({ profile, job, kind, tone }) {
  const cv = String(profile.cvText || "").replace(/\s+/g, " ").trim().slice(0, 30000);
  const description = String(job.description || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  const title = String(job.title || "the advertised role").trim();
  const company = String(job.company || "").trim();
  const skills = String(profile.skills || "").split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  const stop = new Set(["about","above","after","again","against","all","also","and","any","are","because","been","before","being","below","between","both","but","can","could","does","doing","down","during","each","few","for","from","further","had","has","have","having","here","how","into","its","just","more","most","other","our","out","over","own","same","should","some","such","than","that","the","their","them","then","there","these","they","this","those","through","under","until","very","was","were","what","when","where","which","while","who","will","with","would","your","you","role","work","team","experience","years","required","requirements","preferred","responsibilities"]);
  const tokens = (value) => [...new Set(String(value || "").toLowerCase().match(/[a-z][a-z0-9+#.-]{1,}/g) || [])].filter((word) => !stop.has(word) && !/^\d+$/.test(word));
  const jobTerms = tokens(title + " " + description);
  const cvTerms = new Set(tokens(cv + " " + skills.join(" ")));
  const matchedSkills = skills.filter((skill) => {
    const normalized = skill.toLowerCase();
    return normalized.length > 1 && (description.toLowerCase().includes(normalized) || title.toLowerCase().includes(normalized));
  }).slice(0, 12);
  const relevantTerms = jobTerms.filter((term) => cvTerms.has(term));
  const sentences = cv.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter((x) => x.length > 24);
  const evidence = sentences.map((sentence) => ({ sentence, score: tokens(sentence).filter((term) => jobTerms.includes(term)).length }))
    .filter((item) => item.score > 0).sort((a,b) => b.score-a.score).slice(0, 5).map((item) => item.sentence);
  const nameMatch = cv.match(/(?:name\s*[:|-]\s*)([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){1,3})/);
  const name = String(profile.fullName || profile.name || nameMatch?.[1] || "").trim();
  const signoff = name ? name : " [Your name]";
  const headline = String(profile.headline || "").trim();
  const portfolio = String(profile.portfolio || "").trim();
  const location = String(profile.location || "").trim();
  const evidenceBlock = evidence.length ? evidence.map((item) => "- " + item).join("\n") : "- Please add a specific relevant project or experience from your CV before sending.";
  const skillLine = matchedSkills.length ? matchedSkills.join(", ") : (relevantTerms.length ? relevantTerms.slice(0, 8).join(", ") : "");
  const gapLine = "Note for your review: the CV text did not provide clear evidence for every requirement in the vacancy. Add only details you can verify before sending.";
  const style = tone === "concise" ? "concise" : tone === "confident" ? "confident" : "natural";
  const opening = style === "confident" ? "I am writing to express my interest in" : "I would like to apply for";
  const intro = headline ? headline + "." : "My background and projects are outlined in my CV.";
  const link = portfolio ? "\nPortfolio: " + portfolio : "";
  let draft = "";
  if (kind === "cover_letter") {
    draft = "Dear Hiring Team,\n\n" + opening + " the " + title + " position at " + company + ". " + intro +
      (location ? " I am based in " + location + "." : "") + "\n\nRelevant evidence from my CV:\n" + evidenceBlock +
      (skillLine ? "\n\nRelevant skills listed in my profile: " + skillLine + "." : "") +
      "\n\nI would welcome the opportunity to discuss how my documented experience and projects may fit your needs. " + gapLine +
      link + "\n\nKind regards,\n" + signoff;
  } else if (kind === "recruiter_message" || kind === "whatsapp_message") {
    draft = "Hello, I’m reaching out about the " + title + " opportunity at " + company + ". " +
      (style === "concise" ? "My CV includes relevant skills and project experience" : "My background includes the following relevant experience and projects") +
      (skillLine ? " in " + skillLine : "") + ". " +
      (evidence[0] || "I would be happy to share my CV and discuss my relevant experience.") +
      " Would you be open to considering my application? " + signoff + link;
  } else if (kind === "application_answers") {
    draft = "Relevant background for " + title + " at " + company + ":\n" + evidenceBlock +
      (skillLine ? "\n\nRelevant skills: " + skillLine + "." : "") +
      "\n\nRequirements needing your confirmation: compare the vacancy with your CV and add truthful examples for any requirements not evidenced above.\n" + gapLine;
  } else {
    draft = "Subject: Application for " + title + " – " + signoff + "\n\nDear Hiring Team,\n\n" +
      opening + " the " + title + " role at " + company + ". " + intro +
      "\n\nA few relevant details from my CV:\n" + evidenceBlock +
      (skillLine ? "\n\nRelevant skills: " + skillLine + "." : "") +
      "\n\nI have attached my CV for your consideration and would appreciate the opportunity to discuss the role. " + gapLine +
      link + "\n\nKind regards,\n" + signoff;
  }
  const logoUrl = "https://raw.githubusercontent.com/JACTech001/cropptech-lead-finder/main/public/logos/cropplogotext.jpeg";
  draft += "\n\nCroppTech logo: " + logoUrl;
  return { draft, matchedSkills, evidenceCount: evidence.length, engine: "local-cv-matcher" };
}

function createProspectPdf(records, fields, labels) {
  const clean = (value) => String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "?");
  const wrap = (value, width = 88) => {
    const words = clean(value).split(/\s+/);
    const lines = [];
    let line = "";
    for (const word of words) {
      if (word.length > width) {
        if (line) lines.push(line), line = "";
        for (let i = 0; i < word.length; i += width) lines.push(word.slice(i, i + width));
      } else if (!line) line = word;
      else if ((line + " " + word).length <= width) line += " " + word;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  };
  const lines = ["CROPPTECH - PROSPECT REPORT", records.length + " prospect(s) | Generated " + new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC", ""];
  records.forEach((record, index) => {
    lines.push((index + 1) + ". " + clean(record.name || "Unnamed business"));
    fields.filter((field) => field !== "name").forEach((field) => {
      const raw = record[field];
      const value = Array.isArray(raw) ? raw.join("; ") : raw && typeof raw === "object" ? JSON.stringify(raw) : String(raw ?? "");
      wrap((labels[field] || field) + ": " + value).forEach((line) => lines.push(line));
    });
    lines.push("");
  });
  const pageLines = [];
  for (let i = 0; i < lines.length; i += 48) pageLines.push(lines.slice(i, i + 48));
  const objects = [];
  const add = (value) => { objects.push(value); return objects.length; };
  const catalogId = add("");
  const pagesId = add("");
  const fontId = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const pageIds = [];
  for (const page of pageLines) {
    const commands = ["BT", "/F1 9 Tf", "48 754 Td", "12 TL"];
    page.forEach((line) => {
      const escaped = line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
      commands.push("(" + escaped + ") Tj", "T*");
    });
    commands.push("ET");
    const stream = commands.join("\n");
    const contentId = add("<< /Length " + Buffer.byteLength(stream, "ascii") + " >>\nstream\n" + stream + "\nendstream");
    const pageId = add("<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 " + fontId + " 0 R >> >> /Contents " + contentId + " 0 R >>");
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = "<< /Type /Catalog /Pages " + pagesId + " 0 R >>";
  objects[pagesId - 1] = "<< /Type /Pages /Kids [" + pageIds.map((id) => id + " 0 R").join(" ") + "] /Count " + pageIds.length + " >>";
  let pdf = "%PDF-1.4\n%PDFGEN\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "ascii"));
    pdf += (index + 1) + " 0 obj\n" + object + "\nendobj\n";
  });
  const xrefOffset = Buffer.byteLength(pdf, "ascii");
  pdf += "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  offsets.slice(1).forEach((offset) => { pdf += String(offset).padStart(10, "0") + " 00000 n \n"; });
  pdf += "trailer\n<< /Size " + (objects.length + 1) + " /Root " + catalogId + " 0 R >>\nstartxref\n" + xrefOffset + "\n%%EOF";
  return Buffer.from(pdf, "ascii");
}

async function readLeads() {
  const result = await getDatabasePool().query(
    "SELECT record FROM public.prospects ORDER BY record->>'name' ASC"
  );
  return result.rows.map((row) => row.record).filter((record) => record && typeof record === "object");
}

async function saveLeads(leads) {
  if (!Array.isArray(leads) || !leads.length) return;
  const pool = getDatabasePool();
  for (let offset = 0; offset < leads.length; offset += 150) {
    const batch = leads.slice(offset, offset + 150);
    await pool.query(
      `INSERT INTO public.prospects (id, osm_type, osm_id, city, industry, public_email, phone, record)
       SELECT COALESCE(item->>'id', (item->>'osmType') || '-' || (item->>'osmId')),
              item->>'osmType', item->>'osmId', item->>'city', item->>'industry',
              NULLIF(item->>'publicEmail', ''), NULLIF(item->>'phone', ''), item
       FROM jsonb_array_elements($1::jsonb) AS rows(item)
       ON CONFLICT (id) DO UPDATE SET
         osm_type = EXCLUDED.osm_type, osm_id = EXCLUDED.osm_id,
         city = EXCLUDED.city, industry = EXCLUDED.industry,
         public_email = EXCLUDED.public_email, phone = EXCLUDED.phone,
         record = EXCLUDED.record, updated_at = now()`,
      [JSON.stringify(batch)]
    );
  }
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


function publicIp(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split(".").map(Number);
    return !(p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || p[0] >= 224);
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    return !(v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80:"));
  }
  return false;
}
async function inspectPublicPage(value) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Only public HTTP or HTTPS websites can be checked.");
  if (url.hostname === "localhost" || url.hostname.endsWith(".local") || url.hostname.endsWith(".localhost")) throw new Error("Local websites cannot be checked.");
  const ips = net.isIP(url.hostname) ? [{ address: url.hostname }] : await dns.lookup(url.hostname, { all: true });
  if (!ips.length || ips.some((entry) => !publicIp(entry.address))) throw new Error("Website resolves to a private or restricted network address.");
  const response = await fetch(url.href, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "User-Agent": "CroppTechLeadFinder/1.0", "Accept": "text/html" } });
  if (response.status >= 300 && response.status < 400) throw new Error("Website redirected; verify its destination manually.");
  if (!response.ok) throw new Error("Website returned HTTP " + response.status + ".");
  const type = response.headers.get("content-type") || "";
  if (!type.includes("text/html") && !type.includes("application/xhtml+xml")) throw new Error("Page is not HTML.");
  if (Number(response.headers.get("content-length") || 0) > 1500000) throw new Error("Page is too large to inspect.");
  const html = await response.text();
  if (html.length > 1500000) throw new Error("Page is too large to inspect.");
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&");
  const emails = new Set();
  const phones = new Set();
  for (const match of html.matchAll(/mailto:([^"'?\s]+)/gi)) {
    const value = decodeURIComponent(match[1]);
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) emails.add(value);
  }
  for (const match of html.matchAll(/tel:([^"']+)/gi)) {
    const value = match[1].replace(/[^\d+]/g, "");
    if (value.replace(/\D/g, "").length >= 7 && value.replace(/\D/g, "").length <= 15) phones.add(value);
  }
  for (const match of text.matchAll(/[+]?\d[\d() .-]{6,}\d/g)) {
    const value = match[0].trim().replace(/[() .-]/g, "");
    const digits = value.replace(/\D/g, "");
    if (digits.length >= 8 && digits.length <= 15) phones.add(value);
  }
  return { emails: [...emails].slice(0, 20), phones: [...phones].slice(0, 30), source: url.href };
}

function getSummary(leads) {
  const emailCount = leads.filter((lead) => lead.publicEmail || (lead.emailCandidates || []).length).length;
  const phoneCount = leads.filter((lead) => lead.phone || (lead.contactCandidates || []).length).length;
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

  let existing = await readLeads();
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
      await saveLeads(existing);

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

async function proxyNeonAuth(req, res, endpoint) {
  const base = process.env.NEON_AUTH_BASE_URL;
  if (!base) return sendJson(res, 503, { error: "Authentication is not configured." });
  const body = req.method === "POST" ? await readBody(req) : undefined;
  const trustedOrigin = "https://cropptech-lead-finder.vercel.app";
  const headers = { accept: "application/json", origin: trustedOrigin, referer: trustedOrigin + "/" };
  if (req.headers.cookie) headers.cookie = req.headers.cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  const upstream = await fetch(new URL(endpoint, base.endsWith("/") ? base : base + "/"), {
    method: req.method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(12000)
  });
  // Preserve every auth cookie across the same-origin proxy. Node's Fetch Headers
  // exposes getSetCookie() on current runtimes, but compatible runtimes may only
  // expose the combined Set-Cookie header. Split at cookie boundaries without
  // splitting the comma inside an Expires date.
  let setCookies = [];
  if (typeof upstream.headers.getSetCookie === "function") {
    setCookies = upstream.headers.getSetCookie();
  }
  // Some Fetch implementations expose getSetCookie() but return an empty array
  // even when the combined header is available. Fall back in that case too.
  if (!setCookies.length) {
    const combined = upstream.headers.get("set-cookie");
    if (combined) setCookies = combined.split(/,(?=\s*[^;,\s]+=)/);
  }
  console.info("[Auth/Proxy] Neon Auth response:", {
    endpoint,
    status: upstream.status,
    setCookieCount: setCookies.length
  });
  if (setCookies.length) {
    const rewritten = setCookies.map((value) => value
      .replace(/;\s*Domain=[^;]+/ig, "")
      .replace(/;\s*SameSite=None/ig, "; SameSite=Lax")
      .replace(/;\s*Path=[^;]+/ig, "; Path=/"));
    res.setHeader("Set-Cookie", rewritten);
  }
  const contentType = upstream.headers.get("content-type") || "application/json; charset=utf-8";
  const responseBody = await upstream.text();
  res.writeHead(upstream.status, { "Content-Type": contentType, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(responseBody || "{}");
}

function isWorkspaceAdministrator(auth) {
  return ["owner", "administrator"].includes(auth?.access?.role) && auth?.access?.active === true;
}

async function handleApi(req, res, url) {
  if (req.method === "POST" && url.pathname === "/api/auth/sign-in") return proxyNeonAuth(req, res, "sign-in/email");
  if (req.method === "POST" && url.pathname === "/api/auth/send-verification-otp") return proxyNeonAuth(req, res, "email-otp/send-verification-otp");
  if (req.method === "POST" && url.pathname === "/api/auth/verify-email-otp") return proxyNeonAuth(req, res, "email-otp/verify-email");
  if (req.method === "POST" && url.pathname === "/api/auth/request-password-reset") {
    const body = await readBody(req);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return sendJson(res, 400, { error: "Enter a valid email address." });
    const base = process.env.NEON_AUTH_BASE_URL;
    if (!base) return sendJson(res, 503, { error: "Authentication is not configured." });
    const upstream = await fetch(new URL("request-password-reset", base.endsWith("/") ? base : base + "/"), {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: "https://cropptech-lead-finder.vercel.app", referer: "https://cropptech-lead-finder.vercel.app/" },
      body: JSON.stringify({ email, redirectTo: "https://cropptech-lead-finder.vercel.app/reset-password.html" }),
      cache: "no-store", signal: AbortSignal.timeout(12000)
    });
    const responseBody = await upstream.text();
    if (!upstream.ok) console.error("[Auth/PasswordReset] Provider returned status", upstream.status);
    return sendJson(res, upstream.ok ? 200 : upstream.status, upstream.ok ? { success: true } : { error: "We could not send a password link right now. Please try again later." });
  }
  if (req.method === "POST" && url.pathname === "/api/auth/sign-out") return proxyNeonAuth(req, res, "sign-out");
  if (req.method === "POST" && url.pathname === "/api/auth/reset-password") return proxyNeonAuth(req, res, "reset-password");
  if (req.method === "GET" && url.pathname === "/api/auth/config") return sendJson(res, 200, { baseUrl: process.env.NEON_AUTH_BASE_URL || "" });
  if (req.method === "GET" && url.pathname === "/api/auth/session") {
    const session = await getAuthSession(req);
    if (!session) return sendJson(res, 200, { user: null, access: null });
    const access = await getUserAccess(session.user.id);
    return sendJson(res, 200, { user: { id: session.user.id, name: session.user.name || "", email: session.user.email || "" }, access });
  }

  if (url.pathname === "/api/admin/users" && req.method === "POST") {
    if (req.auth?.access?.role !== "owner" || req.auth?.access?.active !== true) return sendJson(res, 403, { error: "Only the Owner can create accounts." });
    const body = await readBody(req);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const role = ["administrator", "lead_researcher", "career_manager", "viewer"].includes(body.role) ? body.role : "viewer";
    const leadAccess = ["none", "read", "manage"].includes(body.lead_access) ? body.lead_access : "none";
    const careerAccess = ["none", "read", "manage"].includes(body.career_access) ? body.career_access : "none";
    if (!name || name.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return sendJson(res, 400, { error: "Enter a valid name and email address." });
    if (leadAccess === "none" && careerAccess === "none") return sendJson(res, 400, { error: "Give the new user access to at least one workspace." });
    const base = process.env.NEON_AUTH_BASE_URL;
    if (!base || !req.headers.cookie) return sendJson(res, 503, { error: "Authentication is not configured for account creation." });
    const authUrl = (endpoint) => new URL(endpoint, base.endsWith("/") ? base : base + "/");
    const headers = { "content-type": "application/json", accept: "application/json", cookie: req.headers.cookie, origin: "https://cropptech-lead-finder.vercel.app", referer: "https://cropptech-lead-finder.vercel.app/admin.html" };
    const created = await fetch(authUrl("admin/create-user"), {
      method: "POST", headers,
      body: JSON.stringify({ name, email, password: randomBytes(36).toString("base64url"), role: "user", data: { emailVerified: true } }),
      cache: "no-store", signal: AbortSignal.timeout(15000)
    });
    const createdText = await created.text();
    let createdData = {};
    try { createdData = JSON.parse(createdText); } catch {}
    if (!created.ok) {
      console.error("[Admin/CreateUser] Neon Auth returned status", created.status);
      return sendJson(res, created.status === 401 || created.status === 403 ? 403 : created.status === 422 ? 409 : 502, { error: created.status === 422 ? "An account with that email may already exist." : "Neon Auth could not create this account. Check the email and try again." });
    }
    const userId = createdData?.user?.id || createdData?.id;
    if (!userId) return sendJson(res, 502, { error: "The account was created but Neon Auth did not return a user ID. Contact support before retrying." });
    try {
      await getDatabasePool().query(
        "INSERT INTO public.app_user_access (user_id, role, lead_access, career_access, active) VALUES ($1, $2, $3, $4, true) ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, lead_access = EXCLUDED.lead_access, career_access = EXCLUDED.career_access, active = true, updated_at = now()",
        [userId, role, leadAccess, careerAccess]
      );
      if (careerAccess !== "none") await getDatabasePool().query(
        "INSERT INTO public.career_workspaces (user_id, career_data) VALUES ($1, $2::jsonb) ON CONFLICT (user_id) DO NOTHING",
        [userId, JSON.stringify({ saved: [], applications: [], profile: {} })]
      );
      await recordAudit(req.auth.session.user.id, "user_created", "admin", userId, { role, lead_access: leadAccess, career_access: careerAccess });
    } catch (error) {
      console.error("[Admin/CreateUser] Access provisioning failed after auth user creation:", error);
      return sendJson(res, 500, { error: "The login account was created, but workspace access could not be saved. Refresh the account list and retry access assignment." });
    }
    let setupEmailSent = false;
    try {
      const reset = await fetch(authUrl("request-password-reset"), {
        method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: "https://cropptech-lead-finder.vercel.app", referer: "https://cropptech-lead-finder.vercel.app/" },
        body: JSON.stringify({ email, redirectTo: "https://cropptech-lead-finder.vercel.app/reset-password.html" }),
        cache: "no-store", signal: AbortSignal.timeout(12000)
      });
      setupEmailSent = reset.ok;
      if (!reset.ok) console.error("[Admin/CreateUser] Password setup email returned status", reset.status);
    } catch (error) {
      console.error("[Admin/CreateUser] Password setup email failed:", error.message);
    }
    return sendJson(res, 201, { created: true, setup_email_sent: setupEmailSent, message: setupEmailSent ? "Account created. A password setup link has been emailed to the user." : "Account created, but the password setup email could not be sent. Use Forgot password to send a new link." });
  }

  if (url.pathname === "/api/admin/users" && req.method === "GET") {
    if (!isWorkspaceAdministrator(req.auth)) return sendJson(res, 403, { error: "Only an Owner or Administrator can manage users." });
    const result = await getDatabasePool().query(
      'SELECT u.id, u.name, u.email, u."emailVerified" AS email_verified, u."createdAt" AS created_at, u.role AS auth_role, a.role, a.lead_access, a.career_access, a.active FROM neon_auth."user" u LEFT JOIN public.app_user_access a ON a.user_id = u.id::text ORDER BY u."createdAt" DESC LIMIT 200'
    );
    return sendJson(res, 200, { users: result.rows });
  }

  const accessMatch = url.pathname.match(/^\/api\/admin\/users\/([^/]+)\/access$/);
  if (accessMatch && req.method === "PATCH") {
    if (!isWorkspaceAdministrator(req.auth)) return sendJson(res, 403, { error: "Only an Owner or Administrator can change access." });
    const userId = decodeURIComponent(accessMatch[1]);
    const body = await readBody(req);
    const role = ["owner", "administrator", "lead_researcher", "career_manager", "viewer"].includes(body.role) ? body.role : null;
    const leadAccess = ["none", "read", "manage"].includes(body.lead_access) ? body.lead_access : null;
    const careerAccess = ["none", "read", "manage"].includes(body.career_access) ? body.career_access : null;
    if (!role || !leadAccess || !careerAccess || typeof body.active !== "boolean") return sendJson(res, 400, { error: "Provide a valid role, both workspace permissions, and active status." });
    if (role === "owner" && req.auth.access.role !== "owner") return sendJson(res, 403, { error: "Only the Owner can assign Owner access." });
    const existing = await getDatabasePool().query('SELECT a.role, u.id AS auth_user_id FROM public.app_user_access a LEFT JOIN neon_auth."user" u ON u.id::text = a.user_id WHERE a.user_id = $1', [userId]);
    if (!existing.rows[0]?.auth_user_id) return sendJson(res, 404, { error: "That account does not exist in Neon Auth. Create it in Neon Console first." });
    if (["owner", "administrator"].includes(existing.rows[0]?.role) && req.auth.access.role !== "owner") return sendJson(res, 403, { error: "Only the Owner can modify Owner or Administrator accounts." });
    if (existing.rows[0]?.role === "owner" && role !== "owner") return sendJson(res, 400, { error: "The Owner account cannot be demoted." });
    if (existing.rows[0]?.role === "owner" && body.active === false) return sendJson(res, 400, { error: "The Owner account cannot be deactivated. Transfer ownership first." });
    if (userId === req.auth.session.user.id && (body.active === false || role !== req.auth.access.role)) return sendJson(res, 400, { error: "You cannot deactivate or change your own role." });
    await getDatabasePool().query(
      "INSERT INTO public.app_user_access (user_id, role, lead_access, career_access, active) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, lead_access = EXCLUDED.lead_access, career_access = EXCLUDED.career_access, active = EXCLUDED.active, updated_at = now()",
      [userId, role, leadAccess, careerAccess, body.active]
    );
    await recordAudit(req.auth.session.user.id, "user_access_updated", "admin", userId, { role, lead_access: leadAccess, career_access: careerAccess, active: body.active });
    return sendJson(res, 200, { updated: true });
  }

  if (req.method === "GET" && url.pathname === "/api/summary") {
    const leads = await readLeads();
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
    let leads = await readLeads();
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


  if (req.method === "GET" && url.pathname === "/api/career/data") {
    const userId = req.auth.session.user.id;
    const result = await getDatabasePool().query(
      "INSERT INTO public.career_workspaces (user_id, career_data) VALUES ($1, $2::jsonb) ON CONFLICT (user_id) DO NOTHING RETURNING career_data",
      [userId, JSON.stringify({ saved: [], applications: [], profile: {} })]
    );
    const data = result.rows[0]?.career_data;
    if (data) return sendJson(res, 200, data);
    const existing = await getDatabasePool().query("SELECT career_data FROM public.career_workspaces WHERE user_id = $1 LIMIT 1", [userId]);
    return sendJson(res, 200, existing.rows[0]?.career_data || { saved: [], applications: [], profile: {} });
  }

  if (req.method === "POST" && url.pathname === "/api/career/data") {
    const body = await readBody(req);
    const data = {
      saved: Array.isArray(body.saved) ? body.saved.filter((item) => item && typeof item.id === "string").slice(0, 2000) : [],
      applications: Array.isArray(body.applications) ? body.applications.filter((item) => item && typeof item.id === "string").slice(0, 2000) : [],
      profile: body.profile && typeof body.profile === "object" && !Array.isArray(body.profile) ? body.profile : {}
    };
    const userId = req.auth.session.user.id;
    await getDatabasePool().query(
      "INSERT INTO public.career_workspaces (user_id, career_data) VALUES ($1, $2::jsonb) ON CONFLICT (user_id) DO UPDATE SET career_data = EXCLUDED.career_data, updated_at = now()",
      [userId, JSON.stringify(data)]
    );
    return sendJson(res, 200, { saved: data.saved.length, applications: data.applications.length });
  }


  if (req.method === "POST" && url.pathname === "/api/career/ai-draft") {
    const body = await readBody(req);
    const profile = body.profile && typeof body.profile === "object" ? body.profile : {};
    const job = body.job && typeof body.job === "object" ? body.job : {};
    if (!String(profile.cvText || "").trim()) return sendJson(res, 400, { error: "Upload your CV in Career Workspace before generating an application." });
    if (!String(job.title || "").trim() || !String(job.description || "").trim()) return sendJson(res, 400, { error: "Enter a job title and full job description before generating an application." });
    if (!String(job.company || "").trim()) return sendJson(res, 400, { error: "Enter the employer or company name. It is required in every application message." });
    const kind = ["application_email", "cover_letter", "recruiter_message", "whatsapp_message", "application_answers"].includes(body.kind) ? body.kind : "application_email";
    const tone = ["natural", "concise", "confident"].includes(body.tone) ? body.tone : "natural";
    const result = buildCareerDraft({ profile, job, kind, tone });
    return sendJson(res, 200, { ...result, model: "Free CV-based drafting (no API key)" });
  }

  if (req.method === "POST" && url.pathname === "/api/career/contact") {
    const body = await readBody(req);
    const job = body.job && typeof body.job === "object" ? body.job : {};
    const listingUrl = String(job.url || "").trim();
    const companyUrl = String(job.companyUrl || "").trim();
    if (!listingUrl || !/^https:\/\//i.test(listingUrl)) return sendJson(res, 400, { error: "A valid HTTPS job listing URL is required." });
    const emails = new Map();
    const checked = [];
    const errors = [];
    const addEmails = (values, source) => values.forEach((email) => emails.set(email.toLowerCase(), { email, source }));
    if (job.applicationEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(job.applicationEmail))) {
      addEmails([String(job.applicationEmail)], "Provided directly by the job listing");
    }
    const pages = [listingUrl];
    if (companyUrl && /^https:\/\//i.test(companyUrl)) {
      try {
        const base = new URL(companyUrl);
        pages.push(base.href, new URL("/contact", base).href, new URL("/contact-us", base).href, new URL("/careers", base).href);
      } catch {}
    }
    for (const page of [...new Set(pages)].slice(0, 5)) {
      try {
        const found = await inspectPublicPage(page);
        checked.push(found.source);
        addEmails(found.emails, found.source);
      } catch (error) {
        errors.push(error.message);
      }
    }
    return sendJson(res, 200, {
      emails: [...emails.values()].slice(0, 20),
      checked,
      errors: errors.slice(0, 5),
      applyUrl: String(job.applyUrl || job.url || ""),
      message: emails.size ? "Public contact email(s) found. Check the source and confirm the correct recipient before sending." : "No public email was found on the checked pages. Use the official application link or the employer's careers page."
    });
  }

  if (req.method === "GET" && url.pathname === "/api/career/opportunities") {
    const forceRefresh = url.searchParams.get("refresh") === "1";
    const cached = await getDatabasePool().query(
      "SELECT payload FROM public.career_feed_cache WHERE cache_key = $1 LIMIT 1",
      [CAREER_FEED_CACHE_KEY]
    );
    if (cached.rows[0]?.payload) careerFeedCache = cached.rows[0].payload;
    const cacheExpired = !careerFeedCache.at || Date.now() - careerFeedCache.at > 12 * 60 * 60 * 1000;
    let refreshErrors = null;
    if (forceRefresh || cacheExpired) {
      const feeds = [
        ["Remotive", "https://remotive.com/api/remote-jobs?limit=250"],
        ["Arbeitnow", "https://www.arbeitnow.com/api/job-board-api"]
      ];
      const settled = await Promise.allSettled(feeds.map(async ([source, endpoint]) => {
        const response = await fetch(endpoint, { signal: AbortSignal.timeout(20000), headers: { "Accept": "application/json", "User-Agent": "LeadFinderCareerWorkspace/1.0" } });
        if (!response.ok) throw new Error(source + " returned HTTP " + response.status);
        const json = await response.json();
        const rows = Array.isArray(json.jobs) ? json.jobs : Array.isArray(json.data) ? json.data : [];
        return rows.map((job) => ({
          id: String(job.id || job.slug || job.url || job.title),
          title: String(job.title || "Untitled role"),
          company: String(job.company_name || job.company || "Company not listed"),
          location: String(job.candidate_required_location || job.location || (job.remote ? "Remote" : "Location not stated")),
          description: String(job.description || job.description_text || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").slice(0, 1200),
          url: String(job.url || job.apply_url || ""),
          applyUrl: String(job.apply_url || job.application_url || job.url || ""),
          companyUrl: String(job.company_url || job.company_website || job.companyUrl || ""),
          applicationEmail: String(job.application_email || job.apply_email || job.recruiter_email || job.contact_email || ""),
          type: String(job.job_type || job.jobType || ""),
          tags: Array.isArray(job.tags) ? job.tags.map(String).slice(0, 12) : [],
          date: String(job.publication_date || job.created_at || ""),
          remote: Boolean(job.remote || /remote|worldwide/i.test(String(job.candidate_required_location || job.location || ""))),
          source,
          sourceUrl: source === "Arbeitnow" ? "https://www.arbeitnow.com/" : String(job.url || "")
        })).filter((job) => job.url.startsWith("https://") && job.title);
      }));
      const items = [];
      const errors = [];
      let successfulSources = 0;
      for (const result of settled) {
        if (result.status === "fulfilled") {
          successfulSources += 1;
          items.push(...result.value);
        } else errors.push(result.reason?.message || "A job source could not be reached.");
      }
      refreshErrors = errors;
      // Keep usable results from any healthy source. Never replace a good cache with
      // an all-sources-failed response, which would otherwise hide jobs for 12 hours.
      if (successfulSources > 0) {
        const unique = new Map(items.map((item) => [item.url, item]));
        careerFeedCache = { at: Date.now(), items: [...unique.values()].slice(0, 250), errors };
        await getDatabasePool().query(
          "INSERT INTO public.career_feed_cache (cache_key, payload) VALUES ($1, $2::jsonb) ON CONFLICT (cache_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()",
          [CAREER_FEED_CACHE_KEY, JSON.stringify(careerFeedCache)]
        );
      }
    }
    return sendJson(res, 200, {
      opportunities: careerFeedCache.items,
      errors: refreshErrors || careerFeedCache.errors,
      updatedAt: careerFeedCache.at,
      cached: !forceRefresh && !cacheExpired
    });
  }

  if (req.method === "POST" && url.pathname === "/api/export") {
    const body = await readBody(req);
    const format = ["json", "csv", "pdf"].includes(body.format) ? body.format : "csv";
    const fields = Array.isArray(body.fields) ? body.fields : [];
    const allowedFields = {
      name: "Business Name", industry: "Industry", city: "City", address: "Address",
      phone: "Phone", publicEmail: "Public Email", website: "Website recorded",
      verifiedWebsite: "Verified website", websiteStatus: "Website status",
      facebook: "Facebook", instagram: "Instagram", linkedin: "LinkedIn", tiktok: "TikTok",
      qualification: "Qualification", outreachStatus: "Outreach status",
      activeBusiness: "Verified active", businessDescription: "Business description",
      serviceRationale: "Service rationale", recommendedServices: "Recommended services",
      notes: "Research notes", osmUrl: "Source URL", contactCandidates: "Extracted phone candidates", emailCandidates: "Extracted email candidates", contactExtraction: "Contact extraction details", outreachHistory: "Outreach activity history"
    };
    const selectedFields = [...new Set(fields)].filter((field) => Object.hasOwn(allowedFields, field));
    if (!selectedFields.length) return sendJson(res, 400, { error: "Choose at least one field to export." });
    const requestedIds = Array.isArray(body.ids) ? new Set(body.ids.map(String)) : null;
    const leads = (await readLeads()).filter((lead) => !requestedIds || requestedIds.has(lead.id));
    if (format === "pdf") {
      const rows = leads.map((lead) => Object.fromEntries(selectedFields.map((field) => [field, lead[field] ?? ""])));
      const pdf = createProspectPdf(rows, selectedFields, allowedFields);
      res.writeHead(200, { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="cropptech-prospects.pdf"', "Content-Length": pdf.length, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      return res.end(pdf);
    }
    if (format === "json") {
      const rows = leads.map((lead) => Object.fromEntries(selectedFields.map((field) => [field, lead[field] ?? ""])));
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="cropptech-prospects.json"', "Cache-Control": "no-store" });
      return res.end(JSON.stringify(rows, null, 2));
    }
    const quote = (value) => '"' + String(value && typeof value === "object" ? JSON.stringify(value) : Array.isArray(value) ? value.join("; ") : value ?? "").replace(/"/g, '""') + '"';
    const rows = leads.map((lead) => selectedFields.map((field) => quote(lead[field])).join(","));
    res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="cropptech-prospects.csv"', "Cache-Control": "no-store" });
    return res.end([selectedFields.map((field) => quote(allowedFields[field])).join(","), ...rows].join("\r\n"));
  }


  const extractMatch = url.pathname.match(/^\/api\/leads\/([^/]+)\/extract-contacts$/);
  if (req.method === "POST" && extractMatch) {
    const id = decodeURIComponent(extractMatch[1]);
    const leads = await readLeads();
    const index = leads.findIndex((lead) => lead.id === id || leadId(lead) === id);
    if (index < 0) return sendJson(res, 404, { error: "Prospect not found." });
    const lead = leads[index];
    let site = lead.verifiedWebsite || lead.website;
    if (!site) return sendJson(res, 400, { error: "No website is recorded. Add a verified website first." });
    if (!/^https?:\/\//i.test(site)) site = "https://" + site;
    let base;
    try { base = new URL(site); } catch { return sendJson(res, 400, { error: "The recorded website URL is invalid." }); }
    const pages = [base.href, new URL("/contact", base).href, new URL("/contact-us", base).href, new URL("/about", base).href];
    const phones = new Set();
    const emails = new Set();
    const sources = [];
    const errors = [];
    for (const page of [...new Set(pages)]) {
      try {
        const found = await inspectPublicPage(page);
        found.phones.forEach((value) => phones.add(value));
        found.emails.forEach((value) => emails.add(value));
        if (found.phones.length || found.emails.length) sources.push(found.source);
      } catch (error) { errors.push(error.message); }
    }
    const foundPhones = [...phones];
    const foundEmails = [...emails];
    leads[index] = {
      ...lead,
      contactCandidates: [...new Set([...(lead.contactCandidates || []), ...foundPhones])].slice(0, 50),
      emailCandidates: [...new Set([...(lead.emailCandidates || []), ...foundEmails])].slice(0, 50),
      contactExtraction: { checkedAt: new Date().toISOString(), sources: [...new Set([...(lead.contactExtraction?.sources || []), ...sources])], errors: errors.slice(0, 8) },
      updatedAt: new Date().toISOString()
    };
    await saveLeads(leads);
    return sendJson(res, 200, { lead: leads[index], foundPhones, foundEmails, sources, errors });
  }

  const activityMatch = url.pathname.match(/^\/api\/leads\/([^/]+)\/activity$/);
  if (req.method === "POST" && activityMatch) {
    const id = decodeURIComponent(activityMatch[1]);
    const body = await readBody(req);
    const leads = await readLeads();
    const index = leads.findIndex((lead) => lead.id === id || leadId(lead) === id);
    if (index < 0) return sendJson(res, 404, { error: "Prospect not found." });
    if (!["email", "whatsapp", "call"].includes(body.channel) || !["opened", "marked_sent", "call_started", "call_completed"].includes(body.action)) return sendJson(res, 400, { error: "Invalid outreach activity." });
    const event = { channel: body.channel, action: body.action, at: new Date().toISOString(), note: typeof body.note === "string" ? body.note.slice(0, 400) : "" };
    leads[index] = { ...leads[index], outreachHistory: [...(leads[index].outreachHistory || []), event].slice(-200), updatedAt: event.at };
    await saveLeads(leads);
    return sendJson(res, 201, { lead: leads[index], activity: event });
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
    const leads = await readLeads();
    const index = leads.findIndex((lead) => lead.id === id || leadId(lead) === id);
    if (index < 0) return sendJson(res, 404, { error: "Prospect not found." });

    const updates = {};
    if (typeof body.qualification === "string" && allowedQualification.includes(body.qualification)) updates.qualification = body.qualification;
    if (typeof body.outreachStatus === "string" && allowedOutreach.includes(body.outreachStatus)) updates.outreachStatus = body.outreachStatus;
    if (typeof body.notes === "string") updates.notes = body.notes.slice(0, 5000);
    if (typeof body.verifiedWebsite === "string") updates.verifiedWebsite = body.verifiedWebsite.slice(0, 500);
    if (typeof body.phone === "string") updates.phone = body.phone.slice(0, 80);
    if (typeof body.publicEmail === "string") updates.publicEmail = body.publicEmail.slice(0, 200);
    if (typeof body.activeBusiness === "boolean") updates.activeBusiness = body.activeBusiness;
    if (typeof body.businessDescription === "string") updates.businessDescription = body.businessDescription.slice(0, 5000);
    if (typeof body.serviceRationale === "string") updates.serviceRationale = body.serviceRationale.slice(0, 5000);
    if (Array.isArray(body.recommendedServices)) updates.recommendedServices = body.recommendedServices.filter((item) => typeof item === "string").slice(0, 20);
    leads[index] = { ...leads[index], ...updates, updatedAt: new Date().toISOString() };
    await saveLeads(leads);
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

export async function handler(req, res) {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  if (url.pathname.startsWith("/api/")) {
    try {
      const publicAuthRoute = ["/api/auth/config", "/api/auth/session", "/api/auth/sign-in", "/api/auth/sign-out", "/api/auth/reset-password", "/api/auth/request-password-reset", "/api/auth/send-verification-otp", "/api/auth/verify-email-otp"].includes(url.pathname);
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        const origin = req.headers.origin;
        const host = req.headers.host;
        if (origin && host && new URL(origin).host !== host) return sendJson(res, 403, { error: "Cross-origin requests are not allowed." });
        if (!origin && req.headers["sec-fetch-site"] === "cross-site") return sendJson(res, 403, { error: "Cross-site requests are not allowed." });
      }
      if (!publicAuthRoute) {
        const auth = await authenticateRequest(req);
        if (!auth.ok) return sendJson(res, auth.status, { error: auth.error });
        const isAdminRoute = url.pathname.startsWith("/api/admin/");
        const workspace = url.pathname.startsWith("/api/career/") ? "career" : "leads";
        const minimum = req.method === "GET" || url.pathname === "/api/export" ? "read" : "manage";
        if (!isAdminRoute && !hasWorkspaceAccess(auth.access, workspace, minimum)) return sendJson(res, 403, { error: "You do not have " + minimum + " access to the " + workspace + " workspace." });
        req.auth = auth;
      }
      await handleApi(req, res, url);
    } catch (error) {
      console.error("[Auth/API]", error);
      sendJson(res, 500, { error: "The request could not be completed. Check the server configuration." });
    }
    return;
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    try {
      const auth = await authenticateRequest(req);
      if (!auth.ok) { res.writeHead(302, { Location: "/auth.html", "Cache-Control": "no-store" }); return res.end(); }
      if (!hasWorkspaceAccess(auth.access, "leads", "read") && !hasWorkspaceAccess(auth.access, "career", "read")) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        return res.end("Your account does not have workspace access.");
      }
    } catch (error) {
      console.error("[Auth/Page]", error);
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      return res.end("Authentication is temporarily unavailable. Please try again later.");
    }
  }
  serveStatic(req, res, url);

}