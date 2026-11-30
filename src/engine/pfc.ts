import { familyName, sizeBreaker } from "./breaker.ts"
import { sizeCable } from "./cable.ts"
import { combineStatus, fmt } from "./format.ts"
import type { CableSizingInput, Check, Dataset, PfcInput, PfcResult } from "./types.ts"

export function sizePowerFactor(input: PfcInput, dataset: Dataset): PfcResult {
  const checks: Check[] = []
  const assumptions: string[] = []
  const solved = solveRequired(input)
  if (!solved.ok) {
    checks.push({
      id: "kvar",
      title: "กำลังรีแอกทีฟที่ต้องชดเชย",
      status: "missing-data",
      summary: solved.problem,
      formula: "Qc = P × (tan φ1 − tan φ2) โดย φ = arccos(PF)",
      substitution: solved.problem,
      reason: "ยังสรุป kvar ไม่ได้",
      basis: "physics",
      reference: null,
    })
    return emptyResult(dataset, checks, assumptions)
  }

  checks.push({
    id: "kvar",
    title: "กำลังรีแอกทีฟที่ต้องชดเชย",
    status: "pass",
    summary: solved.required <= 0 ? "ตัวประกอบกำลังปัจจุบันดีกว่าหรือเท่ากับเป้าหมาย จึงยังไม่ต้องชดเชย" : `ต้องชดเชย ${fmt(solved.required, 2)} kvar`,
    formula: "Qc = P × (tan φ1 − tan φ2), φ = arccos(PF)",
    substitution: solved.substitution,
    reason: "สูตรกำลังรีแอกทีฟมาตรฐานจากกำลังจริงและมุมของตัวประกอบกำลัง",
    basis: "physics",
    reference: null,
  })

  let steps: number | null = null
  let installed: number | null = null
  let pfAfter: number | null = null
  let leading = false
  if (solved.required <= 0) {
    steps = 0
    installed = 0
    pfAfter = input.pfNow
    checks.push({
      id: "steps",
      title: "จำนวนสเต็ป",
      status: "not-applicable",
      summary: "ไม่ต้องติดตั้งสเต็ป",
      formula: "จำนวนสเต็ป = ปัดขึ้น(Qc / ขนาดต่อสเต็ป)",
      substitution: "",
      reason: "ไม่มี kvar ที่ต้องเพิ่ม",
      basis: "physics",
      reference: null,
    })
  } else if (input.stepKvar == null || !(input.stepKvar > 0)) {
    checks.push({
      id: "steps",
      title: "จำนวนสเต็ป",
      status: "missing-data",
      summary: "ยังไม่ได้กำหนดขนาดต่อสเต็ป จึงยังไม่บอกจำนวนสเต็ปและ kvar ที่ติดตั้งจริง",
      formula: "จำนวนสเต็ป = ปัดขึ้น(Qc / ขนาดต่อสเต็ป)",
      substitution: `Qc = ${fmt(solved.required, 2)} kvar`,
      reason: "ผลทางไฟฟ้าของ kvar ที่ต้องชดเชยยังใช้ได้",
      basis: "user-input",
      reference: null,
    })
  } else {
    steps = Math.ceil((solved.required - 1e-9) / input.stepKvar)
    installed = steps * input.stepKvar
    const tanAfter = solved.tanNow - installed / solved.powerKw
    leading = tanAfter < -1e-9
    pfAfter = Math.cos(Math.atan(tanAfter))
    const over = installed > solved.required + 0.05
    checks.push({
      id: "steps",
      title: "จำนวนสเต็ปและผลหลังติดตั้ง",
      status: leading || over ? "fail" : "pass",
      statusLabel: leading ? "ชดเชยเกิน (นำหน้า)" : over ? "ชดเชยเกิน" : undefined,
      summary: `${steps} สเต็ป × ${fmt(input.stepKvar, 2)} kvar = ${fmt(installed, 2)} kvar, PF หลังชดเชย ${fmt(pfAfter, 3)}`,
      formula: "tan φหลัง = tan φเดิม − Qติดตั้ง / P",
      substitution: `tan เดิม ${fmt(solved.tanNow, 4)} − ${fmt(installed, 2)} / ${fmt(solved.powerKw, 2)} = ${fmt(tanAfter, 4)}`,
      reason: leading
        ? "กำลังที่ติดตั้งดันมุมข้ามศูนย์ไปด้านนำหน้า"
        : over
          ? "ขนาดสเต็ปทำให้ kvar ที่ติดตั้งมากกว่าที่คำนวณ แต่ยังเป็นฝั่งตามหลัง"
          : "kvar ที่ติดตั้งตรงกับที่ต้องชดเชย",
      basis: "physics",
      reference: null,
    })
  }

  const detune = detuneCheck(input, installed)
  checks.push(detune.check)
  assumptions.push(...detune.assumptions)

  const current = capacitorCurrent(input, installed)
  checks.push(current.check)
  let cableMm2: number | null = null
  let switchA: number | null = null
  if (current.amps != null && current.amps > 0 && input.sizeCable) {
    const cable = sizeCable(pfcCableInput(input, current.amps), dataset)
    cableMm2 = cable.recommendedSizeMm2
    const selection = cable.checks.find((item) => item.id === "selection")
    if (selection) checks.push({ ...selection, id: "bank-cable", title: "สายของชุดคาปาซิเตอร์" })
    const device = sizeBreaker(
      {
        role: "branch",
        family: input.device === "fuse" ? "fuse" : current.amps > 63 ? "MCCB" : "MCB",
        selectedInA: null,
        iscKa: null,
        utility: null,
        meterRowId: null,
        loadA: null,
        ibA: current.amps,
        izA: cable.evaluated.find((row) => row.sizeMm2 === cable.recommendedSizeMm2)?.izAmps ?? null,
        cableSizeMm2: cable.recommendedSizeMm2,
        phases: input.phases,
        voltageV: input.voltageV ?? 0,
      },
      dataset,
    )
    switchA = device.inA
    const coordination = device.checks.find((item) => item.id === "coordination")
    if (coordination) {
      checks.push({
        ...coordination,
        id: "bank-switch",
        title: `สวิตช์ของชุดคาปาซิเตอร์ (${familyName(input.device === "fuse" ? "fuse" : current.amps > 63 ? "MCCB" : "MCB")})`,
      })
    }
  } else if (!input.sizeCable) {
    checks.push({
      id: "bank-cable",
      title: "สายและสวิตช์ของชุดคาปาซิเตอร์",
      status: "unchecked",
      summary: "ยังไม่ได้ขอให้เลือกสายและสวิตช์",
      formula: "กระแสออกแบบ = กระแสคาปาซิเตอร์ × ตัวคูณ",
      substitution: "",
      reason: "ปิดการเลือกอุปกรณ์ไว้",
      basis: "user-input",
      reference: null,
    })
  }

  const saving = monthlySaving(input, solved.ok ? solved.tanNow : null, installed, solved.ok ? solved.powerKw : null)
  checks.push(saving.check)
  assumptions.push(...saving.assumptions)

  return {
    datasetId: dataset.id,
    sampleData: dataset.kind === "sample",
    requiredKvar: solved.required,
    steps,
    installedKvar: installed,
    pfAfter,
    leading,
    capacitorVoltageMinV: detune.ucMin,
    nameplateKvar: detune.nameplate,
    designCurrentA: current.amps,
    cableMm2,
    switchA,
    monthlySavingBaht: saving.baht,
    assumptions,
    checks,
    overall: combineStatus(checks),
  }
}

