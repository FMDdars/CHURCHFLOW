# ChurchFlow Scripture provider setup

ChurchFlow Scripture Display uses the Free Use Bible API by AO Lab through the Supabase Edge Function `scripture-service`.

## Built-in Bible versions — no key and no upload

The provider is a public, static JSON API:
- Catalogue: `https://bible.helloao.org/api/available_translations.json`
- Books: `https://bible.helloao.org/api/{version}/books.json`
- Chapter text: `https://bible.helloao.org/api/{version}/{USFM_BOOK}/{chapter}.simple.json`

It requires no account, API key, provider secret, or end-user upload. The catalogue contains more than 1,500 published editions across more than 1,100 languages. ChurchFlow filters this catalogue before showing choices.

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

## Offline use

Online versions work without a local Bible file but require internet access. The optional local licensed JSON import remains for churches that need an offline edition. ChurchFlow does not bundle copyrighted Bible text or persistently cache an edition unless its licence and the provider's terms permit it.
