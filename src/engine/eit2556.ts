import tables from "../data/eit2556.tables.json"
import { combineStatus, fmt, sizeReason } from "./format.ts"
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
  ResistanceRow,
  ServiceLimitRow,
  SizeEvaluation,
  TempFactorRow,
} from "./types.ts"

export const DATA_STATUS = "ตรงตามเว็บอ้างอิง (ยังไม่ตรวจกับต้นฉบับมาตรฐาน)"
export const RIGHTS_STATUS = "รอตรวจสอบ"
export const REFERENCE_FETCHED_AT = tables.fetchedAt
export const REFERENCE_SOURCE = "https://elec.xcalcpro.com/"

const SIZES = tables.sizesMm2

export function sizeCableEit(input: CableSizingInput, dataset: Dataset): CableSizingResult {
  const ib = resolveIb(input)
  const checks = [ib.check]
  if (input.thermalInsulation) {
    checks.push({
      id: "selection",
      title: "การเลือกขนาดสาย",
      status: "missing-data",
      summary: "ไม่มีตัวคูณฉนวนความร้อนเพิ่มในชุดข้อมูลของเว็บอ้างอิง",
      formula: "Iz = It × Ca × Cg",
      substitution: "",
      reason: "ข้อมูลขาด — ไม่ได้สรุปว่าไม่ผ่าน",
      basis: "dataset-table",
      reference: null,
    })
    return finish(dataset, ib.amps, ib.basis, null, [], checks, null, null)
  }
  const column = ampacityColumn(input)
  const factor = correction(input)
  if (!column.ok || !factor.ok || ib.amps == null) {
    const problem = !column.ok ? column.problem : !factor.ok ? factor.problem : "ยังไม่มีกระแสออกแบบ"
    checks.push({
      id: "selection",
      title: "การเลือกขนาดสาย",
      status: "missing-data",
      summary: problem,
      formula: "Iz = It × Ca × Cg",
      substitution: problem,
      reason: "ข้อมูลขาดหรือข้อมูลนำเข้าไม่ครบ จึงยังไม่เลือกขนาด",
      basis: "dataset-table",
      reference: null,
    })
    return finish(dataset, ib.amps, ib.basis, null, [], checks, factor.ok ? factor.soil : null, factor.ok ? factor.medium : null)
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
      const drop = tabulatedDrop(input, size, ib.amps)
      if (!drop.ok) {
        voltageDetail = drop.problem
      } else {
        vdVolts = drop.volts
        vdPct = drop.pct
        voltageDrop = vdPct <= (input.vdLimitPct ?? 0) + 1e-9 ? "pass" : "fail"
        voltageDetail = `ΔV = ${fmt(vdVolts, 2)} V (${fmt(vdPct, 2)} %) จาก R20 = ${fmt(drop.r20, 4)} Ω/km`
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
      ampacityDetail: `It = ${fmt(it, 2)} A จากตาราง ${column.table}, Ca = ${fmt(factor.ca, 2)} (${factor.ambientTable}), Cg = ${fmt(factor.cg, 2)} (${factor.groupingTable}), Iz = ${fmt(iz, 2)} A, ต้องมี It อย่างน้อย ${fmt(required, 2)} A`,
      voltageDetail,
    })
  }
  const recommended = evaluated.find((row) => passes(row, input)) ?? null
  checks.push({
    id: "selection",
    title: "ขนาดสายที่เลือก",
    status: recommended ? "pass" : evaluated.some((row) => row.ampacity === "fail" || row.voltageDrop === "fail") ? "fail" : "missing-data",
    summary: recommended
      ? `${trim(recommended.sizeMm2)} mm² เป็นขนาดเล็กสุดที่ผ่านเงื่อนไขที่เปิดตรวจ · ตาราง ${column.table}`
      : "ไม่มีขนาดในชุดข้อมูลที่ผ่านเงื่อนไขที่เปิดตรวจ",
    formula: "Iz = It × Ca × Cg",
    substitution: recommended ? `${recommended.ampacityDetail}. ${recommended.voltageDetail}` : `ต้องการ It ≥ ${fmt(required, 2)} A`,
    reason: recommended ? recommended.reason : "ทุกขนาดที่มีค่า It แล้วไม่ผ่านเงื่อนไขที่เปิด",
    basis: "dataset-table",
    reference: {
      datasetId: dataset.id,
      tableId: column.table,
      rowId: `${column.table}-${recommended?.sizeMm2 ?? "none"}`,
      title: `ตาราง ${column.table}`,
      category: "ampacity",
    },
  })
  const comparison = comparisonOf(evaluated, recommended?.sizeMm2 ?? null)
  return finish(dataset, ib.amps, ib.basis, recommended?.sizeMm2 ?? null, evaluated, checks, factor.soil, factor.medium, comparison)
}

