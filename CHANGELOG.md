# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Added

- Show VEAF dynamic campaigns (VEAF Mission Creation Tools) next to Foothold missions: their `persistent.state` with a `sitac` block is listed as `<server>@<campaign>`, and the map draws zone kinds, waypoints, garrison counts, captures in progress, buildings, sleeping zones, assault convoys, credits and resource stock ([docs/veaf-campaign-format.md](docs/veaf-campaign-format.md))
- VEAF dynamic campaigns show what Foothold missions show: connected players, the ranking and success pages, ejected pilots and the missions list (the campaign's task board, each task drawn on its zone), read from the `players`, `playerStats`, `ejectedPilots` and `missions` lists the campaign writes by Foothold's field names
- VEAF dynamic campaigns draw their AWACS and tankers where they fly now, with their frequency and TACAN (`support`)
- VEAF dynamic campaigns draw their territory borders like the DCS F10 map: each zone's cell tinted by owner (blue, red, neutral) under the zones, and the front line between cells of different owners on top, both listed in the layer control so they can be hidden (`territory` and `front`; a state file without them still loads)
- French translation of every page, map label, tooltip and modal, with a FR / EN language selector (a globe at the top right); the choice is kept in a cookie, else the browser's language decides

### Fixed

- Read player stats saved by recent Foothold versions (`playerStatsIdentityVersion = 1`, keyed by player identifier): player rankings showed identifiers and zero stats instead of names and figures ([#146](https://github.com/VEAF/foothold-sitac/issues/146))

### Security

- HTML-escape names and texts read from persistence files, in rendered pages (Jinja2 autoescape) and in map labels, tooltips and modals
- Serve only servers discovered under `dcs.saved_games`: other server names in URLs get the same 404 and never build a filesystem path

## [0.5.2] - 2026-08-22

### Fixed

- Read CTLD FARP latitude/longitude from legacy `FARP COORDINATES` CSVs when their rows carry those columns, keeping the theater-based x/z conversion as a fallback ([#141](https://github.com/VEAF/foothold-sitac/issues/141))
- Load persistence files that no longer contain the `wasBlue` zone flag ([#142](https://github.com/VEAF/foothold-sitac/issues/142))

## [0.5.1] - 2026-06-19

### Added

- Legacy CTLD coordinate conversion now supports the Iraq and Kola theaters ([#139](https://github.com/VEAF/foothold-sitac/issues/139))

## [0.5.0] - 2026-06-19

### Added

- Legacy CTLD coordinate conversion now supports Afghanistan, GermanyCW, Nevada, TheChannel and Mariana Islands theaters ([#132](https://github.com/VEAF/foothold-sitac/issues/132))

### Changed

- Read CTLD FARP latitude/longitude directly from the FARPS CSV when those columns are present, falling back to theater-based coordinate conversion only for legacy CSVs ([#132](https://github.com/VEAF/foothold-sitac/issues/132))
- Legacy CTLD x/z → lat/lon now uses exact per-map Transverse Mercator parameters (`k_0=0.9996`, false easting/northing) vendored from [VEAF/dcs-maps](https://github.com/VEAF/dcs-maps), replacing the previous ~300 m approximation and fixing all theaters ([#132](https://github.com/VEAF/foothold-sitac/issues/132))

### Fixed

- Display CTLD FARPs even when the DCS theater cannot be auto-detected, as long as the CSV provides latitude/longitude columns ([#132](https://github.com/VEAF/foothold-sitac/issues/132))

## [0.4.0] - 2026-03-22

### Added

- Add server-side cache based on `foothold.status` file mtime to avoid re-parsing Lua files on every request ([#130](https://github.com/VEAF/foothold-sitac/issues/130))
- Click on the freshness widget to force an immediate data refresh ([#130](https://github.com/VEAF/foothold-sitac/issues/130))
- Add `WeatherInfo` model to parse weather data from Lua persistence files with float support for `wind_direction` ([#122](https://github.com/VEAF/foothold-sitac/issues/122))
- Display missions with coordinates as target markers on the map ([#121](https://github.com/VEAF/foothold-sitac/issues/121))
- Display CTLD FARPs on the map with coordinate modal on click ([#125](https://github.com/VEAF/foothold-sitac/issues/125))
- DCS coordinate conversion module (`dcs_coordinates.py`) with Transverse Mercator projection and theater auto-detection ([#125](https://github.com/VEAF/foothold-sitac/issues/125))

### Changed

- Use "per life" ratios instead of "per death" (Points/Life, Air K/L, Ground K/L) so ratios are always calculable, even with 0 deaths ([#119](https://github.com/VEAF/foothold-sitac/issues/119))

### Fixed

- Fix zone upgrade display showing the wrong value (`upgradesUsed` always 0), now displays zone level instead ([#120](https://github.com/VEAF/foothold-sitac/issues/120))


## [0.3.0] - 2026-03-13

### Added

- Add success board page showing the best player in each stat category with award cards ([#115](https://github.com/VEAF/foothold-sitac/issues/115))
- Add dedicated player stats page with detailed metrics, rank display, and OpenGraph meta tags ([#110](https://github.com/VEAF/foothold-sitac/issues/110))
- Add all missing player metrics and reorganize ranking table into category tabs: General, Air to Air, SEAD, CAS, Strike, Logistic, CSAR, Recon ([#113](https://github.com/VEAF/foothold-sitac/issues/113))
- Add column sorting to ranking table and reorder columns to place ratios next to their related values ([#108](https://github.com/VEAF/foothold-sitac/issues/108))
- Add ratio columns (Pts/Death, Air K/D, Ground K/D) and icon headers with tooltips to ranking board ([#107](https://github.com/VEAF/foothold-sitac/issues/107))
- Display remaining units on objectives ([#103](https://github.com/VEAF/foothold-sitac/issues/103))
- Display coalition credits ([#102](https://github.com/VEAF/foothold-sitac/pull/102))

### Fixed

- Avoid publish with wrong tag format ([#96](https://github.com/VEAF/foothold-sitac/pull/96))
- Navbar responsive design

## [0.2.0] - 2026-02-28

### Added

- Markpoints from coordinates, saved in local storage ([#95](https://github.com/VEAF/foothold-sitac/pull/95))
- Build project as a distributable package ([#88](https://github.com/VEAF/foothold-sitac/pull/88))

### Fixed

- Fix campaign progress calculation bug ([#90](https://github.com/VEAF/foothold-sitac/pull/90))
- Force refresh of static JS and CSS assets to avoid browser cache issues ([#94](https://github.com/VEAF/foothold-sitac/pull/94))
- Fix negative timestamp handling ([#94](https://github.com/VEAF/foothold-sitac/pull/94))

## [0.1.0] - 2026-01-07

### Added

- Alternative map tile layers with layer switcher control ([#34](https://github.com/VEAF/foothold-sitac/pull/34))
- Data freshness widget showing last update timestamp ([#33](https://github.com/VEAF/foothold-sitac/pull/33))
- Hidden zones and objectives are filtered from the map ([#32](https://github.com/VEAF/foothold-sitac/pull/32))
- Dark mode UI with icons and modals ([#36](https://github.com/VEAF/foothold-sitac/pull/36))
- Player rank position in ranking view ([#40](https://github.com/VEAF/foothold-sitac/pull/40))
- Campaign progress information ([#41](https://github.com/VEAF/foothold-sitac/pull/41))
- Reworked map markers with zone labels depending on zoom level and info modals ([#42](https://github.com/VEAF/foothold-sitac/pull/42))
- Display active missions from status file ([#45](https://github.com/VEAF/foothold-sitac/pull/45))
- Waypoints names and connections on the map ([#46](https://github.com/VEAF/foothold-sitac/pull/46))
- Players positions on the map ([#50](https://github.com/VEAF/foothold-sitac/pull/50))
- Auto-refresh of navbar information ([#55](https://github.com/VEAF/foothold-sitac/pull/55))
- Ejected pilots information ([#57](https://github.com/VEAF/foothold-sitac/pull/57))
- Mouse cursor lat/long position display ([#65](https://github.com/VEAF/foothold-sitac/pull/65))
- Zone hover tooltip ([#68](https://github.com/VEAF/foothold-sitac/pull/68))
- Ruler tool to measure distances ([#72](https://github.com/VEAF/foothold-sitac/pull/72))
- Update script (`update.cmd`) for self-updating ([#69](https://github.com/VEAF/foothold-sitac/pull/69))
- Documentation ([#74](https://github.com/VEAF/foothold-sitac/pull/74))
- VEAF favicon ([#74](https://github.com/VEAF/foothold-sitac/pull/74))
- Configurable refresh interval with progress indicator ([#81](https://github.com/VEAF/foothold-sitac/pull/81))
- GitHub repository link in the UI ([#82](https://github.com/VEAF/foothold-sitac/pull/82))
- Disabled (inactive) zones displayed in dark gray ([#84](https://github.com/VEAF/foothold-sitac/pull/84))
- Linter setup with ruff and mypy ([#35](https://github.com/VEAF/foothold-sitac/pull/35))

### Changed

- Updated hidden flag location for waypoints ([#52](https://github.com/VEAF/foothold-sitac/pull/52))
- Updated format for waypoints names ([#49](https://github.com/VEAF/foothold-sitac/pull/49))
- Refactored CSS, JS and HTML into separate files ([#67](https://github.com/VEAF/foothold-sitac/pull/67))

### Fixed

- Ejected pilots with decimal `lost_credits`, display Unknown pilots ([#62](https://github.com/VEAF/foothold-sitac/pull/62))
- Navbar responsive layout and tooltips ([#58](https://github.com/VEAF/foothold-sitac/pull/58))
- Zone click not working on disabled zones ([#71](https://github.com/VEAF/foothold-sitac/pull/71))
- Hidden objectives excluded from campaign progress calculation ([#80](https://github.com/VEAF/foothold-sitac/pull/80))
- CSS browser compatibility fix ([#81](https://github.com/VEAF/foothold-sitac/pull/81))
- Truncated flavor names on multilines ([#87](https://github.com/VEAF/foothold-sitac/pull/87))

## [0.0.1] - 2025-11-12

### Added

- Initial proof of concept: Lua persistence file parsing ([#2](https://github.com/VEAF/foothold-sitac/pull/2))
- Auto-detection and listing of Foothold servers ([#5](https://github.com/VEAF/foothold-sitac/pull/5))
- Interactive Leaflet map display with zone circles ([#6](https://github.com/VEAF/foothold-sitac/pull/6))
- YAML configuration file support ([#12](https://github.com/VEAF/foothold-sitac/pull/12))
- Improved Foothold server detection logic ([#13](https://github.com/VEAF/foothold-sitac/pull/13))
- Customizable web server host, port and title ([#16](https://github.com/VEAF/foothold-sitac/pull/16))
- Install and run CMD shortcuts ([#17](https://github.com/VEAF/foothold-sitac/pull/17))
- Sitac JSON export API ([#21](https://github.com/VEAF/foothold-sitac/pull/21))
- Remaining units count on zones, circle size based on zone level ([#23](https://github.com/VEAF/foothold-sitac/pull/23))
- Custom map tile URL configuration ([#24](https://github.com/VEAF/foothold-sitac/pull/24))
- Configurable min/max zoom levels ([#27](https://github.com/VEAF/foothold-sitac/pull/27))
- Mobile-friendly font sizes ([#28](https://github.com/VEAF/foothold-sitac/pull/28))
