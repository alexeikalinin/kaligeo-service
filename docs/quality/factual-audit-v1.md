# Реестр фактов, ручная оценка утверждений и поддержки источником

Локальная реализация, 21 ноября 2026. Новые API-провайдеры, семантические AI-вызовы, production и миграции этим блоком не запускаются.

## Объект проверки

Реестр относится к конкретному AuditJob и утверждённой бизнес-карте. Факт имеет стабильные fact ID/entity ID/predicate, неизменяемую версию значения, срок применимости, точную выдержку из сохранённого источника и отдельное явное одобрение оператора. Новая версия добавляется; старое значение и история не переписываются.

Утверждение вручную регистрируется из реального сохранённого ответа: kind/id ответа, платформа, исходный вопрос, trial/runKey, дата и её происхождение, SHA-256 полного текста, точная цитата и start/end. Для journal используется observedAt; для legacy QueryResult — дата сохранения проекции с явной меткой projection-recorded-time, а не придуманная дата генерации модели. Источник ответа ищется с jobId: ID другого аудита не даёт доступа к его содержимому.

Реестр не генерирует факты или утверждения автоматически. Зачёт correct/contradicted/unresolved, а также supported/contradicted/unresolved для источника — отдельные входные решения оператора с именем проверяющего, обоснованием и humanAttestation=true. Это декларация оператора, не техническое доказательство личности/независимости человека. Код не превращает совпадение строк или оценку агента в независимый human gold set.

## Операторский workflow

Новая ручка: GET/POST `/api/report/<id>/facts`. Она доступна только по admin_session, проверенному через ADMIN_SESSION_TOKEN; общий report token и клиентский доступ не дают права читать или менять реестр. По умолчанию выключена: нужен явный FACTUAL_AUDIT_ENABLED=true. POST требует тот же Origin, что у приложения. GET — private/no-store. При чтении заново проверяются текущая утверждённая бизнес-карта и все связанные исходные ответы; метрики не восстанавливаются на веру из сохранённого review.

Все POST содержат revision последнего GET/POST. Допустимые операции:

1. `capture-source`: URL публичной HTTP(S)-страницы. Сервер выполняет bounded fetch через существующую DNS-pinned SSRF-защиту, с max 100000 bytes и ограниченными редиректами. Успешный HTML/text преобразуется в сохранённый текст; записываются requested/final URL, время, HTTP/content-type, hash исходного body и текст/hash извлечения. JavaScript не выполняется. Источник не считается семантически истинным только потому, что успешно скачан.
2. `draft-fact`: factId/entityId/predicate/value, sourceId и точный sourceQuote из сохранённого текста, validFrom/validUntil. Сущность должна быть supported и входить в утверждённый scope. Стабильный fact ID не может менять сущность или predicate. Первая версия 1; последующие добавляются автоматически.
3. `approve-fact`: точные factId/factVersion, reviewerName, rationale, humanAttestation=true. Черновой факт не участвует в зачёте и не может быть основанием registered claim.
4. `register-claim`: factId/factVersion, answerKind (`observation` или `query-result`), answerId, точный quote/start/end. Текст и provenance загружаются сервером; hash не принимается на веру из payload. Факт должен быть одобрен и применим на дату сохранённого ответа. Повтор одного span/fact version не создаёт второе утверждение.
5. `review-claim`: claimId, verdict correct/contradicted/unresolved плюс имя, обоснование и декларация ручной оценки. Сервер повторно проверяет неизменность текста и provenance ответа. Новое решение добавляется в историю; в метрике используется последнее.
6. `review-source-support`: claimId/sourceId/sourceQuote, verdict supported/contradicted/unresolved и те же поля ручной оценки. URL должен быть реально связан с этим конкретным ответом и присутствовать как в frozen provenance утверждения, так и в текущем сохранённом ответе. Совпадения домена недостаточно. Точный sourceQuote должен присутствовать в скачанном тексте.

Пример тела ручной оценки (revision/claimId брать из предыдущего ответа API):

```json
{
  "operation": "review-claim",
  "revision": 4,
  "claimId": "<registered-claim-id>",
  "verdict": "unresolved",
  "reviewerName": "<operator-name>",
  "rationale": "Утверждение неоднозначно и требует проверки актуальных условий компании.",
  "humanAttestation": true
}
```

Операции не удаляют исходные ответы и не меняют общий score, sourceEvidence.claimVerified, рекомендации или позиции. Наличие source-support review не превращает text_url в native citation: исходный origin сохраняется. Один URL, присутствующий в нескольких обновлённых captures, не раздувает число рассмотренных пар: используется последнее решение для claim–URL.

