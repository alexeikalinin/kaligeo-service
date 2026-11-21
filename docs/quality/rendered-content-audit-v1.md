# Ограниченное сравнение исходного и JavaScript DOM

Локальная реализация 21 ноября 2026. Отдельная operator opt-in задача `rendered-content-audit`; production, внешний staging и реальные клиентские страницы в этой работе не запускались.

## Контракт и запуск

Новый snapshot-ключ `renderedContentAudit`, версия `rendered-content-v1`. Общие notes доступны через `renderedAuditNotes(snapshot)` из `lib/analysis/rendered-content-audit.ts`. Обычный HTTP/robots/canonical аудит сохранён и не заменён новым режимом.

Payload оператора:

```json
{"jobId":"<audit-id>","urls":["https://example.com/","https://example.com/service","https://example.com/product"]}
```

Требуется `RENDERED_CONTENT_AUDIT_ENABLED=true`. Указываются от одного до трёх различных URL того же origin, что websiteUrl аудита; query/fragment и credentials запрещены. Состав выбирает оператор: например, главная, ключевая категория/услуга и продукт/страница доказательств. Это не автоматическое подтверждение репрезентативности всех шаблонов сайта. Результат сохраняется отдельным атомарным JSON merge с CAS по websiteUrl, не изменяя GEO-score, ответы AI и результаты основного аудита.

Browser runtime и executable никогда не принимаются из payload. В deployment нужно отдельно предоставить установленный Playwright/Chromium runtime и задать только в окружении:

- `GEO_RENDERER_MODULE=playwright` (или абсолютный путь к предоставленному оператором модулю совместимого Playwright).
- Необязательный `GEO_RENDERER_EXECUTABLE` — путь к совместимому Chromium. По умолчанию используется браузер выбранного runtime.

Зависимость Playwright не добавлена в package.json проекта. На worker без runtime capture возвращает unknown с явным пояснением. Нельзя включать флаг, считая наличие локального cached runtime доказательством готовности production. Нужна упаковка браузера и отдельная staging-проверка его sandbox/runtime/OS-ограничений.

## Как получены наблюдения

1. Исходный HTML загружается существующим `fetchPublicPage`: только public HTTP(S), DNS проверяется и IP закрепляется на каждом hop, без cookies/авторизации. Сохраняются URL/final URL, время, HTTP status/content type, SHA-256 исходного HTML, размеры и извлечённые признаки.
2. До запуска браузера можно загрузить максимум шесть same-origin classic JS/CSS ресурсов. Ограничены и успешные, и неуспешные попытки. Каждый redirect проверяется на тот же origin **до** нового соединения; параметр allowedOrigin добавлен как необязательный третий аргумент безопасного fetch, остальные вызовы не изменены.
3. Общий лимит исходного HTML/ресурсов — 2 MB, ресурс — до 500 KB, fetch phase — 45 секунд плюс уже начатый ограниченный fetch. Исходный HTTP fetch имеет собственные лимиты времени, bytes и redirect hops. Ресурсы с неожиданным MIME/encoding или размером не исполняются.
4. Запускается свежий sandboxed Chromium. Исходный baseline извлекается отдельным JavaScript-disabled offline context. Rendered snapshot извлекается тем же DOM-extractor после JS. Это не сравнение regex/entity-decoded строки с browser DOM: numeric/hex/named HTML entities, noscript/template фильтруются одинаково. Regex helper применяется только к предварительной source-диагностике до browser capture; при отказе браузера нет rendered comparison.
5. Сравниваются title, H1, эвристически извлечённый текст, canonical, robots/googlebot meta и количество/JSON-синтаксис JSON-LD. Число символов — наблюдение, не качество контента. JSON-синтаксис не означает полную Schema.org validation. Text snapshot ограничен 1M символов; достижение лимита помечается partial.

## Ограничение сети и исполнения

Браузер не открывает пользовательский URL напрямую. Он получает подготовленный HTML через setContent. Дополнительно действуют:

