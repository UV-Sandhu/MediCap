# MediCap build progress

The only progress tracker. Agents follow the Agent Runbook (Doc 14): do the Foundation block first (if it is not Done), then work down your track,
mark each phase Done only when every Done-when check passed, and stop at every CHECKPOINT.
Statuses: Not started, In progress, Done, Blocked, Waiting (checkpoint rows).
Git: agents commit and push only to their own track branch, after the human approves each phase summary. Only the human merges into master.

## Foundation (done once by the first person to start; everyone else only merges master)  (pack: backend.md)

| # | Phase | Title | Status | Notes |
|---|---|---|---|---|
| 1 | DB1 | Verify MySQL 8 and the database accounts | Done | MySQL 26.10.0 verified; medicap_dev and medicap_app connectivity confirmed. |
| 2 | DB2 | Create the project folder and connect | Done | database/schema.sql created and SHOW DATABASES verified. |
| 3 | DB3 | Create the database and all tables | Done | Created medicap database with all 16 tables. |
| 4 | DB4 | Verify the structure and the app user | Done | Structure verified: 16 tables, 33 foreign keys, 13 check constraints. medicap_app user verified. |
| 5 | DB5 | Load the seed data | Done | Loaded database/seed.sql; verified stations count is 5. |
| 6 | DB6 | Verify every table's row count | Done | Verified all 16 table row counts match expected seed values. |
| 7 | DB7 | Business-rule queries and constraint tests | Done | Business rules 1-5 validated. CHECK constraints and FK delete restrictions verified. |
| 8 | DB8 | Reset, refresh dates and back up | Done | Full reset procedure tested and verified. DB6 row counts and Rule 2 verified. |
| 9 | BE1 | Project init and configuration | Done | Initialized backend package.json, installed dependencies, configured env.js and .env.example. Update CORS_ORIGIN to http://localhost:5000 for ASP.NET Core frontend. |
| 10 | BE2 | Database pool, app skeleton, health | Done | Created db pool, app skeleton, server.js, health endpoint. Verified db up and db down responses. |
| 11 | BE3 | Errors, validation and helpers | Done | AppError, toCamel, asyncHandler, respond, validate, notFound, and errorHandler created. 404 test and test/utils.test.js passing. |
| - | CHECKPOINT | Foundation done: database verified and loaded (DB1 to DB8) and backend skeleton (BE1 to BE3). Human: run npm test in backend/, merge it into master, push, and tell the other two to merge master into their branches. After this, every track can start. | Waiting | |

## Track 1: Data and API  (pack: backend.md)

| # | Phase | Title | Status | Notes |
|---|---|---|---|---|
| 1 | BE4 | Authentication and role guards | Done | Login via email/username, JWT tokens, requireAuth and roles guards implemented and verified. |
| 2 | BE5 | Stations API | Done | GET /stations (Active, Inactive, all), POST, PATCH, and soft DELETE with in-use checks implemented and verified. |
| 3 | BE6 | Users API | Done | CRUD for users with Admin-only access, station validation, self/history deletion safeguards, and password hashing. |
| 4 | BE7 | Foundation tests | Done | test/helpers.js, test/auth.test.js, test/stations.test.js, test/users.test.js created. 139/139 tests pass repeatedly. |
| - | CHECKPOINT | Foundation, login and stations done. Human: run npm test, merge into master (Team Guide, section 6), tell Track 2 that /auth and /stations are live. | Waiting | |
| 5 | BE8 | Storage types and medicines | Done | GET /storage-types, GET/POST/PATCH /medicines implemented and verified. |
| 6 | BE9 | Stock rule helpers and batches | Done | utils/stock.js, test/stock.test.js, GET/POST /batches, and GET /medicines/:id batches implemented and verified. |
| 7 | BE10 | Inventory read endpoint | Done | GET /inventory implemented with role scoping, low/expiry/usable computation, and status filtering. |
| 8 | BE11 | Inventory write operations and ledger | Done | ledger.js and POST /inventory/receive, /adjust, /condition implemented with transactions and row locking. |
| 9 | BE12 | Minimum stock settings and transaction history | Done | GET/PUT /inventory/settings and GET /inventory/transactions implemented and verified. |
| - | CHECKPOINT | Catalogue and inventory done (feature F3). Human: do the F3 checks in Doc 13 (Q3), merge. | Waiting | |
| 10 | BE13 | Alerts service, evaluator and endpoints | Done | alertService, alertEvaluator, scheduler, GET/POST /alerts endpoints, and alerts.test.js verified (161/161 pass). SESSION END |
| 11 | BE14 | Dashboard summary | Done | GET /dashboard/summary implemented and verified against Doc 05 numbers for Admin and Station B. |
| - | CHECKPOINT | Alerts and dashboard summary done (feature F4). Human: check dashboard numbers against Doc 05 BE14, merge. | Waiting | |
| 12 | BE15 | Transfer read model (list, detail, search) | Done | transferStatus.js, shipmentQueries.js, transferService.js, and GET /transfers endpoints implemented and verified. |
| 13 | BE16 | Create transfer | Done | usableAtStation and POST /transfers implemented with validation, history, and Pending_Transfer alert. |
| 14 | BE17 | Approve and cancel | Not started | |
| 15 | BE18 | Dispatch and stock reservation | Not started | |
| 16 | BE19 | Receive and stock movement | Not started | |
| 17 | BE20 | Dashboard wiring | Not started | |
| 18 | BE22 | Transfer lifecycle test | Not started | |
| - | CHECKPOINT | Transfers done (feature F5). Human: do the F5 checks in Doc 13 (Q3), run npm run db:reset afterwards, merge. | Waiting | |
| 19 | BE21 | Reports (JSON and CSV) | Not started | |
| - | CHECKPOINT | Reports done. Track 1 complete. Human: merge, then run Q1 and Q2 from the QA pack. | Waiting | |