function finish(
  dataset: Dataset,
  ib: number | null,
  basis: string,
  size: number | null,
  evaluated: SizeEvaluation[],
  checks: CableSizingResult["checks"],
  soil: string | null,
  medium: "air" | "ground" | null,
  comparison: CableSizingResult["comparison"] = [],
): CableSizingResult {
  return {
    datasetId: dataset.id,
    datasetLabel: dataset.name,
    sampleData: false,
    ibA: ib,
    voltageBasis: basis,
    recommendedSizeMm2: size,
    comparison,
    evaluated,
    checks,
    overall: combineStatus(checks),
    soilNote: soil,
    medium,
  }
}

function passes(row: SizeEvaluation, input: CableSizingInput): boolean {
  if (input.checkAmpacity && row.ampacity !== "pass") return false
  if (input.checkVoltageDrop && row.voltageDrop !== "pass") return false
  return input.checkAmpacity || input.checkVoltageDrop
}

function comparisonOf(evaluated: SizeEvaluation[], recommended: number | null): CableSizingResult["comparison"] {
  if (recommended == null) return []
  const index = evaluated.findIndex((row) => row.sizeMm2 === recommended)
  const rows: CableSizingResult["comparison"] = []
  const prev = index > 0 ? evaluated[index - 1] : null
  const next = index >= 0 && index < evaluated.length - 1 ? evaluated[index + 1] : null
  if (prev) rows.push({ ...prev, role: "previous", reason: sizeReason(prev.ampacity, prev.voltageDrop, "ขนาดก่อนหน้า") })
  const current = evaluated[index]
  if (current) rows.push({ ...current, role: "recommended", reason: sizeReason(current.ampacity, current.voltageDrop, "ขนาดแนะนำ") })
  if (next) rows.push({ ...next, role: "next", reason: sizeReason(next.ampacity, next.voltageDrop, "ขนาดถัดไป") })
  return rows
}

function resolveIb(input: CableSizingInput): { amps: number | null; basis: string; check: CableSizingResult["checks"][number] } {
  const basis = input.phases === 1 ? "แรงดันเฟส L–N" : "แรงดันระหว่างสาย L–L"
  if (input.loadMode !== "current") {
    const power = input.loadMode === "kw" ? input.powerKw : input.powerKva
    if (power == null || !(power > 0) || !(input.voltageV > 0) || (input.loadMode === "kw" && (input.powerFactor == null || input.powerFactor <= 0 || input.powerFactor > 1))) {
      return { amps: null, basis, check: missingIb("ยังคำนวณ Ib จากกำลังไม่ได้") }
    }
    const denom = input.phases === 1 ? input.voltageV * (input.loadMode === "kw" ? input.powerFactor! : 1) : Math.sqrt(3) * input.voltageV * (input.loadMode === "kw" ? input.powerFactor! : 1)
    const amps = (power * 1000) / denom
    return {
      amps,
      basis,
      check: {
        id: "ib",
        title: "กระแสออกแบบ",
        status: "pass",
        summary: `Ib = ${fmt(amps, 2)} A · ${basis}`,
        formula: input.phases === 3 ? "Ib = P / (√3 × V_LL × PF)" : "Ib = P / (V_LN × PF)",
        substitution: `Ib = ${fmt(amps, 2)} A`,
        reason: "แปลงกำลังเป็นกระแสด้วยสูตรของระบบที่เลือก",
        basis: "physics",
        reference: null,
      },
    }
  }
  if (input.currentA == null || !(input.currentA > 0)) return { amps: null, basis, check: missingIb("ยังไม่ได้กรอก Ib") }
  return {
    amps: input.currentA,
    basis,
    check: {
      id: "ib",
      title: "กระแสออกแบบ",
      status: "pass",
      summary: `Ib = ${fmt(input.currentA, 2)} A จากค่าที่กรอก`,
      formula: "Ib = ค่าที่กรอก",
      substitution: `${fmt(input.currentA, 2)} A · ${basis}`,
      reason: "ใช้กระแสที่ผู้ใช้ระบุ",
      basis: "user-input",
      reference: null,
    },
  }
}

function missingIb(summary: string): CableSizingResult["checks"][number] {
  return {
    id: "ib",
    title: "กระแสออกแบบ",
    status: "missing-data",
    summary,
    formula: "Ib",
    substitution: summary,
    reason: "ไม่มีกระแสออกแบบ",
    basis: "user-input",
    reference: null,
  }
}

function trim(size: number): string {
  return String(size)
}

function groupNumber(methodId: string): number | null {
  const match = /^g(\d)/.exec(methodId)
  return match ? Number(match[1]) : null
}

