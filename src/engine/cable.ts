import { combineStatus, fmt, sizeReason } from "./format.ts"
import { datasetLabel, findAmpacity, findGroupFactor, findTempFactor, refOf } from "./lookup.ts"
import { designCurrentFromPower, voltageBasis, voltageDropFormula } from "./physics.ts"
import type { CableSizingInput, CableSizingResult, Check, CheckStatus, Dataset, SizeEvaluation } from "./types.ts"
import { sizeCableEit } from "./eit2556.ts"
import { EIT2564_ID, sizeCableEit2564 } from "./eit2564.ts"
import { dropOnly } from "./voltageDrop.ts"

export function sizeCable(input: CableSizingInput, dataset: Dataset): CableSizingResult {
  if (dataset.id === EIT2564_ID) return sizeCableEit2564(input, dataset)
  if (dataset.editionCode === "eit-2556") return sizeCableEit(input, dataset)
  const method = dataset.installationMethods.find((item) => item.id === input.methodId) ?? null
  const variant = method?.variants.find((item) => item.id === input.variantId) ?? null
  const checks: Check[] = []
  const ib = resolveIb(input)
  checks.push(ib.check)

  const needsVariant = Boolean(method && method.variants.length > 0 && !variant)
  const caRow = method ? findTempFactor(dataset, method.medium, input.insulation, input.ambientC) : null
  const cgRow =
    method && !needsVariant ? findGroupFactor(dataset, method.id, variant?.id ?? "", input.circuitsInGroup) : null

  const thermalMissing = input.thermalInsulation
  const sizes = [...dataset.sizeSeriesMm2].sort((a, b) => a - b)
  const evaluated: SizeEvaluation[] = sizes.map((size) =>
    evaluateSize(size, input, dataset, ib.amps, method?.medium ?? null, caRow?.factor ?? null, cgRow?.factor ?? null, thermalMissing, needsVariant || !method),
  )

  let recommended: number | null = null
  if (ib.amps != null && (input.checkAmpacity || input.checkVoltageDrop)) {
    const winner = evaluated.find((row) => sizePasses(row, input))
    recommended = winner?.sizeMm2 ?? null
  }

  const recommendedRow = evaluated.find((row) => row.sizeMm2 === recommended) ?? null
  if (!input.checkAmpacity && !input.checkVoltageDrop) {
    checks.push({
      id: "selection",
      title: "การเลือกขนาดสาย",
      status: "unchecked",
      summary: "ไม่ได้เปิดทั้งการตรวจพิกัดกระแสและแรงดันตก",
      formula: "เลือกขนาดเล็กสุดที่ผ่านเงื่อนไขที่เปิด",
      substitution: "",
      reason: "ไม่มีเงื่อนไขให้ตัดสินขนาด",
      basis: "user-input",
      reference: null,
    })
  } else if (ib.amps == null) {
    checks.push({
      id: "selection",
      title: "การเลือกขนาดสาย",
      status: "missing-data",
      summary: "ยังไม่มีกระแสออกแบบ",
      formula: "Iz = It × Ca × Cg",
      substitution: "",
      reason: "คำนวณ Ib ไม่ได้ จึงยังไม่เลือกขนาด",
      basis: "user-input",
      reference: null,
    })
  } else if (recommendedRow) {
    checks.push(selectionCheck(recommendedRow, input, dataset, true))
  } else {
    const anyMissing = evaluated.some((row) => row.ampacity === "missing-data" || row.voltageDrop === "missing-data")
    const anyFail = evaluated.some((row) => row.ampacity === "fail" || row.voltageDrop === "fail")
    checks.push({
      id: "selection",
      title: "การเลือกขนาดสาย",
      status: anyFail ? "fail" : anyMissing ? "missing-data" : "fail",
      summary: anyMissing && !anyFail ? describedMissing(input, method?.name ?? input.methodId, thermalMissing, needsVariant) : "ไม่มีขนาดในชุดข้อมูลที่ผ่านเงื่อนไขที่เปิดตรวจ",
      formula: "Iz = It × Ca × Cg",
      substitution: evaluated
        .map((row) => `${row.sizeMm2} mm²: Iz ${fmt(row.izAmps, 2)} A, ΔV ${fmt(row.vdPct, 2)} %`)
        .join(" · "),
      reason: anyMissing && !anyFail ? describedMissing(input, method?.name ?? input.methodId, thermalMissing, needsVariant) : "ทุกขนาดที่ตรวจแล้วไม่ผ่านอย่างน้อยหนึ่งเงื่อนไข",
      basis: "dataset-table",
      reference: null,
    })
  }

  const comparison = buildComparison(evaluated, recommended, input)
  const overall = combineStatus(checks)

  return {
    datasetId: dataset.id,
    datasetLabel: datasetLabel(dataset),
    sampleData: dataset.kind === "sample",
    ibA: ib.amps,
    voltageBasis: ib.basis,
    recommendedSizeMm2: recommended,
    comparison,
    evaluated,
    checks,
    overall,
    soilNote: method?.medium === "ground" ? method.soilNote : null,
    medium: method?.medium ?? null,
  }
}

