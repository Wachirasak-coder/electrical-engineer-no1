import { combineStatus, fmt } from "./format.ts"
import { EIT2564_ID, vdLookup2564 } from "./eit2564.ts"
import { findResistance } from "./lookup.ts"
import {
  MATERIALS,
  resistancePerMeterFromResistivity,
  resistancePerMeterFromTable,
  voltageBasis,
  voltageDropFormula,
  voltageDropVolts,
} from "./physics.ts"
import type { CableSizingInput, Check, CheckStatus, Dataset, VoltageDropInput, VoltageDropResult } from "./types.ts"

export function evaluateVoltageDrop(
  input: VoltageDropInput,
  dataset: Dataset | null,
): VoltageDropResult {
  const checks: Check[] = []
  const sampleData = dataset?.kind === "sample"
  const problems: string[] = []
  if (input.currentA == null || !(input.currentA > 0)) problems.push("กระแสต้องมากกว่า 0")
  if (input.lengthM == null || !(input.lengthM > 0)) problems.push("ระยะทางเที่ยวเดียวต้องมากกว่า 0")
  if (input.powerFactor == null || !(input.powerFactor > 0) || input.powerFactor > 1) problems.push("ตัวประกอบกำลังต้องอยู่ในช่วงมากกว่า 0 ถึง 1")
  if (input.conductorTempC == null || !Number.isFinite(input.conductorTempC)) problems.push("ยังไม่ได้กรอกอุณหภูมิตัวนำ")
  if (input.sendVoltageV == null || !(input.sendVoltageV > 0)) problems.push("แรงดันต้นทางต้องมากกว่า 0")
  if ((input.phases === 1 && input.voltageKind !== "LN") || (input.phases === 3 && input.voltageKind !== "LL")) {
    problems.push("ฐานแรงดันไม่ตรงกับจำนวนเฟส")
  }
  const xPerKm = input.reactanceOhmPerKm ?? 0
  if (input.reactanceOhmPerKm != null && input.reactanceOhmPerKm < 0) problems.push("รีแอกแตนซ์ติดลบไม่ได้")

  let resistance: number | null = null
  let mvPerAm: number | null = null
  let resistanceNote = ""
  if (input.sizeMm2 != null && input.sizeMm2 > 0 && input.conductorTempC != null && Number.isFinite(input.conductorTempC)) {
    if (input.useTabulatedResistance && dataset?.id === EIT2564_ID) {
      const looked = eitTable(input, input.sizeMm2)
      if (!looked.ok) {
        problems.push(looked.problem)
      } else {
        mvPerAm = looked.mv
        resistanceNote = `ใช้ ${fmt(looked.mv, 2)} mV/A/m จากตารางที่ ${looked.table} (หน้า ${looked.page}) คอลัมน์ ${looked.column} · ค่าสูงสุดช่วง PF 0.85 lagging ถึง 1 จึงไม่ใช้ PF และรีแอกแตนซ์ที่กรอก`
      }
    } else if (input.useTabulatedResistance) {
      const row = dataset ? findResistance(dataset, input.material, input.sizeMm2) : null
      if (!row) {
        problems.push(`ไม่มีค่าความต้านทานในตารางสำหรับ ${MATERIALS[input.material].name} ${input.sizeMm2} mm²`)
      } else {
        resistance = resistancePerMeterFromTable(row.r20OhmPerKm, input.material, input.conductorTempC)
        resistanceNote = `ใช้ความต้านทานสูงสุดจากตาราง ${row.tableId} แล้วปรับตามอุณหภูมิ`
      }
    } else {
      resistance = resistancePerMeterFromResistivity(input.material, input.sizeMm2, input.conductorTempC)
      resistanceNote = `คำนวณจากความต้านทานจำเพาะของ${MATERIALS[input.material].name} ไม่ใช่ค่าสูงสุดตาม IEC 60228`
    }
  } else if (input.sizeMm2 == null || !(input.sizeMm2 > 0)) {
    problems.push("ยังไม่ได้ระบุขนาดสาย")
  }

  const limit = input.limitPct
  if (limit != null && !(limit > 0)) problems.push("เกณฑ์แรงดันตกต้องมากกว่า 0")

  let sectionDropV: number | null = null
  let sectionDropPct: number | null = null
  if (problems.length === 0 && mvPerAm != null && input.currentA != null && input.lengthM != null && input.sendVoltageV != null) {
    sectionDropV = (mvPerAm * input.currentA * input.lengthM) / 1000
    sectionDropPct = (sectionDropV / input.sendVoltageV) * 100
  } else if (problems.length === 0 && resistance != null && input.currentA != null && input.lengthM != null && input.powerFactor != null && input.sendVoltageV != null) {
    sectionDropV = voltageDropVolts({
      phases: input.phases,
      currentA: input.currentA,
      lengthM: input.lengthM,
      resistanceOhmPerM: resistance,
      reactanceOhmPerM: xPerKm / 1000,
      powerFactor: input.powerFactor,
    })
    sectionDropPct = (sectionDropV / input.sendVoltageV) * 100
  }

  const upstream = input.upstreamDropV ?? 0
  if (input.upstreamDropV != null && input.upstreamDropV < 0) problems.push("แรงดันตกช่วงต้นทางติดลบไม่ได้")
  const cumulativeDropV = sectionDropV == null ? null : sectionDropV + Math.max(0, upstream)
  const cumulativeDropPct =
    cumulativeDropV == null || input.sendVoltageV == null ? null : (cumulativeDropV / input.sendVoltageV) * 100
  const receivingVoltageV =
    cumulativeDropV == null || input.sendVoltageV == null ? null : input.sendVoltageV - cumulativeDropV

  const xNote =
    input.reactanceOhmPerKm == null
      ? "ไม่ได้ใส่รีแอกแตนซ์ จึงคิดเฉพาะส่วนความต้านทาน"
      : input.reactanceIsAssumption
        ? `ใช้รีแอกแตนซ์สมมติฐาน ${fmt(input.reactanceOhmPerKm, 3)} Ω/km`
        : `ใช้รีแอกแตนซ์ที่กรอก ${fmt(input.reactanceOhmPerKm, 3)} Ω/km`

  if (problems.length > 0) {
    checks.push({
      id: "voltage-drop",
      title: "แรงดันตกช่วงที่กำลังตรวจ",
      status: problems.some((item) => item.startsWith("ไม่มีค่า")) ? "missing-data" : "missing-data",
      summary: problems[0] ?? "ข้อมูลไม่ครบ",
      formula: voltageDropFormula(input.phases),
      substitution: problems.join(" · "),
      reason: "ยังสรุปแรงดันตกไม่ได้เพราะข้อมูลไม่ครบหรือไม่มีตารางที่ใช้",
      basis: problems.some((item) => item.startsWith("ไม่มีค่า")) ? "dataset-table" : "user-input",
      reference: null,
    })
  } else if (sectionDropV != null && sectionDropPct != null && mvPerAm != null && input.currentA != null && input.lengthM != null) {
    const within = limit == null ? null : sectionDropPct <= limit + 1e-9
    const status: CheckStatus = within == null ? "unchecked" : within ? "pass" : "fail"
    checks.push({
      id: "voltage-drop",
      title: "แรงดันตกช่วงที่กำลังตรวจ",
      status,
      summary:
        limit == null
          ? `${fmt(sectionDropV, 2)} V (${fmt(sectionDropPct, 2)} % ของ${voltageBasis(input.phases)}) ยังไม่ได้กำหนดเกณฑ์`
          : `${fmt(sectionDropV, 2)} V คิดเป็น ${fmt(sectionDropPct, 2)} % เทียบเกณฑ์ ${fmt(limit, 2)} %`,
      formula: "ΔV = (mV/A/m) × I × L / 1000 (ภาคผนวก ฐ วสท. 2564)",
      substitution: `${fmt(mvPerAm, 2)} × ${fmt(input.currentA, 2)} A × ${fmt(input.lengthM, 2)} m / 1000 = ${fmt(sectionDropV, 2)} V. ${resistanceNote}`,
      reason:
        within == null
          ? "แสดงผลแรงดันตกแล้ว แต่ยังไม่มีเกณฑ์ให้ตัดสิน"
          : within
            ? "แรงดันตกของช่วงนี้อยู่ในเกณฑ์ที่กำหนด"
            : "แรงดันตกของช่วงนี้เกินเกณฑ์ที่กำหนด",
      basis: "dataset-table",
      reference: null,
    })
  } else if (sectionDropV != null && sectionDropPct != null && resistance != null && input.currentA != null && input.lengthM != null && input.powerFactor != null && input.conductorTempC != null) {
    const within = limit == null ? null : sectionDropPct <= limit + 1e-9
    const status: CheckStatus = within == null ? "unchecked" : within ? "pass" : "fail"
    checks.push({
      id: "voltage-drop",
      title: "แรงดันตกช่วงที่กำลังตรวจ",
      status,
      summary:
        limit == null
          ? `${fmt(sectionDropV, 2)} V (${fmt(sectionDropPct, 2)} % ของ${voltageBasis(input.phases)}) ยังไม่ได้กำหนดเกณฑ์`
          : `${fmt(sectionDropV, 2)} V คิดเป็น ${fmt(sectionDropPct, 2)} % เทียบเกณฑ์ ${fmt(limit, 2)} %`,
      formula: `${voltageDropFormula(input.phases)} · R(θ) = R20 × [1 + α20 × (θ − 20)]`,
      substitution: `R = ${fmt(resistance, 6)} Ω/m ที่ ${fmt(input.conductorTempC, 1)} °C, I = ${fmt(input.currentA, 2)} A, L = ${fmt(input.lengthM, 2)} m, PF = ${fmt(input.powerFactor, 2)}, ΔV = ${fmt(sectionDropV, 2)} V. ${xNote}. ${resistanceNote}`,
      reason:
        within == null
          ? "แสดงผลแรงดันตกแล้ว แต่ยังไม่มีเกณฑ์ให้ตัดสิน"
          : within
            ? "แรงดันตกของช่วงนี้อยู่ในเกณฑ์ที่กำหนด"
            : "แรงดันตกของช่วงนี้เกินเกณฑ์ที่กำหนด",
      basis: input.useTabulatedResistance ? "dataset-table" : "physics",
      reference: null,
    })
  }

  checks.push({
    id: "cumulative-drop",
    title: "แรงดันตกสะสมถึงปลายทาง",
    status: cumulativeDropV == null ? "missing-data" : "pass",
    summary:
      cumulativeDropV == null
        ? "ยังสรุปค่าสะสมไม่ได้"
        : input.upstreamDropV == null
          ? `${fmt(cumulativeDropV, 2)} V (${fmt(cumulativeDropPct, 2)} %) ไม่มีแรงดันตกช่วงต้นทางเพิ่มเติม จึงเท่ากับช่วงที่กำลังตรวจ`
          : `${fmt(cumulativeDropV, 2)} V (${fmt(cumulativeDropPct, 2)} %) = ช่วงนี้ ${fmt(sectionDropV, 2)} V + ต้นทาง ${fmt(input.upstreamDropV, 2)} V`,
    formula: "ΔV สะสม = ΔV ช่วงที่ตรวจ + ΔV ต้นทาง",
    substitution: `แรงดันปลายทาง = ${fmt(input.sendVoltageV, 1)} − ${fmt(cumulativeDropV, 2)} = ${fmt(receivingVoltageV, 2)} V (${voltageBasis(input.phases)})`,
    reason: "ค่าสะสมแยกจากเกณฑ์ของช่วงที่กำลังตรวจ",
    basis: "physics",
    reference: null,
  })

  const ampacityStatus = input.ampacityStatus
  checks.push({
    id: "ampacity-link",
    title: "สถานะพิกัดกระแสของขนาดนี้",
    status: ampacityStatus ?? "unchecked",
    summary:
      ampacityStatus === "pass"
        ? `ผ่านพิกัดกระแสแล้ว Iz = ${fmt(input.izA, 2)} A`
        : ampacityStatus === "fail"
          ? `ไม่ผ่านพิกัดกระแส Iz = ${fmt(input.izA, 2)} A เทียบ Ib = ${fmt(input.ibA, 2)} A`
          : ampacityStatus === "missing-data"
            ? "ยังตรวจพิกัดกระแสไม่ได้ เพราะไม่มีตาราง"
            : "ยังไม่ได้ตรวจพิกัดกระแส",
    formula: "Iz = It × ตัวคูณในชุดข้อมูล",
    substitution: `Ib = ${fmt(input.ibA, 2)} A, Iz = ${fmt(input.izA, 2)} A`,
    reason: "เครื่องมือแรงดันตกไม่แทนการตรวจพิกัดกระแส",
    basis: ampacityStatus === "pass" || ampacityStatus === "fail" ? "dataset-table" : "none",
    reference: null,
  })

  const minimum = minimumSizeForLimit(input, dataset)
  checks.push({
    id: "minimum-size",
    title: "ขนาดสายขั้นต่ำที่ผ่านเกณฑ์แรงดันตก",
    status: minimum.status,
    summary: minimum.summary,
    formula: voltageDropFormula(input.phases),
    substitution: minimum.substitution,
    reason: minimum.reason,
    basis: "physics",
    reference: null,
  })

  return {
    datasetId: dataset?.id ?? null,
    sampleData: Boolean(sampleData),
    resistanceOhmPerM: resistance,
    resistanceNote,
    sectionDropV,
    sectionDropPct,
    cumulativeDropV,
    cumulativeDropPct,
    receivingVoltageV,
    minimumSizeMm2: minimum.sizeMm2,
    minimumSizeAmpacity: minimum.ampacity,
    checks,
    overall: combineStatus(checks.filter((item) => item.id !== "cumulative-drop")),
  }
}

