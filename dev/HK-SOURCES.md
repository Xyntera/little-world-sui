# HK-SOURCES — sourced-landmark ledger

Ledger of real-world landmark coordinates used by city extras in `public/cities.js`.
Started 2026-12-03. Older updates (Updates 113-147 era) cite this path in code
comments; their probe evidence is recorded inline at those comments, including the
Moskva river ODbL attribution obligation and public-rollout hold (cities.js,
moscow cfg comment, Update 113).

## 2026-12-03

All coordinates below fetched live from the Wikipedia API
(`en.wikipedia.org/w/api.php?action=query&prop=coordinates`) on 2026-12-03 unless
noted. Game transform per city: X = (lon - cfg.lon) * cfg.kx, Z = -26 - (lat - cfg.lat) * 6672.
"Pin" = verified accepted build site; distance from the true bearing is recorded
where the transform site was blocked.

### Mumbai (commit 363b35b)
- CSMVS-inspired museum dome — 18.926667, 72.832222 (en.wikipedia article geo-dec tag). Pin per cities.js extrasMumbai.
- Rajabai-inspired clock tower — 18.92964, 72.82999 (Wikidata Q7285587).

### Los Angeles (commit 5d83f23)
- Dolby Theatre-inspired — 34.102778, -118.340278.
- Roosevelt Hotel-inspired — 34.10111, -118.34167 (article geo-dec). Pin needed search radius 30.
- Capitol Records tower-inspired — 34.103085, -118.326189.
- Hollywood Bowl bandshell-inspired — 34.112778, -118.338889. Pin needed search radius 30.
- Anchor for the transform: TCL Chinese Theatre geo-dec 34.10194, -118.340972.

### Toronto (commit 0f2dde2)
- City Hall-inspired twin towers — 43.65333333, -79.38388889. Transform sits in the dense core; pinned at (42.29, -90.38), 28u from true bearing, footprint slimmed to 6x3 after the rad-30 search failed.
- Hockey Hall of Fame-inspired hall — 43.6469, -79.3772. Pinned at (53.83, -49.96), 8.2u.
- Flatiron-inspired wedge (Gooderham Building) — 43.648366, -79.374284. Pinned at (50.79, -64.74), 10.5u.

### Moscow (commit f572de8)
- Historical Museum-inspired red facade — 55.755, 37.6181. Pinned at (-19.05, -35.68), 7.1u.
- Bolshoi-inspired columned theatre — 55.76027778, 37.61861111. Pinned at (-29.64, -59.39), 22.6u after rad-20 failed in the dense core.

Verification pattern for all of the above: accepted sites checked against the full
pickup-slot list from public/spots.json, colliders, roads and water; placements are
post-pass extras with no RNG draws; builds verified in-scene by mesh positions
(headless screenshots do not reliably frame them).
