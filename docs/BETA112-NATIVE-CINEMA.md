# Beta 112–120 — home media and native cinema

## Optional home-LAN HTTPS

Watchlist must stay independent of any VPN or organization network. The home integrations are optional. The supported production path uses a domain under the household operator's control, a publicly trusted leaf certificate obtained with ACME DNS-01, and home DNS that resolves the hostnames to the LAN address of the PC. A private IP or `.local` URL with a self-signed certificate is not compatible with the current Android transport policy. DNS-based issuance does not require opening an inbound internet port. See [ACME DNS-01](https://letsencrypt.org/docs/challenge-types/#dns-01-challenge) and [Android network security configuration](https://developer.android.com/privacy-and-security/security-config).

1. Choose two private service hostnames in the owned domain, for example `jellyfin.media.example.org` and `companion.media.example.org`. Use a default HTTPS port for both; the Watchlist Android Media3 stream policy accepts DNS hostnames on 443. Publish ACME TXT challenge records only. Use existing household split DNS for private A/AAAA records. Android and the intended browsers must resolve those records locally. Some resolvers reject attempts to return private addresses from public DNS, so validate resolution per device.
2. Bind both media backends to loopback. Put one LAN-bound TLS reverse proxy in front of them, using SNI to keep the two origins separate. Permit only home LAN clients in the host ACL. Keep Jellyfin authentication and Companion authorization enabled. Configure the endpoints to generate URLs with the trusted DNS names and pass HTTPS `Range` requests through. Serve a full certificate chain. Keep ACME credentials server-side with access limited to challenge DNS records.
3. For Watchlist WebView and public STAGING, allow the exact origin `https://aganunu.github.io` where cross-origin catalogue fetches require CORS. Test a valid request from the PC and Xiaomi, then an unauthorized request and `Range`. Browser/PWA local-network permission is a separate acceptance gate. TLS errors stay visible and fail closed. No change to Android global CA trust, router forwarding, or app cleartext policy is part of this setup.
4. If the household has no owned domain or usable home DNS, leave the integrations off. An app-scoped enrollment for a household CA would be a distinct security design requiring per-host trust boundaries and a separate review. Do not treat ADB forwarding or a test-only trust configuration as a deployable home URL.

## Integrated engine research and current prototype