function ampacityColumn(input: CableSizingInput): { ok: true; values: Array<number | null>; table: string } | { ok: false; problem: string } {
  const group = groupNumber(input.methodId)
  if (group == null) return { ok: false, problem: "ยังไม่ได้เลือกวิธีติดตั้ง" }
  const pvc = input.insulation === "PVC"
  if (input.cores === "single" || input.cores === "multi") {
    if (group === 1 || group === 2) {
      if (input.loadedConductors !== 2 && input.loadedConductors !== 3) {
        return { ok: false, problem: "ชุดข้อมูลมีพิกัดเฉพาะตัวนำที่มีกระแส 2 หรือ 3 เส้น" }
      }
      const key = `g${group}_${input.loadedConductors}c_${input.cores}`
      const table = pvc ? tables.pvcGroups12 : tables.xlpeGroups12
      const values = table[key as keyof typeof table]
      if (!values) return { ok: false, problem: `ไม่มีคอลัมน์ ${key}` }
      return { ok: true, values, table: pvc ? "5-20" : "5-27" }
    }
  }
  if (group === 3) {
    if (input.cores === "single" || input.cores === "multi") {
      const key = `${input.cores}_${pvc ? "pvc" : "xlpe"}`
      const values = tables.clipped[key as keyof typeof tables.clipped]
      if (!values) return { ok: false, problem: "ไม่มีพิกัดการเกาะผนังสำหรับชนิดสายนี้" }
      return { ok: true, values, table: "5-21" }
    }
    return { ok: false, problem: "สายแบนสองแกนมีพิกัดเฉพาะฉนวน PVC และตัวนำที่มีกระแส 2 เส้น บนวิธีเกาะผนัง แต่ชุดนี้ยังไม่มีคอลัมน์แยกในแบบที่เลือก" }
  }
  if (group === 4) {
    if (input.cores !== "single") return { ok: false, problem: "วิธีลูกถ้วยในชุดข้อมูลใช้กับสายแกนเดี่ยวเท่านั้น" }
    const layout = input.insulatorLayout ?? "horizontal"
    const pack = pvc ? tables.insulatorPvc : tables.insulatorXlpe
    const values = pack[layout]
    if (!values) return { ok: false, problem: "ไม่มีรูปแบบการจัดวางบนลูกถ้วยนี้" }
    return { ok: true, values, table: pvc ? "5-22" : "5-28" }
  }
  if (group === 5 || group === 6) {
    const pack = pvc ? tables.pvcBuried : tables.xlpeBuried
    if (group === 6) return { ok: true, values: pack.g6, table: pvc ? "5-23" : "5-29" }
    if (input.loadedConductors !== 2 && input.loadedConductors !== 3) {
      return { ok: false, problem: "ท่อฝังดินมีพิกัดเฉพาะ 2 หรือ 3 ตัวนำที่มีกระแส" }
    }
    const key = input.loadedConductors === 2 ? "g5_2c" : "g5_3c"
    return { ok: true, values: pack[key], table: pvc ? "5-23" : "5-29" }
  }
  if (group === 7) return trayColumn(input)
  return { ok: false, problem: "วิธีติดตั้งนี้ไม่มีตารางในชุดข้อมูล" }
}

function trayColumn(input: CableSizingInput): { ok: true; values: Array<number | null>; table: string } | { ok: false; problem: string } {
  const type = input.trayType
  if (!type) return { ok: false, problem: "ยังไม่ได้เลือกรูปแบบรางสาย" }
  const pvc = input.insulation === "PVC"
  const solid = type === "solid"
  const pack = (solid ? (pvc ? tables.trayPvcSolid : tables.trayXlpeSolid) : pvc ? tables.trayPvcOpen : tables.trayXlpeOpen) as Record<string, Array<number | null>>
  if (input.cores === "multi") {
    const values = solid ? pack[input.trayCovered ? "multi_covered" : "multi_open"] : pack.multi
    if (!values) return { ok: false, problem: "ไม่มีพิกัดสายหลายแกนบนรางแบบนี้" }
    return { ok: true, values, table: solid ? (pvc ? "5-31" : "5-33") : pvc ? "5-30" : "5-32" }
  }
  if (input.cores !== "single") return { ok: false, problem: "รางสายในชุดข้อมูลไม่มีชนิดสายนี้" }
  if (solid) {
    const values = pack[input.trayCovered ? "single_covered" : "single_open"]
    if (!values) return { ok: false, problem: "ไม่มีพิกัดสายแกนเดี่ยวบนรางพื้นทึบ" }
    return { ok: true, values, table: pvc ? "5-31" : "5-33" }
  }
  const arrangement = input.trayArrangement ?? "touching"
  const key =
    arrangement === "trefoil"
      ? "trefoil"
      : arrangement === "spaced"
        ? type === "perforated-vertical"
          ? "verticalSpaced"
          : "flatSpaced"
        : "flatTouching"
  const values = pack[key]
  if (!values) return { ok: false, problem: "ไม่มีการจัดวางนี้สำหรับรางที่เลือก" }
  return { ok: true, values, table: pvc ? "5-30" : "5-32" }
}

