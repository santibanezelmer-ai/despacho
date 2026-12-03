# Architecture rules

- Guardias writes go only through executeDutyCommand in src/lib/companyDuty.ts calling the installed v3 RPCs (actor derived server-side); drafts use the single atomic guard_create_draft, never createShift/createSlot alone, and UI management rights come from guard_can, never from membership roles; attendance stays read-only until an authorized SQL operation exists.

- Hydrant SELECT is shared across authenticated organization members; preserve owner-scoped write RLS and derive map ownership from organization_id, never from which table supplied the record.

- Mount native push registration inside the shared authenticated-provider/router tree, not only AppRoutes, so volunteer routes and legacy mobile deep-link redirects keep the existing native registration lifecycle.
- Route legacy `/mobile/*` links to the existing volunteer application before desktop/native guards; use the same volunteer views rather than maintaining a second mobile interface.
- Mount the shared CompanyDuty personal view at `/voluntario/guardias`, preserving assignment query parameters so native notification taps reach existing authenticated confirmation commands.
- Browser console access depends on existing role checks, never viewport width; Capacitor native access retains its volunteer-only routing.
- Volunteer feed cache fallback is separate from browser connectivity; transient server failures must not disable emergency or notes polling.

- Synchronize the dispatch theme through `useScreenTheme` for the page, app shell, and dispatch dialog; each has a separate DOM root, and the sidebar must share the console's chosen palette.
- Render the finalization dialog in a body portal above operational cards and keep its personnel pickers above the dialog overlay; card stacking contexts must not obscure closure confirmation.
- Route+km (src/data/routes, scripts/import-mop-route.py; reverse marker→km via findNearestRouteKm, suggestion only, never auto-overwrites address) and landmarks (src/data/landmarks, scripts/import-mop-bridges.py) are static read-only JSON copies of official sources, lazy-loaded by src/lib/routeKilometer.ts and src/lib/landmarks.ts; never query external sources at search time — live emergencies need instant local lookup.
- Territorial layers (src/data/territorial, scripts/import-territorial-kml.py, src/lib/territorialLayers.ts) are a static read-only copy of the Osorno prehospital KML, lazy-loaded once per map and rendered as SVG panes below operational markers; view-only — jurisdiction logic is a separate phase.
- Territory coverage (src/lib/territoryLookup.ts, TerritoryStatus) is a single informative ray-casting check on the exact KML polygons fed by the final emergency coordinate; boundary and overlaps are reported, never auto-resolved, and it never assigns resources.
- Vehicle assignability comes only from src/lib/vehicleAvailability.ts (open emergency_vehicles + 6-9/10-9); reassignment closes the previous participation with released_at and logs both emergencies — never deletes history.
- /pantalla-mapa renders OperativeMap in screen mode; never fork a second map implementation.
- Mobile operational keys (6-3/6-7/6-8/6-9/6-10) arrive as pending rows in vehicle_operational_requests via operix-movil; only the console applies them (accept uses the mobile's reported time), and console key changes including returns supersede pending keys but never independent PRE-INFORME rows — field reports require their own acceptance or rejection.
- Remote screens (/tv) never use user sessions: they pair by 6-digit PIN through the screen-display function and read org data with their own secret, read-only and without personal contact data — TVs in stations have no accounts.
- Remote TV requests use the validated, time-bounded screenDisplay transport; retain the last valid display during outages and expose retryable setup errors rather than indefinite loading.
- Grant Operix Voluntario access via src/lib/volunteerAccess.ts (any active org member, active org prioritized); feature permissions stay in rolePermissions/RLS — one account must work in console and volunteer app.
- Console 6-10 returns (single or coordinated) go only through src/lib/vehicleReturn.ts: operator-selected vehicles, explicit confirmation, sequential per-vehicle results, and updates guarded by released_at IS NULL so concurrent consoles cannot double-return or show false success.
- Address search in the dispatch window uses Google Places (New) only through the authenticated google-places edge function with the linked user-owned GOOGLE_MAPS_API_KEY_1 connection, not the managed key, so custom-domain searches use the intended Google account; local MOP route/km and crossings stay first, Nominatim resolver is only the fallback when Google fails — never call Places from the browser.
- Organization local landmarks (organization_landmarks, src/lib/localLandmarks.ts) are matched in memory first in LocationSearch before route/km and Google, and drawn on every LeafletMapCanvas via the landmarks prop — instant, cost-free lookup of colloquial names.

- Geographic acceptance of any searched/auto-geocoded coordinate goes only through src/lib/geoJurisdiction.ts (50 km safety radius + commune/region coherence); only status ok auto-accepts, anything else needs explicit operator confirmation logged as an operational exception.
- Guard push: DB triggers enqueue guard_notification_outbox (deduped by event_key+recipient, only for propuesto assignments on publicado shifts); the guard-push function drains it per org with its own Android channel guard_requests, never the emergency channel or send-push-notification.
- Organization sectors/quadrants (operational_sectors, src/lib/operationalSectors.ts, /sectores) are drawn or imported (KML/KMZ/GeoJSON) per org, rendered via src/lib/sectorLayer.ts under the map's Sectores toggle, and take precedence over the KML territory name for informative detection — they never assign resources.
- Dispatch address state uses coordinates while reverse lookup is pending, never loading copy; usableDispatchAddress sanitizes legacy drafts and submission so an immediate dispatch retains a usable location.
- Volunteer self-activation (/activar) goes only through the volunteer-activation edge function: blind responses, email OTP (10 min, 5 tries), per-IP/identity request limit, recorded consent; RUT is optional and email alone must match exactly one volunteer; claim RPCs are service-role only so the OTP cannot be bypassed.
- Generic volunteer activation links use /activar without a fixed organization; the form takes the organization code from explicit input or the shared org parameter so matching remains scoped to the intended organization without exposing an anonymous directory.
- Serve the complete current privacy policy as independent HTML in public/privacidad/index.html, excluded from the SPA service-worker fallback; keep its twelve sections synchronized with PrivacyPage so non-JavaScript clients can read the same policy.
- Organization activation codes (slug) are always derived server-side from the organization name by the organizations_set_slug trigger; previous codes stay valid via legacy_slugs so shared links never break.
- Volunteer career (ANB catalog, malla levels, exact service time, honors, quinquennia) is computed only in src/lib/volunteerCareer.ts and shared by the profile dialog and PDF; position history lives in volunteer_positions.

- Landing commercial CTAs come only from src/components/landing/landingCtas.ts and the single demo form stores into the existing leads table via demoRequest.ts (extra fields packed into message) — one consistent funnel without schema changes.
- Password-reset requests go through the request-password-reset function, records network origin in password_reset_context only (no account lookup), then triggers the standard recovery email read by auth-email-hook.
- No app-shell SW: public/sw.js is a kill-switch; only /voluntario-sw.js (push) registers — cached HTML went stale.
- Report access: isolated function-local helpers; docs/monthly-report-access.md. Automatic monthly delivery runs only via the cron-authenticated `scheduled` action of monthly-report-access (cron 11/12 UTC day 1, gated by monthlyDue to 08:00 Santiago), reusing the admin deliver flow so dedupe and 15-day links stay identical.
- Academy: see src/components/academy/AGENTS.md.