function resolveIb(input: CableSizingInput): { amps: number | null; basis: string; check: Check } {
  const basis = voltageBasis(input.phases)
  if (input.loadMode === "current") {
    if (input.currentA == null || !(input.currentA > 0)) {
      return {
        amps: null,
        basis,
        check: {
          id: "ib",
          title: "กระแสออกแบบ",
          status: "missing-data",
          summary: "ยังไม่ได้กรอก Ib",
          formula: "Ib = ค่าที่กรอก",
          substitution: "",
          reason: "ไม่มีกระแสออกแบบ",
          basis: "user-input",
          reference: null,
        },
      }
    }
    return {
      amps: input.currentA,
      basis,
      check: {
        id: "ib",
        title: "กระแสออกแบบ",
        status: "pass",
        summary: `Ib = ${fmt(input.currentA, 2)} A จากค่าที่กรอกโดยตรง`,
        formula: "Ib = ค่าที่กรอก",
        substitution: `Ib = ${fmt(input.currentA, 2)} A · ${basis} ${fmt(input.voltageV, 1)} V ใช้เมื่อคิดเป็นเปอร์เซ็นต์แรงดันตก`,
        reason: "ใช้กระแสที่ผู้ใช้ระบุ ไม่ได้แปลงจากกำลัง",
        basis: "user-input",
        reference: null,
      },
    }
  }
  const solved = designCurrentFromPower({
    phases: input.phases,
    voltageV: input.voltageV,
    voltageKind: input.voltageKind,
    mode: input.loadMode,
    powerKw: input.powerKw,
    powerKva: input.powerKva,
    powerFactor: input.powerFactor,
  })
  if (!solved.ok) {
    return {
      amps: null,
      basis,
      check: {
        id: "ib",
        title: "กระแสออกแบบ",
        status: "missing-data",
        summary: solved.problem,
        formula: input.phases === 3 ? "Ib = P / (√3 × V_LL × PF)" : "Ib = P / (V_LN × PF)",
        substitution: solved.problem,
        reason: "ยังคำนวณ Ib จากกำลังไม่ได้",
        basis: "physics",
        reference: null,
      },
    }
  }
  return {
    amps: solved.amps,
    basis: solved.basis,
    check: {
      id: "ib",
      title: "กระแสออกแบบ",
      status: "pass",
      summary: `Ib = ${fmt(solved.amps, 2)} A · ${solved.basis}`,
      formula: solved.formula,
      substitution: solved.substitution,
      reason: "แปลงกำลังเป็นกระแสด้วยสูตรของระบบที่เลือก",
      basis: "physics",
      reference: null,
    },
  }
}

function evaluateSize(
  size: number,
  input: CableSizingInput,
  dataset: Dataset,
  ib: number | null,
  medium: "air" | "ground" | null,
  ca: number | null,
  cg: number | null,
  thermalMissing: boolean,
  methodMissing: boolean,
): SizeEvaluation {
  let ampacity: CheckStatus = input.checkAmpacity ? "missing-data" : "unchecked"
  let itAmps: number | null = null
  let izAmps: number | null = null
  let ampacityDetail = input.checkAmpacity ? "ยังไม่มีครบทุกตัวคูณหรือแถว It" : "ไม่ได้เปิดตรวจพิกัดกระแส"
  if (input.checkAmpacity && ib != null && !thermalMissing && !methodMissing && ca != null && cg != null && medium) {
    const row = findAmpacity(dataset, {
      methodId: input.methodId,
      variantId: input.variantId,
      insulation: input.insulation,
      cores: input.cores,
      loadedConductors: input.loadedConductors,
      sizeMm2: size,
    })
    if (!row) {
      ampacityDetail = `ไม่มี It สำหรับ ${size} mm² ในวิธีติดตั้งนี้`
    } else {
      itAmps = row.itAmps
      izAmps = row.itAmps * ca * cg
      ampacity = izAmps + 1e-9 >= ib ? "pass" : "fail"
      ampacityDetail = `It = ${fmt(itAmps, 2)} A, Ca = ${fmt(ca, 2)}, Cg = ${fmt(cg, 2)}, Iz = ${fmt(izAmps, 2)} A, Ib = ${fmt(ib, 2)} A`
    }
  } else if (input.checkAmpacity && thermalMissing) {
    ampacityDetail = "ไม่มีตัวคูณฉนวนความร้อนเพิ่มในชุดข้อมูล จึงไม่คำนวณ Iz"
  } else if (input.checkAmpacity && (ca == null || cg == null || methodMissing)) {
    ampacityDetail = "ไม่มีตัวคูณอุณหภูมิหรือการจัดกลุ่มสำหรับเงื่อนไขนี้"
  }

  let voltageDrop: CheckStatus = input.checkVoltageDrop ? "missing-data" : "unchecked"
  let vdVolts: number | null = null
  let vdPct: number | null = null
  let voltageDetail = input.checkVoltageDrop ? "ข้อมูลแรงดันตกไม่ครบ" : "ไม่ได้เปิดตรวจแรงดันตก"
  if (input.checkVoltageDrop && ib != null && input.lengthM != null && input.vdPowerFactor != null && input.conductorTempC != null && input.vdLimitPct != null && input.voltageV > 0) {
    vdVolts = dropOnly(
      {
        phases: input.phases,
        material: "Cu",
        sizeMm2: size,
        lengthM: input.lengthM,
        currentA: ib,
        powerFactor: input.vdPowerFactor,
        conductorTempC: input.conductorTempC,
        reactanceOhmPerKm: input.reactanceOhmPerKm,
        reactanceIsAssumption: input.reactanceIsAssumption,
        sendVoltageV: input.voltageV,
        voltageKind: input.voltageKind,
        limitPct: input.vdLimitPct,
        upstreamDropV: 0,
        useTabulatedResistance: input.useTabulatedResistance,
        ampacityStatus: null,
        ibA: ib,
        izA: izAmps,
      },
      dataset,
    )
    if (vdVolts == null) {
      voltageDetail = "คำนวณแรงดันตกของขนาดนี้ไม่ได้"
    } else {
      vdPct = (vdVolts / input.voltageV) * 100
      voltageDrop = vdPct <= input.vdLimitPct + 1e-9 ? "pass" : "fail"
      voltageDetail = `ΔV = ${fmt(vdVolts, 2)} V (${fmt(vdPct, 2)} %) เกณฑ์ ${fmt(input.vdLimitPct, 2)} %`
    }
  }

  return {
    sizeMm2: size,
    itAmps,
    ca: input.checkAmpacity ? ca : null,
    cg: input.checkAmpacity ? cg : null,
    izAmps,
    vdVolts,
    vdPct,
    ampacity,
    voltageDrop,
    reason: sizeReason(ampacity, voltageDrop, ""),
    ampacityDetail,
    voltageDetail,
  }
}

