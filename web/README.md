# Website da nutricionista (`web/`)

React + TypeScript (Vite), with the official Supabase client. Hosted on Cloudflare Pages; it stores no health data.

## Run it

```bash
cd web
cp .env.example .env.local   # fill in the Supabase test project address and publishable key
npm install
npm run dev
```

- `npm test`: unit tests (Vitest).
- `npm run build`: production build in `dist/`.

The app's name comes from `config/app.properties` (see `config/README.md`). The entry screen shows whether the Supabase server answers ("Ligado ao servidor").

**Login (INU-6):** `src/auth/auth.ts` holds the rules (which screen comes next, the 7-day session, codes and passwords); `src/auth/supabaseAuth.ts` talks to Supabase Auth; `src/App.tsx` shows the screens. Nothing of the website shows before both steps are done. Setup and how to reset a lost second step: the repository README.

## Cloudflare Pages (one-time setup, Cloudflare account owner)

Temporary address until the app has a name (docs/decisoes.md, 28 November 2026). In Cloudflare: **Workers & Pages → Create → Pages → Connect to Git**, repository `Alcagoita/inutri`:

| Setting | Value |
|---|---|
| Production branch | `develop` (the test website) |
| Preview deployments | All non-production branches (one link per pull request) |
| Framework preset | None |
| Root directory | `web` |
| Build command | `npm ci && npm run build` |
| Build output directory | `dist` |
| Environment variables (production and preview) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` from the Supabase **test** project |

The site is served at `<project>.pages.dev`. Then add that address to the Supabase test project's Auth redirect URLs (needed from INU-6 on). `public/_headers` sets the security headers and keeps the site out of search engines.
