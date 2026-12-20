# Multiplayer capacity and release plan

## Legacy HTTP beta (through v46.1)

Vercel serves static files and short authoritative HTTP functions. Redis room records are keyed by game/environment/room, compressed and updated with revision-checked Lua CAS; concurrent requests may retry. A lobby expires after 30 minutes of inactivity. Random join codes and private reconnect tokens are used; the server validates host-only actions, input bounds, and room membership.

The local regression test uses 16 independent lobbies × 4 players = 64 virtual players, 30 polling batches (1,920 active polls), four service instances sharing an in-process CAS storage double. This is a correctness/concurrency test, not an internet load benchmark, Redis provider benchmark, or production capacity promise.

During active play, clients target 180 ms between polls: P players generate approximately P / 0.18 requests/s. At 64 players, that is about 356 req/s or 1,280,000 req/hour. Each poll normally reads and conditionally writes Redis, so the baseline is ~2,560,000 storage commands/hour, before conflicts, retries and other requests. Real workloads vary with latency, idle/intermission time, and provider billing rules. Do not run a large public load test or purchase capacity without owner approval.

## Historical scaling path through v47

1. Initial friend testing: use the Vercel/Redis path, restrict lobby access to codes, check usage and error dashboards. Simulate a few small rooms in production only after the database is connected.
2. Measure actual latency, conflict retries, payload sizes, simulation time, reconnect behavior and usage at 2, 8, 32 and 64 players across rooms. Increase only after each stage passes. Target p95 lobby request time below the polling interval where possible; inspect game speed, not just HTTP success.
3. For sustained use, move real-time simulation to long-lived authoritative Node workers, using SSE today or WebSockets in a later transport adapter. Vercel remains the frontend. The included Docker/SSE runtime is a migration starting point, not a multi-worker orchestrator. A Redis room directory must assign each room to one worker, and a gateway must route reconnects to that owner. Use periodic durable snapshots to recover after worker crashes; do not round-robin active rooms. Scale horizontally by number of rooms, CPU and network utilization. The worker runs the simulation at fixed tick rate instead of requiring every player poll to advance the game.
4. Add permanent player accounts and campaign/statistics storage (e.g. managed PostgreSQL) when the design is approved. Separate transient room records from permanent saves. This has not been implemented. Larger single matches also need map spawn, UI, CPU, and gameplay balancing work; eight was the original lobby cap, not a claim about hundreds in one game.
5. Production monitoring: error rates, p95/p99 latency, storage commands and conflict count, active rooms/players, network bandwidth, memory, tick delays and reconnect rate. Define usage/billing alerts and a cost ceiling before enabling public matchmaking.

## Release gates

- npm test and npm run build pass.
- Original music hashes verified and engine/session unchanged by source separation.
- Preview deployment has private database namespace; healthy API endpoint.
- Manual desktop and mobile browser test, two distinct profiles join/ready/play/reconnect.
- Live load test on owner-approved budget; no cross-room information leakage or persistent failures.
- Promote tested release; retain previous deployment for rollback.
- Keep all credentials out of source code and browser JS.

## December 2026 transport revision (historical)

Vercel now documents native WebSocket support on Fluid compute (https://vercel.com/docs/functions/websockets). The next transport should use a continuously ticking authoritative room owner with direct WebSocket input and recipient-filtered snapshots at 20–30 Hz, rather than loading, simulating and CAS-writing the entire room for every player poll. Redis should coordinate room ownership, cross-instance messages and periodic recovery snapshots, not sit in the per-frame critical path. Instance affinity is not guaranteed; reconnect and owner lease/fencing tests are required before production rollout. Check current Hobby compute, memory, transfer and Redis quotas before enabling this architecture. No new paid infrastructure is authorized.

The v46.1 hotfix removes network round-trip dependence for cursor drawing and provides a bounded cosmetic movement preview. It does not implement WebSocket transport and cannot eliminate authoritative network lag.


## Version 47: actual WebSocket runtime

- Each owner holds a six-second fenced lease, renewed with a compressed recovery snapshot approximately every 1.5 seconds. Only the active owner ticks the game; browser inputs never trigger an independent simulation.
- 60 Hz simulation, up to 20 Hz state delivery during play, less frequent lobby/intermission deliveries. Deltas omit unchanged view fields, and a full snapshot is sent at least every 20 playing snapshots. Sequence gaps request a full baseline.
- If players land on one function instance, no per-frame Redis operation is required. If they land on separate instances, inputs and recipient-filtered state are routed via Redis pub/sub. The existing Redis free-tier command and bandwidth budgets still matter: a remote peer can consume tens of commands per second during active play. That may exhaust the free budget in a few hours of cross-instance gameplay; monitor it before inviting many players. No paid upgrade or hosted capacity guarantee is included.
- Reconnects use the existing player token. A lost owner is replaced only after the lease expires; the successor loads the latest saved room state. A crash can lose changes since that snapshot. The 300-second function duration is handled by client reconnect.
- The previous HTTP polling endpoint is retained for legacy compatibility tests; the game page uses WebSockets.
- Local tests cover actual WebSocket handshake, two independently connected clients, cross-instance relay with a shared in-memory bus, authorization, pause, fencing and motion prediction. These verify correctness, not hosted latency or load capacity.

## Version 48 single-room capacity

Team Battle and Free-for-All accept 2–16 slots. Campaign and Classic have a hard limit of 8. The standard competitive board expands only when the roster, including AI, exceeds eight. The extra slots never change campaign maps. Room ownership is still assigned to one authoritative simulation, with relays when needed.

Version 48 browsers opt into per-recipient row patches. Reused indices and edits refer to the recipient's previous visible list. Missing rows disappear, new rows carry complete data, and a missing base requests a fresh snapshot for that client. Periodic full frames refresh the baseline every five seconds. Older clients keep the original format. Relays batch outbound updates for clients on the same instance. Input, Redis persistence, protocol overhead and retransmission costs still count toward usage.

Run `node --test tests/multiplayer48.test.js` to simulate one room across four in-process hubs. The payload comparison uses one recipient in a full-visibility 16-player Team Battle, 120 snapshots at 20 Hz, the same movement and shooting for both encodings, and UTF-8 JSON byte lengths. It compares the v47 frame format and refresh cadence with v48 on the same board. The comparison excludes WebSocket framing, Redis, TLS, network latency, and rendering. The original release did not allow 16 players to join.

Vercel previews run the full suite with isolated in-memory test storage. To check hosted sockets, open `/generated/room-smoke.html` on an authenticated preview and start a single short test. It creates an isolated lobby through the regular browser transport. This diagnostic is excluded from production. A passing check exercises a short session from one device and does not guarantee sustained capacity across networks.