function solveRequired(input: PfcInput): { ok: true; required: number; tanNow: number; powerKw: number; substitution: string } | { ok: false; problem: string } {
  if (input.powerKw == null || !(input.powerKw > 0)) return { ok: false, problem: "กำลังจริงต้องมากกว่า 0" }
  if (input.pfNow == null || !(input.pfNow > 0) || input.pfNow > 1) return { ok: false, problem: "ตัวประกอบกำลังปัจจุบันต้องมากกว่า 0 และไม่เกิน 1" }
  if (input.pfTarget == null || !(input.pfTarget > 0) || input.pfTarget > 1) return { ok: false, problem: "ตัวประกอบกำลังเป้าหมายต้องมากกว่า 0 และไม่เกิน 1" }
  const tanNow = Math.tan(Math.acos(input.pfNow))
  const tanTarget = Math.tan(Math.acos(input.pfTarget))
  const required = input.powerKw * (tanNow - tanTarget)
  return {
    ok: true,
    required: Math.max(0, required),
    tanNow,
    powerKw: input.powerKw,
    substitution: `Qc = ${fmt(input.powerKw, 2)} × (${fmt(tanNow, 4)} − ${fmt(tanTarget, 4)}) = ${fmt(required, 2)} kvar`,
  }
}

function detuneCheck(input: PfcInput, installed: number | null): { check: Check; ucMin: number | null; nameplate: number | null; assumptions: string[] } {
  if (input.detunePercent == null || input.detunePercent === 0) {
    return {
      ucMin: null,
      nameplate: null,
      assumptions: [],
      check: {
        id: "detune",
        title: "รีแอกเตอร์ดีจูนและแรงดันพิกัดคาปาซิเตอร์",
        status: "not-applicable",
        summary: "ไม่ได้ใช้รีแอกเตอร์ดีจูน",
        formula: "Uc ขั้นต่ำ = U / (1 − p)",
        substitution: "",
        reason: "ไม่มีรีแอกเตอร์ในรายการนี้",
        basis: "physics",
        reference: null,
      },
    }
  }
  const p = input.detunePercent / 100
  if (!(p > 0) || p >= 1 || input.voltageV == null || !(input.voltageV > 0)) {
    return {
      ucMin: null,
      nameplate: null,
      assumptions: [],
      check: {
        id: "detune",
        title: "รีแอกเตอร์ดีจูนและแรงดันพิกัดคาปาซิเตอร์",
        status: "missing-data",
        summary: "เปอร์เซ็นต์ดีจูนต้องมากกว่า 0 และน้อยกว่า 100 และต้องมีแรงดันระบบ",
        formula: "Uc ขั้นต่ำ = U / (1 − p), Qแผ่นป้าย ≈ Qโครงข่าย / (1 − p)",
        substitution: "",
        reason: "แบบจำลองอนุกรมใช้ไม่ได้กับค่านี้",
        basis: "physics",
        reference: null,
      },
    }
  }
  const ucMin = input.voltageV / (1 - p)
  const nameplate = installed == null ? null : installed / (1 - p)
  const assumptions = [
    `สมมติฐานรีแอกเตอร์อนุกรม p = ${fmt(input.detunePercent, 2)}% : แรงดันคร่อมคาปาซิเตอร์ประมาณ U/(1−p) และ kvar แผ่นป้ายประมาณ kvar ที่โครงข่ายหารด้วย (1−p)`,
  ]
  if (input.capacitorRatedVoltageV == null) {
    return {
      ucMin,
      nameplate,
      assumptions,
      check: {
        id: "detune",
        title: "รีแอกเตอร์ดีจูนและแรงดันพิกัดคาปาซิเตอร์",
        status: "missing-data",
        summary: `แรงดันพิกัดคาปาซิเตอร์ควรไม่ต่ำกว่า ${fmt(ucMin, 1)} V แต่ยังไม่ได้เลือก`,
        formula: "Uc ขั้นต่ำ = U / (1 − p)",
        substitution: `${fmt(input.voltageV, 1)} / (1 − ${fmt(p, 4)}) = ${fmt(ucMin, 1)} V`,
        reason: "ยังตรวจแรงดันพิกัดไม่ได้",
        basis: "physics",
        reference: null,
      },
    }
  }
  const pass = input.capacitorRatedVoltageV + 1e-6 >= ucMin
  return {
    ucMin,
    nameplate,
    assumptions,
    check: {
      id: "detune",
      title: "รีแอกเตอร์ดีจูนและแรงดันพิกัดคาปาซิเตอร์",
      status: pass ? "pass" : "fail",
      summary: `พิกัดที่เลือก ${fmt(input.capacitorRatedVoltageV, 0)} V เทียบขั้นต่ำ ${fmt(ucMin, 1)} V${nameplate == null ? "" : ` · kvar แผ่นป้ายโดยประมาณ ${fmt(nameplate, 2)}`}`,
      formula: "Uc ขั้นต่ำ = U / (1 − p)",
      substitution: assumptions[0],
      reason: pass ? "แรงดันพิกัดไม่ต่ำกว่าค่าจากแบบจำลองอนุกรม" : "แรงดันพิกัดคาปาซิเตอร์ต่ำกว่าค่าจากแบบจำลองอนุกรม",
      basis: "physics",
      reference: null,
    },
  }
}

