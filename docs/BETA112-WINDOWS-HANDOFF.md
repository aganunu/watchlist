# Watchlist Beta 112–120 — перенос в Windows

Накопительный bundle содержит историю после 4f8216b43989494d8dfb395f8ad8a31bdefa4d0b, включая восстановленный d419c52f43c7fd332739adf1d3408d7e0e03235d. ZIP содержит тот же снимок отслеживаемых исходников. Для переноса истории в существующий репозиторий используйте bundle.

Откройте PowerShell в домашней рабочей копии Watchlist. При необходимости подставьте фактическую папку загрузок. Команды создадут отдельную рабочую копию для импортированной ветки и сохранят незакоммиченные правки в текущей.

~~~powershell
$downloads = Join-Path $env:USERPROFILE 'Downloads'
$bundle = Join-Path $downloads 'watchlist-beta112-120.bundle'
$entry = Select-String -Path (Join-Path $downloads 'SHA256SUMS.txt') -Pattern '^[a-f0-9]{64}  watchlist-beta112-120\.bundle$'
if (-not $entry) { throw 'В списке нет SHA-256 для bundle.' }
$expected = $entry.Line.Split(' ')[0]
$actual = (Get-FileHash $bundle -Algorithm SHA256).Hash
if ($actual -ne $expected) { throw 'SHA-256 не совпадает. Скачайте bundle повторно.' }

git status --short --branch
git bundle verify $bundle
if ($LASTEXITCODE -ne 0) { throw 'Проверьте доступность базового коммита 4f8216b в домашнем Git.' }
git fetch $bundle refs/heads/codex/beta112-120-native-cinema:refs/heads/import/beta112-120-cloud
if ($LASTEXITCODE -ne 0) { throw 'Проверьте, не занято ли имя ветки import/beta112-120-cloud.' }
git merge-base --is-ancestor d419c52 import/beta112-120-cloud
if ($LASTEXITCODE -ne 0) { throw 'В импортированной ветке отсутствует d419c52.' }
git log --oneline 4f8216b..import/beta112-120-cloud
git worktree add ../watchlist-beta112-120 import/beta112-120-cloud
~~~

Для автономного APK сначала соберите движок в Linux x86-64 или WSL2. Версии инструментов, параметры сборки и инструкция для тестового запуска приведены в [Beta 112 Native Cinema](BETA112-NATIVE-CINEMA.md). В Windows запустите `python android/build_native.py --torrserver C:\path\to\engine-output` из импортированной рабочей копии. Для сборки требуются JDK 17 или 21, Node.js, Python и Android SDK 35.
