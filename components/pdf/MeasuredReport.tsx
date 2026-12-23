import { itemsOf, priorityOf, summaryOf } from "../../lib/report/editorial"
import React from "react"
import { Document, Page, View, Text, Font, Link, Svg, Circle } from "@react-pdf/renderer"
import path from "node:path"
import type { ReportData } from "./ReportPDFDocument"
import type { DecisionBrief } from "@/lib/report/decision-brief"

const ink = "#0F1115",
  bone = "#FAFAF7",
  lime = "#C8F24A",
  grey = "#6A6D75",
  rule = "#E5E5E1"
// Fontkit can mutate a cached glyph subset when rendering consecutive documents.
export function registerReportFonts(prefix: string) {
  for (const [family, file] of Object.entries({
    Tight: "InterTight400",
    Heavy: "InterTight800",
    MonoKG: "JetBrainsMono400",
    Instrument: "web/InstrumentSerif-Regular",
  })) {
    Font.register({ family: prefix + family, src: path.join(process.cwd(), "public/fonts", file + ".ttf") })
  }
  return () => {
    const fonts = Font.getRegisteredFonts()
    for (const name of ["Tight", "Heavy", "MonoKG", "Instrument"]) delete fonts[prefix + name]
  }
}
export function MeasuredReport({
  data,
  brief,
  prefix,
}: {
  prefix: string
  data: ReportData
  brief: DecisionBrief
}) {
  const body = { fontFamily: prefix + "Tight", fontSize: 12, lineHeight: 1.35, color: ink }
  const tag = { fontFamily: prefix + "MonoKG", fontSize: 9, color: grey }
  const heading = { fontFamily: prefix + "Heavy", fontSize: 21, lineHeight: 1.15, marginBottom: 12 }
  const sections = brief.sections
  const by = (...keys: string[]) => sections.filter((s) => keys.includes(s.id))
  const date = new Date(data.createdAt).toLocaleDateString("ru-RU", { timeZone: "Europe/Minsk" })
  const group = (...keys: string[]) =>
    by(...keys).map((s) => (
      <View key={s.id} style={{ marginBottom: 20 }}>
        <Text minPresenceAhead={58} style={heading}>
          {s.title}
        </Text>
        {s.lines.map((line, i) =>
          (s.id.startsWith("publication-") && i === 1) || (s.id.startsWith("alternative-") && i === 1) ? (
            <View key={i} wrap={false} style={{ backgroundColor: ink, padding: 14, marginBottom: 14 }}>
              <Text style={{ ...tag, color: lime, marginBottom: 5 }}>ОТВЕТ СИСТЕМЫ</Text>
              <Text style={{ ...body, color: bone }}>{line}</Text>
            </View>
          ) : /^https:\/\/\S+$/.test(line) ? (
            <Link key={i} src={line} style={{ ...body, color: ink, marginBottom: 12 }}>
              {s.id.startsWith("publication-") ? "Открыть публикацию на " + new URL(line).hostname : line}
            </Link>
          ) : (
            <Text
              key={i}
              orphans={2}
              widows={2}
              style={{
                ...body,
                marginBottom: 9,
                ...((s.id.startsWith("work-") ||
                  s.id.startsWith("publication-") ||
                  s.id.startsWith("alternative-")) &&
                i === 0
                  ? { fontSize: 16, fontFamily: prefix + "Heavy" }
                  : {}),
                ...(s.id === "paired-examples" && line.startsWith("Стало —")
                  ? { backgroundColor: "#E7F5BD", padding: 8 }
                  : {}),
                ...(s.id.startsWith("work-") && i === 4 ? { backgroundColor: "#F2F1EB", padding: 14 } : {}),
              }}
            >
              {line}
            </Text>
          ),
        )}
      </View>
    ))
  const destinations: Record<string, string> = {
    "Для руководителя": "overview",
    "Пример из ответов": "example",
    "Задача 1": "work",
    "Приложение   /   Данные и методика": "proof",
    Методика: "method",
    "Бренды в ответах": "brands",
    "Проверка правки": "experiment",
  }
  const page = (name: string, children: React.ReactNode, key = name) => (
    <Page
      key={key}
      id={destinations[name] ?? (key === "reader-plan" ? "plan" : "section-" + encodeURIComponent(key))}
      bookmark={name}
      size="A4"
      style={{ ...body, backgroundColor: bone, paddingHorizontal: 44, paddingTop: 73, paddingBottom: 62 }}
    >
      <View
        fixed
        style={{
          position: "absolute",
          top: 26,
          left: 44,
          right: 44,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottom: "1 solid " + rule,
          paddingBottom: 7,
        }}
      >
        <Link
          src={brief.summary ? "#overview" : "#cover"}
          style={{
            color: ink,
            textDecoration: "none",
            fontFamily: prefix + "Instrument",
            fontSize: 18,
            lineHeight: 1.15,
          }}
        >
          KaliGEO
        </Link>
        <Text style={tag}>— {name.toUpperCase()}</Text>
      </View>
      <View
        fixed
        style={{ position: "absolute", left: 44, right: 44, bottom: 47, height: 1, backgroundColor: rule }}
      />
      <View
        fixed
        style={{ position: "absolute", left: 44, bottom: 46, width: 31, height: 3, backgroundColor: ink }}
      />
      {children}
      <Text fixed style={{ ...tag, position: "absolute", left: 44, bottom: 26 }}>
        {brief.simulation ? "СИМУЛЯЦИЯ   /   " : ""}
        {brief.label.split(" · ").at(-1)} / {date}
      </Text>
      <Text
        fixed
        render={({ pageNumber, totalPages }) => pageNumber + " / " + totalPages}
        style={{ ...tag, position: "absolute", right: 44, bottom: 26 }}
      />
    </Page>
  )
  const summary = brief.summary,
    example = summary?.example
  const overview = data.editorial
  const tasks = sections.filter((s) => s.id.startsWith("work-"))
  return (
    <Document title={data.companyName + " – KaliGEO"} author="KaliGEO">
      <Page
        id="cover"
        bookmark="Обложка"
        size="A4"
        style={{ fontFamily: prefix + "Tight", fontSize: 12, backgroundColor: ink, color: bone, padding: 46 }}
      >
        <Text style={{ fontFamily: prefix + "Instrument", fontSize: 35 }}>KaliGEO</Text>
        <Text style={{ ...tag, position: "absolute", right: 46, top: 61, color: bone }}>{date}</Text>
        <View style={{ marginTop: 20, borderTop: "1 solid #505258", paddingTop: 16 }}>
          <Text style={{ ...tag, color: lime }}>— {brief.label.split(" · ").at(-1)?.toUpperCase()}</Text>
        </View>
        <Svg
          width={265}
          height={265}
          viewBox="0 0 270 270"
          style={{ position: "absolute", right: 32, top: 172 }}
        >
          {Array.from({ length: 19 }, (_, i) => (
            <Circle
              key={i}
              cx={135 + i * 3.35}
              cy={135 - i * 2.7}
              r={129 - i * 5.25}
              stroke={i === 18 ? lime : "#A5AA96"}
              strokeWidth={i === 18 ? 2 : 0.72}
              fill={i === 18 ? lime : "none"}
            />
          ))}
        </Svg>
        <Text
          style={{ fontFamily: prefix + "Heavy", fontSize: 32, lineHeight: 1.04, width: 235, marginTop: 83 }}
        >
          {brief.month ? "Динамика за месяц" : "Видимость в ответах ИИ"}
        </Text>
        <Text style={{ fontSize: 18, width: 226, marginTop: 20 }}>{data.websiteUrl}</Text>
        <View style={{ position: "absolute", left: 46, right: 46, top: 461 }}>
          <Text
            style={{
              fontFamily: prefix + "Heavy",
              fontSize: data.companyName.length > 30 ? 21 : 34,
              lineHeight: 1.12,
            }}
          >
            {data.companyName}
          </Text>
          <View
            style={{
              borderTop: "1 solid #505258",
              marginTop: 20,
              paddingTop: 15,
              flexDirection: "row",
              alignItems: "center",
            }}
          >
            <Text
              style={{
                fontSize: brief.metric && brief.metric.length > 5 ? 38 : 61,
                fontFamily: prefix + "Heavy",
                color: lime,
                width: 192,
                lineHeight: 1.16,
              }}
            >
              {brief.metric}
            </Text>
            <Text style={{ flex: 1, fontSize: 15, lineHeight: 1.35 }}>
              {summary
                ? summary.hits +
                  " из " +
                  summary.total +
                  " ответов содержат название бренда без подсказки в вопросе."
                : "Доля ответов с упоминанием бренда без подсказки."}
            </Text>
          </View>
          {summary && (
            <Text style={{ ...tag, color: bone, marginTop: 20 }}>
              ВОПРОСОВ БЕЗ БРЕНДА {summary.questions} / РЕЖИМОВ API {summary.platforms}
            </Text>
          )}
          {brief.month && (
            <Text style={{ fontSize: 14, marginTop: 17 }}>
              С {brief.month.from} · {brief.month.total.before} → {brief.month.total.after} из{" "}
              {brief.month.total.total} сопоставимых ответов
            </Text>
          )}
        </View>
        <Text
          style={{
            position: "absolute",
            left: 46,
            right: 46,
            bottom: 40,
            color: brief.simulation ? lime : bone,
            fontSize: 11,
          }}
        >
          {brief.simulation
            ? "СИМУЛЯЦИЯ   /   Для двух периодов использованы одни и те же ответы."
            : "Данные замера относятся только к выбранным вопросам и режимам API."}
        </Text>
      </Page>
      {summary &&
        page(
          "Для руководителя",
          <>
            <Text style={{ ...heading, fontSize: 30, marginBottom: 20 }}>{summary.headline}</Text>
            <Text style={{ ...body, fontSize: 15, marginBottom: 22 }}>{summary.takeaway}</Text>
            <View
              wrap={false}
              style={{ flexDirection: "row", backgroundColor: ink, paddingVertical: 16, marginBottom: 10 }}
            >
              {summary.indicators.map((v, i) => (
                <View
                  key={v.label}
                  style={{
                    width: "33.33%",
                    paddingHorizontal: 13,
                    borderLeftWidth: i ? 0.6 : 0,
                    borderLeftColor: "#464950",
                  }}
                >
                  <Text style={{ ...tag, color: i ? bone : lime, fontSize: 9 }}>{v.label.toUpperCase()}</Text>
                  <Text
                    style={{
                      fontFamily: prefix + "Heavy",
                      fontSize: v.value.length > 10 ? 17 : 22,
                      lineHeight: 1.35,
                      color: i ? bone : lime,
                      marginVertical: 6,
                    }}
                  >
                    {v.value}
                  </Text>
                  <Text style={{ ...body, fontSize: 10.5, color: bone }}>{v.caption}</Text>
                </View>
              ))}
            </View>
            <Text style={{ ...body, color: grey, fontSize: 10.5, marginBottom: 16 }}>{summary.reading}</Text>
            <Text style={{ ...heading, fontSize: 17, marginBottom: 6 }}>Если о вас спрашивают напрямую</Text>
            <Text style={{ ...body, fontSize: 14, marginBottom: 16 }}>{summary.direct}</Text>
            <View style={{ borderTop: "1 solid " + rule, paddingTop: 16 }}>
              <Text style={{ ...tag, marginBottom: 8 }}>
                ПЕРВЫЙ ШАГ / {summary.steps[0].owner.toUpperCase()}
              </Text>
              <Text style={{ ...body, fontSize: 14 }}>{summary.steps[0].text}</Text>
            </View>
            <View wrap={false} style={{ marginTop: 20, borderTop: "1 solid " + rule, paddingTop: 10 }}>
              <Text style={tag}>ПЕРЕЙТИ В РАЗДЕЛ</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8 }}>
                {[
                  [example ? "example" : "", "Пример ответа"],
                  ["plan", "План на месяц"],
                  [summary.overviewRows.length ? "brands" : "", "Сравнение"],
                  [tasks.length ? "work" : "", "Задания"],
                  ["proof", "Источники"],
                  [by("implementation-test").length ? "experiment" : "", "Проверка"],
                  ["method", "Методика"],
                ].map(([id, title]) =>
                  id ? (
                    <Link
                      key={id}
                      src={"#" + id}
                      style={{ ...body, color: ink, fontSize: 11.5, marginRight: 17, marginBottom: 8 }}
                    >
                      {title}
                    </Link>
                  ) : null,
                )}
              </View>
            </View>
            {brief.shortfall && (
              <Text style={{ ...body, color: grey, marginTop: 10 }}>
                {by("result")[0]?.lines.find((l) => l.includes("Вне замера")) ?? brief.limitations[0]}
              </Text>
            )}
          </>,
        )}
      {example &&
        page(
          "Пример из ответов",
          <>
            <Text style={{ ...heading, fontSize: 26 }}>Кого назвали в ответах на один вопрос</Text>
            <Text style={{ ...body, fontSize: 17, lineHeight: 1.26, marginBottom: 18 }}>
              «{example.query}»
            </Text>
            <Text style={{ ...tag, marginBottom: 12 }}>
              ЧИСЛО ОТВЕТОВ С НАЗВАНИЕМ / ВСЕГО {example.total}
            </Text>
            {example.values.map((v, i) => (
              <View key={i} style={{ marginBottom: 12 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 5 }}>
                  <Text style={{ fontSize: 13, fontFamily: prefix + "Heavy", width: 400 }}>
                    {v.name}
                    {!i ? "   ·   ваш бренд" : ""}
                  </Text>
                  <Text style={{ ...tag, color: ink, fontSize: 11 }}>
                    {v.hits} из {example.total}
                  </Text>
                </View>
                <View style={{ height: 9, backgroundColor: rule }}>
                  {v.hits > 0 && (
                    <View
                      style={{
                        height: 9,
                        width: (100 * v.hits) / example.total + "%",
                        backgroundColor: !i ? lime : ink,
                      }}
                    />
                  )}
                </View>
              </View>
            ))}
            <Text style={{ ...body, fontSize: 11, color: grey, marginBottom: 18 }}>
              Один ответ может содержать несколько названий. Здесь учитываются и нейтральные упоминания. По
              одному вопросу нельзя судить о доле рынка.
            </Text>
            <View wrap={false} style={{ padding: 18, backgroundColor: "#F2F1EB" }}>
              <Text style={{ ...tag, marginBottom: 9 }}>ФРАГМЕНТ ОТВЕТА / {example.source}</Text>
              <Text style={{ fontSize: 14, lineHeight: 1.35 }}>«{example.excerpt}»</Text>
            </View>
            <Text style={{ ...body, marginTop: 14 }}>
              Сверьте, какое условие выбора названо в ответе. Если оно относится к вашему предложению,
              покажите на сайте подтверждение и ограничения.
            </Text>
          </>,
        )}
      {summary &&
        page(
          "План на месяц",
          <>
            <Text style={{ ...heading, fontSize: 30 }}>Кто и что делает дальше</Text>
            <Text style={{ ...body, fontSize: 14, marginBottom: 22 }}>
              Предлагаемое распределение задач. Назначьте исполнителей и внесите даты в журнал внедрения.
            </Text>
            {summary.steps.map((s, i) => (
              <View
                key={i}
                wrap={false}
                style={{ flexDirection: "row", borderTop: "1 solid " + rule, paddingVertical: 16 }}
              >
                <Text
                  style={{
                    fontSize: 20,
                    lineHeight: 1.2,
                    fontFamily: prefix + "Heavy",
                    width: 40,
                    height: 40,
                    paddingTop: 7,
                    textAlign: "center",
                    marginRight: 22,
                    backgroundColor: i === 0 ? lime : "#F2F1EB",
                  }}
                >
                  0{i + 1}
                </Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ ...tag, marginBottom: 6 }}>
                    {s.when.toUpperCase()} / {s.owner.toUpperCase()}
                  </Text>
                  <Text style={{ ...heading, fontSize: 17, marginBottom: 6 }}>{s.title}</Text>
                  <Text style={{ ...body, fontSize: 13 }}>{s.text}</Text>
                </View>
              </View>
            ))}
            <View wrap={false} style={{ backgroundColor: lime, padding: 14, marginTop: 10 }}>
              <Text style={{ ...body, fontFamily: prefix + "Heavy" }}>
                Сохраните адрес страницы, старый и новый текст, дату публикации. Это поможет проверить, что
                изменилось к следующему замеру.
              </Text>
            </View>
          </>,
          "reader-plan",
        )}
      {!!summary?.overviewRows.length &&
        page(
          "Бренды в ответах",
          <>
            <Text style={{ ...heading, fontSize: 29 }}>Кого называют чаще</Text>
            <Text style={{ ...body, fontSize: 15, marginBottom: 26 }}>
              Сравнили названия в одной выборке из {summary.total} ответов на вопросы без бренда.
            </Text>
            {summary.overviewRows.map((row, i) => (
              <View wrap={false} key={row.name} style={{ marginBottom: 21 }}>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 7,
                  }}
                >
                  <Text style={{ fontFamily: prefix + "Heavy", fontSize: 15, width: 355 }}>{row.name}</Text>
                  <Text style={{ ...tag, color: ink, fontSize: 11 }}>
                    {row.hits} из {summary.total}
                  </Text>
                </View>
                <View style={{ backgroundColor: rule, height: 10 }}>
                  {row.hits > 0 && (
                    <View
                      style={{
                        height: 10,
                        width: (row.hits / summary.total) * 100 + "%",
                        backgroundColor: i ? ink : lime,
                      }}
                    />
                  )}
                </View>
              </View>
            ))}
            <Text style={{ ...body, color: grey, marginTop: 6, marginBottom: 24 }}>{summary.chartNote}</Text>
            <View wrap={false} style={{ backgroundColor: ink, padding: 19 }}>
              <Text style={{ ...tag, color: lime, marginBottom: 9 }}>— ЧТО ПРОВЕРИТЬ</Text>
              <Text style={{ ...body, fontSize: 14, color: bone }}>{summary.chartAction}</Text>
            </View>
          </>,
        )}

      {!!by("implementation-test").length &&
        page(
          "Проверка правки",
          <>
            <Text style={{ ...heading, fontSize: 26 }}>{by("implementation-test")[0].title}</Text>
            {by("implementation-test")[0].lines.map((line, i) => (
              <View wrap={false} key={i} style={{ paddingVertical: 12, borderTop: "1 solid " + rule }}>
                <Text style={{ ...tag, marginBottom: 5 }}>
                  {
                    [
                      "ВОПРОС",
                      "ИСХОДНЫЕ ДАННЫЕ",
                      "СТРАНИЦА",
                      "ПОСЛЕ ПУБЛИКАЦИИ",
                      "ПОВТОРНЫЙ ЗАМЕР",
                      "ДАННЫЕ ПОИСКА",
                    ][i]
                  }
                </Text>
                {i === 2 ? (
                  <Link style={{ ...body, color: ink }} src={line}>
                    {line}
                  </Link>
                ) : (
                  <Text
                    style={{ ...body, fontSize: i ? 13 : 16, fontFamily: prefix + (i ? "Tight" : "Heavy") }}
                  >
                    {line}
                  </Text>
                )}
              </View>
            ))}
          </>,
        )}
      {sections.filter(s=>["repeat-panel","repeat-change","online-control","native-links","claim-check","crawl-summary","media-actions"].includes(s.id)||s.id.startsWith("search-")||s.id.startsWith("cited-proof-")).map(s=>page("Проверка данных",group(s.id),s.id))}
      {sections.filter(s => s.id.startsWith("follow-up-")).map(s => page("Проверка внедрения", group(s.id), s.id))}
      {sections.filter(s=>s.id.startsWith("topic-map-")||s.id.startsWith("copy-article-")).map(s=>page("Контент для согласования",group(s.id),s.id))}
      {!!by("baseline").length && page("Мониторинг", group("baseline"))}
      {!!by("change").length &&
        page(
          "Итоги месяца",
          <>
            {brief.month && (
              <View
                wrap={false}
                style={{ flexDirection: "row", backgroundColor: ink, padding: 17, marginBottom: 23 }}
              >
                {[
                  ["Было", brief.month.total.before],
                  ["Стало", brief.month.total.after],
                  ["Появилось", brief.month.total.gains],
                  ["Исчезло", brief.month.total.losses],
                ].map(([label, n], i) => (
                  <View key={label} style={{ width: "25%" }}>
                    <Text style={{ ...tag, color: bone }}>{String(label).toUpperCase()}</Text>
                    <Text
                      style={{
                        fontFamily: prefix + "Heavy",
                        fontSize: 26,
                        lineHeight: 1.3,
                        color: i === 1 ? lime : bone,
                      }}
                    >
                      {n}
                    </Text>
                  </View>
                ))}
              </View>
            )}
            {group("change", "balance", "prior-check")}
          </>,
        )}
      {brief.month &&
        page(
          "Системы",
          <>
            <Text style={heading}>Где изменились упоминания</Text>
            <Text style={{ ...body, marginBottom: 15 }}>
              Сравнение одних и тех же вопросов без названия бренда. Последние два столбца показывают, сколько
              ответов изменилось в каждом направлении.
            </Text>
            {[
              ["Система", "Было", "Стало", "Появилось", "Исчезло"],
              ...[...brief.month.platforms, brief.month.total].map((r) => [
                r.name,
                r.before + "/" + r.total,
                r.after + "/" + r.total,
                String(r.gains),
                String(r.losses),
              ]),
            ].map((row, i) => (
              <View
                key={i}
                wrap={false}
                style={{
                  flexDirection: "row",
                  backgroundColor:
                    i === 0 ? lime : i === brief.month!.platforms.length + 1 ? "#E7F5BD" : bone,
                  borderBottomWidth: 1,
                  borderBottomColor: rule,
                  paddingVertical: 8,
                }}
              >
                {row.map((v, j) => (
                  <Text
                    key={j}
                    style={{
                      width: j === 0 ? "32%" : "17%",
                      fontSize: 10,
                      paddingHorizontal: 5,
                      fontFamily: prefix + (i === 0 || j === 0 ? "Heavy" : "Tight"),
                      textAlign: j ? "right" : "left",
                    }}
                  >
                    {v}
                  </Text>
                ))}
              </View>
            ))}
            <View style={{ marginTop: 20 }}>{group("needs-change")}</View>
          </>,
        )}
      {!!by("next-month").length && page("Проверка прошлого месяца", group("next-month", "recheck"))}
      {!!by("paired-examples").length && page("Сверка ответов", group("paired-examples", "citation-change"))}
      {page(
        "Результаты",
        <>
          {group("result", "midpoint")}
          {!by("paired-examples").length && group("citation-change")}
          {brief.audiences && brief.audiences.length > 1 && (
            <View wrap={false}>
              <Text style={heading}>Как часто вас называют по группам вопросов</Text>
              {brief.audiences.map((e, i) => (
                <View key={i} style={{ marginBottom: 15 }}>
                  <View
                    style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
                  >
                    <Text style={{ width: "68%" }}>{e.name}</Text>
                    <Text style={{ fontFamily: prefix + "Heavy", fontSize: 15 }}>
                      {e.hits}/{e.total} {Math.round((e.hits / e.total) * 100)}%
                    </Text>
                  </View>
                  <View style={{ height: 10, marginTop: 5, backgroundColor: rule }}>
                    <View
                      style={{ height: 10, width: (100 * e.hits) / e.total + "%", backgroundColor: ink }}
                    />
                  </View>
                </View>
              ))}
              <Text style={{ fontSize: 10, color: grey }}>
                Шкала от 0 до 100%. У каждой группы свой набор вопросов. Частоты не учитывают объём спроса.
              </Text>
            </View>
          )}
        </>,
      )}

      {tasks.map((s, i) =>
        page(
          "Задача " + (i + 1),
          <>
            <Text style={heading}>{s.title}</Text>
            <Text style={{ fontFamily: prefix + "Heavy", fontSize: 16, lineHeight: 1.22, marginBottom: 12 }}>
              {s.lines[0]}
            </Text>
            <Link src={s.lines[1]} style={{ color: ink, marginBottom: 18 }}>
              {s.lines[1]}
            </Link>
            {[
              "Что уже есть на сайте",
              "Ответственный и срок",
              "Текст для согласования",
              "Как принять работу",
              "Контрольный замер",
            ].map((title, index) => (
              <View
                key={title}
                wrap={false}
                style={{
                  padding: 8,
                  marginBottom: 4,
                  backgroundColor: index === 2 ? "#E7F5BD" : index === 4 ? ink : bone,
                  borderTopWidth: 1,
                  borderTopColor: rule,
                }}
              >
                <Text style={{ ...tag, color: index === 4 ? lime : grey, marginBottom: 5 }}>
                  {title.toUpperCase()}
                </Text>
                <Text style={{ ...body, color: index === 4 ? bone : ink }}>{s.lines[index + 2]}</Text>
              </View>
            ))}
            <View wrap={false} style={{ marginTop: 8 }}>
              <Text style={{ ...tag, marginBottom: 5 }}>ЖУРНАЛ ВНЕДРЕНИЯ</Text>
              <Text style={{ ...body, marginBottom: 10 }}>
                Дата публикации __________________ Исполнитель _________________________
              </Text>
              <Text style={body}>
                Результат замера ________________ Заявки до и после ____________________
              </Text>
            </View>
          </>,
          s.id,
        ),
      )}
      {overview?.plan &&
        page(
          "План внедрения",
          <>
            <Text style={heading}>Что сделать в первую очередь</Text>
            <Text style={{ marginBottom: 15 }}>{summaryOf(overview)}</Text>
            {overview.note && (
              <Text style={{ color: grey, fontSize: 10, marginBottom: 14 }}>{overview.note}</Text>
            )}
            {itemsOf(overview).map(
              (row, i) =>
                row.draft && (
                  <View key={i} wrap={false} style={{ marginBottom: 10 }}>
                    <Text style={{ fontFamily: prefix + "Heavy", fontSize: 12 }}>
                      {i + 1}. {row.draft.heading}
                    </Text>
                    <Text style={{ fontSize: 11 }}>{priorityOf(row)}</Text>
                    <Text style={{ fontSize: 10, color: grey }}>
                      {row.reason?.split(". ")[0]} ·{" "}
                      <Link src={row.draft.url} style={{ color: grey }}>
                        {new URL(row.draft.url).pathname === "/"
                          ? "Главная"
                          : new URL(row.draft.url).pathname.slice(0, 68)}
                      </Link>
                    </Text>
                  </View>
                ),
            )}
            <Text style={{ fontSize: 11 }}>
              Сроки от даты отчёта. Сначала идут потери упоминаний, затем пробелы. При равенстве начинаем со
              стартовой страницы и коротких правок. К концу периода повторите вопросы и сверьте изменения с
              журналом. При ежемесячном замере обновите приоритеты до следующего этапа.
            </Text>
          </>,
        )}
      {overview &&
        itemsOf(overview).flatMap((edit, i) => {
          const draft = edit.draft
          return [
            page(
              "Разбор страницы",
              <>
                {edit.timing && (
                  <Text style={{ fontSize: 10, marginBottom: 8 }}>
                    {i + 1}. {priorityOf(edit)}
                  </Text>
                )}
                <Text style={heading}>Что стоит уточнить</Text>
                {edit.focus && (
                  <Text style={{ marginBottom: 12, fontFamily: prefix + "Heavy" }}>
                    Что обнаружили · {edit.focus.evidence}
                  </Text>
                )}
                {edit.check && (
                  <View style={{ marginBottom: 15 }}>
                    <Text style={{ fontFamily: prefix + "Heavy" }}>
                      Повторная проверка · {edit.previous || "прошлый период"}
                    </Text>
                    <Text>{edit.check}</Text>
                  </View>
                )}
                {draft && (
                  <>
                    <Link src={draft.url} style={{ color: ink, marginBottom: 10 }}>
                      {draft.url}
                    </Link>
                    <Text style={{ fontFamily: prefix + "Heavy", marginBottom: 6 }}>{draft.intent}</Text>
                    <Text style={{ marginBottom: 10 }}>{draft.strength}</Text>
                    <Text style={{ marginBottom: 16 }}>{draft.gap}</Text>
                    {draft.peers.map((p) => (
                      <View key={p.url} style={{ marginBottom: 14 }}>
                        <Link
                          style={{ color: ink, fontFamily: prefix + "Heavy", marginBottom: 5 }}
                          src={p.url}
                        >
                          {new URL(p.url).hostname}
                        </Link>
                        <Text>{p.difference}</Text>
                        <Text style={{ fontSize: 10, color: grey, marginTop: 5 }}>«{p.quote}»</Text>
                      </View>
                    ))}
                  </>
                )}
                {!overview.plan && edit.note && (
                  <Text style={{ color: grey, fontSize: 10 }}>{edit.note}</Text>
                )}
              </>,
              "analysis-" + i,
            ),
            draft &&
              page(
                "Редактор",
                <>
                  <Text style={heading}>Текст для публикации</Text>
                  <Text style={{ marginBottom: 16 }}>Что сделать · {draft.placement}</Text>
                  <View style={{ backgroundColor: "#F2F1EB", padding: 16, marginBottom: 16 }}>
                    <Text style={{ fontSize: 16, fontFamily: prefix + "Heavy", marginBottom: 10 }}>
                      {draft.heading}
                    </Text>
                    <Text style={{ marginBottom: 12 }}>{draft.copy}</Text>
                    <Text>{draft.faq}</Text>
                  </View>
                  <Text style={{ fontFamily: prefix + "Heavy", marginBottom: 6 }}>
                    Как проверить результат
                  </Text>
                  <Text>{draft.metric}</Text>
                  <Text style={{ fontSize: 10, color: grey, marginTop: 14 }}>
                    Сверьте факты перед публикацией. Добавьте текст в план через журнал внедрения в кабинете.
                  </Text>
                </>,
                "text-" + i,
              ),
          ]
        })}
      {page(
        "Приложение   /   Данные и методика",
        <>
          <Text style={{ ...heading, fontSize: 29 }}>Как проверить выводы</Text>
          <Text style={{ ...body, fontSize: 15, marginBottom: 18 }}>
            Ниже приведены результаты по системам, примеры ответов и источники. Сверяйте цифры по одной группе
            вопросов и учитывайте ограничения замера.
          </Text>
          {group("priority", "competitors", "sources")}
        </>,
      )}
      {!!by("economics").length && page("Приоритеты", group("economics"))}
      {!!by("peers").length && page("Сравнение", group("peers"))}
      {!!by("peer-links").length && page("Источники сравнения", group("peer-links"))}
      {sections
        .filter((s) => s.id.startsWith("landing-"))
        .map((s) => page("Техническое задание", group(s.id), s.id))}
      {sections
        .filter(
          (s) =>
            s.id.startsWith("publication-") || s.id.startsWith("alternative-") || s.id === "comparison-limit",
        )
        .map((s) =>
          page(
            s.id.startsWith("publication-") ? "Внешние публикации" : "Сравнение предложений",
            group(s.id),
            s.id,
          ),
        )}
      {!!by("decisions").length && page("Решения", group("decisions", "plan"))}
      {!!by("benchmark").length && page("Сопоставление страниц", group("benchmark"))}

      {!!by("brand-review").length && page("Прямые ответы", group("brand-review"))}
      {!!by("identity", "hypothesis").length && page("Проверка бренда", group("identity", "hypothesis"))}
      {page(
        "Системы",
        <>
          <Text style={heading}>Как часто системы называют бренд</Text>
          <Text style={{ ...body, marginBottom: 12 }}>
            В каждой ячейке указано число ответов с упоминанием и общее число ответов без подсказки бренда.
          </Text>
          {brief.matrix?.map((row, i) => (
            <View
              key={i}
              wrap={false}
              style={{
                flexDirection: "row",
                backgroundColor: i === 0 ? lime : bone,
                borderBottom: "1 solid " + rule,
                paddingVertical: 7,
              }}
            >
              {row.map((v, j) => (
                <Text
                  key={j}
                  style={{
                    fontFamily: !i || !j ? prefix + "Heavy" : prefix + "Tight",
                    fontSize: 10,
                    width: j === 0 ? "24%" : j === 1 ? "17%" : j === 2 ? "11%" : "24%",
                    paddingHorizontal: 4,
                    textAlign: j ? "right" : "left",
                  }}
                >
                  {v}
                </Text>
              ))}
            </View>
          ))}
          <View style={{ marginTop: 22 }}>{group("contrast")}</View>
        </>,
      )}
      {!!by("source-pages").length && page("Источники", group("source-pages"))}

      {!!by("segments", "plan").length &&
        page(
          "Внедрение",
          by("decisions").length ? group("gaps", "segments") : group("gaps", "segments", "plan"),
        )}
      {data.basicAnalysis &&
        page(
          "Вопросы",
          <>
            <Text style={heading}>Вопросы без подсказки бренда</Text>
            {data.basicAnalysis.questions.map((q) => (
              <View
                wrap={false}
                key={q.query}
                style={{ flexDirection: "row", paddingVertical: 6, borderBottom: "1 solid " + rule }}
              >
                <Text style={{ width: "88%", fontSize: 11 }}>{q.query}</Text>
                <Text style={{ width: "12%", textAlign: "right", fontFamily: prefix + "Heavy" }}>
                  {q.mentions}/{q.answers}
                </Text>
              </View>
            ))}
          </>,
        )}
      {data.basicAnalysis &&
        page(
          "Примеры",
          <>
            <Text style={heading}>Подтверждения и альтернативы</Text>
            <Text style={{ marginBottom: 15 }}>
              Ниже приведены фрагменты ответов. Утверждения систем требуют отдельной проверки.
            </Text>
            {data.basicAnalysis.evidence.slice(0, 2).map((e) => (
              <Text key={e.id} style={{ marginBottom: 16 }}>
                {e.query} «{e.quote.replace(/\*\*/g, "")}»
              </Text>
            ))}
            {data.basicAnalysis.competitors.slice(0, 3).map((c) => (
              <View wrap={false} key={c.name} style={{ marginBottom: 12 }}>
                <Text style={{ fontFamily: prefix + "Heavy" }}>
                  {c.name} {c.mentions}/{data.basicAnalysis!.answerCount}
                </Text>
                <Text>
                  {c.query} «{c.quote}»
                </Text>
              </View>
            ))}
          </>,
        )}
      {!!by("content").length && page("Контент", group("content"))}
      {page(
        "Методика",
        <>
          {group("repeat", "versions")}
          <Text style={heading}>Что измеряет аудит</Text>
          <Text>
            Результаты относятся к ответам API на выбранные вопросы. Пользовательские приложения и поисковая
            выдача могут показывать другие результаты. Полные ответы и технические сведения доступны в HTML.
          </Text>
          {data.reportUrl && (
            <Link style={{ color: ink, marginTop: 14 }} src={data.reportUrl}>
              Открыть отчёт
            </Link>
          )}
        </>,
      )}
    </Document>
  )
}
