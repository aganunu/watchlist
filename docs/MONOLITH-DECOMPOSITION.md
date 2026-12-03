# Monolith decomposition plan

Status: historical Foundation V1 plan retained as a design reference. The line counts below refer to Beta 32. Recheck staging and Android asset contracts against the active release before an extraction. No refactor was performed in
`opencode/watchlist-foundation-v1`.

## 1. Goal

Reduce the cost of change in `index.html` (726 KB, 6 347 lines, 772 named
functions, one global scope) without changing user behavior, storage formats or
release process.

Success criteria:

- every module has one responsibility and an explicit public surface;
- a change to one provider does not require reading the whole file;
- the application still ships as static files with no mandatory bundler;
- the full regression suite (static, engines, browser, Android) stays green
  after every step;
- PWA offline behavior and staging isolation are preserved.

Non-goals: framework migration, TypeScript, changing the UI, changing the
Supabase schema, changing the Android package.

## 2. Current structure

The inline script (lines 432–6345) is ordered by release history:

| Region (anchor) | Content | Coupling |
|---|---|---|
| `BASE_URLS` … `STORAGE_KEY` | config, storage keys, helpers | global |
| `loadCloudSession` (726) … sync | Auth, CAS, conflict, lease | storage + UI |
| `showView` (1274) … render | router, list, search, home | DOM + state |
| `openDetails` (1680), `openDetailPage` (1835) | detail model and actions | router + player |
| `parseHomeEngineCatalogue` (2145) | Home Engine, pairing | player + QR |
| `openPlayer*` (2700–3100) | Player v2, native bridge | state + Android |
| `openModal` (1489), `tvfixModalOpen` (5169) | modal stack, TV focus | DOM |
| `B16` (4929) | discovery, search history, shelves | state |
| `Beta 17` (4995) | viewing marks | state |
| `B24Online` (5247) | online provider contract | pure |
| `B25Torr`/`B25Profiles`/`B25Catalog` (5453–5590) | TorrServer | pure + storage |
| `B251Cinema` (5543), `B252Playback` (5590) | playback engines | pure |
| Organizer (5839) | account-scoped records | sync |
| `Beta 20` (6032) | queue, ratings, notes | state |
| `Beta 23` (6142) | TV remote, device UX | DOM + backend |

The six `const X = (() => {…})()` modules are already pure and are the safest
first extraction targets.

## 3. Target modules

| Module | Responsibility | Depends on |
|---|---|---|
| `app/config.js` | constants, build marker, storage keys, feature flags | none |
| `app/storage.js` | safe read/write, migrations, backup envelope | config |
| `app/util.js` | escaping, DOM helpers, dates, hashing | none |
| `app/cloud/auth.js` | Supabase Auth, recovery isolation | storage, config |
| `app/cloud/sync.js` | CAS, conflict merge, lease, undo | auth, storage |
| `app/state/library.js` | library model, filters, aliases, events | storage |
| `app/state/organizer.js` | collections, queue, tombstones | library |
| `app/ui/router.js` | views, history, focus restore | state |
| `app/ui/modal.js` | modal host, stack, focus trap | router |
| `app/ui/tv.js` | spatial navigation, keyboard, safe areas | modal |
| `app/player/core.js` | target keys, progress, source chooser | state |
| `app/player/native.js` | Android bridge, checkpoints | player/core |
| `app/providers/home-engine.js` | catalogue import/pairing | player/core |
| `app/providers/online.js` | `B24Online` contract | none |
| `app/providers/torrent.js` | `B25*` contract | storage |
| `app/providers/jellyfin.js` | bridge client | player/core |
| `app/discovery.js` | TMDB catalog, ranking | state, cloud |

Dependency rule: lower layers never import UI; UI never reaches into provider
internals. Providers receive a target descriptor and return a source
descriptor; they do not touch DOM or storage directly.

## 4. Delivery mechanism

Constraint: the PWA must keep working without a build step, and the staging
build rewrites strings inside `index.html`.

Recommended sequence:

1. **Classic scripts with one namespace.** Extract pure modules to
   `app/*.js`, expose `window.Watchlist.<Module>`, load them before the inline
   script. No bundler, no import maps, works on old TV browsers.
2. Keep `index.html` as the composition root; the inline script becomes smaller
   with each step.
