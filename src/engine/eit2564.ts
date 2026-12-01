import tables from "../data/eit2564.tables.json"
import { comparisonOf, finish, passes, resolveIb } from "./eit2556.ts"
import { fmt, sizeReason } from "./format.ts"
import type {
  AmpacityRow,
  BreakerRatingRow,
  CableSizingInput,
  CableSizingResult,
  CheckStatus,
  Dataset,
  GroundingRow,
  GroupFactorRow,
  MotorProtectionRow,
  ServiceLimitRow,
  SizeEvaluation,
  TempFactorRow,
} from "./types.ts"

/**
 * วสท. 2564 (วสท. 022001-22). Every number below is read from
 * src/data/eit2564.tables.json, which tools/extract-eit2564.py builds from the
 * attested PDF. Table and clause numbers are the ones printed in that PDF.
 */
export const EIT2564_ID = "eit-2564-standard"
export const EIT2564_TITLE = `${tables.meta.title} (${tables.meta.code})`
export const EIT2564_STATUS = "ตัวเลขตรวจกับเล่มมาตรฐาน วสท. 2564 (วสท. 022001-22)"
export const EIT2564_RIGHTS = "ลิขสิทธิ์ตัวเลขในตารางเป็นของวิศวกรรมสถานแห่งประเทศไทยฯ ใช้ประกอบการออกแบบ ตรวจกับเล่มมาตรฐานก่อนลงนาม"
export const EIT2564_META = tables.meta

const SIZES = tables.sizesMm2

type Col = Array<number | null>
type Pack = { table: string; page: number; printedPage: string | null; columns: Record<string, Col> }
type Lookup = { ok: true; values: Col; table: string; page: string } | { ok: false; problem: string }
type Factor = { ok: true; factor: number; table: string } | { ok: false; problem: string }

function cite(pack: { table: string; printedPage: string | null }): string {
  return `ตารางที่ ${pack.table} (หน้า ${pack.printedPage ?? "-"})`
}

function col(pack: Pack, key: string): Lookup {
  const values = pack.columns[key]
  if (!values || values.every((value) => value == null)) return { ok: false, problem: `ตารางที่ ${pack.table} ไม่มีคอลัมน์สำหรับกรณีนี้` }
  return { ok: true, values, table: pack.table, page: pack.printedPage ?? "" }
}

function groupNumber(methodId: string): number | null {
  const match = /^g(\d)/.exec(methodId)
  return match ? Number(match[1]) : null
}

function loadedKey(input: CableSizingInput): "2c" | "3c" | null {
  if (input.loadedConductors === 2) return "2c"
  if (input.loadedConductors === 3) return "3c"
  return null
}

export function ampacityColumn2564(input: CableSizingInput): Lookup {
  const group = groupNumber(input.methodId)
  if (group == null) return { ok: false, problem: "ยังไม่ได้เลือกวิธีติดตั้ง" }
  const pvc = input.insulation === "PVC"
  const loaded = loadedKey(input)
  if (group === 1 || group === 2) {
    if (!loaded) return { ok: false, problem: "ตารางที่ 5-20 / 5-27 มีพิกัดเฉพาะตัวนำกระแส 2 หรือ 3 เส้น" }
    return col((pvc ? tables.t5_20 : tables.t5_27) as Pack, `g${group}_${loaded}_${input.cores}`)
  }
  if (group === 3) {
    if (input.variantId === "flat") {
      if (!pvc || loaded !== "2c") return { ok: false, problem: "สายแบนในตารางที่ 5-21 มีเฉพาะฉนวน PVC หลายแกน ตัวนำกระแส 2 เส้น" }
      return col(tables.t5_21 as Pack, "flat_pvc_2c")
    }
    if (!loaded) return { ok: false, problem: "ตารางที่ 5-21 มีพิกัดเฉพาะตัวนำกระแส 2 หรือ 3 เส้น" }
    return col(tables.t5_21 as Pack, `${input.cores}_${pvc ? "pvc" : "xlpe"}_${loaded}`)
  }
  if (group === 4) {
    if (input.cores !== "single") return { ok: false, problem: "ตารางที่ 5-22 / 5-28 ใช้กับสายแกนเดียวบนฉนวนลูกถ้วยเท่านั้น" }
    return col((pvc ? tables.t5_22 : tables.t5_28) as Pack, input.insulatorLayout ?? "horizontal")
  }
  if (group === 5 || group === 6) {
    const pack = (pvc ? tables.t5_23 : tables.t5_29) as Pack
    if (group === 6) {
      if (input.loadedConductors > 3) return { ok: false, problem: "กลุ่มที่ 6 ในตารางที่ 5-23 / 5-29 ใช้กับตัวนำกระแสไม่เกิน 3 เส้น" }
      return col(pack, "g6")
    }
    if (!loaded) return { ok: false, problem: "กลุ่มที่ 5 ในตารางที่ 5-23 / 5-29 มีพิกัดเฉพาะตัวนำกระแส 2 หรือ 3 เส้น" }
    return col(pack, `g5_${loaded}`)
  }
  if (group === 7) return trayColumn(input)
  return { ok: false, problem: "วิธีติดตั้งนี้ไม่มีตารางใน วสท. 2564" }
}

