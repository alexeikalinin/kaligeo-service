# Пригодность AI-ответов v2

Дата: 20 ноября 2026. Статус: локальный код, без live-запросов и production-включения.

## Исправленная проблема

v1 преобразовывала любой finishReason, кроме известных limit-значений, в truncated=false. Неизвестный reason и фильтрация могли выглядеть как полный ответ. v2 использует явные таблицы для OpenAI-compatible, Claude, Gemini, Yandex и GigaChat. Отсутствующее/новое значение остаётся unknown. Tool call/paused turn не является полным текстовым ответом. Пользовательский stop sequence не запрашивается и не трактуется автоматически как полное завершение.

В metadata добавлены completionStatus (normal/truncated/refusal/filtered/tool_call/unknown) и filterReason, сохранены исходный finishReason, доступные model/request ID/response ID/usage. Сигнал token limit сохраняется даже при одновременном refusal. Отсутствие признака отказа не означает доказанного отсутствия смыслового отказа в тексте.

## Политика метрик

- Упоминания: непустой normal или явно отмеченный API refusal без обрезания. Refusal — наблюдаемый ответ, не рекомендация и не сетевой сбой. Смысловое распознавание отказов, не обозначенных API, ещё требует отдельной проверки.
- Citations и рекомендации: normal с непустым текстом; refused/filtered/truncated/tool-call/unknown не допускаются. Нет пригодной полной панели — N/A, не доля по удобно отобранным ответам.
- Пустые/непригодные структурированные ответы можно сохранить в journal как diagnostic COMPLETED: это завершение получения raw response, а не успешное покрытие вопроса. В QueryResult они не попадают и не завершают основной аудит. Сетевые ошибки остаются failed attempts.
- Повторные пробы используют тот же признак качества; filtered/tool-call/unknown не считаются валидными лишь из-за truncated=false. Старые v1 записи не получают выдуманный completionStatus; новая конфигурация имеет другой hash.

## Адаптеры и параметры

queryMeasured реализован для всех девяти адаптеров. Строковый query сохранён для совместимости внутренних потребителей. Отдельный короткий мониторинг пока использует старый строковый путь — это следующий блок, не закрытая часть данного выпуска.

maxOutputTokens и явно заданная temperature находятся в MEASUREMENT_CONFIG и используются самими запросами; null temperature означает «не отправлена, default провайдера не установлен нами», не температуру 0. Они входят в паспорт api-modes-v2; responsePolicyVersion=provider-completeness-v2.

OpenAI/DeepSeek/Grok читают choices.finish_reason и доступные IDs/usage; Claude — stop_reason и все текстовые блоки; Gemini сохраняет promptFeedback.blockReason, даже если SDK запрещает text(); Perplexity сохраняет distinction missing/empty citations. GigaChat читает finish_reason, blacklist — filtered.

Yandex/YandexGPT Lite работают через отдельный relay, исходники которого здесь не найдены. Адаптер читает только реально предоставленные text, status, modelVersion и usage, не подставляет requested model как resolved. Если relay отдаёт только `{text}`, статус unknown и новый полный аудит не завершается. До rollout нужно проверить/обновить relay, чтобы он прозрачно возвращал исходный upstream status/modelVersion; внешний relay этим изменением не обновлялся. Не подставлять FINAL для совместимости и не считать HTTP 200 доказательством полного ответа.

Изменение параметров требует нового baseline вместо смешивания платных ответов разных режимов. Контроль смены фактической resolved model между датами и весь путь мониторинга ещё предстоит завершить.

## Источники проверки значений

- [Gemini GenerateContentResponse и finish reasons](https://aistudio.google.com/api-reference/generate-content).
- [Claude stop reasons](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons).
- [GigaChat ограничения и blacklist](https://developers.sber.ru/docs/ru/gigachat/limitations), [API](https://developers.sber.ru/docs/ru/gigachat/api/reference/rest/post-chat).
- [Yandex пример upstream статуса](https://aistudio.yandex.ru/en/docs/ai-studio/operations/generation/async-request).
- OpenAI-compatible: enum установленного SDK `node_modules/openai/resources/chat/completions/completions.d.ts`; новые/несовместимые значения остаются unknown. Это не подтверждение идентичности семантики всех compatible-провайдеров.

Тесты используют mocked SDK/fetch и проверяют статусы, отсутствие metadata, refusal+length, safety, empty citations, параметры запроса, unknown relay и применение правил при расчёте. Реальное соответствие payload relay/провайдеров проверяется отдельным live/staging gate.
