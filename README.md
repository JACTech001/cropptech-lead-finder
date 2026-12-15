# CroppTech Lead Finder

CroppTech Lead Finder is a free-first Nigerian business prospect discovery tool with a local browser dashboard. It uses OpenStreetMap's Nominatim and Overpass services; no Google API key, Google Cloud billing account, or paid API is required.

## Dashboard features

- Overview with a 200-prospect target and contact metrics.
- City selection for Nigerian business discovery.
- Prospect database with search and filters for city, industry, qualification, and public email availability.
- Prospect details with mapped public contact details and OpenStreetMap source.
- Research qualification and outreach tracking.
- Notes and a field for a website verified through independent research.
- Selective CSV, JSON and printable PDF exports.
- Email, WhatsApp and call preparation with individual previews and manual activity tracking.
- Public website contact lookup for published phone numbers and email addresses, with source URLs.
- Persistent local prospect data in `data/leads.json`.

The dashboard is designed for local use on the computer running the application. The server binds to `127.0.0.1`, not to a public network interface.

## Requirements

- Node.js 20 or newer
- Internet connection for OpenStreetMap discovery

No third-party npm runtime packages are required.

## Windows PowerShell setup

Clone the repository:

```powershell
git clone https://github.com/JACTech001/cropptech-lead-finder.git
cd cropptech-lead-finder
npm install
npm run check
npm start
```

Open this address in your browser:

```text
http://localhost:4173
```

Keep the PowerShell terminal running while using the dashboard. To stop the local server, press `Ctrl + C` in that terminal.

## macOS / Linux setup

```bash
git clone https://github.com/JACTech001/cropptech-lead-finder.git
cd cropptech-lead-finder
npm install
npm run check
npm start
```

Then open `http://localhost:4173`.

## Discovering prospects

1. Open the dashboard and choose **Find prospects**.
2. Select the cities you want to search.
3. Start discovery. Cities are processed sequentially and the dashboard displays progress.
4. Open **All prospects** to search and filter the saved businesses.
5. Open a prospect to review its mapped details, record your research, qualify it, and track outreach.

The dashboard initially selects five cities for a first run. You can select more or all 30 configured cities. Large runs can take time because public map services are shared community infrastructure and the tool deliberately pauses between city searches.

## Configuring cities

Edit `config.json` to change the country, city list, service endpoints, retry settings, and request delays. The dashboard reads the configured city list when it starts.

The CLI scanner remains available:

```powershell
npm run scan
```

The CLI writes timestamped CSV and JSON files to `output/`.

## Prospect data and backups

The browser dashboard stores research and outreach changes in:

```text
data/leads.json
```

This file is local to your computer and is intentionally excluded from Git. Back it up if you want to preserve your prospect database when moving computers or reinstalling the project. CSV and JSON exports are available from the dashboard.

## What "no website" means

The discovery query includes businesses that have no website recorded in their OpenStreetMap tags. This is **not proof that a business has no website**. A business may have a website that has not been added to the map.

The dashboard labels this as "Not recorded" and asks you to verify independently. Use the verified website field to record what you find. Do not pitch a business as having no website until you have checked.

OpenStreetMap contact data can be incomplete or outdated. A missing email or phone number does not mean the business has no public contact channel. Treat every listing as an unverified prospect and confirm that the business is active before outreach.

## Shared-service use and attribution

Nominatim and public Overpass instances are shared community services, not unlimited commercial APIs. The application uses sequential city searches, delays, geocoding cache, and retry handling. Do not run many copies in parallel or remove these safeguards. For frequent, large-scale commercial use, use a provider whose terms support your usage or host your own OSM infrastructure.

OpenStreetMap data is available under the Open Database License (ODbL). Give attribution when using or publishing the data: **© OpenStreetMap contributors** — https://www.openstreetmap.org/copyright.

## Responsible prospecting

- Verify the business is operating and independently check its website.
- Use only publicly published business contact information.
- Identify CroppTech clearly and explain why you are contacting the business.
- Respect opt-out requests and applicable privacy and anti-spam laws.
- Do not send bulk unsolicited messages.

## Troubleshooting

**Port 4173 is already in use:** close the other process or start with a different port, for example `$env:PORT=4174; npm start`, then open `http://localhost:4174`.

**HTTP 429 or 503:** a shared public service may be busy or rate-limiting requests. Wait before retrying; do not increase request frequency.

**Few results:** OpenStreetMap coverage varies by city and business category. Try another city and supplement results with manual research.

**No email or phone:** these details are often not present in map data. Do not guess them.

## Security

The local dashboard does not require credentials or API secrets. It is not an internet-hosted multi-user CRM. Do not expose its local server publicly without adding proper authentication and security controls.

### Email, WhatsApp and calling

The Email & Contact Outreach workspace builds editable, business-specific draft messages from the saved prospect details using local templates and rules. It does not call a paid AI service or send messages automatically. Gmail opens a pre-filled compose window; WhatsApp opens a pre-filled chat; calls use the device's `tel:` handler. You review and send messages or place calls yourself, then manually record the activity in the dashboard. Bulk outreach means selecting prospects and reviewing each draft one by one.

The contact lookup checks a recorded public website and common `/contact`, `/contact-us`, and `/about` pages for visible `mailto:`, `tel:`, email and phone patterns. Results are unverified candidates, not proof that a number is active or belongs to WhatsApp. Each result includes source pages where matches were found. Some websites block automated requests, require JavaScript, or publish contact details in images, so extraction will not find every contact. The lookup is limited to public HTTP/HTTPS sites and rejects private/local network destinations.


## Career CV and AI application writer

The Career Workspace accepts text-based PDF and DOCX CVs (up to 5 MB). The browser extracts the document text and saves the extracted text, filename, and upload date in the signed-in user's private Neon Career Workspace. The original file bytes are not retained. Scanned/image-only PDFs are not supported by the browser text extractor.

To enable AI application drafts, configure these Vercel environment variables for the project:

- `OPENAI_API_KEY` — secret API key for an OpenAI-compatible chat completions provider.
- `AI_BASE_URL` — optional API base URL; defaults to `https://api.openai.com/v1`.
- `AI_MODEL` — optional model name; defaults to `gpt-4o-mini`.

The AI endpoint is authenticated and uses the candidate's saved CV text and selected vacancy to generate editable drafts. It does not submit applications or send messages automatically. Review all generated content before using it. AI provider usage may incur charges under the provider's pricing.
