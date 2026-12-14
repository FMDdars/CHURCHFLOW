# ChurchFlow Scripture provider setup

ChurchFlow Scripture Display uses the public GetBible v3 Bible, Query and Search APIs through the Supabase Edge Function `scripture-service`.

## No provider API key or user upload required

The integration uses public GetBible endpoints:
- `https://api.getbible.net/v3/translations.json` for translation discovery.
- `https://search.getbible.net/v3/{translation}` for reference and keyword search.
- `https://query.getbible.net/v3/{translation}/{reference}` for passage retrieval.

GetBible documents anonymous public access without registration or a consumer API key. Anonymous traffic is metered and may be rate-limited; ChurchFlow handles provider errors and should reuse cached responses. A token is optional and is not required for the normal integration.

## Translation licensing

The service filters the live translation catalogue and only exposes translations whose published distribution metadata explicitly identifies a public-domain or compatible Creative Commons licence. It excludes non-commercial and no-derivatives terms. Missing or unclear licence metadata is not treated as permission. The source catalogue remains authoritative and may change.

The app displays source/licence attribution with the selected passage. Do not add a translation merely because its text can be downloaded; confirm the underlying text's distribution rights first.

## Deployment

The standard Supabase deployment workflow deploys `scripture-service` with the rest of ChurchFlow's Edge Functions. A focused manual workflow is also available: **Deploy ChurchFlow Scripture provider**. It requires only the existing `SUPABASE_ACCESS_TOKEN` secret and the input `confirm_deployment=DEPLOY`. No Bible-provider secret is needed.

## Offline use

Online passages are not bulk-downloaded or stored as a complete Bible. The existing local licensed JSON import remains optional for churches that already have an authorised offline Bible file. Persistent offline caching of online passages must follow the individual translation's licence and GetBible cache policy; the normal online Scripture workflow does not require uploads.
