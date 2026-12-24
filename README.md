# MarksRecipeBook

A personal recipe library — installable as a PWA on desktop, Android, and iOS — with AI-assisted import.

## Features

**Capture**
- Sign in with Google or Microsoft (Firebase Auth)
- Create a recipe from scratch
- Import a recipe from a markdown file
- Import a recipe from a URL (AI-assisted via Claude)
- **Import a recipe from a photo** (AI-assisted via Claude vision) — snap a cookbook page, a magazine clipping, a recipe card, or handwriting; the photo is resized client-side to ~2048px before upload to keep things snappy
- **Share-to-app** from another app — Android Chrome's share sheet offers MarksRecipeBook as a destination for **URLs, plain text, and photos**. Photos share via POST + multipart and are handed off through a service-worker stash; URLs come through query params. *Not supported on iOS* (Safari/WebKit limitation); on iOS, copy the URL or use the photo upload affordance in the web UI.
- **File-handler** registration — `.md` files offer "Open with MarksRecipeBook" on desktop OSes that support it

**Organize**
- Sectioned ingredients (e.g. "Cake", "Frosting", "Assembly") as a bulleted list per section
- Sectioned instructions as numbered steps per section
- **Source** can be a URL **or** a book reference (title, author, page)
- Optional fields: Yield, Prep Time, Cook Time, Total Time
- Notes field for free-form annotations
- Categories (chapters) — fully user-managed: rename, reorder, add, delete. Default chapters seeded on first sign-in: Appetizer · Side · Sauce · Soup · Salad · Entrée · Dessert
- **Auto-Uncategorized on chapter delete** — deleting a chapter with recipes still in it atomically reassigns them to an "Uncategorized" chapter (auto-created if it doesn't exist yet) so recipes never get orphaned
- **Tags** — Vegetarian, Gluten Free, and any others you add. Each tag carries a user-chosen color from a 10-color palette; the tag management page supports rename, delete, **merge two tags** (consolidates duplicates across every recipe), and per-tag color picking. Tag suggestions on the recipe form are autocomplete-driven with inline "create new tag" — typing isn't restricted to your existing tags

**Meal plans**
- Create / rename / delete meal plans for any occasion; assign an optional **event date** so the index sorts reverse-chronologically with future / upcoming plans on top
- **Duplicate plan** — clone an existing plan under a new name. Recipes, additional items, prep list, and notes carry over; guests, date, grocery cache, and shares are cleared so each occasion starts fresh
- **Guest list as families** — each row is a family group (e.g. *McMullen Family — 2 adults, 2 kids*); the cook gets adult/kid totals for portioning without listing every kid by name
- **Add recipes from anywhere** — the recipe detail page has an "Add to plan" button; a dialog lists every plan, marks ones the recipe is already in, and offers an inline "Create new plan" shortcut
- **Non-recipe items inline** — track things like crudité, wine, or store-bought desserts a guest is bringing. Each item carries a *brought-by* label and a chapter so it bucket alongside recipes in the menu
- **Menu organized by chapter** — recipes and non-recipe items group under your chapter list (Appetizer, Salad, Entree, …) in your chosen order; anything orphaned drops into a final "Other" bucket
- **Plan-local headers** — "+ Add header" creates a section just for this plan (e.g. "Dessert" when your library has no Dessert chapter) without polluting your chapter library
- **Prep list as markdown** — a single markdown buffer with **Write / Preview tabs** and a **formatting toolbar** (H2 / H3, bold, italic, bullets, numbered lists, task checkboxes, links). Supports multi-level indented lists; task checkboxes are interactive in Preview — clicking one toggles `[ ]` ↔ `[x]` in the source. Keyboard shortcuts: ⌘B / ⌘I / ⌘K
- **AI-generated grocery list** — Claude consolidates ingredients across every recipe in the plan and organizes them into ten store-aisle categories (Fruits · Vegetables · Meats · Dairy · Cheeses · Baking and Dry Goods · Bread and Crackers · Beverages · Paper Goods · Misc). Result is cached on the plan doc and flagged as stale when the plan changes
- **Print** — meal plan prints as a two-page document (page 1: title + guest summary + menu by chapter; page 2: prep list). Grocery list prints as a two-column shopping sheet with a checkbox per item

**Find & share**
- Search recipes by keyword or by ingredient
- View and edit existing recipes
- **Favorites** — heart any recipe (from the detail page or directly from the list); a "Favorites" section appears at the top of the list view and a "Favorites" entry sits at the top of the sidebar chapter nav. Favorites are per-user, so two people sharing a recipe can each favorite it independently
- **Export as PDF** — every recipe has a "PDF" action that opens the browser's native print → "Save as PDF" flow with a recipe-only print stylesheet (Newsreader typography preserved, app chrome stripped)
- Share a single **recipe** with another user (by email)
- Share a single **meal plan** with another user (by email) — the grantee gets read-only access via a `Shared` chip on the meal-plan index; the owner keeps Edit / Duplicate / Delete to themselves
- **Auto-share**: grant a person blanket access to every recipe **and meal plan** you own — applies to existing items and anything you add later, until you revoke it. One grant covers both surfaces

**PWA niceties**
- Installable to home screen / desktop with a full app icon set (including maskable variants)
- Offline-capable app shell with Workbox-managed runtime caching (fonts, recipe photos)
- Home-screen shortcuts: "New recipe", "Import a recipe"
- `protocol_handlers` registration of `web+recipe:` for deep links from external apps
- `launch_handler: "navigate-existing"` so share-target activations open in the already-running window

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| App | **Vite + React + TypeScript** | Fast dev server, simple static build for Firebase Hosting |
| Routing | **React Router** | Standard SPA routing; query-param-driven `/import` route handles share-target |
| PWA tooling | **vite-plugin-pwa** (GenerateSW mode) | Generates manifest + Workbox service worker from `vite.config.ts`; share-target POST handled via a small `importScripts` add-on |
| Auth | **Firebase Auth** — Google + Microsoft OAuth via `signInWithRedirect` | Hosted OAuth, redirect flow avoids popup blockers on iOS |
| Database | **Cloud Firestore** | Realtime sync, per-user security rules, offline cache |
| Backend | **Firebase Cloud Functions** (TypeScript) | Hosts Claude API calls, URL fetching, share-link generation, photo cleanup triggers |
| AI | **Claude API** — `claude-haiku-4-5` default | URL → structured recipe via tool-use; photo → structured recipe via vision + tool-use; **meal plan → consolidated grocery list** via tool-use. Stable system prompts use prompt caching |
| Hosting | **Firebase Hosting** | Serves the SPA + PWA manifest + service worker |
| CI/CD | **GitHub Actions** | Pushes to `main` build and deploy hosting + functions + firestore rules + storage rules |
| Repo | **pnpm workspaces** (web + shared) + npm (functions) | One install, shared types between `web/` and `functions/`; functions uses npm to match Firebase tooling |

No native Android or iOS builds. No Expo, no React Native, no EAS, no Apple Developer Program. Everything ships through Firebase Hosting.

## Repo layout

```
recipe-tracker/
├── .claude/skills/marksrecipebook-design
│   └── SKILL.md                    # design system files
├── .github/workflows/
│   └── deploy.yml                  # CI/CD: push to main → full Firebase deploy
├── web/                            # Vite + React PWA
│   ├── public/
│   │   ├── icons/                  # 192/256/384/512 + maskable + apple-touch
│   │   ├── fonts/                  # Newsreader, Manrope, JetBrains Mono (variable)
│   │   └── share-target-handler.js # SW add-on: handles POST /import (photo share)
│   ├── src/
│   │   ├── routes/                 # React Router routes — Home, RecipeDetail, MealPlans, MealPlanDetail, GroceryList, Chapters, Tags, …
│   │   ├── components/             # UI kit (Button, Icon, Tag, CollapsibleSection, …) + feature components
│   │   │   ├── PrepNotesEditor.tsx # markdown editor with Write/Preview tabs + formatting toolbar
│   │   │   ├── AddToMealPlanDialog.tsx
│   │   │   ├── ShareDialog.tsx     # per-recipe share modal
│   │   │   ├── ShareMealPlanDialog.tsx # per-plan share modal (mirror of ShareDialog)
│   │   │   └── TagInput.tsx        # autocomplete chip input
│   │   ├── lib/
│   │   │   ├── firebase.ts
│   │   │   ├── useAuth.tsx
│   │   │   ├── queryRecipes.ts     # owned + shared + auto-shared fan-out
│   │   │   ├── categories.ts       # user chapters CRUD
│   │   │   ├── tags.ts             # tag palette + mutations (delete / rename / merge / set color)
│   │   │   ├── tagsCore.ts         # pure helpers (normalizeTag, buildTagColorsDiff) — testable without firebase
│   │   │   ├── favorites.ts        # useFavorites + optimistic toggle
│   │   │   ├── mealPlans.ts        # hooks + CRUD for meal plans
│   │   │   ├── mealPlansCore.ts    # pure parser (back-compat for legacy guest / prep shapes)
│   │   │   ├── prepMarkdown.tsx    # block markdown renderer with nested lists + interactive task checkboxes
│   │   │   ├── importMarkdown.ts
│   │   │   ├── importImage.ts      # client-side resize + base64
│   │   │   └── shareTarget.ts      # reads photo stashed by SW
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── index.html
│   └── vite.config.ts              # vite-plugin-pwa: manifest + Workbox config
├── functions/                      # Firebase Cloud Functions (TS, npm)
│   └── src/
│       ├── importFromUrl.ts        # Claude URL extractor
│       ├── importFromImage.ts      # Claude vision extractor
│       ├── generateGroceryList.ts  # Claude meal-plan → categorized grocery list
│       ├── shareRecipe.ts          # shareRecipe / unshareRecipe callables
│       ├── shareMealPlan.ts        # shareMealPlan / unshareMealPlan callables
│       ├── autoShare.ts            # grant/revoke auto-share (covers recipes + meal plans)
│       └── photoCleanup.ts         # Storage cleanup on recipe delete/update
├── shared/                         # Shared types + Zod schemas
│   └── src/
│       ├── recipe.ts               # Recipe, Favorite, chapter constants
│       ├── mealPlan.ts             # GuestGroup, PrepItem/Section, AdditionalItem, GroceryItem, GROCERY_CATEGORIES
│       └── searchTokens.ts
├── firebase.json
├── firestore.rules                 # recipes / users / favorites / autoShares / mealPlans — sharing rules mirror across recipes + mealPlans
├── firestore.indexes.json
├── storage.rules
├── pnpm-workspace.yaml             # workspace members: web, shared (NOT functions)
└── package.json                    # lint / typecheck / deploy scripts
```

## Data model

Single recipes collection plus a handful of small per-user collections:

| Collection | Doc id | Notes |
|---|---|---|
| `recipes/{id}` | auto | `ownerId`, `title`, `ingredients[]`, `instructions[]`, `category`, `tags[]`, `sharedWith[]`, `sharedWithDetails[]`, `searchTokens[]`, … |
| `users/{uid}` | uid | `categories[]` (ordered chapter list) + `tagColors{}` (tag → palette tone) |
| `favorites/{uid}_{recipeId}` | deterministic | Per-user favorites; O(1) toggle via `setDoc`/`deleteDoc` |
| `autoShares/{ownerId}_{granteeUid}` | deterministic | Blanket access to every recipe AND meal plan the owner has; existence checked via `exists()` in both `recipes/{id}` and `mealPlans/{id}` read rules. One grant covers both surfaces |
| `mealPlans/{id}` | auto | `ownerId`, `name`, optional `date` (ISO YYYY-MM-DD), `guests[]` (family groups), `recipeIds[]`, `additionalItems[]` (with optional `chapter`), `prepNotes` (markdown), `notes`, `sharedWith[]`, `sharedWithDetails[]`, optional `groceryList{}` cache + `groceryListGeneratedAt`. Read access matches recipes (owner ∨ in sharedWith ∨ autoShare). Writes stay owner-only |

See [CLAUDE.md](CLAUDE.md) for the full schema and reasoning.

## Prerequisites

- Node 20+ and pnpm 9+
- Firebase CLI — `npm i -g firebase-tools`

## Setup

1. Clone the repo and run `pnpm install` from the root. (A root `postinstall` also runs `npm --prefix functions install`, so functions deps are primed too.)
2. Create a Firebase project. In the console, enable:
   - **Authentication** → Google provider and Microsoft provider
   - **Firestore Database** (production mode)
   - **Cloud Functions** (Blaze plan required for outbound network calls to the Claude API)
   - **Storage** (recipe photos)
   - **Hosting**
3. **Microsoft auth setup**: register an app in Azure AD, generate a client secret, and paste the client ID + secret into Firebase Auth's Microsoft provider config. Add `https://<your-firebase-domain>.firebaseapp.com/__/auth/handler` as a redirect URI in Azure.
4. Copy `web/.env.example` to `web/.env` and fill in the Firebase web config keys (all prefixed `VITE_FIREBASE_`).
5. Set the Anthropic API key as a Cloud Functions secret:
   ```
   firebase functions:secrets:set ANTHROPIC_API_KEY
   ```
6. Deploy rules and indexes once:
   ```
   pnpm deploy:rules
   ```

## Running locally

| Target | Command |
|---|---|
| Web dev server | `pnpm dev` (or `pnpm --filter web dev`) → http://localhost:5173 |
| Functions emulator | `pnpm --filter functions emulate` |
| Both with Firebase emulator suite | `firebase emulators:start` |

Set `VITE_USE_EMULATOR=1` in `web/.env` to point the client at local Firebase emulators.

PWA install prompt only fires on HTTPS or `localhost`, and service workers are disabled in `vite dev` by default — to test the installed-PWA experience (share-target, photo import via share sheet, offline behavior), run `pnpm build && pnpm preview`.

## Scripts

| Command | What |
|---|---|
| `pnpm dev` | Vite dev server |
| `pnpm build` | Production build of `web/` (includes vite-plugin-pwa SW generation) |
| `pnpm preview` | Serve the production build locally |
| `pnpm lint` | Lint across all packages (`web`, `shared` skip if no lint script; `functions` is linted via npm) |
| `pnpm lint:fix` | Same with `--fix` |
| `pnpm typecheck` | `tsc --noEmit` across packages |
| `pnpm deploy` | Full deploy: hosting + functions + firestore + storage |
| `pnpm deploy:hosting` | Hosting only |
| `pnpm deploy:functions` | Functions only |
| `pnpm deploy:rules` | Firestore rules + indexes + storage rules |

## CI/CD

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) deploys to Firebase on every push to `main`. Required GitHub secrets:

