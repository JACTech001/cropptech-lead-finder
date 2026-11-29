import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG_PATH = path.join(ROOT, "config.json");
const CACHE_DIR = path.join(ROOT, "cache");
const CACHE_PATH = path.join(CACHE_DIR, "geocoding.json");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clean = (value) => value === undefined || value === null ? "" : String(value).trim();

function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function readConfig() {
  if (!fs.existsSync(CONFIG_PATH)) throw new Error("config.json was not found in the project root.");
  const config = readJson(CONFIG_PATH);
  if (!config?.country || !Array.isArray(config.cities) || !config.cities.length) {
    throw new Error("config.json must contain a country and at least one city.");
  }
  return config;
}

function hasWebsite(tags) {
  return Boolean(tags.website || tags["contact:website"] || tags.url);
}

function classifyBusiness(tags) {
  const pairs = [
    ["office", "estate_agent", "Real estate"],
    ["office", "property_management", "Property management"],
    ["office", "lawyer", "Legal services"],
    ["office", "accountant", "Accounting"],
    ["office", "architect", "Architecture"],
    ["office", "consulting", "Business consulting"],
    ["office", "it", "IT services"],
    ["office", "logistics", "Logistics"],
    ["office", "company", "Business services"],
    ["healthcare", "dentist", "Dental clinic"],
    ["healthcare", "doctor", "Medical clinic"],
    ["healthcare", "clinic", "Medical clinic"],
    ["healthcare", "physiotherapist", "Health services"],
    ["amenity", "pharmacy", "Pharmacy"],
    ["amenity", "hospital", "Hospital"],
    ["amenity", "clinic", "Medical clinic"],
    ["amenity", "doctors", "Medical clinic"],
    ["amenity", "dentist", "Dental clinic"],
    ["amenity", "school", "School"],
    ["amenity", "college", "College"],
    ["amenity", "university", "University"],
    ["amenity", "restaurant", "Restaurant"],
    ["amenity", "cafe", "Cafe"],
    ["amenity", "fast_food", "Food business"],
    ["shop", "clothes", "Fashion retail"],
    ["shop", "fashion", "Fashion retail"],
    ["shop", "furniture", "Furniture retail"],
    ["shop", "electronics", "Electronics retail"],
    ["shop", "computer", "Computer retail"],
    ["shop", "car", "Car dealership"],
    ["shop", "car_repair", "Auto repair"],
    ["craft", "carpenter", "Carpentry"],
    ["craft", "builder", "Construction"],
    ["craft", "electrician", "Electrical services"],
    ["craft", "plumber", "Plumbing"],
    ["craft", "photographer", "Photography"],
    ["craft", "tailor", "Fashion / tailoring"],
    ["craft", "hairdresser", "Beauty / hair salon"],
    ["shop", "beauty", "Beauty retail"],
    ["shop", "hairdresser", "Beauty / hair salon"],
    ["shop", "chemist", "Pharmacy"],
    ["tourism", "hotel", "Hotel"],
    ["tourism", "guest_house", "Guest house"],
    ["tourism", "hostel", "Accommodation"],
    ["leisure", "fitness_centre", "Fitness business"],
    ["leisure", "sports_centre", "Sports business"],
    ["industrial", "factory", "Manufacturing"],
    ["industrial", "warehouse", "Warehousing"]
  ];

  for (const [key, value, label] of pairs) {
    if (tags[key] === value) return label;
  }
  if (tags.shop) return `Retail — ${tags.shop.replaceAll("_", " ")}`;
  if (tags.office) return `Office — ${tags.office.replaceAll("_", " ")}`;
  if (tags.amenity) return `Service — ${tags.amenity.replaceAll("_", " ")}`;
  if (tags.craft) return `Trade — ${tags.craft.replaceAll("_", " ")}`;
  if (tags.tourism) return `Tourism — ${tags.tourism.replaceAll("_", " ")}`;
  return "Other business";
}

function getAddress(tags, city, country) {
  if (tags["addr:full"]) return tags["addr:full"];
  const parts = [
    [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" "),
    tags["addr:suburb"] || tags["addr:neighbourhood"],
    tags["addr:city"] || city,
    tags["addr:state"],
    tags["addr:postcode"],
    country
  ].filter(Boolean);
  return [...new Set(parts)].join(", ");
}

