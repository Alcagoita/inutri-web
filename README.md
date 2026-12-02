# inutri-web

The professional website and the database of inutri. The patient app and the product documents are in [Alcagoita/inutri](https://github.com/Alcagoita/inutri).

- `web/`: website (React + TypeScript), published on Cloudflare Pages.
- `supabase/`: database migrations, access rules and tests.
- `config/`: the one place for the app's name on the website, see [config/README.md](config/README.md).

Rules for people and AI sessions: [CLAUDE.md](CLAUDE.md).

## Emails (INU-24)
Supabase sends two emails to patients: the invite and the password recovery. Each carries a one-time code that the patient types in the app (decided 1 December 2026, INU-40: the password is set and recovered in the app, there is no web page for patients). The texts are in `supabase/templates/` and are wired in `supabase/config.jsonc` (`auth.email.template`). They carry only a code, never health data (`web/src/emails.test.ts` checks it).

**Sender:** Brevo (EU) through SMTP. The login, key and sender address live in `supabase/.env` (git ignores it; never commit it): `SMTP_USER`, `SMTP_KEY`, `SMTP_SENDER_EMAIL`. The sender must be verified in Brevo. It is a temporary address until the app has a name and a domain; then verify the domain in Brevo, change `SMTP_SENDER_EMAIL` and push the config again. Hosted settings are pushed with `npx supabase config push --project-ref <ref>` (needs the database password from the password manager). Without a domain we own, Gmail and Outlook may send these emails to spam; tell testers to check there.

**Still open (see `docs/decisoes.md` in `inutri`):** a link in the email that opens the app (needs an https address we control), and confirming that Supabase accepts the code for invites.
