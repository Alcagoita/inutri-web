# inutri-web

The professional website and the database of inutri. The patient app and the product documents are in [Alcagoita/inutri](https://github.com/Alcagoita/inutri).

- `web/`: website (React + TypeScript), published on Cloudflare Pages.
- `supabase/`: database migrations, access rules and tests.
- `config/`: the one place for the app's name on the website, see [config/README.md](config/README.md).

Rules for people and AI sessions: [CLAUDE.md](CLAUDE.md).

## Emails (INU-24)
Supabase sends every email through Brevo (EU). The settings are in `supabase/config.jsonc` (`auth.email.smtp` and `auth.email.template`); the texts are in `supabase/templates/` (invite, recovery, and the sign-in code as `magic_link`). They carry only a link or a code, never health data (`web/src/emails.test.ts` checks it).

Set up by an owner, once per Supabase project (never in the repository):
1. In Brevo: verify the sender address and create an SMTP key.
2. Local or CI use: export `BREVO_SMTP_USER`, `BREVO_SMTP_KEY`, `BREVO_SENDER_EMAIL`.
3. Hosted project: `npx supabase config push --project-ref <ref>` with those variables exported (test project first, production later).
4. Supabase Auth → URL Configuration: add the `pages.dev` address and `/palavra-passe` to the redirect URLs, and set the Site URL to the website address.

The page `/palavra-passe` (`web/src/PasswordPage.tsx`) is the only web page for patients: set the password from the invite or recovery link, or ask for a recovery email, then open the app.
