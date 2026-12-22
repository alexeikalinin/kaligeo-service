import { itemsOf, priorityOf, summaryOf } from "../../lib/report/editorial"
import React from "react"
import { Document, Page, View, Text, Font, Link } from "@react-pdf/renderer"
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
          /^https:\/\/\S+$/.test(line) ? (
            <Link key={i} src={line} style={{ ...body, color: ink, marginBottom: 12 }}>
              {line}
            </Link>
          ) : (
            <Text
              key={i}
              orphans={2}
              widows={2}
              style={{
                ...body,
                marginBottom: 9,
                ...(s.id.startsWith("work-") && i === 0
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
  const page = (name: string, children: React.ReactNode, key = name) => (
    <Page
      key={key}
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
        <Text style={{ fontFamily: prefix + "Instrument", fontSize: 18, lineHeight: 1.15 }}>KaliGEO</Text>
        <Text style={tag}>— {name.toUpperCase()}</Text>
      </View>
      {children}
      <Text fixed style={{ ...tag, position: "absolute", left: 44, bottom: 26 }}>
        {brief.label} / {date}
      </Text>
      <Text
        fixed
        render={({ pageNumber, totalPages }) => pageNumber + " / " + totalPages}
        style={{ ...tag, position: "absolute", right: 44, bottom: 26 }}
      />
    </Page>
  )
  const overview = data.editorial
  const tasks = sections.filter((s) => s.id.startsWith("work-"))
  return (
    <Document title={data.companyName + " – KaliGEO"} author="KaliGEO">
      <Page
        size="A4"
        style={{ fontFamily: prefix + "Tight", fontSize: 12, backgroundColor: ink, color: bone, padding: 46 }}
      >
        <Text style={{ fontFamily: prefix + "Instrument", fontSize: 36, color: lime }}>KaliGEO</Text>
        <Text style={{ ...tag, color: bone, marginTop: 94 }}>
          — {brief.label.toUpperCase()} / {date}
        </Text>
        <Text
          style={{
            fontSize: data.companyName.length > 22 ? 30 : 49,
            fontFamily: prefix + "Heavy",
            marginTop: 14,
          }}
        >
          {data.companyName}
        </Text>
        <Text style={{ fontSize: 24 }}>{brief.month ? "Сравнение за месяц" : "Видимость в ответах ИИ"}</Text>
        <Text style={{ fontFamily: prefix + "Heavy", fontSize: 94, color: lime, marginTop: 52 }}>
          {brief.metric}
        </Text>
        <Text style={{ fontSize: 17 }}>ответов содержат название бренда, хотя в вопросе его нет</Text>
        {brief.month && (
          <Text style={{ fontSize: 21, marginTop: 20, color: lime }}>
            {brief.month.delta} с {brief.month.from} · {brief.month.total.before}/{brief.month.total.total} →{" "}
            {brief.month.total.after}/{brief.month.total.total}
          </Text>
        )}
        <Text style={{ ...tag, color: bone, marginTop: 36 }}>{by("result")[0]?.lines[0]}</Text>
        <Text style={{ position: "absolute", bottom: 44, left: 46, right: 46 }}>{data.websiteUrl}</Text>
      </Page>
      {!!by("baseline").length && page("Мониторинг", group("baseline"))}
      {!!by("change").length && page("Итоги месяца", group("change", "balance", "prior-check"))}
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
      {!!by("next-month").length && page("План на месяц", group("next-month", "recheck"))}
      {!!by("paired-examples", "citation-change").length &&
        page("Сверка ответов", group("paired-examples", "citation-change"))}
      {page(
        "Результаты",
        <>
          {group("result", "midpoint")}
          {brief.audiences && brief.audiences.length > 1 && (
            <View wrap={false}>
              <Text style={heading}>Где вас находят чаще</Text>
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

      {!!by("economics").length && page("Приоритеты", group("economics"))}
      {!!by("peers").length && page("Сравнение", group("peers"))}
      {!!by("peer-links").length && page("Источники сравнения", group("peer-links"))}
      {sections
        .filter((s) => s.id.startsWith("landing-"))
        .map((s) => page("Техническое задание", group(s.id), s.id))}
      {sections.filter(s=>s.id.startsWith("publication-") || s.id.startsWith("alternative-") || s.id==="comparison-limit").map(s=>
        page(s.id.startsWith("publication-") ? "Внешние публикации" : "Сравнение предложений",group(s.id),s.id)
      )}
      {!!by("decisions").length && page("Решения", group("decisions", "plan"))}
      {!!by("benchmark").length && page("Сопоставление страниц", group("benchmark"))}

      {!!by("brand-review").length && page("Прямые ответы", group("brand-review"))}
      {!!by("identity", "hypothesis").length && page("Проверка бренда", group("identity", "hypothesis"))}
      {tasks.map((s, i) =>
        page(
          "Задача " + (i + 1),
          <>
            <Text style={heading}>{s.title}</Text>
            <Text style={{ fontFamily: prefix + "Heavy", fontSize: 16, marginBottom: 12 }}>{s.lines[0]}</Text>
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
                  padding: 11,
                  marginBottom: 5,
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
            <View wrap={false} style={{ marginTop: 16 }}>
              <Text style={{ ...tag, marginBottom: 10 }}>ЖУРНАЛ ВНЕДРЕНИЯ</Text>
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
      {page("Доказательства", group("priority", "competitors", "sources"))}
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
                  <View style={{ backgroundColor: "#ffffff", padding: 16, marginBottom: 16 }}>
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
