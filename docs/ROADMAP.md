# Roadmap

Next gates include hosted publication of the staged APK channel, physical update confirmation, a unified source picker, native phone control and a persistent trust registry.

Next gates include Android phone control, a persistent trust registry, hosted staging acceptance, authenticated Companion/Jellyfin playback and an in-app updater with a trusted distribution channel. Keep Media3 and browser progress on the existing CAS snapshot.

Next gates are signed APK update acceptance, Media3 process-death checkpoints, native phone control, staging hosted SQL/Auth tests, and a verified device registry. Keep the existing browser Player v2 and Companion lifecycle.

Beta 22 delivers opt-in external recommendations and the first managed nested dialog. Remaining work includes migration of legacy modal flows, device trust/command expiry, a verified Jellyfin adapter and playback track/quality compatibility across physical devices.

The combined Beta 21+ candidate is the base for further work. The remaining priorities are hosted release assurance, external personalised recommendations and related titles, the full dialog stack, and incremental Companion indexing.

The integrated Beta 21 candidate combines #31–35. Hosted acceptance and a compatible staging Edge version are release gates. Identity aliases and compatibility with older CAS writers are tracked separately from the integration.

Popular and weekly trends form the first TMDB Discovery increment. Upcoming releases, calendar, related titles and recommendations beyond the library remain open.
Home card sizing and list spacing are the first independent layout increment. Dialog stack and content-detail refinements remain separate.

Beta 21 implements the cloud Organizer layer. Remaining identity work covers aliases for renamed/merged library entries, followed by independent viewing events, TMDB catalog discovery, incremental TV UI work and the Companion/player follow-ups.

1. Close Beta 20 integration gates, reproduce staging from a pinned source revision and finish the physical checks.
2. Stabilize focus and navigation on low-end TV browsers. Measure shell boot, modal open, list filter and poster-loading times on a representative large library before extracting or optimizing hot paths.
3. Finish identity aliases. Viewing events are tracked separately from last-date markers on the stacked Viewing Events branch.
4. Extend TMDB discovery with a small allowlist, authentication, budgets, caching and staging verification. Start with one independently useful endpoint, then add release and recommendation views.
5. Improve Player v2 source/version selection, subtitles, audio and quality using current backend capabilities. Test remote control consent and Jellyfin interoperability separately.
6. Consider device registry, trusted discovery and reconnect only after measuring real LAN, certificate and Local Network Access constraints. Keep integrations with legal providers optional and avoid a universal proxy.

## Beta 33 integration

Beta 33 adds connected-source discovery and a release signing workflow. Next: validate the migration and updater end to end, then complete native remote control and trusted devices.

## Beta 34 integration

Next: preserve the reviewed native remote path while completing trusted-device registration, TV selection and identity-only casting.


## Beta 35 integration

The home catalogue and source picker changes ship together with reproducible Windows and TV checks. Follow-up acceptance includes end-to-end media on physical TV, sending a specific episode with a compatible receiver contract, and hosted staging with the existing migrations.

## Beta 112-120: Native Cinema and integrated engine

Active P0-P2 scope, licensing gates, home-LAN HTTPS and evidence are tracked in [Beta 112 Native Cinema](BETA112-NATIVE-CINEMA.md). Home integrations are optional and independent of all VPNs.

### Продолжение от 311b0ba

| Направление | Реализовано | Следующая проверка |
| --- | --- | --- |
| Управляемые каталоги | ES256, номер версии и срок, локальная копия с повторной проверкой, безопасный возврат содержимого новым подписанным выпуском и индекс точных ID. Встроенный каталог дополнен тремя проверенными фильмами. | Подготовить ключ выпуска и HTTPS-реестр владельца проекта. Проверить ротацию ключа и отзыв поставщика на установленном APK. |
| Встроенный TorrServer | Сигнал готовности от дочернего процесса, новая пара портов при неудачном старте, очистка неактивного процесса при сигнале о нехватке памяти, instrumentation для перезапуска и контроля доступа. | Запуск на Xiaomi через ADB, два эпизода и замеры RSS. Подготовить комплект соответствующих исходников GPL-3.0 перед распространением бинарника. |
| Источники и качество | Сортировка по соединению и заявленным возможностям декодеров. Сохранены строки с неизвестными размерами и разрешениями при числовых пределах. Подписанный поставщик обновляет ссылку только для того же фильма или эпизода. | Проверить HDR и декодеры на ARMv7, ARM64 и смартфонах. Замерять скорость безопасными пробами выбранного источника. |
| Native Media3 и Cinema | Частота кадров с плавным переключением, PiP на поддерживаемом телефоне, переход из нативного плеера в существующий выбор сезона и эпизода, запуск во внешнем плеере для доступного ему URL. | Физический прогон D-pad, PiP, HDMI-режимов и обновления поверх старой установки. Следом приём magnet и файлов через Android Intent, миниатюры, заставка и титры при проверенных метках. |
| Каталог и TV UI | Новые открытые фильмы встроены в общий поиск и гостевой каталог. Сохранён текущий контроллер TV-фокуса. | Голос, актёры, сюжет, трейлеры и контекстные действия long-OK. Использовать текущие компоненты поиска и карточек. |

Опциональные Jellyfin, Companion, SMB, DLNA и WebDAV остаются отдельными от стандартного сценария. Подробности в [реестре поставщиков](BETA120-PROVIDER-REGISTRY.md) и [приёмке Xiaomi](BETA120-XIAOMI.md).