function trayColumn(input: CableSizingInput): Lookup {
  const type = input.trayType
  if (!type) return { ok: false, problem: "ยังไม่ได้เลือกรูปแบบรางเคเบิล" }
  const pvc = input.insulation === "PVC"
  const loaded = input.cores === "multi" && input.loadedConductors === 4 ? "3c" : loadedKey(input)
  if (!loaded) return { ok: false, problem: "ตารางรางเคเบิลกลุ่มที่ 7 มีพิกัดเฉพาะตัวนำกระแส 2 หรือ 3 เส้น" }
  if (input.trayCovered) return col((pvc ? tables.t5_31 : tables.t5_33) as Pack, `${input.cores}_${loaded}`)
  if (type === "solid") return col((pvc ? tables.t5_30a : tables.t5_32a) as Pack, `${input.cores}_${loaded}`)
  const pack = (pvc ? tables.t5_30 : tables.t5_32) as Pack
  if (input.cores === "multi" || loaded === "2c") return col(pack, `${input.cores}_${loaded}`)
  const arrangement = input.trayArrangement ?? "touching"
  const key =
    arrangement === "trefoil" ? "single_3c_trefoil" : arrangement === "spaced" ? (type === "perforated-vertical" ? "single_3c_verticalSpaced" : "single_3c_flatSpaced") : "single_3c_flatTouching"
  return col(pack, key)
}

function bandIndexOf(tempC: number): number {
  if (!Number.isFinite(tempC)) return -1
  const probe = Math.max(Math.ceil(tempC), tables.tempBandsC[0]?.[0] ?? 11)
  return tables.tempBandsC.findIndex((band) => probe >= band[0]! && probe <= band[1]!)
}

function step58(circuits: number, column: 1 | 2, table = "5-8"): Factor {
  if (!Number.isInteger(circuits) || circuits < 1) return { ok: false, problem: "จำนวนกลุ่มวงจรต้องเป็นจำนวนเต็มตั้งแต่ 1" }
  const rows = table === "5-8" ? tables.t5_8.rows : tables.t5_40a.rows
  const row = rows.find((item) => circuits <= item[0]!)
  if (!row) return { ok: false, problem: `ตารางที่ ${table} ครอบคลุมไม่เกิน 20 กลุ่มวงจร` }
  return { ok: true, factor: row[column]!, table: table === "5-8" ? `5-8 (${column === 1 ? "ในช่องเดินสายเดียวกัน" : "เดินบนผิว/เกาะผนัง"})` : `5-40(ก) ช่องที่ ${column + 1}` }
}

function buriedFactor(matrix: { table: string; spacings: string[]; rows: number[][] }, circuits: number, spacing: string): Factor {
  if (circuits <= 1) return { ok: true, factor: 1, table: `${matrix.table} (1 วงจร ไม่ต้องปรับค่า)` }
  if (!Number.isInteger(circuits) || circuits > 6) return { ok: false, problem: `ตารางที่ ${matrix.table} ครอบคลุม 2 ถึง 6 วงจร` }
  const column = matrix.spacings.indexOf(spacing)
  if (column < 0) return { ok: false, problem: `ตารางที่ ${matrix.table} ไม่มีระยะห่าง "${spacing}" (มี ${matrix.spacings.join(", ")})` }
  const factor = matrix.rows[circuits - 2]?.[column]
  if (factor == null) return { ok: false, problem: `ไม่มีตัวคูณในตารางที่ ${matrix.table}` }
  return { ok: true, factor, table: matrix.table }
}

function trayGrouping(input: CableSizingInput): Factor {
  if (!input.trayType) return { ok: false, problem: "ยังไม่ได้เลือกรูปแบบรางเคเบิล" }
  const perTray = input.circuitsPerTray ?? input.circuitsInGroup ?? 1
  const trays = input.trayCount ?? 1
  if (!Number.isInteger(perTray) || perTray < 1 || !Number.isInteger(trays) || trays < 1) {
    return { ok: false, problem: "จำนวนวงจรต่อรางและจำนวนรางต้องเป็นจำนวนเต็มตั้งแต่ 1" }
  }
  if (input.trayWidelySpaced) return { ok: true, factor: 1, table: "ผู้ใช้ระบุว่าเว้นระยะกว้าง จึงไม่ใช้ตัวคูณกลุ่ม" }
  if (input.trayCovered) return step58(perTray, 1, "5-40(ก)")
  const single = input.cores === "single"
  if (single && input.trayType === "solid") return step58(perTray, 2, "5-40(ก)")
  const pack = single ? tables.t5_40 : tables.t5_41
  const arrangement = single ? (input.trayArrangement ?? "touching") : input.trayArrangement === "spaced" ? "spaced" : "touching"
  const byArrangement = (pack as unknown as Record<string, Record<string, Array<Array<number | null>>>>)[arrangement]
  const matrix = byArrangement?.[input.trayType]
  if (!matrix) return { ok: false, problem: `ตารางที่ ${pack.table} ไม่มีตัวคูณสำหรับรางและการจัดวางนี้` }
  const bracket = pack.circuitBrackets.findIndex((limit) => perTray <= limit)
  const column = bracket < 0 ? (trays === 1 ? pack.circuitBrackets.length - 1 : -1) : bracket
  if (column < 0) return { ok: false, problem: `ตารางที่ ${pack.table} ครอบคลุมไม่เกิน 9 กลุ่มวงจรต่อราง (เกิน 9 ใช้ค่า 9 ได้เฉพาะราง 1 ราง)` }
  const rowIndex = matrix.length === 4 && trays >= 4 && trays <= 6 ? 3 : trays - 1
  const factor = matrix[rowIndex]?.[column]
  if (factor == null) return { ok: false, problem: `ตารางที่ ${pack.table} ไม่มีตัวคูณสำหรับ ${perTray} วงจรต่อราง ${trays} ราง` }
  return { ok: true, factor, table: pack.table }
}

