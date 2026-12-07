# Park Pin data tools

These scripts generate the game's data for playparkpin.com.

- `places.json`: every place as `[name, type, states, lat, lon, fact, group, tier]`. Tier is difficulty by how well-known the place is, not its category: 1 easy, 2 tricky, 3 hard. Harder tiers score more forgivingly (see `TIERS` in `parkpin.js`); each day gets at most 2 easy and 2 hard. Facts were checked against park agency sources on Dec 7, 2026.
- `validate.mjs`: checks coordinates fall inside the listed state, flags duplicates and missing fields.
- `build.mjs`: writes `out/data.js` (places + a 730-day schedule: 5 per day, no shared group, at least 150 miles apart, no repeats within 30 days) and `out/map.js` (simplified state outlines). Days already published, through tomorrow, are kept as they were.

## Add places or rebuild

Give every new place a tier.

```
cd tools && npm install && node validate.mjs && node build.mjs && cp out/data.js out/map.js ../
```

Puzzle #1 is Dec 7, 2026 (`LAUNCH` in `parkpin.js`). Never change it, or every player's puzzle numbers shift.
