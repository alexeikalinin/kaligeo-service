# Проверка журналов на PostgreSQL

Дата: 20 ноября 2026. Результат: 9 интеграционных сценариев прошли на изолированной PostgreSQL 16 в Docker; 705 обычных тестов прошли отдельно. TypeScript и ESLint новых файлов прошли.

## Изоляция

Использован уже локально доступный postgres:16 с --pull never, без host volumes, PGDATA в tmpfs, порт опубликован только на 127.0.0.1. Отдельные БД kaligeo_geo_test и пользователь geo_test с тестовым паролем local_test_only. Контейнер после проверки остановлен и удалён через --rm; тестовые данные были одноразовыми.

Runner требует GEO_TEST_DATABASE_URL. DATABASE_URL/DIRECT_URL не используются как fallback: для дочернего тестового процесса они задаются явно из разрешённого QA URL. Проверяются протокол, loopback, пользователь, тестовый пароль, точное имя базы и отсутствие URL-параметров. В самой БД проверяются current_database/current_user и пустая public-схема. Runner не удаляет уже существующую непустую базу ради теста.

Prisma diff создаётся от пустой схемы с отдельным prisma-qa.config.ts без dotenv и production URL. Базовая legacy-схема выводится из текущего Prisma schema без новых journal-таблиц; затем применяются реальные additive SQL. Это проверка миграций на согласованном исходном состоянии, а не доказательство отсутствия drift во внешней production/staging базе.

Обычный npm test не запускает PostgreSQL-сценарии. Они находятся в *.pg.ts и имеют отдельный vitest config. AI provider callback/HTTP и уведомления не выполняют реальных внешних действий: в тесте проекции SDK-ответ замокирован, внешний fetch запрещён. Остальные journal tests используют синтетический callback без провайдера.

## Что проверено

1. Raw response/evidence читается через отдельное PostgreSQL-соединение; replay не повторяет callback и сохраняет observedAt.
2. Восемь конкурентных доставок создают одну активную попытку и один callback; остальные получают in-progress либо уже сохранённый ответ.
3. После истечения lease новый worker сохраняет результат; поздний старый worker не перезаписывает его. Старая попытка ABANDONED.
4. Искусственная ошибка завершения attempt внутри настоящей транзакции откатывает запись COMPLETED observation. После обработки ошибки observation/attempt имеют FAILED, частичный успешный ответ не остаётся.
5. Ошибка QueryResult.upsert после сохранения raw evidence: реальный executeQueries retry использует journal, callback провайдера вызывается один раз, итоговая проекция одна.
6. Audit trial 0, trial 1 и monitoring runKey дают разные наблюдения. Удаление AuditJob каскадно удаляет observations, attempts и implementation journal.
7. Отдельная старая схема без runKey обновляется incremental SQL; ID/response сохраняются, runKey становится audit.
8. Два PostgreSQL CAS UPDATE с одной ожидаемой revision: проходит ровно один, второй не теряет чужие изменения.
9. PostgreSQL отклоняет отрицательный trial, не сохраняя некорректное наблюдение.

## Повторный запуск

Нужен Docker и существующий образ postgres:16. Выполнять только для одноразовой QA-базы:

```sh
docker run --detach --rm --pull never --name kaligeo-geo-qa \
  --tmpfs /var/lib/postgresql/data:rw \
  -e POSTGRES_USER=geo_test -e POSTGRES_PASSWORD=local_test_only \
  -e POSTGRES_DB=kaligeo_geo_test -p 127.0.0.1::5432 postgres:16
docker port kaligeo-geo-qa 5432/tcp
```

Подставить показанный loopback-порт, дождаться pg_isready:

```sh
docker exec kaligeo-geo-qa pg_isready -U geo_test -d kaligeo_geo_test
GEO_TEST_DATABASE_URL='postgresql://geo_test:local_test_only@127.0.0.1:<port>/kaligeo_geo_test' npm run test:postgres
docker stop kaligeo-geo-qa
```

Повтор полного suite требует нового пустого контейнера; runner намеренно не выполняет автоматический DROP/TRUNCATE для произвольного старого окружения. SQL schema artifact временный и удаляется runner после завершения. При запуске в sandbox может требоваться разрешение для локального Docker socket и loopback TCP.

## Что ещё не подтверждено

Развёртывание приложения/worker на staging, схема и данные существующей внешней БД, production-роли/TLS/сетевые ограничения, реальные ответы AI/relay, live-бюджеты и репрезентативность панелей. Тесты не гарантируют exactly-once списание у провайдера при смерти процесса до записи raw response. Проверен PostgreSQL 16; для другого production major нужна соответствующая прогонка. Производственные миграции и флаги в этой работе не менялись.
