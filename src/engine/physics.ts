import type { ConductorMaterial, Insulation, Phases } from "./types.ts"

/**
 * Published conductor constants used as a physics model.
 * Copper resistivity is 1/58 Ω·mm²/m at 20 °C (IEC 60028 / IACS).
 * Aluminium is 61% IACS. Temperature coefficients are the common linear
 * model at 20 °C. They are not a transcription of an ampacity table.
 */
export const MATERIALS = {
  Cu: {
    name: "ทองแดง",
    rho20OhmM: 1.7241e-8,
    alpha20: 0.00393,
    betaC: 234.5,
    volumetricHeat: 3.45e6,
    source:
      "ความต้านทานจำเพาะทองแดงอบอ่อน 1/58 Ω·mm²/m ที่ 20 °C (IEC 60028) ค่า α20 = 0.00393 /°C และค่าในแบบจำลอง adiabatic ของทองแดง",
  },
  Al: {
    name: "อะลูมิเนียม",
    rho20OhmM: 2.8264e-8,
    alpha20: 0.00403,
    betaC: 228,
    volumetricHeat: 2.5e6,
    source:
      "อะลูมิเนียม 61% IACS ให้ความต้านทานจำเพาะ 0.028264 Ω·mm²/m ที่ 20 °C ค่า α20 = 0.00403 /°C",
  },
} as const

export const HP_TO_W = 745.7

export function rho20OhmMm2PerM(material: ConductorMaterial): number {
  return MATERIALS[material].rho20OhmM * 1e6
}

export function resistancePerMeterFromResistivity(
  material: ConductorMaterial,
  sizeMm2: number,
  tempC: number,
): number {
  const r20 = rho20OhmMm2PerM(material) / sizeMm2
  return r20 * (1 + MATERIALS[material].alpha20 * (tempC - 20))
}

export function resistancePerMeterFromTable(r20OhmPerKm: number, material: ConductorMaterial, tempC: number): number {
  const r20 = r20OhmPerKm / 1000
  return r20 * (1 + MATERIALS[material].alpha20 * (tempC - 20))
}

/**
 * Adiabatic constant k in A·√s/mm².
 * k = √(Qc (β+20) / ρ20 × ln((β+θf)/(β+θi))) / 1e6
 * with ρ20 in Ω·m and Qc in J/(m³·K). Division by 1e6 converts m² to mm².
 */
export function adiabaticK(material: ConductorMaterial, thetaInitialC: number, thetaFinalC: number): number {
  const spec = MATERIALS[material]
  const ratio = (spec.betaC + thetaFinalC) / (spec.betaC + thetaInitialC)
  const lnTerm = Math.log(ratio)
  const kPerM2 = Math.sqrt((spec.volumetricHeat * (spec.betaC + 20) * lnTerm) / spec.rho20OhmM)
  return kPerM2 / 1e6
}

export function defaultAdiabaticTemps(insulation: Insulation): { initialC: number; finalC: number; note: string } {
  if (insulation === "PVC") {
    return {
      initialC: 70,
      finalC: 160,
      note: "สมมติฐานอุณหภูมิเริ่มต้น 70 °C และอุณหภูมิสุดท้าย 160 °C สำหรับตัวนำฉนวน PVC ผู้ใช้เปลี่ยนได้",
    }
  }
  return {
    initialC: 90,
    finalC: 250,
    note: "สมมติฐานอุณหภูมิเริ่มต้น 90 °C และอุณหภูมิสุดท้าย 250 °C สำหรับตัวนำฉนวน XLPE ผู้ใช้เปลี่ยนได้",
  }
}

