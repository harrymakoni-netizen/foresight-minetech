# Development API contracts

Versioned JSON Schema exports are in `contracts/`. TypeScript/Zod validates web boundaries and the pure Python engine independently validates SI physical references, geometry and compute budgets. Regenerate with `npm run contracts`; Python contract-parity tests read the same fixture. Stable entity links enforce same-workspace foreign keys in SQLite.

Start a session through Better Auth `POST /api/auth/sign-in/anonymous`. Signed, HTTP-only library sessions identify an isolated, fictional supervisor workspace. The application does not trust a browser-provided role or workspace ID. An optional `X-Workspace-Id` is a guard and must match the server-derived scope. Mutations require a browser same-origin `Origin` and JSON operations require an `Idempotency-Key` of 12–120 alphanumeric/hyphen/underscore characters. The same key and input returns the same result; a changed payload returns 409. An audit entry and mutation commit together.

`GET /api/workspace/state` returns workspace identity/mode, fictional site and selected records. UTC timestamps distinguish observed/submitted/processed/reviewed times; the UI displays Africa/Harare. No real private-site onboarding or production member-management UI is shipped. Roles are persisted and server-enforced; only local operator membership changes are currently supported.

| Method and path | Body / result |
| --- | --- |
| POST `/api/workspace/reports` | `{text,zoneId,observedAt:null or offset datetime}` → pending persisted report |
| POST `/api/workspace/reports/:id/extract` | `{}` → model proposals with spans/provenance; 503 leaves report usable manually |
| POST `/api/workspace/reports/:id/review` | `{expectedRevision,facts,reason}` → immutable observations and new assessment; factual spans must match original UTF-16 offsets |
| POST `/api/workspace/inspections` | `{title,zoneId,dueAt,observedAt,outcome,finding}`; supervisor submission derives observation/assessment; reporter submission requires later review |
| POST `/api/workspace/assessments` | `{}` → new cutoff assessment under development-controls-1 |
| POST `/api/workspace/assessments/:id/explain` | `{}` → provider explanation with known evidence IDs; source existence is checked, entailment still needs review |
| POST `/api/workspace/snapshots` | `{}` → frozen workspace records and fictional scenario template with explicit missing physical inputs |
| POST `/api/workspace/scenarios` | `{name,baselineSnapshotId,scenario,assumptionsAccepted:true}` → immutable laboratory scenario |
| POST `/api/workspace/scenarios/:id/runs` | `{}` → persistent run; submits idempotent job to separate Python service |
| POST `/api/workspace/scenarios/:id/sensitivity` | `{samples:1..100,seed,inflowM3s:[min,max],pumpCapacityM3s:[min,max],backupDelaySeconds:[min,max]}` → background sensitivity job |
| GET `/api/workspace/runs/:id` | Poll worker; persist completed calculation and diagnostics |
| POST `/api/workspace/runs/:id/retry` | `{}` → retry a saved run when worker dispatch was unavailable; same job ID, no duplicate run |
| POST `/api/workspace/runs/:id/cancel` | `{}` → cancellation request, checked between bounded numerical substeps |
| POST `/api/workspace/workers` | `{name,role,zoneId,startsAt,endsAt,status}` → assignment interval; no live location |
| POST `/api/workspace/workers/:id/status` | `{expectedRevision,status,reason}` → checked-in / checked-out |
| POST `/api/workspace/cases` | `{concernId,assessmentId,zoneId,title,owner,dueAt}` → linked case |
| POST `/api/workspace/cases/:id/actions` | `{expectedRevision,title,dueAt,completed,evidenceIds}` → recorded action, separate from verification |
| POST `/api/workspace/cases/:id/transition` | `{expectedRevision,status,reason,verificationIds}` → constrained lifecycle; closure needs completed action and referenced same-zone evidence |
| POST `/api/workspace/muster` | `{zoneId,caseId:null or id}` → frozen active roster |
| POST `/api/workspace/muster/:id/confirm` | `{expectedRevision,workerId,confirmed,reason}` → human confirmation/correction with actor/time |
| POST `/api/workspace/sync` | `{items:[{key,operation,body}]}` up to 20 reports/inspections/assignments/worker-status changes → individual synced/rejected/conflict outcomes |
| POST `/api/workspace/assets` | Multipart `file` GLB and `metadata` JSON; actual GLB2 header and embedded resources checked, 20 MB limit |
| GET `/api/workspace/assets/:id` | Authorised GLB bytes; no public evidence URL |
| POST `/api/workspace/cameras/:id/policy` | `{expectedRevision,restrictedRegion:{xMin,yMin,xMax,yMax},reason}` in image fractions → new mapped region policy version |
| POST `/api/vision/feed` | `{cameraId}` → bounded processing of an administrator-configured feed alias; browser cannot provide a URL |
| POST `/api/vision/jobs` | Multipart MP4 `file`, `cameraId`, offset datetime `recordedAt`; 50 MB, ≤120 seconds, bounded decode; external worker required |
| GET `/api/vision/jobs/:id` | Worker health/progress/result; completed scoped events are ingested idempotently |
| POST `/api/vision/events` | Internal callback `{jobId,event}` with `X-Job-Token`; SHA256-scoped token bound to the persisted job/camera/workspace |
| POST `/api/workspace/vision/:id/review` | `{expectedRevision,status,reason}` → acknowledged/dismissed/resolved |
| GET `/api/vision/frames/:jobId/:frameId` | Scoped, referenced blurred evidence still; retention may make it unavailable |
| GET `/api/workspace/export` | Scoped JSON evidence/audit bundle; `?format=text` readable timeline |
| GET `/api/workspace/audit` | Scoped audit events; before/after references preserved |
| GET `/api/workspace/evaluation` | Constructed numerical verification and outstanding independent evaluation |

