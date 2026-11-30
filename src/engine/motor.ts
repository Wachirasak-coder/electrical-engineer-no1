import { sizeCable } from "./cable.ts"
import { combineStatus, fmt } from "./format.ts"
import { refOf, smallestUpTo } from "./lookup.ts"
import { designCurrentFromPower, HP_TO_W } from "./physics.ts"
import type {
  CableSizingInput,
  Check,
  Dataset,
  MotorBranch,
  MotorCircuitInput,
  MotorResult,
  MotorUnit,
} from "./types.ts"

export function sizeMotor(input: MotorCircuitInput, dataset: Dataset): MotorResult {
  const branches = input.motors.map((motor) => branchOf(motor, input, dataset))
  const usable = branches.filter((item) => item.flcA != null)
  let designCurrentA: number | null = null
  let designCurrentSource = ""
  const checks: Check[] = []

  if (input.mode === "single") {
    if (input.motors.length !== 1) {
      designCurrentSource = "โหมดมอเตอร์เดี่ยวใช้ได้หนึ่งเครื่อง ถ้ามีหลายเครื่องให้ใช้สายป้อนหลายมอเตอร์"
      checks.push(missing("design-current", "กระแสออกแบบ", designCurrentSource))
    } else if (usable.length !== 1 || input.conductorFactor == null || !(input.conductorFactor > 0)) {
      designCurrentSource = usable.length !== 1 ? "ยังไม่มีกระแสเต็มพิกัด" : "ยังไม่ได้กำหนดตัวคูณกระแสสายวงจรย่อย"
      checks.push(missing("design-current", "กระแสออกแบบสาย", designCurrentSource))
    } else {
      designCurrentA = usable[0].flcA! * input.conductorFactor
      designCurrentSource = `${fmt(input.conductorFactor, 2)} × ${fmt(usable[0].flcA, 2)} A (${usable[0].flcSourceLabel}) = ${fmt(designCurrentA, 2)} A`
      checks.push({
        id: "design-current",
        title: "กระแสออกแบบสายวงจรย่อย",
        status: "pass",
        summary: designCurrentSource,
        formula: "Iสาย = ตัวคูณที่ผู้ใช้เลือก × กระแสเต็มพิกัด",
        substitution: designCurrentSource,
        reason: "ตัวคูณเป็นเกณฑ์ที่ผู้ใช้กำหนด ไม่ได้ดึงจากตารางมาตรฐาน",
        basis: "user-input",
        reference: null,
      })
    }
  } else {
    if (input.feederFactor == null || !(input.feederFactor > 0)) {
      checks.push(missing("design-current", "กระแสออกแบบสายป้อน", "ยังไม่ได้กำหนดตัวคูณของมอเตอร์ตัวใหญ่สุด"))
    } else if (usable.length !== input.motors.length || usable.length === 0) {
      checks.push(missing("design-current", "กระแสออกแบบสายป้อน", "กระแสเต็มพิกัดของบางเครื่องยังสรุปไม่ได้"))
    } else {
      const largest = usable.reduce((best, item) => (item.flcA! > best.flcA! ? item : best))
      const others = usable.filter((item) => item !== largest).reduce((sum, item) => sum + (item.flcA ?? 0), 0)
      designCurrentA = input.feederFactor * largest.flcA! + others
      const parts = usable.map((item) => `${item.name} ${fmt(item.flcA, 2)} A (${item.flcSourceLabel})`)
      designCurrentSource = `${fmt(input.feederFactor, 2)} × ${largest.name} ${fmt(largest.flcA, 2)} A + มอเตอร์ที่เหลือ ${fmt(others, 2)} A = ${fmt(designCurrentA, 2)} A. ที่มา: ${parts.join("; ")}`
      checks.push({
        id: "design-current",
        title: "กระแสออกแบบสายป้อนหลายมอเตอร์",
        status: "pass",
        summary: designCurrentSource,
        formula: "Iสายป้อน = ตัวคูณ × กระแสเต็มพิกัดตัวใหญ่สุด + ผลรวมตัวที่เหลือ",
        substitution: designCurrentSource,
        reason: "ตัวคูณเป็นเกณฑ์ที่ผู้ใช้กำหนด และที่มาของแต่ละกระแสแสดงแยกกัน",
        basis: "user-input",
        reference: null,
      })
    }
  }

  let recommendedCableMm2: number | null = null
  if (designCurrentA != null) {
    const cable = sizeCable(cableInput(input, designCurrentA), dataset)
    recommendedCableMm2 = cable.recommendedSizeMm2
    const selection = cable.checks.find((item) => item.id === "selection")
    if (selection) {
      checks.push({ ...selection, id: "motor-cable", title: input.mode === "feeder" ? "ขนาดสายป้อน" : "ขนาดสายวงจรย่อย" })
    }
  }

  const flat = branches.flatMap((item) => item.checks)
  const starDelta = input.motors.some((motor) => motor.startMethod === "star-delta" && motor.phases === 3)
  return {
    datasetId: dataset.id,
    sampleData: dataset.kind === "sample",
    designCurrentA,
    designCurrentSource,
    recommendedCableMm2,
    branches,
    checks: [...checks, ...flat],
    overall: combineStatus([...checks, ...flat]),
    starDelta,
  }
}

