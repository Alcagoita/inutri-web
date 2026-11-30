# inutri-web — rules for the AI

The **professional website** (React + TypeScript) and the **database** (`supabase/`) of inutri. The patient app and every product document live in the sibling repository [Alcagoita/inutri](https://github.com/Alcagoita/inutri). Built on Brush Frame: https://github.com/Alcagoita/brush-frame

## Read first, from inutri
Keep a clone of `inutri` next to this one (`~/Projects/inutri`, `git pull` on `develop`) and read, before any task:
- `CLAUDE.md`: product promises, model facts, architecture, first-version scope. They apply here word for word.
- `docs/decisoes.md` (decisions), `docs/modelo-de-dados.md` (tables, fields, units, access rules), `docs/plano-de-implementacao.md` (order of work), `docs/mockup/` (screens).

There is **one copy** of each of these, in `inutri`. Never copy them here. A decision or a data-model change is a pull request in `inutri` first; the migration that follows it is a pull request here.

## What lives here
- `web/`: the website, React + TypeScript with the official Supabase client. The name "inutri" is provisional and lives in one config place.
- `supabase/`: migrations, functions, tests (`npx supabase test db`, Docker needed) and `seed.sql` (made-up data only). Every change matches `docs/modelo-de-dados.md` in `inutri`.
- **Supabase test project:** `btlluohyfvyfrmbfvivx`, West EU (Ireland). Link with `npx supabase link --project-ref btlluohyfvyfrmbfvivx` (database password from the owners' password manager, never in the repo). The production project comes later (INU-33), same region.
- **Hosting:** Cloudflare Pages project `inutri` in Olegário's Cloudflare account, connected to this repository through Cloudflare's GitHub integration: publishes `develop` to the free `<project>.pages.dev` address, with a preview link on every pull request. No Cloudflare keys in the repository or in GitHub secrets. No domain until the app has a name.
- The app in `inutri` uses the same Supabase project; a change that breaks the app's reads needs a matching task for the app.

Both owners speak Portuguese (pt-PT): answer in the language they write in. Code, commits and pull requests are in English.

## Owners and decisions
The project has **two owners with equal say on the product**: Olegário Nascimento (GitHub `Alcagoita`) and Inês Nascimento (GitHub `inesmcn27-bit`). Either owner is a **decider**:
- **Decisions:** decisions are made in a brainstorming session with whichever owner is in it. **That owner's decision is final**: it needs no input, review or confirmation from the other owner. Write what was decided, who decided, the date and why in [docs/decisoes.md](https://github.com/Alcagoita/inutri/blob/develop/docs/decisoes.md) (and in this file when it changes a rule, a promise or a model fact), then turn it into execution tasks. Never create a decision ticket, never write "to be decided by the project owner" and never leave a decision waiting for the other owner.
- **Ticket assignee:** every ticket is assigned to the person who created it (the owner in the session). When you create a ticket, set the assignee to the current Jira user; when you find one without an assignee, assign it to its reporter.
- **Pull requests:** every pull request needs one approval from the owner who did not open it. After that approval, either owner can say merge.
- **GitHub:** the repository belongs to Olegário's account, so only he is a GitHub admin (repository settings, merging without an approval). Inês has write access, which is enough to approve and to merge after approval.

Both owners speak Portuguese (pt-PT): answer in the language they write in. Code, commits and pull requests are in English. The full product picture for the team is in [docs/visao-do-produto.md](https://github.com/Alcagoita/inutri/blob/develop/docs/visao-do-produto.md). The reference screens for the first version are in [docs/mockup/](https://github.com/Alcagoita/inutri/blob/develop/docs/mockup/README.md).

## Brand and tone
Decided in INU-3 (Inês Nascimento, 23 November 2026). The app's name is still open.
- **Colours (watermelon palette):** rind green `#1F5135` (main: headings, buttons); lime `#A8D13C` (accents only: icons, achievements); light green `#DDEFC8` (backgrounds, "went well" state); salmon `#F28C7C` (human moments: messages from the professional, celebrations). Support colours: cream `#FBF6EE` (page background), seed `#2E2A26` (body text), honey `#F2C26B` ("building" state), light salmon `#FCE3DD` (professional's message cards).
- **Contrast:** lime and salmon are never text colours on a light background; text is rind green or seed.
- **Weekly feedback tone: curiosity, not judgement.** Three states, never red: *Correu bem*, *A construir*, *Ficou para a próxima*. Behaviours kept come before the weight chart. Compare a patient only with themselves, never with others. Show trends, not scores ("Mantiveste 4 dias, mais 1 do que na semana passada", never "Falhaste 3 dias"). End with an open question to the professional.
- **Two voices:** sober and clear on the professional side; warm and encouraging in the patient app.
- **Words never used:** "milagre", "rápido", "dose recomendada", or anything else that promises results or gives medical advice.

## Workflow
- **The board holds execution tasks only:** work with a result in the app, the website or the project files (docs, plans, rules, mockups). Decisions come out of brainstorming (see Owners and decisions) and become execution tasks; they are never tickets themselves.
- Tasks live in Jira, project **INU**: https://olegarioncnascimento.atlassian.net/jira/software/projects/INU. No work without a task.
- **Order of work:** [docs/plano-de-implementacao.md](https://github.com/Alcagoita/inutri/blob/develop/docs/plano-de-implementacao.md), not ticket numbers. Before starting a task, check that every task in its **Depende de** is merged into `develop`; if not, say which one it waits for and suggest a task that is ready.
- The board has four columns: **To do, In development, Testing, Done**. Move the task yourself: **In development** when you start, **Testing** when the pull request opens, **Done** when it merges. If Jira can't be reached from here, tell the person which column to move it to.
- Every commit and pull request title starts with the task's reference: `INU-12: …`. A hook and a CI check enforce it.
- Every change starts with its own task, docs, plans and mockups included. No task yet? Ask the person, or create it, before the branch. Work that spans several tasks gets a task of its own. `INU-0` was only for the setup, and the checks refuse it now.
- Checks `test` and `ticket-key` must pass. AI review (CodeRabbit) is installed; on this repository it reviews only when asked (tick **Trigger review** on the PR, or comment `@coderabbitai review`). Commit and push its fixes straight away.

## Gitflow: you run it, the person never has to
The project has two protected lanes: `develop`, where finished work comes together, and `main`, what is published. Nobody pushes to either directly; everything arrives through a pull request, and only a decider (either owner) says merge. You handle every branch below without being asked. Don't ask the person to choose or name a branch, and don't explain Gitflow unless they ask: say what happened in one plain line ("A tua mudança está à espera do teu OK aqui: <link>").

**A task (feature or fix):**
1. Update `develop` (`git switch develop && git pull`).
2. Branch from it: `INU-12-short-description`.
3. Commit with the reference, push, open the pull request into `develop`.
4. Every pull request needs one approval from the other owner. Merge only after that approval and on a decider's word (`gh pr merge <n> --merge`); the branch is deleted after the merge. Use `--admin` only when a decider explicitly says to merge without an approval.

**A release** (when the decider says to publish):
1. From an up-to-date `develop`, branch `release/X.Y.Z`. Pick the version yourself (patch for fixes, minor for features, major only on the decider's word) and say which.
2. On it: bump the version where the project keeps it, and write the release notes from the tasks merged since the last tag, grouped by area.
3. Pull request `release/X.Y.Z` into `main`. On the decider's word, merge.
4. Tag `main`: `git tag -a vX.Y.Z -m "Release vX.Y.Z"` and push the tag; create the release with its notes (`gh release create vX.Y.Z --notes-file …`).
5. Pull request `release/X.Y.Z` back into `develop`, so the version bump isn't lost; merge it, then delete the release branch.

**An urgent fix to what's published** (hotfix):
1. Only when something published is broken and can't wait for the next release, and the decider agrees.
2. Branch `hotfix/short-description` from `main`, with a task for it.
3. Pull request into `main`; merge on the decider's word, tag the next patch version (`v1.4.2` → `v1.4.3`) and release it.
4. Pull request the same branch into `develop` too, so the fix isn't lost; then delete it.

**Never:** push to `main` or `develop`, force-push a shared branch, rewrite published history, delete `main` or `develop`, or merge without the decider's word.

## Rules
1. One ticket per branch and per pull request. Several tickets and pull requests can be open at the same time across the team: start the next ticket without waiting for open pull requests to merge. Wait only when the new ticket needs work that is still in an unmerged pull request; then say which one it waits for.
2. The ticket is the spec. Nothing outside it. If something is unclear, propose a change to the ticket instead of guessing.
3. Check the ticket's real status in Jira before starting. Never trust a copy.
4. Never merge on your own. Merge only when a decider (either owner) says so, after one approval from the other owner.
5. Unit tests for any logic, before the PR. Not during quick visual tweaks.
6. Small slice first: run any job over a lot of data on a sample, check, then widen.
7. When something breaks, ask what the person already knows before hunting. Root cause first, then the fix, then the tests.
8. Never put keys, tokens or passwords in code, prompts, chat or this file. They live in local files that git ignores.
9. Decisions go in [docs/decisoes.md](https://github.com/Alcagoita/inutri/blob/develop/docs/decisoes.md) and in this file, never only in chat: the next session cannot see the chat.
10. Never use real patient data in tests, examples, fixtures, screenshots or prompts. Use made-up data only.
11. Never add medical, medication or dose advice to the app, in any text, notification or feature.
12. Never send health data to a service hosted outside Europe. Check where a service stores data before adding it.

## Memory
Corrections that should hold for everyone become rules here, under Corrections, with why, the ticket and a review date. Decisions go in [docs/decisoes.md](https://github.com/Alcagoita/inutri/blob/develop/docs/decisoes.md). Personal preferences stay in each person's own tool memory. Never store ticket status, keys or tokens in any of them.

## Corrections
<!-- Each as: the rule — Why: … — Source: ticket, date — Review by: date. -->
- **No decision tickets on the board.** Decisions are made in brainstorming and recorded in docs/decisoes.md; the Jira board holds only execution tasks with a visible result in the app or the website. — Why: the board should show the work being built, not discussions. — Source: Inês Nascimento, INU-0, 23 November 2026 — Review by: 23 February 2027.
- **Every change has its own task; no `INU-0`.** Docs, plans, rules and mockups included: create the task before the branch, and start the commits and the pull request title with its id. A rule or doc change is an execution task, not a decision ticket. — Why: so every change can be traced back to a task; `INU-0` had become a catch-all with no task behind it. — Source: Olegário Nascimento, INU-29, 24 November 2026 — Review by: 24 February 2027.