- Отдельный свежий контекст без пользовательского профиля, cookies/авторизации, downloads и permissions; service workers заблокированы.
- Offline mode, все HTTP requests abort, WebSocket route закрывается без connectToServer.
- Локальный ephemeral deny-all proxy без forwarding, в том числе для loopback; DNS prefetch/background networking отключены; WebRTC non-proxied UDP запрещён.
- Строгая CSP: connect/frame/child/worker/object/form/base запрещены, скрипты допускаются только inline elements; JavaScript URLs и event-handler attributes запрещены отдельными script-src/script-src-attr.
- До страницы устанавливаются immutable отключения RTCPeerConnection, WebTransport, Worker/SharedWorker и window.open. Новые страницы немедленно закрываются.
- Meta refresh удаляется и помечается как ограничение. Любая наблюдаемая frame navigation закрывает capture и не допускается как rendered evidence. Попытки file/data/javascript/chrome navigation проверены локальными тестами; приватный тестовый файл-маркер в результат не попал. Дополнительный поиск navigation-capable code — только консервативная маркировка partial, не самостоятельная security boundary.
- Inert JSON/data scripts не превращаются в JS. Module/nomodule, внешние async/defer/integrity scripts не исполняются с изменённой семантикой: исключаются либо остаются inert и отражаются как ограничение. Не поддержаны module imports, API-driven hydration, сторонние assets, cookies и нормальная сетевая session браузера.

Это ограниченный диагностический runtime, а не эквивалент обычного browser session, Googlebot или AI-crawler. Исполнение произвольного public JS всё равно требует production sandbox и OS-level resource controls; эта работа не объявляет проверенным контейнерный egress/memory/CPU policy на worker. Браузерные операции имеют timeout, завершение browser server и fallback kill; недоступность возвращает unknown, а не «контента нет».

## Статусы

- `observed`: исходный и JS DOM получены в описанном ограниченном runtime без обнаруженных исключений.
- `partial`: DOM получен, но обнаружены заблокированные ресурсы/сеть, неподдерживаемые execution attributes, navigation-capable code, ошибки JS или лимиты. Это не полная загрузка страницы.
- `unknown`: runtime/fetch/HTML недоступен, timeout, запрещённая навигация или capture failed. Нет нулевой оценки и вывода об отсутствии контента.

Изменение текста/метаданных после JS — повод адресной проверки страницы. Оно не доказывает индексирование, причину отсутствия бренда или рост цитирований после исправления.

## Проверки

Focused default suite:

```sh
npx vitest run tests/unit/rendered-audit-task.test.ts tests/unit/rendered-content-audit.test.ts tests/unit/public-page-transport.test.ts tests/unit/public-page-fetch.test.ts
```

Реальный browser fixture включается только явно предоставленным установленным runtime:

```sh
GEO_RENDERER_TEST_RUNTIME='<absolute-path-to-installed-playwright/index.js>' npx vitest run tests/unit/rendered-content-audit.test.ts
```

В этой сессии использован уже имевшийся cached Playwright 1.61.1/Chromium, без установки зависимости. Fixtures подают локальные HTML/JS через test fetch seam, не обращаются к внешним сайтам или AI. Проверены реальные DOM mutations title/H1/text/robots/canonical/JSON-LD; блокировка HTTP/WS/worker/RTC попыток; file navigation на безвредный temporary marker; data/javascript/chrome navigation; отсутствие ложных JS-delta при HTML entities. Отдельно проверены same-origin asset redirect до нового DNS/connect и runtime-отсутствие/лимиты/выбор URL/task flag/CAS.

**Критерий G6 о репрезентативном source-vs-JS аудите в полном live-контексте целиком не закрыт.** Реальный browser code и операторский путь реализованы локально, но runtime ограничен и нет пилота репрезентативности на реальных сайтах. Browser packaging/staging, full rendering unsupported pages и human review остаются отдельными проверками.


Официальные API-описания: [BrowserContext offline/routes/serviceWorkers](https://playwright.dev/docs/api/class-browsercontext), [WebSocket routing](https://playwright.dev/docs/api/class-websocketroute), [BrowserType launchServer/sandbox](https://playwright.dev/docs/api/class-browsertype). Offline emulation сама по себе не гарантирует блокировку WebRTC; поэтому она не используется как единственная сетевая граница.
