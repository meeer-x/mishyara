# MISHYARA

MISHYARA is a responsive, source-first Islamic learning website built with HTML, CSS and browser JavaScript. It provides a live Quran index and reader, source-checked Quran translation search, local Hadith collection browsing and keyword search, introductory learning pages, direct reference lookup and saved references. Optional Supabase authentication syncs saved references across signed-in devices.

It is an educational research platform, not a Mufti or fatwa service. Search relevance is not a ruling. The app does not use generative AI and does not invent Quran or Hadith citations.

## Run locally

Requirements: Node.js 20 or later and npm.

```sh
npm install
npm run dev
```

`npm run dev` builds the browser bundles and starts Netlify Dev, which serves the static site plus `netlify/functions/`. Netlify CLI is invoked by `npx` on first use. The Quran reader and search call AlQuran Cloud; an internet connection is required. No API key is needed for that provider.

The site can also be served with any static web server, but the Netlify function will not run. In that case, Ask MISHYARA uses its browser-side Quran source adapter. Opening `index.html` directly as a `file:` URL is not supported because browser modules and API requests require an HTTP origin.

Pillars, Schools of Thought, Quran/Hadith basics and the browsable Hadith library are separate pages under `pillars/`, `schools/`, `basics/` and `hadith/`. Pillar and school content is stored in `data/pillars.json` and `data/schools.json`. The main `index.html` contains the home, Ask, Quran, collection index, saved-reference and about views; choosing a collection opens its dedicated page and book/chapter navigation.

Run checks with:

```sh
npm test
node --check app.js
node --check assets/js/account.js
node --check assets/js/sources.js
node --check assets/js/hadith-data.js
node --check assets/js/hadith-library.js
node --check netlify/functions/ask.js
node --check netlify/functions/auth-config.js
```

The build copies only deployable site files into the ignored `dist/` directory and creates `dist/assets/app.bundle.js` and `dist/assets/hadith-library.bundle.js`. Local environment files, dependencies and project tooling stay outside the published directory.

## Data, sources and licensing

The Quran index, Arabic Uthmani text, English Saheeh International translation and Urdu Jalandhry translation are requested from `https://api.alquran.cloud/v1`. The selected edition identifiers and attribution are recorded in `data/sources.json`; the reader links to the provider. The API responses do not establish a single redistribution licence for all text editions. Check the provider's current API terms and each translation's rights before caching, republishing or using them commercially. This application does not bundle a copy of the Quran dataset.

Six JSON files are present under `data/`, one for each collection. `assets/js/hadith-data.js` validates source URLs against the collection slug, preserves both Sunnah.com source numbering and the file's in-book reference, extracts book numbers from the in-book field, and retains supplied grading text and any stated grading source. `data/hadith-books.json` supplies the English and Arabic book titles shown in the library; each title links to its corresponding Sunnah.com collection page. The library browses the supplied records by named book, chapter title and text; direct references and Ask searches use the same records. Search is keyword matching over the English translation, Arabic text, chapter title and reference. It is not semantic retrieval, and no AI-generated explanation is used.

The supplied files contain about 33,738 rows (roughly 64 MiB total). Searching all six collections downloads each selected JSON file in sequence; the Ask form lets users select one collection or Quran-only search to reduce data use. Collection row counts are counts of supplied file records, not a claim that the files are complete publisher editions or that every row is a distinct narration. The dataset does not provide separate narrator or Urdu translation fields. Book titles are displayed as collection metadata attributed to Sunnah.com, not as fields in the supplied Hadith records. Grade is displayed only when present in the corresponding row, with its stated source when available. Numbering is collection/source-specific and may differ among editions.