Errors use `{code,message,fieldErrors?,requestId?}`. Validation uses 400/422; sessions 401, scope/roles/origin 403, missing scope records 404, revision/idempotency conflicts 409, budgets 429 and unavailable services 503. Stream/video routes return bounded errors without stack traces. Some initial asset/vision validation errors currently omit field-level details; see implementation status.

Old hash bookmarks alias into the five destinations. `/api/records` is retained but requires migration to the scoped API (no unauthenticated writes); legacy prepared `/api/assistant` POST returns 410. `app/legacy-workspace.tsx`, factor register and original replay JSON preserve the old demonstration implementation and histories. No live Blob is modified.

Python simulator transport binds loopback at port 8100. Its `/health` and `/jobs` endpoints require `Authorization: Bearer FORESIGHT_WORKER_TOKEN`. Job reads/cancellation additionally match `X-Workspace-Id`. Event ordering is array order for equal times; changes apply from their event instant onward. Pumps use effective constant capacity and optional start/stop hysteresis. Directed transfer fluxes are allocated proportionally from the same donor state; paired transfers cancel in system balance. Overflow is explicit. Actual pump-rate samples describe the preceding integration interval (zero at time origin).

Numerical jobs persist in a separate SQLite store and requeue interrupted runs after worker restart. Hosting requires a long-running CPU service and persistent disk/transactional DB; the app never spawns Python inside a Vercel function. Queue capacity, horizons, graph size and daily per-workspace budgets are bounded. Uploaded clips are local files; stream URLs are operator-owned configuration, not accepted from browser requests.

## Connected workflow additions (18 October 2026)

`GET /api/workspace/state` now includes `services.aiStatus` (`configured`, friendly `message`) and `visionMessage`; `services.vision` requires authenticated worker readiness, not just URL presence. No provider/worker keys are returned. Presence/syntax readiness is distinct from successful provider authorization.

