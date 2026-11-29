# CroppTech Lead Finder

A free-first Node.js command-line tool for discovering Nigerian business prospects using OpenStreetMap data. It uses Nominatim to find city boundaries and the Overpass API to search mapped businesses.

**No Google API key, API key signup, or Google billing account is required.** The project uses Node.js built-in `fetch`; there are no npm runtime dependencies.

## What it finds

The tool searches OpenStreetMap for named businesses and services such as shops, offices, healthcare providers, schools, restaurants, hotels, trades, and other mapped business types. It exports listings where OpenStreetMap does not have a website recorded.

It can also capture public contact details when they are present in map data:
- Business phone number
- Public email address
- Website
- Facebook, Instagram, LinkedIn and TikTok links
- Address and map coordinates

## Important: understand the data

OpenStreetMap is a community-maintained map, not a complete business directory.

- A business missing a website tag is **not confirmed to be without a website**. It means only that no website is recorded in OpenStreetMap.
- Phone numbers, emails, social links and addresses may be missing or outdated.
- Some businesses may not be mapped at all.
- Treat every result as an unverified prospect. Independently research the business before outreach.

This tool is for discovery, not proof that a company needs a website or CroppTech service.

## Requirements

- Node.js 20 or newer
- Internet connection

No Google Cloud project, API key, or billing account is needed.

## Setup — Windows PowerShell

Clone the repository:

```powershell
git clone https://github.com/JACTech001/cropptech-lead-finder.git
cd cropptech-lead-finder
```

Install dependencies (there are currently none):

```powershell
npm install
```

Check the JavaScript:

```powershell
npm run check
```

Run the lead finder:

```powershell
npm start
```

## Setup — macOS / Linux

```bash
git clone https://github.com/JACTech001/cropptech-lead-finder.git
cd cropptech-lead-finder
npm install
npm run check
npm start
```

## Configure your searches

Open `config.json`.

- `country`: country used when looking up city boundaries.
- `cities`: cities to search.
- `maxCitiesPerRun`: maximum number of cities searched in one run. The default is 5 to keep use of shared public services modest. Increase it gradually when needed; set it to the number of cities you want to process.
- `nominatimDelayMs`: pause after geocoding. Keep this at 1000 ms or higher.
- `overpassDelayMs`: pause between city searches. The default is 10 seconds.
- `maxRetries` and `retryDelayMs`: retry settings for temporary service errors.

The tool processes one city at a time. It caches city boundaries in `cache/geocoding.json`, so later runs do not need to geocode the same city again.

## Output

Each run creates timestamped CSV and JSON files in `output/`, and refreshes:

- `output/latest.csv`
- `output/latest.json`

The CSV is suitable for opening in Excel. It includes business name, industry, city, address, public phone and email, website status, social links, coordinates, and the OpenStreetMap source link.

The tool saves progress after each city. If a later city fails, results collected from earlier cities remain in the output files.

## Shared-service usage and attribution

Nominatim and public Overpass instances are shared community services, not unlimited commercial APIs. This project deliberately uses sequential requests, delays, caching, and retries. Do not remove those safeguards or run many copies in parallel. For frequent or large-scale commercial use, use a provider that permits your usage or host your own OSM infrastructure.

OpenStreetMap data is available under the Open Database License (ODbL). Give attribution when using or publishing the data: **© OpenStreetMap contributors** — https://www.openstreetmap.org/copyright.

## Responsible prospecting

- Verify the business is operating and independently check its website.
- Use only publicly published business contact information.
- Identify CroppTech clearly and explain why you are contacting the business.
- Respect opt-out requests and applicable privacy and anti-spam laws.
- Do not send bulk unsolicited messages.

## Troubleshooting

**Could not find a map boundary:** try the official/common city name in `config.json`.

**HTTP 429 or 503:** a shared public service may be busy or rate-limiting requests. Wait before retrying; do not increase request frequency.

**Few results:** OpenStreetMap coverage varies by city and business category. Try another city and supplement results with manual research.

**No email or phone:** these details are often not present in map data. Do not guess them.

## Security

The free-first version does not need a `.env` file or API secret. Do not add private credentials to the repository.
