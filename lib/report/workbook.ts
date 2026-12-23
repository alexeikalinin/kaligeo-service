import JSZip from "jszip"
import { editorialOf, itemsOf } from "./editorial"
import type { RepeatPanel } from "../analysis/paid-series"

export async function workbook(snapshot: unknown) {
  const e = editorialOf(snapshot)
  const rows = [
    [
      "Срок",
      "Приоритет",
      "Страница",
      "Вопрос покупателя",
      "Что изменить",
      "Готовый текст",
      "Как проверить",
      "Ответственный и объём",
      "Статус",
    ],
  ]
  for (const r of e ? itemsOf(e) : []) {
    if (r.draft)
      rows.push([
        r.due ?? "",
        r.priority ?? "",
        r.draft.url,
        r.focus?.query ?? r.draft.intent,
        r.draft.placement,
        r.draft.copy + "\n" + r.draft.faq,
        r.draft.metric,
        r.effort ?? "Редактор",
        "К согласованию",
      ])
  }
  const panel = (snapshot as { analysisStages?: { repeats?: { value?: RepeatPanel } } })?.analysisStages
    ?.repeats?.value
  const sheets = [
    { name: "Внедрение", rows, widths: [16, 22, 42, 45, 55, 80, 65, 27, 22] },
    {
      name: "Цитирование",
      rows: [
        ["Страница", "Ответов со ссылкой"],
        ...(panel?.sources ?? []).map((x) => [x.url, String(x.count)]),
      ],
      widths: [85, 25],
    },
    {
      name: "Повторы",
      rows: [
        ["Вопрос", "Модель", "Назвали бренд", "Получено", "Серия"],
        ...(panel?.cells ?? []).map((x) => [
          x.query,
          x.platform,
          String(x.hits),
          String(x.count),
          x.complete ? "Полная" : "Неполная или сменилась модель",
        ]),
      ],
      widths: [75, 22, 20, 20, 36],
    },
  ]
  const zip = new JSZip()
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  const xml = (s: string) =>
    s
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
  const relations = (list: string[][]) =>
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    list
      .map(
        ([type, target], i) =>
          '<Relationship Id="rId' + (i + 1) + '" Type="' + rel + "/" + type + '" Target="' + target + '"/>',
      )
      .join("") +
    "</Relationships>"
  zip.file("_rels/.rels", relations([["officeDocument", "xl/workbook.xml"]]))
  zip.file(
    "xl/_rels/workbook.xml.rels",
    relations([
      ...sheets.map((_, i) => ["worksheet", "worksheets/sheet" + (i + 1) + ".xml"]),
      ["styles", "styles.xml"],
    ]),
  )
  zip.file(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      [
        ["workbook", "sheet.main"],
        ["styles", "styles"],
        ...sheets.map((_, i) => ["worksheets/sheet" + (i + 1), "worksheet"]),
      ]
        .map(
          ([file, type]) =>
            '<Override PartName="/xl/' +
            file +
            '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' +
            type +
            '+xml"/>',
        )
        .join("") +
      "</Types>",
  )
  zip.file(
    "xl/workbook.xml",
    '<workbook xmlns="' +
      ns +
      '" xmlns:r="' +
      rel +
      '"><sheets>' +
      sheets
        .map((x, i) => '<sheet name="' + x.name + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>')
        .join("") +
      "</sheets></workbook>",
  )
  zip.file(
    "xl/styles.xml",
    '<styleSheet xmlns="' +
      ns +
      '"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="12"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFCF48"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf xfId="0" fontId="1" fillId="2" applyFill="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  )
  sheets.forEach(({ widths, rows }, k) => {
    zip.file(
      "xl/worksheets/sheet" + (k + 1) + ".xml",
      '<worksheet xmlns="' +
        ns +
        '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
        widths
          .map(
            (w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>',
          )
          .join("") +
        "</cols><sheetData>" +
        rows
          .map(
            (r, i) =>
              '<row r="' +
              (i + 1) +
              '" ht="' +
              (!i ? 26 : k ? 50 : 325) +
              '" customHeight="1">' +
              r
                .map(
                  (v, j) =>
                    '<c r="' +
                    String.fromCharCode(65 + j) +
                    (i + 1) +
                    '" t="inlineStr" s="' +
                    (i ? 0 : 1) +
                    '"><is><t xml:space="preserve">' +
                    xml(v) +
                    "</t></is></c>",
                )
                .join("") +
              "</row>",
          )
          .join("") +
        '</sheetData><autoFilter ref="A1:' +
        String.fromCharCode(64 + widths.length) +
        rows.length +
        '"/></worksheet>',
    )
  })
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" })
}