function sizePasses(row: SizeEvaluation, input: CableSizingInput): boolean {
  if (input.checkAmpacity && row.ampacity !== "pass") return false
  if (input.checkVoltageDrop && row.voltageDrop !== "pass") return false
  return input.checkAmpacity || input.checkVoltageDrop
}

function selectionCheck(row: SizeEvaluation, input: CableSizingInput, dataset: Dataset, passed: boolean): Check {
  const ampRow = findAmpacity(dataset, {
    methodId: input.methodId,
    variantId: input.variantId,
    insulation: input.insulation,
    cores: input.cores,
    loadedConductors: input.loadedConductors,
    sizeMm2: row.sizeMm2,
  })
  return {
    id: "selection",
    title: "ขนาดสายที่เลือก",
    status: passed ? "pass" : "fail",
    summary: `${trimSize(row.sizeMm2)} mm² เป็นขนาดเล็กสุดที่ผ่านเงื่อนไขที่เปิดตรวจ`,
    formula: input.checkVoltageDrop ? `Iz = It × Ca × Cg · ${voltageDropFormula(input.phases)}` : "Iz = It × Ca × Cg",
    substitution: `${row.ampacityDetail}. ${row.voltageDetail}`,
    reason: row.reason,
    basis: input.checkAmpacity ? "dataset-table" : "physics",
    reference: ampRow ? refOf(dataset, ampRow.tableId, ampRow.id, `It ${trimSize(row.sizeMm2)} mm²`, "ampacity") : null,
  }
}

function buildComparison(evaluated: SizeEvaluation[], recommended: number | null, input: CableSizingInput): CableSizingResult["comparison"] {
  if (recommended == null) return []
  const index = evaluated.findIndex((row) => row.sizeMm2 === recommended)
  const rows: CableSizingResult["comparison"] = []
  const prev = index > 0 ? evaluated[index - 1] : null
  const next = index >= 0 && index < evaluated.length - 1 ? evaluated[index + 1] : null
  if (prev) rows.push({ ...prev, role: "previous", reason: sizeReason(prev.ampacity, prev.voltageDrop, "ขนาดก่อนหน้า") })
  const current = evaluated[index]
  if (current) rows.push({ ...current, role: "recommended", reason: sizeReason(current.ampacity, current.voltageDrop, "ขนาดแนะนำ") })
  if (next) rows.push({ ...next, role: "next", reason: sizeReason(next.ampacity, next.voltageDrop, "ขนาดถัดไป") })
  if (!input.checkAmpacity && !input.checkVoltageDrop) return []
  return rows
}

function describedMissing(input: CableSizingInput, methodName: string, thermal: boolean, variant: boolean): string {
  if (thermal) return "ขาดตัวคูณฉนวนความร้อนเพิ่ม จึงไม่สรุป Iz"
  if (variant) return `ขาดตัวเลือกย่อยของวิธีติดตั้ง ${methodName}`
  return `ขาดแถว It หรือตัวคูณสำหรับ ${methodName} ฉนวน ${input.insulation} ตัวนำที่มีกระแส ${input.loadedConductors} เส้น ที่อุณหภูมิ ${input.ambientC} °C`
}

function trimSize(size: number): string {
  return Number.isInteger(size) ? String(size) : String(size)
}
