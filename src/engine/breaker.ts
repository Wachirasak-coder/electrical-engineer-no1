import { combineStatus, fmt } from "./format.ts"
import { datasetLabel, refOf } from "./lookup.ts"
import type { BreakerChoices, BreakerResult, Check, Dataset, Phases } from "./types.ts"

export type BreakerCalcInput = BreakerChoices & {
  ibA: number | null
  izA: number | null
  cableSizeMm2: number | null
  phases: Phases
  voltageV: number
}

export function sizeBreaker(input: BreakerCalcInput, dataset: Dataset): BreakerResult {
  const checks: Check[] = []
  const seriesId = input.seriesId ?? (input.family === "MCB" ? "iec-mcb" : input.family === "fuse" ? "fuse" : "iec-mccb")
  const seriesRatings = dataset.breakerRatings.filter((row) => row.tableId === seriesId)
  const ratings = (seriesRatings.length > 0 ? seriesRatings : dataset.breakerRatings.filter((row) => row.family === input.family)).sort((a, b) => a.inAmps - b.inAmps)
  const ib = input.ibA
  const iz = input.izA

  let chosen = input.selectedInA != null ? ratings.find((row) => row.inAmps === input.selectedInA) ?? null : null
  let auto = false
  if (input.selectedInA == null && ib != null && ib > 0 && iz != null && iz > 0) {
    auto = true
    chosen = ratings.find((row) => row.inAmps + 1e-9 >= ib && row.inAmps <= iz + 1e-9) ?? null
  } else if (input.selectedInA != null && !chosen) {
    checks.push({
      id: "coordination",
      title: "พิกัดกระแส Ib ≤ In ≤ Iz",
      status: "missing-data",
      summary: `ไม่มีพิกัด ${fmt(input.selectedInA, 0)} A ในชุด ${familyName(input.family)}`,
      formula: "Ib ≤ In ≤ Iz",
      substitution: `ชุดพิกัดในข้อมูล: ${ratings.map((row) => row.inAmps).join(", ")} A`,
      reason: "เลือกพิกัดที่ไม่อยู่ในชุดข้อมูล",
      basis: "dataset-table",
      reference: null,
    })
  }

  if (!checks.some((item) => item.id === "coordination")) {
    if (ib == null || !(ib > 0) || iz == null || !(iz > 0)) {
      checks.push({
        id: "coordination",
        title: "พิกัดกระแส Ib ≤ In ≤ Iz",
        status: "missing-data",
        summary: ib == null ? "ยังไม่มี Ib" : iz == null ? "ยังไม่มี Iz" : "Ib หรือ Iz ไม่ถูกต้อง",
        formula: "Ib ≤ In ≤ Iz",
        substitution: `Ib = ${fmt(ib, 2)} A, Iz = ${fmt(iz, 2)} A`,
        reason: "ขาดกระแสออกแบบหรือพิกัดสายจากวงจรเดียวกัน",
        basis: "dataset-table",
        reference: null,
      })
    } else if (ib > iz + 1e-9) {
      checks.push({
        id: "coordination",
        title: "พิกัดกระแส Ib ≤ In ≤ Iz",
        status: "fail",
        summary: `Ib ${fmt(ib, 2)} A สูงกว่า Iz ${fmt(iz, 2)} A`,
        formula: "Ib ≤ In ≤ Iz",
        substitution: `ไม่มี In ที่ทั้งไม่ต่ำกว่า Ib และไม่เกิน Iz`,
        reason: "สายเล็กเกินกว่าจะประสานกับอุปกรณ์ป้องกัน",
        basis: "dataset-table",
        reference: null,
      })
    } else if (!chosen) {
      const next = ratings.find((row) => row.inAmps + 1e-9 >= ib)
      checks.push({
        id: "coordination",
        title: "พิกัดกระแส Ib ≤ In ≤ Iz",
        status: "fail",
        summary: next
          ? `พิกัดมาตรฐานถัดไปที่รับ Ib ได้คือ ${fmt(next.inAmps, 0)} A ซึ่งสูงกว่า Iz ${fmt(iz, 2)} A`
          : "ไม่มีพิกัดมาตรฐานที่รับ Ib ได้",
        formula: "Ib ≤ In ≤ Iz",
        substitution: `Ib = ${fmt(ib, 2)} A, Iz = ${fmt(iz, 2)} A`,
        reason: "ช่องระหว่าง Ib กับ Iz ไม่มีพิกัดในชุดข้อมูล",
        basis: "dataset-table",
        reference: null,
      })
    } else {
      const pass = ib <= chosen.inAmps + 1e-9 && chosen.inAmps <= iz + 1e-9
      checks.push({
        id: "coordination",
        title: "พิกัดกระแส Ib ≤ In ≤ Iz",
        status: pass ? "pass" : "fail",
        summary: `In = ${fmt(chosen.inAmps, 0)} A ${auto ? "เลือกอัตโนมัติ" : "ตามที่ระบุ"} จากชุด ${familyName(input.family)}`,
        formula: "Ib ≤ In ≤ Iz",
        substitution: `${fmt(ib, 2)} ≤ ${fmt(chosen.inAmps, 0)} ≤ ${fmt(iz, 2)}`,
        reason: pass ? "พิกัดกระแสสัมพันธ์กับโหลดและสาย" : "พิกัดที่ระบุไม่อยู่ในช่วง Ib ถึง Iz",
        basis: "dataset-table",
        reference: refOf(dataset, chosen.tableId, chosen.id, `${familyName(input.family)} ${chosen.inAmps} A`, "breakers"),
      })
    }
  }

  const device = chosen
  const deviceIcu = input.deviceIcuKa != null && input.deviceIcuKa > 0 ? input.deviceIcuKa : device && device.icuKa > 0 ? device.icuKa : null
  if (input.iscKa == null) {
    checks.push({
      id: "breaking",
      title: "พิกัดตัดกระแส",
      status: "unchecked",
      statusLabel: "ยังไม่ได้ตรวจ",
      summary: "ยังไม่ได้ตรวจพิกัดตัดกระแส เพราะยังไม่มีกระแสลัดวงจรคาดหมายที่จุดติดตั้ง",
      formula: "Isc ≤ พิกัดตัดกระแสของอุปกรณ์",
      substitution: device
        ? deviceIcu != null
          ? `อุปกรณ์ที่เลือกมีพิกัดตัดกระแส ${fmt(deviceIcu, 2)} kA`
          : "ชุดพิกัดนี้ไม่มีค่า Icu ในตาราง ผู้ใช้กรอกเองได้"
        : "ยังไม่มีอุปกรณ์ให้เทียบ",
      reason: "รายการนี้แยกจากผลพิกัดกระแส และจะไม่ถูกนับว่าผ่าน",
      basis: "none",
      reference: device ? refOf(dataset, device.tableId, device.id, "พิกัดตัดกระแส", "breakers") : null,
    })
  } else if (!(input.iscKa > 0)) {
    checks.push({
      id: "breaking",
      title: "พิกัดตัดกระแส",
      status: "missing-data",
      summary: "กระแสลัดวงจรต้องมากกว่า 0",
      formula: "Isc ≤ พิกัดตัดกระแสของอุปกรณ์",
      substitution: "",
      reason: "ค่าลัดวงจรไม่ถูกต้อง",
      basis: "user-input",
      reference: null,
    })
  } else if (!device) {
    checks.push({
      id: "breaking",
      title: "พิกัดตัดกระแส",
      status: "missing-data",
      summary: "มีกระแสลัดวงจรแล้ว แต่ยังไม่มีอุปกรณ์ที่เลือกไว้ให้เทียบ",
      formula: "Isc ≤ พิกัดตัดกระแสของอุปกรณ์",
      substitution: `Isc = ${fmt(input.iscKa, 2)} kA`,
      reason: "ยังสรุปพิกัดตัดกระแสไม่ได้",
      basis: "dataset-table",
      reference: null,
    })
  } else {
    if (deviceIcu == null) {
      checks.push({
        id: "breaking",
        title: "พิกัดตัดกระแส",
        status: "missing-data",
        summary: "มีกระแสลัดวงจรแล้ว แต่ชุดพิกัดนี้ไม่มี Icu ให้เทียบ กรอกพิกัดตัดกระแสของอุปกรณ์",
        formula: "Isc ≤ พิกัดตัดกระแสของอุปกรณ์",
        substitution: `Isc = ${fmt(input.iscKa, 2)} kA`,
        reason: "ข้อมูลขาดเฉพาะรายการพิกัดตัดกระแส",
        basis: "dataset-table",
        reference: null,
      })
    } else {
    const serviceFloor = (dataset.editionCode === "eit-2556" || dataset.editionCode === "eit-2564") && input.role === "service" ? 10 : 0
    const requiredKa = Math.max(input.iscKa, serviceFloor)
    const voltageOk = device.voltageV + 1e-9 >= input.voltageV
    const currentOk = requiredKa <= deviceIcu + 1e-9
    checks.push({
      id: "breaking",
      title: "พิกัดตัดกระแส",
      status: voltageOk && currentOk ? "pass" : "fail",
      summary: `${fmt(deviceIcu, 2)} kA เทียบกับ Isc ${fmt(input.iscKa, 2)} kA${serviceFloor ? (dataset.editionCode === "eit-2564" ? " และขั้นต่ำ 10 kA ตามข้อ 3.5.2.3 วสท. 2564" : " และขั้นต่ำ 10 kA ของสายประธานตามชุดข้อมูลเดิม") : ""} ที่แรงดันระบบ ${fmt(input.voltageV, 0)} V`,
      formula: "Isc ≤ พิกัดตัดกระแส และแรงดันพิกัดอุปกรณ์ไม่ต่ำกว่าแรงดันระบบ",
      substitution: `${fmt(requiredKa, 2)} kA ≤ ${fmt(deviceIcu, 2)} kA, ${fmt(input.voltageV, 0)} V ≤ ${fmt(device.voltageV, 0)} V`,
      reason: !voltageOk
        ? "แรงดันระบบสูงกว่าแรงดันที่แถวอุปกรณ์ระบุ"
        : currentOk
          ? "กระแสลัดวงจรคาดหมายไม่เกินพิกัดตัดกระแสที่กรอก"
          : "กระแสลัดวงจรคาดหมายเกินพิกัดตัดกระแส",
      basis: "dataset-table",
      reference: refOf(dataset, device.tableId, device.id, `${device.icuKind} ${deviceIcu} kA`, "breakers"),
    })
    }
  }

  const minRow = dataset.minConductors.find((row) => row.role === input.role) ?? null
  if (!minRow) {
    checks.push({
      id: "min-conductor",
      title: "ขนาดตัวนำขั้นต่ำของวงจร",
      status: "unchecked",
      summary: "ไม่มีตารางขนาดตัวนำขั้นต่ำสำหรับหน้าที่วงจรนี้ในชุดข้อมูล",
      formula: "ขนาดสาย ≥ ค่าขั้นต่ำของหน้าที่วงจร",
      substitution: "",
      reason: "ยังไม่ได้ตรวจข้อนี้",
      basis: "dataset-table",
      reference: null,
    })
  } else if (input.cableSizeMm2 == null) {
    checks.push({
      id: "min-conductor",
      title: "ขนาดตัวนำขั้นต่ำของวงจร",
      status: "missing-data",
      summary: "ยังไม่มีขนาดสายให้เทียบ",
      formula: "ขนาดสาย ≥ ค่าขั้นต่ำของหน้าที่วงจร",
      substitution: `ขั้นต่ำในชุดข้อมูล ${fmt(minRow.minMm2, 1)} mm²`,
      reason: "ขาดขนาดสาย",
      basis: "dataset-table",
      reference: refOf(dataset, minRow.tableId, minRow.id, "ขนาดตัวนำขั้นต่ำ", "ampacity"),
    })
  } else {
    const pass = input.cableSizeMm2 + 1e-9 >= minRow.minMm2
    checks.push({
      id: "min-conductor",
      title: "ขนาดตัวนำขั้นต่ำของวงจร",
      status: pass ? "pass" : "fail",
      summary: `สาย ${fmt(input.cableSizeMm2, 1)} mm² เทียบขั้นต่ำ ${fmt(minRow.minMm2, 1)} mm² สำหรับ${roleName(input.role)}`,
      formula: "ขนาดสาย ≥ ค่าขั้นต่ำของหน้าที่วงจร",
      substitution: `${fmt(input.cableSizeMm2, 1)} ≥ ${fmt(minRow.minMm2, 1)}`,
      reason: pass ? "ขนาดสายไม่ต่ำกว่าค่าในชุดข้อมูล" : "ขนาดสายต่ำกว่าค่าขั้นต่ำในชุดข้อมูล",
      basis: "dataset-table",
      reference: refOf(dataset, minRow.tableId, minRow.id, "ขนาดตัวนำขั้นต่ำ", "ampacity"),
    })
  }

  if (input.role !== "service") {
    checks.push({
      id: "service",
      title: "ข้อจำกัดมิเตอร์และสายประธาน",
      status: "not-applicable",
      summary: "ใช้เมื่อวงจรเป็นสายประธานเท่านั้น",
      formula: "In ≤ พิกัดอุปกรณ์สูงสุด, โหลด ≤ พิกัดมิเตอร์, ขนาดสาย ≥ ขั้นต่ำของสายประธาน",
      substitution: "",
      reason: "วงจรนี้ไม่ใช่สายประธาน",
      basis: "none",
      reference: null,
    })
  } else if (!input.utility || !input.meterRowId) {
    checks.push({
      id: "service",
      title: "ข้อจำกัดมิเตอร์และสายประธาน",
      status: "missing-data",
      summary: "ยังไม่ได้เลือกการไฟฟ้าและชุดมิเตอร์",
      formula: "เทียบ In, โหลด และขนาดสายกับแถวมิเตอร์",
      substitution: "",
      reason: "ขาดแถวข้อจำกัดสายประธานในชุดข้อมูลที่เลือก",
      basis: "dataset-table",
      reference: null,
    })
  } else {
    const meter = dataset.serviceLimits.find((row) => row.id === input.meterRowId && row.utility === input.utility) ?? null
    if (!meter) {
      checks.push({
        id: "service",
        title: "ข้อจำกัดมิเตอร์และสายประธาน",
        status: "missing-data",
        summary: "ไม่พบแถวมิเตอร์ที่เลือกในชุดข้อมูล",
        formula: "เทียบ In, โหลด และขนาดสายกับแถวมิเตอร์",
        substitution: "",
        reason: "ข้อมูลข้อจำกัดสายประธานไม่มีแถวนี้",
        basis: "dataset-table",
        reference: null,
      })
    } else {
      const deviceOk = device != null && device.inAmps <= meter.maxDeviceA + 1e-9
      const loadOk = meter.maxLoadA == null ? true : input.loadA != null && input.loadA <= meter.maxLoadA + 1e-9
      const cableOk = input.cableSizeMm2 != null && input.cableSizeMm2 + 1e-9 >= meter.minServiceMm2
      const missingLoad = meter.maxLoadA != null && input.loadA == null
      const status = missingLoad || !device ? "missing-data" : deviceOk && loadOk && cableOk ? "pass" : "fail"
      checks.push({
        id: "service",
        title: "ข้อจำกัดมิเตอร์และสายประธาน",
        status,
        summary: `${input.utility} ${meter.meterLabel}: อุปกรณ์สูงสุด ${fmt(meter.maxDeviceA, 0)} A, ${meter.maxLoadA == null ? "ตารางไม่กำหนดโหลดสูงสุด" : `โหลดสูงสุด ${fmt(meter.maxLoadA, 0)} A`}, สายประธานอย่างน้อย ${fmt(meter.minServiceMm2, 1)} mm²`,
        formula: "In ≤ พิกัดอุปกรณ์สูงสุด, โหลด ≤ พิกัดมิเตอร์, ขนาดสาย ≥ ขั้นต่ำของสายประธาน",
        substitution: `In = ${fmt(device?.inAmps ?? null, 0)} A, โหลด = ${fmt(input.loadA, 2)} A, สาย = ${fmt(input.cableSizeMm2, 1)} mm²`,
        reason: missingLoad
          ? "ยังไม่ได้กรอกโหลดสายประธาน"
          : !device
            ? "ยังไม่มีพิกัดอุปกรณ์"
            : deviceOk && loadOk && cableOk
              ? "ผ่านข้อจำกัดของแถวมิเตอร์ในชุดข้อมูล"
              : "อย่างน้อยหนึ่งค่าเกินข้อจำกัดของแถวมิเตอร์ในชุดข้อมูล",
        basis: "dataset-table",
        reference: refOf(dataset, meter.tableId, meter.id, meter.meterLabel, "service"),
      })
    }
  }

  return {
    datasetId: dataset.id,
    sampleData: dataset.kind === "sample",
    inA: device?.inAmps ?? null,
    icuKa: device?.icuKa ?? null,
    icuKind: device?.icuKind ?? null,
    deviceVoltageV: device?.voltageV ?? null,
    checks,
    overall: combineStatus(checks),
  }
}

export function familyName(family: BreakerChoices["family"]): string {
  switch (family) {
    case "MCB":
      return "เบรกเกอร์ขนาดเล็ก"
    case "MCCB":
      return "เบรกเกอร์เคสโมล"
    case "ACB":
      return "เบรกเกอร์วงจรกำลัง"
    case "fuse":
      return "ฟิวส์"
  }
}

export function roleName(role: BreakerChoices["role"]): string {
  switch (role) {
    case "branch":
      return "วงจรย่อย"
    case "feeder":
      return "สายป้อน"
    case "service":
      return "สายประธาน"
  }
}

export function breakerDatasetNote(dataset: Dataset): string {
  return datasetLabel(dataset)
}