function correction(input: CableSizingInput):
  | { ok: true; ca: number; cg: number; total: number; ambientTable: string; groupingTable: string; medium: "air" | "ground"; soil: string | null }
  | { ok: false; problem: string } {
  const group = groupNumber(input.methodId)
  if (group == null) return { ok: false, problem: "ยังไม่ได้เลือกวิธีติดตั้ง" }
  const medium: "air" | "ground" = group === 5 || group === 6 ? "ground" : "air"
  const bandIndex = bandIndexOf(input.ambientC)
  if (bandIndex < 0) return { ok: false, problem: `ไม่มีแถบอุณหภูมิสำหรับ ${input.ambientC} °C` }
  const factors = medium === "air" ? tables.airFactors : tables.groundFactors
  const ca = factors[input.insulation][bandIndex]
  if (ca == null) return { ok: false, problem: `${input.insulation} ไม่มีตัวคูณที่ ${input.ambientC} °C ใน${medium === "air" ? "อากาศ" : "ดิน"}` }
  const grouped = grouping(input, group)
  if (!grouped.ok) return grouped
  return {
    ok: true,
    ca,
    cg: grouped.factor,
    total: ca * grouped.factor,
    ambientTable: medium === "air" ? "5-43" : "5-44",
    groupingTable: grouped.table,
    medium,
    soil: medium === "ground" ? "อุณหภูมิอ้างอิงของดินในชุดนี้คือแถบ 26–30 °C ตัวคูณ 1 สำหรับ PVC และ XLPE ตามตารางที่เว็บอ้างอิงใช้" : null,
  }
}

function bandIndexOf(tempC: number): number {
  if (!Number.isFinite(tempC)) return -1
  const probe = Math.max(Math.ceil(tempC), tables.tempBandsC[0]?.[0] ?? 11)
  return tables.tempBandsC.findIndex((band) => probe >= band[0] && probe <= band[1])
}

function stepFactor(circuits: number): { ok: true; factor: number } | { ok: false; problem: string } {
  if (!Number.isInteger(circuits) || circuits < 1) return { ok: false, problem: "จำนวนวงจรต้องเป็นจำนวนเต็มตั้งแต่ 1" }
  const row = tables.group58.find((item) => circuits <= item[0])
  if (!row) return { ok: false, problem: "ตาราง 5-8 ในชุดข้อมูลครอบคลุมไม่เกิน 20 วงจร" }
  return { ok: true, factor: row[1] }
}

function grouping(input: CableSizingInput, group: number): { ok: true; factor: number; table: string } | { ok: false; problem: string } {
  if (group === 1 || group === 2) {
    const step = stepFactor(input.circuitsInGroup)
    return step.ok ? { ok: true, factor: step.factor, table: "5-8" } : step
  }
  if (group === 3 || group === 4) return { ok: true, factor: 1, table: "ไม่มีตัวคูณจัดกลุ่มในชุดข้อมูลสำหรับวิธีนี้" }
  if (group === 5) {
    const conduit = stepFactor(input.circuitsInGroup)
    if (!conduit.ok) return conduit
    const buried = input.buriedCircuits ?? 1
    if (buried <= 1) return { ok: true, factor: conduit.factor, table: "5-8" }
    const matrix = buriedFactor(tables.buriedDuct, buried, input.buriedSpacing ?? "touching", "5-46")
    if (!matrix.ok) return matrix
    return { ok: true, factor: conduit.factor * matrix.factor, table: "5-8 × 5-46" }
  }
  if (group === 6) {
    const buried = input.buriedCircuits ?? 1
    if (buried <= 1) return { ok: true, factor: 1, table: "5-45" }
    return buriedFactor(tables.buriedDirect, buried, input.buriedSpacing ?? "touching", "5-45")
  }
  return trayGrouping(input)
}

function buriedFactor(
  matrix: { spacings: string[]; rows: number[][] },
  circuits: number,
  spacing: string,
  table: string,
): { ok: true; factor: number; table: string } | { ok: false; problem: string } {
  if (!Number.isInteger(circuits) || circuits < 2 || circuits > 6) {
    return { ok: false, problem: `ตาราง ${table} ครอบคลุม 2 ถึง 6 วงจร` }
  }
  const column = matrix.spacings.indexOf(spacing)
  if (column < 0) return { ok: false, problem: `ไม่มีระยะห่าง "${spacing}" ในตาราง ${table}` }
  const factor = matrix.rows[circuits - 2]?.[column]
  if (factor == null) return { ok: false, problem: `ไม่มีตัวคูณในตาราง ${table}` }
  return { ok: true, factor, table }
}

