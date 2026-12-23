import {evidenceActions} from "./evidence-actions"
import {repeatSections,type RepeatPanel} from "../analysis/paid-series"
import { implementationTest, followUpActions } from "./implementation-test"
import { readerSummary, type ReaderSummary } from "./reader-summary"
import { evidenceLines, peerCounts } from "./peer-evidence"
import { actionFor, followUp, observation } from "./recommendation-guide"
import { editorialOf, itemsOf, scopeFor } from "./editorial"
import { mentionDelta } from "../analysis/mention-delta"
import { monthlyDetails, movement, pairMonthlyAnswers, signed, type Movement } from "./monthly-comparison"
import { advancedPlan, bestHeading, rankNeeds, type CommercialInput } from "./advanced-plan"
import { comparison, type CitedHeading } from "./cited-heading"
import { domainIdentity } from "./domain-identity"
import { currentAnswerObservations } from "../analysis/current-observations"
import { recommendationReadContext } from "./recommendation-context"
import type { SourceEvidence } from "../analysis/source-evidence"
import { pageWork } from "./page-work"
import { completedPanel } from "../analysis/monitoring-cadence"
import { followupBaselineScore } from "./followup-score"
import type { SeriesJob } from "../analysis/measurement-series"
import { publicationSections } from "../analysis/external-publications"
import type { CitationMetrics } from "../analysis/citation-metrics"
import { TIER_CONFIG, type Tier } from "../gates"
import { literalMention } from "../analysis/entity-visibility"
import { readModelIdentity } from "../analysis/model-identity"
import { readMeasurementPassport } from "../analysis/measurement-passport"
import type { QuestionCard } from "../questions/question-cards"
import { canonicalReportMetrics, type GeoReportInput } from "./geo-payload"
import type { GeoReportPayload } from "./geo-payload-types"
import { checkedMatrix, reviewOf } from "./final-review"
import { PLATFORM_NAMES } from "./platform-labels"
import { answerExcerpt } from "./answer-excerpt"

