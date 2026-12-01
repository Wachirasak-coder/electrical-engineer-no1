import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { SAMPLE_DATASET } from "../data/sample.ts"
import { defaultGrounding } from "../domain/defaults.ts"
import { REFERENCE_DATASET } from "./eit2556.ts"
import { EIT2564_DATASET, EIT2564_ID, eit2564Tables, vdLookup2564 } from "./eit2564.ts"
import { sizeBreaker } from "./breaker.ts"
import { sizeCable } from "./cable.ts"
import { calculateCircuit, circuitFingerprint, isFresh } from "./circuit.ts"
import { chooseDefaultDataset } from "./editions.ts"
import { sizeReason } from "./format.ts"
import { sizeGrounding } from "./grounding.ts"
import { findAmpacity, findGroupFactor } from "./lookup.ts"
import { sizeMotor } from "./motor.ts"
import { adiabaticK, resistancePerMeterFromResistivity, singleRodResistanceOhm } from "./physics.ts"
import { sizePowerFactor } from "./pfc.ts"
import type { CableSizingInput, Circuit, Dataset, MotorCircuitInput, PfcInput } from "./types.ts"
import { cToF, fToC, ftToM, lengthFromSi, lengthToSi, mToFt } from "./units.ts"
import { evaluateVoltageDrop } from "./voltageDrop.ts"

function referenceInput(over: Partial<CableSizingInput> = {}): CableSizingInput {
  return cable({
    methodId: "g2",
    cores: "single",
    loadedConductors: 3,
    currentA: 100,
    ambientC: 40,
    circuitsInGroup: 1,
    checkAmpacity: true,
    checkVoltageDrop: true,
    lengthM: 50,
    vdPowerFactor: 0.85,
    vdLimitPct: 3,
    conductorTempC: 70,
    reactanceOhmPerKm: 0.08,
    reactanceIsAssumption: true,
    ...over,
  })
}

function cable(over: Partial<CableSizingInput> = {}): CableSizingInput {
  return {
    phases: 3,
    voltageV: 400,
    voltageKind: "LL",
    loadMode: "current",
    currentA: 32,
    powerKw: null,
    powerKva: null,
    powerFactor: null,
    insulation: "PVC",
    cores: "multi",
    loadedConductors: 3,
    methodId: "g1-wall-conduit",
    variantId: "",
    ambientC: 40,
    circuitsInGroup: 1,
    thermalInsulation: false,
    checkAmpacity: true,
    checkVoltageDrop: false,
    lengthM: null,
    vdPowerFactor: null,
    vdLimitPct: null,
    conductorTempC: null,
    reactanceOhmPerKm: null,
    reactanceIsAssumption: false,
    useTabulatedResistance: false,
    ...over,
  }
}