function extractLead(element, city, country) {
  const tags = element.tags || {};
  const coordinates = element.type === "node" ? element : element.center || {};
  const website = clean(tags.website || tags["contact:website"] || tags.url);
  const phone = clean(tags["contact:phone"] || tags.phone || tags["contact:mobile"] || tags.mobile);
  const email = clean(tags["contact:email"] || tags.email);

  return {
    name: clean(tags.name || tags["name:en"]),
    industry: classifyBusiness(tags),
    city,
    country,
    address: getAddress(tags, city, country),
    phone,
    publicEmail: email,
    website,
    websiteStatus: website ? "Website recorded in OpenStreetMap" : "Website not recorded in OpenStreetMap — research required",
    facebook: clean(tags["contact:facebook"] || tags.facebook),
    instagram: clean(tags["contact:instagram"] || tags.instagram),
    linkedin: clean(tags["contact:linkedin"] || tags.linkedin),
    tiktok: clean(tags["contact:tiktok"] || tags.tiktok),
    latitude: coordinates.lat ?? "",
    longitude: coordinates.lon ?? "",
    source: "OpenStreetMap",
    osmType: element.type,
    osmId: element.id,
    osmUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
    qualification: "Unverified prospect"
  };
}

async function fetchJson(url, options = {}, retries = 2, retryDelayMs = 5000) {
  let lastError;
  for (let attempt = 1; attempt <= retries + 1; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        headers: {
          "User-Agent": "CroppTechLeadFinder/1.0 (https://github.com/JACTech001/cropptech-lead-finder)",
          "Accept": "application/json",
          ...(options.headers || {})
        },
        signal: AbortSignal.timeout(120000)
      });
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
        if (![429, 502, 503, 504].includes(response.status)) {
          error.retryable = false;
          throw error;
        }
        if (attempt > retries) throw error;
        lastError = error;
      } else {
        return await response.json();
      }
    } catch (error) {
      if (error.retryable === false) throw error;
      lastError = error;
      if (attempt > retries) break;
    }
    const wait = retryDelayMs * attempt * attempt;
    console.log(`  Temporary service issue. Retrying in ${Math.round(wait / 1000)} seconds...`);
    await sleep(wait);
  }
  throw lastError || new Error("Request failed.");
}

async function geocodeCity(city, country, cache, config) {
  const key = `${city}, ${country}`.toLowerCase();
  if (cache[key]) {
    console.log("  Using saved city coordinates.");
    return cache[key];
  }

  const query = encodeURIComponent(`${city}, ${country}`);
  const url = `${config.nominatimUrl}?q=${query}&format=jsonv2&limit=1&addressdetails=1`;
  const results = await fetchJson(url, {}, config.maxRetries, config.retryDelayMs);
  const place = results[0];
  if (!place?.boundingbox) throw new Error(`Could not find a map boundary for ${city}, ${country}.`);

  const [south, north, west, east] = place.boundingbox.map(Number);
  const bounds = { south, west, north, east };
  cache[key] = bounds;
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2));
  return bounds;
}

function buildOverpassQuery(bounds, config) {
  const box = `${bounds.south},${bounds.west},${bounds.north},${bounds.east}`;
  const filters = [
    'nwr["name"]["shop"]',
    'nwr["name"]["office"]',
    'nwr["name"]["craft"]',
    'nwr["name"]["healthcare"]',
    'nwr["name"]["amenity"~"pharmacy|hospital|clinic|doctors|dentist|school|college|university|restaurant|cafe|fast_food|bank|car_repair|car_wash|fuel|marketplace"]',
    'nwr["name"]["tourism"~"hotel|guest_house|hostel|motel|attraction"]',
    'nwr["name"]["leisure"~"fitness_centre|sports_centre|stadium"]',
    'nwr["name"]["industrial"]'
  ];
  return `[out:json][timeout:${config.overpassTimeoutSeconds}];(\n${filters.map((filter) => `  ${filter}(${box});`).join("\n")}\n);out center tags;`;
}

async function searchCity(city, country, config) {
  console.log(`\nSearching OpenStreetMap: ${city}, ${country}`);
  const cache = readJson(CACHE_PATH, {});
  const bounds = await geocodeCity(city, country, cache, config);
  await sleep(config.nominatimDelayMs);

  const query = buildOverpassQuery(bounds, config);
  const result = await fetchJson(config.overpassUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: new URLSearchParams({ data: query }).toString()
  }, config.maxRetries, config.retryDelayMs);

  const elements = result.elements || [];
  const leads = [];
  let excludedWithWebsite = 0;

  for (const element of elements) {
    const tags = element.tags || {};
    if (!tags.name && !tags["name:en"]) continue;
    if (hasWebsite(tags)) {
      excludedWithWebsite += 1;
      continue;
    }
    leads.push(extractLead(element, city, country));
  }

  console.log(`  Map objects returned: ${elements.length}`);
  console.log(`  Listings with a recorded website excluded: ${excludedWithWebsite}`);
  console.log(`  Potential leads without a recorded website: ${leads.length}`);
  return leads;
}

