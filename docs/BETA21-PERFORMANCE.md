# Beta 21 synthetic timing sample

Measured on the integrated Beta 21 source using one headless Edge process on Windows. The test used 2,002 synthetic library items, 2,000 dated events and mocked external API requests. Timed actions are the median of seven warm in-browser runs. Startup and image decode are single observations.

| Measurement | Result |
|---|---:|
| Navigation to stabilized library | 1,099.5 ms |
| Browser context creation plus navigation | 1,290.8 ms |
| Library rebuild | 66.8 ms |
| Four library filters | 4.3–29.7 ms |
| Home shelf recomputation and DOM update | 27.2 ms |
| Basic modal open/close | 0.3 ms |
| Journal open and first render | 5.1 ms |
| One local 180px PNG fetch and decode | 8.1 ms |
| Canonical cloud snapshot UTF-8 JSON | 587,539 bytes |
| Initial rendered list rows | 30 |

The earlier 137 ms rebuild and 6–31 ms filters are a reference point, not a statistical speed comparison. Physical TV, remote TMDB poster timing, WAN latency and hardware memory limits were outside this measurement.

## Beta 21+ comparable synthetic run

The same 2,002-item fixture and four query categories gave a 59.8 ms median rebuild and 4.1–28.6 ms filters on Windows headless Chromium. This is a separate synthetic run; CPU variability and history shape preclude a general performance claim.

At 2,000 viewing events the cloud JSON was 587,539 bytes, canonical payload plus digest took 14.8 ms, and journal open/close took 6.0 ms. At 10,000 events these values reached 2,186,659 bytes, 54.2 ms and 20.1 ms. Another 1,000 aliases plus 1,000 tombstones added 87,789 bytes. The dataset used synthetic IDs and compact English/Russian titles. No tombstones were pruned. Network latency, poster CDN timing, hardware memory and TV performance were outside this run.