describe("physics constants", () => {
  it("matches the hand value for copper resistance and three-phase drop at 20 °C", () => {
    const r = resistancePerMeterFromResistivity("Cu", 10, 20)
    expect(r).toBeCloseTo(0.0017241, 8)
    const result = evaluateVoltageDrop(
      {
        phases: 3,
        material: "Cu",
        sizeMm2: 10,
        lengthM: 50,
        currentA: 100,
        powerFactor: 1,
        conductorTempC: 20,
        reactanceOhmPerKm: 0,
        reactanceIsAssumption: false,
        sendVoltageV: 400,
        voltageKind: "LL",
        limitPct: 5,
        upstreamDropV: null,
        useTabulatedResistance: false,
        ampacityStatus: null,
        ibA: 100,
        izA: null,
      },
      null,
    )
    expect(result.sectionDropV).toBeCloseTo(14.931143986647506, 6)
    expect(result.sectionDropPct).toBeCloseTo(3.7327859966618764, 6)
    expect(result.checks.find((item) => item.id === "ampacity-link")?.status).toBe("unchecked")
  })

  it("uses factor 2 for single phase and separates upstream drop", () => {
    const result = evaluateVoltageDrop(
      {
        phases: 1,
        material: "Cu",
        sizeMm2: 10,
        lengthM: 50,
        currentA: 100,
        powerFactor: 1,
        conductorTempC: 20,
        reactanceOhmPerKm: 0,
        reactanceIsAssumption: false,
        sendVoltageV: 230,
        voltageKind: "LN",
        limitPct: 5,
        upstreamDropV: 2,
        useTabulatedResistance: false,
        ampacityStatus: "fail",
        ibA: 100,
        izA: 80,
      },
      null,
    )
    expect(result.sectionDropV).toBeCloseTo(17.241, 3)
    expect(result.cumulativeDropV).toBeCloseTo(19.241, 3)
    expect(result.receivingVoltageV).toBeCloseTo(210.759, 3)
    expect(result.checks.find((item) => item.id === "ampacity-link")?.status).toBe("fail")
    expect(result.checks.find((item) => item.id === "voltage-drop")?.status).toBe("fail")
  })

  it("raises copper resistance at 70 °C with alpha 0.00393", () => {
    const r20 = resistancePerMeterFromResistivity("Cu", 10, 20)
    const r70 = resistancePerMeterFromResistivity("Cu", 10, 70)
    expect(r70).toBeCloseTo(r20 * (1 + 0.00393 * 50), 10)
  })

  it("computes adiabatic k near the published copper and aluminium models", () => {
    expect(adiabaticK("Cu", 70, 160)).toBeCloseTo(114.83612782557213, 6)
    expect(adiabaticK("Cu", 90, 250)).toBeCloseTo(142.8740484573606, 6)
    expect(adiabaticK("Al", 70, 160)).toBeCloseTo(76.08665307588869, 6)
  })

  it("estimates a single rod without claiming a measurement", () => {
    expect(singleRodResistanceOhm(100, 2.4, 0.016)).toBeCloseTo(40.38607634263391, 6)
  })
})

describe("units", () => {
  it("round-trips metres and degrees without touching cable size", () => {
    expect(ftToM(mToFt(12.5))).toBeCloseTo(12.5, 10)
    expect(fToC(cToF(40))).toBeCloseTo(40, 10)
    const shown = mToFt(30)
    expect(lengthToSi(shown, "US")).toBeCloseTo(30, 9)
    expect(lengthFromSi(30, "US")).toBeCloseTo(shown, 9)
    const input = cable({ lengthM: 30 })
    expect(input.insulation).toBe("PVC")
    expect(SAMPLE_DATASET.sizeSeriesMm2.includes(10)).toBe(true)
    expect(SAMPLE_DATASET.editionCode).toBe("sample")
  })
})