function deduplicate(leads) {
  const unique = new Map();
  for (const lead of leads) {
    const key = `${lead.osmType}/${lead.osmId}`;
    if (!unique.has(key)) unique.set(key, lead);
  }
  return [...unique.values()].sort((a, b) =>
    a.city.localeCompare(b.city) || a.industry.localeCompare(b.industry) || a.name.localeCompare(b.name)
  );
}

function csvEscape(value) {
  const text = clean(value).replace(/"/g, '""');
  return `"${text}"`;
}

function toCsv(leads) {
  const headers = [
    "Business Name", "Industry", "City", "Country", "Address", "Public Phone",
    "Public Email", "Website", "Website Status", "Facebook", "Instagram", "LinkedIn",
    "TikTok", "Latitude", "Longitude", "Source", "OSM Type", "OSM ID", "OpenStreetMap URL",
    "Qualification"
  ];
  const rows = leads.map((lead) => [
    lead.name, lead.industry, lead.city, lead.country, lead.address, lead.phone,
    lead.publicEmail, lead.website, lead.websiteStatus, lead.facebook, lead.instagram,
    lead.linkedin, lead.tiktok, lead.latitude, lead.longitude, lead.source, lead.osmType,
    lead.osmId, lead.osmUrl, lead.qualification
  ].map(csvEscape).join(","));
  return [headers.map(csvEscape).join(","), ...rows].join("\r\n");
}

function writeOutputs(leads, config, timestamp) {
  const outputDir = path.join(ROOT, config.outputDirectory || "output");
  fs.mkdirSync(outputDir, { recursive: true });
  const json = JSON.stringify(leads, null, 2);
  const csv = toCsv(leads);
  const csvPath = path.join(outputDir, `cropptech-leads-${timestamp}.csv`);
  const jsonPath = path.join(outputDir, `cropptech-leads-${timestamp}.json`);
  fs.writeFileSync(csvPath, csv, "utf8");
  fs.writeFileSync(jsonPath, json, "utf8");
  fs.writeFileSync(path.join(outputDir, "latest.csv"), csv, "utf8");
  fs.writeFileSync(path.join(outputDir, "latest.json"), json, "utf8");
  return { csvPath, jsonPath };
}

async function main() {
  const config = readConfig();
  const cities = config.cities.slice(0, config.maxCitiesPerRun || config.cities.length);
  const allLeads = [];
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  let completed = 0;

  console.log("\nCroppTech Lead Finder — OpenStreetMap edition");
  console.log("Free-first discovery. No API key or Google billing account is required.");
  console.log(`Cities this run: ${cities.join(", ")}`);
  console.log("A missing website tag means only that OpenStreetMap has no website recorded; it does not prove the business has no website.");
  console.log("Public map services are shared resources. This tool searches cities sequentially and pauses between requests.");

  for (const city of cities) {
    try {
      const cityLeads = await searchCity(city, config.country, config);
      allLeads.push(...cityLeads);
    } catch (error) {
      console.error(`  Could not complete ${city}: ${error.message}`);
    }
    completed += 1;
    const uniqueSoFar = deduplicate(allLeads);
    writeOutputs(uniqueSoFar, config, timestamp);
    console.log(`Progress: ${completed}/${cities.length} cities; ${uniqueSoFar.length} unique potential leads saved.`);
    if (completed < cities.length) await sleep(config.overpassDelayMs);
  }

  const leads = deduplicate(allLeads);
  const files = writeOutputs(leads, config, timestamp);
  console.log("\nResearch run complete.");
  console.log(`Unique potential leads: ${leads.length}`);
  console.log(`CSV: ${path.relative(ROOT, files.csvPath)}`);
  console.log(`JSON: ${path.relative(ROOT, files.jsonPath)}`);
  console.log("\nNext step: manually verify each business, its website, activity, and contact details before outreach.");
}

export { readConfig, searchCity, deduplicate };

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`Fatal error: ${error.message}`);
    process.exitCode = 1;
  });
}
