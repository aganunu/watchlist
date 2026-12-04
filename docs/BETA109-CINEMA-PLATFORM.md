# Beta 109 Cinema and provider candidate

## Product behavior

- Home uses one Cinema preview for local shelves, TMDB shelves and Continue Watching. The preview loads no extra TMDB details. It uses validated image paths from already available catalogue data and falls back to local poster styling. The selected progress card can continue playback even when its TMDB item has no library entry.
- Popular, trending and recent TMDB shelves reuse their existing request budget and identity deduplication. Library, Continue Watching, Next Episodes and recommendation logic are retained. The open-film shelf remains opt-in on native TV. It is also off by default for a fresh web profile.
- TV D-pad keeps the same controller for rail, shelves and detail. The preview has an explicit entry from the first shelf and Down returns to a shelf card. Existing focus on secondary card actions is kept. The top of Home prioritizes the preview and shelves over library search.
- The version chooser opens one provider centre for online setup, Home Engine, TorrServer and diagnostics. Online catalogues keep individual enable controls, explicit file import, export and priority. The old bulk editor in the version chooser has been removed. Equivalent setup is available through the centre and the existing import format.
- An isolated browser test starts at a series detail, chooses S01E01, requests that exact Torznab identity, hands file 1 to the native boundary, receives progress at 43 seconds and chooses the matching next episode at file 2. The test mocks the Android bridge and backend responses.

## Private licensed catalogue

The fixed snapshot in [catalogue.json](../integrations/open-media/catalogue.json) includes the complete Big Buck Bunny from W3C and Tears of Steel from Xiph. The two exact movie records are 10378 and 133701. The tool serves a single bounded, read-only route with explicit origin handling and no upstream request proxy. It defaults to loopback and rejects wildcard and public binds.

With an existing trusted certificate and a private DNS name that resolves from the TV, start the HTTPS service on the matching private address. Run the connection command with the *actual* site URL and save the generated JSON on the PC or phone. Import it under **Источники видео → Онлайн-каталоги → Перенос каталогов между устройствами**. No endpoint is enabled before confirmation.

```text
python -B integrations/open-media/serve.py serve --bind 127.0.0.1 --port 8769 --cert <fullchain.pem> --key <private-key.pem> --origin <exact-app-origin>
python -B integrations/open-media/serve.py connection https://<private-dns-name>:8769/catalogue.json
```

Loopback is suitable for the PC laboratory only. For TV, use an explicitly selected LAN or tailnet address and a trusted certificate whose SAN matches the DNS name. The operator keeps that network private. The PC acceptance used a local CA passed only to the fixture client. It validated TLS, read the exact two titles using the real Media Provider Engine and rejected an episode identity. The TV network still lacks an Android-trusted lab hostname for Jellyfin or Companion. Media transport and account synchronization outside the test environment require their own acceptance.

## Staging provenance

The web archive and native bundle use the same source commit and marker `beta109-staging-cinema-platform-2`. They preserve the staging storage namespace and the package ID. Web includes the staging worker. Android packages the same application source and strips worker registration. The publicly hosted staging generation is separate. Publish from a dedicated staging checkout only after the hosted Auth and playback gates. Keep production and the main application branch unchanged.

## Physical and upgrade evidence

Xiaomi updated from 108201 to 109001 for acceptance and then to 109002 after correcting the selection for a Continue Watching entry without a library item. The final package kept the installed signer, package ID and original installation time. ADB screenshots verified Home focus, the preview action, My List, Search, Profile, the provider centre and the transfer controls. Provider settings and playback progress on that device were not written by this acceptance.

The public Beta 80 staging HTML, worker and fixed asset set were loaded in a disposable Chromium origin. Upgrading to the prepared Beta 109 assets replaced the old staging cache, retained the fixture library and left the simulated production keys and cache separate. An offline reload opened the Beta 109 shell. The public deployment was not changed by this test.

The downloadable web and APK artifacts have matching source metadata at `6b56344300dab3b0ff385ed389b9a900207ccc72`. The final APK SHA-256 is `f91fdf8c62adde5447662109934e3987ebac6c939bd2544e9d044e25b2005cda`.