describe("cable sizing on the sample dataset", () => {
  it("locks a sample ampacity cell and selects the boundary size", () => {
    const row = findAmpacity(SAMPLE_DATASET, {
      methodId: "g1-wall-conduit",
      variantId: "",
      insulation: "PVC",
      cores: "multi",
      loadedConductors: 3,
      sizeMm2: 10,
    })
    expect(row?.itAmps).toBe(37)
    const exact = sizeCable(cable({ currentA: 37, checkVoltageDrop: false }), SAMPLE_DATASET)
    expect(exact.recommendedSizeMm2).toBe(10)
    expect(exact.overall).toBe("pass")
    const over = sizeCable(cable({ currentA: 37.01, checkVoltageDrop: false }), SAMPLE_DATASET)
    expect(over.recommendedSizeMm2).toBe(16)
  })

  it("explains a previous size that carries current but misses the drop limit", () => {
    const result = sizeCable(
      cable({
        currentA: 1,
        checkVoltageDrop: true,
        lengthM: 400,
        vdPowerFactor: 1,
        vdLimitPct: 1,
        conductorTempC: 20,
        reactanceOhmPerKm: 0,
      }),
      SAMPLE_DATASET,
    )
    expect(result.recommendedSizeMm2).toBe(4)
    const previous = result.comparison.find((row) => row.role === "previous")
    expect(previous?.sizeMm2).toBe(2.5)
    expect(previous?.ampacity).toBe("pass")
    expect(previous?.voltageDrop).toBe("fail")
    expect(previous?.reason).toBe("ขนาดก่อนหน้ารับกระแสได้ แต่แรงดันตกเกินเกณฑ์")
  })

  it("switches buried runs to ground temperature and keeps the soil note", () => {
    const result = sizeCable(cable({ methodId: "g7-direct-buried", ambientC: 40, currentA: 20 }), SAMPLE_DATASET)
    expect(result.medium).toBe("ground")
    expect(result.soilNote).toContain("30")
    const chosen = result.evaluated.find((row) => row.sizeMm2 === result.recommendedSizeMm2)
    expect(chosen?.ca).toBeCloseTo(0.9, 5)
  })

  it("does not invent a thermal-insulation factor", () => {
    const result = sizeCable(cable({ thermalInsulation: true }), SAMPLE_DATASET)
    expect(result.recommendedSizeMm2).toBeNull()
    expect(result.overall).toBe("missing-data")
    expect(result.checks.some((item) => item.summary.includes("ฉนวนความร้อน"))).toBe(true)
  })

  it("reports missing ampacity instead of a pass when the conductor count is absent", () => {
    const result = sizeCable(cable({ loadedConductors: 4 }), SAMPLE_DATASET)
    expect(result.recommendedSizeMm2).toBeNull()
    expect(result.overall).toBe("missing-data")
    expect(result.checks.every((item) => item.status !== "pass" || item.id === "ib")).toBe(true)
  })

  it("computes Ib from kilowatts on a stated voltage basis", () => {
    const three = sizeCable(cable({ loadMode: "kw", currentA: null, powerKw: 10, powerFactor: 0.9, checkAmpacity: false }), SAMPLE_DATASET)
    expect(three.ibA).toBeCloseTo(10000 / (Math.sqrt(3) * 400 * 0.9), 6)
    expect(three.voltageBasis).toContain("L–L")
    const one = sizeCable(
      cable({
        phases: 1,
        voltageKind: "LN",
        voltageV: 230,
        loadMode: "kw",
        currentA: null,
        powerKw: 5,
        powerFactor: 1,
        loadedConductors: 2,
        checkAmpacity: false,
      }),
      SAMPLE_DATASET,
    )
    expect(one.ibA).toBeCloseTo(5000 / 230, 6)
    expect(one.voltageBasis).toContain("L–N")
  })
})

describe("breaker", () => {
  it("keeps current coordination separate from an unchecked breaking rating", () => {
    const result = sizeBreaker(
      {
        role: "branch",
        family: "MCB",
        selectedInA: null,
        iscKa: null,
        utility: null,
        meterRowId: null,
        loadA: null,
        ibA: 32,
        izA: 37,
        cableSizeMm2: 10,
        phases: 3,
        voltageV: 400,
      },
      SAMPLE_DATASET,
    )
    expect(result.inA).toBe(32)
    expect(result.checks.find((item) => item.id === "coordination")?.status).toBe("pass")
    expect(result.checks.find((item) => item.id === "breaking")?.status).toBe("unchecked")
    expect(result.overall).not.toBe("pass")
  })

  it("fails coordination on the boundary just below the device rating", () => {
    const pass = sizeBreaker(
      {
        role: "branch",
        family: "MCB",
        selectedInA: 32,
        iscKa: 5,
        utility: null,
        meterRowId: null,
        loadA: null,
        ibA: 32,
        izA: 32,
        cableSizeMm2: 10,
        phases: 3,
        voltageV: 400,
      },
      SAMPLE_DATASET,
    )
    expect(pass.checks.find((item) => item.id === "coordination")?.status).toBe("pass")
    expect(pass.checks.find((item) => item.id === "breaking")?.status).toBe("pass")
    const fail = sizeBreaker(
      {
        role: "branch",
        family: "MCB",
        selectedInA: 32,
        iscKa: null,
        utility: null,
        meterRowId: null,
        loadA: null,
        ibA: 32,
        izA: 31.9,
        cableSizeMm2: 10,
        phases: 3,
        voltageV: 400,
      },
      SAMPLE_DATASET,
    )
    expect(fail.checks.find((item) => item.id === "coordination")?.status).toBe("fail")
    expect(fail.checks.find((item) => item.id === "breaking")?.status).toBe("unchecked")
  })

  it("checks a sample service row without treating it as a utility rule", () => {
    const result = sizeBreaker(
      {
        role: "service",
        family: "MCCB",
        selectedInA: 80,
        iscKa: null,
        utility: "MEA",
        meterRowId: "sample-mea-b",
        loadA: 70,
        ibA: 70,
        izA: 100,
        cableSizeMm2: 25,
        phases: 3,
        voltageV: 400,
      },
      SAMPLE_DATASET,
    )
    const service = result.checks.find((item) => item.id === "service")
    expect(service?.status).toBe("pass")
    expect(service?.reference?.tableId).toBe("sample-service-limits")
    expect(service?.summary).toContain("ตัวอย่าง")
  })
})