function trayGrouping(input: CableSizingInput): { ok: true; factor: number; table: string } | { ok: false; problem: string } {
  if (!input.trayType) return { ok: false, problem: "ยังไม่ได้เลือกรูปแบบรางสาย" }
  if (input.trayWidelySpaced) return { ok: true, factor: 1, table: "ระยะห่างกว้าง ไม่ใช้ตัวคูณจัดกลุ่ม" }
  const perTray = input.circuitsPerTray ?? 1
  const trays = input.trayCount ?? 1
  if (!Number.isInteger(perTray) || perTray < 1 || !Number.isInteger(trays) || trays < 1) {
    return { ok: false, problem: "จำนวนวงจรต่อรางและจำนวนรางต้องเป็นจำนวนเต็มตั้งแต่ 1" }
  }
  if (input.trayType === "solid" && input.trayCovered) {
    const step = stepFactor(perTray)
    return step.ok ? { ok: true, factor: step.factor, table: "5-31(ก)" } : step
  }
  const bracket = tables.trayCircuitBrackets.findIndex((limit) => perTray <= limit)
  if (bracket < 0) return { ok: false, problem: "ตารางจัดกลุ่มบนรางครอบคลุมไม่เกิน 9 วงจรต่อราง" }
  const singleOpen = input.cores === "single" && input.trayType !== "solid"
  const tableName = singleOpen ? "5-40" : "5-41"
  const arrangement = !singleOpen && input.trayType === "solid" ? "touching" : (input.trayArrangement ?? "touching")
  const pack = singleOpen ? tables.tray40 : tables.tray41
  const byArrangement = pack[arrangement as keyof typeof pack] as Record<string, number[][]> | undefined
  const matrix = byArrangement?.[input.trayType]
  if (!matrix) return { ok: false, problem: `ไม่มีตัวคูณตาราง ${tableName} สำหรับรางและการจัดวางนี้` }
  const rowIndex = tableName === "5-41" ? Math.min(trays, 4) - 1 : trays - 1
  if (tableName === "5-41" && trays > 6) return { ok: false, problem: "ตาราง 5-41 ครอบคลุมไม่เกิน 6 ราง" }
  const factor = matrix[rowIndex]?.[bracket]
  if (factor == null) return { ok: false, problem: `ตาราง ${tableName} ไม่มีตัวคูณสำหรับจำนวนวงจรและจำนวนรางนี้` }
  return { ok: true, factor, table: tableName }
}

export function tabulatedDrop(
  input: CableSizingInput,
  sizeMm2: number,
  currentA: number,
): { ok: true; volts: number; pct: number; r20: number } | { ok: false; problem: string } {
  if (input.lengthM == null || !(input.lengthM > 0)) return { ok: false, problem: "ยังไม่ได้กรอกระยะทาง" }
  if (input.vdPowerFactor == null || !(input.vdPowerFactor > 0) || input.vdPowerFactor > 1) return { ok: false, problem: "ตัวประกอบกำลังสำหรับแรงดันตกไม่ถูกต้อง" }
  if (input.vdLimitPct == null || !(input.vdLimitPct > 0)) return { ok: false, problem: "ยังไม่ได้กำหนดเกณฑ์แรงดันตก" }
  if (input.reactanceOhmPerKm == null || input.reactanceOhmPerKm < 0) return { ok: false, problem: "ยังไม่ได้ใส่รีแอกแตนซ์" }
  const temp = input.conductorTempC ?? (input.insulation === "PVC" ? 70 : 90)
  const book = tables.resistanceOhmPerKm20C.Cu
  const r20 = book[String(sizeMm2) as keyof typeof book]
  if (r20 == null) return { ok: false, problem: `ไม่มีค่าความต้านทานของทองแดง ${sizeMm2} mm²` }
  const r = r20 * (1 + tables.alphaPerC.Cu * (temp - 20))
  const sin = Math.sqrt(Math.max(0, 1 - input.vdPowerFactor * input.vdPowerFactor))
  const factor = input.phases === 1 ? 2 : Math.sqrt(3)
  const volts = factor * currentA * (input.lengthM / 1000) * (r * input.vdPowerFactor + input.reactanceOhmPerKm * sin)
  return { ok: true, volts, pct: (volts / input.voltageV) * 100, r20 }
}