function branchOf(motor: MotorUnit, input: MotorCircuitInput, dataset: Dataset): MotorBranch {
  const flc = resolveFlc(motor, input.voltageV)
  const checks: Check[] = [
    {
      id: `flc-${motor.id}`,
      title: `กระแสเต็มพิกัด ${motor.name}`,
      status: flc.amps == null ? "missing-data" : "pass",
      summary: flc.summary,
      formula: flc.formula,
      substitution: flc.substitution,
      reason: flc.reason,
      basis: flc.basis,
      reference: null,
    },
  ]
  const phaseCurrent = flc.amps != null && motor.phases === 3 ? flc.amps / Math.sqrt(3) : flc.amps
  let overloadA: number | null = null
  if (input.overloadPercent == null || !(input.overloadPercent > 0) || flc.amps == null) {
    checks.push(missing(`ol-${motor.id}`, `โอเวอร์โหลด ${motor.name}`, "ยังไม่มีเปอร์เซ็นต์โอเวอร์โหลดหรือกระแสเต็มพิกัด"))
  } else {
    const base = input.overloadLocation === "phase" && motor.startMethod === "star-delta" && motor.phases === 3 ? phaseCurrent! : flc.amps
    overloadA = (input.overloadPercent / 100) * base
    checks.push({
      id: `ol-${motor.id}`,
      title: `โอเวอร์โหลด ${motor.name}`,
      status: "pass",
      summary: `ตั้ง ${fmt(overloadA, 2)} A ที่ตำแหน่ง${input.overloadLocation === "phase" ? "ในเฟส" : "ในสาย"}`,
      formula: "ค่าตั้ง = เปอร์เซ็นต์ที่เลือก × กระแสอ้างอิง",
      substitution:
        motor.startMethod === "star-delta" && input.overloadLocation === "phase"
          ? `${fmt(input.overloadPercent, 1)}% × (FLC / √3) = ${fmt(input.overloadPercent, 1)}% × ${fmt(phaseCurrent, 2)} A`
          : `${fmt(input.overloadPercent, 1)}% × ${fmt(flc.amps, 2)} A`,
      reason: "เปอร์เซ็นต์เป็นเกณฑ์ที่ผู้ใช้เลือก ไม่ได้คัดลอกจากตารางมาตรฐาน",
      basis: "user-input",
      reference: null,
    })
  }

  let scMaxA: number | null = null
  let scDeviceA: number | null = null
  const protection = dataset.motorProtection.find(
    (row) =>
      row.motorType === motor.motorType &&
      row.startMethod === motor.startMethod &&
      row.device === input.device &&
      row.codeLetter === motor.codeLetter,
  ) ?? dataset.motorProtection.find(
    (row) =>
      row.motorType === motor.motorType &&
      row.startMethod === motor.startMethod &&
      row.device === input.device &&
      row.codeLetter === "any",
  )
  if (!protection || flc.amps == null) {
    checks.push(missing(`sc-${motor.id}`, `ป้องกันลัดวงจร ${motor.name}`, protection ? "ยังไม่มีกระแสเต็มพิกัด" : "ไม่มีแถวเปอร์เซ็นต์อุปกรณ์ป้องกันลัดวงจรสำหรับวิธีสตาร์ต ชนิดอุปกรณ์ และรหัสตัวอักษรนี้"))
  } else {
    const maxA = (protection.percentOfFlc / 100) * flc.amps
    scMaxA = maxA
    const family = input.device === "fuse" ? "fuse" : "MCCB"
    const ratings = dataset.breakerRatings.filter((row) => row.family === family).map((row) => row.inAmps)
    const allowed = ratings.filter((rating) => rating + 1e-9 >= flc.amps! && rating <= maxA + 1e-9)
    scDeviceA = allowed.length ? Math.max(...allowed) : null
    const rowRef = refOf(dataset, protection.tableId, protection.id, "เปอร์เซ็นต์ป้องกันลัดวงจรมอเตอร์", "motor-protection")
    checks.push({
      id: `sc-${motor.id}`,
      title: `ป้องกันลัดวงจร ${motor.name}`,
      status: scDeviceA == null ? "fail" : "pass",
      summary:
        scDeviceA == null
          ? `เพดาน ${fmt(scMaxA, 2)} A (${fmt(protection.percentOfFlc, 0)}% ของกระแสเต็มพิกัด) ไม่มีพิกัดมาตรฐานในช่วง`
          : `เลือก ${fmt(scDeviceA, 0)} A ซึ่งไม่เกิน ${fmt(scMaxA, 2)} A`,
      formula: "พิกัดอุปกรณ์ ≤ เปอร์เซ็นต์ในชุดข้อมูล × กระแสเต็มพิกัด และไม่ต่ำกว่ากระแสเต็มพิกัด",
      substitution: `${fmt(protection.percentOfFlc, 0)}% × ${fmt(flc.amps, 2)} A = ${fmt(scMaxA, 2)} A, รหัส ${motor.codeLetter}, วิธีสตาร์ต ${motor.startMethod}`,
      reason: scDeviceA == null ? "ไม่มีขนาดอุปกรณ์ในชุดข้อมูลที่อยู่ในช่วงที่ตารางอนุญาต" : "เลือกพิกัดใหญ่สุดในชุดข้อมูลที่ไม่เกินเพดานและไม่ต่ำกว่ากระแสเต็มพิกัด",
      basis: "dataset-table",
      reference: rowRef,
    })
  }

  const requiredMain = flc.amps
  const requiredStar = motor.startMethod === "star-delta" && motor.phases === 3 ? phaseCurrent : null
  const mainContactorA = requiredMain == null ? null : pickContactor(dataset.contactorRatingsA, requiredMain)
  const starContactorA = requiredStar == null ? null : pickContactor(dataset.contactorRatingsA, requiredStar)
  const deltaContactorA = starContactorA
  if (requiredMain == null) {
    checks.push(missing(`contactor-${motor.id}`, `คอนแทคเตอร์ ${motor.name}`, "ยังไม่มีกระแสเต็มพิกัด"))
  } else if (mainContactorA == null) {
    checks.push(missing(`contactor-${motor.id}`, `คอนแทคเตอร์ ${motor.name}`, "ชุดพิกัดคอนแทคเตอร์ไม่มีขนาดที่รับกระแสเต็มพิกัด"))
  } else {
    const selectedOk = input.contactorSelectedA == null || input.contactorSelectedA + 1e-9 >= requiredMain
    checks.push({
      id: `contactor-${motor.id}`,
      title: `คอนแทคเตอร์ ${motor.name}`,
      status: selectedOk ? "pass" : "fail",
      summary:
        motor.startMethod === "star-delta"
          ? `คอนแทคเตอร์หลักอย่างน้อย ${fmt(mainContactorA, 0)} A, คอนแทคเตอร์สตาร์และเดลตาอย่างน้อย ${fmt(starContactorA, 0)} A`
          : `คอนแทคเตอร์หลักอย่างน้อย ${fmt(mainContactorA, 0)} A`,
      formula: "พิกัดต่อเนื่องของคอนแทคเตอร์ไม่ต่ำกว่ากระแสของตำแหน่งนั้น",
      substitution:
        input.contactorSelectedA == null
          ? "ยังไม่ได้ล็อกพิกัดที่เลือก จึงแสดงขนาดขั้นต่ำจากชุดตัวอย่าง"
          : `พิกัดที่เลือก ${fmt(input.contactorSelectedA, 0)} A เทียบกับกระแสสาย ${fmt(requiredMain, 2)} A`,
      reason: selectedOk ? "แยกหน้าที่คอนแทคเตอร์ออกจากโอเวอร์โหลดและอุปกรณ์ลัดวงจร" : "พิกัดคอนแทคเตอร์ที่เลือกต่ำกว่ากระแสสาย",
      basis: "dataset-table",
      reference: null,
    })
  }

  const groundRow = scDeviceA == null ? null : smallestUpTo(dataset.groundingConductors.filter((row) => row.role === "equipment"), scDeviceA)
  checks.push({
    id: `ground-${motor.id}`,
    title: `สายดิน ${motor.name}`,
    status: groundRow ? "pass" : "missing-data",
    summary: groundRow ? `อย่างน้อย ${fmt(groundRow.cuMm2, 2)} mm² ตามพิกัดอุปกรณ์ลัดวงจร ${fmt(scDeviceA, 0)} A` : "ยังไม่มีพิกัดอุปกรณ์ลัดวงจรสำหรับเปิดตารางสายดิน",
    formula: "เปิดตารางสายดินบริภัณฑ์ด้วยพิกัดอุปกรณ์ป้องกันลัดวงจร",
    substitution: groundRow ? `แถวไม่เกิน ${fmt(groundRow.upTo, 0)} A` : "",
    reason: groundRow ? "ใช้ตารางชุดข้อมูล ไม่ปนกับผลโอเวอร์โหลด" : "ข้อมูลไม่ครบ",
    basis: "dataset-table",
    reference: groundRow ? refOf(dataset, groundRow.tableId, groundRow.id, "สายดินมอเตอร์", "grounding") : null,
  })

  return {
    motorId: motor.id,
    name: motor.name,
    flcA: flc.amps,
    flcSourceLabel: flc.sourceLabel,
    formula: flc.formula,
    substitution: flc.substitution,
    overloadA,
    phaseCurrentA: phaseCurrent,
    scMaxA,
    scDeviceA,
    mainContactorA,
    starContactorA,
    deltaContactorA,
    equipmentGroundMm2: groundRow?.cuMm2 ?? null,
    checks,
  }
}