function capacitorCurrent(input: PfcInput, installed: number | null): { amps: number | null; check: Check } {
  if (installed == null || input.voltageV == null || !(input.voltageV > 0)) {
    return {
      amps: null,
      check: {
        id: "current",
        title: "กระแสชุดคาปาซิเตอร์",
        status: "missing-data",
        summary: "ยังไม่มี kvar ที่ติดตั้งหรือแรงดัน",
        formula: input.phases === 3 ? "I = Q / (√3 × V) × ตัวคูณ" : "I = Q / V × ตัวคูณ",
        substitution: "",
        reason: "ยังออกแบบสายและสวิตช์ไม่ได้",
        basis: "physics",
        reference: null,
      },
    }
  }
  if (input.currentMultiplier == null || !(input.currentMultiplier > 0)) {
    return {
      amps: null,
      check: {
        id: "current",
        title: "กระแสชุดคาปาซิเตอร์",
        status: "missing-data",
        summary: "ยังไม่ได้กำหนดตัวคูณกระแสของสายและสวิตช์",
        formula: input.phases === 3 ? "I = Q / (√3 × V) × ตัวคูณ" : "I = Q / V × ตัวคูณ",
        substitution: `Q = ${fmt(installed, 2)} kvar`,
        reason: "ไม่เดาตัวคูณให้",
        basis: "user-input",
        reference: null,
      },
    }
  }
  const qVar = installed * 1000
  const base = input.phases === 3 ? qVar / (Math.sqrt(3) * input.voltageV) : qVar / input.voltageV
  const amps = base * input.currentMultiplier
  return {
    amps,
    check: {
      id: "current",
      title: "กระแสชุดคาปาซิเตอร์",
      status: "pass",
      summary: `กระแสออกแบบ ${fmt(amps, 2)} A`,
      formula: input.phases === 3 ? "I = (Q / (√3 × V)) × ตัวคูณ" : "I = (Q / V) × ตัวคูณ",
      substitution: `Q = ${fmt(installed, 2)} kvar, กระแสที่แรงดันระบบ ${fmt(base, 2)} A × ${fmt(input.currentMultiplier, 2)} = ${fmt(amps, 2)} A`,
      reason: input.currentMultiplierIsAssumption
        ? "ตัวคูณเป็นสมมติฐานที่ผู้ใช้ปรับได้ ไม่ได้อ้างเลขข้อจากมาตรฐาน"
        : "ใช้ตัวคูณที่ผู้ใช้กำหนด",
      basis: "user-input",
      reference: null,
    },
  }
}

