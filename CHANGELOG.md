## 2027-01-01 — Copyright year

- Show the current year automatically in the site footer.

# 2026-12-22 — Cron inspector
- Open a discovered job to inspect its configured model, screened prompt and run metadata without storing prompts in Studio.

# 2026-12-22 — Built with Go
- Allow Studio to count published project URLs on builtwithgo.com.

# 2026-12-22 — Studio analytics and Omarchy Dispatch newsletter
- Turn on PostHog and Sentry in production, without session replay. Allow Studio to read Omarchy Dispatch’s weekly newsletter list counts.

# 2026-12-22 — Portfolio checklists
- Compare projects side by side and update statuses or add missing checklist items directly in the grid.

# 2026-12-20 — Task inbox
- Open tasks first, searchable briefs, assignee filters and keyboard details. API/MCP: use tasks with a project and optional status and assignee for compact results.

# 2026-12-20 — Built with Rattle
- Allow Studio to count published projects from the canonical Built with Rattle sitemap.

# 2026-12-19 — Project sidebar
- Choose and reorder sidebar pages in Edit project. Desktop and mobile share each project’s saved layout, without changing links, shortcuts or data.

# 2026-12-19 — More specific cron topics
- Expand automatic grouping from 10 to 19 topics, splitting social and paid acquisition from General Marketing and separating directory, support, infrastructure, strategy, reporting, agent maintenance and personal jobs.

# 2026-12-19 — Cron topics
- Group OpenClaw jobs and manual entries by purpose from display names. Show counts and failed or overdue totals in collapsible sections across organization, agent and project inventories.

# 2026-12-19 — Portfolio sorting
- Rank projects by PostHog pageviews over seven complete UTC days by default. Sort by product, PRs, errors, open tasks, name or review status, with incomplete metrics last.

# 2026-12-19 — Business context
- Add versioned business profiles, growth metrics, experiments and searchable learnings. Expose project context through API and MCP with owner-maintained limits, linked work and daily measurements.

# 2026-12-17 — Overview at a glance
- Remove Portfolio review and chart buttons. Overview opens on seven complete days with shortcuts to key charts and compares the selected period with the previous period of the same length.

# 2026-12-17 — Project layout
- Straighten the active sidebar marker and project dividers. Add space below Overview charts and keep raw SQL reports on Data only.

# 2026-12-17 — Portfolio comparison
- Compare seven completed UTC days with the prior week in aligned project rows. Filter to sync issues, rising errors and declines. Expand Charts for daily history.

# 2026-12-16 — Portfolio pulse and weekly reports
- Single-row project charts, daily bars, net changes, source tooltips, last activity and Sentry/sync signals. Unified mobile project navigation and clearer forms, tables and activity.
- API and MCP: weekly and last_week read one or all projects with comparative data and recent shipping samples.

# 2026-12-16 — PostHog history
- Fetch all 366 completed days instead of the oldest 100. Show daily unique visitors alongside pageviews, using the latest day rather than summing returning visitors.

# 2026-12-16 — Portfolio chart limit
- Show up to eight charts per project on Projects, preserving saved order and the full Overview.

# 2026-12-16 — Chart history
- Show a dated value instead of a one-point chart. PostgreSQL Closing reports chart daily balances without summing them.

# 2026-12-16 — Built with Django
- Track public directory size and weekly newsletter membership for Built with Django.

# 2026-12-16 — Built with Bend directory
- Track the public sitemap count separately from PostgreSQL publication history.

# 2026-12-16 — Built with Bend newsletter
- Allow subscriber counts from Built with Bend’s weekly newsletter list.

# 2026-12-16 — Browse Awesome newsletter
- Allow Studio to read subscriber counts from Browse Awesome’s weekly newsletter list.

# 2026-12-16 — Private agent connections
- Read loopback-only Gateways through isolated per-agent Unix sockets without opening network ports.

# 2026-12-16 — Project settings
- Move Configure charts into Edit project. Keep the H shortcut and old chart links, and preserve unsaved changes in either section when saving the other.

# 2026-12-16 — Named jobs and project matching
- Show screened OpenClaw names, readable schedules and run status. Assign, change or clear links from a searchable picker on agents, jobs and projects.

# 2026-12-16 — OpenClaw cron inventory
- Discover connected jobs, review matches and pin project links from Agents. Project Crons shows live jobs separately from manual entries and keeps last-known state during outages.

# 2026-12-16 — Agent directory and profiles
- Compare gateways, models, uptime and cron results in a searchable directory. Open a profile by ID for the full health breakdown, last check and profile editing.

# 2026-12-16 — Project data sources
- Show metrics, trends and sync times on searchable source cards. Separate setup from connected sources, keep credentials and disconnect actions in dialogs, and group SQL results by report.

# 2026-12-16 — Project overview
- Compare source-colored charts side by side or full width, inspect daily values with arrow keys, and use compact project navigation on mobile.

# 2026-12-16 — Live OpenClaw health
- Pull version, default model, uptime and enabled cron results through an optional private read-only adapter. Match profiles by owner-scoped key ID; keep old reports separate.

# 2026-12-16 — Project checklists
- Search within status filters, track progress by group, and update statuses alongside readable item descriptions. Move removal into the editor and compact the project navigation on phones.

