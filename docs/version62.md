# Version 62 — profile and battlefield update

Built from production Version 61 (0c580557e8cb772204df6756708d38c523777308).
The global **Your tank** profile in browser storage now supplies the active design on each new or restored campaign. Saved progress, armor, checkpoints and round state are retained separately. Older campaign saves still load. Team Battle intentionally continues applying the captain's team colors for team identification. The yak and Highland cow are new emoji-style drawn badges, not substitutes for existing emblems.

Team Battle now offers original elimination plus four objective modes on three original extended single-floor maps:
- Iron Junction (40 × 24), Dust Citadel (38 × 24), Harbor Breakwater (40 × 22). Camera follows the controlled tank at the scale of roughly a 22 × 13 board; map cover and seats are rotationally balanced.
- Deathmatch: 20 eliminations or 6 minutes; respawn after 4 seconds at an open distributed spawn selected for separation from opposing tanks.
- Front Lines: same scoring and clock, but base respawns with 3 seconds of protection; initial spawn also protected.
- Capture the Flag: 3 captures or 8 minutes, base respawns after 4 seconds. Touch the opposing flag and return it to your base while your team's flag is home. Touch a dropped friendly flag to return it; unattended flags return after 20 seconds.
- Search & Destroy: attackers and defenders alternate by round. No respawns. Attackers stop inside either marked game site to plant the game objective, defenders stop inside the active site to defuse. Each interaction takes 3 seconds. A planted objective ends the game round after 35 seconds unless defused; unplanted round lasts 150 seconds. Eliminations may also resolve a round, except attackers can still win after being eliminated if the objective is active.

The shared engine, not each individual browser, controls match scores, timers, respawns, and objectives. Original elimination and custom arenas are unchanged. Testing includes map geometry, 16 spawn seats, all mode outcomes, and campaign save separation. Live multi-device latency and visual behavior still require testing on a preview with the actual game backend.
