# ChurchFlow Scripture provider setup

ChurchFlow Scripture Display uses the Free Use Bible API by AO Lab through the Supabase Edge Function `scripture-service`.

## Built-in Bible versions — no key and no upload

The provider is a public, static JSON API. ChurchFlow reads its live catalogue rather than hard-coding a short list, so newly published editions and languages appear automatically after the catalogue cache expires. The Scripture Display includes a language filter and searchable version selectors:
- Catalogue: `https://bible.helloao.org/api/available_translations.json`
- Books: `https://bible.helloao.org/api/{version}/books.json`
- Chapter text: `https://bible.helloao.org/api/{version}/{USFM_BOOK}/{chapter}.simple.json`

It requires no account, API key, provider secret, or end-user upload. The catalogue currently advertises more than 1,500 published editions across more than 1,100 languages. ChurchFlow filters this catalogue before showing choices. The UI count is the number of entries that pass the rights filter, not the provider's total catalogue size.

## Version rights and attribution

ChurchFlow Pro is a commercial product. The Edge Function exposes a version only when its metadata explicitly states either:
- `license.publicDomain === true`; or
- `license.commercialUse === "allowed"` and `license.derivatives === "allowed"`.

Versions with missing/unknown rights, non-commercial restrictions, or no-derivatives restrictions are excluded. Each passage carries the resource's licence notice and/or licence URL. Do not manually add a copyrighted edition just because its text endpoint responds.

The API's terms permit commercial use subject to each resource's own licence notice. The API itself is provided without an API key or published usage limit, but availability is not guaranteed. The source licence remains authoritative. See:
- https://bible.helloao.org/docs/guide/getting-started.html
- https://bible.helloao.org/docs/terms.html
- https://bible.helloao.org/docs/reference/translations/

## Reference lookup and keyword search

Reference lookup uses the Free Use Bible API for all versions ChurchFlow lists. It supports references such as `John 3:16`, verse ranges such as `John 3:16-18`, and short cross-chapter ranges. Keyword search remains an optional indexed search path where the public GetBible search index has the selected edition; if an edition is not indexed, use direct reference lookup.

## Deployment

The focused workflow **Deploy ChurchFlow Scripture provider** deploys `scripture-service`. It runs automatically when the provider function changes on `main`, and can also be started manually with `confirm_deployment=DEPLOY`. It requires the existing `SUPABASE_ACCESS_TOKEN` repository secret only. No Bible-provider credential is needed.

## Other providers and licensing boundaries

ChurchFlow must not treat a responding endpoint as permission to redistribute its text.

- **AO Lab Free Use Bible API** is the default provider because it has a no-key catalogue, published rights metadata, and bulk download options. Each resource's own licence still controls what ChurchFlow may redistribute.
- **API.Bible** Starter is limited to 5,000 calls/month, up to three selected copyrighted editions, and non-commercial apps. ChurchFlow Pro has paid access, so Starter content must not be enabled in the commercial product. Commercial access requires the appropriate plan and individual translation licences.
- **Crossway ESV API** is documented for non-commercial use and has storage/request limits. Do not enable ESV in ChurchFlow Pro without a separate written commercial licence.
- **Bolls Life** and **DailyBible** are not enabled merely because their endpoints respond. Their translation-level redistribution and commercial permissions must be verified before use.
- **eBible.org / Open.Bible** can be considered as additional sources only after each text's licence, version identity, attribution and redistribution rights are checked. Where AO Lab already hosts the same licensed edition, prefer the existing AO catalogue rather than duplicate providers.

References:
- https://bible.helloao.org/docs/terms.html
- https://bible.helloao.org/docs/guide/downloads.html
- https://care.api.bible/article/378-comparing-api-bible-plans
- https://api.esv.org/
- https://ebible.org/Scriptures/

## Offline use

AO Lab publishes large optional datasets: api.zip (about 1.5 GB), bible.eng.db (about 1.5 GB), and bible.db (about 11 GB). These are not suitable for bundling in the ChurchFlow installer: they would make every download enormous and include resources with differing licences. The current ChurchFlow Scripture reader is online-first; saved service items retain their selected verse text locally, but this is not the same as a complete offline Bible library.\n\nA dedicated, user-initiated offline pack manager is a separate implementation task. It must download only editions that pass the same commercial/redistribution checks, preserve the exact licence and attribution metadata, verify download integrity, show disk-space requirements, and store packs in ChurchFlow-managed app data. Do not ask users to upload Bible files, and do not bundle the full AO archive or SQLite databases into the installer.