describe("cross tool", () => {
  it("fails the same breaker after grouping lowers Iz", () => {
    const loose = sizeCable(cable({ currentA: 32, circuitsInGroup: 1 }), SAMPLE_DATASET)
    const tight = sizeCable(cable({ currentA: 32, circuitsInGroup: 8 }), SAMPLE_DATASET)
    expect(loose.recommendedSizeMm2).toBe(10)
    const izLoose = loose.evaluated.find((row) => row.sizeMm2 === 10)?.izAmps
    const izTight = tight.evaluated.find((row) => row.sizeMm2 === 10)?.izAmps
    expect(izLoose).toBe(37)
    expect(izTight).toBeLessThan(32)
    const group = findGroupFactor(SAMPLE_DATASET, "g1-wall-conduit", "", 8)
    expect(group?.factor).toBe(0.58)
    const first = sizeBreaker(
      {
        role: "branch",
        family: "MCB",
        selectedInA: 32,
        iscKa: null,
        utility: null,
        meterRowId: null,
        loadA: null,
        ibA: 32,
        izA: izLoose ?? null,
        cableSizeMm2: 10,
        phases: 3,
        voltageV: 400,
      },
      SAMPLE_DATASET,
    )
    const second = sizeBreaker(
      {
        role: "branch",
        family: "MCB",
        selectedInA: 32,
        iscKa: null,
        utility: null,
        meterRowId: null,
        loadA: null,
        ibA: 32,
        izA: izTight ?? null,
        cableSizeMm2: 10,
        phases: 3,
        voltageV: 400,
      },
      SAMPLE_DATASET,
    )
    expect(first.checks.find((item) => item.id === "coordination")?.status).toBe("pass")
    expect(second.checks.find((item) => item.id === "coordination")?.status).toBe("fail")
    const looseCircuit = calculateCircuit(makeCircuit(cable({ currentA: 32, circuitsInGroup: 1 })), SAMPLE_DATASET)
    const tightCircuit = calculateCircuit(makeCircuit(cable({ currentA: 32, circuitsInGroup: 8 })), SAMPLE_DATASET)
    expect(looseCircuit.committed?.cable.recommendedSizeMm2).toBe(10)
    expect(tightCircuit.committed?.cable.recommendedSizeMm2).toBeGreaterThan(10)
    expect(looseCircuit.committed?.breaker.checks.find((item) => item.id === "coordination")?.substitution).not.toBe(
      tightCircuit.committed?.breaker.checks.find((item) => item.id === "coordination")?.substitution,
    )
    expect(isFresh(tightCircuit, SAMPLE_DATASET.id)).toBe(true)
    const edited: Circuit = {
      ...tightCircuit,
      cable: { ...tightCircuit.cable, circuitsInGroup: 1 },
    }
    expect(isFresh(edited, SAMPLE_DATASET.id)).toBe(false)
    expect(circuitFingerprint(edited, SAMPLE_DATASET.id)).not.toBe(tightCircuit.committed?.fingerprint)
  })
})

