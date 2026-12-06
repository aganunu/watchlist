# Beta 131–140 — интеграция в Windows

Скачайте последнюю копию из Google Drive в авторизованном браузере. Откройте PowerShell в домашнем Git-репозитории Watchlist. Для сравнения истории нужен Git 2.38 или новее. Используйте имя файла и SHA‑256 из итогового отчёта.

```powershell
$bundle = "$env:USERPROFILE\Downloads\watchlist-beta131-140-final-HASH.bundle"
$sha = 'SHA256_ИЗ_ОТЧЁТА'
if ((Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash -ne $sha) { throw 'SHA-256 не совпадает' }
git bundle verify $bundle
if ($LASTEXITCODE -ne 0) { throw 'Сначала восстановите опубликованную базу 4f8216b в домашнем Git.' }
git fetch --no-tags $bundle refs/heads/codex/beta112-120-native-cinema
if ($LASTEXITCODE -ne 0) { throw 'Импорт истории не завершён.' }
$script = Join-Path $env:TEMP ("watchlist-accept-" + [guid]::NewGuid().ToString() + ".ps1")
git show FETCH_HEAD:tools/accept_watchlist_windows.ps1 | Set-Content -LiteralPath $script -Encoding UTF8
if ($LASTEXITCODE -ne 0) { throw 'В bundle отсутствует сценарий Windows.' }
& $script -Bundle $bundle -Sha256 $sha -HomeRepo (Get-Location).Path
```

Сценарий восстановит накопительную ветку в `import/beta131-140-cloud` и создаст отдельный worktree на импортированном HEAD. В `integration.txt` выводятся изменения обеих веток, пробный результат слияния коммитов и пересечения импортируемых файлов с локальными незакоммиченными изменениями. При пересечении домашний checkout остаётся доступен для отдельного разбора. APK собирается из проверенного импортированного HEAD.

## Сборка и подключение Xiaomi

1. В Linux или WSL2 подготовьте папку встроенного движка с обоими ABI, лицензией, исходным архивом и SHA. Используйте закреплённые версии из [сборки TorrServer](BETA112-NATIVE-CINEMA.md). Из Windows эта папка должна быть доступна по обычному пути, например `C:\Watchlist\torrserver-android`.
2. Установите JDK 17 или 21, Node.js, Python 3.11+ и Android SDK Platform 35 с Build Tools 35.0.0 и Platform Tools. Укажите `JAVA_HOME`, `ANDROID_HOME`. Для `-Offline` заранее заполните кэш Gradle Wrapper 8.9 и зависимостей. Держите запускаемый скрипт и SDK в путях без символов `&`, `%` и `!`.
3. Возьмите то же хранилище ключей и alias, которые использовались для установленного APK. Используйте переменные `WATCHLIST_RELEASE_KEYSTORE`, `WATCHLIST_RELEASE_ALIAS`, `WATCHLIST_RELEASE_STORE_PASSWORD`, `WATCHLIST_RELEASE_KEY_PASSWORD`, `WATCHLIST_RELEASE_CERT_SHA256`. Отпечаток SHA‑256 берите из ранее сохранённой записи или проверенной копии установленного APK. Пароли подставляйте из локального хранилища секретов в текущий процесс PowerShell. После сборки закройте этот сеанс. Сборка принимает отладочный сертификат для локальной приёмки, если это исходный сертификат телевизора.
4. Подключитесь по уже настроенному ADB и проверьте `adb devices -l`. Для Windows можно использовать существующее USB-подключение или локальное подключение ADB по Wi‑Fi. При выборе `-Serial` копируйте значение из первого столбца.

```powershell
# Первая команда проверяет обе подписи и текущую версию установленного приложения.
& $script -Bundle $bundle -Sha256 $sha -HomeRepo (Get-Location).Path `
  -Engine 'C:\Watchlist\torrserver-android' -Serial 'ADB_SERIAL'

# После проверки и штатной резервной копии профиля добавьте -Install.
& $script -Bundle $bundle -Sha256 $sha -HomeRepo (Get-Location).Path `
  -Engine 'C:\Watchlist\torrserver-android' -Serial 'ADB_SERIAL' -Install
```

Отчёт `xiaomi.txt` включает APK-префлайт и результаты физического сценария. Сборка для локальной приёмки содержит тестовую веб-оболочку и сохраняет локальное хранилище при `adb install -r`. Auth и облачные запросы в этом артефакте отключены. Облачные сценарии выполняются отдельно на изолированной тестовой конфигурации. [Сценарий приёмки](BETA140-ACCEPTANCE.md)

Если сертификаты различаются или код версии установленного APK равен либо превышает `131001`, проверка прекращается до установки. Для восстановления предыдущего поведения используйте прежние исходники в отдельной ветке, номер сборки выше установленного и прежний сертификат. Сохраните экспорт профиля и отдельно проверьте совместимость его данных. Обычная установка Android не понижает код версии с сохранением данных.
