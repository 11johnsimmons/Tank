# My Tank — v49 online beta

The existing tabletop tank game, not a remake. The browser UI, campaign/classic maps, AI and session rules are retained from the v45.1 build (based on v44.2). The browser and Node server now share the canonical engine and map source files. Original music tracks are individual binary assets; the build checks their SHA-256 hashes.

## Update 49

Pressure plates respond to tank contact on the same step. The eight-second gate timer on Open Sesame still runs from release. The shared engine searches nearby obstacles and reuses routes during a single AI decision. A bomb and a shot can both register in one step. Normal collision rules still apply.

Online clients interpolate movement while using the newest terrain and mine state. A short visual preview of your own missile stops at visible obstacles. The server determines bank shots, damage and ammunition. A stale stream requests a fresh board and reconnects if it cannot recover.

Run `node --test tests/gameplay49.test.js` for the focused checks, including two simulated clients, a missing update, global pause and a level 11 bomb fuse.

## Update 48

Team Battle and Free-for-All support up to 16 slots in one private lobby. Campaign and Classic stay at 8. Choose the mode and lobby capacity before hosting. A match with 9–16 competitive tanks uses a larger, symmetric board with separate spawns. Human players take priority over optional AI as the lobby fills.

The browser requests compact changes for moving entities. Full snapshots recover gaps and refresh periodically. See [the capacity notes](docs/scaling.md) for tests, measurements and limitations.

## Update 47

Online gameplay now uses a persistent WebSocket at `/api/ws`. An authoritative room owner advances the existing shared engine at 60 fixed simulation steps/s independently of network requests. A room owner sends recipient-filtered state at up to 20 Hz (delta updates with periodic full baselines); the browser locally predicts movement and reconciles to server positions, while other tanks and missiles are interpolated from server snapshots. Only the host can pause/resume, including during intermission.

Redis TCP coordinates instance routing, fenced leases and periodic recovery snapshots. Same-instance inputs and frames do not require a Redis round trip. Cross-instance messages use Redis pub/sub, and reconnects may recover from the latest saved snapshot (up to a few seconds of rollback after owner loss). The browser reconnects automatically after the Vercel function lifetime closes its socket. The former HTTP polling API is retained for legacy tests, not used by the v47 browser.

## Update 46.1

Local pointer crosshair and instant cosmetic turret aiming; server computes precise aim from the clicked point. Short clicks are queued once rather than lost between input samples. Bounded local motion preview; no client-side collision, damage or visibility authority. Global pause also covers intermission and freezes the board and gameplay controls. HTTP polling is still the transport; a fixed-tick WebSocket worker is the next architecture milestone.

## Update 46

Host-only online pause with shared freeze and three-second resume countdown; host migration on departure or timeout. Rendering interpolates only present visible entities between authoritative snapshots, snaps on floor transitions and ricochets, and never predicts damage. Round-trip latency is shown in the HUD. Refreshing a tab retains its room reconnect token; a separate tab joins independently.

## Development

- `npm test` — game, lobby, authorization, HTTP, and concurrent-room tests.
- `npm run build` — assemble shared browser JavaScript and map assets.
- `npm run dev` — local-only Vercel API simulator at http://127.0.0.1:3000. Uses in-process room storage unless Redis variables are supplied. This is never the production fallback.
- `npm run start:dedicated` — the original lower-latency SSE/HTTP Node runtime (LAN or dedicated TLS-proxied host). Dockerfile included. This remains an in-memory single-process server; don't put arbitrary replicas behind a load balancer without room affinity and shared session recovery.
- `npm run new-game -- new-game /absolute/new/project/path` — generate an independent Vercel-compatible multiplayer starter with private rooms, authenticated actions, Ready/Start, reconnection, storage isolation, a sample game, and tests.

## Deployment

1. Push this complete project root to the GitHub repository. Make `main` the production branch and use feature branches for previews.
2. Import the GitHub repository on Vercel. Build command: `npm run build`; output directory: `public`; Node.js 22. Configuration is included.
3. Attach Upstash for Redis using Vercel's [Marketplace integration](https://vercel.com/marketplace/upstash/upstash-kv). Select a free plan only if suitable; inspect quotas and approve any costs before upgrading. Inject the Redis REST URL/token for legacy API health and the server-only `REDIS_URL` (or `KV_URL`) for WebSocket room coordination.
4. Redeploy with the new variables. Check `/api/room` for `{"ok":true}` and open a real WebSocket to `/api/ws`. Verify the production URL in two separate browser profiles: host, join with code, Ready, Start, move, shoot, reconnect.
5. Share the stable production URL and lobby code. Never share a Redis token or Vercel credential.

The offline solo mode can operate in the browser without the multiplayer database after assets have loaded. The online API deliberately reports a setup error if Redis is missing. Preview keys are isolated from production; use a separate preview database if practical.

## Architecture

| Directory | Purpose |
| --- | --- |
| `lib/engine.js`, `lib/session.js` | Original shared game engine and campaign |
| `lib/campaign.json`, `lib/classic.json` | Canonical levels |
| `public/` | Browser UI, artwork, music and client transport |
| `api/ws.js`, `lib/realtime.js`, `lib/realtime-bus.js` | Fixed-tick room owner, WebSocket transport, distributed Redis coordination |
| `api/room.js`, `lib/rooms.js`, `lib/store.js` | Legacy HTTP room service and shared authoritative room rules |
| `runtime/` | Original Node SSE server and transport, adapted to the shared source |
| `starter/`, `scripts/new-game.js` | Independent future game starter |
| `tests/` | Automated regression and multi-room checks |
| `docs/scaling.md` | Capacity model and deployment acceptance criteria |

Room capacity includes AI slots. Each lobby uses its own room key. Online supports Campaign, Classic, Team Battle and FFA; Survival, Custom, collaborative Intelligence Reports, advanced orders and permanent multiplayer campaign saves are not fully implemented online. Solo/local behavior has additional features. Do not claim hosted capacity before the live tests.

Original v44.2 standalone HTML and v45.0/v45.1 archives are retained separately as historical backups. The current source is intended to be the single GitHub source of truth. No paid service is created by this source alone.