3. Only if the shell still grows, consider a tiny concatenation build in
   `tools/` that produces the single file from sources. Do not introduce a
   framework.

Every extraction must update, in the same commit:

- `tools/serve_local.py` `PUBLIC_FILES` (currently allowlists only seven files);
- `tools/build_staging.cjs` `FILES` and the staging assertions;
- `sw.js` precache list and cache version;
- `tests/static-regression.test.cjs`, which currently parses the first inline
  `<script>` only;
- `tests/browser-regression.cjs` interception of local assets;
- the Android bundle step (`build_native.py` copies the staging output).

Missing any of these breaks offline install, staging or Android without a
JavaScript error — the highest risk of the whole plan.

## 5. Sequence

Each step is a separate branch and PR-sized change. A step is complete only when
the full suite passes and no storage key or marker changes.

### Step 0 — guards (no code movement)

- Add a static test that asserts the module file list, load order and that no
  duplicate top-level identifier exists across scripts.
- Add a browser check that the app boots with each script blocked one at a time
  and reports a clear console error.
- Record current bundle sizes and boot timing as the baseline.

### Step 1 — pure engines

Extract `B24Online`, `B25Torr`, `B25Profiles`, `B25Catalog`, `B251Cinema`,
`B252Playback` into `app/providers/*.js` and `app/player/engines.js`.
These are IIFEs with no DOM access; their tests already exist and can be
retargeted to the extracted files.

Regression: `test:online`, `test:torrserver`, `test:cinema`,
`test:playback252`, `test:browser`.

### Step 2 — config and utilities

Move constants, storage keys and helpers. Freeze the config object. Remove
duplicated literals found during the move (for example repeated marker strings).

Regression: `test:static` (marker checks), full browser suite.

### Step 3 — cloud layer

Split Auth and CAS sync. Keep the public functions used by the UI
(`loadCloudSession`, save/pull/conflict handlers) as the module surface. The
snapshot guard and lease logic must not change.

Regression: `cas-compatibility`, `home-pairing-policy`, browser CAS and recovery
scenarios.

### Step 4 — state and organizer

Move library, aliases, viewing events, collections and queue. Enforce the rule
that only `state` writes to `watchlist_v3`; everything else calls it.

Regression: Organizer, viewing-event, alias and backup browser checks.

### Step 5 — UI shell

Move router, modal stack and TV navigation. This is the riskiest UI step; keep
DOM ids, classes and focus order byte-identical.

Regression: the 60+ TV/navigation browser checks plus manual desktop/mobile/TV
pass.

### Step 6 — player and native bridge

Move Player v2 core and the Android bridge. The bridge function names
(`watchlistNativeOffer`, `watchlistNativeApplyCheckpoints`,
`watchlistNativeJournalOwner`) are a contract with Java and must not change.

Regression: player browser checks, Android policy tests, one emulator playback.

### Step 7 — discovery and providers UI

Move TMDB discovery, Home Engine and provider settings. This is mostly UI code;
do it last.

## 6. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Missing asset in `PUBLIC_FILES`/staging `FILES` | offline or staging 404 | checklist in section 4, test in step 0 |
| Script order change | silent `undefined` at boot | explicit order test, one namespace |
| Duplicate top-level names | last definition wins | duplicate-identifier static test |
| Storage key drift | data loss | no key edits; static test freezes keys |
| Build marker drift | staging isolation failure | marker assertions already exist |
| Focus/DOM id drift | TV navigation regressions | browser suite plus manual TV pass |
| Android bridge rename | native playback breaks | contract test on bridge names |
| Larger diff than expected | review fatigue | one module per step, no behavior edits |

## 7. Metrics

Track per step: lines in `index.html`, number of top-level declarations, boot
time on a large synthetic library, browser suite duration, and the number of
files that must change for a provider-only edit.

## 8. Rollback

Every step is independently revertible: modules are additive files plus a
mechanical move, and `index.html` remains the composition root. Keep each step
on its own branch; never combine two steps in one commit.

## 9. What not to do

- Do not split the file in one change.
- Do not introduce a framework, bundler or TypeScript as part of decomposition.
- Do not rename DOM ids, storage keys, build markers or native bridge methods.
- Do not change behavior "while we are here".
- Do not start before the current release gates are closed; the refactor must
  not compete with a release candidate.
