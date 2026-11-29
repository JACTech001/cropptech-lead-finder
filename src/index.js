import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG_PATH = path.join(ROOT, "config.json");
const API_KEY = process.env.GOOGLE_PLACES_API_KEY;
const API_URL = "https://places.googleapis.com/v1/places:searchText";

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.nationalPhoneNumber",
  "places.internationalPhoneNumber",
  "places.websiteUri",
  "places.rating",
  "places.userRatingCount",
  "places.googleMapsUri",
  "places.businessStatus",
  "nextPageToken"
].join(",");

function readConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error("config.json was not found in the project root.");
  }
  return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function clean(value) {
  return value === undefined || value === null || value === "" ? "" : String(value);
}

function dedupeKey(place) {
  if (place.id) return `place:${place.id}`;
  const name = clean(place.displayName?.text).trim().toLowerCase();
  const address = clean(place.formattedAddress).trim().toLowerCase();
  return `${name}|${address}`;
}

async function requestPlaces(body, config) {
  let lastError;

  for (let attempt = 1; attempt <= config.maxRetries; attempt++) {
    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": API_KEY,
          "X-Goog-FieldMask": FIELD_MASK
        },
        body: JSON.stringify(body)
      });

      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        const message = payload?.error?.message || `Google Places returned HTTP ${response.status}`;
        const retryable = response.status === 429 || response.status >= 500;
        if (retryable && attempt < config.maxRetries) {
          await sleep(1000 * attempt * attempt);
          continue;
        }
        throw new Error(`${message} (HTTP ${response.status})`);
      }

      return payload;
    } catch (error) {
      lastError = error;
      if (attempt < config.maxRetries && !(String(error.message).includes("HTTP 4"))) {
        await sleep(1000 * attempt * attempt);
        continue;
      }
      break;
    }
  }

  throw lastError || new Error("Google Places request failed.");
}

async function searchOne(industry, city, config, leadsById) {
  const query = `${industry} in ${city}, ${config.countrySuffix}`;
  let pageToken;
  let page = 0;
  let scanned = 0;
  let added = 0;

  console.log(`\nSearching: ${query}`);

  do {
    page += 1;
    const body = {
      textQuery: query,
      pageSize: Math.min(Math.max(config.pageSize || 20, 1), 20)
    };
    if (pageToken) body.pageToken = pageToken;

    const result = await requestPlaces(body, config);
    const places = result.places || [];
    scanned += places.length;

    for (const place of places) {
      // A missing websiteUri means only that Google did not return a website.
      // It is not proof that the business has no website.
      if (place.websiteUri) continue;

      const key = dedupeKey(place);
      if (leadsById.has(key)) {
        const existing = leadsById.get(key);
        existing.searchQueries.add(query);
        continue;
      }

      leadsById.set(key, {
        placeId: clean(place.id),
        name: clean(place.displayName?.text) || "Name not provided",
        industry,
        city,
        address: clean(place.formattedAddress),
        phone: clean(place.nationalPhoneNumber || place.internationalPhoneNumber),
        websiteStatus: "No website returned by Google Places — verify manually",
        websiteUri: "",
        rating: place.rating ?? "",
        reviewCount: place.userRatingCount ?? 0,
        businessStatus: clean(place.businessStatus),
        mapsUrl: clean(place.googleMapsUri),
        publicEmail: "",
        emailStatus: "Not provided by Google Places; research separately",
        qualification: "Unverified prospect",
        searchQueries: new Set([query])
      });
      added += 1;
    }

    console.log(`  Page ${page}: scanned ${places.length}; new no-website listings ${added}; total unique ${leadsById.size}`);
    pageToken = result.nextPageToken || undefined;

    if (pageToken && page < config.maxPagesPerSearch) {
      await sleep(config.pageDelayMs);
    }
  } while (pageToken && page < config.maxPagesPerSearch);

  return { query, scanned, added };
}

function csvEscape(value) {
  const text = clean(value).replace(/"/g, '""');
  return `"${text}"`;
}

function toCsv(leads) {
  const headers = [
    "Business Name", "Industry", "City", "Address", "Public Phone",
    "Public Email", "Email Status", "Website Status", "Website",
    "Rating", "Review Count", "Business Status", "Google Maps URL",
    "Place ID", "Search Queries", "Qualification"
  ];

  const rows = leads.map((lead) => [
    lead.name,
    lead.industry,
    lead.city,
    lead.address,
    lead.phone,
    lead.publicEmail,
    lead.emailStatus,
    lead.websiteStatus,
    lead.websiteUri,
    lead.rating,
    lead.reviewCount,
    lead.businessStatus,
    lead.mapsUrl,
    lead.placeId,
    [...lead.searchQueries].join(" | "),
    lead.qualification
  ].map(csvEscape).join(","));

  return [headers.map(csvEscape).join(","), ...rows].join("\n");
}

function sortLeads(leads) {
  return leads.sort((a, b) =>
    (Number(b.reviewCount) - Number(a.reviewCount)) ||
    (Number(b.rating) - Number(a.rating)) ||
    a.name.localeCompare(b.name)
  );
}

async function main() {
  if (!API_KEY) {
    console.error("Missing GOOGLE_PLACES_API_KEY. Copy .env.example to .env and add your key.");
    process.exitCode = 1;
    return;
  }

  const config = readConfig();
  const leadsById = new Map();
  const totalSearches = config.countries.reduce(
    (sum, country) => sum + country.cities.length * config.industries.length, 0
  );

  console.log("CroppTech Lead Finder");
  console.log(`Planned searches: ${totalSearches}`);
  console.log("This tool finds listings where Google Places does not return a website. Manually verify website status and business activity before outreach.");

  let completed = 0;
  for (const country of config.countries) {
    config.countrySuffix = country.name;

    for (const city of country.cities) {
      for (const industry of config.industries) {
        try {
          await searchOne(industry, city, config, leadsById);
        } catch (error) {
          console.error(`  Search failed: ${error.message}`);
        }
        completed += 1;
        console.log(`Progress: ${completed}/${totalSearches} searches`);
        await sleep(config.requestDelayMs);
      }
    }
  }

  const leads = sortLeads([...leadsById.values()]);
  const outputDir = path.join(ROOT, config.outputDirectory || "output");
  fs.mkdirSync(outputDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const csvPath = path.join(outputDir, `cropptech-leads-${timestamp}.csv`);
  const jsonPath = path.join(outputDir, `cropptech-leads-${timestamp}.json`);

  fs.writeFileSync(csvPath, toCsv(leads), "utf8");
  fs.writeFileSync(jsonPath, JSON.stringify(leads.map((lead) => ({
    ...lead,
    searchQueries: [...lead.searchQueries]
  })), null, 2), "utf8");

  console.log("\nResearch run complete.");
  console.log(`Unique listings without a returned website: ${leads.length}`);
  console.log(`CSV: ${path.relative(ROOT, csvPath)}`);
  console.log(`JSON: ${path.relative(ROOT, jsonPath)}`);
  console.log("\nNote: Google Places does not provide business email addresses in this field set. Enrich emails from official public business pages/directories and verify before contacting.");
}

main().catch((error) => {
  console.error(`Fatal error: ${error.message}`);
  process.exitCode = 1;
});
