import pptxgen from "pptxgenjs"
import type { PptxReportData } from "./pptx-gen"
import type { DecisionBrief } from "./decision-brief"

const ink = "0F1115",
  bone = "FAFAF7",
  lime = "C8F24A",
  grey = "6A6D75",
  sans = "Inter Tight",
  mono = "JetBrains Mono"
export async function measuredDeck(data: PptxReportData, brief: DecisionBrief) {
  const deck = new pptxgen()
  deck.layout = "LAYOUT_WIDE"
  deck.author = "KaliGEO"
  deck.title = data.companyName + " – Видимость в ответах ИИ"
  deck.theme = { headFontFace: sans, bodyFontFace: sans }
  const date = data.completedAt
    ? new Date(data.completedAt).toLocaleDateString("ru-RU", { timeZone: "Europe/Minsk" })
    : ""
  deck.defineSlideMaster({
    title: "Report",
    background: { color: bone },
    objects: [
      {
        text: {
          text: "KaliGEO",
          options: {
            x: 0.65,
            y: 6.78,
            w: 2,
            h: 0.43,
            fontFace: "Instrument Serif",
            fontSize: 19,
            margin: 0,
            color: ink,
          },
        },
      },
      {
        text: {
          text: brief.label + "     /     " + date,
          options: { x: 3, y: 6.84, w: 7, h: 0.31, fontFace: mono, fontSize: 10, margin: 0, color: grey },
        },
      },
    ],
    slideNumber: {
      x: 11.7,
      y: 6.84,
      w: 0.9,
      h: 0.3,
      align: "right",
      fontFace: mono,
      fontSize: 10,
      color: grey,
    },
  })
  const cover = deck.addSlide()
  cover.background = { color: ink }
  cover.addText("KaliGEO", {
    x: 0.8,
    y: 0.58,
    w: 5,
    h: 0.78,
    fontFace: "Instrument Serif",
    fontSize: 38,
    color: lime,
    margin: 0,
  })
  cover.addText(data.companyName, {
    objectName: "Title",
    x: 0.8,
    y: 2,
    w: 11.6,
    h: 1.55,
    fontFace: sans,
    fontSize: 56,
    bold: true,
    fit: "shrink",
    margin: 0,
    color: bone,
  })
  const audience = brief.audiences?.[0]
  const headline = audience
    ? audience.name.split(" / ").at(-1) +
      " — " +
      audience.hits +
      " из " +
      audience.total +
      " ответов с упоминанием"
    : "Видимость в ответах ИИ"
  cover.addText(
    brief.month
      ? "За месяц  " +
          brief.month.delta +
          "     /     " +
          brief.month.total.before +
          " → " +
          brief.month.total.after +
          " упоминаний из " +
          brief.month.total.total
      : headline,
    {
      x: 0.8,
      y: 3.6,
      w: 11.5,
      h: 1.28,
      fit: "shrink",
      fontFace: sans,
      fontSize: 28,
      color: bone,
      margin: 0,
    },
  )
  cover.addText(brief.label.toUpperCase() + "     /     " + date, {
    x: 0.8,
    y: 6,
    w: 11.5,
    h: 0.45,
    fontFace: mono,
    fontSize: 14,
    color: lime,
    margin: 0,
  })
  cover.addNotes(
    "Обсудите, для каких потребностей клиента важно появляться в ответах. Источник данных — журнал KaliGEO за " +
      date +
      ".",
  )
  function slide(title: string) {
    const s = deck.addSlide({ masterName: "Report" })
    s.addText(title, {
      objectName: "Title",
      x: 0.65,
      y: 0.39,
      w: 12,
      h: 0.76,
      fontFace: sans,
      fontSize: 33,
      fit: "shrink",
      margin: 0,
      color: ink,
      bold: true,
    })
    return s
  }
  function bars(
    title: string,
    values: { name: string; hits: number; total: number }[],
    caption: string,
    notes: string,
  ) {
    const s = slide(title)
    const gap = Math.min(1.58, 4.14 / values.length)
    values.forEach((v, i) => {
      const y = 1.65 + gap * i
      const ratio = v.total ? v.hits / v.total : 0
      s.addText(v.name, {
        x: 0.65,
        y,
        w: 9.1,
        h: 0.43,
        fontFace: sans,
        fontSize: 19,
        fit: "shrink",
        margin: 0,
        color: ink,
      })
      s.addText(v.hits + "/" + v.total + "   ·   " + Math.round(ratio * 100) + "%", {
        x: 9.75,
        y,
        w: 2.9,
        h: 0.43,
        fontFace: sans,
        fontSize: 19,
        bold: true,
        align: "right",
        margin: 0,
        color: ink,
      })
      for (const [w, color] of [
        [12, "E1E3DB"],
        [12 * ratio, ink],
      ] as const)
        if (w > 0)
          s.addShape(deck.ShapeType.rect, {
            x: 0.65,
            y: y + 0.53,
            w,
            h: 0.17,
            fill: { color },
            line: { color, transparency: 100 },
          })
    })
    s.addText(caption, {
      x: 0.65,
      y: 5.86,
      w: 12,
      h: 0.62,
      fontFace: sans,
      fontSize: 16,
      fit: "shrink",
      margin: 0,
      color: grey,
    })
    s.addNotes(notes)
  }
  const order = brief.month
    ? [
        "change",
        "balance",
        "movement",
        "needs-change",
        "prior-check",
        "paired-examples",
        "citation-change",
        "recheck",
        "next-month",
        "plan",
        "repeat",
        "versions",
      ]
    : [
        "change",
        "balance",
        "prior-check",
        "movement",
        "needs-change",
        "next-month",
        "recheck",
        "result",
        "audiences",
        "economics",
        "decisions",
        "identity",
        "competitors",
        "gaps",
        "priority",
        "benchmark",
        "peers",

        "midpoint",
        ...brief.sections.filter((s) => s.id.startsWith("work-")).map((s) => s.id),
        "landing-0",
        "content",
        "plan",
        "sources",
        "repeat",
        "versions",
      ]
  const alternatives = brief.sections.filter(s=>s.id.startsWith("publication-") || s.id.startsWith("alternative-") || s.id==="comparison-limit").map(s=>s.id)
  order.splice(order.indexOf(brief.month ? "plan" : "decisions"),0,...alternatives)
  for (const key of order) {
    const section = brief.sections.find((s) => s.id === key)
    if (!section) continue
    const notes = ["Журнал ответов KaliGEO за " + date, ...section.lines].join("\n")
    if (key === "audiences" && brief.audiences?.length) {
      bars("Где бренд появляется реже", brief.audiences.slice(0, 5), section.lines.at(-1)!, notes)
      continue
    }
    if (key === "competitors" && brief.rivals?.length) {
      bars(
        "Частота упоминаний в одной выборке",
        brief.rivals,
        "Доли рассчитаны на всех ответах без подсказки бренда. Один ответ может содержать несколько названий. Это не доли рынка.",
        notes,
      )
      continue
    }
    if (section.id.startsWith("work-") && section.lines.length === 7) {
      const s = slide(section.title)
      const [query, url, fact, task, example, check, repeat] = section.lines
      for (const [x, caption, lines] of [
        [0.65, "— НАБЛЮДЕНИЕ", [query, url, fact]],
        [6.88, "— ПРАВКА И ПРОВЕРКА", [task, example, check]],
      ] as const) {
        s.addText(caption, {
          x,
          y: 1.43,
          w: 5.74,
          h: 0.37,
          fontFace: mono,
          fontSize: 13,
          color: grey,
          margin: 0,
        })
        s.addText(lines.join("\n\n"), {
          x,
          y: 2,
          w: 5.74,
          h: 3.98,
          fontFace: sans,
          fontSize: x < 1 ? 19 : 17,
          valign: "top",
          fit: "shrink",
          margin: 0,
          color: ink,
        })
      }
      s.addText(repeat, {
        x: 0.65,
        y: 6.05,
        w: 12,
        h: 0.5,
        fontFace: sans,
        fontSize: 15,
        bold: true,
        margin: 0,
        fit: "shrink",
        color: ink,
      })
      s.addNotes(notes)
      continue
    }
    if (section.id === "versions") {
      const s = slide(section.title)
      const rows = section.lines.slice(0, -1).map((l) => l.split("   ").map((text) => ({ text })))
      if (rows.length)
        s.addTable(rows, {
          x: 0.65,
          y: 1.35,
          w: 12,
          h: 4.15,
          colW: [5, 7],
          autoPage: false,
          fontFace: sans,
          fontSize: 16,
          color: ink,
          margin: 0.065,
          border: { type: "solid", pt: 0.5, color: "E5E5E1" },
        })
      s.addText(section.lines.at(-1)!, {
        x: 0.65,
        y: 5.74,
        w: 12,
        h: 0.76,
        fontFace: sans,
        fontSize: 15,
        color: grey,
        margin: 0,
        fit: "shrink",
      })
      s.addNotes(notes)
      continue
    }
    if (key === "change" && brief.month) {
      const summary = slide(section.title)
      const m = brief.month.total
      const old = m.before / m.total,
        now = m.after / m.total
      for (const [i, rate] of [old, now].entries()) {
        const y = 1.48 + 1.15 * i
        summary.addText([brief.month.from, date][i], {
          x: 0.65,
          y,
          w: 2.05,
          h: 0.55,
          fontFace: mono,
          fontSize: 15,
          color: ink,
          margin: 0,
        })
        for (const [width, color] of [
          [7.5, "E4E6DD"],
          [7.5 * rate, i ? ink : "969C8D"],
        ] as const) {
          if (width > 0)
            summary.addShape(deck.ShapeType.rect, {
              x: 2.83,
              y: y + 0.1,
              w: width,
              h: 0.35,
              fill: { color },
              line: { transparency: 100 },
            })
        }
        summary.addText((i ? m.after : m.before) + "/" + m.total + " · " + Math.round(rate * 100) + "%", {
          x: 10.46,
          y,
          w: 2.2,
          h: 0.55,
          fontFace: sans,
          fontSize: 19,
          align: "right",
          fit: "shrink",
          bold: true,
          margin: 0,
          color: ink,
        })
      }
      summary.addText(brief.month.delta, {
        x: 0.65,
        y: 3.88,
        w: 3.42,
        h: 1.04,
        fontFace: sans,
        fontSize: 37,
        bold: true,
        highlight: lime,
        fit: "shrink",
        margin: 0,
        color: ink,
      })
      summary.addText(section.lines.slice(2, -1).slice(0, 4).join("\n"), {
        x: 4.18,
        y: 3.6,
        w: 8.42,
        h: 1.94,
        fontFace: sans,
        fontSize: 18,
        fit: "shrink",
        margin: 0,
        color: ink,
      })
      summary.addText("Доля ответов с упоминанием на шкале от 0 до 100%. Разница рассчитана до округления.", {
        x: 0.65,
        y: 5.88,
        w: 12,
        h: 0.55,
        fontFace: sans,
        fontSize: 15,
        color: grey,
        margin: 0,
      })
      summary.addNotes(notes)
      continue
    }
    if (key === "movement" && brief.month) {
      const slideRows = [
        ["Система", "Было", "Стало", "Появилось", "Исчезло"],
        ...[...brief.month.platforms, brief.month.total].map((r) => [
          r.name,
          r.before + "/" + r.total,
          r.after + "/" + r.total,
          String(r.gains),
          String(r.losses),
        ]),
      ]
      const table = slide(section.title)
      table.addTable(
        slideRows.map((row, i) =>
          row.map((v, j) => ({
            text: v,
            options: {
              align: j ? ("right" as const) : ("left" as const),
              bold: !i || !j || i === slideRows.length - 1,
              fill: { color: !i ? lime : i === slideRows.length - 1 ? "E7F5BD" : bone },
            },
          })),
        ),
        {
          x: 0.65,
          y: 1.35,
          w: 12,
          h: 4.65,
          colW: [4, 2, 2, 2, 2],
          fontFace: sans,
          fontSize: 15,
          color: ink,
          margin: 0.065,
          border: { type: "solid", pt: 0.5, color: "E5E5E1" },
          autoPage: false,
        },
      )
      table.addText("Появления и потери считаются по одинаковым парам вопроса и системы.", {
        x: 0.65,
        y: 6.12,
        w: 12,
        h: 0.42,
        fontFace: sans,
        fontSize: 15,
        color: grey,
        margin: 0,
      })
      table.addNotes(notes)
      continue
    }
    if (key === "landing-0") {
      const pages = brief.sections.filter((r) => r.id.startsWith("landing-"))
      const summary = slide("Какие страницы подготовить")
      pages.forEach((v, i) => {
        const y = 1.45 + i * 1.48
        summary.addShape(deck.ShapeType.rect, {
          x: 0.65,
          y,
          w: 3.85,
          h: 1.32,
          fill: { color: i === 0 ? lime : "E7E8E2" },
          line: { transparency: 100 },
        })
        summary.addText(v.title.split(" · ").slice(1).join(" · "), {
          x: 0.86,
          y,
          w: 3.45,
          h: 1.32,
          color: ink,
          fontFace: sans,
          fontSize: 19,
          fit: "shrink",
          bold: true,
          margin: 0,
        })
        summary.addText(v.lines[2], {
          x: 4.85,
          y,
          w: 7.78,
          h: 1.32,
          color: ink,
          fontFace: sans,
          fontSize: 17,
          fit: "shrink",
          margin: 0,
        })
      })
      summary.addText(
        "Подробные задания и критерии приёмки — в разделе «Техническое задание» основного отчёта.",
        { x: 0.65, y: 6.06, w: 12, h: 0.42, fontFace: sans, fontSize: 15, color: grey, margin: 0 },
      )
      summary.addNotes(pages.map((v) => v.lines.join("\n")).join("\n\n"))
      continue
    }
    const s = slide(section.title)
    if (key === "plan" && section.lines.length === 3) {
      section.lines.forEach((v, i) => {
        const x = 0.65 + 4.08 * i
        s.addText(["30", "60", "90"][i] + " дней", {
          x,
          y: 1.75,
          w: 3.75,
          h: 0.9,
          fontFace: sans,
          fontSize: 35,
          bold: true,
          margin: 0,
          color: ink,
          highlight: lime,
        })
        s.addText(
          v.replace(/^До \d+-го дня[ ·]*/, "").replace(/^./, (z) => z.toUpperCase()),
          {
            x,
            y: 3,
            w: 3.7,
            h: 3.24,
            fontFace: sans,
            fontSize: 18,
            margin: 0,
            fit: "shrink",
            valign: "top",
            color: ink,
          },
        )
      })
      s.addNotes(notes)
      continue
    }
    if (key === "economics" || key === "peers") {
      const rows = section.lines.slice(
        0,
        key === "peers" ? -1 : section.lines.findIndex((l) => !/^\d+\. /.test(l)),
      )
      const step = 4.05 / Math.max(1, rows.length)
      rows.forEach((v, i) => {
        const y = 1.38 + step * i
        s.addShape(deck.ShapeType.rect, {
          x: 0.65,
          y,
          w: 12,
          h: step - 0.06,
          fill: { color: i === 0 ? "E7F5BD" : "EEEEE8" },
          line: { transparency: 100 },
        })
        s.addText(String(i + 1).padStart(2, "0"), {
          x: 0.82,
          y,
          w: 0.78,
          h: step - 0.06,
          fontFace: mono,
          fontSize: 17,
          margin: 0,
          color: ink,
        })
        s.addText(v.replace(/^\d+\. /, ""), {
          x: 1.75,
          y,
          w: 10.7,
          h: step - 0.07,
          fontFace: sans,
          fontSize: v.length > 120 ? 15 : 18,
          margin: 0,
          fit: "shrink",
          color: ink,
        })
      })
      s.addText(section.lines.slice(rows.length).join(" "), {
        x: 0.65,
        y: 5.54,
        w: 12,
        h: 1,
        fontFace: sans,
        fontSize: 15,
        margin: 0,
        fit: "shrink",
        color: grey,
      })
      s.addNotes(notes)
      continue
    }
    const lead = key === "result"
    if (lead)
      s.addText(brief.metric ?? "", {
        x: 0.65,
        y: 1.55,
        w: 3.2,
        h: 1.25,
        fontFace: sans,
        fontSize: 60,
        bold: true,
        color: ink,
        highlight: lime,
        fit: "shrink",
        margin: 0,
      })
    const lines =
      key === "benchmark"
        ? [
            section.lines[0],
            section.lines.slice(1, 3).join("\n"),
            section.lines.slice(3, 5).join("\n"),
            section.lines[5],
            section.lines[6],
          ]
        : key === "identity"
          ? section.lines
          : key === "content" || lead
            ? section.lines.slice(0, 3)
            : section.lines
    const weight = lines.map((l) => Math.max(1, Math.ceil(l.length / (lead ? 60 : 88))) + 0.65)
    const total = weight.reduce((a, b) => a + b, 0)
    let top = 1.4
    lines.forEach((line, i) => {
      const h = (5.04 * weight[i]) / total
      const emphasis =
        (key === "decisions" && i === 0) ||
        (key === "gaps" && i === 0) ||
        (i === 1 && lead) ||
        (key === "priority" && i === 1) ||
        (key === "benchmark" && i === 3)
      const x = lead ? 4.12 : 0.65
      const w = lead ? 8.47 : 12
      if (emphasis)
        s.addShape(deck.ShapeType.rect, {
          x,
          y: top,
          w,
          h: h - 0.06,
          fill: { color: "E7F5BD" },
          line: { transparency: 100 },
        })
      s.addText(line, {
        x: x + 0.1,
        y: top + 0.015,
        w: w - 0.22,
        h: h - 0.11,
        fontFace: sans,
        fontSize: total > 13 ? 16 : total > 10 ? 18 : 21,
        bold: emphasis,
        margin: 0,
        fit: "shrink",
        color: ink,
      })
      top += h
    })
    s.addNotes(notes)
    if (section.id === "result" && brief.matrix?.length) {
      const s = slide("Упоминания без подсказки бренда")
      const table = brief.matrix.map((row, i) =>
        row.map((text, j) => ({
          text,
          options: {
            align: j ? ("right" as const) : ("left" as const),
            bold: !i || !j,
            fill: { color: i ? bone : lime },
          },
        })),
      )
      const count = table[0].length
      s.addTable(table, {
        x: 0.65,
        y: 1.38,
        w: 12,
        h: 4.7,
        colW: count === 5 ? [2.4, 2, 1.2, 3.2, 3.2] : Array(count).fill(12 / count),
        fontFace: sans,
        fontSize: 15,
        color: ink,
        margin: 0.065,
        border: { type: "solid", pt: 0.5, color: "E5E5E1" },
        autoPage: false,
      })
      s.addNotes(
        "Для каждой системы показаны ответы с названием бренда и все ответы на вопросы без бренда. Источник — журнал ответов KaliGEO.",
      )
    }
  }
  return (await deck.write({ outputType: "nodebuffer" })) as Buffer
}
