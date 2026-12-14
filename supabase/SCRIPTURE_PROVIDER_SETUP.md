# ChurchFlow Scripture provider setup

ChurchFlow Scripture Display uses API.Bible through the Supabase Edge Function `scripture-service`. The desktop app and website never receive the provider API key.

## Commercial licensing is required

ChurchFlow offers paid Pro access, so API.Bible classifies the product as commercial. An authorised adult responsible for the ChurchFlow service must:
1. Review API.Bible's current Commercial Agreement and select a commercial plan.
2. Confirm the specific translations intended for ChurchFlow are covered for projection and in-app use. Some translations require separate publisher licensing.
3. Create or manage the API.Bible account for the ChurchFlow product and obtain its API key.
4. Add the key as a GitHub Actions repository secret named `API_BIBLE_API_KEY`.
5. Confirm the Supabase deployment secrets `SUPABASE_ACCESS_TOKEN` and repository secret `API_BIBLE_API_KEY` are available, then run **Deploy ChurchFlow Scripture provider** from Actions.

Do not use API.Bible's Starter/non-commercial agreement for ChurchFlow Pro. Do not assume that every translation in the global catalogue is available to the ChurchFlow account. The selector lists only translations returned as available to the configured API key.

## Deployment

The focused workflow `.github/workflows/deploy-scripture-provider.yml` transfers the GitHub secret into Supabase Edge Function secrets and deploys `scripture-service`. It requires the workflow input `confirm_deployment=DEPLOY`.

The function reads `API_BIBLE_API_KEY` server-side and supports:
- `list-bibles`: list translations available to the configured provider account, including metadata.
- `search`: search a selected translation by reference or keyword.
- `passage`: retrieve the selected passage and copyright metadata.

If the key is absent, the function returns a clear configuration message. Never put the provider key in `index.html`, browser JavaScript, Electron preload code, or a public repository variable.

## Offline use and attribution

The UI preserves publisher copyright text with each passage. Online passages are not persisted into the local Bible library by this initial integration. Offline caching must be enabled only after the applicable API.Bible and individual translation terms have been checked for cache duration, refresh, and offline projection rights. Existing local JSON import remains available as an optional fallback for text the church is authorised to use.
