import { combineStatus, fmt } from "./format.ts"
import { refOf, smallestUpTo } from "./lookup.ts"
import {
  adiabaticK,
  defaultAdiabaticTemps,
  MATERIALS,
  resistancePerMeterFromResistivity,
  singleRodResistanceOhm,
  voltageBasis,
} from "./physics.ts"
import type { Check, Dataset, GroundingInput, GroundingResult } from "./types.ts"

export function sizeGrounding(input: GroundingInput, dataset: Dataset): GroundingResult {
  const checks: Check[] = []
  const equipmentRows = dataset.groundingConductors.filter((row) => row.role === "equipment")
  const electrodeRows = dataset.groundingConductors.filter((row) => row.role === "electrode")

  let equipmentMm2: number | null = null
  if (input.deviceInA == null || !(input.deviceInA > 0)) {
    checks.push(missing("egc", "สายดินบริภัณฑ์", "ยังไม่มีพิกัดอุปกรณ์ป้องกัน", "เลือกขนาดจากพิกัดอุปกรณ์", "dataset-table"))
  } else {
    const row = smallestUpTo(equipmentRows, input.deviceInA)
    if (!row) {
      checks.push(missing("egc", "สายดินบริภัณฑ์", `ไม่มีแถวสายดินสำหรับอุปกรณ์ ${fmt(input.deviceInA, 0)} A`, "เลือกแถวที่เพดานไม่ต่ำกว่าพิกัดอุปกรณ์", "dataset-table"))
    } else {
      equipmentMm2 = row.cuMm2
      let required = row.cuMm2
      let upsizeNote = ""
      if (input.upsizeWithPhase) {
        const phaseTotal = input.phaseSizeMm2 != null ? input.phaseSizeMm2 * Math.max(1, input.parallelPerPhase) : null
        if (input.phaseMinimumMm2 == null || !(input.phaseMinimumMm2 > 0) || phaseTotal == null) {
          checks.push(missing("egc-upsize", "การขยายสายดินตามสายเฟส", "เปิดกฎขยายตามสัดส่วนแล้ว แต่ยังไม่มีขนาดเฟสหรือขนาดขั้นต่ำ", "สัดส่วน = พื้นที่เฟสรวม / ขนาดขั้นต่ำ", "user-input"))
        } else {
          const ratio = phaseTotal / input.phaseMinimumMm2
          required = row.cuMm2 * Math.max(1, ratio)
          upsizeNote = ` ขยายตามสัดส่วน ${fmt(ratio, 2)} ได้ ${fmt(required, 2)} mm²`
          checks.push({
            id: "egc-upsize",
            title: "การขยายสายดินตามสายเฟส",
            status: "pass",
            summary: `กฎที่ผู้ใช้เปิดไว้: ${fmt(row.cuMm2, 2)} × ${fmt(Math.max(1, ratio), 2)} = ${fmt(required, 2)} mm²`,
            formula: "พื้นที่สายดินที่ปรับ = พื้นที่จากตาราง × สัดส่วนที่สายเฟสใหญ่กว่าขั้นต่ำ",
            substitution: `เฟสรวม ${fmt(phaseTotal, 2)} mm² / ขั้นต่ำ ${fmt(input.phaseMinimumMm2, 2)} mm²`,
            reason: "เป็นกฎที่ผู้ใช้เปิดเอง ไม่ได้อ้างเลขข้อจากมาตรฐาน",
            basis: "user-input",
            reference: null,
          })
        }
      }
      checks.push({
        id: "egc",
        title: "สายดินบริภัณฑ์",
        status: "pass",
        summary: `อย่างน้อย ${fmt(required, 2)} mm² ทองแดง จากอุปกรณ์ ${fmt(input.deviceInA, 0)} A${upsizeNote}`,
        formula: "เลือกแถวที่เพดานพิกัดอุปกรณ์ไม่ต่ำกว่า In",
        substitution: `In = ${fmt(input.deviceInA, 0)} A → แถวไม่เกิน ${fmt(row.upTo, 0)} A ให้สาย ${fmt(row.cuMm2, 2)} mm²`,
        reason: "อ่านจากตารางสายดินในชุดข้อมูล ไม่ได้คำนวณเองจากความจำ",
        basis: "dataset-table",
        reference: refOf(dataset, row.tableId, row.id, "สายดินบริภัณฑ์", "grounding"),
      })
      equipmentMm2 = required
    }
  }

  let electrodeMm2: number | null = null
  const parallel = input.parallelPerPhase > 0 ? input.parallelPerPhase : 0
  const phaseEach = input.phaseSizeMm2
  if (parallel <= 0 || phaseEach == null || !(phaseEach > 0)) {
    checks.push(missing("gec", "สายต่อหลักดิน", "ยังไม่มีขนาดตัวนำเฟสหรือจำนวนสายขนาน", "ใช้พื้นที่เฟสรวม = จำนวนขนาน × พื้นที่ต่อเส้น", "dataset-table"))
  } else {
    const total = parallel * phaseEach
    const row = smallestUpTo(electrodeRows, total)
    if (!row) {
      checks.push(missing("gec", "สายต่อหลักดิน", `ไม่มีแถวสำหรับตัวนำเฟสรวม ${fmt(total, 1)} mm²`, "เลือกแถวที่เพดานไม่ต่ำกว่าพื้นที่เฟส", "dataset-table"))
    } else {
      electrodeMm2 = row.cuMm2
      checks.push({
        id: "gec",
        title: "สายต่อหลักดิน",
        status: "pass",
        summary: `อย่างน้อย ${fmt(row.cuMm2, 2)} mm² ทองแดง จากเฟสรวม ${fmt(total, 1)} mm²`,
        formula: "พื้นที่เฟสรวม = จำนวนสายขนานต่อเฟส × พื้นที่ต่อเส้น",
        substitution: `${fmt(parallel, 0)} × ${fmt(phaseEach, 1)} = ${fmt(total, 1)} mm² → แถวไม่เกิน ${fmt(row.upTo, 0)} mm²`,
        reason: "รองรับสายขนานโดยรวมพื้นที่ก่อนเปิดตาราง",
        basis: "dataset-table",
        reference: refOf(dataset, row.tableId, row.id, "สายต่อหลักดิน", "grounding"),
      })
    }
  }

  const temps = defaultAdiabaticTemps(input.insulation)
  const thetaI = input.thetaInitialC ?? temps.initialC
  const thetaF = input.thetaFinalC ?? temps.finalC
  const tempNote = input.thetaInitialC == null || input.thetaFinalC == null ? temps.note : "ใช้อุณหภูมิที่ผู้ใช้กำหนด"
  let kValue: number | null = null
  let adiabaticMm2: number | null = null
  const referenceK = dataset.editionCode === "eit-2556" && input.kOverride == null ? (input.insulation === "PVC" ? 115 : 143) : null
  if (input.kOverride != null && input.kOverride > 0) {
    kValue = input.kOverride
  } else if (referenceK != null) {
    kValue = referenceK
  } else if (thetaF > thetaI) {
    kValue = adiabaticK(input.material, thetaI, thetaF)
  }
  if (input.faultCurrentA == null || input.faultTimeS == null) {
    checks.push({
      id: "adiabatic",
      title: "ความทนกระแสผิดพร่องแบบ adiabatic",
      status: "unchecked",
      statusLabel: "ยังไม่ได้ตรวจ",
      summary: "ยังไม่ได้ตรวจ เพราะยังไม่มีกระแสผิดพร่องหรือเวลาตัดวงจร",
      formula: "S = I × √t / k",
      substitution: kValue ? `k = ${fmt(kValue, 2)} A·√s/mm² (${tempNote})` : "",
      reason: "รายการนี้ไม่ถูกนับว่าผ่าน",
      basis: "physics",
      reference: null,
    })
  } else if (!(input.faultCurrentA > 0) || !(input.faultTimeS > 0) || kValue == null || !(kValue > 0) || !(thetaF > thetaI)) {
    checks.push(missing("adiabatic", "ความทนกระแสผิดพร่องแบบ adiabatic", "กระแส เวลา หรือค่า k ไม่ถูกต้อง", "S = I × √t / k", "physics"))
  } else {
    adiabaticMm2 = (input.faultCurrentA * Math.sqrt(input.faultTimeS)) / kValue
    const compared = equipmentMm2
    const pass = compared != null && compared + 1e-9 >= adiabaticMm2
    checks.push({
      id: "adiabatic",
      title: "ความทนกระแสผิดพร่องแบบ adiabatic",
      status: compared == null ? "missing-data" : pass ? "pass" : "fail",
      summary: `ต้องมีพื้นที่อย่างน้อย ${fmt(adiabaticMm2, 2)} mm²`,
      formula: "S = I × √t / k",
      substitution: `S = ${fmt(input.faultCurrentA, 1)} × √${fmt(input.faultTimeS, 3)} / ${fmt(kValue, 2)} = ${fmt(adiabaticMm2, 2)} mm². ${input.kOverride ? "ใช้ค่า k ที่ผู้ใช้กำหนด" : `k คำนวณจากแบบจำลองของ${MATERIALS[input.material].name}. ${tempNote}`}`,
      reason:
        compared == null
          ? "คำนวณพื้นที่ที่ต้องใช้ได้ แต่ยังไม่มีขนาดสายดินจากตารางให้เทียบ"
          : pass
            ? "ขนาดสายดินจากตารางไม่ต่ำกว่าผล adiabatic"
            : "ขนาดสายดินจากตารางเล็กกว่าผล adiabatic",
      basis: input.kOverride ? "user-input" : "physics",
      reference: null,
    })
  }

  if (input.lengthM == null || !(input.lengthM > 0) || input.phaseSizeMm2 == null || equipmentMm2 == null || input.systemVoltageV == null) {
    checks.push({
      id: "loop",
      title: "ความยาววงจรและกรณีมอเตอร์",
      status: "unchecked",
      summary: input.lengthM == null ? "ไม่ได้ระบุความยาว จึงยังไม่ประเมินอิมพีแดนซ์ลูป" : "ข้อมูลตัวนำหรือแรงดันไม่ครบสำหรับการประมาณลูป",
      formula: "Rloop ≈ 2 × L × (Rเฟส + Rสายดิน), Iโดยประมาณ = Vเฟส / Rloop",
      substitution: input.isMotorCircuit ? "วงจรนี้เป็นวงจรมอเตอร์ แต่ยังไม่มีข้อมูลครบ" : "",
      reason: "ยังสรุปการตัดวงจรไม่ได้ และไม่ได้ถือว่าไม่ผ่าน",
      basis: "model-estimate",
      reference: null,
    })
  } else {
    const rPhase = resistancePerMeterFromResistivity("Cu", input.phaseSizeMm2, temps.initialC)
    const rGround = resistancePerMeterFromResistivity(input.material, equipmentMm2, temps.initialC)
    const loop = 2 * input.lengthM * (rPhase + rGround)
    const phaseVoltage = input.phases === 3 ? input.systemVoltageV / Math.sqrt(3) : input.systemVoltageV
    const estimate = phaseVoltage / loop
    checks.push({
      id: "loop",
      title: "ความยาววงจรและกรณีมอเตอร์",
      status: "missing-data",
      summary: `ประมาณกระแสลูป ${fmt(estimate, 0)} A จากความยาว ${fmt(input.lengthM, 1)} m แต่ยังสรุปการตัดวงจรไม่ได้`,
      formula: "Rloop ≈ 2 × L × (Rเฟส + Rสายดิน) โดยไม่รวมอิมพีแดนซ์แหล่งจ่าย",
      substitution: `Rloop ≈ ${fmt(loop, 4)} Ω, Vเฟส ≈ ${fmt(phaseVoltage, 1)} V (${voltageBasis(input.phases)} แปลงเป็นเฟสเมื่อเป็น 3 เฟส). ${input.isMotorCircuit ? "ความยาวของวงจรมอเตอร์ถูกใช้ในค่าประมาณนี้." : "ไม่ได้ระบุว่าเป็นวงจรมอเตอร์."}`,
      reason: "ขาดอิมพีแดนซ์แหล่งจ่าย จึงยังไม่ตัดสินว่าอุปกรณ์ตัดวงจรได้ ค่านี้เป็นแบบจำลองเท่านั้น",
      basis: "model-estimate",
      reference: null,
    })
  }

  let rodOhm: number | null = null
  if (input.soilResistivityOhmM == null && input.rodLengthM == null && input.rodDiameterM == null) {
    checks.push({
      id: "rod",
      title: "ความต้านทานหลักดินเดี่ยว",
      status: "unchecked",
      summary: "ไม่ได้กรอกข้อมูลหลักดิน",
      formula: "R = ρ / (2πL) × (ln(8L/d) − 1)",
      substitution: "",
      reason: "ยังไม่ได้ประมาณหลักดิน",
      basis: "model-estimate",
      reference: null,
    })
  } else if (
    input.soilResistivityOhmM == null ||
    input.rodLengthM == null ||
    input.rodDiameterM == null ||
    !(input.soilResistivityOhmM > 0) ||
    !(input.rodLengthM > 0) ||
    !(input.rodDiameterM > 0) ||
    input.rodDiameterM >= input.rodLengthM
  ) {
    checks.push(missing("rod", "ความต้านทานหลักดินเดี่ยว", "ความต้านทานจำเพาะดิน ความยาว หรือเส้นผ่านศูนย์กลางไม่ครบ", "R = ρ / (2πL) × (ln(8L/d) − 1)", "model-estimate"))
  } else {
    rodOhm = singleRodResistanceOhm(input.soilResistivityOhmM, input.rodLengthM, input.rodDiameterM)
    const limited = input.maxRodOhm != null
    const pass = limited && rodOhm <= (input.maxRodOhm ?? 0) + 1e-9
    checks.push({
      id: "rod",
      title: "ความต้านทานหลักดินเดี่ยว",
      status: !limited ? "not-applicable" : pass ? "pass" : "fail",
      statusLabel: !limited ? "ค่าประมาณ" : undefined,
      summary: `ประมาณ ${fmt(rodOhm, 2)} Ω จากแบบจำลองหลักดินเดี่ยว`,
      formula: "R = ρ / (2πL) × (ln(8L/d) − 1)",
      substitution: `ρ = ${fmt(input.soilResistivityOhmM, 1)} Ω·m, L = ${fmt(input.rodLengthM, 2)} m, d = ${fmt(input.rodDiameterM, 3)} m`,
      reason: !limited
        ? "เป็นค่าประมาณจากแบบจำลอง ไม่ใช่ค่าวัด และไม่ได้เทียบเกณฑ์เพราะไม่ได้กำหนดค่าสูงสุด"
        : pass
          ? "ค่าประมาณไม่เกินเพดานที่ผู้ใช้กำหนด"
          : "ค่าประมาณสูงกว่าเพดานที่ผู้ใช้กำหนด",
      basis: "model-estimate",
      reference: null,
    })
  }

  return {
    datasetId: dataset.id,
    sampleData: dataset.kind === "sample",
    equipmentMm2,
    electrodeMm2,
    adiabaticMm2,
    kValue,
    rodOhm,
    checks,
    overall: combineStatus(checks.filter((item) => item.id !== "loop")),
  }
}

function missing(id: string, title: string, summary: string, formula: string, basis: Check["basis"]): Check {
  return {
    id,
    title,
    status: "missing-data",
    summary,
    formula,
    substitution: summary,
    reason: "ยังสรุปข้อนี้ไม่ได้เพราะข้อมูลไม่ครบ",
    basis,
    reference: null,
  }
}
