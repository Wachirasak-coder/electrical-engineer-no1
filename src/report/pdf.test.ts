import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { renderReportPdf } from "./pdf.ts"

describe("thai pdf", () => {
  it("embeds Sarabun and repeats the data banner", async () => {
    const font = new Uint8Array(readFileSync(new URL("../assets/fonts/Sarabun-Regular.ttf", import.meta.url)))
    const blocks = ["ΔV = √3 × I × L", "หน่วย mm² และ Ω", ...Array.from({ length: 80 }, (_, index) => `แถวรายงาน ${index} ข้อมูลตัวอย่างวงจร`)]
    blocks.splice(2, 0, "หัวตาราง สถานะ | รายการ")
    const file = await renderReportPdf("Electrical Engineer No.1", blocks, font, "ตัวเลขตรวจกับเล่มมาตรฐาน วสท. 2564 (วสท. 022001-22)")
    const raw = Buffer.from(file.bytes).toString("latin1")
    expect(raw.startsWith("%PDF")).toBe(true)
    expect(raw.includes("Sarabun")).toBe(true)
    expect(file.stats.pages).toBeGreaterThan(1)
    expect(file.stats.bannerPages).toBe(file.stats.pages)
    expect(file.stats.headerDraws).toBeGreaterThan(0)
  })
})