`POST /api/vision/jobs` accepts the existing multipart MP4 path with `cameraId`, timezone-aware `recordedAt`, and **`consent=true`**. Hosted clients first obtain a scoped private upload token from `/api/uploads`, upload under `clips/<workspace>/<uuid>.mp4`, then send small JSON `{pathname,cameraId,recordedAt,consent:true}`. Client-supplied external URLs are never fetched. Limits are 50 MB/120 s; hosted multipart is limited to 4 MB, so use direct upload there. Job states are queued, processing, completed, failed (older running states normalize to processing). Completed results expose bounded representative `findings` with track/equipment/state/frame/time/reason, alongside temporally confirmed `events`. Missing detections are cannot-assess. Event callback and job-poll imports use the same idempotency key/payload validation.

`POST /api/workspace/cases/from-source` requires a supervisor, normal idempotency header, and `{sourceKind:"run"|"vision-event",sourceId,title,owner,dueAt,reason}`. Runs must be completed; events must be supervisor-acknowledged or resolved with accepted evidence. A laboratory case copies the immutable scenario assumptions and result summary/thresholds/routes/hash, retaining run and snapshot links. An event case retains the event and accepted observation IDs. This explicit human action changes neither operational assessments nor muster.

Spatial import metadata adds `reconstructionMethod` and `coverage`. Older imports remain readable and missing metadata is explicitly recorded as unknown/legacy. New UI imports require actual method/coverage and capture timestamp; scale remains unverified. GLB validation checks chunks, embedded resources, buffer/accessor bounds and dense mesh positions; unsupported sparse or externally decoded layouts return a clear import error. Scale registration never automatically supplies route/simulation geometry.

## MineTech v2 additions (spec 2.0)

Same session, role, same-origin and `Idempotency-Key` rules as above. Supervisor or administrator unless stated.

| Method and path | Body / result |
| --- | --- |
| POST `/api/workspace/incidents` | `{title,zoneId,category,source:"real-event"\|"report",description,peopleAffected,owner,dueAt,occurredAt}` → register entry (`case` kind) |
| POST `/api/workspace/people` | `{name,phone,role,zoneId,defaultBuddyId,channels,nextOfKin,languages}`; phone sealed at rest |
| POST `/api/workspace/people/:id/consent` | `{given,note}` → in-person consent recorded with history |
| POST `/api/workspace/checkins` (alias `/api/checkins`) | `{personId,shaftId,zoneId,expectedReturn,buddyPersonId,reason}` → manual check-in (recorded as manual); escalation steps scheduled |
| GET `/api/checkins[/:id]` | Check-ins and their escalation steps |
| POST `/api/workspace/checkins/:id/status` | `{expectedRevision,status:"accounted-for"\|"confirmed-missing",reason}`; confirmed missing opens an incident |
| POST `/api/workspace/muster/shaft` | `{shaftId,reason}` → frozen roster of people declared at the shaft |
| POST `/api/workspace/messaging/config` | Shafts, grace/second interval, max shift, unconfirmed deadline |
| POST `/api/workspace/messaging/live` | `{enabled,reason}`; **administrator only** |
| GET `/api/gateway` / POST `/api/gateway` | Gateway + scheduler health / `{provider,channelKey}` binds a channel to this workspace |
| GET `/api/messaging/health` | Public; 503 when the scheduler heartbeat is stale (for uptime monitors) |
| GET/POST `/api/messaging/whatsapp` | Meta webhook (challenge; `X-Hub-Signature-256` required) |
| POST `/api/messaging/sms?token=` and `/api/messaging/status?token=` | SMSGate webhooks (`sms:received`, `sms:delivered`, `sms:failed`, `system:ping`) |