describe("grounding motor and power factor", () => {
  it("sizes grounding from the sample table and the adiabatic model", () => {
    const result = sizeGrounding(
      {
        parallelPerPhase: 2,
        faultCurrentA: 5000,
        faultTimeS: 0.1,
        kOverride: null,
        thetaInitialC: 70,
        thetaFinalC: 160,
        soilResistivityOhmM: 100,
        rodLengthM: 2.4,
        rodDiameterM: 0.016,
        maxRodOhm: null,
        upsizeWithPhase: false,
        phaseMinimumMm2: null,
        material: "Cu",
        deviceInA: 32,
        phaseSizeMm2: 10,
        lengthM: 40,
        isMotorCircuit: true,
        insulation: "PVC",
        systemVoltageV: 400,
        phases: 3,
      },
      SAMPLE_DATASET,
    )
    expect(result.equipmentMm2).toBe(4)
    expect(result.electrodeMm2).toBe(6)
    expect(result.adiabaticMm2).toBeCloseTo(13.768653297730715, 4)
    expect(result.checks.find((item) => item.id === "adiabatic")?.status).toBe("fail")
    expect(result.rodOhm).toBeCloseTo(40.38607634263391, 4)
    expect(result.checks.find((item) => item.id === "rod")?.reason).toContain("แบบจำลอง")
    expect(result.checks.find((item) => item.id === "loop")?.status).toBe("missing-data")
  })

  it("labels nameplate current and estimates another motor", () => {
    const result = sizeMotor(motorInput(), SAMPLE_DATASET)
    expect(result.branches[0]?.flcA).toBeCloseTo(28.301483783805185, 6)
    expect(result.branches[0]?.flcSourceLabel).toBe("ประมาณจากกำลัง")
    expect(result.branches[1]?.flcSourceLabel).toBe("จากป้ายชื่อ")
    expect(result.designCurrentA).toBeCloseTo(1.25 * 28.301483783805185 + 18, 5)
    expect(result.designCurrentSource).toContain("จากป้ายชื่อ")
    expect(result.designCurrentSource).toContain("ประมาณจากกำลัง")
    expect(result.starDelta).toBe(false)
  })

  it("splits star-delta currents between line and phase", () => {
    const input = motorInput()
    input.mode = "single"
    input.motors = [
      {
        ...input.motors[0]!,
        startMethod: "star-delta",
      },
    ]
    const result = sizeMotor(input, SAMPLE_DATASET)
    const branch = result.branches[0]!
    expect(branch.phaseCurrentA).toBeCloseTo((branch.flcA ?? 0) / Math.sqrt(3), 6)
    expect(branch.starContactorA).not.toBeNull()
    expect(result.starDelta).toBe(true)
  })

  it("computes kvar, steps, detuning and refuses a tariff when the bill is absent", () => {
    const result = sizePowerFactor(pfcInput(), SAMPLE_DATASET)
    expect(result.requiredKvar).toBeCloseTo(69.15199560415442, 4)
    expect(result.steps).toBe(7)
    expect(result.installedKvar).toBe(70)
    expect(result.pfAfter).toBeCloseTo(0.952367718309739, 4)
    expect(result.capacitorVoltageMinV).toBeCloseTo(430.10752688172045, 4)
    expect(result.checks.find((item) => item.id === "savings")?.summary).toContain("ผลทางไฟฟ้า")
    expect(result.monthlySavingBaht).toBeNull()
    const withBill = sizePowerFactor(pfcInput({ monthlyKwh: 10000, rateBahtPerKvarh: 0.5, billNote: "สมมติฐานทดสอบ" }), SAMPLE_DATASET)
    expect(withBill.monthlySavingBaht).not.toBeNull()
    expect(withBill.assumptions.some((item) => item.includes("บาท/kvarh"))).toBe(true)
    const leading = sizePowerFactor(pfcInput({ stepKvar: 60 }), SAMPLE_DATASET)
    expect(leading.leading).toBe(true)
    expect(leading.checks.find((item) => item.id === "steps")?.statusLabel).toContain("นำหน้า")
  })
})