## Beta 121–130 — Autonomous Cinema

| Направление | Готово в ветке | Следующий рубеж |
| --- | --- | --- |
| От карточки к просмотру | Один рекомендуемый вариант рядом с полным списком, прямое возобновление с позиции, автоматическое открытие онлайн-поиска, меньше запусков встроенного TorrServer без релевантных раздач. | Проверить подсказки для пользователей без источника и время до первого кадра на Xiaomi. |
| Media Provider Engine | Раздельные каналы, заранее доверенные ключи для ротации, резервный подписанный каталог, диагностика, подготовка выпуска и атомарная установка. Четыре новых открытых фильма с проверкой HTTP Range. | Предоставить реальные STAGING-URL и публичные ключи. Выпустить первый подписанный каталог после разрешения и проверить обновление без APK на контрольном устройстве. |
| Сериалы | Точный автопереход подписанного поставщика с прежним форматом, качеством и озвучкой. Подготовка только метаданных, с учётом сети и экономии данных. Отдельная проверка журнала эпизодов. | Физические сценарии с несколькими файлами, восстановлением сети и синхронизацией между собственными устройствами. |
| TV и Media3 | Более компактные полки, действия «Продолжить» доступны с клавиатуры, освобождение памяти постеров и устранение ссылки глобального Service Worker на Activity. Диагностика первого запуска и пропусков кадров. | Замеры ARMv7, проверка HDR/HDMI, голосовой поиск, трейлеры, полноценный long-OK и предпросмотр перемотки в Media3. |
| Обновление и приёмка | Единая ADB-команда проверяет подпись и номер перед обновлением, время запуска, встроенный движок, D-pad, возобновление и журнал эпизодов. | Прогон на реальном Xiaomi, пиковая память и энергопотребление. Перед релизом нужен комплект GPL-3.0 и совместимая подпись. |

## Beta 131–140 — Release Readiness

| Направление | Готово в ветке | Следующий рубеж |
| --- | --- | --- |
| Cinema и TV | Системный голосовой ввод Android и браузерный ввод при поддержке. Удержание OK открывает действия библиотеки и полки продолжения, есть действие для очереди. Поиск по известным работам актёра и словам сюжета в библиотеке. Карточка показывает официальный трейлер по доступным данным TMDB. | Xiaomi с голосовой службой, фокус после маршрута через несколько экранов, прямые испытания трейлеров. Поиск сюжета вне библиотеки требует отдельного источника метаданных. |
| Поставщики и Media3 | Добавлен один открытый фильм и две более лёгкие версии существующих фильмов. Подписанный реестр допускает отметки точной версии, восстановление из архивной копии и отказ от понижения номера. Media3 проверяет наличие точных границ перед пропуском. | Утвердить реальный адрес и ключи STAGING, опубликовать по отдельному разрешению и проверить первые подписанные метки, озвучку двух эпизодов и сетевой Retry. Предпросмотр по спрайтам есть в Web/PWA, поддержка в Media3 остаётся открытой. |
| Профиль и обновление | Временные сбои сохраняют истёкшую сессию для повтора, запросы одного токена используют общий refresh. Локальная приёмочная оболочка отключает Supabase. Новый PWA-кэш проверяется при обновлении с прошлого HEAD. | На изолированном стенде проверить межустройственную ротацию токена, CAS и данные после обновления APK. |
| TorrServer и Windows | Логи содержат этап старта, длительность запуска и счётчики восстановления. Windows-сценарий проверяет домашние изменения, собирает пару APK прежним ключом и выполняет проверку обновления до установки. | Физический прогон, измерение пикового RSS и комплект GPL-3.0 для распространения. [Интеграция Windows](BETA140-WINDOWS.md) · [Приёмка Xiaomi](BETA140-ACCEPTANCE.md) |

## Beta 141–150 — Dynamic Media Discovery

- Подписанный реестр подключает целые поисковые API и Torznab-шлюзы. Вместо ручного добавления названий используются запросы по идентификаторам и опциональным подсказкам. [Контракт и аудит](BETA150-DYNAMIC-DISCOVERY.md)
- Исправлен живой поиск Wikimedia. Пять из шести произведений найдено по точным утверждениям, для всех пяти проверены HTTP Range и первый кадр без резервного списка.
- Следующий этап требует реального авторизованного издателя или Torznab-шлюза, ключа канала STAGING и двух законных многофайловых сериалов для проверки Android/Media3. APK `141001` является локальным кандидатом. Подготовка полного комплекта соответствующих исходников GPL‑3.0 остаётся перед распространением.

## Следующие проверки после Beta 150

- Xiaomi ARMv7 прошёл обновление с сохранением данных, поиск фильма и выбранный торрент-источник через интерфейс, независимое воспроизведение встроенным MatriX.152, проверку двух файлов и пятиминутный прогон Media3. [Приёмка](BETA150-LOCAL-HANDOFF.md)
- Для физического автоперехода нужна пара эпизодов с подтверждёнными правами и точным соответствием в одном безопасном HTTPS-каталоге. Проверка двух файлов и раздельного журнала уже пройдена. Подключение реального поставщика и выпуск владельцем канала STAGING остаются следующими шагами. [Контракт](BETA150-DYNAMIC-DISCOVERY.md)
