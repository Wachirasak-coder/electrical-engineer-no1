import { PDFDocument, rgb, type PDFFont } from "pdf-lib"
import fontkit from "@pdf-lib/fontkit"
import { EIT2564_RIGHTS as RIGHTS_STATUS, EIT2564_STATUS as DATA_STATUS } from "../engine/eit2564.ts"
import { fmt, statusLabel } from "../engine/format.ts"
import type { Check, Circuit, Dataset, Project } from "../engine/types.ts"

export type PdfStats = { pages: number; bannerPages: number; headerDraws: number }

export async function renderReportPdf(title: string, blocks: string[], fontBytes: Uint8Array, banner: string): Promise<{ bytes: Uint8Array; stats: PdfStats }> {
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const font = await pdf.embedFont(fontBytes, { subset: false, customName: "Sarabun" })
  const pageWidth = 595.28
  const pageHeight = 841.89
  const margin = 40
  const bannerHeight = 36
  let page = pdf.addPage([pageWidth, pageHeight])
  let y = pageHeight - margin
  let pages = 1
  let bannerPages = 0
  let headerDraws = 0
  let lastHeader = ""
  const drawn: string[] = []

  const newPage = () => {
    page = pdf.addPage([pageWidth, pageHeight])
    pages += 1
    y = pageHeight - margin
    paintBanner()
    if (lastHeader) {
      headerDraws += 1
      const used = draw(lastHeader, 10, y, pageWidth - margin * 2)
      y -= used + 6
    }
  }
  const paintBanner = () => {
    page.drawRectangle({ x: margin, y: y - 28, width: pageWidth - margin * 2, height: 28, color: rgb(1, 0.965, 0.91) })
    draw(banner, 8, y - 18, pageWidth - margin * 2 - 8)
    y -= bannerHeight
    bannerPages += 1
  }
  const draw = (text: string, size: number, top: number, maxWidth: number) => {
    const lines = wrap(text, font, size, maxWidth)
    let cursor = top
    for (const line of lines) {
      page.drawText(line, { x: margin + 4, y: cursor, size, font, color: rgb(0.1, 0.17, 0.23) })
      drawn.push(line)
      cursor -= size + 3
    }
    return top - cursor
  }
  paintBanner()
  draw(title, 14, y, pageWidth - margin * 2)
  y -= 22
  for (const block of blocks) {
    const height = wrap(block, font, 10, pageWidth - margin * 2).length * 13 + 8
    if (y - height < margin) newPage()
    if (block.startsWith("หัวตาราง")) {
      lastHeader = block
      headerDraws += 1
    }
    const used = draw(block, 10, y, pageWidth - margin * 2)
    y -= used + 6
  }
  const bytes = await pdf.save({ useObjectStreams: false })
  return { bytes, stats: { pages, bannerPages, headerDraws }, drawn } as { bytes: Uint8Array; stats: PdfStats }
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = []
  let line = ""
  for (const ch of text) {
    const next = line + ch
    if (font.widthOfTextAtSize(next, size) > maxWidth && line) {
      lines.push(line)
      line = ch === " " ? "" : ch
    } else line = next
  }
  if (line) lines.push(line)
  return lines.length ? lines : [""]
}

export function reportBlocks(project: Project, circuit: Circuit, dataset: Dataset): string[] {
  const fresh = circuit.committed && circuit.committed.datasetId === dataset.id
  const lines = [
    `โครงการ ${project.name}`,
    `วงจร ${circuit.number} ${circuit.name} จาก ${circuit.from} ถึง ${circuit.to}`,
    `วันที่ ${new Date().toLocaleDateString("th-TH")}`,
    `ชุดข้อมูล ${dataset.name} ฉบับ ${dataset.edition}`,
    `สถานะข้อมูล ${dataset.dataStatus || DATA_STATUS}`,
    `สิทธิ์เผยแพร่ ${dataset.rightsStatus || RIGHTS_STATUS}`,
    `ที่มาของตัวเลข ${dataset.source}`,
    fresh ? "ผลนี้คำนวณจากข้อมูลนำเข้าปัจจุบัน" : "ผลยังไม่พร้อม: รอคำนวณใหม่หรือยังไม่เคยคำนวณ",
  ]
  if (!circuit.committed || !fresh) return lines
  const committed = circuit.committed
  lines.push(`กระแสออกแบบ ${fmt(committed.cable.ibA, 2)} A`)
  lines.push(`ขนาดสาย ${committed.cable.recommendedSizeMm2 ?? "—"} mm²`)
  lines.push(`เบรกเกอร์ ${fmt(committed.breaker.inA, 0)} A`)
  lines.push(`แรงดันตกช่วง ${fmt(committed.voltageDrop.sectionDropV, 2)} V (${fmt(committed.voltageDrop.sectionDropPct, 2)} %)`)
  lines.push("หัวตาราง สถานะ | รายการ | สรุป")
  for (const check of [
    ...committed.cable.checks,
    ...committed.breaker.checks,
    ...committed.voltageDrop.checks,
    ...committed.grounding.checks,
  ]) {
    lines.push(checkLine(check))
  }
  const open = [...committed.cable.checks, ...committed.breaker.checks, ...committed.voltageDrop.checks, ...committed.grounding.checks].filter(
    (item) => item.status === "unchecked" || item.status === "missing-data",
  )
  lines.push(open.length ? `รายการที่ยังไม่ได้ตรวจหรือข้อมูลขาด: ${open.map((item) => item.title).join(", ")}` : "ไม่มีรายการค้างตรวจในผลที่บันทึก")
  return lines
}

function checkLine(check: Check): string {
  return `${statusLabel(check.status, check.statusLabel)} | ${check.title} | ${check.summary} | ${check.formula} | ${check.substitution}`
}

export async function loadFont(url: string): Promise<Uint8Array> {
  const response = await fetch(url)
  return new Uint8Array(await response.arrayBuffer())
}