`GET /api/workspace/state` now includes `messaging` (mode, allow-list count, live enablement, config, scheduler/gateway health, escalation steps) and `features.vision`. Sealed phone values never leave the server; viewers and reporters lose masked numbers and inbound text. `/api/workspace/sync` accepts `checkins` operations; queued check-ins are shown as "not yet registered" until stored.
| POST `/api/emergencies` | `{shaftId,type:"collapse"\|"flooding"\|"fire"\|"unknown",confirmReal:true,note}` → emergency with roll snapshot and linked incident |
| GET `/api/emergencies/:id/roll` | Snapshot, other shafts and live entries; full phone numbers for supervisors/administrators |
| POST `/api/emergencies/:id/alert` | Messages to buddies and next of kin (current messaging mode) + mine-wide muster; idempotent |
| POST `/api/emergencies/roll/:entryId` | `{expectedRevision,status:"accounted-for"\|"injured"\|"confirmed-missing",note}` |
| POST `/api/emergencies/:id/close` | `{reason}` |
| GET `/api/workspace/incidents/:id/pdf` | Incident report PDF (supervisor/administrator) |
| GET `/api/workspace/export?format=csv&kind=check-in\|case\|message\|muster\|person` | CSV records |

## Phase 6 additions: concerns, forecast, pre-entry checks

| Method and path | Body / result |
| --- | --- |
| POST `/api/workspace/concerns/reassess` | New assessment under `development-controls-2` |
| POST `/api/workspace/concerns/advisory` | `{concernId,shaftIds,text,hours,confirm:true}` → active do-not-enter advisory; supervisor or administrator; messages follow the messaging mode |
| POST `/api/workspace/concerns/advisory/:id/withdraw` | `{reason}` |
| POST `/api/workspace/pre-entry` | `{shaftId,answers:[{key,text,answer:"yes"\|"no"}]}` → pre-entry check recorded as evidence |
| POST `/api/workspace/forecast/refresh` | Fetch a forecast now (supervisor/administrator); `{outcome,detail}` |
| POST `/api/workspace/sensor-readings` | `{source,sensorId,zoneId,quantity,value,unit,readAt,note}`; administrator only; evidence only |
| POST `/api/workspace/messaging/config` | Now also accepts `weather:{latitude,longitude,heavyRainMmPerHour,heavyRainMm24h}\|null` and `preEntry:{questions:[{key,text}]}`; omitted fields keep their saved values |

Assessments created from now on record `policyVersion: "development-controls-2"`; older assessments keep `development-controls-1`. Each concern lists the `rules` that fired, `peopleAtRisk`, and `evidence` records (forecast, pre-entry checks, subsidence marks). A concern with `priority: "advisory"` (heavy rain alone) never opens a response by itself.

## Phase 7 additions: cage and hoist evacuation

| Method and path | Body / result |
| --- | --- |
| POST `/api/workspace/cage/preflight` | Cage scenario → `{ok,problems,warnings,people,revision}` |
| POST `/api/workspace/cage/runs` | `{name,shaftExitId,source:"declared"\|"escape-run"\|"manual",escapeRunId,manual:[{level,count,arriveMinutes}],assemblyMinutes,outages:[{fromMinutes,toMinutes\|null}],unloadSeconds,horizonMinutes,cageCount}` → run (202-style: `status` queued/running/worker-unavailable); supervisor or administrator |
| GET `/api/workspace/cage/runs/:id` | Polls the worker and stores the result (`totals`, `lastSurfaceSeconds` or null = not reached, `queueSeries`, `cycles`, `people`, `effect` vs. a no-failure baseline, `assumptions`) |

Cage and hoist values come from the published mine model (`exits[].hoist`, `ladderClimbSeconds`). `cageCount` is an integer from 1 to 4 and defaults to 1. Cages share queues and use the same hoist values. Results include `cageCount` and a cage number on each new trip. Worker job kind `cage` (engine `cage-simpy-1.0.0`).

## Phase 8 additions: assistant and grounded explanations

