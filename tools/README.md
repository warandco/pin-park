# Pin Park data tools

These scripts generate the game's data for playpinpark.com.

- `places.json`: every place as `[name, type, states, lat, lon, fact, group, tier]`. Tier is difficulty by how well-known the place is, not its category: 1 easy, 2 tricky, 3 hard. Harder tiers score more forgivingly (see `TIERS` in `parkpin.js`); every day from #2 on is 3 easy, 1 tricky, 1 hard, ordered easiest first, with at least one park, trail or monument among the easy places. Keep at least ~90 easy and ~35 hard places (easy places can repeat after 25 days, the others after 30). Facts were checked against park agency sources on Dec 7, 2026.
- `clues.json`: the hint for each place, a short description of the area that never names the state.
- `retired.json`: places kept for old puzzles but never scheduled again.
- `validate.mjs`: checks coordinates fall inside the listed state, flags duplicates and missing fields.
- `build.mjs`: writes `out/data.js` (places + a 730-day schedule: 5 per day, no shared group, at least 150 miles apart, no repeats within 30 days (20 for Easy), at most one state park a day) and `out/map.js` (simplified state outlines). Days already published, through tomorrow, are kept as they were.

## What belongs in the game

The rule (also on the About page and the Rivian Resource hub): every place is worth a road trip, and you'd go there for the place itself. In: national and state parks, natural wonders, trails, and monuments or historic sites run by the National Park Service or a state park. Out: city attractions (towers, piers, markets, districts), roadside art, museums, private estates, brands, theme parks, malls, stadiums and company tours. To remove a place that has already appeared in a puzzle, add it to `retired.json` instead of deleting it. Every state plus D.C. should have at least one place.

To take a place out: if it has never appeared in a published puzzle, delete it from `places.json`, `clues.json`, `photos.json` and `/photos/`. If it has appeared, add its name to `retired.json` instead: it stays in the data for old puzzles and replays but is never scheduled again and never shows up in practice.

## Add places or rebuild

Give every new place a tier.

```
cd tools && npm install && node validate.mjs && node build.mjs && cp out/data.js out/map.js ../
```

Puzzle #1 is Dec 7, 2026 (`LAUNCH` in `parkpin.js`). Never change it, or every player's puzzle numbers shift.
