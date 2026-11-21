# Совместимость metadata YandexGPT/Lite relay

Локальный блок 21 ноября 2026. Исходник внешнего relay-сервера в репозитории не найден: поиск по relay filenames, X-Relay-Secret и native completion endpoint обнаруживает только клиентские адаптеры. Содержимое vault/ключей не читалось. Внешний relay не обновлялся и не вызывался.

## Реализовано

Общий `lib/ai-clients/relay-metadata.ts` используется обоими адаптерами `yandexgpt.ts` и `alisa.ts`. Поддерживаются три явно различимых формы:

1. Существующая нормализованная relay-форма: `{text,modelVersion,status,usage:{prompt_tokens,completion_tokens}}`.
2. Нативный REST CompletionResponse: `{alternatives:[{message:{role:"assistant",text},status}],modelVersion,usage:{inputTextTokens,completionTokens}}`.
3. Тот же нативный ответ внутри `{result:...}` для relay, который сохраняет envelope.

Для native формы принимается ровно одна альтернатива. Роль должна быть assistant. Несколько альтернатив, конфликтующие normalized/native envelopes и ошибочная роль не приводят к выбору «удобного» первого варианта. Tool content не превращается в обычный текст ответа.

- `modelVersion` читается только из ответа. `modelUri`, запрошенная модель и текущий config не становятся resolvedModel.
- Полный ответ устанавливается только по документированному terminal status. HTTP 200 и непустой text этого не доказывают. Partial/новый неизвестный status остаются unknown; token truncation/filter/tool status не считаются обычным полным ответом.
- REST int64 token counters могут быть строками. Принимаются только неотрицательные safe integers; null/boolean/пустая строка/дроби/overflow не превращаются в 0.
- `requestId` — фактически полученный x-request-id HTTP-заголовок relay. Это не выдуманный Yandex response ID; responseId остаётся null.
- AbortSignal передаётся в fetch. Клиенты не добавляют retries. HTTP error body больше не попадает в exception: возвращаются название подключения и статус; приватные детали upstream не распространяются в логи/диагностику.
- Старые необоснованные комментарии о consumer Алисе/особом разговорном поведении и региональных обходах удалены. ALISA остаётся техническим ключом YandexGPT Lite relay, а не проверкой пользовательского приложения.

## Что нужно от внешнего relay

Предпочтительно передавать нативный JSON CompletionResponse целиком, включая alternatives[].message, alternatives[].status, usage и modelVersion. Если используется normalized форма, text/status должны относиться к одной и той же выбранной альтернативе; usage/modelVersion должны быть реальными полями provider response. Отсутствующие данные нужно пропускать или оставлять null, а не конструировать из запроса.

Relay, возвращающий только `{text:"..."}`, по-прежнему даёт completionStatus=unknown, truncated=null, resolvedModel=null. Новый клиент не делает такую интеграцию пригодной за счёт ослабления проверки. После согласования нового ответа внешнего relay нужны отдельная deployment-проверка и реальный pilot. Для полноты/динамики нужно подтвердить upstream status/modelVersion; клиентская совместимость сама по себе этого не доказывает.

## Основание и проверки

[Официальный REST CompletionResponse](https://aistudio.yandex.ru/en/docs/ai-studio/text-generation/api-ref/TextGeneration/completion) просмотрен 21 ноября 2026: в нём описаны alternatives[].message/status, modelVersion и строковые int64 usage counters. Existing legacy normalized enum spellings сохраняются общей policy для обратной совместимости. Нативный ALTERNATIVE_STATUS_TOOL_CALLS распознаётся как tool_call локальным relay parser; status не выводится из текста.

Focused проверка: `npx vitest run tests/unit/relay-metadata.test.ts tests/unit/provider-response-metadata.test.ts tests/unit/response-quality.test.ts` — **49/49 passed, 3 files**. Сценарии включают обе нативные формы, normalized payload, terminal/partial/filter/tool statuses, malformed counters/roles/envelopes, отсутствие metadata, AbortSignal, оба реальных adapter entrypoints и redacted HTTP failure без повторного fetch. AI/relay network замокированы. TypeScript/ESLint изменённых файлов и diff whitespace clean.

Новых таблиц, SQL или production flags не требуется. Root отдельно согласует preflight с quality policy и исправляет Gemini metadata; этот блок не закрывает live/staging gate и не свидетельствует об изменении внешнего сервера.
