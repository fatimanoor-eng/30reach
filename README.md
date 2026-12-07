<p align="center">
  <img src="public/icon.svg" width="72" alt="30reach logo" />
</p>

<h1 align="center">30reach</h1>

<p align="center">
  Competitor research and content planning for the Breakthirty team.
</p>

<p align="center">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-0b0b0c?logo=react&logoColor=61dafb" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-0b0b0c?logo=typescript&logoColor=3178c6" />
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Postgres%20%2B%20Edge-0b0b0c?logo=supabase&logoColor=3ecf8e" />
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare-Workers-0b0b0c?logo=cloudflare&logoColor=f38020" />
  <img alt="Tested with Vitest and Playwright" src="https://img.shields.io/badge/tests-Vitest%20%2B%20Playwright-0b0b0c?logo=vitest&logoColor=f4eb02" />
</p>

---

30reach pulls the public Instagram, TikTok and YouTube posts of a client's competitors, shows what works,
and helps the team save ideas, design posts and plan them on a calendar. An assistant called **Blip**
explains the data.

|                    |                                                                         |
| ------------------ | ----------------------------------------------------------------------- |
| 🔎 **Research**    | Competitor posts, top formats and topics, and what changed since last time |
| 💡 **Ideas**       | Save posts as ideas, or ask Blip for hooks, captions and a month plan   |
| 🎨 **Studio**      | Design single posts and carousels with Blip, then download or attach them |
| 🗓️ **Calendar**    | Plan posts around holidays, marketing dates and health awareness months |
| 👥 **Clients**     | Every row is scoped to a client, so new clients drop straight in        |

## Contents

