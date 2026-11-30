import { sizeBreaker } from "./breaker.ts"
import { sizeCable } from "./cable.ts"
import { stableStringify } from "./format.ts"
import { sizeGrounding } from "./grounding.ts"
import { sizeMotor } from "./motor.ts"
import { sizePowerFactor } from "./pfc.ts"
import type { CheckStatus, Circuit, Dataset, Project } from "./types.ts"
import { evaluateVoltageDrop, voltageInputFromCable } from "./voltageDrop.ts"

export function circuitFingerprint(circuit: Circuit, datasetId: string): string {
  const rest = {
    id: circuit.id,
    name: circuit.name,
    number: circuit.number,
    from: circuit.from,
    to: circuit.to,
    kind: circuit.kind,
    cable: circuit.cable,
    breaker: circuit.breaker,
    grounding: circuit.grounding,
    upstreamDropV: circuit.upstreamDropV,
    motor: circuit.motor,
    pfc: circuit.pfc,
  }
  return stableStringify({ datasetId, rest })
}

export function isFresh(circuit: Circuit, datasetId: string): boolean {
  if (!circuit.committed) return false
  return circuit.committed.fingerprint === circuitFingerprint(circuit, datasetId) && circuit.committed.datasetId === datasetId
}

export function displayStatus(circuit: Circuit, datasetId: string): { key: "empty" | "stale" | "fresh"; label: string; overall: CheckStatus | null } {
  if (!circuit.committed) return { key: "empty", label: "ยังไม่คำนวณ", overall: null }
  if (!isFresh(circuit, datasetId)) return { key: "stale", label: "รอคำนวณใหม่", overall: null }
  const labels: Record<CheckStatus, string> = {
    pass: "ผ่าน",
    fail: "ไม่ผ่าน",
    unchecked: "ยังตรวจไม่ครบ",
    "missing-data": "ข้อมูลไม่ครบ",
    "not-applicable": "ไม่มีรายการตรวจ",
  }
  const merged = mergeOverall([
    circuit.committed.cable.overall,
    circuit.committed.breaker.overall,
    circuit.committed.voltageDrop.overall,
    circuit.committed.grounding.overall,
    circuit.committed.motor?.overall ?? "not-applicable",
    circuit.committed.pfc?.overall ?? "not-applicable",
  ])
  return { key: "fresh", label: labels[merged], overall: merged }
}

function mergeOverall(items: CheckStatus[]): CheckStatus {
  if (items.includes("fail")) return "fail"
  if (items.includes("missing-data")) return "missing-data"
  if (items.includes("unchecked")) return "unchecked"
  if (items.includes("pass")) return "pass"
  return "not-applicable"
}

export function calculateCircuit(circuit: Circuit, dataset: Dataset, at = new Date().toISOString()): Circuit {
  const cable = sizeCable(circuit.cable, dataset)
  const chosen = cable.evaluated.find((row) => row.sizeMm2 === cable.recommendedSizeMm2) ?? null
  const ampacityStatus = !circuit.cable.checkAmpacity ? "unchecked" : chosen ? chosen.ampacity : cable.overall === "missing-data" ? "missing-data" : "fail"
  const voltageDrop = evaluateVoltageDrop(
    voltageInputFromCable(circuit.cable, cable.recommendedSizeMm2, cable.ibA, ampacityStatus, chosen?.izAmps ?? null, circuit.upstreamDropV),
    dataset,
  )
  const breaker = sizeBreaker(
    {
      ...circuit.breaker,
      ibA: cable.ibA,
      izA: chosen?.izAmps ?? null,
      cableSizeMm2: cable.recommendedSizeMm2,
      phases: circuit.cable.phases,
      voltageV: circuit.cable.voltageV,
    },
    dataset,
  )
  const grounding = sizeGrounding(
    {
      ...circuit.grounding,
      deviceInA: breaker.inA,
      phaseSizeMm2: cable.recommendedSizeMm2,
      lengthM: circuit.cable.lengthM,
      isMotorCircuit: circuit.kind === "motor",
      insulation: circuit.cable.insulation,
      systemVoltageV: circuit.cable.voltageV,
      phases: circuit.cable.phases,
    },
    dataset,
  )
  const motor = circuit.kind === "motor" && circuit.motor ? sizeMotor(circuit.motor, dataset) : null
  const pfc = circuit.kind === "capacitor" && circuit.pfc ? sizePowerFactor(circuit.pfc, dataset) : null
  const next: Circuit = {
    ...circuit,
    committed: {
      fingerprint: "",
      datasetId: dataset.id,
      at,
      cable,
      voltageDrop,
      breaker,
      grounding,
      motor,
      pfc,
    },
  }
  next.committed!.fingerprint = circuitFingerprint(next, dataset.id)
  return next
}

export function touchProject(project: Project, now = new Date().toISOString()): Project {
  return { ...project, updatedAt: now }
}

export function loadSummary(circuit: Circuit): string {
  const cable = circuit.cable
  if (cable.loadMode === "current" && cable.currentA != null) return `${cable.currentA.toFixed(2)} A`
  if (cable.loadMode === "kw" && cable.powerKw != null) return `${cable.powerKw.toFixed(2)} kW`
  if (cable.loadMode === "kva" && cable.powerKva != null) return `${cable.powerKva.toFixed(2)} kVA`
  return "ยังไม่กรอกโหลด"
}
