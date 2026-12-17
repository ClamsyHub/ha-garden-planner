# Garden Planner

**Plan what to grow, lay out your beds, and record your harvests in Home Assistant.**

See what you can sow, plant, tend, or harvest this month and which jobs are due next. Garden Planner brings your plant collection, seasonal plans, and growing history together, whether you grow in balcony pots, raised beds, or an allotment.

[Deutsch: Beschreibung und Anleitung](docs/de/README.md)

<!-- ha-marketplace:exclude-start -->
[![Open Garden Planner in HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=ClamsyHub&repository=ha-garden-planner&category=integration)
<!-- ha-marketplace:exclude-end -->

![Garden Planner overview with this month's activities and upcoming tasks](docs/screenshots/marketplace-overview.png)

## Plan your garden

**Garden calendar.** Switch between year, month, and week views to see when to sow, transplant, fertilize, prune, and harvest. Filter by plant category or activity, then open a period to see its notes and plant profile.

![Year view with colour-coded activity periods](docs/screenshots/marketplace-calendar.png)

**Bed planner.** Draw beds to scale with custom outlines and cutouts, then place and move individual plants or groups. See planting distances and the companion relationships you have recorded. Plan successive crops, spot overlapping plantings, and use previous seasons to guide crop rotation.

![Bed plan with plant positions and companion planting lines](docs/screenshots/marketplace-bed.png)

**Plant catalog.** Keep plant and variety profiles with photos, categories, germination requirements, and care notes. See each plant's annual activity schedule at a glance. If you have configured a compatible Home Assistant AI Task, you can optionally generate a draft plant profile and regional activity dates, then review them before saving.

![Plant profile on a phone](docs/screenshots/plant-summary-mobile.png)

## Keep a record of what you grow

**Active crops and garden journal.** Record sowing dates, growth, observations, and photos for each crop. Use the mobile garden mode to take a photo, add a note, or log a harvest while you are outside. Revisit past crops in the cultivation history.

![Cards for active crops](docs/screenshots/marketplace-cultures.png)

![Garden journal with photos and observations](docs/screenshots/marketplace-journal.png)

**Harvest totals and comparisons.** Log multiple pickings in grams, kilograms, or pieces. Compare totals by plant, variety, bed, or year. When you record how many plants you grew, Garden Planner can also show the yield per plant.

![Harvest totals and yield per plant](docs/screenshots/marketplace-harvest.png)

**Seeds and companion planting.** Keep a shopping list and track seed lots by quantity, purchase year, germination rate, and storage location. Record beneficial and unfavourable plant pairings in a matrix and see those relationships on your bed plan.

![Seed inventory and shopping list](docs/screenshots/marketplace-seeds.png)

![Companion planting matrix](docs/screenshots/marketplace-neighbors.png)

**Tasks and reminders.** Choose which activities for each plant should appear on your personal task list. Mark jobs complete or reschedule them. You can receive optional push and email reminders at your chosen time and lead time. You can also link temperature sensors to beds and use weather-based frost alerts for sensitive crops.

![Personal reminder choices by plant and activity](docs/screenshots/marketplace-reminders.png)

## Use Garden Planner in a dashboard

Add Garden Planner to an existing Home Assistant dashboard, including a wall tablet. The card uses your signed-in session and Garden Planner permissions.

1. Under **Settings → Dashboards → Resources**, add `/garden_planner_static/garden-planner.js` as a **JavaScript module**. Enable Advanced Mode in your profile if Resources is hidden.
2. Add a **Panel (one card)** view to the existing dashboard.
3. Choose **Garden Planner** in the card picker or enter `type: custom:garden-planner-card` in the YAML editor.

![Garden dashboard with quick links, plant counts, and a weekly agenda](docs/screenshots/marketplace-dashboard.png)

## Get started with guided tours

The overview tour introduces the dashboard the first time you open it. Separate tours explain the other sections and workflows, including how to add a plant manually or prepare a draft with AI. You can dismiss or hide any tour and turn individual tours or all tours back on under **Settings → Guided tours**.

Garden Planner requires **Home Assistant 2026.7.0 or later**. Garden records are stored in your Home Assistant installation and can be exported as JSON or CSV. The interface works on phones, tablets, and desktops in light or dark mode. Screenshots show example data.

<!-- ha-marketplace:exclude-start -->
## Installation

1. Search for **Garden Planner** in **Home Assistant Marketplace** or **HACS** and install the integration.
2. Restart Home Assistant. Go to **Settings → Devices & services → Add integration** and select **Garden Planner**.
3. Open **Garden Planner** from the sidebar and add a plant with an activity period.

[English guide](docs/en/README.md) · [Deutsche Anleitung](docs/de/README.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [MIT License](LICENSE)
<!-- ha-marketplace:exclude-end -->