function grouping(input: CableSizingInput, group: number): Factor {
  if (group === 1 || group === 2) return step58(input.circuitsInGroup, 1)
  if (group === 3) return step58(input.circuitsInGroup, 2)
  if (group === 4) {
    if (input.circuitsInGroup <= 1) return { ok: true, factor: 1, table: "1 วงจร ไม่ต้องปรับค่า" }
    return { ok: false, problem: "หมายเหตุตารางที่ 5-22 / 5-28 ไม่ได้กำหนดตัวคูณกลุ่มวงจรสำหรับลูกถ้วย" }
  }
  if (group === 5) {
    const conduit = step58(input.circuitsInGroup, 1)
    if (!conduit.ok) return conduit
    const duct = buriedFactor(tables.t5_46, input.buriedCircuits ?? 1, input.buriedSpacing ?? "touching")
    if (!duct.ok) return duct
    return { ok: true, factor: conduit.factor * duct.factor, table: `${conduit.table} × ${duct.table}` }
  }
  if (group === 6) return buriedFactor(tables.t5_45, input.buriedCircuits ?? 1, input.buriedSpacing ?? "touching")
  return trayGrouping(input)
}

function correction(input: CableSizingInput):
  | { ok: true; ca: number; cg: number; total: number; ambientTable: string; groupingTable: string; medium: "air" | "ground" }
  | { ok: false; problem: string } {
  const group = groupNumber(input.methodId)
  if (group == null) return { ok: false, problem: "ยังไม่ได้เลือกวิธีติดตั้ง" }
  const medium: "air" | "ground" = group === 5 || group === 6 ? "ground" : "air"
  const band = bandIndexOf(input.ambientC)
  if (band < 0) return { ok: false, problem: `ไม่มีแถบอุณหภูมิสำหรับ ${input.ambientC} °C ในตารางที่ ${medium === "air" ? "5-43" : "5-44"}` }
  const table = medium === "air" ? tables.t5_43 : tables.t5_44
  const ca = table[input.insulation][band]
  if (ca == null) return { ok: false, problem: `ตารางที่ ${table.table} ไม่มีตัวคูณ ${input.insulation} ที่ ${input.ambientC} °C` }
  const grouped = grouping(input, group)
  if (!grouped.ok) return grouped
  return { ok: true, ca, cg: grouped.factor, total: ca * grouped.factor, ambientTable: table.table, groupingTable: grouped.table, medium }
}

/** Appendix ฐ: maximum mV/A/m over PF 0.85 lagging to 1, so PF and reactance are not used. */
export type VdQuery = Pick<CableSizingInput, "phases" | "insulation" | "cores" | "methodId" | "trayArrangement">

export function vdColumn2564(input: VdQuery): { ok: true; values: Col; table: string; column: string } | { ok: false; problem: string } {
  const group = groupNumber(input.methodId)
  if (group == null) return { ok: false, problem: "ยังไม่ได้เลือกวิธีติดตั้ง" }
  const phase = input.phases === 1 ? "1ph" : "3ph"
  const pvc = input.insulation === "PVC"
  if (input.cores === "multi") {
    const pack = pvc ? tables.vd_t2 : tables.vd_t4
    return { ok: true, values: pack.columns[phase], table: pack.table, column: `${phase === "1ph" ? "1 เฟส" : "3 เฟส"} ทุกกลุ่มการติดตั้ง` }
  }
  const pack = (pvc ? tables.vd_t1 : tables.vd_t3) as unknown as Pack
  if (group === 1 || group === 2 || group === 5) {
    return { ok: true, values: pack.columns[`${phase}_g125`]!, table: pack.table, column: `${phase === "1ph" ? "1 เฟส" : "3 เฟส"} กลุ่มที่ 1, 2, 5` }
  }
  const arrangement = group === 4 ? "spaced" : group === 7 ? (input.trayArrangement ?? "touching") : "touching"
  const key = phase === "1ph" ? (arrangement === "spaced" ? "1ph_spaced" : "1ph_touching") : arrangement === "spaced" ? "3ph_spaced" : arrangement === "trefoil" ? "3ph_trefoil" : "3ph_flat"
  const label = { "1ph_spaced": "Spaced", "1ph_touching": "Touching", "3ph_spaced": "Spaced", "3ph_trefoil": "Trefoil", "3ph_flat": "Flat" }[key]
  return { ok: true, values: pack.columns[key]!, table: pack.table, column: `${phase === "1ph" ? "1 เฟส" : "3 เฟส"} กลุ่มที่ 3, 4, 6, 7 แบบ ${label}` }
}

export function vdLookup2564(query: VdQuery, sizeMm2: number): { ok: true; mv: number; table: string; column: string; page: string } | { ok: false; problem: string } {
  const column = vdColumn2564(query)
  if (!column.ok) return column
  const mv = column.values[SIZES.indexOf(sizeMm2)]
  if (mv == null) return { ok: false, problem: `ตารางที่ ${column.table} ไม่มีค่า mV/A/m ของ ${sizeMm2} mm²` }
  const pack = [tables.vd_t1, tables.vd_t2, tables.vd_t3, tables.vd_t4].find((item) => item.table === column.table)
  return { ok: true, mv, table: column.table, column: column.column, page: pack?.printedPage ?? "" }
}

export function tabulatedDrop2564(
  input: CableSizingInput,
  sizeMm2: number,
  currentA: number,
): { ok: true; volts: number; pct: number; mv: number; table: string; column: string } | { ok: false; problem: string } {
  if (input.lengthM == null || !(input.lengthM > 0)) return { ok: false, problem: "ยังไม่ได้กรอกระยะทาง" }
  if (input.vdLimitPct == null || !(input.vdLimitPct > 0)) return { ok: false, problem: "ยังไม่ได้กำหนดเกณฑ์แรงดันตก" }
  const column = vdColumn2564(input)
  if (!column.ok) return column
  const mv = column.values[SIZES.indexOf(sizeMm2)]
  if (mv == null) return { ok: false, problem: `ตารางที่ ${column.table} ไม่มีค่า mV/A/m ของ ${sizeMm2} mm²` }
  const volts = (mv * currentA * input.lengthM) / 1000
  return { ok: true, volts, pct: (volts / input.voltageV) * 100, mv, table: column.table, column: column.column }
}

