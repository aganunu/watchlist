# Watchlist Beta 121–130 — перенос в Windows

Итоговый накопительный bundle включает продолжение от 2b6d844. Базовый коммит Git — 4f8216b43989494d8dfb395f8ad8a31bdefa4d0b. Bundle хранится в Google Drive отдельным файлом. Сохраните его и SHA256SUMS.txt в одну папку.

Откройте PowerShell в домашнем Git-репозитории Watchlist. При необходимости подставьте фактическую папку загрузок.

~~~powershell
$downloads = Join-Path $env:USERPROFILE 'Downloads'
$checksums = Join-Path $downloads 'SHA256SUMS.txt'
$entry = Select-String -Path $checksums -Pattern '^[a-f0-9]{64}  watchlist-beta121-130-final-[a-f0-9]+\.bundle$'
if ($entry.Count -ne 1) { throw 'Проверьте итоговый файл SHA256SUMS.txt.' }
$bundle = Join-Path $downloads ($entry.Line.Substring(66))
if ((Get-FileHash $bundle -Algorithm SHA256).Hash -ne $entry.Line.Substring(0,64)) { throw 'SHA-256 не совпадает.' }

git bundle verify $bundle
if ($LASTEXITCODE -ne 0) { throw 'В домашнем Git отсутствует базовая история 4f8216b.' }
git fetch $bundle refs/heads/codex/beta112-120-native-cinema:refs/heads/import/beta121-130-cloud
if ($LASTEXITCODE -ne 0) { throw 'Выберите свободное имя ветки для импорта.' }
git merge-base --is-ancestor 2b6d844 import/beta121-130-cloud
if ($LASTEXITCODE -ne 0) { throw 'В импортированной ветке отсутствует 2b6d844.' }
git worktree add ../watchlist-beta121-130 import/beta121-130-cloud
git log --oneline 2b6d844..import/beta121-130-cloud
~~~

Для APK используйте закреплённые версии Go и NDK из [инструкции TorrServer](BETA112-NATIVE-CINEMA.md). Сборка движка выполняется в Linux или WSL2. В Windows команда `python android/build_native.py --torrserver C:\path\to\engine-output` собирает debug APK с локальной тестовой оболочкой. Установка поверх прежней версии требует прежнюю подпись. [Инструкция ADB](BETA130-XIAOMI.md) содержит отдельный режим проверки обновления. [Инструкция реестра](BETA125-REGISTRY-RELEASE.md) описывает подготовку STAGING.