function minimumSizeForLimit(
  input: VoltageDropInput,
  dataset: Dataset | null,
): { sizeMm2: number | null; status: CheckStatus; summary: string; substitution: string; reason: string; ampacity: CheckStatus } {
  if (input.limitPct == null) {
    return {
      sizeMm2: null,
      status: "unchecked",
      summary: "ไม่ได้กำหนดเกณฑ์ จึงไม่หาขนาดขั้นต่ำ",
      substitution: "",
      reason: "ไม่มีเกณฑ์แรงดันตก",
      ampacity: "unchecked",
    }
  }
  if (!dataset || input.currentA == null || input.lengthM == null || input.powerFactor == null || input.conductorTempC == null || input.sendVoltageV == null) {
    return {
      sizeMm2: null,
      status: "missing-data",
      summary: "ข้อมูลไม่ครบสำหรับไล่ขนาดสาย",
      substitution: "",
      reason: "ยังสรุปขนาดขั้นต่ำไม่ได้",
      ampacity: "unchecked",
    }
  }
  const sizes = [...dataset.sizeSeriesMm2].sort((a, b) => a - b)
  for (const size of sizes) {
    const trial: VoltageDropInput = { ...input, sizeMm2: size, limitPct: input.limitPct, upstreamDropV: 0 }
    const drop = dropOnly(trial, dataset)
    if (drop == null) continue
    const pct = (drop / input.sendVoltageV) * 100
    if (pct <= input.limitPct + 1e-9) {
      return {
        sizeMm2: size,
        status: "pass",
        summary: `${fmt(size, size < 10 ? 1 : 0)} mm² ให้แรงดันตก ${fmt(pct, 2)} % ซึ่งไม่เกินเกณฑ์ ${fmt(input.limitPct, 2)} %`,
        substitution: `ตรวจทีละขนาดในชุด ${sizes.join(", ")} mm²`,
        reason: "ขนาดนี้เป็นขนาดเล็กสุดในชุดที่แรงดันตกของช่วงไม่เกินเกณฑ์ ยังไม่ได้รับรองพิกัดกระแสจากผลนี้เพียงอย่างเดียว",
        ampacity: "unchecked",
      }
    }
  }
  return {
    sizeMm2: null,
    status: "fail",
    summary: "ไม่มีขนาดในชุดข้อมูลที่แรงดันตกอยู่ในเกณฑ์",
    substitution: "",
    reason: "ต้องลดกระแส ย่นระยะ หรือใช้ชุดขนาดที่ใหญ่กว่า",
    ampacity: "unchecked",
  }
}

