# Выпуск подписанного реестра Watchlist

У владельца релиза ожидаются два отдельных ключа P-256 для STAGING и production и раздельные HTTPS-адреса. Генерируйте ключ на доверенном компьютере и храните закрытую часть в хранилище владельца. В JSON сборки APK включаются только публичные координаты JWK. Доступ к публикации файлов и право подписания можно выдать разным людям.

Пример шаблона STAGING. Подставьте адрес тестового статического каталога на своём домене и координаты публичного ключа.

~~~json
{"url":"https://catalog.example.org/watchlist/staging/registry.json","channel":"staging","keys":[{"id":"staging-01","publicKey":{"kty":"EC","crv":"P-256","x":"<public X>","y":"<public Y>"}}]}
~~~

Схема полезной нагрузки описана в [Media Provider Engine 2.0](BETA120-PROVIDER-REGISTRY.md). Добавьте поле `"channel":"staging"`. Номер первой версии равен 1. Каждый следующий выпуск должен иметь больший номер и опираться на предыдущий подписанный файл.

~~~bash
node tools/prepare-provider-release.cjs staging-public.json payload.json staging-01 /secure/registry-signing.pem ./out-v1
node tools/prepare-provider-release.cjs staging-public.json payload-v2.json staging-01 /secure/registry-signing.pem ./out-v2 ./out-v1/registry.json
~~~

Команда проверяет новый выпуск тем же валидатором, что используется внутри APK. В выходном каталоге только подписанный JSON, неизменяемая копия с номером, контрольные суммы и метаданные выпуска. Сборка тестового APK читает конфигурацию из `WATCHLIST_PROVIDER_REGISTRY_CONFIG`. STAGING-сборка отклоняет конфигурацию production.

После разрешения на публикацию запустите на доверенном сервере `node tools/install-provider-release.cjs staging-public.json ./out-v2 /srv/watchlist-staging/registry`. Укажите существующий каталог, соответствующий URL конфигурации. Утилита проверяет подпись и контрольную сумму, сохраняет неизменяемый архив `registry-vN.json` и атомарно подменяет `registry.json`. Она не вызывает сетевых команд, а серверу нужен только публичный ключ. Ответ должен иметь `Content-Type: application/json`, подходящий CORS и короткий срок HTTP-кэша. В текущем цикле подготовлены файлы и процедура сборки. Публичный STAGING и производственный адрес не изменялись.

Для ротации добавьте публичный ключ в доверенный набор при выпуске APK, пока старый ключ ещё действует. После распространения APK можно изменить `keyId` и подписывать новые версии вторым ключом без пересборки. При компрометации потребуется новый APK с удалением скомпрометированного ключа из доверенного набора. Канал внутри подписанного JSON и ID ключа проверяются независимо.

В клиенте сохранены две версии, принятые после проверки подписи. При повреждении основной записи восстанавливается резервная. Просроченная проверенная версия продолжает задавать нижнюю границу номера, а источники берутся из встроенного каталога. Экран «Поставщики и диагностика» показывает статус проверки и размер применяемого индекса.

Каталог по умолчанию дополнен полными фильмами с лицензией CC BY 4.0. Для четырёх вариантов 480p получен HTTP 206 и подтверждена сигнатура WebM.

- [Glass Half](https://commons.wikimedia.org/wiki/File:Glass_Half_-_Blender_Open_Movie-full_movie.webm)
- [The Daily Dweebs](https://commons.wikimedia.org/wiki/File:The_Daily_Dweebs_-_Blender_Open_Movie-full_movie.webm)
- [Coffee Run](https://commons.wikimedia.org/wiki/File:Coffee_Run_-_Blender_Open_Movie-full_movie.webm)
- [Wing It!](https://commons.wikimedia.org/wiki/File:WING_IT%21_-_Blender_Open_Movie-full_movie.webm)

## Beta 140 — пробный выпуск в локальный каталог

Выполните `prepare-provider-release.cjs` и `install-provider-release.cjs` с временной локальной папкой вместо веб-каталога. Сверьте SHA‑256 публикуемого `registry.json` с `release.json`. Подпишите следующий выпуск и повторите установку с тем же публичным конфигом. При повреждении активной копии на хосте установщик сверяет последний подписанный архив и восстанавливает его из идентичного выпуска либо принимает следующий подписанный выпуск. Более старая версия отклоняется. Проверки подписи, канала, архива и восстановления выполняет `node --test tests/provider-registry.test.cjs` на временных файлах.

Для источника с подтверждёнными редактором временами можно добавить `"segments":{"intro":{"startMs":15000,"endMs":65000},"credits":{"startMs":1230000,"endMs":1320000}}`. Времена привязаны к точной версии файла. Android показывает пункт в меню «Видео» только внутри диапазона, допускающего перемотку. Конец титров должен попадать в последние 15 секунд файла. Пустые и недопустимые метки пропускаются. Для первого физического теста подготовьте подписанный пример с известными временными отметками.

Добавлены WebM-версии 480p. Для каждого файла получен HTTP 206 и проверена сигнатура контейнера.

- [Caminandes: Llama Drama, CC BY 3.0](https://commons.wikimedia.org/wiki/File:Caminandes-_Llama_Drama_-_Short_Movie.ogv)
- [Sprite Fright, CC BY 4.0](https://commons.wikimedia.org/wiki/File:Sprite_Fright_-_Blender_Open_Movie-full_movie.webm)
- [Charge, CC BY 4.0](https://commons.wikimedia.org/wiki/File:Charge_-_Blender_Open_Movie-full_movie.webm)
