# Beta 107.6 — independently published open film sources

Base: Codex `2689c0729329c2039e1415bec4c70dde0f88779c`, cumulative through Beta 107.5.

## Verified publication metadata (not a live stream check)

- Sprite Fright (2021), TMDB 891761: https://www.wikidata.org/wiki/Q100999451 and https://commons.wikimedia.org/wiki/File:Sprite_Fright_-_Blender_Open_Movie-full_movie.webm
- Charge (2022), TMDB 1062079: https://www.wikidata.org/wiki/Q115715270 and https://commons.wikimedia.org/wiki/File:Charge_-_Blender_Open_Movie-full_movie.webm
- The Commons descriptions identify the full films, Blender Studio, CC BY 4.0, and completed VP9 transcodes for 360p, 480p, 720p. The 720p download links identify the exact media path. No external bytes were retrieved in this environment.
- These exact built-in identities are not general title matching. No commercial content provider is supplied. The embedded catalogue now includes 10 titles.

## Validation and release boundary

- Node 328/330 (two existing suites blocked by missing PGlite), Python 46/46, combined Commons/local catalogue 49/49. Android policy runner and isolated browser suites passed using the installed Playwright runtime (not the pinned npm package). Full app browser regression was not run.
- Live check of both new titles returned network errors for all six static renditions and both dynamic lookups, 0/2 confirmed. Run `CHECK_OPEN_MEDIA.cmd` on a network-enabled PC before rebuilding.
- Build versionCode 107006. Build helper takes the previously verified 107.2 staging APK; no actual APK assembled in this pass. No changes to the hosted Supabase, GitHub, Codex worktree, TV home layout or poster pipeline.