function monthlySaving(
  input: PfcInput,
  tanNow: number | null,
  installed: number | null,
  powerKw: number | null,
): { baht: number | null; check: Check; assumptions: string[] } {
  if (input.monthlyKwh == null || input.rateBahtPerKvarh == null || tanNow == null || installed == null || powerKw == null) {
    return {
      baht: null,
      assumptions: [],
      check: {
        id: "savings",
        title: "ประมาณการประหยัดต่อเดือน",
        status: "missing-data",
        summary: "ข้อมูลบิลหรืออัตราไม่พอ จึงแสดงเฉพาะผลทางไฟฟ้า",
        formula: "ส่วนต่างพลังงานรีแอกทีฟ × อัตราที่ผู้ใช้กรอก",
        substitution: "ต้องมีหน่วยพลังงานต่อเดือนและอัตราบาทต่อ kvarh",
        reason: "ไม่มีตารางอัตราค่าไฟในแอปนี้",
        basis: "user-input",
        reference: null,
      },
    }
  }
  const tanAfter = tanNow - installed / powerKw
  const before = input.monthlyKwh * tanNow
  const after = input.monthlyKwh * Math.abs(tanAfter)
  const baht = (before - after) * input.rateBahtPerKvarh
  const assumptions = [
    "สมมติฐานบิล: โหลดและตัวประกอบกำลังคงที่ตลอดเดือน",
    "พลังงานรีแอกทีฟ ≈ หน่วยพลังงาน × |tan φ|",
    `อัตรา ${fmt(input.rateBahtPerKvarh, 4)} บาท/kvarh เป็นค่าที่ผู้ใช้กรอก ไม่ใช่อัตราการไฟฟ้า`,
    input.billNote.trim() ? `หมายเหตุบิล: ${input.billNote.trim()}` : "ไม่มีหมายเหตุบิลเพิ่มเติม",
  ]
  return {
    baht,
    assumptions,
    check: {
      id: "savings",
      title: "ประมาณการประหยัดต่อเดือน",
      status: "pass",
      summary: `${fmt(baht, 2)} บาท/เดือน จากส่วนต่างพลังงานรีแอกทีฟ`,
      formula: "(kvarh เดิม − kvarh หลังชดเชย) × อัตรา",
      substitution: `(${fmt(before, 1)} − ${fmt(after, 1)}) kvarh × ${fmt(input.rateBahtPerKvarh, 4)} = ${fmt(baht, 2)} บาท`,
      reason: assumptions.join(" "),
      basis: "user-input",
      reference: null,
    },
  }
}