export function sizeCableEit2564(input: CableSizingInput, dataset: Dataset): CableSizingResult {
  const ib = resolveIb(input)
  const checks = [ib.check]
  const missing = (summary: string, reason: string) =>
    checks.push({ id: "selection", title: "การเลือกขนาดสาย", status: "missing-data", summary, formula: "Iz = It × Ca × Cg", substitution: summary, reason, basis: "dataset-table", reference: null })
  if (input.thermalInsulation) {
    missing("วสท. 2564 ใช้กลุ่มที่ 1 สำหรับช่องเดินสายในฉนวนความร้อน ไม่มีตัวคูณฉนวนความร้อนแยก", "ข้อมูลขาด — ให้เลือกวิธีติดตั้งกลุ่มที่ 1 แทน ไม่ได้สรุปว่าไม่ผ่าน")
    return finish(dataset, ib.amps, ib.basis, null, [], checks, null, null)
  }
  const column = ampacityColumn2564(input)
  const factor = correction(input)
  const medium = groupNumber(input.methodId) === 5 || groupNumber(input.methodId) === 6 ? "ground" : "air"
  const soil = medium === "ground" ? "อุณหภูมิดินอ้างอิง 30 °C ตามตารางที่ 5-23 / 5-29 ปรับค่าด้วยตารางที่ 5-44" : null
  if (!column.ok || !factor.ok || ib.amps == null) {
    const problem = !column.ok ? column.problem : !factor.ok ? factor.problem : "ยังไม่มีกระแสออกแบบ"
    missing(problem, "ข้อมูลขาดหรือข้อมูลนำเข้าไม่ครบ จึงยังไม่เลือกขนาด")
    return finish(dataset, ib.amps, ib.basis, null, [], checks, soil, medium)
  }
  const required = ib.amps / factor.total
  const evaluated: SizeEvaluation[] = []
  for (let index = 0; index < SIZES.length; index += 1) {
    const size = SIZES[index] ?? 0
    const it = column.values[index]
    if (it == null) continue
    const iz = it * factor.total
    const ampacity: CheckStatus = input.checkAmpacity ? (iz + 1e-9 >= ib.amps ? "pass" : "fail") : "unchecked"
    let vdVolts: number | null = null
    let vdPct: number | null = null
    let voltageDrop: CheckStatus = input.checkVoltageDrop ? "missing-data" : "unchecked"
    let voltageDetail = input.checkVoltageDrop ? "ข้อมูลแรงดันตกไม่ครบ" : "ไม่ได้เปิดตรวจแรงดันตก"
    if (input.checkVoltageDrop) {
      const drop = tabulatedDrop2564(input, size, ib.amps)
      if (!drop.ok) {
        voltageDetail = drop.problem
      } else {
        vdVolts = drop.volts
        vdPct = drop.pct
        voltageDrop = vdPct <= (input.vdLimitPct ?? 0) + 1e-9 ? "pass" : "fail"
        voltageDetail = `ΔV = ${fmt(drop.mv, 2)} mV/A/m × ${fmt(ib.amps, 2)} A × ${fmt(input.lengthM, 1)} m / 1000 = ${fmt(vdVolts, 2)} V (${fmt(vdPct, 2)} %) จากตารางที่ ${drop.table} คอลัมน์ ${drop.column}`
      }
    }
    evaluated.push({
      sizeMm2: size,
      itAmps: it,
      ca: factor.ca,
      cg: factor.cg,
      izAmps: iz,
      vdVolts,
      vdPct,
      ampacity,
      voltageDrop,
      reason: sizeReason(ampacity, voltageDrop, ""),
      ampacityDetail: `It = ${fmt(it, 2)} A จากตารางที่ ${column.table} (หน้า ${column.page}), Ca = ${fmt(factor.ca, 2)} (ตารางที่ ${factor.ambientTable}), Cg = ${fmt(factor.cg, 2)} (${factor.groupingTable}), Iz = ${fmt(iz, 2)} A, ต้องมี It อย่างน้อย ${fmt(required, 2)} A`,
      voltageDetail,
    })
  }
  const recommended = evaluated.find((row) => passes(row, input)) ?? null
  checks.push({
    id: "selection",
    title: "ขนาดสายที่เลือก",
    status: recommended ? "pass" : evaluated.some((row) => row.ampacity === "fail" || row.voltageDrop === "fail") ? "fail" : "missing-data",
    summary: recommended
      ? `${recommended.sizeMm2} mm² เป็นขนาดเล็กสุดที่ผ่านเงื่อนไขที่เปิดตรวจ · ตารางที่ ${column.table} วสท. 2564`
      : "ไม่มีขนาดในตารางที่ผ่านเงื่อนไขที่เปิดตรวจ",
    formula: "Iz = It × Ca × Cg ≥ Ib และ ΔV = (mV/A/m) × Ib × L / 1000",
    substitution: recommended ? `${recommended.ampacityDetail}. ${recommended.voltageDetail}` : `ต้องการ It ≥ ${fmt(required, 2)} A`,
    reason: recommended ? recommended.reason : "ทุกขนาดที่มีค่า It แล้วไม่ผ่านเงื่อนไขที่เปิด",
    basis: "dataset-table",
    reference: {
      datasetId: dataset.id,
      tableId: column.table,
      rowId: `${column.table}-${recommended?.sizeMm2 ?? "none"}`,
      title: `ตารางที่ ${column.table}`,
      category: "ampacity",
    },
  })
  if (input.checkVoltageDrop && input.vdLimitPct != null && input.vdLimitPct > 5) {
    checks.push({
      id: "vd-limit",
      title: "เกณฑ์แรงดันตกรวม",
      status: "fail",
      summary: `เกณฑ์ที่ตั้ง ${fmt(input.vdLimitPct, 2)} % เกินขีดรวม 5 % ตามข้อ 3.6.1 / 3.6.2`,
      formula: "ΔV รวมจากเครื่องวัดฯ หรือบริภัณฑ์ประธานถึงจุดใช้ไฟสุดท้าย ≤ 5 %",
      substitution: `${fmt(input.vdLimitPct, 2)} % > 5 %`,
      reason: "เกณฑ์ที่ผู้ใช้ตั้งหลวมกว่าข้อ 3.6",
      basis: "dataset-table",
      reference: null,
    })
  }
  const comparison = comparisonOf(evaluated, recommended?.sizeMm2 ?? null).map((row) => ({ ...row, reason: sizeReason(row.ampacity, row.voltageDrop, row.role === "previous" ? "ขนาดก่อนหน้า" : row.role === "recommended" ? "ขนาดแนะนำ" : "ขนาดถัดไป") }))
  return finish(dataset, ib.amps, ib.basis, recommended?.sizeMm2 ?? null, evaluated, checks, soil, medium, comparison)
}