## Track 2: Frontend — ASP.NET Core MVC (.NET 8)  (pack: frontend.md)

| # | Phase | Title | Status | Notes |
|---|---|---|---|---|
| 1 | FA1 | ASP.NET Core MVC project setup | Done | .NET 8 MVC app created in frontend/MediCap.Web on http://localhost:5000 with MediCapOptions (UseMocks: true in Development), Inter 400-700 and Leaflet 1.9.4 vendored locally under wwwroot/lib/. Build 0W/0E. |
| 2 | FA2 | Design tokens and global styles | Done | Added tokens.css (all palette, status, stock, alert, spacing, radii, typography, shadow tokens) and global.css reset/helpers. Removed unused template CSS/validation partials. Linked Inter + tokens + global in _Layout.cshtml. |
| 3 | FA3 | Typed API client, API proxy and mock mode | Done | Added IMediCapApiClient, MediCapApiClient (UseMocks switch + HTTP Bearer forwarding), ApiException, ApiProxyController (/api-proxy/{**path}), MockStore, MockRouter, Auth/Station/Health fixtures & handlers, and wwwroot/js/api.js. Build 0W/0E. |
| 4 | FA4 | Cookie authentication and role-protected routes | Done | Configured medicap_auth HttpOnly cookie auth (8h, LoginPath=/login, AccessDeniedPath=/dashboard), AccountController (/login, /logout, /), role-guarded controllers (/users Admin-only), placeholder views, and 404 handling (excluding /api-proxy). Build 0W/0E. |
| 5 | FA5 | Login page | Done | Built standalone two-column login page matching reference design (login.png): MediCap brand panel, chips, centered card, antiforgery POST, Show/Hide toggle, client/server errors, Signing in... disable state, responsive <900px. |
| 6 | FA6 | App layout and sidebar | Done | Built IconHelper (26 inline SVGs), _Sidebar (205px, MediCap brand, alert badge, Admin-only User Management, user card, POST logout), _PageHeader, _Layout shell, layout.css (responsive drawer <900px), and layout.js (10s /alerts/count poll + drawer). |
| 7 | FA7 | UI kit part 1: feedback and display | Done | Built components.css, LabelHelper/labels.js, toast.js, all 8 UI partials (StatCard, StatusPill, DirectionTag, CountPill, LivePill, AlertCard, EmptyState, ErrorState), KitController, and /kit showcase page. |
| 8 | FA8 | UI kit part 2: data and forms, formatters, polling | Done | Added FormatHelper/format.js, polling.js (createPoller), modal.js (modal/drawer/confirmDialog), extended components.css (table, forms, tabs, modal, drawer), switched layout.js alert poll to createPoller, and extended /kit with interactive demos + 2s /api-proxy/health poller. |
| - | CHECKPOINT | Foundation, login and layout done (mock mode). Human: open /kit and the login page, compare with the screenshots, merge. | Waiting | |
| 9 | FB1 | Dashboard | Done | Built DashboardController (SSR first paint), DashboardDtos, TransferFixtures (30 inv rows, 18 min settings, 6 transfers, 7 stops), AlertFixtures (7 alerts), DashboardHandlers (/dashboard/summary & /alerts/count computed from Contract formulas), Dashboard view, dashboard.css, and dashboard.js (5s createPoller, non-destructive offline state). Verified in Mock Mode (real backend check deferred per urgent demo override). |
| - | CHECKPOINT | Dashboard done. Human: compare with the dashboard screenshot, then check it against the real backend when Track 1 has merged BE14. | Waiting | |
| 10 | FB2 | Inventory page (stock tab) | Not started | |
| 11 | FB3 | Medicine catalogue (admin tab) | Not started | |
| - | CHECKPOINT | Inventory and catalogue screens done (feature F3). Human: do the F3 checks in Doc 13 (Q3), merge. | Waiting | |
| 12 | FB4 | Transfers list and detail | Not started | |
| 13 | FB5 | New transfer wizard | Not started | |
| 14 | FB6 | Alerts page | Not started | |
| - | CHECKPOINT | Transfers and alerts screens done (features F4 and F5). Human: do the F5 checks, merge. | Waiting | |
| 15 | FC1 | Leaflet map component | Not started | |
| 16 | FC2 | Station management on the map (Admin) | Not started | |
| - | CHECKPOINT | Map and station editing done (feature F2). Human: add and delete a station on the map, merge. | Waiting | |
| 17 | FC3 | Live trucks layer | Not started | |
| 18 | FC4 | Simulation page layout and controls | Not started | |
| 19 | FC5 | Plan shipment panel (smart stops) | Not started | |
| 20 | FC6 | Telemetry and weather panel | Not started | |
| 21 | FC8 | Shipment detail drawer | Not started | |
| - | CHECKPOINT | Simulation UI done (features F7 and F8). Needs Track 3 merged for the real run. Human: do the F7 and F8 checks, merge. | Waiting | |
| 22 | FC7 | User management page | Not started | |
| 23 | FB7 | Reports page | Not started | |
| - | CHECKPOINT | Frontend complete. Human: merge, then run the full demo script (Doc 13, Q4). | Waiting | |

