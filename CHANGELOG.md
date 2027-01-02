# Changelog

## 1.0.9 — 2027-01-02

- Adjust browser-local font size from 50% to 200% in 5-point steps using a slider. The new scale applies when the change is committed ([discussion #40](https://github.com/ClamsyHub/ha-garden-planner/discussions/40)).

## 1.0.8 — 2027-01-01

- Scale card widths with the font setting in the plant catalog, monthly calendar, current crops, and beds and locations.

- Let the desktop sidebar grow for larger text and organize settings into five sections.

- Add a browser-local interface font size setting from 50% to 200%.

- Put plant field labels above uniformly indented text, preserve paragraphs, and improve readability ([discussion #40](https://github.com/ClamsyHub/ha-garden-planner/discussions/40)).

- Restore unsaved editor forms, task postponements, neighbor changes, seed choices, integration settings, bed-plan edits, and AI form inputs when the current browser tab reloads or recreates the panel. Images and selected import files need to be provided again.

- Restore the active section and open details when Home Assistant recreates the sidebar panel or embedded dashboard card ([#39](https://github.com/ClamsyHub/ha-garden-planner/issues/39)).

## 1.0.7 — 2026-12-30

- Preserve the open Garden Planner section and in-progress edits across temporary Home Assistant reconnects ([#39](https://github.com/ClamsyHub/ha-garden-planner/issues/39)).
- Show plant thumbnails by the date and fullscreen pruning sketches in expandable notes on upcoming garden tasks.

## 1.0.6 — 2026-12-21

- Preserve original uploaded and AI-generated photos up to 10 MiB, with smaller WebP previews and automatic migration of existing images ([#33](https://github.com/ClamsyHub/ha-garden-planner/issues/33)). Previously transcoded images retain their available resolution; re-upload originals for full quality.
- Add complete ZIP backups with original images, optional image data in JSON/CSV exports (disabled by default), backup sizes and clearer explanations. Image-free merge imports retain existing images.
- Improve large import recovery, including progress and resumable uploads.
- Update German documentation and improve continuous integration and release automation.

## 1.0.5 — 2026-12-18

- Support large JSON imports up to 256 MiB with automatic chunking, upload, validation and application progress, detailed conflict review and explicit resolution ([#31](https://github.com/ClamsyHub/ha-garden-planner/pull/31)).
- Generate AI plant proposals in the selected interface language, including automatic Home Assistant language selection ([#32](https://github.com/ClamsyHub/ha-garden-planner/issues/32)).
- Expand all 24 bundled language catalogs for AI workflows, tours, import feedback and other interface messages.
- Improve AI validation recovery, backup timestamps and Marketplace documentation.

## 1.0.4 — 2026-12-17

- Open dashboard shortcuts in the regular Garden Planner tab, with reliable return navigation and repeated visits to the selected section.

## 1.0.3 — 2026-12-17

- Add a full-width Garden Planner dashboard card with optional section shortcuts ([#23](https://github.com/ClamsyHub/ha-garden-planner/issues/23)).
- Split AI plant profile requests when a provider rejects the original schema as too complex ([#24](https://github.com/ClamsyHub/ha-garden-planner/issues/24)).
- Explain OpenAI API access and billing in the AI setup help.

## 1.0.2 — 2026-12-17

- Use a provider-compatible schema for AI neighbor recommendations, including empty plant catalogs.
- Clarify AI Task setup and OpenAI API billing.
- Update the Vite development dependency to 8.3.7 to address a security advisory.

## 1.0.1 — 2026-12-13

- Present the Marketplace and HACS listing in English with a prominent link to the German overview and installation guide.

## 1.0.0 — 2026-12-13

- First stable 1.0 release.
- Add German and English guided tours for all navigation sections and key workflows, with per-tour dismissal and reactivation.
- Rewrite the Marketplace listing and add nine screenshots made with example data.

## 0.1.25 — 2026-12-13

- Format reminder emails with the full activity period, or a single appointment date, and include the task notes.
- Set reminder delivery time to the minute. Existing hour settings retain their time at minute zero.

## 0.1.24 — 2026-12-12

- Sort translated dropdown choices and current cultivations alphabetically, preserving selected values.
- Prefer the latest dated cultivation journal photo, then cultivation, variety and plant photos; show the source and update after uploads.
- Improve bed canvas fitting, panning and zoom; preserve plant/variety when editing and return to selection after saving.
- Connect all affected individual neighbor pairs within radius and overlapping dates. Use stable numbered keys, sorted lists and a colour legend.
- Persist and validate individual plant offsets within groups, including lossless JSON/CSV exchange; schema 6 remains unchanged.

## 0.1.23 — 2026-12-11

- Add shared plant category management in Settings, including dynamic plant forms, filters and AI choices. Preserve assignments on rename and block deletion with named dependents, including archived plants. Schema 6 migrates existing categories after an automatic backup and includes the category catalog in JSON/CSV exchange.

## 0.1.22 — 2026-12-11

- Serve small authenticated WebP previews from a bounded persistent cache and load full original images only when opening the viewer. Keep original files and exports unchanged; fill plant photo frames while preserving complete pruning diagrams.

- Add per-user hiding of individual monthly activity windows, with All / Not hidden / Hidden filters and counts. Keep reminders and tasks independent; preserve choices across reloads.

## 0.1.21 — 2026-12-10

- Show real, user-scoped AI preparation steps over the authenticated WebSocket, including each selected environment and correction rounds; unsubscribe on completion or dialog close. No polling or extra AI calls.
- Name the existing plant in duplicate errors during manual and AI creation; reject known duplicates before paid preparation and retain an atomic save-time check.

- Load one image-free catalog snapshot; lazy-load full plant/variety photos, deduplicate revision-bound photo reads and cache bounded metadata with write invalidation. Keep original photo quality and exports.
- Distinguish saving without images from image generation. Preserve chosen common names, tolerate botanical authorship, bound combined review notes and correct invalid AI calendars once per environment.
- Provide specific safe AI error messages. See [performance and AI investigation](docs/performance-ai.md).

## 0.1.20 — 2026-12-10

- Prevent parallel Exchange authentication failures with a per-session HTTP queue, pre-expiry HA token refresh and a persistent stop after 401/403. AI downloads share the same guard; failed requests are not retried automatically. See [authentication analysis](docs/authentication-transport.md).
- Coalesce overlapping panel refreshes; preserve session identity and initialization guards.
- Show plant site, light, water and frost information as full-width multiline inputs; source and source URL each occupy a full row.

## 0.1.19 — 2026-12-10

- Higher-resolution plant photos (2048 px / 2 MiB) and pruning diagrams (2048 px / 768 KiB), with bounded PNG validation and authenticated HTTP saves for large AI image batches.
- Explicit opt-in AI pruning generation, separate image buttons, and inline progress/error messages.
- Existing images require re-upload/regeneration for additional detail; schema 5 and the 20 MiB JSON/CSV import limit remain unchanged.

## 0.1.18 — 2026-12-07

- Add optional AI-assisted plant identification and reviewed creation with regional multi-environment activity planning, reasoned neighbors and automatic pruning diagrams.
- Generate plant photos and pruning diagrams from normal editing forms, with missing-data feedback and explicit save.
- Improve German AI feedback, per-field preview corrections, stable celery crop-form choices and calendar/temperature validation.
- Retain plant/variety photos up to 1024 px / 512 KiB, preserve manual uploads and show images in a full-screen overlay with return to the originating scroll position.
- Align catalog photos at the top and fix image-editor overflow on desktop/mobile.
- Remove owned activity periods, unused varieties and reciprocal neighbor links when confirming plant deletion; historical dependencies still block deletion and roll back all changes.

## 0.1.17 — 2026-12-04

- Keep scaled bed outlines and cut-outs within their metric bounds, fixing rejected saves when resizing e.g. 300 cm to 230 cm.
- Restore the normal path to adding plantings after saving the bed shape; preserve existing placements and strict server geometry validation.

## 0.1.16 — 2026-12-03

- Expand upcoming-work notes across the whole entry, below the activity and full date range.
- Place task headings beside the date tile, omit a duplicated activity suffix in overview headings and move task controls below notes. Stored titles and notification content stay intact.

## 0.1.15 — 2026-12-03

- Show activity-window notes as full-width, accessible expandable sections below dates in the monthly overview.
- Add up to three locally stored example images to pruning activity windows, including editing, lazy galleries and data exchange. Other activities retain their existing forms.

## 0.1.14 — 2026-11-25

- Align multiline navigation labels and preserve technical identifiers in translated text.
- Add 22 bundled offline languages, native-name selection, regional locale resolution and localized dates.
- Localize HA forms, generated task/calendar captions and the full bed planner; retain separate reminder language and user-entered text.


## 0.1.13 — 2026-11-24

- Replace the resizing side-column editor with a modal-to-canvas workflow, direct save controls and live named neighbor feedback.
- Suggest occupancy dates from stored direct sowing/transplant/harvest windows, preserving manual dates and exposing the plant profile/year chart.

- Add scaled bed layouts with free polygons/freehand, cut-outs and rectangle, ellipse, triangle and U presets.
- Add shared date-based seasonal plantings, row groups, succession, spacing/neighbor warnings, frozen-family rotation hints and season seed requirements.
- Add schema 5 with two tables, automatic backup, preserved existing records and legacy schema 1–4 exchange compatibility.

## 0.1.12 — 2026-11-18

- Support local photos on cultivation events, including camera capture, lazy timeline display and lossless export.

- Upload cultivation cover photos from normal editing and show compact cultivation cards. Expand seed lots directly below the selected plant.
- Postpone shared and personal tasks; create exactly one follow-up for completed recurring shared tasks within the optional end date.
- Add optional forecast hints for explicitly frost-sensitive outdoor cultivations using an existing HA weather entity.

- Add seed lots with quantity/unit, purchase year, best-before/opening dates, tested germination and storage location. Keep shopping status independent.
- Add culture journal entries with local photo previews, observations and individual harvests.
- Sum grams/kilograms separately from pieces and calculate per-plant yield from explicit plant counts once per contributing culture/unit. Compare by plant, variety, bed, harvest year or cultivation. Freeze harvest context when entries are created.
- Add a mobile garden mode with large photo, observation, harvest and task actions.
- Migrate SQLite from schema 3 to 4 transactionally with a pre-migration backup; preserve existing data, permissions and legacy JSON/CSV/managed backup imports.

## 0.1.11 — 2026-11-17

- Direkte Übersicht-Navigation, Nachbarschaftsmatrix mit fixierten Überschriften, lokale Pflanzen-/Sortenbilder und überarbeitete Pflanzenkarten/Profile mit Jahresübersicht.

- Confirm manual and personal task completion before removing upcoming work; cancellation and Escape leave tasks untouched.
- Add shared Neighbors management with reciprocal good/bad catalog relationships, multiple choices and optional free names.
- Add a responsive Seeds & shopping matrix with available, buy, not-needed and undecided states, filtering and automatic transactional batch saves.
- Make overview counts navigate to matching filtered views and upcoming work; keep a compact summary visible while scrolling.
- Make calendar legend activities exclusive quick filters with a second click restoring all activities; retain dropdown multi-selection.
- Keep seed choices responsive during saving, preserve newer choices and expose explicit recovery after failed saves.
- Retain shared garden edit permissions, optimistic concurrency, JSON/CSV exchange and backups. Accept existing CSV plant headers without the new optional metadata.

## 0.1.10 — 2026-11-16

- Show inclusive start and end dates for generated activity-period tasks in the overview and task list, including winter periods.
- Save end dates with private tasks, update open entries and retain completed history. Legacy tasks remain readable; notification scheduling and completion semantics are unchanged.

## 0.1.9 — 2026-11-16

- Rename the calendar and periods to Garden calendar / activity periods (Gartenkalender / Tätigkeitszeiträume), retaining stored identifiers and existing data.
- Add Fertilize and Prune activities to period/task forms, calendar views, filters, distinct colors and personal reminder selections.
- Generate private tasks for the new activities and notify them through existing opt-in push/email routes.
- Contain native iOS date/month controls within an explicitly sized column, remove native appearance sizing and preserve space for navigation arrows.
- Remove catalog acceptance names, dates and submission links from current documentation.

## 0.1.8 — 2026-11-16

- Apply reminder selections immediately without locking the matrix; coalesce rapid changes into bounded, authenticated batches and update only affected rows.
- Preserve newer choices while a save is pending; restore confirmed values on failure and drain pending changes before internal navigation.
- Reduce the sticky plant column on phones and keep long names within its width, leaving room to scroll activities.
- Keep multi-select calendar filters at a stable width, align their labels/controls, and close menus on outside clicks or Escape.
- Align calendar date navigation and wrap the Today button on narrow displays to avoid overlaps.

## 0.1.7 — 2026-11-16

- Add a personal Reminders page between Locations and Settings, available to every authorized user including read-only users.
- Generate private, completable annual tasks from growing-window selections; retain completed history and route due-task notifications through existing settings.
- Select growing-window tasks per plant/activity with available cells enabled by default and missing activities disabled. New activity generations default back on.
- Persist personal opt-outs in authenticated HA user profiles without changing garden database schema or global notification opt-in.
- Notify saved tasks only, preserving historical window delivery reservations to prevent upgrade duplicates; retain shared manual task notifications.

## 0.1.6 — 2026-11-09

- Allow multiple calendar categories and activities, combined consistently across year, month and week.
- Keep year headings and the top-left corner visible in a bounded, scrollable year grid.
- Synchronize revoked viewing with native per-user sidebar preferences; restore only integration-owned hides and retain administrator access. Track new users and role changes.
- Lead installation documentation with official catalog search following HACS acceptance on 2026-11-09; retain custom repositories as a fallback.

## 0.1.5 — 2026-11-08

- Order calendar views as year, month and week.
- Include growing-window notes in hover tooltips across all three views.
- Open a shared compact growing-window detail dialog with dates, environment and notes, followed by a plant profile.
- Keep full plant details and permitted growing-window editing accessible from the dialog.
- Preserve long notes behind an expandable preview; add keyboard, read-only and mobile WebKit regression coverage.

## 0.1.4 — 2026-11-08

- Add a persistent Home Assistant sidebar menu button, including narrow/iPhone layouts.
- Keep cultivation measurements on plants; remove retired variety values through backed-up schema-3 migration and normalize old imports.
- Make growing windows plant-wide by removing variety assignments; preserve windows, notes and historical cultivation snapshots.
- Group sowing depth and spacing form rows as requested.
- Show compact plant facts, collapsible full information and direct section shortcuts.
- Add mobile WebKit coverage, migration/rollback/old-release upgrade checks and accessibility fixes.

## 0.1.3 — 2026-11-07

- Add distinct colors, filters and year bars for all seven activities. Order calendar and plant-detail windows by cultivation phase, then start date.
- Replace editor multiselect with a per-user viewing/editing matrix; administrators retain access and existing users keep viewing access until explicitly changed.
- Add separately enabled push/email destinations per user, modern notify-entity selection and explicit legacy email recipients.
- Preserve the existing shared channel and opt-in reminder activation. Dedupe destinations, isolate delivery failures and persist per-destination reservations.
- Clarify notification entities, email addressing and native Home Assistant entity permissions.

## 0.1.2 — 2026-11-07

- Allow adding, changing and clearing a growing window’s variety within its plant; preserve cultivation history.
- Remove duplicate measurement fields from growing-window forms; retain existing data.
- Compact variety rows to name and botanical name; retain full editing fields.
- Sort plant-detail growing windows chronologically; show activity, optional variety, date range and notes.

## 0.1.1 — 2026-11-06

- Show seasonal growing windows overlapping the selected week, alongside actual tasks/events.
- Replace the native temperature-sensor datalist with an anchored, searchable and keyboard/touch-accessible picker.


- Replace vulnerable HA 2026.6 test dependency; security minimum is HA 2026.7.
- Publish through the owner-approved regular release channel; catalog PR #13526 submitted, acceptance pending.

## 0.1.0 — 2026-11-06 (development pre-release)

- First public repository and pre-release, deterministic integration ZIP/checksum.
- Protected owner-approved release workflow with all mandatory CI prerequisites.
- Original local brand assets; SHA-pinned Actions and current Marketplace category.
- Actual public-package HACS/Marketplace install and re-download/restart checks.

### Phase 5 — native HA integration

- Automatic sidebar panel with bundled static code and content-hash cache busting.
- Five count sensors, read-only task/event calendar and HA options flow.
- Admin-managed editor grants and authenticated bounded HTTP file transport.
- Optional air/soil/substrate temperature display with °C/°F/K conversion.
- Substrate-only comparison against explicitly stored germination ranges.
- Opt-in reminders with persistent attempt reservations and delivery audit state.
- Native HA tests, actual isolated Container setup and restart persistence checks.
- Correct date-field rows: start month/day together, then end month/day.
- No production deployment, public repository, release or catalog submission.

### Phase 4 — interactive frontend

- Seven German/English views with responsive light/dark layouts.
- Plant/variety/window/location CRUD, sowing capture, lifecycle, tasks and history.
- Month/week/year calendars with filters and accurate partial-month/winter bars.
- Immutable snapshot display, reviewed JSON/CSV ZIP import, export and backups.
- Explicit labels, keyboard dialogs, preserved drafts on errors and read-only UI.
- Locked frontend dependencies, distributed license notices and reproducible bundle.
- Browser tests of the built bundle against real temporary SQLite data.
- No production deployment, automatic HA panel registration or publication yet.

### Phase 3 — backend

- Validated plants, varieties, seasonal windows, beds, cultivations, lifecycle events and tasks.
- Single-worker SQLite persistence, schema migrations and optimistic edit conflicts.
- Historical snapshots, explicit success observations and multi-year history.
- Reviewed JSON/CSV imports, consistent backups and transactional restore.
- Restore revision protection against forms opened before replacement.
- Basic HA config flow, authenticated/authorized WebSocket commands and subscriptions.
- Real-file backend tests and isolated HA adapter tests; no production deployment.

### Phase 2 — foundation

- Local phase-2 repository foundation, integration metadata and MIT license.
- Structural/version/private-data validation and tests.
- Read-only validation, foundation-test and blocked release-readiness workflows.
- German and English documentation and publication approval boundaries.

v0.1.0 is the first public development pre-release. Earlier phase notes describe
their historical implementation state, not the current publication status.