const NOTE = `${EIT2564_STATUS} · ${tables.meta.code}`

export function buildEit2564Dataset(): Dataset {
  const ampacity: AmpacityRow[] = []
  const push = (pack: Pack, key: string, methodId: string, variantId: string, insulation: "PVC" | "XLPE", cores: "single" | "multi", loaded: number) => {
    const values = pack.columns[key]
    if (!values) throw new Error(`missing ${pack.table} ${key}`)
    values.forEach((it, index) => {
      const size = SIZES[index]
      if (it == null || size == null) return
      ampacity.push({
        id: `${pack.table}|${methodId}|${variantId}|${insulation}|${cores}|${loaded}|${size}`,
        tableId: pack.table,
        methodId,
        variantId,
        insulation,
        cores,
        conductor: "Cu",
        loadedConductors: loaded,
        sizeMm2: size,
        itAmps: it,
        conditions: `${NOTE} ${cite(pack)} คอลัมน์ ${key} หน่วย A`,
      })
    })
  }
  for (const [pvc, pack] of [[true, tables.t5_20], [false, tables.t5_27]] as const) {
    for (const group of [1, 2]) for (const loaded of [2, 3]) for (const cores of ["single", "multi"] as const) {
      push(pack as Pack, `g${group}_${loaded}c_${cores}`, `g${group}`, "", pvc ? "PVC" : "XLPE", cores, loaded)
    }
  }
  for (const insulation of ["PVC", "XLPE"] as const) for (const cores of ["single", "multi"] as const) for (const loaded of [2, 3]) {
    push(tables.t5_21 as Pack, `${cores}_${insulation.toLowerCase()}_${loaded}c`, "g3", "", insulation, cores, loaded)
  }
  push(tables.t5_21 as Pack, "flat_pvc_2c", "g3", "flat", "PVC", "multi", 2)
  for (const layout of ["vertical", "horizontal"]) {
    push(tables.t5_22 as Pack, layout, "g4", layout, "PVC", "single", 3)
    push(tables.t5_28 as Pack, layout, "g4", layout, "XLPE", "single", 3)
  }
  for (const [insulation, pack] of [["PVC", tables.t5_23], ["XLPE", tables.t5_29]] as const) {
    push(pack as Pack, "g5_2c", "g5", "", insulation, "multi", 2)
    push(pack as Pack, "g5_3c", "g5", "", insulation, "multi", 3)
    push(pack as Pack, "g6", "g6", "", insulation, "multi", 3)
  }
  for (const [insulation, open, solid, covered] of [["PVC", tables.t5_30, tables.t5_30a, tables.t5_31], ["XLPE", tables.t5_32, tables.t5_32a, tables.t5_33]] as const) {
    for (const key of Object.keys(open.columns)) push(open as Pack, key, "g7", `open-${key}`, insulation, key.startsWith("single") ? "single" : "multi", key.includes("2c") ? 2 : 3)
    for (const key of Object.keys(solid.columns)) push(solid as Pack, key, "g7", `solid-${key}`, insulation, key.startsWith("single") ? "single" : "multi", key.includes("2c") ? 2 : 3)
    for (const key of Object.keys(covered.columns)) push(covered as Pack, key, "g7", `covered-${key}`, insulation, key.startsWith("single") ? "single" : "multi", key.includes("2c") ? 2 : 3)
  }

  const temperatureFactors: TempFactorRow[] = []
  tables.tempBandsC.forEach((band, index) => {
    for (const [medium, table] of [["air", tables.t5_43], ["ground", tables.t5_44]] as const) {
      for (const insulation of ["PVC", "XLPE"] as const) {
        const factor = table[insulation][index]
        if (factor == null) continue
        temperatureFactors.push({
          id: `${table.table}|${insulation}|${band[0]}-${band[1]}`,
          tableId: table.table,
          medium,
          insulation,
          tempC: band[1]!,
          factor,
          conditions: `${NOTE} ${cite(table)} แถบ ${band[0]}–${band[1]} °C`,
        })
      }
    }
  })
  const groupingFactors: GroupFactorRow[] = [
    ...tables.t5_8.rows.flatMap((row) => [
      { id: `5-8-raceway-${row[0]}`, tableId: "5-8", methodId: "g1", variantId: "raceway", circuits: row[0]!, factor: row[1]!, arrangement: "ในช่องเดินสายเดียวกัน", spacing: "", conditions: `${NOTE} ${cite(tables.t5_8)} ไม่เกิน ${row[0]} กลุ่มวงจร` },
      { id: `5-8-surface-${row[0]}`, tableId: "5-8", methodId: "g3", variantId: "surface", circuits: row[0]!, factor: row[2]!, arrangement: "เดินบนผิวหรือเกาะผนัง", spacing: "", conditions: `${NOTE} ${cite(tables.t5_8)} ไม่เกิน ${row[0]} กลุ่มวงจร` },
    ]),
    ...tables.t5_40a.rows.flatMap((row) => [
      { id: `5-40a-covered-${row[0]}`, tableId: "5-40(ก)", methodId: "g7", variantId: "covered", circuits: row[0]!, factor: row[1]!, arrangement: "รางมีฝาปิดทั้ง 3 แบบ", spacing: "", conditions: `${NOTE} ${cite(tables.t5_40a)} ช่องที่ 2` },
      { id: `5-40a-solid-${row[0]}`, tableId: "5-40(ก)", methodId: "g7", variantId: "solid", circuits: row[0]!, factor: row[2]!, arrangement: "รางด้านล่างทึบ", spacing: "", conditions: `${NOTE} ${cite(tables.t5_40a)} ช่องที่ 3` },
    ]),
    ...[tables.t5_45, tables.t5_46].flatMap((matrix) =>
      matrix.rows.flatMap((row, index) =>
        row.map((factor, column) => ({
          id: `${matrix.table}-${index + 2}-${matrix.spacings[column]}`,
          tableId: matrix.table,
          methodId: matrix.table === "5-45" ? "g6" : "g5",
          variantId: "",
          circuits: index + 2,
          factor,
          arrangement: "วางเรียงกันแนวระดับ",
          spacing: matrix.spacings[column] ?? "",
          conditions: `${NOTE} ${cite(matrix)}`,
        })),
      ),
    ),
  ]
  const breakerRatings: BreakerRatingRow[] = [
    ...tables.mcbRatingsA.values.map((inAmps) => ({
      id: `iec-mcb-${inAmps}`,
      tableId: "iec-mcb",
      family: "MCB" as const,
      inAmps,
      icuKa: 0,
      icuKind: "Icn" as const,
      voltageV: 440,
      poles: "1 ถึง 4 ขั้ว",
      conditions: `${NOTE} ภาคผนวก ง (หน้า ${tables.mcbRatingsA.printedPage}) IEC 60898 พิกัดกระแสใช้งาน In · Icn ที่มาตรฐานระบุ ${tables.mcbIcnKa.values.join(", ")} kA ผู้ใช้กรอกค่าของรุ่นที่เลือก`,
    })),
    ...LEGACY_SERIES.flatMap((series) =>
      series.ratings.map((inAmps) => ({
        id: `${series.id}-${inAmps}`,
        tableId: series.id,
        family: "MCCB" as const,
        inAmps,
        icuKa: 0,
        icuKind: "Icu" as const,
        voltageV: 400,
        poles: "ตามที่ผู้ใช้เลือก",
        conditions: `ไม่อยู่ใน วสท. 2564 — ${series.source} ภาคผนวก จ (IEC 60947-2) ไม่ได้กำหนดลำดับพิกัด ผู้ใช้ตรวจกับแคตตาล็อกและกรอก Icu เอง`,
      })),
    ),
  ]
  const serviceLimits: ServiceLimitRow[] = [
    ...tables.t3_4.rows.map((row, index) => ({
      id: `mea-${index}-${row.meter}`,
      tableId: "3-4",
      utility: "MEA" as const,
      meterLabel: `${row.meter} A`,
      maxDeviceA: row.maxOcpdA,
      maxLoadA: row.maxLoadA,
      minServiceMm2: 0,
      conditions: `${NOTE} ${cite(tables.t3_4)} ${tables.t3_4.note} ตารางนี้ไม่มีขนาดสายประธานขั้นต่ำ`,
    })),
    ...tables.t3_5.rows.map((row, index) => ({
      id: `pea-${index}-${row.meter}`,
      tableId: "3-5",
      utility: "PEA" as const,
      meterLabel: `${row.meter} · Cu ${row.minCuMm2} mm²`,
      maxDeviceA: row.breakerMaxA,
      maxLoadA: null,
      minServiceMm2: row.minCuMm2,
      conditions: `${NOTE} ${cite(tables.t3_5)} ทองแดง ${row.minCuMm2} mm² อะลูมิเนียม ${row.minAlMm2} mm² เซอร์กิตเบรกเกอร์ปรับตั้งสูงสุด ${row.breakerMaxA} A ตารางนี้ไม่มีคอลัมน์โหลดสูงสุด. ${tables.t3_5.note}`,
    })),
  ]
  const groundingConductors: GroundingRow[] = [
    ...tables.t4_2.rows.map((row) => ({
      id: `egc-${row.maxOcpdA}`,
      tableId: "4-2",
      role: "equipment" as const,
      upTo: row.maxOcpdA,
      cuMm2: row.egcMm2,
      conditions: `${NOTE} ${cite(tables.t4_2)} ขนาดต่ำสุดของสายดินของบริภัณฑ์ไฟฟ้า${row.maxOcpdA <= 40 ? ` ${tables.t4_2.note}` : ""}`,
    })),
    ...tables.t4_1.rows.map((row, index) => ({
      id: `gec-${index}`,
      tableId: "4-1",
      role: "electrode" as const,
      upTo: row.maxServiceMm2 ?? 1e9,
      cuMm2: row.gecMm2,
      conditions: `${NOTE} ${cite(tables.t4_1)} ขนาดต่ำสุดของสายต่อหลักดิน${row.maxServiceMm2 == null ? " แถวเกิน 500 ตร.มม." : ""}${index === 0 ? ` ${tables.t4_1.note}` : ""}`,
    })),
  ]
  const motorProtection: MotorProtectionRow[] = tables.t6_3.rows.flatMap((row) =>
    (["dol", "star-delta", "soft", "vfd"] as const).flatMap((startMethod) => [
      {
        id: `${row.id}-${startMethod}-breaker`,
        tableId: "6-3",
        motorType: row.id,
        startMethod,
        device: "breaker" as const,
        codeLetter: "any",
        percentOfFlc: row.inverseTimeBreaker,
        conditions: `${NOTE} ${cite(tables.t6_3)} ${row.label} เซอร์กิตเบรกเกอร์เวลาผกผัน ${row.inverseTimeBreaker} % (ปลดทันที ${row.instantaneousBreaker} %) ข้อ 6.3.21`,
      },
      {
        id: `${row.id}-${startMethod}-fuse`,
        tableId: "6-3",
        motorType: row.id,
        startMethod,
        device: "fuse" as const,
        codeLetter: "any",
        percentOfFlc: row.dualElementFuse,
        conditions: `${NOTE} ${cite(tables.t6_3)} ${row.label} ฟิวส์หน่วงเวลา ${row.dualElementFuse} % (ฟิวส์ทำงานไว ${row.nonTimeDelayFuse} %) ข้อ 6.3.21`,
      },
    ]),
  )
  const clauses = tables.clauses
  return {
    id: EIT2564_ID,
    name: `วสท. 2564 (${tables.meta.code})`,
    edition: "2564",
    editionCode: "eit-2564",
    kind: "reference",
    userClaimsVerified: true,
    source: `${EIT2564_TITLE} · ${tables.meta.publisher} · ${tables.meta.printing} · ${tables.meta.effective}`,
    licenseNote: EIT2564_RIGHTS,
    dataStatus: EIT2564_STATUS,
    rightsStatus: EIT2564_RIGHTS,
    fetchedAt: null,
    installationMethods: [
      { id: "g1", group: 1, name: "ช่องเดินสายในฝ้าเพดานหรือผนังที่เป็นฉนวนความร้อน", summary: "กลุ่มที่ 1 ตารางที่ 5-47 · พิกัดตารางที่ 5-20 / 5-27", medium: "air", referenceTempC: 40, soilNote: null, variants: [] },
      { id: "g2", group: 2, name: "ช่องเดินสายเกาะผนัง/เพดาน หรือฝังในผนังคอนกรีต", summary: "กลุ่มที่ 2 ตารางที่ 5-47 · พิกัดตารางที่ 5-20 / 5-27", medium: "air", referenceTempC: 40, soilNote: null, variants: [] },
      { id: "g3", group: 3, name: "สายมีเปลือกนอกเดินเกาะผนังหรือเพดาน", summary: "กลุ่มที่ 3 ตารางที่ 5-47 · พิกัดตารางที่ 5-21", medium: "air", referenceTempC: 40, soilNote: null, variants: [] },
      { id: "g4", group: 4, name: "สายแกนเดียวบนฉนวนลูกถ้วยในอากาศ", summary: "กลุ่มที่ 4 ตารางที่ 5-47 · พิกัดตารางที่ 5-22 / 5-28", medium: "air", referenceTempC: 40, soilNote: null, variants: [] },
      { id: "g5", group: 5, name: "สายมีเปลือกนอกในท่อฝังดิน", summary: "กลุ่มที่ 5 ตารางที่ 5-47 · พิกัดตารางที่ 5-23 / 5-29", medium: "ground", referenceTempC: 30, soilNote: "อุณหภูมิดินอ้างอิง 30 °C", variants: [] },
      { id: "g6", group: 6, name: "สายมีเปลือกนอกฝังดินโดยตรง", summary: "กลุ่มที่ 6 ตารางที่ 5-47 · พิกัดตารางที่ 5-23 / 5-29", medium: "ground", referenceTempC: 30, soilNote: "อุณหภูมิดินอ้างอิง 30 °C", variants: [] },
      { id: "g7", group: 7, name: "รางเคเบิล (ระบายอากาศ บันได ด้านล่างทึบ มี/ไม่มีฝา)", summary: "กลุ่มที่ 7 ตารางที่ 5-47 · พิกัดตารางที่ 5-30 ถึง 5-33", medium: "air", referenceTempC: 40, soilNote: null, variants: [] },
    ],
    sizeSeriesMm2: [...SIZES],
    cableTypes: [
      { id: "pvc-conduit", tableId: "5-20", name: "ทองแดงหุ้มฉนวนพีวีซี มี/ไม่มีเปลือกนอก 70 °C ในท่อร้อยสาย", insulation: "PVC", cores: "single", conductor: "Cu", typicalUse: "กลุ่มที่ 1 และ 2", standardMention: "60227 IEC 01, 02, 05, 06, 10, NYY, VCT, IEC 60502-1", conditions: `${NOTE} ${cite(tables.t5_20)}` },
      { id: "xlpe-conduit", tableId: "5-27", name: "ทองแดงหุ้มฉนวน XLPE 90 °C ในท่อร้อยสาย", insulation: "XLPE", cores: "single", conductor: "Cu", typicalUse: "กลุ่มที่ 1 และ 2", standardMention: "IEC 60502-1", conditions: `${NOTE} ${cite(tables.t5_27)}` },
      { id: "sheathed-clipped", tableId: "5-21", name: "PVC 70 °C / XLPE 90 °C มีเปลือกนอก เดินเกาะผนัง", insulation: "PVC", cores: "multi", conductor: "Cu", typicalUse: "กลุ่มที่ 3", standardMention: "VAF, VAF-G (สายแบน), NYY, VCT, 60227 IEC 10, IEC 60502-1", conditions: `${NOTE} ${cite(tables.t5_21)}` },
      { id: "pvc-insulator", tableId: "5-22", name: "ทองแดงแกนเดียวหุ้มฉนวนพีวีซี มอก.11 บนลูกถ้วย", insulation: "PVC", cores: "single", conductor: "Cu", typicalUse: "กลุ่มที่ 4", standardMention: "60227 IEC 01, NYY", conditions: `${NOTE} ${cite(tables.t5_22)}` },
      { id: "xlpe-insulator", tableId: "5-28", name: "ทองแดงแกนเดียวหุ้มฉนวน XLPE บนลูกถ้วย", insulation: "XLPE", cores: "single", conductor: "Cu", typicalUse: "กลุ่มที่ 4", standardMention: "IEC 60502-1", conditions: `${NOTE} ${cite(tables.t5_28)}` },
      { id: "pvc-buried", tableId: "5-23", name: "ทองแดงหุ้มฉนวนพีวีซี มีเปลือกนอก ฝังดิน", insulation: "PVC", cores: "multi", conductor: "Cu", typicalUse: "กลุ่มที่ 5 และ 6", standardMention: "NYY, VCT, IEC 60502-1", conditions: `${NOTE} ${cite(tables.t5_23)}` },
      { id: "xlpe-buried", tableId: "5-29", name: "ทองแดงหุ้มฉนวน XLPE มีเปลือกนอก ฝังดิน", insulation: "XLPE", cores: "multi", conductor: "Cu", typicalUse: "กลุ่มที่ 5 และ 6", standardMention: "IEC 60502-1", conditions: `${NOTE} ${cite(tables.t5_29)}` },
      { id: "pvc-tray", tableId: "5-30", name: "ทองแดงหุ้มฉนวนพีวีซี มีเปลือกนอก บนรางเคเบิล", insulation: "PVC", cores: "multi", conductor: "Cu", typicalUse: "กลุ่มที่ 7 (5-30, 5-30 (ก), 5-31)", standardMention: "60227 IEC 10, NYY, VCT", conditions: `${NOTE} ${cite(tables.t5_30)}` },
      { id: "xlpe-tray", tableId: "5-32", name: "ทองแดงหุ้มฉนวน XLPE มีเปลือกนอก บนรางเคเบิล", insulation: "XLPE", cores: "multi", conductor: "Cu", typicalUse: "กลุ่มที่ 7 (5-32, 5-32 (ก), 5-33)", standardMention: "IEC 60502-1", conditions: `${NOTE} ${cite(tables.t5_32)}` },
    ],
    ampacity,
    temperatureFactors,
    groupingFactors,
    maxResistance: [],
    breakerRatings,
    contactorRatingsA: [],
    serviceLimits,
    minConductors: [
      { id: "min-branch", tableId: "ข้อ 3.1.3", role: "branch", minMm2: clauses.branchMinMm2.value, conditions: `${NOTE} ข้อ ${clauses.branchMinMm2.clause} ตัวนำวงจรย่อยไม่เล็กกว่า ${clauses.branchMinMm2.value} ตร.มม.` },
      { id: "min-feeder", tableId: "ข้อ 3.2.1", role: "feeder", minMm2: clauses.feederMinMm2.value, conditions: `${NOTE} ข้อ ${clauses.feederMinMm2.clause} ตัวนำสายป้อนไม่เล็กกว่า ${clauses.feederMinMm2.value} ตร.มม.` },
      { id: "min-service", tableId: "ข้อ 3.4.1", role: "service", minMm2: clauses.overheadServiceMinMm2.value, conditions: `${NOTE} ข้อ ${clauses.overheadServiceMinMm2.clause} ตัวนำประธานอากาศไม่เล็กกว่า ${clauses.overheadServiceMinMm2.value} ตร.มม. (ใต้ดินไม่เล็กกว่า ${clauses.undergroundServiceMinMm2.value} ตร.มม. ข้อ ${clauses.undergroundServiceMinMm2.clause})` },
    ],
    groundingConductors,
    motorProtection,
  }
}