# 2026-12-16 — Checklist template editor
- Browse grouped items, filter by group or search, and edit in a focused dialog. Descriptions wrap and implementation notes stay collapsed until opened.

# 2026-12-16 — Agent runtime snapshots
- Show the installed OpenClaw release, configured default model and last report on agent cards. The optional local collector needs no inbound Gateway connection.

# 2026-12-16 — Checklist implementation notes
- Save steps in collapsed notes on checklist items and templates. New projects inherit the template notes.

# 2026-12-16 — Checklist filters
- Show remaining work by default. Choose Show all to include completed and N/A items.

# 2026-12-16 — Checklist guidance
- Add editable descriptions to templates and project checklists, plus a Paused status and filter. Existing two-column templates still work.

# 2026-12-14 — Google Ads
- Scope spend, clicks and impressions to an explicit campaign list per project.

# 2026-12-14 — Project health
- Chart Sentry errors and outgoing Mailgun volume per project. Save up to eight PostgreSQL reports on one connection with separately selectable charts.

# 2026-12-14 — Directory listings
- Track daily public project counts from approved directory sitemaps on Overview and Projects without database access.

# 2026-12-14 — PR velocity
- Chart daily merged PRs on Overview and Projects. Keep chart settings in the project sidebar (H) and clarify that Crons is for agent jobs.

# 2026-12-14 — Chart navigation and subscriber trends
- Link directly to Configure charts from every project row and sidebar (H). Show subscriber history as a line on Projects and bars on Overview.

# 2026-12-14 — Portfolio charts
- Show a bar from the first newsletter reading. Standardize chart order and let each project choose and reorder its portfolio charts independently.

# 2026-12-14 — Listmonk
- Track daily confirmed newsletter subscribers on Overview and pending confirmations in Data. Connect via the dashboard, API or MCP.

# 2026-12-14 — Service categories and budget
- Group services by category or billing with subtotals. Track estimated monthly spend separately from fixed costs and sponsored plans.

# 2026-12-14 — Studio identity
- Added the Studio mark, touch icon, homepage social preview and a downloadable media kit on About.

# 2026-12-14 — Services
- Track account services, logos, purposes and billing via the dashboard, API and MCP. Compare known recurring costs by currency.

# 2026-12-14 — Agent directory
- Search profiles and keys, spot incomplete setup and edit agents from their cards.

# 2026-12-14 — Private instances
- Close email and social registration by default; retain existing logins and explicit operator bootstrap.

# 2026-12-14 — Account navigation
- Moved Checklist template from the portfolio toolbar into the signed-in account menu.

# 2026-12-14 — Activity reader
- Separate authored updates from audit history and render Markdown lists, quotes, code and clickable plain URLs safely.

# 2026-12-14 — Chart ranges
- Compare full-width daily charts over preset or custom dates, distinguish gaps from zeroes and support up to 366 daily report rows.

# 2026-12-14 — Private GitHub publishers
- Accept scoped, write-only shipping summaries from GitHub Actions without storing a GitHub access token. Keep pull-based sync for regular connections.

# 2026-12-14 — Project workspace
- Navigate from the sidebar, inspect integration sync times in Data, and move between tasks with ↑/↓. Added MCP field hints and actionable command errors.

# 2026-12-14 — Checklist progress
- Show per-group completion, exclude N/A from progress and filter for blocked or outstanding items.

# 2026-12-14 — Project defaults and tasks
- Added Projects navigation, a per-account checklist template for new projects, and task assignment to the owner, an agent or no one. Focus a task checkbox to toggle with X or confirm removal with Delete.

# 2026-12-14 — Shipped feed and project layout
- Connect a GitHub repository for merged pull requests and default-branch commits with daily refresh, backfill, and a dedicated Shipped page.
- Edit agent profiles in a dialog or via the calling API/MCP key. Preserve key identity in past history.
- Aligned metric and navigation grids, grouped keyboard shortcuts and removed redundant account details from dashboard and projects.

# 2026-12-14 — Cron responsibility
- Record the runner separately from the editor and show purpose, executor and schedule for each tracked job.

# 2026-12-14 — Portfolio insights
- Signed-in landing redirect, keyboard-first project navigation and compact weekly comparisons. Retired Phase.
- Added separate Tasks, Checklist, Crons, Activity, Data and Edit views, removable checklist items, Markdown updates, per-key agent profiles and attribution.
- Added bounded PostgreSQL reports with encrypted credentials and project-scoped targets to the dashboard, API, MCP and daily refresh.

# 2026-12-14 — Project creation
- Only the name is required. Add domain and phase later in Edit project.

# 2026-12-14 — Studio
- Launched project portfolios, 33 starter processes, tasks and append-only activity via dashboard, API and MCP.
- Added encrypted connections and manually refreshed 30-day PostHog, OpenSEO Search Console and Stripe snapshots.
- Added Kamal deployment on successful main CI with a dedicated Postgres accessory and persistent uploads.

# 2026-12-14 — Workspace navigation
- Widen the dashboard, group Projects and Agents in the header, keep resources in the footer and support Backspace on focused tasks. Press ? for shortcuts.

# 2026-12-14 — GitHub App
- Pick an installed repository and sync from Studio daily with short-lived, repository-scoped credentials. Preserve shipped history when switching the same repository from Actions.
