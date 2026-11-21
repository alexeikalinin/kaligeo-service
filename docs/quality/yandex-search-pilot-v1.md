# Yandex generative Search API: отдельный операторский пилот

Реализовано локально 21 ноября 2026. Реальные API, production, деплой и consumer-интерфейсы в этом блоке не запускались.

## Объект измерения

Новые `YANDEX_SEARCH_BE_RU` и `YANDEX_SEARCH_RU_RU` используют `POST https://searchapi.api.cloud.yandex.net/v2/gen/search`. Это отдельный сервис поиска с генеративным ответом. Обычные адаптеры YANDEXGPT и ALISA, их relay и девять production Platform enum не менялись. Соответствие Поиску с Алисой и приложению Алиса не установлено.

| Пресет | Поисковый тип | Запрошенный язык документов | Фактическая геолокация |
|---|---|---|---|
| YANDEX_SEARCH_BE_RU | SEARCH_TYPE_BE, доменный контекст yandex.by | ru | неизвестна |
| YANDEX_SEARCH_RU_RU | SEARCH_TYPE_RU, доменный контекст yandex.ru | ru | неизвестна |

Тип поиска не является координатами пользователя и не доказывает локальную персонализацию. `requestedLocale` описывает намерение оператора; поиск фильтруется по языку документов, но язык и локализация ответа не объявляются подтверждёнными. Исходный вопрос не переводится и не переписывается: оператор должен выбрать релевантную утверждённую панель.

## Контракт запроса

- `getPartialResults=false`: один синхронный конечный JSON-ответ.
- `enableRichStructuredAnswer=true`, `fixMisspell=false`, `enableNrfmDocs=false`.
- `searchFilters=[{lang:"ru"}]`; `site`, `host`, `url` не передаются, поиск не ограничивается сайтом клиента.
- Одна ROLE_USER реплика без истории. GenSearch не имеет роли system; общий AUDIT_SYSTEM_PROMPT **не отправляется** и `measurementSystemPrompt` возвращает пустую строку. Нельзя добавлять системную инструкцию к пользовательскому вопросу и выдавать его за прежнюю панель.
- Документированный метод не позволяет выбрать модель, temperature, лимит генерации или storage mode. Эти значения в конфигурации — `null`/unsupported. Адаптер не отправляет выдуманные model/max_tokens/system/store поля.
- Provider-managed model label используется только в журнале оценки затрат; это не имя фактической модели. `resolvedModel`, response ID и токены остаются null, поскольку их нет в документированном GenSearch response.

Нужны отдельные `YANDEX_SEARCH_API_KEY` и `YANDEX_SEARCH_FOLDER_ID`. Relay credentials не используются. Авторизация — Api-Key; доступ проверяет провайдер. Значения ключей не сохраняются в ответах, логах ошибок или тестовых fixtures. Флаги поиска, явный бюджет, approvals и journal migration остаются обязательными условиями общего `runSearchPilot`.

Пилот доступен через уже существующую операторскую задачу:

```json
{"jobId":"<completed-approved-audit-id>","platform":"YANDEX_SEARCH_BE_RU","trial":0}
```

Он использует тот же неизменяемый план, отдельный search runKey, не более пяти утверждённых вопросов и явные trial=0/1/2. Общий AI score и QueryResult основного аудита не заменяются. Резервная оценка $0.10 за новый запрос является ограничителем оценочного бюджета, а не тарифом Yandex или счётом. Tokens/cost провайдером не сообщены; фактическая стоимость не вычисляется из имени неизвестной модели.

## Что сохраняет парсер

1. `message.content` принимается только для ROLE_ASSISTANT.
2. `searchQueries` с непустыми text являются свидетельством поисковых запросов; reqId сохраняется, если присутствует. Одного ответа или списка URL недостаточно, чтобы объявить поиск выполненным.
3. Все валидные HTTP(S) URL из `sources` сохраняются как наблюдаемые поисковые страницы. Native citations образуют только источники с **явным `used=true`**. `used=false` не повышает citation rate. Текстовые URL не превращаются в native citations.
4. Если sources отсутствуют, used не определён, URL недопустим или для одного URL противоречивые used-флаги, citations неизвестны (`undefined`), а не пустой список с нулевой частотой. Явный пустой массив или только явные used=false допускают известный пустой набор.
5. В API нет аннотаций с границами текста: start/end/message ID остаются null. Парсер не выдумывает claim→source связь из маркеров `[1]`. `used=true` — заявление провайдера об использовании, а не независимая проверка истинности.
6. `isAnswerRejected` и `problematicAnswer` отделяются как refusal/filtered. Неизвестные типы этих флагов не становятся нормальным ответом. Сохраняются диагностические isBulletAnswer, hints и fixedMisspellQuery; предупреждения не переводятся в статус по текстовым эвристикам.

У GenSearch нет документированного token finish reason. Пригодность законченного ответа выводится из запрошенного синхронного полного JSON-режима и непустой assistant-реплики; `finishReason` и providerResponseStatus остаются null. Это отдельная версия политики `yandex-gen-search-final-json-v1`, а не приписывание API чужих OpenAI terminal codes. JSON parse error, массив/NDJSON вместо конечного объекта, пустой/чужой role или отсутствие поисковых запросов не дают пригодное поисковое измерение. Raw diagnostics сначала сохраняются общим journal; показатель видимости не заменяется нулём при ошибке.

Фактическая версия модели неизвестна. Общая политика reported-model-v1 не допускает сравнение таких точек как доказанную динамику даже при одинаковом поисковом типе. Одноразовые независимые mention/citation показатели относятся только к полученной панели.

## Частота и повторная доставка

Адаптер не делает автоматических retries. Ошибки HTTP возвращаются только с кодом, без private error body. AbortSignal действует и во время ожидания слота, и на fetch. Process-local pacing оставляет минимум 1100 мс между стартами Yandex-вызовов; обычный операторский обход вопросов последовательный.

Это не распределённый лимитер аккаунта: разные worker-процессы могут делить одну квоту. До live-пилота следует ограничить Yandex operator concurrency и проверить действующие квоты. Нельзя скрыто ретраить 429 и объявлять несколько списаний одной пробой. Повторная доставка одного plan/run/trial использует общий journal cache; новый trial задаётся явно.

## Проверки и оставшиеся ограничения

Добавлены mocked тесты парсера, REST body/auth/signal, неизвестной модели, роли, rejection/safety flags, source-used provenance, domain contexts, отсутствия system prompt, ошибок без retry и прерывания ожидания. Общие measureResponse/searchPilot тесты подтверждают независимый runKey и использование Yandex registry. Тесты не обращаются к реальному ключу или Yandex.

Live доступность folder/key, квоты между worker-процессами, реальные поля payload, поддержка всех параметров в конкретном аккаунте, локализация и сравнение с Поиском с Алисой остаются непроверенными. Поисковый критерий G2 нельзя закрыть этим локальным адаптером.

Официальные источники, просмотрены 21 ноября 2026:

- [GenSearch REST reference](https://aistudio.yandex.ru/en/docs/search-api/api-ref/GenSearch/search): поля request/response, searchType, used, searchQueries и отсутствие selectable model.
- [Generative response concepts](https://aistudio.yandex.ru/en/docs/search-api/concepts/generative-response): синхронный полный режим, область поиска и отсутствие обязательных response fields.
- [Generative search operation](https://aistudio.yandex.ru/en/docs/search-api/operations/generative-search): авторизация, роль/permission, поведение optional search scope и пример синхронного вызова.