function resolveFlc(motor: MotorUnit, circuitVoltage: number): {
  amps: number | null
  summary: string
  formula: string
  substitution: string
  reason: string
  basis: Check["basis"]
  sourceLabel: string
} {
  if (Math.abs(motor.voltageV - circuitVoltage) > 1) {
    return blank("แรงดันของมอเตอร์ไม่ตรงกับแรงดันวงจร", "ใช้แรงดันเดียวกันทั้งวงจร")
  }
  if (motor.flcSource === "nameplate") {
    if (motor.nameplateFlcA == null || !(motor.nameplateFlcA > 0)) return blank("ยังไม่ได้กรอกกระแสจากป้ายชื่อ", "Ib = กระแสป้ายชื่อ")
    return {
      amps: motor.nameplateFlcA,
      summary: `${fmt(motor.nameplateFlcA, 2)} A จากป้ายชื่อ`,
      formula: "ใช้กระแสเต็มพิกัดจากป้ายชื่อ",
      substitution: `ป้ายชื่อ = ${fmt(motor.nameplateFlcA, 2)} A`,
      reason: "ที่มาของกระแส: ป้ายชื่อ ไม่ได้ประมาณจากกำลัง",
      basis: "user-input",
      sourceLabel: "จากป้ายชื่อ",
    }
  }
  const powerKw = motor.powerKw != null && motor.powerKw > 0 ? motor.powerKw : motor.powerHp != null && motor.powerHp > 0 ? (motor.powerHp * HP_TO_W) / 1000 : null
  const solved = designCurrentFromPower({
    phases: motor.phases,
    voltageV: motor.voltageV,
    voltageKind: motor.phases === 1 ? "LN" : "LL",
    mode: "kw",
    powerKw,
    powerKva: null,
    powerFactor: motor.powerFactor,
  })
  if (motor.efficiency == null || !(motor.efficiency > 0) || motor.efficiency > 1) {
    return blank("ประสิทธิภาพต้องมากกว่า 0 และไม่เกิน 1", "I = P / (√3 × V × η × PF)")
  }
  if (!solved.ok || powerKw == null) return blank(solved.ok ? "ยังไม่ได้กรอกกำลัง" : solved.problem, "I = P / (แรงดัน × ประสิทธิภาพ × PF)")
  const amps = solved.amps / motor.efficiency
  const hpNote = motor.powerKw == null && motor.powerHp != null ? `แปลง ${fmt(motor.powerHp, 2)} HP × ${HP_TO_W} W/HP. ` : ""
  return {
    amps,
    summary: `${fmt(amps, 2)} A ประมาณจากกำลัง`,
    formula: motor.phases === 3 ? "I = P / (√3 × V_LL × η × PF)" : "I = P / (V_LN × η × PF)",
    substitution: `${hpNote}นำกระแสจากกำลังไฟฟ้าเอาต์พุตหารด้วยประสิทธิภาพ ${fmt(motor.efficiency, 3)} ได้ ${fmt(amps, 2)} A`,
    reason: "ที่มาของกระแส: ประมาณจากกำลัง ไม่ใช่ค่าป้ายชื่อ",
    basis: "physics",
    sourceLabel: "ประมาณจากกำลัง",
  }
}