function pfcCableInput(input: PfcInput, currentA: number): CableSizingInput {
  return {
    phases: input.phases,
    voltageV: input.voltageV ?? 0,
    voltageKind: input.phases === 1 ? "LN" : "LL",
    loadMode: "current",
    currentA,
    powerKw: null,
    powerKva: null,
    powerFactor: 1,
    insulation: input.insulation,
    cores: input.cores,
    loadedConductors: input.loadedConductors,
    methodId: input.methodId,
    variantId: input.variantId,
    ambientC: input.ambientC,
    circuitsInGroup: input.circuitsInGroup,
    thermalInsulation: false,
    checkAmpacity: true,
    checkVoltageDrop: false,
    lengthM: input.lengthM,
    vdPowerFactor: 1,
    vdLimitPct: null,
    conductorTempC: input.conductorTempC,
    reactanceOhmPerKm: null,
    reactanceIsAssumption: false,
    useTabulatedResistance: input.useTabulatedResistance,
  }
}

function emptyResult(dataset: Dataset, checks: Check[], assumptions: string[]): PfcResult {
  return {
    datasetId: dataset.id,
    sampleData: dataset.kind === "sample",
    requiredKvar: null,
    steps: null,
    installedKvar: null,
    pfAfter: null,
    leading: false,
    capacitorVoltageMinV: null,
    nameplateKvar: null,
    designCurrentA: null,
    cableMm2: null,
    switchA: null,
    monthlySavingBaht: null,
    assumptions,
    checks,
    overall: combineStatus(checks),
  }
}