[Kinotrek](https://github.com/dncdante911/Kinotrek-TV) documents a separately executed TorrServer over loopback. It licenses the engine separately and restricts reuse of the app code. Watchlist reuses its own TorrServer HTTP contract and considers the public process architecture. No Kinotrek UI, assets, protected code or runner were copied. [Official TorrServer](https://github.com/YouROK/TorrServer) is GPL-3.0; do not bundle a binary without a pinned reproducible build, applicable notices and matching source distribution. The official MatriX.152 ARMv7 executable is 64,333,940 bytes before packaging. The physical Xiaomi advertises 32-bit ARM.

The local acceptance supervisor owns a separate loopback HTTP/peer process, checks `/echo`, reuses the process on demand, restarts an exited child and can stop it on an idle check. Its `GOMEMLIMIT` is a soft runtime goal. The controlled fixture uses 64 MiB torrent cache settings and disables discovery/download mechanisms except the designated local seed. A hard Android RSS limit, storage eviction, app-owned service and APK distribution are still open. External MatriX support stays in the app. No binary is embedded.

Windows acceptance ran the official hash-verified MatriX.152 against two permitted test clips, checking the byte ranges of both exact files and invalid offsets. The hash-verified ARMv7 executable responded in a disposable Xiaomi shell process on loopback `18090` while existing MatriX.142 still answered on `8090`. The test used no download catalogue, Android system settings or public listeners. This validates ABI and process coexistence, while Android app-sandbox execution and APK resource/power measurements remain open.

## Priorities and progress

| Priority | Direction | Status / next acceptance |
| --- | --- | --- |
| P0 | Jellyfin and Companion | Optional LAN TLS design above. Need owned DNS/cert and TV-accessible LAN fixture for exact ID, seek, resume, Retry and signed-link refresh. |
| P0 | Series, device ecosystem and JSON import | Local two-file Range confirmed. Full TV season-to-next playback with isolated library, two-account and three-device sync/cast/remote tests, and physical JSON file picker remain open. Text import and real public provider already work on Xiaomi. |
| P1 | Embedded engine | Separate process prototype and ARMv7 feasibility tested. Next build source-pinned Android artifact with private storage, explicit session lifecycle and bounded cache, then measure app-sandbox memory and power. |
| P1 | Provider index and smart quality | Current sources already use exact identity, partial results, expiry and device-local filters. Add local live cache refresh and safe signed configuration updates incrementally. Beta 112 adds source resolution profiles and preserves full-list access. Throughput measurement, capability-specific decisions and more allowed catalogues remain open. |
| P1 | Native Media3 | Existing supported quality, audio/subtitles, scaling, speed and episode handoffs retained. Beta 112 adds the sleep timer. Next evaluate frame-rate matching, HDR/Dolby Vision, codecs and licences, accelerated seek, source thumbnails, intro/end markers, episode picker, PiP, external player and Android file/magnet intents. |
| P2 | Cinema UI and Search | Keep one primary TV focus stop per item. Next evaluate voice, actor and plot search against TMDB capabilities, in-app trailers, recommendation refinements, compact catalogue/media details, long-OK actions and phone views. |
| P2 | Other media | Evaluate separate opt-in licensed IPTV/M3U/XMLTV with guide/favorites/fallback and SMB/DLNA/WebDAV for personal media. No unlicensed source or implicit network discovery. |

## Cloud development candidate

The online picker refreshes from the current provider configuration when reopened
with expired results. Refresh keeps keyboard focus and accepts one request at a
time. Responses from an older lookup cannot replace the cache after a newer
online or Torznab lookup, and a response from superseded provider settings cannot
select a source. The picker continues to show partial results while providers
respond independently.

On Android, a short press retains the configured seek step. Holding a hardware
rewind or fast-forward key, or Left/Right with the TV controls hidden, repeats a
seek at most once per 400 ms and increases it to 2× and then 4×. The visible
controller still receives D-pad navigation, and repeat seeks require seekable
media with a known duration.

### Build TorrServer for Android acceptance

Use a separate checkout at [MatriX.152](https://github.com/YouROK/TorrServer/tree/cfefc6c99699471d96d781fe3a3e30f300fc56a5),
Go 1.25.7 and the Linux x86-64 Android NDK r27 (27.0.12077973).
The build uses the committed upstream Web UI assets and checks the Go module
versions against the upstream module files. It packages neither the engine
nor the source in the app.

```bash
GO_BIN=/path/to/go bash tools/build_torrserver_android.sh \
  /path/to/TorrServer /path/to/android-ndk-r27 /path/to/new-output
(cd /path/to/new-output && sha256sum -c SHA256SUMS)
```

The output contains ARMv7 and ARM64 executables, hashes, upstream tracked
sources and the upstream licence. These are acceptance artifacts. Before APK
distribution, verify reproducibility, prepare complete corresponding source
and notices for the chosen distribution, then validate execution inside the app
sandbox, authenticated private loopback access, child shutdown and restart,
cache eviction, and resource usage on physical Android devices.


## Сборка APK со встроенным движком

Экспериментальная сборка использует upstream MatriX.152 и [патч Watchlist](../tools/torrserver-watchlist.patch). Gradle проверяет артефакты обоих ABI, архив исходников и совпадение патча. Android устанавливает исполняемый PIE в собственный каталог нативных библиотек приложения. Имя libwatchlist_torrserver.so позволяет штатной установке Android извлечь его с исполняемыми правами.

На Linux x86-64 с инструментами из предыдущего раздела выполните:

~~~bash
GO_BIN=/path/to/go bash tools/build_torrserver_android.sh --embedded /path/to/TorrServer /path/to/android-ndk-r27 /path/to/engine-output
(cd /path/to/engine-output && sha256sum -c SHA256SUMS)
WATCHLIST_STAGING_PUBLISHABLE_KEY=sb_publishable_local_fixture node tools/build_staging.cjs /path/to/local-native-shell --native
(cd android && ./gradlew :app:assembleDebug -PwatchlistBundle=/path/to/local-native-shell -PwatchlistTorrServer=/path/to/engine-output)
~~~

Значение sb_publishable_local_fixture предназначено для локальной проверки без облачного входа. APK имеет отладочную подпись. Перед распространением APK подготовьте комплект GPL-3.0 с полным соответствующим исходным кодом движка, точными версиями зависимостей, патчем, скриптом сборки и уведомлениями. Папка engine-output содержит исходники закреплённого upstream с применённым патчем. Зависимости Go загружаются по go.mod и go.sum.

В APK с поддерживаемым WebView режим «Встроенный TorrServer (Media3)» доступен в настройках TorrServer. В «Автоматическом» режиме проверяются сохранённые внешние профили, затем встроенный. «Только онлайн» пропускает движок. Воспроизведение требует доступного источника и пиров либо веб-сида. Домашний сервер для этого режима не нужен.

Первый запрос запускает дочерний процесс и проверяет точный ответ /echo. Следующий запрос восстанавливает завершившийся процесс. Простой в 90 секунд без запросов и открытого Media3 завершает движок. При гибели родительского процесса дочерний завершится по EOF выделенного канала stdin. HTTP и peer слушают 127.0.0.1 на отдельных портах. Секрет HTTP живёт в нативном процессе и передаётся дочернему процессу отдельно для каждого запуска. WebView получает ограниченные ответы и идентификаторы. Media3 делает Range напрямую через нативный транспорт. MKV передаётся прогрессивно в Media3. Доступность дорожек зависит от декодеров устройства. Внешний TorrServer продолжает работать по прежнему контракту.

Данные раздач хранятся в приватном каталоге приложения. Дисковый кэш видеофрагментов отключён. Кэш фрагментов в RAM составляет 32 МиБ на малопамятном устройстве или 64 МиБ на остальных и применяется к раздаче. GOMEMLIMIT 96/160 МиБ — мягкий ориентир Go. Общий RSS и потребление энергии требуют измерений. Для приёмки нужны установка на ARMv7 и ARM64, воспроизведение двух эпизодов, перемотка, принудительное завершение и восстановление процесса, работа внешнего сервера рядом со встроенным и проверка поведения после Back и длительной паузы.