| Method and path | Body / result |
| --- | --- |
| POST `/api/workspace/ai-policy` | `{allowNames:boolean}` → saved workspace policy (administrator only, off by default) |
| POST `/api/workspace/assistant/chat` | `{message,allowRuns}` → `{text,steps,drafts,runsAllowed}`. 503 `ASSISTANT_UNAVAILABLE` when no AI provider is configured. `allowRuns:true` needs a supervisor or administrator and applies to this request only |
| POST `/api/workspace/assistant/explain` | `{runIds:[1–2],question?,mode:"deterministic"\|"ai"}` → `{paragraphs:[{text,citations:[{runId,metricId}]}],assumptions,unavailable,limitation}`. `deterministic` needs no AI. `ai` is rejected (502 `UNGROUNDED_EXPLANATION`) unless every citation names a real run and metric and each number matches a cited value or the difference between cited values of the same metric |

Assistant tools (server-side, act as the signed-in user): `list_declared_underground`, `inspect_mine_model`, `identify_missing_inputs`, `create_scenario_draft`, `validate_scenario`, `submit_run`, `get_run_results`, `compare_runs`, `draft_incident_report`. There is no tool to send a message, declare an emergency, change a status or accept evidence. `create_scenario_draft` stores a `scenario-draft` record that opens in the builder (`#scenarios?draft=<id>`) and runs nothing; endurance values stay "not entered". Metric ids look like `escape.people.cut-off`, `escape.time.t100`, `flooding.first-danger`, `cage.time.last-surface`.

AI data policy (`lib/server/privacy.ts`): phone numbers and miners' message bodies are never sent to a provider; names reach the tools only when the workspace has an `ai-policy` record with `allowNames: true`. Free text from the user passes the existing masking of phone numbers, e-mail addresses and worker names.

A report's review dialog has **Run scenario from this report**: it opens the builder with the report's zone and equipment and records the report as the source of the run.

## Phase 9 additions: surveyor features

| Method and path | Body / result |
| --- | --- |
| POST `/api/workspace/mine-model/import` | `{filename,text}` ASCII DXF up to 4 MB → `model-import` (worker job `dxf-inspect`: layers, entity counts per layer, what is not read, declared unit) |
| GET `/api/workspace/mine-model/imports/:id` | Polls the worker and stores the result |
| POST `/api/workspace/mine-model/imports/:id/build` | `{layers,unit,snapMetres,nearMissMetres,elevation:{mode:"dxf"\|"constant"\|"unknown",constant},acceptNearMiss:[ids]}` → proposal (junctions, tunnels, near misses, isolated parts, warnings). The unit has no default. Nothing is joined beyond the snap distance unless its near-miss id is accepted |
| POST `/api/workspace/mine-model/imports/:id/accept` | `{unitsConfirmed:true,elevationsConfirmed:true}` → **draft** revision (`meta.source:"dxf"`, `survey-plan` provenance; widths, exits, zones, sumps not in the drawing stay not entered). Never publishes |
| POST `/api/workspace/base-maps` | `{name,filename,b64,reproject}` GeoTIFF up to 3 MB → `base-map` (worker job `basemap`: bounds, CRS, pixel size, a reduced PNG). Opt in with `reproject:true` to resample a referenced geographic, non-metre or rotated raster to the UTM zone of its centre. A missing CRS or a polar location outside the UTM range blocks reprojection |
| GET `/api/workspace/base-maps/:id` | Polls the worker |
| POST `/api/workspace/base-maps/:id/align` | `{planOriginEasting,planOriginNorthing,rotationDegrees,confirmMetres:true}`: origin in map metres and counter-clockwise rotation from map east (−180° to 180°, default 0°). Warns when plan junctions fall outside the map |
| POST `/api/workspace/base-maps/:id/active` | `{active}` (one map is shown at a time) |
| POST `/api/workspace/subsidence-marks` | `{x,y,description,observedAt,photo?:{filename,contentType,b64}}`: plan position in metres; placed near a zone when within 100 m (development default) of one of its tunnels, which raises a concern for review |
| POST `/api/workspace/subsidence-marks/:id/retract` | `{reason}` |
| GET `/api/workspace/files/:id` | Stored images (PNG/JPEG/WebP only, `nosniff`, sandboxed CSP) |

