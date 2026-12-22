import { escapeHtml } from "./download-utils"
import { PLATFORM_NAMES } from "./platform-labels"
import type { DecisionBrief } from "./decision-brief"
import type { GeoReportInput } from "./geo-payload"
import type { GeoReportPayload } from "./geo-payload-types"

export function briefHtml(brief?: DecisionBrief) {
  const table = brief?.matrix?.length
    ? `<div style="overflow:auto"><table style="width:100%;border-collapse:collapse"><caption>Упоминания без подсказки бренда</caption>${brief.matrix.map((row, i) => `<tr style="background:${i ? "#FAFAF7" : "#C8F24A"};color:#0F1115">${row.map((v) => `<${i ? "td" : "th"} style="padding:8px;border-bottom:1px solid #E5E5E1">${escapeHtml(v)}</${i ? "td" : "th"}>`).join("")}</tr>`).join("")}</table></div>`
    : ""
  return (brief?.sections ?? [])
    .map(
      (section) =>
        `<section class="card" style="overflow-wrap:anywhere;line-height:1.55${section.id === "priority" ? ";background:#edf6d9" : ""}"><h2>${escapeHtml(section.title)}</h2>${section.id === "result" ? table : ""}${section.lines.map((line) => section.id.startsWith("publication-") && line.startsWith("https://") ? `<p><a rel="noreferrer" href="${escapeHtml(line)}">${escapeHtml(line)}</a></p>` : `<p>${escapeHtml(line)}</p>`).join("")}</section>`,
    )
    .join("")
}

export function evidenceHtml(job: GeoReportInput, payload: GeoReportPayload) {
  if (payload.state !== "measured" || !Array.isArray(job.generatedQueries)) return ""
  const direct = new Set(payload.recognition.answerIds)
  const discovery = new Set(payload.discovery.answerIds)
  const rows = (job.queryResults ?? []).filter((row) => direct.has(row.id) || discovery.has(row.id))
  const questions = job.generatedQueries.map((question, index) => {
    const answers = rows
      .filter((row) => row.query === question)
      .sort((a, b) => a.platform.localeCompare(b.platform))
    if (!answers.length) return ""
    const kind = direct.has(answers[0].id) ? "Прямой вопрос о бренде" : "Без подсказки бренда"
    return `<details style="border-top:1px solid #ddd;padding:12px 0"><summary><small>${index + 1} · ${kind} · ответов ${answers.length}</small><br>${escapeHtml(question)}</summary>${answers.map((row) => `<details style="margin:12px"><summary>${escapeHtml(PLATFORM_NAMES[row.platform] ?? row.platform)}</summary><p style="white-space:pre-wrap">${escapeHtml(row.response)}</p></details>`).join("")}</details>`
  })
  return `<section class="card" style="overflow-wrap:anywhere;line-height:1.5"><h2>Журнал ответов · ${rows.length}</h2><p>Раскройте вопрос и выберите систему. Цены, адреса и другие сведения из ответов требуют проверки.</p>${questions.join("")}</section>`
}