## Track 3: Intelligence (weather, planner, simulation)  (pack: intelligence.md)

| # | Phase | Title | Status | Notes |
|---|---|---|---|---|
| 1 | R1 | Geometry helpers | Done | haversineKm, roadKm, interpolate, and round1 implemented and tested. |
| 2 | R2 | Distance matrix and constants | Done | buildDistanceMatrix, legKm, TRUCK_SPEED_KMH, and STOP_DWELL_MIN added. |
| 3 | R3 | Best stop order | Done | bestOrder implemented with open path permutation optimization and deterministic tie-breaking. |
| 4 | R4 | Transfer selection and smart stops | Done | selectTransfers implemented with smart stop candidate loop, detour %, capacity and cold checks. |
| 5 | R5 | Schedule and ETA | Done | buildSchedule implemented with dwell times, trip minutes, and accelerated wall-clock ETAs. |
| 6 | W1 | Open-Meteo client | Done | fetchCurrentTemperature implemented with URLSearchParams and AbortController timeout. Tested live and with mocks. SESSION END |
| 7 | W2 | Cache, in-flight sharing and offline fallback | Done | getTemperature implemented with 10-min fresh cache, in-flight dedup, stale fallback, and simulatedTemperature offline mode. |
| 8 | S1 | Movement math | Done | startLeg, advance (immutable), and remainingKm implemented. Zero-length leg and no-mutation tests pass. |
| 9 | S2 | Truck agent state machine | Done | TruckAgent with IDLE/LOADING/DRIVING/UNLOADING/RETURNING/MAINTENANCE states. Full A→B→C scenario passes within 1-tick tolerance. |
| 10 | S3 | Simulation manager and tick loop | Done | SimulationManager with tick guard, per-agent try/catch, speed control, snapshot, and world.isDockBusy. SIM_PERSIST_EVERY, SIM_AUTOSTART, SIM_MODE added. |
| - | CHECKPOINT | Pure logic done (distance math, stop ordering, schedules, weather client, truck state machine). Human: run npm test; no database needed. Merge. | Waiting | |
| 11 | W3 | Weather endpoints | Done | GET /weather/stations and GET /weather/point implemented. BE4 auth stubbed per Doc 14. |
| 12 | W4 | Temperature logs and manual readings | Done | recordReading, POST /temperature/readings, and GET /temperature/logs implemented. Alert stub with NULL-safe deduplication added. |
| 13 | W5 | Cargo temperature evaluation for shipments | Done | cargoTemperature, findBreaches, shouldLog, loadCargo, evaluateShipmentReading implemented. Throttled logging and per-batch alert deduplication verified. |
| 14 | W6 | Weather and temperature tests | Done | test/weather.test.js (W1+W2: timeout, in-flight, stale, offline, simulated) and test/temperature.test.js (cargoTemperature, findBreaches, shouldLog, endpoint) added. 115/115 pass, no network needed. |
| - | CHECKPOINT | Weather and temperature done (feature F6). Needs Track 1 BE4 and BE13 merged, or stubs (Agent Runbook, section 3). Human: do the F6 checks, merge. | Waiting | |
| 15 | R6 | Preview endpoint | Done | previewPlan and POST /planner/preview implemented (auto truck pick, smart stops, detour/cold/capacity checks, operator scoping). Verified with Section 5 SQL helper transfers 7-9; 115/115 tests passed. |
| 16 | R7 | Launch endpoint and shipment read model | Done | sim/registry.js, shipmentService.js, transferService.listTransfersByShipment, plannerService.launchShipment, and POST /shipments/launch added. Per-route requireRole mounted at /. All launch checks and 161/161 tests pass. |
| 17 | R8 | Planner tests | Done | test/planner.integration.test.js added (Tests A-D: smart stop, detour exclusion/200% ordering, launch rules, Faisal 403 scope). 165/165 pass twice in a row with clean teardown; uses SQL helper for BE17/BE18 to avoid alert races. |
| - | CHECKPOINT | Route planner done (feature F7). Human: do the F7 checks (use the SQL helper in Agent Runbook section 5 if transfers are not built yet), merge. | Waiting | |
| 18 | S4 | Persistence and event handling | Done | simRepository.js added (idempotent guarded updates, single-query savePositions, getSystemActor). SimulationManager updated with loadFromDb, assignShipment, full applyEvents, and awaited savePositions; fixed UNLOADING restore bug in TruckAgent.js. BE19 receiveTransfer stubbed for AUTO_CONFIRM_RECEIPT=true. Full A->B->C->home + mid-trip restart verified; 165/165 pass. |
| 19 | S5 | Weather and temperature per tick | Done | SimulationManager.tick evaluates ambient weather and cargo temperature for active shipments (liveTemps + throttling via _lastTempLogAt); loadCargo gets 10s cache and invalidateCargo. Verified offset 0 (BREACH, 1 log, 1 alert/batch), offset 25 (0 refrig breaches at 4.8 C; mixed ambient batch 3 still breaches), idle trucks N/A; 165/165 pass. |
| 20 | S6 | Simulation API and server start | Done | simService.js, sim.routes.js (GET /sim/state, Admin-only POST /sim/start, /stop, /speed), health simRunning wiring, and server.js auto-load/start added. Live probe verified all endpoints, 403/400 guards, and health matching; 165/165 pass. SESSION END |
| 21 | S7 | Trucks and shipments API | Done | truckService.js, trucks.routes.js, shipments.routes.js, shipmentService.cancelShipment, and SimulationManager.cancelAssignment added. Verified GET/POST/PATCH /trucks (incl. 409 TRUCK_UNAVAILABLE & DUPLICATE_VALUE), GET /shipments/1, and launch+cancel returning transfers to Dispatched; 165/165 pass. |
| 22 | S8 | One real thread per truck | Done | truckWorker.js, TruckWorkerHandle.js, and SimulationManager SIM_MODE=workers support (peer broadcasting, crash restart after 2s, killWorkerForTest, shutdown). Verified 4 distinct threads (1-4), truck 2 crash restart onto thread 5 while others continued, and full Shipment 1 completion back at Station A; 165/165 pass. |
| 23 | S9 | Engine tests and demo script | Done | test/engine.integration.test.js and scripts/demoScenario.js added. Integration test passes end-to-end A->B->C->home with fake clock and offline weather (166/166 pass); demo script verified live against spawned server with BE17/BE18 SQL fallback. |
| - | CHECKPOINT | Truck engine done (feature F8). Human: run the demo script (S9), do the F8 checks, merge. | Waiting | |

## Final: QA and README  (pack: qa.md)

| # | Phase | Title | Status | Notes |
|---|---|---|---|---|
| 1 | Q1 | Root scripts and README | Not started | |
| 2 | Q2 | Smoke test script | Not started | |
| - | CHECKPOINT | Everything built. Human: Q3 checklists, Q4 demo rehearsals, Q5 viva preparation. | Waiting | |