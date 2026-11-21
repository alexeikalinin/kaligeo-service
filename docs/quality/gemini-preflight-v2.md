# Metadata Gemini и пригодность предварительной проверки

21 ноября 2026. Локальная реализация; реальные API, staging и production не вызывались.

## Gemini

Ранее адаптер сохранял finish reason/token usage, но не передавал `modelVersion` и `responseId` в responseMetadata. `resolvedModel` неизбежно оставался null даже при наличии идентификатора в payload, что блокировало сравнения панелей с Gemini по reported-model-v1.

Установленный `@google/generative-ai` сохраняет исходный REST JSON и добавляет к нему helpers (`response.json()` → `addHelpers(responseJson)`), однако его тип GenerateContentResponse не описывает два документированных поля. Без замены SDK/модели добавлено строгое чтение этих полей как unknown; общий responseMetadata принимает только непустые строки. Нет fallback на запрошенный alias, model name в request или сегодняшнюю конфигурацию.

Документация: [GenerateContentResponse](https://ai.google.dev/api/generate-content), [официальные определения Google SDK](https://googleapis.github.io/js-genai/release_docs/classes/types.GenerateContentResponse.html). Поля modelVersion/responseId просмотрены 21 ноября 2026. Это не доказательство, что каждый реальный аккаунт/модель всегда вернёт оба поля.

Тесты используют настоящий установленный SDK с замокированным HTTP: поля проходят SDK → адаптер → preflight и модельный gate. Одинаковые сообщённые версии совместимы при прочих одинаковых условиях; изменившаяся/отсутствующая версия не сравнивается. Старым наблюдениям версия не дописывается; для них динамика остаётся N/A. Идентификатор-алиас по-прежнему не гарантирует неизменность весов.

## Preflight

Раньше проверка вызывала `query()` и считала непустой текст достаточным успехом, тогда как основной аудит использовал queryMeasured/responseEligibility. Провайдер мог пройти предварительную проверку и затем систематически не проходить реальное измерение.

Теперь preflight:

- использует queryMeasured и ту же responseEligibility, что основной путь;
- не оплачивает вызов адаптера без structured measurement support;
- отклоняет unknown/truncated/filtered/tool-call; сохраняет различие фильтрации и обычного пустого ответа;
- отдельно сообщает пригодность ответа и наличие provider-reported model ID; отсутствие ID не маскируется и не запрещает самостоятельный пригодный discovery-ответ;
- не объявляет предварительный одиночный ID доказательством совместимости будущих аудитов;
- получает запрошенную модель и параметры из measurementConfig, а не дублирующего списка MODELS;
- версионирует политику `preflight-measured-v2`; fingerprint включает политику/конфигурацию/промпты, cache без новой пригодности не переиспользуется;
- сохраняет timeout/AbortSignal, metering и редактирование ошибок без сырого provider body.

Текст-only внешний relay без metadata по-прежнему не является полным измерением. [Отдельный relay-parser](relay-metadata-v3.md) поддерживает flat и нативный envelope, но сам не меняет внешний сервер.

## Проверки текущего цикла

**864 теста / 118 файлов прошли**, 4 browser-only случая пропущены обычным runner (сам renderer не менялся). Отдельно **12/12 PostgreSQL integration tests** на пустой disposable loopback postgres:16; последний сценарий проверяет revision CAS покрытия панели и отказ по устаревшему source scope. TypeScript, ESLint изменённых файлов и diff whitespace clean. Временная БД удалена; реальные AI/relay, deployment и почта не запускались.