| Secret | Value |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT_MARKSRECIPEBOOK` | JSON key for a GCP service account with `roles/firebase.admin`, `roles/firebasestorage.admin`, `roles/cloudfunctions.admin`, `roles/run.admin`, `roles/iam.serviceAccountUser`, `roles/artifactregistry.writer`, `roles/serviceusage.serviceUsageConsumer`, `roles/secretmanager.admin`. Notes: `firebasestorage.admin` is separate from `firebase.admin` (without it, storage rule deploys fail). `secretmanager.admin` is required because the functions use `defineSecret("ANTHROPIC_API_KEY")` and the deploy SA needs to read secret metadata and bind it to the function. |
| `VITE_FIREBASE_API_KEY` etc. | The same `VITE_FIREBASE_*` values that go in `web/.env` (intentionally public per the Firebase web SDK — could also be repository variables) |

Concurrency is gated so two pushes in quick succession don't race the deploy.

## Bulk import

See [scripts/README.md](scripts/README.md) for a Node script that imports
a whole folder tree of `.md` files at once (folder name → chapter).
Uses the Firebase Admin SDK; requires a service-account key.

## Roadmap

Tracked here so they don't get lost:
- **Unit conversion** — cups / tsp ↔ grams for common ingredients (flour, sugar, etc.)
- **Collaborative meal plans** — shared meal plans are currently read-only for grantees; let multiple co-cooks edit guests, prep list, and additional items together. Would require relaxing the owner-only `update` rule on `mealPlans/{id}` (probably with a per-field permission model so the menu's recipe references stay owner-curated)

## Known issues

- **`marksrecipebook.web.app` sign-in fails; `.firebaseapp.com` works.**
  The `.web.app` domain isn't in Firebase Auth's authorized-domains list
  by default. Fix: Firebase Console → Authentication → Settings →
  Authorized domains → Add domain → `marksrecipebook.web.app`. (Pure
  Console fix, nothing to deploy.)
- **Dotdash Meredith sites refuse the URL importer.** AllRecipes,
  Serious Eats, Simply Recipes, Food & Wine, Eating Well, and Brides
  all share an anti-bot layer that fingerprints the request beyond
  headers (DataDome / similar — returns HTTP 402 to flagged IPs).
  The function sends Chrome Client Hints + browser headers, which
  gets past Kitchn and most Cloudflare sites, but Dotdash properties
  appear permanently blocked from Cloud Functions IP ranges. Fall
  back to copying the recipe text and using the markdown importer.
  Same applies to NYT Cooking (paywall) and any site requiring login.
  When this happens on a page you control, the photo importer is a
  good fallback — screenshot the rendered page and share it in.
- **iOS doesn't support Web Share Target.** WebKit ignores the
  `share_target` manifest entry on iPhone/iPad. There's no workaround
  short of a native app. On iOS, use the in-app importers (paste URL,
  paste markdown, or upload a photo with the file picker — which can
  also launch the camera via the `capture` attribute on mobile).

## License

See [LICENSE](LICENSE).

## Claude connector (MCP)

A read-only [MCP](https://modelcontextprotocol.io) server lets Claude search and
read your recipes. It ships with the normal deploy.

**Connect:** in Claude, go to Settings → Connectors → Add custom connector and
enter `https://marksrecipebook.web.app/mcp`. Sign in to the app when asked and
press **Allow**. Disconnect any time from the app's account page (`/account`).

**Tools:** `search_recipes`, `get_recipe`, `list_chapters`. None of them write.

**Sign-in:** OAuth 2.1 with PKCE, served by the `mcp` Cloud Function. Only
Claude's callback and loopback redirect URIs are accepted. Access tokens last
one hour; refresh tokens rotate and lapse after 90 days without use. Only token
hashes are stored.

The consent page is served from `marksrecipebook.firebaseapp.com`, the Firebase
Auth domain, because redirect sign-in fails on other hosts. If your domains
differ, set `PUBLIC_ORIGIN` (the connector URL) and `CONSENT_ORIGIN` (the Auth
domain) in `functions/.env`.