/** Device ratings that วสท. 2564 does not list; kept separate and labelled so they are never shown as standard data. */
const LEGACY_SERIES = [
  { id: "iec-mccb", source: "ลำดับพิกัด MCCB/ACB ทั่วไปตามแคตตาล็อกผู้ผลิต (IEC 60947-2)", ratings: [16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 320, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000] },
]

export const EIT2564_DATASET = buildEit2564Dataset()

export function eit2564Tables() {
  return tables
}

export function eit2564LibraryRows(): { id: string; category: string; table: string; title: string; detail: string }[] {
  const rows: { id: string; category: string; table: string; title: string; detail: string }[] = []
  for (const pack of [tables.vd_t1, tables.vd_t2, tables.vd_t3, tables.vd_t4]) {
    for (const [key, values] of Object.entries(pack.columns)) {
      values.forEach((mv, index) => {
        if (mv == null) return
        rows.push({ id: `vd-${pack.table}-${key}-${SIZES[index]}`, category: "resistance", table: `ตาราง ${pack.table}`, title: `${SIZES[index]} mm² ${key}`, detail: `${mv} mV/A/m · ${cite(pack)} ค่าสูงสุดช่วง PF 0.85 lagging ถึง 1` })
      })
    }
  }
  for (const item of Object.values(tables.loopImpedance)) {
    for (const [inA, ia, zs] of item.rows) {
      rows.push({ id: `loop-${item.table}-${inA}`, category: "grounding", table: item.table, title: `${item.device} ${inA} A`, detail: `Ia ${ia} A · Zs สูงสุด ${zs} Ω · ${cite(item)}` })
    }
  }
  return rows
}