const NOTE = `${DATA_STATUS} สิทธิ์เผยแพร่ ${RIGHTS_STATUS} แหล่ง ${REFERENCE_SOURCE} วันที่ดึง ${REFERENCE_FETCHED_AT}`

export function buildReferenceDataset(): Dataset {
  const ampacity: AmpacityRow[] = []
  const push = (methodId: string, variantId: string, insulation: "PVC" | "XLPE", cores: "single" | "multi", loaded: number, tableId: string, values: Array<number | null>) => {
    values.forEach((it, index) => {
      const size = SIZES[index]
      if (it == null || size == null) return
      ampacity.push({
        id: `${tableId}|${methodId}|${variantId}|${insulation}|${cores}|${loaded}|${size}`,
        tableId,
        methodId,
        variantId,
        insulation,
        cores,
        conductor: "Cu",
        loadedConductors: loaded,
        sizeMm2: size,
        itAmps: it,
        conditions: `${NOTE} หน่วย A ที่อุณหภูมิอ้างอิงของตาราง`,
      })
    })
  }
  for (const group of [1, 2] as const) {
    for (const insulation of ["PVC", "XLPE"] as const) {
      const pack = insulation === "PVC" ? tables.pvcGroups12 : tables.xlpeGroups12
      const tableId = insulation === "PVC" ? "5-20" : "5-27"
      for (const loaded of [2, 3] as const) {
        for (const cores of ["single", "multi"] as const) {
          const key = `g${group}_${loaded}c_${cores}` as keyof typeof pack
          push(`g${group}`, "", insulation, cores, loaded, tableId, pack[key])
        }
      }
    }
  }
  for (const insulation of ["PVC", "XLPE"] as const) {
    const suffix = insulation === "PVC" ? "pvc" : "xlpe"
    push("g3", "", insulation, "single", 3, "5-21", tables.clipped[`single_${suffix}`])
    push("g3", "", insulation, "multi", 3, "5-21", tables.clipped[`multi_${suffix}`])
  }
  push("g3", "flat", "PVC", "multi", 2, "5-21", tables.clipped.flat2c_pvc)
  for (const [methodId, pack, tablePvc, tableXlpe] of [
    ["g5-2", "g5_2c", "5-23", "5-29"],
    ["g5-3", "g5_3c", "5-23", "5-29"],
  ] as const) {
    push(methodId, "", "PVC", "multi", methodId.endsWith("2") ? 2 : 3, tablePvc, tables.pvcBuried[pack])
    push(methodId, "", "XLPE", "multi", methodId.endsWith("2") ? 2 : 3, tableXlpe, tables.xlpeBuried[pack])
  }
  push("g6", "", "PVC", "multi", 3, "5-23", tables.pvcBuried.g6)
  push("g6", "", "XLPE", "multi", 3, "5-29", tables.xlpeBuried.g6)

  const temperatureFactors: TempFactorRow[] = []
  tables.tempBandsC.forEach((band, index) => {
    for (const medium of ["air", "ground"] as const) {
      for (const insulation of ["PVC", "XLPE"] as const) {
        const factor = (medium === "air" ? tables.airFactors : tables.groundFactors)[insulation][index]
        if (factor == null) continue
        temperatureFactors.push({
          id: `${medium}|${insulation}|${band[0]}-${band[1]}`,
          tableId: medium === "air" ? "5-43" : "5-44",
          medium,
          insulation,
          tempC: band[1],
          factor,
          conditions: `${NOTE} แถบ ${band[0]}–${band[1]} °C หน่วยตัวคูณไม่มีหน่วย`,
        })
      }
    }
  })
  const groupingFactors: GroupFactorRow[] = tables.group58.map((row) => ({
    id: `5-8-${row[0]}`,
    tableId: "5-8",
    methodId: "g1",
    variantId: "",
    circuits: row[0],
    factor: row[1],
    arrangement: "",
    spacing: "",
    conditions: `${NOTE} ใช้กับจำนวนวงจรไม่เกิน ${row[0]} ในท่อ`,
  }))
  const maxResistance: ResistanceRow[] = []
  for (const material of ["Cu", "Al"] as const) {
    const book = tables.resistanceOhmPerKm20C[material]
    for (const [size, ohm] of Object.entries(book)) {
      maxResistance.push({
        id: `${material}-${size}`,
        tableId: "resistance-20c",
        material,
        sizeMm2: Number(size),
        r20OhmPerKm: ohm,
        conditions: `${NOTE} ความต้านทานที่ 20 °C หน่วย Ω/km ปรับด้วย α ของ${material === "Cu" ? "ทองแดง" : "อะลูมิเนียม"} ${tables.alphaPerC[material]} /°C`,
      })
    }
  }
  const breakerRatings: BreakerRatingRow[] = []
  for (const [id, series] of Object.entries(tables.breakerSeries)) {
    const family = id === "iec-mcb" ? "MCB" : id === "nec" ? "MCCB" : "MCCB"
    for (const inAmps of series.ratings) {
      breakerRatings.push({
        id: `${id}-${inAmps}`,
        tableId: id,
        family,
        inAmps,
        icuKa: 0,
        icuKind: "Icu",
        voltageV: 400,
        poles: "ตามที่ผู้ใช้เลือก",
        conditions: `${NOTE} ${series.source} ชุดนี้ไม่มีพิกัดตัดกระแสต่อแถว ผู้ใช้กรอก Icu เอง`,
      })
    }
  }
  const serviceLimits: ServiceLimitRow[] = [
    ...tables.meaMeters.map((row, index) => ({
      id: `mea-${index}-${row.meter}`,
      tableId: "3-4",
      utility: "MEA" as const,
      meterLabel: row.meter,
      maxDeviceA: row.maxOcpdA,
      maxLoadA: row.maxLoadA,
      minServiceMm2: 0,
      conditions: `${NOTE} ตาราง 3-4 ตามที่เว็บอ้างอิงแสดง หน่วย A ไม่มีขนาดสายทองแดงขั้นต่ำในแถว กฟน.`,
    })),
    ...tables.peaMeters.map((row, index) => ({
      id: `pea-${index}-${row.meter}`,
      tableId: "3-5",
      utility: "PEA" as const,
      meterLabel: row.meter,
      maxDeviceA: row.maxBreakerA,
      maxLoadA: row.maxLoadA,
      minServiceMm2: row.minCuMm2,
      conditions: `${NOTE} ตาราง 3-5 ทองแดงขั้นต่ำ ${row.minCuMm2} mm² อะลูมิเนียมขั้นต่ำ ${row.minAlMm2} mm²`,
    })),
  ]
  const groundingConductors: GroundingRow[] = [
    ...tables.egc.map((row) => ({
      id: `egc-${row.maxOcpdA}`,
      tableId: "4-1",
      role: "equipment" as const,
      upTo: row.maxOcpdA,
      cuMm2: row.egcMm2,
      conditions: `${NOTE} ตารางสายดินบริภัณฑ์ หน่วย mm² ทองแดง`,
    })),
    ...tables.gec.map((row, index) => ({
      id: `gec-${index}`,
      tableId: "4-2",
      role: "electrode" as const,
      upTo: row.maxServiceMm2 ?? 1e9,
      cuMm2: row.gecMm2,
      conditions: row.maxServiceMm2 == null ? `${NOTE} แถวสุดท้ายไม่มีเพดานในสคริปต์เว็บ (นิพจน์ 1/0) จึงครอบคลุมขนาดที่ใหญ่กว่า 500 mm²` : `${NOTE} ตารางสายต่อหลักดิน`,
    })),
  ]
  const motorProtection: MotorProtectionRow[] = tables.motorProtection.flatMap((row) =>
    (["nonTimeDelayFuse", "dualElementFuse", "instantaneousBreaker", "inverseTimeBreaker"] as const).map((deviceKey) => ({
      id: `${row.id}-${deviceKey}`,
      tableId: "motor-sc",
      motorType: row.id,
      startMethod: row.id.includes("at-") ? "soft" : row.id.includes("1ph") ? "dol" : "dol",
      device: deviceKey.includes("Fuse") ? "fuse" as const : "breaker" as const,
      codeLetter: row.id,
      percentOfFlc: row[deviceKey],
      conditions: `${NOTE} ${row.label} หน่วยเปอร์เซ็นต์ของกระแสเต็มพิกัด`,
    })),
  )
  return {
    id: "eit-2556-reference",
    name: "ชุด วสท. 2556 จากเว็บอ้างอิง",
    edition: "2556",
    editionCode: "eit-2556",
    kind: "reference",
    userClaimsVerified: false,
    source: `${REFERENCE_SOURCE} ดึงเมื่อ ${REFERENCE_FETCHED_AT}`,
    licenseNote: RIGHTS_STATUS,
    dataStatus: DATA_STATUS,
    rightsStatus: RIGHTS_STATUS,
    fetchedAt: REFERENCE_FETCHED_AT,
    installationMethods: [
      { id: "g1", group: 1, name: "ท่อในผนังที่มีฉนวนความร้อน", summary: "กลุ่ม 1 ของชุดข้อมูลอ้างอิง", medium: "air", referenceTempC: 40, soilNote: null, variants: [] },
      { id: "g2", group: 2, name: "ท่อบนหรือในผนังก่อ", summary: "กลุ่ม 2 ของชุดข้อมูลอ้างอิง", medium: "air", referenceTempC: 40, soilNote: null, variants: [] },
      { id: "g3", group: 3, name: "เกาะผนังหรือเพดาน", summary: "กลุ่ม 3 ของชุดข้อมูลอ้างอิง", medium: "air", referenceTempC: 40, soilNote: null, variants: [] },
      { id: "g4", group: 4, name: "แกนเดี่ยวบนลูกถ้วย", summary: "กลุ่ม 4 ของชุดข้อมูลอ้างอิง", medium: "air", referenceTempC: 40, soilNote: null, variants: [] },
      { id: "g5", group: 5, name: "ท่อฝังดิน", summary: "กลุ่ม 5 ของชุดข้อมูลอ้างอิง", medium: "ground", referenceTempC: 30, soilNote: "แถบอุณหภูมิดินอ้างอิง 26–30 °C", variants: [] },
      { id: "g6", group: 6, name: "ฝังดินโดยตรง", summary: "กลุ่ม 6 ของชุดข้อมูลอ้างอิง", medium: "ground", referenceTempC: 30, soilNote: "แถบอุณหภูมิดินอ้างอิง 26–30 °C", variants: [] },
      { id: "g7", group: 7, name: "รางสายหรือบันไดเคเบิล", summary: "กลุ่ม 7 ของชุดข้อมูลอ้างอิง ต้องเลือกรูปแบบราง", medium: "air", referenceTempC: 40, soilNote: null, variants: [] },
    ],
    sizeSeriesMm2: [...SIZES],
    cableTypes: [
      { id: "pvc-single", tableId: "5-20", name: "ทองแดงแกนเดี่ยว ฉนวน PVC", insulation: "PVC", cores: "single", conductor: "Cu", typicalUse: "ใช้กับตารางพิกัดกลุ่ม 1–2 และกลุ่มอื่นที่ชุดข้อมูลมีคอลัมน์แกนเดี่ยว", standardMention: "เว็บอ้างอิงระบุฉนวน PVC 70 °C", conditions: NOTE },
      { id: "pvc-multi", tableId: "5-20", name: "ทองแดงหลายแกน ฉนวน PVC", insulation: "PVC", cores: "multi", conductor: "Cu", typicalUse: "ใช้กับคอลัมน์หลายแกนในชุดข้อมูล", standardMention: "เว็บอ้างอิงระบุฉนวน PVC 70 °C", conditions: NOTE },
      { id: "xlpe-single", tableId: "5-27", name: "ทองแดงแกนเดี่ยว ฉนวน XLPE", insulation: "XLPE", cores: "single", conductor: "Cu", typicalUse: "ใช้กับตาราง XLPE ของกลุ่มเดียวกัน", standardMention: "เว็บอ้างอิงระบุฉนวน XLPE 90 °C", conditions: NOTE },
      { id: "xlpe-multi", tableId: "5-27", name: "ทองแดงหลายแกน ฉนวน XLPE", insulation: "XLPE", cores: "multi", conductor: "Cu", typicalUse: "ใช้กับคอลัมน์หลายแกน XLPE", standardMention: "เว็บอ้างอิงระบุฉนวน XLPE 90 °C", conditions: NOTE },
      { id: "pvc-flat", tableId: "5-21", name: "สายแบนสองแกน ฉนวน PVC", insulation: "PVC", cores: "multi", conductor: "Cu", typicalUse: "มีพิกัดเฉพาะกลุ่มเกาะผนังในชุดข้อมูล", standardMention: "เว็บอ้างอิงผูกสายแบนกับตาราง 5-21", conditions: NOTE },
    ],
    ampacity,
    temperatureFactors,
    groupingFactors,
    maxResistance,
    breakerRatings,
    contactorRatingsA: [],
    serviceLimits,
    minConductors: [
      { id: "min-branch", tableId: "branch-min", role: "branch", minMm2: tables.branchMinMm2, conditions: NOTE },
      { id: "min-feeder", tableId: "feeder-min", role: "feeder", minMm2: tables.feederMinMm2, conditions: NOTE },
      { id: "min-service", tableId: "3-5", role: "service", minMm2: 4, conditions: `${NOTE} ขนาดจริงของสายประธานขึ้นกับแถวมิเตอร์ ไม่ใช้เลขนี้แทนตาราง 3-5` },
    ],
    groundingConductors,
    motorProtection,
  }
}

export const REFERENCE_DATASET = buildReferenceDataset()

export function seriesRatings(seriesId: string): number[] {
  const series = tables.breakerSeries[seriesId as keyof typeof tables.breakerSeries]
  return series ? [...series.ratings] : []
}

export function referenceTables() {
  return tables
}