describe("editions and reasons", () => {
  it("defaults to the bundled วสท. 2564 set and keeps 2556 as a separate edition", () => {
    expect(chooseDefaultDataset([EIT2564_DATASET, REFERENCE_DATASET]).id).toBe(EIT2564_ID)
    expect(chooseDefaultDataset([REFERENCE_DATASET, EIT2564_DATASET]).id).toBe(EIT2564_ID)
    expect(EIT2564_DATASET.editionCode).toBe("eit-2564")
    expect(REFERENCE_DATASET.editionCode).toBe("eit-2556")
    expect(EIT2564_DATASET.source).not.toMatch(/http/i)
    expect(REFERENCE_DATASET.source).not.toMatch(/http/i)
  })

  it("falls back to 2556 only when no 2564 set is present", () => {
    expect(chooseDefaultDataset([SAMPLE_DATASET]).editionCode).toBe("sample")
    const unverified = fixture("eit-2564", false)
    expect(chooseDefaultDataset([SAMPLE_DATASET, unverified]).editionCode).toBe("sample")
    expect(chooseDefaultDataset([SAMPLE_DATASET, REFERENCE_DATASET, unverified]).id).toBe("eit-2556-reference")
    const verified = fixture("eit-2564", true)
    expect(chooseDefaultDataset([REFERENCE_DATASET, verified]).editionCode).toBe("eit-2564")
    expect(REFERENCE_DATASET.ampacity.some((row) => row.tableId === "5-20" && row.itAmps === 117)).toBe(true)
  })

  it("builds the previous-size sentence from the two statuses", () => {
    expect(sizeReason("pass", "fail", "ขนาดก่อนหน้า")).toBe("ขนาดก่อนหน้ารับกระแสได้ แต่แรงดันตกเกินเกณฑ์")
  })
})

describe("legacy 2556 golden cases", () => {
  it("matches cable sizing for 100 A on group 2 including the voltage drop", () => {
    const result = sizeCable(referenceInput(), REFERENCE_DATASET)
    expect(result.recommendedSizeMm2).toBe(50)
    const chosen = result.evaluated.find((row) => row.sizeMm2 === 50)
    expect(chosen?.itAmps).toBe(117)
    expect(chosen?.izAmps).toBe(117)
    expect(chosen?.vdVolts).toBeCloseTo(3.7735436637364654, 6)
    expect(chosen?.vdPct).toBeCloseTo(0.9433859159341162, 6)
    expect(result.checks.find((item) => item.id === "selection")?.reference?.tableId).toBe("5-20")
  })

  it("upsizes from 10 mm² to 25 mm² when the drop governs, and explains the previous size", () => {
    const result = sizeCable(referenceInput({ cores: "multi", currentA: 40, lengthM: 200 }), REFERENCE_DATASET)
    expect(result.recommendedSizeMm2).toBe(25)
    const previous = result.comparison.find((row) => row.role === "previous")
    expect(previous?.sizeMm2).toBe(16)
    expect(previous?.ampacity).toBe("pass")
    expect(previous?.voltageDrop).toBe("fail")
    expect(previous?.reason).toBe("ขนาดก่อนหน้ารับกระแสได้ แต่แรงดันตกเกินเกณฑ์")
  })

  it("matches direct-buried grouping and a hotter air band", () => {
    const buried = sizeCable(
      referenceInput({
        methodId: "g6",
        cores: "multi",
        currentA: 80,
        ambientC: 30,
        checkVoltageDrop: false,
        buriedCircuits: 2,
        buriedSpacing: "touching",
      }),
      REFERENCE_DATASET,
    )
    expect(buried.recommendedSizeMm2).toBe(25)
    expect(buried.evaluated.find((row) => row.sizeMm2 === 25)?.izAmps).toBeCloseTo(96, 5)
    expect(buried.medium).toBe("ground")
    const hot = sizeCable(referenceInput({ cores: "multi", currentA: 40, ambientC: 45, checkVoltageDrop: false }), REFERENCE_DATASET)
    expect(hot.recommendedSizeMm2).toBe(16)
    expect(hot.evaluated.find((row) => row.sizeMm2 === 16)?.ca).toBeCloseTo(0.91, 5)
  })

  it("says data is missing when PVC has no air factor, instead of failing the cable", () => {
    const result = sizeCable(referenceInput({ ambientC: 65, checkVoltageDrop: false }), REFERENCE_DATASET)
    expect(result.recommendedSizeMm2).toBeNull()
    expect(result.overall).toBe("missing-data")
    expect(result.checks.some((item) => item.status === "fail")).toBe(false)
  })
})

describe("pdf font file", () => {
  it("keeps the bundled Thai font on disk for embedding", () => {
    const bytes = readFileSync(new URL("../assets/fonts/Sarabun-Regular.ttf", import.meta.url))
    expect(bytes.byteLength).toBeGreaterThan(80000)
  })
})

