# My Tank 52 multiplayer checks

## Results from local simulation

Run `node scripts/match-benchmark.js` in the candidate and with the same script copied into v51 (210af47). Five runs of each build alternated which build ran first. Each sample includes inputs, one 50 ms simulation interval, snapshot generation and an event-loop turn. The script discards 20 warm-up samples and measures 160 intervals per run. Times below are the median of the five 95th-percentile times. Traffic is outgoing JSON bytes divided by players and eight simulated seconds, excluding transport overhead. The last row uses Team Battle. Other rows use Campaign.

| Players | v51 ms | v52 ms | v51 bytes/s per player | v52 bytes/s per player |
| --- | ---: | ---: | ---: | ---: |
| 2 | 0.959 | 0.777 | 7907 | 6630 |
| 3 | 1.415 | 1.262 | 11259 | 8420 |
| 4 | 1.705 | 1.234 | 13359 | 9561 |
| 8 | 5.150 | 3.952 | 26124 | 15930 |
| 16 | 6.357 | 5.589 | 12436 | 12349 |

The final runs had zero intervals over 50 ms. Earlier iterations showed timing variation, including slower 16-player runs. These short, in-memory trials measure server work only. They exclude hosted Redis, network delay, browser rendering, mobile devices and long matches. Run npm test for separate loopback WebSocket, reconnect, pause, co-host, sight, shot and touch tests.

## Campaign recovery

Rejoin restores the current seat. Create online lobby in the same campaign slot offers the host a mission restart after progress has been recorded. New rosters keep mission, current checkpoint round, flag and intel counts. Armor, scores, previous checkpoint history and bonus encounters start fresh. The private key stays in the host browser. Redis progress records expire 90 days after the last changed save. Old solo saves remain separate. Prior versions did not write these records.

## Render rollout

The blueprint starts a free, isolated test service. Memory mode loses rooms and saves on restart. For persistent service configure REDIS_URL via the service secret settings, remove TANK_TEST_MEMORY, and set VERCEL_ENV and GAME_ROOM_NAMESPACE to the intended Redis scope. Keep test rooms isolated from live rooms. Confirm /healthz reports persistent true and test recovery after restart before routing public traffic.

Set TANK_WS_URL to the verified secure WebSocket URL ending in /api/ws on a Vercel preview first. Check host, guest, co-host pause, rejoin, switching apps and new-lobby progress. Tap the latency indicator to see received text rate, resyncs and reconnects. Compare desktop and phone frame rate, update gaps and ping on the same networks and missions. Only promote the endpoint after a successful comparison. Clear TANK_WS_URL and rebuild to restore same-origin routing. Existing tabs retain their original endpoint until refreshed.