Worker env `FORESIGHT_WORKER_BODY_LIMIT` (default 8 MB). Hosted uploads are capped below Vercel's 4.5 MB request limit. The original GeoTIFF is not kept; the reduced picture and its metadata are.

## Phase 10 additions: ventilation, gas and re-entry

| Method and path | Body / result |
| --- | --- |
| POST `/api/workspace/ventilation/preflight` | Scenario → `{ok,problems,warnings,revision}` |
| POST `/api/workspace/ventilation/runs` | `{name,fanFailures:[fanId],fanDutyOverrides:[{fanId,dutyM3s}],doorChanges:[{doorId,open}],blockedTunnels:[id],naturalVentilation:[{tunnelId,pressurePa}],gas:{releaseTunnelId,releaseM3s,limitFraction}\|null,reentry:{tunnelIds,feedTunnelId,startFraction}\|null,tolerance,maxIterations}` → run (supervisor or administrator). Entered natural pressure is common to both states on eligible open airways. Fan, door or blockage changes produce a second state for comparison |
| GET `/api/workspace/ventilation/runs/:id` | Polls the worker. Result: per-airway flow (signed, from→to positive), speed where the size is entered, pressure drop or fan operating point, `sections` (solved / no-driver / infeasible / isolated), tolerance, iterations, residuals, `comparison`, `gas`, `reentry`, `verification`, `assumptions` |

Worker job kind `ventilation` (engine `ventilation-hardycross-1.0.0`). Inputs come from the published mine model: tunnel `resistance` (N s²/m⁸), fan `fixedDutyM3s` or `curve:[{q,p}]` (flow in m³/s, pressure rise in Pa), door `resistance` (added when closed), tunnel width/height/profile for speed and volume. Missing values block the run and are listed.

A fan duty override replaces the curve with fixed flow. Signed natural pressure follows the drawn tunnel direction and only applies to open airways without a fixed-flow constraint. Results report applied `naturalPressurePa` and flag curve operating points outside the entered range or in reverse flow.

## Personnel telemetry bench API

Supervisor operations: `POST /api/workspace/personnel/devices` provisions a receiver (`code, source, zoneId`) or wearable (`code, source, personId`) with a `kind` discriminator. `POST /api/workspace/personnel/alerts/:id/acknowledge` records the actor/time without closing the SOS. An opt-in fictional workspace can post synthetic packets to `/api/workspace/personnel/demo`. Physical packets use a separate mine-scoped bearer endpoint. See [the bench guide](PERSONNEL_BENCH.md) for the schemas and replay behavior.

## EPANET discharge study

The Escape run request accepts optional `water.epanetHeadLossM` (1–100 m at 10 L/s). It enables the fictional EPANET model for the backup pump. A separate backup pump and a start time are required. With the field omitted, the run uses configured effective pump capacity.

`POST /api/workspace/escape/runs/:id/compare-discharge` accepts `{headLossM}` for a completed EPANET run. The new run links back to the original through `hydraulicComparisonOf` and reuses its saved mine revision, roster, timing, and movement assumptions. Select both completed runs in the Escape comparison table to see their pump discharge and modeled outcomes. The result records the EPANET version, the assumed pump curve and heads, and the discharge passed to the sump engine at backup start.

The training study is accessible from Water laboratory via **Open EPANET discharge studies in Escape**. The fictional network uses fixed suction and outlet heads. It demonstrates the effect of an assumed discharge restriction and does not model site hydraulics or recalculate discharge as the water level changes. The worker needs Node and the pinned `epanet-js` npm dependency. A failed or unavailable hydraulic solve fails the scenario visibly.
