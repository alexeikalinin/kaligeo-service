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
          text:
            (brief.simulation ? "СИМУЛЯЦИЯ   /   " : "") +
            brief.label.split(" · ").at(-1) +
            "     /     " +
            date,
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
  const clear = { transparency: 100 }
  cover.addText("KaliGEO", {
    x: 0.73,
    y: 0.38,
    w: 4,
    h: 0.62,
    fontFace: "Instrument Serif",
    fontSize: 32,
    color: bone,
    margin: 0,
  })
  cover.addText(date, {
    x: 9,
    y: 0.55,
    w: 3.58,
    h: 0.32,
    fontFace: mono,
    fontSize: 13,
    color: bone,
    align: "right",
    margin: 0,
  })
  cover.addShape(deck.ShapeType.rect, {
    x: 0.74,
    y: 1.18,
    w: 11.85,
    h: 0.012,
    fill: { color: "505258" },
    line: clear,
  })
  for (let i = 0; i < 19; i++) {
    const r = 2.23 - i * 0.09
    cover.addShape(deck.ShapeType.ellipse, {
      x: 10.22 + i * 0.056 - r,
      y: 3.94 - i * 0.046 - r,
      w: 2 * r,
      h: 2 * r,
      line: { color: i === 18 ? lime : "A5AA96", width: 0.8 },
      fill: i === 18 ? { color: lime } : clear,
    })
  }
  cover.addText("— " + brief.label.split(" · ").at(-1)!.toUpperCase(), {
    x: 0.75,
    y: 1.55,
    w: 6.95,
    h: 0.42,
    fontFace: mono,
    fontSize: 14,
    color: lime,
    fit: "shrink",
    margin: 0,
  })
  cover.addText(brief.month ? "Динамика за месяц" : "Видимость в ответах ИИ", {
    x: 0.72,
    y: 2.08,
    w: 7.08,
    h: 0.69,
    fontFace: sans,
    fontSize: 29,
    fit: "shrink",
    color: bone,
    margin: 0,
  })
  cover.addText(data.companyName, {
    objectName: "Title",
    x: 0.7,
    y: 2.86,
    w: 7.02,
    h: 1.26,
    fontFace: sans,
    fontSize: 52,
    fit: "shrink",
    bold: true,
    color: bone,
    margin: 0,
  })
  cover.addText(brief.metric ?? "—", {
    x: 0.69,
    y: 4.47,
    w: 2.49,
    h: 1.1,
    fontFace: sans,
    fontSize: 52,
    bold: true,
    fit: "shrink",
    color: lime,
    margin: 0,
  })
  cover.addText(
    brief.summary
      ? brief.summary.hits +
          " из " +
          brief.summary.total +
          " ответов содержат название бренда без подсказки в вопросе."
      : "Доля ответов с упоминанием без подсказки.",
    {
      x: 3.31,
      y: 4.49,
      w: 4.16,
      h: 1.06,
      fontFace: sans,
      fontSize: 17,
      fit: "shrink",
      color: bone,
      margin: 0,
    },
  )
  if (brief.summary)
    cover.addText(
      "ВОПРОСОВ БЕЗ БРЕНДА   " +
        brief.summary.questions +
        "     /     РЕЖИМОВ API   " +
        brief.summary.platforms,
      {
        x: 0.75,
        y: 5.87,
        w: 7,
        h: 0.39,
        fontFace: mono,
        fontSize: 12,
        fit: "shrink",
        margin: 0,
        color: bone,
      },
    )
  if (!brief.simulation)
    cover.addText(
      brief.month
        ? brief.month.from + "   →   " + date + "     /     " + brief.month.delta
        : "Данные относятся только к выбранным вопросам и режимам API.",
      { x: 0.75, y: 6.67, w: 11.8, h: 0.39, fontFace: sans, fontSize: 14, color: bone, margin: 0 },
    )
  cover.addNotes(
    "Обсудите, для каких потребностей клиента важно появляться в ответах. Источник данных — журнал KaliGEO за " +
      date +
      ".",
  )
  function slide(title: string) {
    const s = deck.addSlide({ masterName: "Report" })
    s.addShape(deck.ShapeType.rect, {
      x: 0.65,
      y: 6.68,
      w: 12,
      h: 0.012,
      fill: { color: "D4D4CC" },
      line: clear,
    })
    s.addShape(deck.ShapeType.rect, { x: 0.65, y: 6.65, w: 0.71, h: 0.04, fill: { color: ink }, line: clear })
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
    if (brief.summary && title !== brief.summary.headline)
      s.addText("К выводам", {
        x: 10.15,
        y: 6.84,
        w: 1.38,
        h: 0.3,
        fontFace: mono,
        fontSize: 10,
        align: "right",
        color: grey,
        margin: 0,
        hyperlink: { slide: 2 },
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
  const reader = brief.summary
  const comparison = brief.sections.find(s => s.id === "competitors")
  const chartLimit = reader?.overviewRows.length && !brief.rivals?.length && comparison?.lines.length === 1
    ? comparison.lines[0] : undefined
  if (reader) {
    const summary = slide(reader.headline)
    summary.addText(reader.takeaway, {
      x: 0.65,
      y: 1.24,
      w: 12,
      h: 0.87,
      fontSize: 18,
      fontFace: sans,
      color: ink,
      fit: "shrink",
      margin: 0,
    })
    summary.addShape(deck.ShapeType.rect, {
      x: 0.65,
      y: 2.26,
      w: 12,
      h: 2.04,
      fill: { color: ink },
      line: { transparency: 100 },
    })
    reader.indicators.forEach((v, i) => {
      const x = 0.91 + i * 4
      summary.addText(v.label.toUpperCase(), {
        x,
        y: 2.43,
        w: 3.47,
        h: 0.3,
        fontFace: mono,
        fontSize: 13,
        color: i ? bone : lime,
        margin: 0,
        fit: "shrink",
      })
      summary.addText(v.value, {
        x,
        y: 2.81,
        w: 3.47,
        h: 0.65,
        fontFace: sans,
        bold: true,
        fontSize: 32,
        color: i ? bone : lime,
        margin: 0,
        fit: "shrink",
      })
      summary.addText(v.caption, {
        x,
        y: 3.55,
        w: 3.47,
        h: 0.57,
        fontFace: sans,
        fontSize: 14,
        color: bone,
        margin: 0,
        fit: "shrink",
      })
    })
    summary.addText(reader.reading, {
      x: 0.65,
      y: 4.39,
      w: 12,
      h: 0.48,
      fontSize: 13,
      fontFace: sans,
      color: grey,
      margin: 0,
      fit: "shrink",
    })
    summary.addText(reader.direct, {
      x: 0.65,
      y: 4.98,
      w: 12,
      h: 0.75,
      fontSize: 16,
      fontFace: sans,
      color: ink,
      margin: 0,
      fit: "shrink",
    })
    summary.addText("План на месяц →", {
      x: 0.65,
      y: 5.97,
      w: 3.1,
      h: 0.38,
      fontSize: 16,
      fontFace: sans,
      bold: true,
      color: ink,
      margin: 0,
      hyperlink: { slide: reader.example ? 4 : 3 },
    })
    summary.addText(reader.steps[0].text, {
      x: 3.7,
      y: 5.79,
      w: 8.95,
      h: 0.81,
      fontSize: 14,
      fontFace: sans,
      color: ink,
      margin: 0,
      fit: "shrink",
    })
    summary.addNotes(reader.takeaway + " " + reader.direct)
    const ex = reader.example
    if (ex) {
      const s = slide("Кого назвали в ответах на один вопрос")
      s.addText("«" + ex.query + "»", {
        x: 0.65,
        y: 1.26,
        w: 12,
        h: 0.87,
        fontSize: 21,
        fontFace: sans,
        fit: "shrink",
        margin: 0,
        color: ink,
      })
      ex.values.forEach((v, i) => {
        const y = 2.38 + i * 0.72
        s.addText(v.name + (i ? "" : "  ·  ваш бренд"), {
          x: 0.65,
          y,
          w: 4.85,
          h: 0.36,
          fontSize: 16,
          bold: true,
          fontFace: sans,
          color: ink,
          fit: "shrink",
          margin: 0,
        })
        s.addText(v.hits + " из " + ex.total, {
          x: 5.55,
          y,
          w: 1.2,
          h: 0.36,
          fontSize: 13,
          fontFace: mono,
          color: ink,
          align: "right",
          fit: "shrink",
          margin: 0,
        })
        for (const [w, color] of [
          [6.1, "E5E5E1"],
          [(6.1 * v.hits) / ex.total, i ? ink : lime],
        ] as const)
          if (w > 0)
            s.addShape(deck.ShapeType.rect, {
              x: 0.65,
              y: y + 0.42,
              w,
              h: 0.12,
              fill: { color },
              line: { transparency: 100 },
            })
      })
      s.addText(ex.source, {
        x: 7.25,
        y: 2.36,
        w: 5.3,
        h: 0.44,
        fontSize: 14,
        fontFace: mono,
        color: grey,
        margin: 0,
      })
      s.addText("«" + ex.excerpt + "»", {
        x: 7.25,
        y: 2.95,
        w: 5.33,
        h: 2.86,
        fontSize: 18,
        fontFace: sans,
        fit: "shrink",
        margin: 0,
        color: ink,
        valign: "top",
      })
      s.addText("Один ответ может содержать несколько названий. Учитываются и нейтральные упоминания.", {
        x: 0.65,
        y: 6.11,
        w: 12,
        h: 0.41,
        fontFace: sans,
        fontSize: 15,
        color: grey,
        margin: 0,
      })
      s.addNotes(ex.query + " " + ex.source + " " + ex.excerpt)
    }
    const plan = slide("План на месяц")
    reader.steps.forEach((step, i) => {
      const y = 1.38 + 1.74 * i
      plan.addShape(deck.ShapeType.rect, {
        x: 0.65,
        y,
        w: 0.72,
        h: 0.68,
        fill: { color: i ? "E5E5E1" : lime },
        line: clear,
      })
      plan.addText("0" + (i + 1), {
        x: 0.65,
        y,
        w: 0.72,
        align: "center",
        h: 0.65,
        fontFace: sans,
        fontSize: 23,
        bold: true,
        color: ink,
        margin: 0,
      })
      plan.addText(step.when + "\n" + step.owner, {
        x: 1.7,
        y,
        w: 3.38,
        h: 1.18,
        fontFace: mono,
        fontSize: 15,
        color: ink,
        margin: 0,
        fit: "shrink",
      })
      plan.addText(step.title, {
        x: 5.25,
        y,
        w: 7.34,
        h: 0.41,
        fontFace: sans,
        fontSize: 18,
        bold: true,
        margin: 0,
        color: ink,
        fit: "shrink",
      })
      plan.addText(step.text, {
        x: 5.25,
        y: y + 0.47,
        w: 7.34,
        h: 1.08,
        fontFace: sans,
        fontSize: 16,
        color: ink,
        margin: 0,
        fit: "shrink",
        valign: "top",
      })
    })
    if (reader.overviewRows.length) {
      const graph = slide("Кого называют чаще")
      graph.addText("Сравнение по одной выборке из " + reader.total + " ответов на вопросы без бренда.", {
        x: 0.65,
        y: 1.21,
        w: 12,
        h: 0.43,
        fontFace: sans,
        fontSize: 17,
        margin: 0,
        color: ink,
      })
      reader.overviewRows.forEach((v, i) => {
        const y = 1.77 + i * 0.57
        graph.addText(v.name, {
          x: 0.65,
          y,
          w: 3.12,
          h: 0.43,
          fontFace: sans,
          fontSize: 17,
          bold: true,
          margin: 0,
          color: ink,
          fit: "shrink",
        })
        graph.addShape(deck.ShapeType.rect, {
          x: 3.95,
          y: y + 0.13,
          w: 6.75,
          h: 0.16,
          fill: { color: "E5E5E1" },
          line: clear,
        })
        if (v.hits)
          graph.addShape(deck.ShapeType.rect, {
            x: 3.95,
            y: y + 0.13,
            w: (6.75 * v.hits) / reader.total,
            h: 0.16,
            fill: { color: i ? ink : lime },
            line: clear,
          })
        graph.addText(v.hits + " из " + reader.total, {
          x: 10.81,
          y,
          w: 1.84,
          h: 0.43,
          align: "right",
          fontFace: mono,
          fontSize: 15,
          margin: 0,
          color: ink,
          fit: "shrink",
        })
      })
      const chartContext = [reader.chartNote, chartLimit].filter(Boolean).join("\n")
      graph.addNotes(chartContext)
      graph.addText(chartContext, {
        x: 0.65,
        y: 4.55,
        w: 12,
        h: 1.04,
        fontFace: sans,
        fontSize: 13,
        margin: 0,
        color: grey,
        fit: "shrink",
      })
      graph.addText(reader.chartAction, {
        x: 0.65,
        y: 5.72,
        w: 12,
        h: 0.78,
        fontFace: sans,
        fontSize: 15,
        margin: [5, 12, 5, 12],
        color: bone,
        fill: { color: ink },
        fit: "shrink",
      })
    }
    plan.addNotes(reader.steps.map((s) => s.owner + " · " + s.text).join("\n"))
  }
  if (brief.simulation)
    cover.addText(
      "Для обоих периодов взята одна выборка. Это пример отчёта, фактической динамики пока нет.",
      {
        x: 0.8,
        y: 6.54,
        w: 11.4,
        h: 0.63,
        fontFace: sans,
        fontSize: 17,
        color: bone,
        margin: 0,
        fit: "shrink",
      },
    )
  const order = [
    "implementation-test",
    "change",
    "balance",
    "movement",
    "prior-check",
    "needs-change",
    "next-month",
    "recheck",
    "baseline",
    "decisions",
    ...brief.sections.filter((s) => s.id.startsWith("work-")).map((s) => s.id),
    "plan",
    "drafts",
    "result",
    "audiences",
    "competitors",
    "identity",
    "sources",
    ...brief.sections.map((s) => s.id).filter((k) => !["repeat", "versions"].includes(k)),
    "repeat",
    "versions",
  ]
  let sectionsShown=0
  for (const key of new Set(order)) {
    if(data.executive && (!["change","movement","implementation-test","repeat-change","repeat-panel","online-control","decisions","audiences","competitors","result","next-month","plan","native-links"].includes(key)||sectionsShown>=10))continue
    if (key === "drafts") {
      reader?.drafts.forEach((draft, i) => {
        const s = slide("Текст для согласования   /   " + (i + 1))
        s.addText(draft.url, {
          x: 0.65,
          y: 1.32,
          w: 12,
          h: 0.42,
          fontFace: mono,
          fontSize: 13,
          fit: "shrink",
          margin: 0,
          hyperlink: { url: draft.url },
          color: grey,
        })
        s.addText(draft.title, {
          x: 0.65,
          y: 1.92,
          w: 12,
          h: 0.61,
          fontFace: sans,
          bold: true,
          fontSize: 23,
          fit: "shrink",
          margin: 0,
          color: ink,
        })
        s.addText(draft.copy, {
          x: 0.65,
          y: 2.66,
          w: 12,
          h: 1.7,
          fontFace: sans,
          fontSize: 19,
          fit: "shrink",
          margin: 0,
          color: ink,
          valign: "top",
        })
        s.addText(draft.faq, {
          x: 0.65,
          y: 4.49,
          w: 12,
          h: 1.05,
          fontFace: sans,
          fontSize: 17,
          fit: "shrink",
          margin: 0,
          color: ink,
          bold: true,
        })
        s.addText(draft.placement, {
          x: 0.65,
          y: 5.71,
          w: 12,
          h: 0.85,
          fontFace: sans,
          fontSize: 15,
          fit: "shrink",
          margin: 0,
          color: grey,
        })
        s.addNotes([draft.url, draft.title, draft.copy, draft.faq, draft.placement].join("\n"))
      })
      continue
    }
    const section = brief.sections.find((s) => s.id === key)
    // Suppress a standalone page only when the chart already carries its full text.
    if (!section || (key === "competitors" && chartLimit)) continue
    sectionsShown++
    const notes = ["Журнал ответов KaliGEO за " + date, ...section.lines].join("\n")
    if (key === "implementation-test") {
      const test = slide(section.title)
      const labels = ["Вопрос", "Замер", "Адрес", "Внедрение", "Через месяц", "Поиск"]
      let y = 1.32
      const weights = section.lines.map((l) => Math.ceil(l.length / 76) + 1.2)
      section.lines.forEach((line, i) => {
        const h = (5.2 * weights[i]) / weights.reduce((a, b) => a + b, 0)
        test.addShape(deck.ShapeType.rect, {
          x: 0.65,
          y,
          w: 12,
          h: 0.012,
          fill: { color: "D4D4CC" },
          line: clear,
        })
        test.addText(labels[i], {
          x: 0.65,
          y,
          w: 2.08,
          h,
          fontFace: mono,
          fontSize: 13,
          fit: "shrink",
          margin: 0,
          color: grey,
        })
        test.addText(line, {
          x: 2.79,
          y: y + 0.025,
          w: 9.85,
          h: h - 0.05,
          fontSize: i ? 16 : 18,
          fontFace: sans,
          bold: !i,
          margin: 0,
          fit: "shrink",
          color: ink,
          ...(i === 2 ? { hyperlink: { url: line } } : {}),
        })
        y += h
      })
      test.addNotes(notes)
      continue
    }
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
      const [query, url, fact, task, example, check, repeat] = section.lines
      const number = section.id.slice(5)
      const observation = slide(section.title)
      observation.addText("— ЗАДАНИЕ " + number + "   /   ВОПРОС ПОКУПАТЕЛЯ", {
        x: 0.65,
        y: 1.35,
        w: 12,
        h: 0.35,
        fontFace: mono,
        fontSize: 13,
        color: grey,
        margin: 0,
      })
      observation.addText(query, {
        x: 0.65,
        y: 1.86,
        w: 12,
        h: 1.52,
        fontFace: sans,
        fontSize: 24,
        bold: true,
        color: ink,
        margin: 0,
        fit: "shrink",
        valign: "top",
      })
      observation.addShape(deck.ShapeType.rect, {
        x: 0.65,
        y: 3.58,
        w: 12,
        h: 2.86,
        fill: { color: ink },
        line: clear,
      })
      observation.addText(url, {
        x: 0.94,
        y: 3.83,
        w: 11.4,
        h: 0.5,
        fontFace: mono,
        fontSize: 14,
        color: lime,
        margin: 0,
        fit: "shrink",
        ...(/^https:\/\/\S+$/.test(url) ? { hyperlink: { url } } : {}),
      })
      observation.addText(fact, {
        x: 0.94,
        y: 4.48,
        w: 11.4,
        h: 1.69,
        fontFace: sans,
        fontSize: 19,
        fit: "shrink",
        color: bone,
        margin: 0,
        valign: "top",
      })
      observation.addNotes(notes)
      const action = slide("Задание " + number + "   /   Что изменить и как проверить")
      const rows = [
        ["Правка", task.replace(/^Что сделать — /, "")],
        ["Пример", example],
        ["Проверка", check.replace(/^Как проверить правку — /, "")],
        [
          "Через 30 дней",
          repeat.replace(
            /^Повторите тот же вопрос в тех же режимах через 30 дней\. /,
            "Повторите вопрос в тех же режимах. ",
          ),
        ],
      ]
      const weights = rows.map(([, text]) => Math.max(2, Math.ceil(text.length / 72)) + 0.6)
      let y = 1.37
      rows.forEach(([label, text], i) => {
        const h = (5.17 * weights[i]) / weights.reduce((sum, n) => sum + n, 0)
        action.addShape(deck.ShapeType.rect, {
          x: 0.65,
          y,
          w: 12,
          h: 0.012,
          fill: { color: "D4D4CC" },
          line: clear,
        })
        action.addText(label, {
          x: 0.65,
          y: y + 0.07,
          w: 2.57,
          h: h - 0.14,
          fontFace: sans,
          fontSize: 17,
          bold: true,
          margin: 0,
          fit: "shrink",
          color: ink,
        })
        action.addText(text, {
          x: 3.26,
          y: y + 0.07,
          w: 9.39,
          h: h - 0.14,
          fontFace: sans,
          fontSize: 17,
          margin: 0,
          fit: "shrink",
          color: ink,
        })
        y += h
      })
      action.addNotes(notes)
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
    if (key === "landing-0" && !reader) {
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
    if ((key.startsWith("publication-") || key.startsWith("alternative-")) && section.lines.length >= 7) {
      const s = slide(section.title)
      const [query, answer, ...rest] = section.lines
      s.addText(query, {
        x: 0.65,
        y: 1.2,
        w: 12,
        h: 0.76,
        fontSize: 19,
        fontFace: sans,
        bold: true,
        fit: "shrink",
        margin: 0,
        color: ink,
      })
      s.addShape(deck.ShapeType.rect, {
        x: 0.65,
        y: 2.13,
        w: 5.42,
        h: 4.32,
        fill: { color: ink },
        line: { transparency: 100 },
      })
      s.addText("ОТВЕТ СИСТЕМЫ", {
        x: 0.93,
        y: 2.31,
        w: 4.86,
        h: 0.42,
        fontSize: 13,
        fontFace: mono,
        color: lime,
        margin: 0,
      })
      s.addText(answer, {
        x: 0.93,
        y: 2.91,
        w: 4.86,
        h: 3.26,
        fontSize: 18,
        fontFace: sans,
        fit: "shrink",
        margin: 0,
        color: bone,
        valign: "top",
      })
      const cut = rest.findIndex((l) => l.startsWith("Возможный критерий") || l.startsWith("Что может быть"))
      const evidence = rest.slice(0, cut < 0 ? 2 : cut)
      const links = evidence.filter((l) => /^https:\/\/\S+$/.test(l))
      s.addText(evidence.filter((l) => !links.includes(l)).join("\n\n"), {
        x: 6.48,
        y: 2.1,
        w: 6.12,
        h: 3.43,
        fontFace: sans,
        fontSize: 17,
        fit: "shrink",
        margin: 0,
        color: ink,
        valign: "top",
      })
      links.slice(0, 2).forEach((url, j) =>
        s.addText("Открыть " + new URL(url).hostname, {
          x: 6.48,
          y: 5.58 + 0.42 * j,
          w: 6.12,
          h: 0.39,
          fontFace: sans,
          fontSize: 15,
          margin: 0,
          fit: "shrink",
          hyperlink: { url },
          color: ink,
        }),
      )
      s.addNotes(notes)
      const next = slide("Что проверить   /   " + section.title.split(" · ").at(-1))
      const lines = rest.slice(evidence.length)
      const weights = lines.map((l) => Math.ceil(l.length / 87) + 0.6)
      const step = 5.1 / weights.reduce((a, b) => a + b, 0)
      let top = 1.35
      lines.forEach((l, i) => {
        const h = step * weights[i]
        next.addShape(deck.ShapeType.rect, {
          x: 0.65,
          y: top,
          w: 12,
          h: 0.012,
          fill: { color: "D4D4CC" },
          line: clear,
        })
        next.addText(String(i + 1).padStart(2, "0"), {
          x: 0.65,
          y: top,
          w: 0.63,
          h: h - 0.05,
          fontSize: 15,
          fontFace: mono,
          color: grey,
          margin: 0,
          fit: "shrink",
        })
        next.addText(l, {
          x: 1.45,
          y: top,
          w: 11.17,
          h: h - 0.05,
          fontSize: i === 0 ? 20 : 17,
          bold: i === 0,
          fontFace: sans,
          fit: "shrink",
          margin: 0,
          color: i === lines.length - 1 ? grey : ink,
        })
        top += h
      })
      next.addNotes(notes)
      continue
    }
    if (
      key === "source-pages" ||
      key === "brand-review" ||
      key === "next-month" ||
      key === "recheck" ||
      key.startsWith("landing-")
    ) {
      const blocks: string[][] = [[]]
      let size = 0
      for (const line of section.lines) {
        const units = Math.ceil(line.length / 83) + 0.7
        if (size && size + units > 17) {
          blocks.push([])
          size = 0
        }
        blocks[blocks.length - 1].push(line)
        size += units
      }
      blocks.forEach((block, i) => {
        const detail = slide(
          section.title + (blocks.length > 1 ? "   ·   " + (i + 1) + "/" + blocks.length : ""),
        )
        let y = 1.36
        const units = block.map((l) => Math.ceil(l.length / 83) + 0.7)
        const step = 5.1 / units.reduce((a, b) => a + b, 0)
        block.forEach((l, j) => {
          const link = /^https:\/\/\S+$/.test(l),
            h = step * units[j]
          if (!j && !i)
            detail.addShape(deck.ShapeType.rect, {
              x: 0.65,
              y,
              w: 12,
              h: h - 0.05,
              fill: { color: ink },
              line: clear,
            })
          else
            detail.addShape(deck.ShapeType.rect, {
              x: 0.65,
              y,
              w: 12,
              h: 0.012,
              fill: { color: "D4D4CC" },
              line: clear,
            })
          detail.addText(link ? "Открыть источник · " + new URL(l).hostname : l, {
            x: 0.84,
            y,
            w: 11.62,
            h: h - 0.06,
            fontFace: sans,
            fontSize: units.length <= 3 ? 20 : 17,
            fit: "shrink",
            margin: 0.08,
            color: !i && !j ? bone : ink,
            bold: !i && !j,
            ...(link ? { hyperlink: { url: l } } : {}),
          })
          y += h
        })
        detail.addNotes(notes)
      })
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