function fixture(editionCode: string, attested: boolean): Dataset {
  return {
    ...SAMPLE_DATASET,
    id: editionCode,
    kind: "imported",
    editionCode,
    edition: editionCode,
    userClaimsVerified: attested,
    source: "fixture",
    licenseNote: "ทดสอบการแยกฉบับ",
    ampacity: SAMPLE_DATASET.ampacity.slice(0, 1).map((row) => ({
      ...row,
      itAmps: editionCode === "eit-2564" ? 1 : 2,
      tableId: editionCode,
    })),
  }
}

function makeCircuit(input: CableSizingInput): Circuit {
  return {
    id: "c1",
    name: "วงจรทดสอบ",
    number: "1",
    from: "ตู้ MDB",
    to: "โหลด",
    kind: "general",
    cable: input,
    breaker: {
      role: "branch",
      family: "MCB",
      selectedInA: 32,
      iscKa: null,
      utility: null,
      meterRowId: null,
      loadA: null,
    },
    grounding: {
      parallelPerPhase: 1,
      faultCurrentA: null,
      faultTimeS: null,
      kOverride: null,
      thetaInitialC: null,
      thetaFinalC: null,
      soilResistivityOhmM: null,
      rodLengthM: null,
      rodDiameterM: null,
      maxRodOhm: null,
      upsizeWithPhase: false,
      phaseMinimumMm2: null,
      material: "Cu",
    },
    upstreamDropV: null,
    motor: null,
    pfc: null,
    committed: null,
  }
}

function motorInput(): MotorCircuitInput {
  return {
    motors: [
      {
        id: "m1",
        name: "ปั๊ม",
        phases: 3,
        voltageV: 400,
        flcSource: "estimated",
        nameplateFlcA: null,
        powerKw: 15,
        powerHp: null,
        efficiency: 0.9,
        powerFactor: 0.85,
        startMethod: "dol",
        codeLetter: "any",
        motorType: "induction-cage",
      },
      {
        id: "m2",
        name: "พัดลม",
        phases: 3,
        voltageV: 400,
        flcSource: "nameplate",
        nameplateFlcA: 18,
        powerKw: null,
        powerHp: null,
        efficiency: null,
        powerFactor: null,
        startMethod: "dol",
        codeLetter: "any",
        motorType: "induction-cage",
      },
    ],
    mode: "feeder",
    feederFactor: 1.25,
    overloadPercent: 115,
    overloadLocation: "line",
    device: "breaker",
    conductorFactor: 1.25,
    contactorSelectedA: null,
    insulation: "PVC",
    cores: "multi",
    loadedConductors: 3,
    methodId: "g1-wall-conduit",
    variantId: "",
    ambientC: 40,
    circuitsInGroup: 1,
    lengthM: 30,
    vdLimitPct: 5,
    checkVoltageDrop: false,
    conductorTempC: 70,
    reactanceOhmPerKm: null,
    reactanceIsAssumption: false,
    voltageV: 400,
    phases: 3,
    useTabulatedResistance: false,
  }
}

function pfcInput(over: Partial<PfcInput> = {}): PfcInput {
  return {
    powerKw: 100,
    pfNow: 0.7,
    pfTarget: 0.95,
    voltageV: 400,
    phases: 3,
    stepKvar: 10,
    detunePercent: 7,
    capacitorRatedVoltageV: 480,
    currentMultiplier: 1.3,
    currentMultiplierIsAssumption: true,
    monthlyKwh: null,
    rateBahtPerKvarh: null,
    billNote: "",
    sizeCable: false,
    insulation: "PVC",
    cores: "multi",
    loadedConductors: 3,
    methodId: "g1-wall-conduit",
    variantId: "",
    ambientC: 40,
    circuitsInGroup: 1,
    lengthM: 15,
    conductorTempC: 70,
    useTabulatedResistance: false,
    device: "breaker",
    ...over,
  }
}

