# CroppTech Lead Finder

A small Node.js command-line tool that searches Google Places API (New) for Nigerian businesses and exports listings for which Google did **not return a website URI**.

## Important qualification

A missing `websiteUri` is not proof that a business has no website. It means Google Places did not return one for that listing. Verify the business website manually before outreach.

Google Places does not return business email addresses through this search. The CSV therefore leaves email blank and labels the email status honestly. Add only publicly published business email addresses after checking an official website, business social profile, or reputable directory. Never guess email addresses.

## Requirements

- Node.js 20 or newer
- A Google Cloud project
- Places API (New) enabled
- An API key with appropriate restrictions and billing configured

Check current Google Maps Platform pricing and quotas in your Google Cloud account. Do not assume a fixed free monthly credit.

## Setup

### Windows PowerShell

```powershell
git clone <YOUR-REPOSITORY-URL>
cd cropptech-lead-finder
npm install
Copy-Item .env.example .env
notepad .env
```

Put your key in `.env`:

```env
GOOGLE_PLACES_API_KEY=your_real_api_key
```

Save the file.

### macOS / Linux

```bash
git clone <YOUR-REPOSITORY-URL>
cd cropptech-lead-finder
npm install
cp .env.example .env
nano .env
```

Add your Google Places API key and save.

## Run

```bash
npm start
```

The program reads `config.json`, searches each industry/city combination, deduplicates place IDs, and writes timestamped CSV and JSON files into `output/`.

## Customize searches

Edit `config.json`:

- `cities`: add or remove Nigerian cities.
- `industries`: choose the business sectors to search.
- `maxPagesPerSearch`: maximum number of result pages per query (up to 3 pages at 20 results each).
- `requestDelayMs`: pause between search queries.
- `pageDelayMs`: pause before requesting another page.
- `maxRetries`: retry attempts for temporary failures.

Start with a small set of cities and industries to control API usage. A nationwide configuration can create hundreds or thousands of requests.

## Output fields

- Business name, industry, city and address
- Public phone number (when returned)
- Website status
- Google rating and review count
- Google Maps link and Place ID
- Public email field (blank until separately verified)
- Search queries that found the listing

## Responsible outreach

- Verify that the business is still operating.
- Check its website independently before classifying it as website-less.
- Use business contact details that are publicly provided for business enquiries.
- Identify CroppTech clearly and personalize outreach.
- Respect requests not to be contacted and applicable privacy / anti-spam laws.
- Do not send large unsolicited email blasts.

## Troubleshooting

**Missing API key**: ensure `.env` exists in the project root and the variable is named exactly `GOOGLE_PLACES_API_KEY`.

**PERMISSION_DENIED**: check that Places API (New) is enabled and the key is valid.

**REQUEST_DENIED / billing errors**: review Google Cloud billing, API restrictions, and quotas.

**ZERO_RESULTS**: try a broader industry phrase or another city.

**429 / quota errors**: reduce the number of searches and increase `requestDelayMs`.

## Security

Never commit `.env`, paste your API key into public chats, or put it in frontend/browser code. The `.gitignore` file excludes `.env`.
