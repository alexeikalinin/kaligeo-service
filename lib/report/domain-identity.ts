import type { BriefSection } from "./decision-brief"
import { PLATFORM_NAMES } from "./platform-labels"

// Text-only diagnostic. Provider citation fields and verified company ownership are separate signals.
export function domainIdentity(
  website: string,
  rows: { query: string; response: string; platform: string }[],
): BriefSection | undefined {
  if (!rows.length) return
  let host: string
  try {
    host = new URL(website).hostname.toLowerCase().replace(/^www\./, "")
  } catch {
    return
  }
  const [stem, ...suffix] = host.split(".")
  if (!suffix.length || stem.length < 3 || /^\d+$/.test(stem)) return
  const hits = rows.map((row) => {
    const names = (row.response.toLowerCase().match(/(?:[a-z0-9-]+\.)+[a-z]{2,63}\b/g) ?? []).map((h) =>
      h.replace(/^www\./, ""),
    )
    return {
      ...row,
      own: names.some((h) => h === host || h.endsWith("." + host)),
      other: names.find(
        (h) => h.startsWith(stem + ".") && h !== host && !h.endsWith("." + host) && !h.startsWith(host + "."),
      ),
    }
  })
  const flagged = hits.filter((h) => h.other && !h.own)
  const own = hits.filter((h) => h.own).length
  if (!flagged.length && own === rows.length) return
  const first = flagged[0]
  return {
    id: "identity",
    title: "Какую компанию описывает ИИ",
    lines: [
      "В текстах прямых ответов адрес " +
        host +
        " встречается в " +
        own +
        " из " +
        rows.length +
        " случаев. Здесь учитываются только домены в тексте, без отдельного списка источников.",
      ...(first
        ? [
            "В " +
              flagged.length +
              " из " +
              rows.length +
              " ответов есть похожий домен без вашего. Например, " +
              (PLATFORM_NAMES[first.platform] ?? first.platform) +
              " указывает " +
              first.other +
              " в ответе на вопрос «" +
              first.query +
              "».",
            "Возможна путаница между одноимёнными компаниями. Проверьте владельца другого домена и адреса в ответах. Отсутствие ссылки само по себе не доказывает ошибку.",
          ]
        : [
            "Без адреса сайта проверьте компанию по городу и контактам. Одного совпадения названия недостаточно.",
          ]),
      "На странице контактов и в карточках организации сверьте название, город, телефон и основной сайт. Используйте одно написание и дайте ссылку на " +
        host +
        ".",
      "Повторите прямые вопросы без изменений. Отдельно задайте их с городом и сопоставьте домены. Не смешивайте эту проверку с видимостью без подсказки.",
    ],
  }
}
