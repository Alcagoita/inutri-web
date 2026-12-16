# App configuration for the website

`app.properties` is the **only place in this repository** with the app's name ("inutri" until the owners pick the final name, see docs/decisoes.md in inutri, 28 November 2026). Change the name there and nowhere else:

- **Website (`web/`):** Vite reads it at build time for the page title and the entry screen.
- **Emails:** the sender name of the Supabase emails (`supabase/config.jsonc`, `sender_name`) and of the Edge Functions (`supabase/functions/_shared/app-name.ts`) is the same name. Neither can read this file, so a test (`web/src/emails.test.ts`) fails until both match it.

The patient app has its own copy in [inutri](https://github.com/Alcagoita/inutri) (`config/app.properties`). When the owners pick the final name, change it in **both** repositories, in the same task.

Keep the file as plain `KEY=value` lines with no comments: the app's copy is read by Gradle and Xcode, and both copies stay in the same format.

Supabase addresses and keys are **not** here: they live in local files that git ignores (`web/.env.local`) and in the Cloudflare Pages settings. See `web/README.md`.