export function dropOnly(input: VoltageDropInput, dataset: Dataset | null): number | null {
  if (input.sizeMm2 == null || input.currentA == null || input.lengthM == null || input.powerFactor == null || input.conductorTempC == null) return null
  if (!(input.sizeMm2 > 0) || !(input.currentA > 0) || !(input.lengthM > 0)) return null
  let resistance: number | null = null
  if (input.useTabulatedResistance && dataset?.id === EIT2564_ID) {
    const looked = eitTable(input, input.sizeMm2)
    return looked.ok ? (looked.mv * input.currentA * input.lengthM) / 1000 : null
  }
  if (input.useTabulatedResistance) {
    const row = dataset ? findResistance(dataset, input.material, input.sizeMm2) : null
    if (!row) return null
    resistance = resistancePerMeterFromTable(row.r20OhmPerKm, input.material, input.conductorTempC)
  } else {
    resistance = resistancePerMeterFromResistivity(input.material, input.sizeMm2, input.conductorTempC)
  }
  return voltageDropVolts({
    phases: input.phases,
    currentA: input.currentA,
    lengthM: input.lengthM,
    resistanceOhmPerM: resistance,
    reactanceOhmPerM: (input.reactanceOhmPerKm ?? 0) / 1000,
    powerFactor: input.powerFactor,
  })
}

