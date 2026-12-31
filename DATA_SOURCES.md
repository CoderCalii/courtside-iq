# Provider review
2026-12-26 Windows probes. ESPN site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=20240414 returned 15 games. summary?event=401585814 returned boxes. Single-day only (range HTTP 400). 20250415 and 20260415 expose play-in type 5. 20261027 returned finals. Undocumented, no key observed, no verified quota, completeness guarantee or freshness SLA. Local throttle one request per second, three transient attempts with backoff. Stop on access restrictions. Verify terms and retention rights before deployment or redistribution.
NBA CDN scheduleLeagueV2 and liveData boxscore 0022300061 returned 403. stats.nba.com scoreboardv2 timed out. https://github.com/swar/nba_api supplies offline team metadata only here. Basketball Reference 2024 schedule HTML responded 200, no automated ingestion. https://official.nba.com/nba-injury-report-2025-26-season/ and https://www.pbpstats.com/ are research candidates only, no verified ingestion contract or quota. No odds provider.

## Evidence and interpretation
- [ESPN scoreboard sample](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=20240414) gives Boston regulation periods 34, 35, 38, 25 and Washington 30, 29, 30, 33.
- [ESPN summary](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=401585814) agrees on Boston 132, Washington 122. The locally captured summary contained 24 player records and 447 plays. The checks compared player points, team shooting totals, player minute ranges and rounded team minutes with game duration. Both endpoints are from ESPN and can share errors.
- [Team metadata library](https://github.com/swar/nba_api) supplies NBA IDs. ESPN IDs were compared using abbreviations on the 15-game date above.
- [Basketball Reference schedule](https://www.basketball-reference.com/leagues/NBA_2024_games.html) was probed for availability only.

ESPN scoreboard statuses and per-period scores are checked before a final becomes queryable. Summary totals must match the accepted final. Missing and malformed records can reduce coverage. Transport and 5xx errors are retried. A 401, 403 or 429 halts a batch. The request interval is per worker. Provider terms, actual quotas and allowed uses need review for each deployment.
ESPN site endpoints injuries and teams/{espn_id}/roster returned 200. All 30 roster requests succeeded during initial activation. Injury feed can omit teams. Missing entries do not imply health. Live scoreboard snapshots store provider period, clock, running scores, lines and available statistics. Preview uses summary before tipoff and publishes starter IDs only for complete groups of five.

## Team logos

The 30 bundled team SVGs in backend/static/logos use NBA team IDs and the NBA dark-background assets at https://cdn.nba.com/logos/nba/{team_id}/global/D/logo.svg. Local images require no third-party browser requests. The teams and league retain their marks. Public distribution permissions have not been verified.

## Player photos

The local dashboard reads exact ESPN NBA headshot URLs from the latest saved roster per team. Only links with the matching ESPN player ID are displayed. Older receipts are checked against their stored SHA-256 before lookup. Browser image requests are lazy, omit the referrer and require internet access. Initials cover unavailable images. No image archive is created. The Docker gateway currently allows only local images and data URLs. Review ESPN and Disney terms and image permissions before enabling third-party images in public deployments.

## League rankings and Matchup DNA

The team-ratings endpoint reads stored ESPN box scores. It estimates possessions by averaging the two teams' FGA + 0.44 × FTA − OREB + turnovers. Pace scales the total to 48 minutes using game duration including recorded overtime. Ratings pool points per 100 estimated possessions. These are desk estimates and can differ from NBA.com. The full stage and recent windows use each team's latest available finals independently of the selected slate date. Missing values receive no rank.

No NBA Stats feed was added. The [NBA terms](https://www.nba.com/termsofuse) require prior consent for use with a comprehensive regularly updated statistics database. Review permission and verify samples before enabling any new source.
