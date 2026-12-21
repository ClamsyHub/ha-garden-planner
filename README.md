# Garden Planner

**Your garden, from seed to harvest, right inside Home Assistant.**

Plan in advance, see what needs doing today, track your plants and harvests, and keep a personal garden history. Whether you grow herbs on a balcony, vegetables in raised beds or fruit trees in an allotment, Garden Planner brings your garden together in one place.

[Deutsch: Beschreibung und Anleitung](docs/de/README.md)

<!-- ha-marketplace:exclude-start -->
[![Open Garden Planner in HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=ClamsyHub&repository=ha-garden-planner&category=integration)

**Try the public demo:** [Demo access and login details on GitHub](https://github.com/ClamsyHub/ha-garden-planner/discussions/34).
<!-- ha-marketplace:exclude-end -->

## Everything you can do

| Feature | What you can do |
| --- | --- |
| **Overview** | See what is possible this month, upcoming work, notes, plant counts and shortcuts to your crops. Hide individual monthly activities. |
| **Garden calendar** | Browse year, month and week views, filter multiple categories and activities, and open detailed notes and plant profiles. Plan sowing, pricking out, transplanting, care, fertilizing, pruning and harvest. |
| **Interactive bed planner** | Draw custom bed shapes, including cutouts, to scale. Place individual plants or groups, see spacing and companion relationships, schedule successive crops and check crop rotation across seasons. |
| **Plant catalog** | Manage your own plant profiles, categories, varieties, photos, growing requirements, germination temperatures, activity periods and illustrated pruning instructions. |
| **AI-assisted plant creation** | Use an AI Task configured in Home Assistant to prepare plant profiles, regional activity periods and good/bad companions. Review and edit the proposal before saving. Optionally generate realistic photos and pruning illustrations. |
| **Active crops & garden journal** | Track sowing and growth, document events, record observations and build a dated photo timeline. Use garden mode for quick entries on your phone. |
| **Harvest analysis** | Record individual harvests in grams, kilograms or pieces. Compare totals and yield per plant by variety, bed and year. |
| **Tasks & reminders** | Select personal activities in a plant matrix, complete or postpone jobs, create recurring tasks and configure push or email reminders with notes and full date ranges. |
| **Companion planting** | Record beneficial and unfavourable neighbors using a reciprocal matrix, including plants outside your catalog. |
| **Seeds & shopping** | Maintain a shopping list and track seed lots, quantities, purchase year, viability, germination rate and storage location. |
| **Beds & locations** | Organize your growing areas, optionally link temperature sensors and receive frost forecast hints for sensitive outdoor crops. |
| **Home Assistant dashboards** | Use the native sidebar, a full Garden Planner dashboard card, five count sensors and a garden calendar entity for your own dashboard. |
| **Data & access** | Manage user viewing and editing permissions, export JSON or CSV, restore local backups and import large JSON files with progress and conflict review. |
| **Interface & help** | Use 24 languages, light/dark mode and responsive layouts. Guided tours explain the main views and workflows and can be reopened in Settings. |

## Prepare plants with AI

Garden Planner can use your existing **Home Assistant AI Task** to help fill in plant data. Search for a plant, choose the correct botanical match, select growing environments and review the proposed profile, activity dates, notes and companion recommendations. The selected interface language is used for generated content, including when it follows Home Assistant automatically.

Image-capable AI Tasks can optionally create plant photos and pruning illustrations through separate buttons. AI is optional and may incur provider charges. Configure your AI Task under Home Assistant **Settings → Devices & services**, then select it in Garden Planner **Settings → AI plant creation**. OpenAI API access requires a separate API project with available credit or billing. [AI setup and provider details](docs/ai-plants.md).

## Use Garden Planner in a dashboard

Garden Planner can be embedded in an existing Home Assistant dashboard, including a wall tablet. The card uses your signed-in session and Garden Planner permissions.

**Required one-time setup**

1. In Home Assistant, open **Settings → Dashboards → Resources**. Enable Advanced Mode in your profile if Resources is hidden.
2. Add `/garden_planner_static/garden-planner.js` as a **JavaScript module**.
3. Create a dashboard view of type **Panel (one card)**. Choose **Garden Planner** in the card picker or enter the following in the YAML editor.

```yaml
type: custom:garden-planner-card
```

[Dashboard shortcuts and configuration examples](docs/en/README.md#add-garden-planner-to-an-existing-dashboard). The integration updates the JavaScript bundle automatically when you install a new version. Reload your dashboard after restarting Home Assistant.

<a href="docs/screenshots/marketplace-dashboard.png"><img src="docs/screenshots/marketplace-dashboard.png" width="640" alt="Example garden dashboard with quick links, plant counts and agenda"></a>

## Explore Garden Planner

Select any screenshot to view it full size.

| Overview and calendar | Interactive bed planner |
| --- | --- |
| <a href="docs/screenshots/marketplace-overview.png"><img src="docs/screenshots/marketplace-overview.png" width="420" alt="Overview of monthly activities and upcoming tasks"></a><br><a href="docs/screenshots/marketplace-calendar.png"><img src="docs/screenshots/marketplace-calendar.png" width="420" alt="Year calendar with color-coded activities"></a> | <a href="docs/screenshots/marketplace-bed.png"><img src="docs/screenshots/marketplace-bed.png" width="420" alt="Bed planner with companion planting lines"></a> |

| Plants and active crops | Garden journal and harvests |
| --- | --- |
| <a href="docs/screenshots/marketplace-cultures.png"><img src="docs/screenshots/marketplace-cultures.png" width="420" alt="Active crop cards"></a><br><a href="docs/screenshots/plant-summary-mobile.png"><img src="docs/screenshots/plant-summary-mobile.png" width="200" alt="Plant profile on a phone"></a> | <a href="docs/screenshots/marketplace-journal.png"><img src="docs/screenshots/marketplace-journal.png" width="420" alt="Garden journal with photos and observations"></a><br><a href="docs/screenshots/marketplace-harvest.png"><img src="docs/screenshots/marketplace-harvest.png" width="420" alt="Harvest totals and yield per plant"></a> |

| Seeds and companion planting | Personal reminders |
| --- | --- |
| <a href="docs/screenshots/marketplace-seeds.png"><img src="docs/screenshots/marketplace-seeds.png" width="420" alt="Seed inventory and shopping list"></a><br><a href="docs/screenshots/marketplace-neighbors.png"><img src="docs/screenshots/marketplace-neighbors.png" width="420" alt="Companion planting matrix"></a> | <a href="docs/screenshots/marketplace-reminders.png"><img src="docs/screenshots/marketplace-reminders.png" width="420" alt="Personal reminder choices by plant and activity"></a> |

## Get started

Garden Planner requires **Home Assistant 2026.7.0 or later**. Your garden records are stored in your Home Assistant installation. Guided tours introduce the overview, plant catalog, AI workflow and other sections. Tours can be dismissed and reactivated individually in Settings. Screenshots show example data.

<!-- ha-marketplace:exclude-start -->
## Installation

1. Search for **Garden Planner** in **Home Assistant Marketplace** or **HACS** and install the integration.
2. Restart Home Assistant. Go to **Settings → Devices & services → Add integration** and select **Garden Planner**.
3. Open **Garden Planner** from the sidebar and add a plant with an activity period.

[English guide](docs/en/README.md) · [Deutsche Anleitung](docs/de/README.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [MIT License](LICENSE)
<!-- ha-marketplace:exclude-end -->