## Хранение и конкурентные изменения

Ключ `analysisSnapshot.factualAudit`, version=factual-audit-v1. В нём revision, businessMapHash, sources/facts/factApprovals/claims/reviews/sourceReviews/events. Массивы ограничены по размеру; общий сохранённый source text ограничен 500000 символами. POST payload ограничен 30000 символами; source text не передаётся пользователем как будто сервер его скачал.

Запись — атомарный jsonb_set только ключа factualAudit, с revision CAS, статусом COMPLETED, точным businessMap JSON и актуальным approved map hash. Поля соседних этапов snapshot не заменяются. Stale revision или отозванное/конкурентное изменение approvals дают 409. После изменения утверждённого business scope старый реестр сохраняется; нельзя тихо перепривязать его к другой карте. Для нового scope нужен новый аудит.

При одобрении более новой версии факта её период применимости учитывается при оценке старых связок. Изменение адреса в будущем не отменяет верность прошлого ответа. Если новая версия ретроспективно заменила факт на дату ответа, старая привязка помечается stale и не участвует в условной accuracy; требуется новое зарегистрированное утверждение против применимой версии.

## Метрики и знаменатели

`factualMetrics` — низкоуровневый расчёт по уже проверенному реестру. Публичный `factualMetricsForSnapshot(snapshot, answers?)` из lib/analysis/fact-metrics.ts возвращает только безопасную сводку или null: проверяет map hash/approval и актуальные ответы, без которых accuracy не публикуется. `factsNotes(snapshot)` без текущих ответов даёт N/A/provenance-unverified, а не старую цифру. Для серверных отчётов `factualReportContext(jobId,snapshot)` из lib/facts/service.ts job-scoped загружает все связанные QueryResult/MeasurementObservation и возвращает только `{metrics,notes}` без raw source captures, имён проверяющих, их обоснований и административных событий.

GET/POST операторской ручки могут возвращать приватную историю отдельно от safe summary. Read-side status stale-scope/unverified-answers/stale-answers делает metrics=null; изменение/удаление текста, платформы, вопроса, времени/timeBasis, runKey/trial или списка link origins не оставляет старую accuracy как текущую. Чтения не меняют snapshot и не удаляют review. Источники не перескачиваются при каждом read: факты относятся к зафиксированному capture и явно одобренным периодам применимости, а не к доказанной текущей версии сайта.

 Все показатели относятся только к зарегистрированной оператором выборке, не к каждому потенциальному факту всего ответа:

- correct, contradicted, unresolved и pending — разные состояния. Pending не превращается в wrong, unresolved не превращается в correct.
- factualAccuracy = correct / (correct + contradicted). Если нет разрешённых решений — N/A. Это условная точность рассмотренных утверждений, не абсолютная достоверность ответа.
- reviewCoverage = (correct + contradicted + unresolved) / зарегистрированные применимые утверждения.
- resolutionRate = (correct + contradicted) / зарегистрированные применимые утверждения.
- resolvedFactCoverage = число fact ID с хотя бы одним definitive claim review / число одобренных fact ID в реестре. Это покрытие выбранного реестра оценками, не доля всех фактов мира или полнота извлечения утверждений.
- staleClaims отдельно показывают связки с версиями, заменёнными на дату ответа. История не удаляется.
- sourceSupport.reviewCoverage — рассмотренные пары claim–URL / уникальные наблюдаемые URL зарегистрированных claims; sourceSupport.supportRate = supported / (supported + contradicted). Unresolved отдельно, нулевой знаменатель — N/A. Native и text URL review counts разделены.

Эти показатели нельзя использовать как независимо валидированную автоматическую factual accuracy/sentiment. Полнота автоматического извлечения claims, независимый heldout, аспектная тональность и доказательная автоматическая семантическая проверка остаются открытыми критериями плана.

## Проверка и ограничения

18 focused tests в factual-audit.test.ts и factual-audit-route.test.ts проверяют настоящий route/service workflow с замокированными scoped Prisma/HTTP, approvals, источники, точные spans/hashes/provenance, append-only пересмотр, даты версий, unknown/N/A, stale revision/CAS, права, Origin, конфликты бизнес-карты, body limits и неутечку деталей source-fetch. Source network transport уже имеет отдельные тесты проекта; в этой работе реальные сайты не запрашивались.

Тестовые факты и вердикты написаны агентом как synthetic regression fixtures. Они не являются независимой человеческой разметкой и не закрывают G4/G8 gates. Ручка и контракты реализованы локально; UI для оператора, независимые реальные human reviews, staging, production enablement и browser QA не выполнены этим потоком.