The likely source identified for these files is the [meeAtif/hadith_datasets Hugging Face dataset](https://huggingface.co/datasets/meeAtif/hadith_datasets). Its dataset card declares the MIT licence and links each record to Sunnah.com. At the user's direction, this project proceeds on the basis of that declared licence; attribution is preserved in the interface and each row links to its source. The card does not document the upstream rights or provenance of the Arabic and English texts, and the local files have not been independently matched to that dataset. This is not independent verification of rights in third-party texts.

## Search behavior and limitations

Ask MISHYARA runs separate Quran and Hadith searches and provides independent source filters. Quran search uses a small concept map plus translation keyword matching, then verifies each result against the Quran source editions. Hadith search ranks local file records by matched terms and title matches; each result retains its supplied Arabic text, English translation, exact source URL, source reference, in-book reference and grading where provided. Direct Hadith references are resolved against the selected collection file; unmatched references are not presented as verified. Keyword results are not a comprehensive evidence search, and absence of a match does not establish that no relevant source exists. No AI explanation or fatwa is generated.

The Netlify function validates question type/length, limits the number of source searches, avoids logging question text, applies an instance-local best-effort request limit and returns no-store responses. In-memory rate limiting is not shared across serverless instances; configure a platform-level rate limit/WAF before exposing this endpoint to high-volume or adversarial traffic.

## Optional accounts and saved-reference sync

Accounts are optional. Local reading and device-only saves work without Supabase. To enable email/password sign-up, sign-in and cloud sync:

1. Create a Supabase project and run `supabase/migrations/20261225_saved_references.sql` in its SQL editor. Row-level security limits each account to its own saved references.
2. Add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` to the Netlify site's environment variables. The legacy `SUPABASE_ANON_KEY` is also accepted. The browser receives only the project URL and public publishable/anon key through `/.netlify/functions/auth-config`; never set a service-role key.
3. For local Netlify Dev, create an ignored `.env` file based on `.env.example` and fill in the same values.
4. In Supabase Authentication, configure the site's HTTPS root URL as an allowed redirect URL (and `http://localhost:8888/` for local Netlify Dev). Configure the email provider and confirmation requirements there. Supabase returns auth tokens to the root URL; a password-recovery event then opens Profile, where the user can set a new password.
5. Rebuild/restart Netlify Dev, then test sign-up, email confirmation, sign-in, password recovery, sign-out and save synchronization. Until configuration and the migration are in place, the profile explicitly reports that account sync is unavailable.

On first sign-in, device saves are merged into the account. The app keeps a local copy for offline access; signing out does not delete cloud data. Only reference IDs, labels, source URLs, type and saved timestamps are synchronized—no search queries or personal question text. Sync is capped at 250 references. A cloud failure is surfaced while device saves remain available. Supabase email redirects, provider settings, database policies and credentials must be configured in the Supabase/Netlify dashboards; they cannot be completed by this repository alone.

`.env` files are ignored by Git. In Netlify, set private credentials under **Site configuration → Environment variables**, with function scope; never use a `VITE_`, `PUBLIC_`, or browser-exposed variable for a private key. No AI provider or AI key is configured or required.

`data/sources.json` contains public provider identifiers and collection metadata, not secrets. `assets/js/sources.js` owns Quran API requests, topic-term extraction, edition alignment checks and source-result verification. The Netlify search handler is in `netlify/functions/ask.js`.

## Deploy to Netlify

1. Create a GitHub repository and push this folder; it currently has no Git repository or remote configured.
2. The likely Hugging Face dataset card declares MIT for the Hadith dataset; this project proceeds on that declared licence at the user's direction and retains attribution and Sunnah.com source links. The card does not document upstream rights for the Arabic and English texts, so those rights have not been independently verified. Also review the rights and API terms for translations returned by AlQuran Cloud before caching or redistributing them.
3. In Netlify, import the GitHub repository. `netlify.toml` configures `dist/` as the publish directory, `npm run build`, the `netlify/functions` directory and security headers.
4. In Netlify's environment variables, set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for functions. Do not set a secret/service-role key. In Supabase Authentication → URL Configuration, set the deployed site's root as the Site URL and add the deployed HTTPS root/custom domain to allowed redirect URLs. Keep the local redirect URL only for development.
5. Deploy after the rights review. On the deployed HTTPS site, verify account sign-up/confirmation/recovery, profile saves, Quran index and verse reading, Hadith collection/book/chapter/reference routes, Ask results and mobile navigation. AlQuran Cloud may rate-limit bursts; verse verification is concurrency-limited and failures are reported without showing unverified results.

## User data and accessibility

Saved references are stored in `localStorage` on the current browser and, when Supabase is configured and the user signs in, synchronized to that user's account. Quran search terms are sent to AlQuran Cloud for matching; Hadith searches run against the selected local JSON files in the browser. The app does not retain submitted questions. Avoid entering names or sensitive personal information. Navigation supports mobile layouts and keyboard focus; reduced-motion preferences are respected.
