export type UnitSystem = "SI" | "US"

export type Phases = 1 | 3

export type Insulation = "PVC" | "XLPE"

export type CoreKind = "single" | "multi"

export type ConductorMaterial = "Cu" | "Al"

export type CheckStatus = "pass" | "fail" | "unchecked" | "missing-data" | "not-applicable"

export type CheckBasis = "physics" | "user-input" | "dataset-table" | "model-estimate" | "none"

export type Check = {
  id: string
  title: string
  status: CheckStatus
  statusLabel?: string
  summary: string
  formula: string
  substitution: string
  reason: string
  basis: CheckBasis
  reference: TraceRef | null
}

export type TraceRef = {
  datasetId: string
  tableId: string
  rowId: string
  title: string
  category: LibraryCategory
}

export type LibraryCategory =
  | "cable-types"
  | "ampacity"
  | "factors"
  | "resistance"
  | "breakers"
  | "service"
  | "grounding"
  | "motor-protection"

export type DatasetKind = "sample" | "imported" | "reference"

export type InstallationMethod = {
  id: string
  group: 1 | 2 | 3 | 4 | 5 | 6 | 7
  name: string
  summary: string
  medium: "air" | "ground"
  referenceTempC: number
  soilNote: string | null
  variants: MethodVariant[]
}

export type MethodVariant = {
  id: string
  name: string
  trayType: string
  cover: string
  arrangement: string
  spacing: string
}

export type CableTypeRow = {
  id: string
  tableId: string
  name: string
  insulation: Insulation
  cores: CoreKind
  conductor: ConductorMaterial
  typicalUse: string
  standardMention: string
  conditions: string
}

export type AmpacityRow = {
  id: string
  tableId: string
  methodId: string
  variantId: string
  insulation: Insulation
  cores: CoreKind
  conductor: "Cu"
  loadedConductors: number
  sizeMm2: number
  itAmps: number
  conditions: string
}

export type TempFactorRow = {
  id: string
  tableId: string
  medium: "air" | "ground"
  insulation: Insulation
  tempC: number
  factor: number
  conditions: string
}

export type GroupFactorRow = {
  id: string
  tableId: string
  methodId: string
  variantId: string
  circuits: number
  factor: number
  arrangement: string
  spacing: string
  conditions: string
}

export type ResistanceRow = {
  id: string
  tableId: string
  material: ConductorMaterial
  sizeMm2: number
  r20OhmPerKm: number
  conditions: string
}

export type BreakerFamily = "MCB" | "MCCB" | "ACB" | "fuse"

export type BreakerRatingRow = {
  id: string
  tableId: string
  family: BreakerFamily
  inAmps: number
  icuKa: number
  icuKind: "Icu" | "Icn"
  voltageV: number
  poles: string
  conditions: string
}

export type ServiceLimitRow = {
  id: string
  tableId: string
  utility: "MEA" | "PEA"
  meterLabel: string
  maxDeviceA: number
  maxLoadA: number | null
  minServiceMm2: number
  conditions: string
}

export type MinConductorRow = {
  id: string
  tableId: string
  role: "branch" | "feeder" | "service"
  minMm2: number
  conditions: string
}

export type GroundingRow = {
  id: string
  tableId: string
  role: "equipment" | "electrode"
  upTo: number
  cuMm2: number
  conditions: string
}

export type MotorProtectionRow = {
  id: string
  tableId: string
  motorType: string
  startMethod: "dol" | "star-delta" | "soft" | "vfd"
  device: "fuse" | "breaker"
  codeLetter: string
  percentOfFlc: number
  conditions: string
}

export type Dataset = {
  id: string
  name: string
  edition: string
  editionCode: string
  kind: DatasetKind
  userClaimsVerified: boolean
  source: string
  licenseNote: string
  dataStatus: string
  rightsStatus: string
  fetchedAt: string | null
  installationMethods: InstallationMethod[]
  sizeSeriesMm2: number[]
  cableTypes: CableTypeRow[]
  ampacity: AmpacityRow[]
  temperatureFactors: TempFactorRow[]
  groupingFactors: GroupFactorRow[]
  maxResistance: ResistanceRow[]
  breakerRatings: BreakerRatingRow[]
  contactorRatingsA: number[]
  serviceLimits: ServiceLimitRow[]
  minConductors: MinConductorRow[]
  groundingConductors: GroundingRow[]
  motorProtection: MotorProtectionRow[]
}