- [Architecture](#architecture)
- [How a refresh works](#how-a-refresh-works)
- [Data model](#data-model)
- [Where calendar items come from](#where-calendar-items-come-from)
- [Getting started](#getting-started)
- [Scripts](#scripts)
- [Supabase](#supabase)
- [Deploy](#deploy)
- [Project structure](#project-structure)
- [Working rules](#working-rules)

## Architecture

The browser only ever holds the Supabase URL and publishable key. Every secret key lives in Supabase and
is used only inside Edge Functions.

```mermaid
flowchart LR
    user(["👤 Team member<br/>@breakthirty.com"])

    subgraph cf["Cloudflare Workers"]
        app["React app<br/>static build"]
    end

    subgraph sb["Supabase"]
        auth["Auth<br/>Google sign in"]
        db[("Postgres<br/>row level security")]
        storage[("Storage<br/>thumbnails, images")]
        fns["Edge Functions<br/>Deno, hold the secrets"]
    end

    subgraph ext["External APIs (free tiers)"]
        firecrawl["Firecrawl<br/>Instagram, TikTok"]
        youtube["YouTube Data API"]
        groq["Groq<br/>Blip"]
        nager["Nager.Date<br/>holidays"]
    end

    user --> app
    app -- "sign in" --> auth
    app -- "queries" --> db
    app -- "uploads" --> storage
    app -- "invoke" --> fns
    fns --> db
    fns --> firecrawl
    fns --> youtube
    fns --> groq
    fns --> nager
```

| Part        | What we use                                                        |
| ----------- | ------------------------------------------------------------------ |
| App         | React 19, Vite, TypeScript, Tailwind CSS 4, TanStack Query         |
| Backend     | Supabase: Postgres, Auth (Google sign in), Storage, Edge Functions |
| Hosting     | Cloudflare Worker serving the static build                         |
| Social data | Firecrawl (Instagram, TikTok), YouTube Data API v3                 |
| Blip (AI)   | Groq                                                               |
| Holidays    | Nager.Date                                                         |
| Tests       | Vitest (unit), Playwright (browser and screenshots at 3 sizes)    |

## How a refresh works

Nothing runs on a schedule. A pull happens only when someone presses **Refresh**, and the browser drives
it one step at a time so progress shows as it goes.

```mermaid
sequenceDiagram
    autonumber
    actor U as Team member
    participant A as React app
    participant S as pull-start
    participant T as pull-task
    participant X as Firecrawl / YouTube
    participant D as Postgres
    participant F as pull-finish

    U->>A: Press Refresh
    A->>S: Start a pull for this client
    S->>D: Create the pull and one task per brand and platform
    S-->>A: Task list
    loop For each task
        A->>T: Run the next task
        T->>X: Fetch the public posts (server side)
        X-->>T: Posts
        T->>D: Save posts and thumbnails
        T-->>A: Done, update the progress bar
    end
    A->>F: Finish the pull
    F->>D: Keep the last 2 pulls, delete older ones
    A-->>U: New posts and "What's new"
```

**Asking Blip** works the same way: the browser calls an Edge Function, which builds a short summary of
the saved pull (never the raw data) and asks Groq. Greetings and simple questions are answered in the
browser without calling Groq at all.

## Data model

A simplified view of the main tables. Every table carries a `client_id` and checks that the caller is a
signed in team member.

```mermaid
erDiagram
    CLIENTS ||--o{ COMPETITORS : tracks
    CLIENTS ||--o{ PULLS : runs
    PULLS ||--o{ PULL_TASKS : "split into"
    PULLS ||--o{ POSTS : collects
    COMPETITORS ||--o{ POSTS : published
    CLIENTS ||--o{ IDEAS : saves
    POSTS |o--o{ IDEAS : inspires
    CLIENTS ||--o{ CALENDAR_CARDS : plans
    IDEAS |o--o{ CALENDAR_CARDS : "planned as"
    CLIENTS ||--o{ VISUALS : designs
    VISUALS ||--o{ VISUAL_VERSIONS : keeps
    CALENDAR_CARDS |o--o| VISUALS : attaches
```

## Where calendar items come from

Calendar events never come from AI. AI ideas reach the calendar only when a person moves them there.

```mermaid
flowchart LR
    nager["Nager.Date"] --> holidays["Public holidays"]
    rules["Rules in code<br/>unit tested"] --> dates["Marketing dates"]
    list["Fixed list"] --> months["Health months"]
    holidays & dates & months --> cal[("Calendar")]

    blip["Blip"] --> ideas["Saved ideas"]
    ideas -- "a person plans it<br/>or drags it onto a day" --> cal
```

## Getting started

You need **Node 22** or newer.

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev
```

`.env.local` needs two variables. Ask the team for the values; never commit this file.

| Name                            | What it is                                          |
| ------------------------------- | --------------------------------------------------- |
| `VITE_SUPABASE_URL`             | The Supabase project URL                            |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | The Supabase publishable key (safe for the browser) |

## Scripts

| Command                   | What it does                                                         |
| ------------------------- | -------------------------------------------------------------------- |
| `npm run dev`             | Local dev server                                                     |
| `npm run build`           | Typecheck, production build, then checks no dev only pages are in it |
| `npm run test`            | Unit tests (Vitest)                                                  |
| `npm run test:e2e`        | Browser tests and screenshots at 390, 768 and 1440 px (Playwright)   |
| `npm run test:e2e:update` | Update the screenshot baselines                                      |
| `npm run lint`            | ESLint                                                               |
| `npm run typecheck`       | TypeScript                                                           |
| `npm run format`          | Prettier                                                             |

## Supabase

The CLI is pinned in `package.json`, so use it through `npx`.

```bash
npx supabase login
npx supabase link                                # pick the project once

# Database changes: always preview first
npx supabase db push --remote --dry-run
npx supabase db push --remote

# Edge Functions (no Docker needed)
npx supabase functions deploy <name> --use-api

# Server secrets, by name (values come from each service's dashboard)
npx supabase secrets set FIRECRAWL_API_KEY=… GROQ_API_KEY=… GROQ_MODEL=… YOUTUBE_API_KEY=…
```

`db` and `migration` commands target a local database unless you add `--remote`.

<details>
<summary><b>Edge Functions</b> (what each one does)</summary>

| Area     | Functions                                                                         |
| -------- | --------------------------------------------------------------------------------- |
| Pulls    | `pull-start`, `pull-task`, `pull-finish`, `clear-pull`, `credits`                 |
| Clients  | `scan-site`, `suggest-competitors`, `check-handle`, `delete-client`, `reset-demo` |
| Blip     | `ask-blip`, `brand-insights`, `plan-month`, `suggest-hooks`, `suggest-caption`, `suggest-names`, `shorten-text`, `check-claims` |
| Studio   | `design-chat`, `make-options`                                                     |
| Calendar | `holidays`                                                                        |

Shared server code lives in `supabase/functions/_shared`.

</details>

After a deploy, check that nothing is open to people who aren't signed in:

```bash
node --env-file=.env.local scripts/check-rls.mjs              # tables, functions, storage
node --env-file=.env.local scripts/check-pull-fns.mjs         # pulls
node --env-file=.env.local scripts/check-credits-fn.mjs       # credits
node --env-file=.env.local scripts/check-handle-fn.mjs        # handle check
node --env-file=.env.local scripts/check-holidays-fn.mjs      # holidays
node --env-file=.env.local scripts/check-ai-fns.mjs           # Blip functions
node --env-file=.env.local scripts/check-clear-pull-fn.mjs    # clear pull
node --env-file=.env.local scripts/check-delete-client-fn.mjs # delete client
node --env-file=.env.local scripts/check-scan-fns.mjs         # website scan, competitor suggestions
node --env-file=.env.local scripts/check-demo-fn.mjs          # reset demo
```

## Deploy

```mermaid
flowchart LR
    push["git push main"] --> build["Workers Builds<br/>npm run build"] --> live["Cloudflare Worker<br/>serves dist/"]
    db["npx supabase db push --remote"] -.-> supa[("Supabase")]
    fn["npx supabase functions deploy"] -.-> supa
```

Push to `main`. Cloudflare Workers Builds runs `npm run build` and serves `dist/`. Set two build
variables in the Cloudflare dashboard: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
Database changes and Edge Functions are deployed separately with the Supabase commands above. Apply
them **before** pushing a frontend that depends on them.

## Project structure

```
src/
  app/          routes and layouts (desktop sidebar, tablet rail, phone tabs)
  components/   shared UI: buttons, dialogs, sheets, toasts, Blip
  features/     one folder per area: overview, social, competitors, calendar, ideas, studio, …
  lib/          Supabase client, data hooks, date rules, formatting
  styles/       Tailwind setup, design tokens, Blip animations
supabase/
  migrations/   database schema and security rules
  functions/    Edge Functions (shared code in _shared/)
e2e/            Playwright tests and screenshot baselines
scripts/        security checks and small helpers
public/         fonts, favicons
```

## Working rules

| Rule                                | Why                                                         |
| ----------------------------------- | ----------------------------------------------------------- |
| 🆓 **Free tiers only**              | No paid services or anything that needs a credit card       |
| 🔐 **No secret keys in the browser** | Firecrawl, YouTube and Groq keys live only in Supabase secrets |
| 👆 **Pulls are manual**             | No schedules or automatic refreshes; credits are limited    |
| 🗓️ **No AI calendar events**        | Dates come from Nager.Date, code rules and a fixed list     |
| 📱 **Responsive at 390, 768, 1440** | Check all three sizes before calling something done         |
| ✍️ **Conventional commits**         | For example `feat(calendar): add week view`                 |

Internal docs (`CLAUDE.md`, `docs/`) are kept outside git.