export type BriefSection = { id: string; title: string; lines: string[] }
export type DecisionBrief = {
  simulation?: boolean
  summary?: ReaderSummary
  month?: { total: Movement; platforms: Movement[]; from: string; delta: string }
  label: string
  sections: BriefSection[]
  audiences?: { name: string; hits: number; total: number }[]
  rivals?: { name: string; hits: number; total: number }[]
  candidates?: { url: string; query: string }[]
  matrix?: string[][]
  metric?: string
  shortfall: boolean
  limitations: string[]
}
type ComparisonInput = SeriesJob & GeoReportInput
export function decisionBrief(
  job: GeoReportInput,
  p: GeoReportPayload,
  series?: { current: ComparisonInput; previous?: ComparisonInput | null },
): DecisionBrief | undefined {
  const tier = job.tier as Tier
  if (p.state !== "measured" || !Object.hasOwn(TIER_CONFIG, tier)) return
  const config = TIER_CONFIG[tier]
  const snapshot = job.analysisSnapshot as { questionCards: QuestionCard[] }
  const questions = job.generatedQueries as string[]
  const platforms = p.platforms.map((r) => r.platform)
  const ids = new Set(p.discovery.answerIds)
  const rows = (job.queryResults ?? [])
    .filter((r) => ids.has(r.id))
    .sort((a, b) => a.platform.localeCompare(b.platform))
  const cards = snapshot.questionCards.filter(
    (c) => c.decision === "accept" && rows.some((r) => r.query === c.query),
  )
  const groups = cards
    .map((card) => {
      const answers = rows.filter((r) => r.query === card.query)
      const hits = answers.filter((r) =>
        card.mentionRule.names.some((name) => literalMention(r.response, name) >= 0),
      )
      return { card, answers, hits }
    })
    .sort(
      (a, b) =>
        a.hits.length - b.hits.length || questions.indexOf(a.card.query) - questions.indexOf(b.card.query),
    )
  const d = p.discovery.mention,
    r = p.recognition.mention
  const expected = config.queryCount * config.platforms.length
  const shortfall =
    questions.length !== config.queryCount ||
    platforms.length !== config.platforms.length ||
    d.denominator + r.denominator !== expected ||
    !config.platforms.every((name) => platforms.includes(name)) ||
    !d.denominator
  const passport = readMeasurementPassport(snapshot)
  const identity = passport && readModelIdentity(snapshot, passport.hash, platforms, questions)
  const limitations: string[] = []
  if (shortfall)
    limitations.push("Состав проверки отличается от стандартного тарифа. Сверьте согласованный объём.")
  if (!identity || identity.platforms.some((i) => i.state !== "reported"))
    limitations.push("Версии моделей не подтверждены для всей выборки.")
  if (p.questionCoverage.state !== "covered")
    limitations.push(
      "Результаты относятся только к проверенным вопросам. Полноту списка потребностей клиентской аудитории подтвердить не удалось.",
    )
  const candidates: { url: string; query: string }[] = []
  const sections: BriefSection[] = []
  function add(id: string, title: string, lines: string[]) {
    if (lines.length) sections.push({ id, title, lines })
  }
  const review = reviewOf(job.analysisSnapshot)
  const sources = review?.sources ?? {}
  const analyst = review?.summary?.trim()
  const missed = groups.filter((g) => !g.hits.length)
  // Break ties between equally weak questions using the whole audience, not generator order.
  const segments = p.entities
    .filter((e) => e.answers > 0)
    .sort((a, b) => a.mentions / a.answers - b.mentions / b.answers)
  const segmentFor = (card: QuestionCard) =>
    segments.find(
      (e) =>
        e.entityId === card.entityId &&
        e.audienceId === card.audienceId &&
        e.metric === card.mentionRule.metric,
    )
  const weakest = segments[0]
  const example = (weakest && missed.find((g) => segmentFor(g.card) === weakest)) || groups[0]
  const map = (job.analysisSnapshot as { businessMap?: import("../questions/business-map").BusinessMap })
    .businessMap
  const audience = map?.audiences?.find((a) => a.id === example?.card.audienceId)
  const reference =
    audience?.confidence === "supported" &&
    audience.sources.find((source) => {
      try {
        const url = new URL(source.url)
        return (
          url.protocol === "https:" &&
          !url.username &&
          !url.password &&
          url.hostname === new URL(job.websiteUrl ?? "").hostname &&
          !!source.quote.trim() &&
          (
            job.analysisSnapshot as { sourceDocuments?: { url: string; text: string }[] }
          ).sourceDocuments?.some((d) => d.url === source.url && d.text.includes(source.quote))
        )
      } catch {
        return false
      }
    })
  const mode = (key: string) => PLATFORM_NAMES[key] ?? key
  const volume = `Вопросов — ${questions.length} · режимов API — ${platforms.length} · ответов — ${d.denominator + r.denominator}`
  add("result", "Что показала проверка", [
    volume,
    ...(shortfall && config.platforms.some(name => !platforms.includes(name))
      ? ["Вне замера — " + config.platforms.filter(name => !platforms.includes(name)).map(mode).join(", ") + ". Пропущенные платформы не входят в расчёт."]
      : []),
    ...(analyst
      ? [analyst]
      : weakest
        ? [
            "Начните с группы «" +
              weakest.audienceName +
              "». Название встречается в " +
              weakest.mentions +
              " из " +
              weakest.answers +
              " ответов.",
          ]
        : []),
    d.denominator
      ? `Без подсказки бренда целевое название встретилось в ${d.numerator} из ${d.denominator} ответов (${d.value}%). По ${missed.length} из ${groups.length} вопросов его не назвал ни один режим.`
      : "Вопросов без подсказки бренда нет. Видимость не определена.",
    ...(r.denominator
      ? [
          `Прямые вопросы о бренде учитываются отдельно. Название встретилось в ${r.numerator} из ${r.denominator} ответов. Точность фактов этим не проверяется.`,
        ]
      : []),
    "Упоминание само по себе не подтверждает рекомендацию, ссылку на сайт или продажу.",
  ])
  const directIds = new Set(p.recognition.answerIds)
  const identityCheck = domainIdentity(
    job.websiteUrl ?? "",
    (job.queryResults ?? []).filter((row) => directIds.has(row.id)),
  )
  if (identityCheck) sections.push(identityCheck)
  if (tier === "ADVANCED" || tier === "MONITOR_AGENT") {
    const direct = (job.queryResults ?? []).filter(row => directIds.has(row.id))
    const checks = questions.flatMap(query => {
      const answers = direct.filter(row => row.query === query).sort((a,b) => a.platform.localeCompare(b.platform))
      if (!answers.length) return []
      const examples = answers.filter(row => !/к сожалению|нет (?:подробной |достоверной )?информации|не могу/i.test(row.response.slice(0,120)))
      return [query, ...(examples.length >= 2 ? examples : answers).slice(0,2).map(row => {
        const cleaned = row.response.replace(/[*#_]/g,"").replace(/\s+/g," ").trim()
        return mode(row.platform) + " · «" + (cleaned.length > 175 ? cleaned.slice(0,175).replace(/\s+\S*$/, "") + "…" : cleaned) + "»"
      })]
    })
    if (checks.length) add("brand-review", "Совпадает ли описание с вашим бизнесом", [
      "Фрагменты прямых ответов. Модель может описать одноимённую компанию. Сверьте отрасль, регион и услуги с вашим сайтом.",
      ...checks,
      "Если есть расхождения, укажите в первом абзаце главной страницы название, домен, услугу и регион. Обновите эти сведения в профилях компании. Повторите оба вопроса после переобхода сайта.",
    ])
    if (tier === "MONITOR_AGENT" && !series?.previous && !(series?.current && "baselineJobId" in series.current && series.current.baselineJobId))
      add("baseline", "Первый замер · что проверить через 30 дней", [
        "Зафиксируйте исходную долю без подсказки — " + d.numerator + "/" + d.denominator + ". Динамика появится после второго сопоставимого замера.",
        "В первую неделю выберите одну приоритетную страницу. В журнале укажите адрес, ответственного, дату публикации и фразу для проверки.",
        "После индексации проверьте, осталась ли фраза на странице. Через 30 дней сравните те же вопросы и платформы. Отдельно запишите, где бренд появился и где исчез.",
        "Если текст доступен, а упоминаний нет, проверьте точность описания и источники в ответах. Если текст недоступен, сначала проверьте публикацию и индексацию URL.",
      ])
  }
  if (segments.length > 1) {
    add("audiences", "Где вас находят чаще", [
      ...segments
        .slice(0, 6)
        .map(
          (e) =>
            e.name +
            " · " +
            e.audienceName +
            " — " +
            e.mentions +
            " из " +
            e.answers +
            " (" +
            Math.round((100 * e.mentions) / e.answers) +
            "%).",
        ),
      "У каждой группы свой набор вопросов. Частоты описывают ответы в этой проверке, без поправки на объём спроса.",
    ])
  }
  let month: DecisionBrief["month"]
  if (config.hasComparison && series?.previous) {
    const previous = series.previous
    const before =
      previous.status === "COMPLETED" && previous.report && previous.completedAt
        ? followupBaselineScore(series.current, previous)
        : null
    const pairs =
      before !== null && config.isSubscription
        ? pairMonthlyAnswers(groups, previous.queryResults ?? [], d.denominator)
        : null
    if (
      before === null ||
      d.value === null ||
      (config.isSubscription &&
        (!pairs ||
          movement(pairs, "").after !== d.numerator ||
          Math.round((movement(pairs, "").before * 100) / d.denominator) !== before))
    )
      add("change", "Сравнение с предыдущим аудитом", [
        "Изменение не рассчитано. Независимость замеров, полнота панели или совпадение версий моделей не подтверждены.",
      ])
    else {
      const previousPanel = config.isSubscription ? completedPanel(previous.analysisSnapshot) : undefined
      if (previousPanel)
        add("prior-check", "Промежуточный замер прошлого периода", [
          new Date(previousPanel.at).toLocaleDateString("ru-RU", { timeZone: "Europe/Minsk" }) +
            " на короткой выборке доля упоминаний составила " +
            Math.round(previousPanel.after * 100) +
            "%. На тех же вопросах в начале периода было " +
            Math.round(previousPanel.before * 100) +
            "%.",
          "Короткую выборку сравниваем только с теми же вопросами. Она не входит в итог полного аудита.",
        ])
      const change = d.value - before
      const previousAnswers = new Map(
        (previous.queryResults ?? []).map((row) => [JSON.stringify([row.platform, row.query]), row.response]),
      )
      const changes = groups.map((g) => {
        const old = g.answers.filter((row) =>
          g.card.mentionRule.names.some(
            (name) =>
              literalMention(previousAnswers.get(JSON.stringify([row.platform, row.query])) ?? "", name) >= 0,
          ),
        ).length
        return {
          query: g.card.query,
          segment: segmentFor(g.card),
          old,
          current: g.hits.length,
          total: g.answers.length,
        }
      })
      if (pairs) {
        const previousPayload = canonicalReportMetrics(previous).payload
        const docs = (snapshot as { sourceDocuments?: { url: string; text: string }[] }).sourceDocuments ?? []
        // Rebuild only one period. No series argument means no recursive comparison.
        const priorTasks =
          decisionBrief(previous, previousPayload)?.sections.filter((t) => t.id.startsWith("work-")) ?? []
        const details = monthlyDetails(pairs, tier, priorTasks, docs)
        const delta =
          signed(mentionDelta({ numerator: details.total.before, denominator: d.denominator }, d)!).replace(
            ".",
            ",",
          ) + " п.п."
        month = {
          total: details.total,
          platforms: details.platforms,
          from: previous.completedAt!.toLocaleDateString("ru-RU", { timeZone: "Europe/Minsk" }),
          delta,
        }
        sections.push(...details.sections)
        if (config.hasRagSources) {
          const oldMetrics = previousPayload.evidence.citation as CitationMetrics | null
          const currentMetrics = p.evidence.citation as CitationMetrics | null
          const trends = (currentMetrics?.platforms ?? []).flatMap((c) => {
            const old = oldMetrics?.platforms.find((x) => x.platform === c.platform)
            if (
              !old ||
              c.ownedCitationRate === null ||
              old.ownedCitationRate === null ||
              !c.eligible ||
              c.eligible !== c.planned ||
              old.eligible !== old.planned ||
              old.eligible !== c.eligible
            )
              return []
            return [
              mode(c.platform) +
                " — ссылки на сайт в " +
                old.ownedAnswers +
                "/" +
                old.eligible +
                " ответов в начале периода и " +
                c.ownedAnswers +
                "/" +
                c.eligible +
                " сейчас. " +
                (old.ownedAnswers === c.ownedAnswers
                  ? "Частота ссылок не изменилась."
                  : "Изменение числа ответов со ссылкой — " +
                    signed(c.ownedAnswers - old.ownedAnswers) +
                    "."),
            ]
          })
          add(
            "citation-change",
            "Стали ли чаще ссылаться на сайт",
            trends.length
              ? [
                  ...trends,
                  "Упоминание и ссылка на сайт учитываются отдельно. Здесь показаны только режимы с полными данными об источниках в обоих замерах.",
                ]
              : [
                  "Сравнение ссылок недоступно. Нет режима с полными данными об источниках в обоих замерах. Это не означает, что ссылок не было.",
                ],
          )
        }
        const examples = [pairs.find((r) => r.old && !r.now), pairs.find((r) => !r.old && r.now)].flatMap(
          (pair) => {
            if (!pair) return []
            const row = groups.find((g) => g.card.query === pair.query)
            const current = row?.answers.find((r) => r.platform === pair.platform)
            const old = previousAnswers.get(JSON.stringify([pair.platform, pair.query]))
            if (!row || !current || !old) return []
            const excerpt = (text: string) => {
              const name = row.card.mentionRule.names.find((n) => literalMention(text, n) >= 0)
              const clean = text.replace(/\s+/g, " ").trim()
              return name ? answerExcerpt(text, name) : clean.slice(0, 170) + (clean.length > 170 ? "…" : "")
            }
            return [
              (pair.old ? "Бренд исчез" : "Бренд появился") +
                " · " +
                mode(pair.platform) +
                " · «" +
                pair.query +
                "»",
              "Было — «" + excerpt(old) + "»",
              "Стало — «" + excerpt(current.response) + "»",
            ]
          },
        )
        if (examples.length)
          add("paired-examples", "Один вопрос в двух замерах", [
            ...examples,
            "Фрагменты показывают изменение ответа. Проверяйте условия предложения на сайте компании.",
          ])
      }
      const shifts = changes
        .filter((g) => g.old !== g.current)
        .sort((a, b) => Math.abs(b.current - b.old) - Math.abs(a.current - a.old))
        .slice(0, 3)
      add("change", "Сравнение полных аудитов", [
        "Предыдущий замер от " +
          previous.completedAt!.toLocaleDateString("ru-RU", { timeZone: "Europe/Minsk" }) +
          " · " +
          before +
          "%. Текущий · " +
          d.value +
          (month
            ? "%. Изменение по исходным числам · " + month.delta
            : "%. Разница по округлённым значениям · " + (change > 0 ? "+" : "") + change + " п.п."),
        "Без подсказки бренда было " +
          changes.reduce((sum, c) => sum + c.old, 0) +
          "/" +
          d.denominator +
          ", стало " +
          d.numerator +
          "/" +
          d.denominator +
          ".",
        ...segments.map((segment) => {
          const before = changes.filter((c) => c.segment === segment).reduce((sum, c) => sum + c.old, 0)
          return (
            segment.audienceName +
            " — было " +
            before +
            "/" +
            segment.answers +
            ", стало " +
            segment.mentions +
            "/" +
            segment.answers +
            "."
          )
        }),
        ...(month ? [] : shifts).map(
          (g) =>
            "«" +
            g.query +
            "» · было " +
            g.old +
            "/" +
            g.total +
            ", стало " +
            g.current +
            "/" +
            g.total +
            ".",
        ),
        "Сравниваем частоты по одинаковым вопросам и режимам. Чтобы установить устойчивость изменения, нужен повторный замер.",
      ])
    }
  }
  const panel = config.isSubscription ? completedPanel(snapshot) : undefined
  if (panel)
    add(
      "midpoint",
      "Промежуточная проверка от " +
        new Date(panel.at).toLocaleDateString("ru-RU", { timeZone: "Europe/Minsk" }),
      [
        "На короткой выборке доля упоминаний составила " +
          Math.round(panel.before * 100) +
          "% при исходном замере и " +
          Math.round(panel.after * 100) +
          "% при повторе. Эти числа не меняют результат полного аудита.",
      ],
    )
  const commercial = (snapshot as { commercialPriorities?: CommercialInput[] }).commercialPriorities ?? []
  const samples = groups.map((g) => ({
    query: g.card.query,
    need: g.card.need,
    entity: g.card.entityId,
    audience: g.card.audienceId,
    hits: g.hits.length,
    total: g.answers.length,
  }))
  const ranked = config.hasAnalysisAgent ? rankNeeds(samples, commercial) : []
  const reviewed = editorialOf(snapshot)
  sections.push(...evidenceActions(snapshot,job.websiteUrl??"",snapshot.questionCards,job.queryResults??[],reviewed))
  if (reviewed?.publications && job.id) {
    const prior = month ? series?.previous : undefined
    const baseline = prior?.queryResults ? {id: prior.id, analysisSnapshot:prior.analysisSnapshot, queryResults:prior.queryResults} : undefined
    for (const section of publicationSections({id:job.id,analysisSnapshot:job.analysisSnapshot,queryResults:rows},reviewed.publications,job.companyName,baseline))
      add(section.id,section.title,section.lines)
  }
  const topics=reviewed?.topics??[]
  for(let offset=0;offset<topics.length;offset+=5)add("topic-map-"+offset,"Какие вопросы раскрыть в публикациях",topics.slice(offset,offset+5).map((q,i)=>(offset+i+1)+". "+q))
  for(const [i,article]of (reviewed?.articles??[]).entries())add("copy-article-"+i,"Черновик для согласования",[article.title,...article.paragraphs,"Страница для ссылки · "+article.url])
  const comparisons = reviewed ? itemsOf(reviewed).slice(0,scopeFor(tier).pages) : []
  const contrasted = new Set<string>()
  for (const edit of comparisons) {
    const draft = edit.draft
    const detail = draft?.comparison
    const query = edit.focus?.query
    const group = groups.find(g=>g.card.query===query)
    if (!detail || !draft || !group || !query || contrasted.has(query)) continue
    const counts = peerCounts(detail,query,rows,month ? series?.previous?.queryResults : undefined)
    if (!counts) continue
    const [answer,hypothesis,action,verify]=evidenceLines(detail)
    const page = draft.peers.find(p=>p.url===detail.signal.url)
    const previousAnswers = month ? series?.previous?.queryResults?.filter(a=>a.query===query) : undefined
    const then = previousAnswers?.filter(a=>group.card.mentionRule.names.some(name=>literalMention(a.response,name)>=0))
    const baseline = then && previousAnswers?.length===group.answers.length ? then.length+"/"+previousAnswers.length+" → " : ""
    add("alternative-"+contrasted.size, "Что важно при выборе · "+detail.signal.name, [
      "«"+query+"» Ответов с вашим брендом — "+baseline+group.hits.length+"/"+group.answers.length+". "+counts,
      answer,
      ...(page && detail.quote ? ["Фрагмент по теме на сайте альтернативы · «"+detail.quote+"»", page.url] :
        ["Свойство из ответа не подтверждено цитатой с сайта альтернативы. Проверьте его перед сравнением."]),
      "У вас · «"+detail.ownQuote+"»", draft.url,
      hypothesis, action, verify,
      "При повторе задайте тот же вопрос в тех же режимах. Сравните упоминания обоих брендов и отдельно ссылки на изменённую страницу.",
      "Сравнение не доказывает, что модель использовала эту страницу.",
    ])
    contrasted.add(query)
  }
  if(reviewed && !contrasted.size && groups.length)
    add("comparison-limit", "Что проверить у альтернатив", [
      "Нет достаточно точной связи между формулировкой вопроса, ответом и предложением другой компании. Нельзя назвать причину выбора.",
      "Откройте ответ по приоритетному вопросу. Сверьте условие выбора на официальном сайте названной компании и на своей странице. Уточните адреса конкурентов в кабинете.",
    ])
  const work = pageWork(
    job.websiteUrl ?? "",
    (snapshot as { sourceDocuments?: { url: string; text: string }[] }).sourceDocuments ?? [],
    ranked.length ? ranked.flatMap((g) => g.items) : samples,
    config.hasAnalysisAgent ? 3 : config.hasActionPlan ? 2 : 1,
    comparisons,
  )
  const workPriority = (t: BriefSection) =>
    ranked.findIndex((g) => g.items.some((q) => t.lines[0].startsWith("«" + q.query + "»")))
  if (ranked.length) {
    work.sort((a, b) => workPriority(a) - workPriority(b))
    work.forEach((t, i) => {
      t.id = "work-" + (i + 1)
    })
  }
  if (work.length) {
    const steps = work
      .filter((t, i) => !ranked.length || i === 0 || workPriority(t) !== workPriority(work[i - 1]))
      .map((t) => t.title + ". " + t.lines[3])
    if (identityCheck?.lines.some((l) => l.includes("похожий домен")))
      steps.splice(
        1,
        0,
        "Сверьте домен в профилях компании. Ответственный — владелец. Сохраните ссылки на исправленные карточки и повторите прямые вопросы с городом.",
      )
    add("decisions", "С чего начать внедрение", [
      ...steps.slice(0, 3).map((t, i) => i + 1 + ". " + t),
      "Порядок учитывает пропуски в ответах и наличие проверяемой страницы. Перед публикацией сопоставьте приоритеты с числом заявок и маржой по услугам. Данные о выручке в аудит не входят.",
    ])
  }
  sections.push(...work)
  sections.push(...followUpActions(groups, comparisons, month ? series?.previous?.queryResults : undefined))
  const experiment=implementationTest(groups,work,comparisons,month?series?.previous?.queryResults:undefined)
  if(experiment)sections.push(experiment)
  for(const entry of (snapshot as {searchInsights?:BriefSection[]}).searchInsights??[])sections.push(entry)
  const panelOf=(s:unknown)=>(s as {analysisStages?:{repeats?:{value?:RepeatPanel}}}|null)?.analysisStages?.repeats?.value
  sections.push(...repeatSections(panelOf(snapshot),month?panelOf(series?.previous?.analysisSnapshot):undefined))
  if (example) {
    const gap = example.hits.length === 0
    const target = example.card.query
    const first = example.answers.find((row) => !example.hits.includes(row)) ?? example.answers[0]
    const excerpt = first.response.replace(/\s+/g, " ").trim()
    const item =
      p.addressedRecommendations.state === "observed"
        ? p.addressedRecommendations.recommendations[0]
        : undefined
    add("priority", gap ? "Пример ответа без бренда" : "Что проверить в первую очередь", [
      `«${target}» ` + observation(example.hits.length, example.answers.length),
      `${mode(first.platform)} · «${excerpt.slice(0, 200)}${excerpt.length > 200 ? "…" : ""}»`,
      "Что сделать — " + (example.hits.length === example.answers.length
        ? "Сверьте описание компании и условия с официальной страницей. Исправляйте только подтверждённые расхождения."
        : actionFor(target)),
      ...(reference && !work.length
        ? [
            "На сайте · " +
              reference.url +
              " · «" +
              reference.quote.slice(0, 200) +
              (reference.quote.length > 200 ? "…" : "") +
              "»",
            "Проверьте путь от этого описания до заявки. Читатель должен найти условия, стоимость или порядок её расчёта и способ связаться с компанией.",
          ]
        : []),
      ...(item
        ? [
            "Отдельная проверка страницы · " + item.url + " · " + item.evidence,
            review?.actions?.[0] || item.action,
            "Проверка страницы · " + item.verification.expected,
          ]
        : reference || work.length
          ? []
          : [
              "Редактору стоит найти на сайте ответ на этот вопрос и проверить, видны ли условия выбора и следующий шаг покупателя. Если сведений не хватает, добавить их на подходящую страницу. Причина результата пока не установлена.",
            ]),
      "Как проверить — " + followUp(example.hits.length, example.answers.length),
    ])
  }
  if (work.length)
    add("hypothesis", "Как проверить эффект правок", [
      "Условия могут уже быть на сайте. Проверьте, видит ли их поисковый робот и есть ли ссылка на страницу из каталога. Сопоставьте текст, который видит робот, с текстом на экране.",
      "Если ответ доступен, проверьте, какие страницы система цитирует вместо вашей. Сверьте актуальность сведений о компании на этих площадках. Одно отсутствие бренда не устанавливает причину.",
    ])
  const surfaces = passport?.surfaces ?? []
  const citations = p.evidence.citation as CitationMetrics | null
  const modes = [true, false].flatMap((search) => {
    const items = p.platforms.filter((row) =>
      surfaces.some((s) => s.platform === row.platform && s.search === search),
    )
    if (!items.length) return []
    const n = items.reduce((sum, row) => sum + row.discovery.numerator, 0)
    const total = items.reduce((sum, row) => sum + row.discovery.denominator, 0)
    return [
      (search ? "API с поиском" : "API без поиска") +
        " · " +
        n +
        "/" +
        total +
        " упоминаний. " +
        items.map((row) => mode(row.platform)).join(", "),
    ]
  })
  const cited = citations?.platforms.filter((row) => row.ownedCitationRate !== null) ?? []
  add("sources", "Упоминания и ссылки на сайт", [
    ...modes,
    ...cited.map(
      (c) =>
        mode(c.platform) +
        " · ссылки на ваш домен в " +
        c.ownedAnswers +
        " из " +
        c.eligible +
        " ответов с проверяемыми данными об источниках.",
    ),
    ...(!cited.length
      ? ["Частота ссылок на сайт неизвестна. Данных поставщиков недостаточно, чтобы посчитать её."]
      : []),
    ...(modes.length > 1
      ? ["В разных режимах использовались разные модели. Разницу нельзя объяснить только включением поиска."]
      : []),
  ])
  if (config.hasRagSources && cited.length && job.id && job.websiteUrl) {
    const context = recommendationReadContext(job)
    const observed = context
      ? currentAnswerObservations(
          job.id,
          context.rows,
          context.platforms,
          cards.map((c) => c.query),
          snapshot,
        )
      : []
    const findings: string[] = []
    const focus = [
      ...new Set([
        ...work.map(
          (task) => groups.find((g) => task.lines[0].startsWith("«" + g.card.query + "»"))?.card.query,
        ),
        ...(config.hasAnalysisAgent ? groups.map((g) => g.card.query) : []),
      ]),
    ]
    for (const question of focus) {
      const task = work.find((t) => t.lines[0].startsWith("«" + question + "»"))
      if (!question) continue
      const row = observed.find((o) => o.query === question && cited.some((c) => c.platform === o.platform))
      if (!row) continue
      const evidence = row.sourceEvidence as SourceEvidence
      const links = evidence.links
        .filter((l) => l.origin === "provider_citation")
        .flatMap((l) => {
          try {
            const url = new URL(l.url)
            if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return []
            return [url]
          } catch {
            return []
          }
        })
      const host = new URL(job.websiteUrl).hostname.replace(/^www\./, "")
      const other = links.filter((url) => url.hostname !== host && !url.hostname.endsWith("." + host))
      const distinct = other.filter((url, i) => other.findIndex((u) => u.hostname === url.hostname) === i)
      if (!distinct.length) continue
      if (config.hasAnalysisAgent)
        for (const u of distinct.slice(0, 4))
          if (!candidates.some((c) => c.url === u.href)) candidates.push({ url: u.href, query: question })
      if (!task) continue
      const ref = (snapshot as { citedHeadings?: CitedHeading[] }).citedHeadings?.find(
        (h) =>
          distinct.slice(0, config.hasAnalysisAgent ? 2 : 1).some((u) => u.href === h.url) &&
          h.heading?.length <= 100,
      )
      if (ref && !sections.some((s) => s.id === "benchmark") && bestHeading(ref, question))
        sections.push(comparison(task, { ...ref, heading: bestHeading(ref, question) }))
      findings.push(
        mode(row.platform) +
          " по вопросу «" +
          question +
          "» приводит ссылки на другие сайты. Пример" +
          (distinct.length > 1 ? "ы" : "") +
          " из ответа",
        ...distinct.slice(0, config.hasAnalysisAgent ? 2 : 1).map((u) => u.href),
      )
    }
    if (findings.length)
      add("source-pages", "Какие страницы цитирует система", [
        ...findings,
        "Сверьте на этих страницах формулировку услуги, цену и способ заказа со своей страницей. Добавляйте только сведения, которые можете подтвердить. Ссылки взяты из ответа системы. Проверенные фрагменты отмечены отдельно. Остальные ссылки требуют проверки.",
      ])
  }
  if (config.hasAnalysisAgent) {
    const plan = advancedPlan(
      samples,
      work,
      commercial,
      (snapshot as { citedHeadings?: CitedHeading[] }).citedHeadings ?? [],
      candidates,
    )
    sections.push(...plan)
  }
  const matrix = p.platforms
    .slice()
    .sort((a, b) => (b.discovery.value ?? -1) - (a.discovery.value ?? -1))
    .map((row) => [
      mode(row.platform).replace(" API (relay)", "").replace(" API", ""),
      row.discovery.numerator + "/" + row.discovery.denominator,
      row.discovery.value === null ? "Нет данных" : row.discovery.value + "%",
      ...segments.slice(0, 2).map((e) => {
        const part = e.platforms.find((v) => v.platform === row.platform)
        return part?.answers ? part.mentions + "/" + part.answers : "—"
      }),
    ])
  if (config.hasAnalysisAgent) {
    const high = matrix[0],
      low = matrix[matrix.length - 1]
    const spread = groups.filter((g) => g.hits.length && g.hits.length < g.answers.length)
    const contrast = spread.find((g) => segmentFor(g.card) === weakest) ?? spread[0]
    add("contrast", "Где ответы систем расходятся", [
      ...(high && low && high[2] !== low[2]
        ? [
            "Чаще всего бренд встречался в ответах " +
              high[0] +
              " (" +
              high[1] +
              "), реже всего у " +
              low[0] +
              " (" +
              low[1] +
              ").",
          ]
        : []),
      "В " +
        spread.length +
        " из " +
        groups.length +
        " вопросов одни системы назвали бренд, другие его пропустили.",
      ...(contrast
        ? [
            "«" +
              contrast.card.query +
              "» Бренд назвали " +
              contrast.hits.map((h) => mode(h.platform)).join(", ") +
              ". Остальные ответы на этот вопрос не содержат названия.",
          ]
        : []),
      "Сверьте источники именно по этому вопросу. Если модель дала ссылку, проверьте, где на странице описано предложение. По ответу без ссылок установить источник нельзя.",
    ])
  }
  const alternatives: string[] = []
  const rivals: { name: string; hits: number; total: number }[] = []
  const gaps: string[] = []
  if (review) {
    try {
      for (const { name } of checkedMatrix(review).slice(0, config.hasAnalysisAgent ? 5 : 3)) {
        const matches = rows.filter((row) => literalMention(row.response, name) >= 0)
        const alone = matches.filter((row) => !groups.some((g) => g.hits.includes(row)))
        const sample = alone[0] ?? matches[0]
        if (!sample) continue
        rivals.push({ name, hits: matches.length, total: rows.length })
        if (config.hasActionPlan) {
          const opportunities = groups
            .map((g) => ({
              query: g.card.query,
              own: g.hits.length,
              count: g.answers.length,
              other: g.answers.filter((a) => matches.includes(a)).length,
            }))
            .filter((g) => g.other > g.own)
            .sort((a, b) => b.other - b.own - (a.other - a.own))
          const top = opportunities[0]
          if (top)
            gaps.push(
              "«" +
                top.query +
                "» Ваш бренд — " +
                top.own +
                "/" +
                top.count +
                ", " +
                name +
                " — " +
                top.other +
                "/" +
                top.count +
                ".",
            )
        }
        alternatives.push(
          `${name} · ${matches.length}/${rows.length} ответов. В ${alone.length} из них ваше название отсутствует. ${mode(sample.platform)} на вопрос «${sample.query}» — «${answerExcerpt(sample.response, name)}». Страница конкурента · ${sources[name]}`,
        )
      }
    } catch {
      alternatives.length = 0
    }
  }
  if (alternatives.length && gaps.length)
    add("gaps", "В каких вопросах конкуренты впереди", [
      ...gaps,
      "Для каждой компании выбран вопрос с наибольшим разрывом по числу ответов. Проверьте предложение по этой модели, наличие, условия получения и гарантию. Повторите вопрос после правок. Измерение не доказывает превосходства товара или сервиса.",
    ])
  if (config.hasActionPlan || alternatives.length || contrasted.size) {
    add(
      "competitors",
      "Кого ещё называют",
      alternatives.length
        ? [
            ...alternatives,
            "Частоты могут пересекаться. Ссылки проверены отдельно. Это не доля рынка. Сравните условия по указанному вопросу, прежде чем менять своё предложение.",
          ]
        : contrasted.size
          ? ["Выше разобраны конкретные ответы. Для общего рейтинга конкурентов нужна отдельная проверка сопоставимости услуг и региона."]
          : [
            "Нет подтверждённых сопоставимых предложений. Для сравнения нужны продавцы той же услуги в целевом регионе и ссылки на их предложения.",
          ],
    )
  }
  if (config.hasActionPlan) {
    const nextQuestions = [example, ...groups.filter((g) => g !== example)].filter(
      (g): g is (typeof groups)[number] => !!g,
    )
    add(
      "segments",
      "Вопросы с наименьшей частотой упоминаний",
      nextQuestions
        .slice(0, config.hasAnalysisAgent ? 6 : 3)
        .map(
          (g) =>
            `«${g.card.query}» · ${g.hits.length}/${g.answers.length}. ${g.hits.length ? "Упоминали " + g.hits.map((row) => mode(row.platform)).join(", ") : "Упоминаний нет."}`,
        ),
    )
    if (example && work.length)
      add("plan", "План на 30, 60 и 90 дней", [
        "До 30-го дня редактор публикует согласованные правки. Сохраните исходные тексты, дату и адрес каждой страницы.",
        "До 60-го дня аналитик повторяет выбранные вопросы и проверяет, как изменились ссылки на страницы. Отдельно сопоставьте обращения за равные периоды.",
        "До 90-го дня повторите все " +
          groups.length +
          " вопросов без бренда. Исходный результат " +
          d.numerator +
          "/" +
          d.denominator +
          ". Сравнивайте только одинаковые версии и режимы. Без подтверждённого покрытия начните новую серию.",
      ])
    else if (example)
      add("plan", "План на 30, 60 и 90 дней", [
        "До 30-го дня · Редактор. Сверить " +
          (reference ? reference.url : "страницу предложения") +
          " с вопросом «" +
          example.card.query +
          "». Зафиксировать URL, текст до изменений и подтверждённые условия предложения.",
        "До 60-го дня · Владелец сайта. Проверить на телефоне, что со страницы можно перейти к заказу. Зафиксировать дату, URL и снимок изменённого блока.",
        ...(weakest && segments.length > 1
          ? [
              "Отдельно проверьте направление «" +
                weakest.audienceName +
                "». Исходно " +
                weakest.mentions +
                " из " +
                weakest.answers +
                " ответов. Сравните результаты по каждой модели.",
            ]
          : []),
        `До 90-го дня · Аналитик. Повторить ${groups.length} вопросов без подсказки в тех же режимах. Исходная частота — ${d.numerator}/${d.denominator}. При смене моделей или вопросов начать новую серию.`,
      ])
  }
  if (config.hasAnalysisAgent) {
    const byNeed = new Map<
      string,
      { n: number; total: number; query: string; need: string; intent?: string }
    >()
    for (const g of groups) {
      const key = JSON.stringify([
        g.card.entityId,
        g.card.audienceId,
        g.card.need.trim(),
        g.card.measurementIntent,
      ])
      const group = byNeed.get(key) ?? {
        n: 0,
        total: 0,
        query: g.card.query,
        need: g.card.need,
        intent: g.card.measurementIntent,
      }
      group.n += g.hits.length
      group.total += g.answers.length
      byNeed.set(key, group)
    }
    const priorities = Array.from(byNeed.values())
      .sort((a, b) => a.n / a.total - b.n / b.total)
      .slice(0, 5)
    add("content", "Задания для контент-команды", [
      ...priorities.map(
        (g) => g.need + " · " + g.n + "/" + g.total + " ответов. Пример вопроса группы «" + g.query + "»",
      ),
      "Для тем с малым числом вопросов сначала уточните спрос. При равном спросе начните с темы, где больше ответов без бренда. Подготовьте ответ по данным компании, укажите, для кого он подходит, и дайте ссылку на условия. Если ответ уже есть, проверьте доступность страницы и ссылки на неё.",
      "Оценка на одну тему — 2–4 часа редактора после согласования фактов. Сохраните опубликованную версию и проверьте, стали ли модели называть компанию и ссылаться на эту страницу.",
    ])
  }
  add("repeat", config.isSubscription ? "Следующий замер подписки" : "Как сравнивать результаты", [
    ...(config.isSubscription && !panel
      ? [
          "В середине оплаченного периода проводится короткая проверка при включённом расписании. Её результат относится только к повторённым вопросам. Полный аудит проводится при продлении.",
        ]
      : []),
    ...limitations,
    limitations.length
      ? "До следующего замера согласуйте перечень услуг, регионы и вопросы по каждой аудитории. Если список изменится, сохраните старые вопросы для сравнения, а новые оцените отдельно."
      : "Сравнивайте одинаковые вопросы, версии моделей и режимы поиска. Единичное изменение требует повторной проверки.",
  ])
  if (identity?.platforms.length)
    add("versions", "Версии моделей", [
      ...identity.platforms.map(
        (item) =>
          mode(item.platform) +
          "   " +
          (item.state === "reported" ? item.models.join(", ") : "Версия не подтверждена"),
      ),
      "Это обозначения из ответов поставщиков. Они не гарантируют неизменность модели. Для сравнения сохраните вопросы, дату и режим поиска.",
    ])
  if (config.isSubscription && series?.previous) {
    const first = [
      "change",
      "balance",
      "prior-check",
      "next-month",
      "movement",
      "needs-change",
      "citation-change",
      "paired-examples",
      "recheck",
    ]
    sections.sort(
      (a, b) =>
        (first.indexOf(a.id) < 0 ? 99 : first.indexOf(a.id)) -
        (first.indexOf(b.id) < 0 ? 99 : first.indexOf(b.id)),
    )
  }
  matrix.unshift(["Система", "Упоминания", "Доля", ...segments.slice(0, 2).map((e) => e.audienceName)])
  return {
    summary: readerSummary(job.companyName, job.competitors ?? [], groups, p, reviewed, month, sections),
    audiences: segments
      .slice(0, 6)
      .map((e) => ({ name: e.name + " / " + e.audienceName, hits: e.mentions, total: e.answers })),
    rivals:
      alternatives.length && p.entities.every((e) => e.name === job.companyName)
        ? [{ name: job.companyName, hits: d.numerator, total: d.denominator }, ...rivals]
        : alternatives.length
          ? rivals
          : [],
    month,
    candidates: config.hasAnalysisAgent ? candidates : undefined,
    matrix,
    metric: d.value === null ? "" : d.value + "%",
    label: tier + " · " + config.displayName,
    sections,
    shortfall,
    limitations,
  }
}