describe("วสท. 2564 golden cases from the attached PDF", () => {
  it("reads table 5-20 group 2 and appendix ฐ.1 for 100 A on 50 mm²", () => {
    const result = sizeCable(referenceInput(), EIT2564_DATASET)
    expect(result.recommendedSizeMm2).toBe(50)
    const chosen = result.evaluated.find((row) => row.sizeMm2 === 50)
    expect(chosen?.itAmps).toBe(117)
    expect(chosen?.vdVolts).toBeCloseTo(4.25, 9) // 0.85 mV/A/m × 100 A × 50 m
    expect(chosen?.vdPct).toBeCloseTo(1.0625, 9)
    expect(result.checks.find((item) => item.id === "selection")?.reference?.tableId).toBe("5-20")
  })

  it("upsizes multicore 40 A at 200 m to 25 mm² using ฐ.2 (1.5 mV/A/m)", () => {
    const result = sizeCable(referenceInput({ cores: "multi", currentA: 40, lengthM: 200 }), EIT2564_DATASET)
    expect(result.recommendedSizeMm2).toBe(25)
    const previous = result.comparison.find((row) => row.role === "previous")
    expect(previous?.sizeMm2).toBe(16)
    expect(previous?.ampacity).toBe("pass")
    expect(previous?.voltageDrop).toBe("fail")
  })

  it("applies 5-8, 5-23 with 5-45, and 5-43 factors", () => {
    const grouped = sizeCable(referenceInput({ circuitsInGroup: 3, checkVoltageDrop: false }), EIT2564_DATASET)
    expect(grouped.recommendedSizeMm2).toBe(70)
    expect(grouped.evaluated.find((row) => row.sizeMm2 === 50)?.cg).toBeCloseTo(0.7, 9)
    const buried = sizeCable(referenceInput({ methodId: "g6", cores: "multi", currentA: 80, ambientC: 30, checkVoltageDrop: false, buriedCircuits: 2, buriedSpacing: "touching" }), EIT2564_DATASET)
    expect(buried.recommendedSizeMm2).toBe(25)
    expect(buried.evaluated.find((row) => row.sizeMm2 === 25)?.izAmps).toBeCloseTo(96, 9) // 128 × 0.75
    const hot = sizeCable(referenceInput({ cores: "multi", currentA: 40, ambientC: 45, checkVoltageDrop: false }), EIT2564_DATASET)
    expect(hot.recommendedSizeMm2).toBe(16)
    expect(hot.evaluated.find((row) => row.sizeMm2 === 16)?.ca).toBeCloseTo(0.91, 9)
  })

  it("marks missing data instead of inventing a PVC factor above 60 °C", () => {
    const result = sizeCable(referenceInput({ ambientC: 65, checkVoltageDrop: false }), EIT2564_DATASET)
    expect(result.recommendedSizeMm2).toBeNull()
    expect(result.overall).toBe("missing-data")
  })

  it("keeps PDF values that differ from 2556 and leaves absent tables empty", () => {
    const t = eit2564Tables()
    expect(t.t5_31.columns.single_2c[t.sizesMm2.indexOf(185)]).toBe(279)
    expect(t.t5_43.PVC[6]).toBe(0.91)
    expect(t.mcbRatingsA.values).toEqual([6, 8, 10, 13, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125])
    expect(EIT2564_DATASET.maxResistance).toEqual([])
    expect(EIT2564_DATASET.contactorRatingsA).toEqual([])
    expect(EIT2564_DATASET.serviceLimits.filter((row) => row.utility === "PEA").every((row) => row.maxLoadA == null)).toBe(true)
    const vd = vdLookup2564({ phases: 3, insulation: "PVC", cores: "single", methodId: "g2", trayArrangement: null }, 50)
    expect(vd.ok && vd.mv).toBe(0.85)
  })

  it("uses table 4-2 for equipment grounding and 6-3 for motor short-circuit protection", () => {
    const ground = sizeGrounding({ ...defaultGrounding(), deviceInA: 32, phaseSizeMm2: 10, lengthM: 20, isMotorCircuit: false, insulation: "PVC", systemVoltageV: 400, phases: 3 }, EIT2564_DATASET)
    expect(ground.equipmentMm2).toBe(4)
    const cage = EIT2564_DATASET.motorProtection.find((row) => row.motorType === "squirrel-cage" && row.startMethod === "dol" && row.device === "breaker")
    expect(cage?.percentOfFlc).toBe(250)
    expect(cage?.tableId).toBe("6-3")
  })
})