export type CableSizingInput = {
  phases: Phases
  voltageV: number
  voltageKind: "LN" | "LL"
  loadMode: "current" | "kw" | "kva"
  currentA: number | null
  powerKw: number | null
  powerKva: number | null
  powerFactor: number | null
  insulation: Insulation
  cores: CoreKind
  loadedConductors: number
  methodId: string
  variantId: string
  ambientC: number
  circuitsInGroup: number
  thermalInsulation: boolean
  checkAmpacity: boolean
  checkVoltageDrop: boolean
  lengthM: number | null
  vdPowerFactor: number | null
  vdLimitPct: number | null
  conductorTempC: number | null
  reactanceOhmPerKm: number | null
  reactanceIsAssumption: boolean
  useTabulatedResistance: boolean
  insulatorLayout?: "vertical" | "horizontal"
  buriedCircuits?: number | null
  buriedSpacing?: string | null
  trayType?: "perforated" | "perforated-vertical" | "ladder" | "solid" | null
  trayArrangement?: "touching" | "trefoil" | "spaced" | null
  trayCovered?: boolean
  circuitsPerTray?: number | null
  trayCount?: number | null
  trayWidelySpaced?: boolean
}

export type SizeRole = "previous" | "recommended" | "next"

export type SizeEvaluation = {
  sizeMm2: number
  itAmps: number | null
  ca: number | null
  cg: number | null
  izAmps: number | null
  vdVolts: number | null
  vdPct: number | null
  ampacity: CheckStatus
  voltageDrop: CheckStatus
  reason: string
  ampacityDetail: string
  voltageDetail: string
}

export type SizeComparisonRow = SizeEvaluation & { role: SizeRole }

export type CableSizingResult = {
  datasetId: string
  datasetLabel: string
  sampleData: boolean
  ibA: number | null
  voltageBasis: string
  recommendedSizeMm2: number | null
  comparison: SizeComparisonRow[]
  evaluated: SizeEvaluation[]
  checks: Check[]
  overall: CheckStatus
  soilNote: string | null
  medium: "air" | "ground" | null
}

export type VoltageDropInput = {
  phases: Phases
  material: ConductorMaterial
  sizeMm2: number | null
  lengthM: number | null
  currentA: number | null
  powerFactor: number | null
  conductorTempC: number | null
  reactanceOhmPerKm: number | null
  reactanceIsAssumption: boolean
  sendVoltageV: number | null
  voltageKind: "LN" | "LL"
  limitPct: number | null
  upstreamDropV: number | null
  useTabulatedResistance: boolean
  insulation?: Insulation
  cores?: CoreKind
  methodId?: string
  trayArrangement?: CableSizingInput["trayArrangement"]
  ampacityStatus: CheckStatus | null
  ibA: number | null
  izA: number | null
}

export type VoltageDropResult = {
  datasetId: string | null
  sampleData: boolean
  resistanceOhmPerM: number | null
  resistanceNote: string
  sectionDropV: number | null
  sectionDropPct: number | null
  cumulativeDropV: number | null
  cumulativeDropPct: number | null
  receivingVoltageV: number | null
  minimumSizeMm2: number | null
  minimumSizeAmpacity: CheckStatus
  checks: Check[]
  overall: CheckStatus
}

export type BreakerChoices = {
  role: "branch" | "feeder" | "service"
  family: BreakerFamily
  selectedInA: number | null
  iscKa: number | null
  deviceIcuKa?: number | null
  seriesId?: "iec-mcb" | "iec-mccb" | "nec"
  multiOutlet?: boolean
  industrial?: boolean
  utility: "MEA" | "PEA" | null
  meterRowId: string | null
  loadA: number | null
}

export type BreakerResult = {
  datasetId: string
  sampleData: boolean
  inA: number | null
  icuKa: number | null
  icuKind: string | null
  deviceVoltageV: number | null
  checks: Check[]
  overall: CheckStatus
}

export type GroundingChoices = {
  parallelPerPhase: number
  faultCurrentA: number | null
  faultTimeS: number | null
  kOverride: number | null
  thetaInitialC: number | null
  thetaFinalC: number | null
  soilResistivityOhmM: number | null
  rodLengthM: number | null
  rodDiameterM: number | null
  maxRodOhm: number | null
  upsizeWithPhase: boolean
  phaseMinimumMm2: number | null
  material: ConductorMaterial
}

