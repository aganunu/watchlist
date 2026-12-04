# Beta 107 TV Experience

## Base

The local Beta 106 release at `427d949f1545bb4c64afca4ad9ad0d5104308850` is the starting point. The physical Xiaomi update preserved data. Source tabs were horizontally reachable but the exact MatriX.142 result could not be reached from Connected sources. In the library, revealing the focused title did not reveal the whole row.

## Completed

TV source providers declare their playable controls explicitly. Down from the provider tabs enters the first visible result, Up moves back through results to the filter or tab. Closed groups and disabled controls cannot enter the spatial candidate set. Switching between Connected and Torrents retains a healthy loaded list. Refresh temporarily disables launch while the list is being replaced. The standard Back and Media3 flows remain in place. The Android Activity only consumes Down on its own native toolbar. WebView content receives ordinary key events and the browser navigation handler consumes them once.

TV library scroll targets each full card when it fits between the header and viewport bottom, falling back to the control for oversized cards. Live catalog search waits 450 ms and at least two characters, aborts the older request, and keeps up to 24 short-lived public-result lists in memory, scoped to the current account. The same ranking is used for physical or system input and the on-screen keyboard. The in-app keyboard shows temporary suggestions before committing the query. Back from a suggestion returns to its query. Status distinguishes rate limiting from an empty result.

The public staging root still reports `beta80-staging-unified-1`. The artwork function returned 404 for both GET and CORS OPTIONS without credentials. A direct TMDB poster returned HTTP 200 with JPEG content on the PC. These observations distinguish missing metadata and absent staging relay from a tested platform decoder failure. No authenticated WebView test or staging deployment is inferred. The staged poster probe and Android diagnostics remain available, and no TV token is required when the account-backed channel is configured.

## Verification and continuation

The browser regressions drive source tabs and the exact MatriX.142 fixture at 960×540, 961×541, 1280×720 and 1920×1080. They prove visible focus, the selected ready file and launch into a simulated media backend. Search regressions cover partial Russian input, stale responses, original title and year, keyboard suggestions, opening a detail and returning to the query. Previous Beta 106 real MatriX.152 native playback is separate from the MatriX.142 browser fixture.

Next: unify TV cards across shelves, library, search, collections and episodes under one main D-pad stop and verify a discoverable secondary-action route. Then verify the authenticated artwork relay in isolated staging and the actual Xiaomi WebView. Confirm MatriX.142 on hardware from the newly reachable result, returning to the origin card. Real Media3 playback through Jellyfin and actual native Retry against Companion remain open. No source selector or route confirmation is replaced with autoplay.
