import type {
  BreakerChoices,
  CableSizingInput,
  Circuit,
  GroundingChoices,
  MotorCircuitInput,
  PfcInput,
  Project,
  VoltageDropInput,
} from "../engine/types.ts"

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function defaultCable(): CableSizingInput {
  return {
    phases: 3,
    voltageV: 400,
    voltageKind: "LL",
    loadMode: "current",
    currentA: 100,
    powerKw: null,
    powerKva: null,
    powerFactor: 0.85,
    insulation: "PVC",
    cores: "single",
    loadedConductors: 3,
    methodId: "g2",
    variantId: "",
    ambientC: 40,
    circuitsInGroup: 1,
    thermalInsulation: false,
    checkAmpacity: true,
    checkVoltageDrop: true,
    lengthM: 50,
    vdPowerFactor: 0.85,
    vdLimitPct: 3,
    conductorTempC: 70,
    reactanceOhmPerKm: 0.08,
    reactanceIsAssumption: true,
    useTabulatedResistance: true,
    insulatorLayout: "horizontal",
    buriedCircuits: 1,
    buriedSpacing: "touching",
    trayType: "ladder",
    trayArrangement: "touching",
    trayCovered: false,
    circuitsPerTray: 1,
    trayCount: 1,
    trayWidelySpaced: false,
  }
}

export function defaultBreaker(): BreakerChoices {
  return {
    role: "branch",
    family: "MCB",
    selectedInA: null,
    iscKa: null,
    deviceIcuKa: null,
    seriesId: "iec-mcb",
    multiOutlet: false,
    industrial: false,
    utility: null,
    meterRowId: null,
    loadA: null,
  }
}

export function defaultGrounding(): GroundingChoices {
  return {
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
  }
}

export function defaultMotor(): MotorCircuitInput {
  return {
    motors: [
      {
        id: uid("m"),
        name: "มอเตอร์ 1",
        phases: 3,
        voltageV: 400,
        flcSource: "estimated",
        nameplateFlcA: null,
        powerKw: 15,
        powerHp: null,
        efficiency: 0.9,
        powerFactor: 0.85,
        startMethod: "dol",
        codeLetter: "fv-none",
        motorType: "induction-cage",
      },
    ],
    mode: "single",
    feederFactor: 1.25,
    overloadPercent: 115,
    overloadLocation: "line",
    device: "breaker",
    conductorFactor: 1.25,
    contactorSelectedA: null,
    insulation: "PVC",
    cores: "single",
    loadedConductors: 3,
    methodId: "g2",
    variantId: "",
    ambientC: 40,
    circuitsInGroup: 1,
    lengthM: 30,
    vdLimitPct: 3,
    checkVoltageDrop: false,
    conductorTempC: 70,
    reactanceOhmPerKm: 0.08,
    reactanceIsAssumption: true,
    voltageV: 400,
    phases: 3,
    useTabulatedResistance: true,
  }
}

export function defaultPfc(): PfcInput {
  return {
    powerKw: 100,
    pfNow: 0.7,
    pfTarget: 0.95,
    voltageV: 400,
    phases: 3,
    stepKvar: 10,
    detunePercent: null,
    capacitorRatedVoltageV: 400,
    currentMultiplier: 1.35,
    currentMultiplierIsAssumption: true,
    monthlyKwh: null,
    rateBahtPerKvarh: null,
    billNote: "",
    sizeCable: true,
    insulation: "PVC",
    cores: "single",
    loadedConductors: 3,
    methodId: "g2",
    variantId: "",
    ambientC: 40,
    circuitsInGroup: 1,
    lengthM: 15,
    conductorTempC: 70,
    useTabulatedResistance: true,
    device: "breaker",
  }
}

export function defaultVoltageDrop(): VoltageDropInput {
  return {
    phases: 3,
    material: "Cu",
    sizeMm2: 50,
    lengthM: 50,
    currentA: 100,
    powerFactor: 0.85,
    conductorTempC: 70,
    reactanceOhmPerKm: 0.08,
    reactanceIsAssumption: true,
    sendVoltageV: 400,
    voltageKind: "LL",
    limitPct: 3,
    upstreamDropV: null,
    useTabulatedResistance: true,
    ampacityStatus: null,
    ibA: 100,
    izA: null,
  }
}

export function createCircuit(index: number): Circuit {
  return {
    id: uid("c"),
    name: `วงจร ${index}`,
    number: String(index),
    from: "ตู้ต้นทาง",
    to: "โหลด",
    kind: "general",
    cable: defaultCable(),
    breaker: defaultBreaker(),
    grounding: defaultGrounding(),
    upstreamDropV: null,
    motor: null,
    pfc: null,
    committed: null,
  }
}

export function createProject(name: string, datasetId: string): Project {
  return {
    id: uid("p"),
    name,
    note: "",
    datasetId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    circuits: [createCircuit(1)],
  }
}