export type GroundingInput = GroundingChoices & {
  deviceInA: number | null
  phaseSizeMm2: number | null
  lengthM: number | null
  isMotorCircuit: boolean
  insulation: Insulation
  systemVoltageV: number | null
  phases: Phases
}

export type GroundingResult = {
  datasetId: string
  sampleData: boolean
  equipmentMm2: number | null
  electrodeMm2: number | null
  adiabaticMm2: number | null
  kValue: number | null
  rodOhm: number | null
  checks: Check[]
  overall: CheckStatus
}

export type MotorUnit = {
  id: string
  name: string
  phases: Phases
  voltageV: number
  flcSource: "nameplate" | "estimated"
  nameplateFlcA: number | null
  powerKw: number | null
  powerHp: number | null
  efficiency: number | null
  powerFactor: number | null
  startMethod: "dol" | "star-delta" | "soft" | "vfd"
  codeLetter: string
  motorType: string
}

export type MotorCircuitInput = {
  motors: MotorUnit[]
  mode: "single" | "feeder"
  feederFactor: number | null
  overloadPercent: number | null
  overloadLocation: "line" | "phase"
  device: "fuse" | "breaker"
  conductorFactor: number | null
  contactorSelectedA: number | null
  insulation: Insulation
  cores: CoreKind
  loadedConductors: number
  methodId: string
  variantId: string
  ambientC: number
  circuitsInGroup: number
  lengthM: number | null
  vdLimitPct: number | null
  checkVoltageDrop: boolean
  conductorTempC: number | null
  reactanceOhmPerKm: number | null
  reactanceIsAssumption: boolean
  voltageV: number
  phases: Phases
  useTabulatedResistance: boolean
}

export type MotorBranch = {
  motorId: string
  name: string
  flcA: number | null
  flcSourceLabel: string
  formula: string
  substitution: string
  overloadA: number | null
  phaseCurrentA: number | null
  scMaxA: number | null
  scDeviceA: number | null
  mainContactorA: number | null
  starContactorA: number | null
  deltaContactorA: number | null
  equipmentGroundMm2: number | null
  checks: Check[]
}

export type MotorResult = {
  datasetId: string
  sampleData: boolean
  designCurrentA: number | null
  designCurrentSource: string
  recommendedCableMm2: number | null
  branches: MotorBranch[]
  checks: Check[]
  overall: CheckStatus
  starDelta: boolean
}

export type PfcInput = {
  powerKw: number | null
  pfNow: number | null
  pfTarget: number | null
  voltageV: number | null
  phases: Phases
  stepKvar: number | null
  detunePercent: number | null
  capacitorRatedVoltageV: number | null
  currentMultiplier: number | null
  currentMultiplierIsAssumption: boolean
  monthlyKwh: number | null
  rateBahtPerKvarh: number | null
  billNote: string
  sizeCable: boolean
  insulation: Insulation
  cores: CoreKind
  loadedConductors: number
  methodId: string
  variantId: string
  ambientC: number
  circuitsInGroup: number
  lengthM: number | null
  conductorTempC: number | null
  useTabulatedResistance: boolean
  device: "fuse" | "breaker"
}

export type PfcResult = {
  datasetId: string
  sampleData: boolean
  requiredKvar: number | null
  steps: number | null
  installedKvar: number | null
  pfAfter: number | null
  leading: boolean
  capacitorVoltageMinV: number | null
  nameplateKvar: number | null
  designCurrentA: number | null
  cableMm2: number | null
  switchA: number | null
  monthlySavingBaht: number | null
  assumptions: string[]
  checks: Check[]
  overall: CheckStatus
}

export type CircuitKind = "general" | "motor" | "capacitor"

export type Circuit = {
  id: string
  name: string
  number: string
  from: string
  to: string
  kind: CircuitKind
  cable: CableSizingInput
  breaker: BreakerChoices
  grounding: GroundingChoices
  upstreamDropV: number | null
  motor: MotorCircuitInput | null
  pfc: PfcInput | null
  committed: CommittedResults | null
}

export type CommittedResults = {
  fingerprint: string
  datasetId: string
  at: string
  cable: CableSizingResult
  voltageDrop: VoltageDropResult
  breaker: BreakerResult
  grounding: GroundingResult
  motor: MotorResult | null
  pfc: PfcResult | null
}

export type Project = {
  id: string
  name: string
  note: string
  datasetId: string
  createdAt: string
  updatedAt: string
  circuits: Circuit[]
}