function blank(summary: string, formula: string): {
  amps: null
  summary: string
  formula: string
  substitution: string
  reason: string
  basis: Check["basis"]
  sourceLabel: string
} {
  return { amps: null, summary, formula, substitution: summary, reason: "ยังสรุปกระแสเต็มพิกัดไม่ได้", basis: "user-input", sourceLabel: "ยังไม่ทราบที่มา" }
}

function cableInput(input: MotorCircuitInput, currentA: number): CableSizingInput {
  return {
    phases: input.phases,
    voltageV: input.voltageV,
    voltageKind: input.phases === 1 ? "LN" : "LL",
    loadMode: "current",
    currentA,
    powerKw: null,
    powerKva: null,
    powerFactor: null,
    insulation: input.insulation,
    cores: input.cores,
    loadedConductors: input.loadedConductors,
    methodId: input.methodId,
    variantId: input.variantId,
    ambientC: input.ambientC,
    circuitsInGroup: input.circuitsInGroup,
    thermalInsulation: false,
    checkAmpacity: true,
    checkVoltageDrop: input.checkVoltageDrop,
    lengthM: input.lengthM,
    vdPowerFactor: 0.85,
    vdLimitPct: input.vdLimitPct,
    conductorTempC: input.conductorTempC,
    reactanceOhmPerKm: input.reactanceOhmPerKm,
    reactanceIsAssumption: input.reactanceIsAssumption,
    useTabulatedResistance: input.useTabulatedResistance,
  }
}

function pickContactor(ratings: number[], minimum: number): number | null {
  return [...ratings].sort((a, b) => a - b).find((rating) => rating + 1e-9 >= minimum) ?? null
}

function missing(id: string, title: string, summary: string): Check {
  return {
    id,
    title,
    status: "missing-data",
    summary,
    formula: "",
    substitution: summary,
    reason: "ยังสรุปข้อนี้ไม่ได้",
    basis: "user-input",
    reference: null,
  }
}