export function voltageInputFromCable(
  cable: CableSizingInput,
  sizeMm2: number | null,
  currentA: number | null,
  ampacityStatus: CheckStatus | null,
  izA: number | null,
  upstreamDropV: number | null,
): VoltageDropInput {
  return {
    phases: cable.phases,
    material: "Cu",
    sizeMm2,
    lengthM: cable.lengthM,
    currentA,
    powerFactor: cable.vdPowerFactor,
    conductorTempC: cable.conductorTempC,
    reactanceOhmPerKm: cable.reactanceOhmPerKm,
    reactanceIsAssumption: cable.reactanceIsAssumption,
    sendVoltageV: cable.voltageV,
    voltageKind: cable.voltageKind,
    limitPct: cable.checkVoltageDrop ? cable.vdLimitPct : null,
    upstreamDropV,
    useTabulatedResistance: cable.useTabulatedResistance,
    insulation: cable.insulation,
    cores: cable.cores,
    methodId: cable.methodId,
    trayArrangement: cable.trayArrangement ?? null,
    ampacityStatus,
    ibA: currentA,
    izA,
  }
}

function eitTable(input: VoltageDropInput, sizeMm2: number) {
  if (input.material !== "Cu") return { ok: false as const, problem: "ตาราง ฐ ของ วสท. 2564 ใช้กับสายตัวนำทองแดงตามตารางพิกัดบทที่ 5 ไม่มีค่าอะลูมิเนียม" }
  return vdLookup2564(
    {
      phases: input.phases,
      insulation: input.insulation ?? "PVC",
      cores: input.cores ?? "single",
      methodId: input.methodId ?? "g2",
      trayArrangement: input.trayArrangement ?? null,
    },
    sizeMm2,
  )
}
