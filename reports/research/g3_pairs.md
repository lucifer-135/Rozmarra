# Exploratory G3 pair count on ShanghaiT2DM open data

These counts come from the ShanghaiT2DM open dataset. Because the team has already analysed that dataset, this count is exploratory.

## How doses and carbohydrates are recorded

In `events.parquet`, subcutaneous insulin (`event_type` `insulin`, `route` `subcutaneous`) and oral medicines (`event_type` `medicine`, `route` `oral`) record individual administrations with their dose and time, without a field indicating whether a day-to-day difference is a scheduled prescription change or a missed, extra or unlogged dose. A scheduled dose change therefore cannot be identified directly, so the counts below reflect pairs of complete held-out days with a change in the recorded daily total dose. Meal carbohydrates in ShanghaiT2DM are estimated from meal text, and days with missing meal carbohydrate entries or no logged meals are excluded from matching.

Across 66 usable ShanghaiT2DM people and 213 complete held-out days (134 with complete estimated carbohydrates), pairs require daily carbohydrates within 15 g.

| Stratum | Candidate pairs | People with a pair | Minimum required | Meets minimum |
|---|---|---|---|---|
| Insulin | 6 | 5 | 40 | No |
| Sulfonylurea | 3 | 1 | 40 | No |
