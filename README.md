# inutri-web

The professional website and the database of inutri. The patient app and the product documents are in [Alcagoita/inutri](https://github.com/Alcagoita/inutri).

- `web/`: website (React + TypeScript), published on Cloudflare Pages.
- `supabase/`: database migrations, access rules and tests.
- `config/`: the one place for the app's name on the website, see [config/README.md](config/README.md).

Rules for people and AI sessions: [CLAUDE.md](CLAUDE.md).

## Emails (INU-24)
Supabase sends two emails: the patient invite and the password recovery (patients in the app, the professional on the website, INU-6; the recovery text fits both). Each carries a one-time code that the patient types in the app (decided 1 December 2026, INU-40: the password is set and recovered in the app, there is no web page for patients). The texts are in `supabase/templates/` and are wired in `supabase/config.jsonc` (`auth.email.template`). They carry only a code, never health data (`web/src/emails.test.ts` checks it).

**Sender:** Brevo (EU) through SMTP. The login, key and sender address live in `supabase/.env` (git ignores it; never commit it): `SMTP_USER`, `SMTP_KEY`, `SMTP_SENDER_EMAIL`. The sender must be verified in Brevo. It is a temporary address until the app has a name and a domain; then verify the domain in Brevo, change `SMTP_SENDER_EMAIL` and push the config again. Hosted settings are pushed with `npx supabase config push --project-ref <ref>` (needs the database password from the password manager). Without a domain we own, Gmail and Outlook may send these emails to spam; tell testers to check there.

**Still open (see `docs/decisoes.md` in `inutri`):** a link in the email that opens the app (needs an https address we control), and confirming that Supabase accepts the code for invites.

## Website login (INU-6)
The professional signs in with email and password, then a required second step: the 6-digit code of an **authenticator app** (TOTP). On first access the website registers **two** authenticators (for example the phone and 1Password), so losing one does not lock her out. The session lasts **7 days** from the second step; "Sair" ends it at once. The database enforces the same: every professional rule needs `aal2` with a second step less than 7 days old (`public.has_second_step()`, migration `20261202010000`); patients' rules do not change.

**One-time setup on a Supabase project (an owner):**
1. Authentication → Multi-Factor → **Authenticator app (TOTP)**: enabled (or `npx supabase config push --project-ref <ref>`, which carries `auth.mfa.totp` from `supabase/config.jsonc`).
2. Create the professional's account: Authentication → Users → **Add user** → Create new user, with her email and a temporary password, "Auto Confirm User" ticked. Then, in the SQL editor:
   `insert into public.professionals (id, name, email) select id, '<Nome>', email from auth.users where email = '<email>';`
3. She signs in on the website, registers her two authenticators and can change the password with "Esqueci-me da palavra-passe".

**She lost every authenticator (an owner resets the second step):**
1. Confirm it is really her, by phone or in person, never only by email.
2. Supabase → SQL editor, on the right project:
   `delete from auth.mfa_factors where user_id = (select id from auth.users where email = '<email>');`
3. Tell her to sign in again: the website asks her to register two authenticators, as on first access. Her data does not change.

## Patients and the app invite (INU-7)
The website's start page is the patients list. Creating a patient saves her row (status `invited`) and asks the Edge Function `invite-patient` (`supabase/functions/`) to send the invite: it creates her account in Supabase Auth with `inviteUserByEmail`, which sends the INU-24 invite email (a 6-digit code, no link). "Reenviar convite" calls it again and a new code is sent. The function receives only the patient id, reads the patient with the caller's own session (so the access rules decide: her own professional, with the login's second step) and runs in `eu-west-1` (the website asks for that region). Its service key is set by Supabase itself and never leaves it.

Deactivating sets the status to `deactivated`: the access rules hide all her data from the app, and the data stays. Reactivating gives back `active` (if she had set her password) or `invited`.

**One-time setup (an owner), after merging:**
`npx supabase functions deploy invite-patient --project-ref <ref>`

## Waiting list for an earlier consult (INU-97)
A patient joins the list in the app. The database does the rest (migration `20261213200000`): when an appointment is cancelled, declined or moved, or a period opens, every patient on the list it fits is offered the time at the same time (the order they joined gives no priority; each is offered the earliest time that fits her); the app shows the offer and an email goes out with the day and the time only. The list is at `#/agenda/lista-de-espera`, where the professional can also offer a free time by hand. An offer holds nothing: the first to request the time gets it, the others go back to waiting, and the request still needs her approval.

The email leaves from the database, because an offer can come from another patient's phone: it calls the Edge Function `waitlist-offer-email` (EU) with the id of the row and a shared secret. Without the setup below, offers still show in the app and no email leaves.

**One-time setup (an owner), after the migration is applied:**
1. Make up a long random value and keep it in the password manager. In the dashboard, Edge Functions → Secrets: `WAITLIST_EMAIL_SECRET` with that value (`BREVO_API_KEY` and `AGENDA_EMAIL_FROM` are the same as for the other emails).
2. `npx supabase functions deploy waitlist-offer-email --project-ref <ref>`
3. In the dashboard, Integrations → Vault, two secrets: `waitlist_email_secret` with the same value, and `waitlist_email_url` with `https://<ref>.supabase.co/functions/v1/waitlist-offer-email`.

## Public booking page (INU-98)
`#/marcar/<slug>` on the website, without login: the free times by consult type and place, and a request with name, email, phone and an optional note. The page never reads a table. Free times come from `public_free_slots`; the rest goes through the Edge Function `public-booking` (EU), which stores the request and sends a confirmation email by Brevo. The request reaches the agenda only after the person confirms the email, within 24 hours. Limits: 3 requests a day per email, 10 per network address. Requests nobody confirmed are deleted the next time the function is called.

The professional approves it in the agenda by creating the patient (`no_app`) or linking one of hers, or declines it. The answer goes by email (`decide-appointment`), never with health data or the video-room link.

**One-time setup (an owner), after merging:**
1. `npx supabase functions deploy public-booking --project-ref <ref>` and `npx supabase functions deploy decide-appointment --project-ref <ref>`. Secrets: `BREVO_API_KEY`, `AGENDA_EMAIL_FROM` (or `CONSENT_EMAIL_FROM`) and `SITE_URL`.
2. Give the professional her address, in the SQL editor (lowercase letters, digits and hyphens): `update public.professionals set booking_slug = '<slug>' where email = '<email>';`. Set it to `null` to close the page.