export function designCurrentFromPower(input: {
  phases: Phases
  voltageV: number
  voltageKind: "LN" | "LL"
  mode: "kw" | "kva"
  powerKw: number | null
  powerKva: number | null
  powerFactor: number | null
}): { ok: true; amps: number; formula: string; substitution: string; basis: string } | { ok: false; problem: string } {
  const basisMismatch =
    (input.phases === 1 && input.voltageKind !== "LN") || (input.phases === 3 && input.voltageKind !== "LL")
  if (basisMismatch) {
    return { ok: false, problem: "ฐานแรงดันไม่ตรงกับจำนวนเฟส ระบบ 1 เฟสใช้ L–N และระบบ 3 เฟสใช้ L–L" }
  }
  if (!(input.voltageV > 0)) return { ok: false, problem: "แรงดันต้องมากกว่า 0" }
  const root3 = Math.sqrt(3)
  if (input.mode === "kva") {
    if (input.powerKva == null || !(input.powerKva > 0)) return { ok: false, problem: "ยังไม่ได้กรอกกำลังปรากฏ kVA" }
    const amps = input.phases === 1 ? (input.powerKva * 1000) / input.voltageV : (input.powerKva * 1000) / (root3 * input.voltageV)
    const formula = input.phases === 1 ? "Ib = S / V_LN" : "Ib = S / (√3 × V_LL)"
    const substitution =
      input.phases === 1
        ? `Ib = ${input.powerKva} × 1000 / ${input.voltageV} = ${amps.toFixed(2)} A`
        : `Ib = ${input.powerKva} × 1000 / (√3 × ${input.voltageV}) = ${amps.toFixed(2)} A`
    return { ok: true, amps, formula, substitution, basis: voltageBasis(input.phases) }
  }
  if (input.powerKw == null || !(input.powerKw > 0)) return { ok: false, problem: "ยังไม่ได้กรอกกำลังจริง kW" }
  if (input.powerFactor == null || !(input.powerFactor > 0) || input.powerFactor > 1) {
    return { ok: false, problem: "ตัวประกอบกำลังต้องมากกว่า 0 และไม่เกิน 1" }
  }
  const amps =
    input.phases === 1
      ? (input.powerKw * 1000) / (input.voltageV * input.powerFactor)
      : (input.powerKw * 1000) / (root3 * input.voltageV * input.powerFactor)
  const formula = input.phases === 1 ? "Ib = P / (V_LN × PF)" : "Ib = P / (√3 × V_LL × PF)"
  const substitution =
    input.phases === 1
      ? `Ib = ${input.powerKw} × 1000 / (${input.voltageV} × ${input.powerFactor}) = ${amps.toFixed(2)} A`
      : `Ib = ${input.powerKw} × 1000 / (√3 × ${input.voltageV} × ${input.powerFactor}) = ${amps.toFixed(2)} A`
  return { ok: true, amps, formula, substitution, basis: voltageBasis(input.phases) }
}

export function voltageBasis(phases: Phases): string {
  return phases === 1 ? "แรงดันเฟส L–N" : "แรงดันระหว่างสาย L–L"
}

export function voltageDropVolts(input: {
  phases: Phases
  currentA: number
  lengthM: number
  resistanceOhmPerM: number
  reactanceOhmPerM: number
  powerFactor: number
}): number {
  const sin = Math.sqrt(Math.max(0, 1 - input.powerFactor * input.powerFactor))
  const impedance = input.resistanceOhmPerM * input.powerFactor + input.reactanceOhmPerM * sin
  const factor = input.phases === 1 ? 2 : Math.sqrt(3)
  return factor * input.currentA * input.lengthM * impedance
}

export function voltageDropFormula(phases: Phases): string {
  return phases === 1
    ? "ΔV = 2 × I × L × (R × PF + X × √(1 − PF²))"
    : "ΔV = √3 × I × L × (R × PF + X × √(1 − PF²))"
}

/** Single vertical earth rod. R = ρ / (2πL) × (ln(8L/d) − 1), d = diameter. */
export function singleRodResistanceOhm(resistivityOhmM: number, lengthM: number, diameterM: number): number {
  return (resistivityOhmM / (2 * Math.PI * lengthM)) * (Math.log((8 * lengthM) / diameterM) - 1)
}

export function operatingTempDefault(insulation: Insulation): number {
  return insulation === "PVC" ? 70 : 90
}
