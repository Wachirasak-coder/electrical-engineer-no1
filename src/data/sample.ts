import type {
  AmpacityRow,
  Dataset,
  GroupFactorRow,
  InstallationMethod,
  Insulation,
  MethodVariant,
  TempFactorRow,
} from "../engine/types.ts"

const SAMPLE_NOTE = "ข้อมูลตัวอย่าง สร้างขึ้นเพื่อทดลองเครื่องคำนวณ ไม่ใช่ตาราง วสท. IEC มอก. กฟน. หรือ กฟภ."

const SIZES = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300]

const PROFILES = {
  open: [1, 0.92, 0.85, 0.8, 0.76, 0.73, 0.7, 0.68],
  touch: [1, 0.86, 0.78, 0.72, 0.68, 0.64, 0.61, 0.58],
  cover: [1, 0.8, 0.7, 0.64, 0.6, 0.56, 0.53, 0.5],
} as const

type Profile = keyof typeof PROFILES

type VariantSeed = MethodVariant & { ampacityFactor: number; profile: Profile }

type MethodSeed = {
  id: string
  group: 1 | 2 | 3 | 4 | 5 | 6 | 7
  name: string
  summary: string
  medium: "air" | "ground"
  referenceTempC: number
  soilNote: string | null
  ampacityFactor: number
  profile: Profile
  variants: VariantSeed[]
}

const METHODS: MethodSeed[] = [
  {
    id: "g1-wall-conduit",
    group: 1,
    name: "ท่อฝังผนัง",
    summary: "สายร้อยในท่อที่ฝังอยู่ในผนังก่อหรือคอนกรีต",
    medium: "air",
    referenceTempC: 40,
    soilNote: null,
    ampacityFactor: 1,
    profile: "touch",
    variants: [],
  },
  {
    id: "g2-clipped",
    group: 2,
    name: "เกาะผนัง",
    summary: "สายยึดชิดพื้นผิวโดยตรง ไม่มีท่อหุ้ม",
    medium: "air",
    referenceTempC: 40,
    soilNote: null,
    ampacityFactor: 1.08,
    profile: "open",
    variants: [],
  },
  {
    id: "g3-insulator",
    group: 3,
    name: "ลูกถ้วย",
    summary: "สายพาดบนลูกถ้วย อากาศล้อมรอบตัวนำ",
    medium: "air",
    referenceTempC: 40,
    soilNote: null,
    ampacityFactor: 1.15,
    profile: "open",
    variants: [
      variant("spaced", "ลูกถ้วย ระยะห่าง", "", "", "ห่างกัน", "หนึ่งเส้นผ่านศูนย์กลาง", 1.15, "open"),
      variant("touching", "ลูกถ้วย ชิดกัน", "", "", "ชิดกัน", "สัมผัส", 1.05, "touch"),
    ],
  },
  {
    id: "g4-tray",
    group: 4,
    name: "รางสาย",
    summary: "สายวางบนราง ผลขึ้นกับชนิดราง ฝาปิด และการจัดวาง",
    medium: "air",
    referenceTempC: 40,
    soilNote: null,
    ampacityFactor: 1,
    profile: "open",
    variants: [
      variant("ladder-open", "รางบันได ไม่มีฝา", "บันได", "ไม่มีฝา", "ชั้นเดียว", "ห่าง", 1.12, "open"),
      variant("perforated-open", "รางรูพรุน ไม่มีฝา", "รูพรุน", "ไม่มีฝา", "ชิดกัน", "สัมผัส", 1.04, "touch"),
      variant("solid-covered", "รางทึบ มีฝา", "พื้นทึบ", "มีฝา", "ชิดกัน", "สัมผัส", 0.88, "cover"),
    ],
  },
  {
    id: "g5-duct",
    group: 5,
    name: "ช่องเดินสาย",
    summary: "สายอยู่ในช่องปิดที่อากาศถ่ายเทได้น้อย",
    medium: "air",
    referenceTempC: 40,
    soilNote: null,
    ampacityFactor: 0.95,
    profile: "touch",
    variants: [],
  },
  {
    id: "g6-buried-duct",
    group: 6,
    name: "ท่อฝังดิน",
    summary: "สายร้อยในท่อที่ฝังอยู่ในดิน",
    medium: "ground",
    referenceTempC: 30,
    soilNote: "ข้อมูลตัวอย่าง: อุณหภูมิอ้างอิงของดิน 30 °C ไม่ได้ระบุความต้านทานความร้อนของดินตามตารางมาตรฐาน",
    ampacityFactor: 0.86,
    profile: "touch",
    variants: [],
  },
  {
    id: "g7-direct-buried",
    group: 7,
    name: "ฝังดินโดยตรง",
    summary: "เปลือกสายสัมผัสดินโดยตรง",
    medium: "ground",
    referenceTempC: 30,
    soilNote: "ข้อมูลตัวอย่าง: ดินอุณหภูมิอ้างอิง 30 °C การจัดกลุ่มใช้จำนวนวงจรในร่องเดียวกัน",
    ampacityFactor: 0.78,
    profile: "cover",
    variants: [],
  },
]

function variant(
  id: string,
  name: string,
  trayType: string,
  cover: string,
  arrangement: string,
  spacing: string,
  ampacityFactor: number,
  profile: Profile,
): VariantSeed {
  return { id, name, trayType, cover, arrangement, spacing, ampacityFactor, profile }
}

function syntheticIt(size: number, factor: number, insulation: Insulation, loaded: 2 | 3, cores: "single" | "multi"): number {
  const insulationFactor = insulation === "XLPE" ? 1.16 : 1
  const loadFactor = loaded === 2 ? 1.08 : 1
  const coreFactor = cores === "single" ? 1.03 : 1
  const base = 6 + 8.5 * Math.pow(size, 0.56)
  return Math.round(base * factor * insulationFactor * loadFactor * coreFactor)
}

function installationMethods(): InstallationMethod[] {
  return METHODS.map((method) => ({
    id: method.id,
    group: method.group,
    name: method.name,
    summary: method.summary,
    medium: method.medium,
    referenceTempC: method.referenceTempC,
    soilNote: method.soilNote,
    variants: method.variants.map((item) => ({
      id: item.id,
      name: item.name,
      trayType: item.trayType,
      cover: item.cover,
      arrangement: item.arrangement,
      spacing: item.spacing,
    })),
  }))
}

function targetsOf(method: MethodSeed): Array<{ variantId: string; factor: number; profile: Profile; arrangement: string; spacing: string }> {
  if (method.variants.length === 0) {
    return [{ variantId: "", factor: method.ampacityFactor, profile: method.profile, arrangement: "", spacing: "" }]
  }
  return method.variants.map((item) => ({
    variantId: item.id,
    factor: item.ampacityFactor,
    profile: item.profile,
    arrangement: item.arrangement,
    spacing: item.spacing,
  }))
}

function buildAmpacity(): AmpacityRow[] {
  const rows: AmpacityRow[] = []
  for (const method of METHODS) {
    for (const target of targetsOf(method)) {
      for (const insulation of ["PVC", "XLPE"] as const) {
        for (const cores of ["single", "multi"] as const) {
          for (const loaded of [2, 3] as const) {
            for (const size of SIZES) {
              rows.push({
                id: `${method.id}|${target.variantId}|${insulation}|${cores}|${loaded}|${size}`,
                tableId: "sample-ampacity",
                methodId: method.id,
                variantId: target.variantId,
                insulation,
                cores,
                conductor: "Cu",
                loadedConductors: loaded,
                sizeMm2: size,
                itAmps: syntheticIt(size, target.factor, insulation, loaded, cores),
                conditions: `${SAMPLE_NOTE} วิธี ${method.name} ฉนวน ${insulation} แกน${cores === "single" ? "เดี่ยว" : "หลายแกน"} ตัวนำที่มีกระแส ${loaded} เส้น`,
              })
            }
          }
        }
      }
    }
  }
  return rows
}

function buildTemps(): TempFactorRow[] {
  const rows: TempFactorRow[] = []
  for (const medium of ["air", "ground"] as const) {
    const base = medium === "air" ? 40 : 30
    for (let temp = base - 20; temp <= base + 20; temp += 5) {
      const steps = (temp - base) / 5
      const factor = Math.round((1 - steps * 0.05) * 100) / 100
      for (const insulation of ["PVC", "XLPE"] as const) {
        rows.push({
          id: `${medium}|${insulation}|${temp}`,
          tableId: "sample-temp-factor",
          medium,
          insulation,
          tempC: temp,
          factor,
          conditions: `${SAMPLE_NOTE} เส้นตรง 0.05 ต่อ 5 °C จากฐาน ${base} °C ใช้ตัวเลขเดียวกันทั้ง PVC และ XLPE ซึ่งไม่ใช่พฤติกรรมของตารางมาตรฐาน`,
        })
      }
    }
  }
  return rows
}

function buildGroups(): GroupFactorRow[] {
  const rows: GroupFactorRow[] = []
  for (const method of METHODS) {
    for (const target of targetsOf(method)) {
      PROFILES[target.profile].forEach((factor, index) => {
        rows.push({
          id: `${method.id}|${target.variantId}|${index + 1}`,
          tableId: "sample-group-factor",
          methodId: method.id,
          variantId: target.variantId,
          circuits: index + 1,
          factor,
          arrangement: target.arrangement,
          spacing: target.spacing,
          conditions: `${SAMPLE_NOTE} โปรไฟล์ ${target.profile} ไม่ได้คัดลอกตัวคูณจัดกลุ่มจากมาตรฐาน`,
        })
      })
    }
  }
  return rows
}

function ratings(family: Dataset["breakerRatings"][number]["family"], values: number[], icuKa: number, icuKind: "Icu" | "Icn") {
  return values.map((inAmps) => ({
    id: `${family}-${inAmps}`,
    tableId: "sample-breaker-ratings",
    family,
    inAmps,
    icuKa,
    icuKind,
    voltageV: 400,
    poles: "1 หรือ 3",
    conditions: `${SAMPLE_NOTE} แรงดันพิกัดสมมติ 400 V`,
  }))
}

export const SAMPLE_DATASET: Dataset = {
  id: "sample-demo",
  name: "ชุดสาธิตในตัวแอป",
  edition: "sample-1",
  editionCode: "sample",
  kind: "sample",
  userClaimsVerified: false,
  source: "สร้างในแอปเพื่อสาธิตขั้นตอนคำนวณเท่านั้น",
  licenseNote: "เผยแพร่พร้อมซอร์สของแอปนี้ได้เพราะไม่ใช่ตารางมาตรฐานที่มีลิขสิทธิ์ ห้ามนำไปใช้ออกแบบจริง",
  dataStatus: "ข้อมูลตัวอย่างที่สร้างขึ้น ไม่ใช่ค่าจากเว็บอ้างอิง",
  rightsStatus: "ใช้ได้เฉพาะทดสอบอัลกอริทึม",
  fetchedAt: null,
  installationMethods: installationMethods(),
  sizeSeriesMm2: SIZES,
  cableTypes: [
    {
      id: "sample-cu-pvc-single",
      tableId: "sample-cable-types",
      name: "ตัวอย่างสายทองแดงแกนเดี่ยว ฉนวน PVC",
      insulation: "PVC",
      cores: "single",
      conductor: "Cu",
      typicalUse: "ตัวอย่างงานเดินในท่อหรือบนรางเมื่อมีข้อมูลจริงมาแทน",
      standardMention: "โครงอ้างอิงชื่อมาตรฐาน มอก. สำหรับสายหุ้มฉนวนพีวีซี แถวนี้ไม่ใช่ตารางมาตรฐาน",
      conditions: SAMPLE_NOTE,
    },
    {
      id: "sample-cu-pvc-multi",
      tableId: "sample-cable-types",
      name: "ตัวอย่างสายทองแดงหลายแกน ฉนวน PVC",
      insulation: "PVC",
      cores: "multi",
      conductor: "Cu",
      typicalUse: "ตัวอย่างสายป้อนในอาคาร",
      standardMention: "โครงอ้างอิงชื่อมาตรฐาน มอก. แถวนี้ไม่ใช่ตารางมาตรฐาน",
      conditions: SAMPLE_NOTE,
    },
    {
      id: "sample-cu-xlpe-multi",
      tableId: "sample-cable-types",
      name: "ตัวอย่างสายทองแดงหลายแกน ฉนวน XLPE",
      insulation: "XLPE",
      cores: "multi",
      conductor: "Cu",
      typicalUse: "ตัวอย่างสายที่มีอุณหภูมิตัวนำใช้งานสูงกว่า PVC ในแบบจำลองนี้",
      standardMention: "โครงอ้างอิงชื่อสายหุ้มฉนวนครอสลิงก์ แถวนี้ไม่ใช่ตารางมาตรฐาน",
      conditions: SAMPLE_NOTE,
    },
  ],
  ampacity: buildAmpacity(),
  temperatureFactors: buildTemps(),
  groupingFactors: buildGroups(),
  maxResistance: [],
  breakerRatings: [
    ...ratings("MCB", [6, 10, 16, 20, 25, 32, 40, 50, 63], 6, "Icn"),
    ...ratings("MCCB", [16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250], 25, "Icu"),
    ...ratings("ACB", [400, 630, 800, 1000, 1250, 1600, 2000, 2500, 3200], 50, "Icu"),
    ...ratings("fuse", [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250], 50, "Icu"),
  ],
  contactorRatingsA: [9, 12, 18, 25, 32, 40, 50, 65, 80, 95, 115, 150, 185, 225, 265, 330],
  serviceLimits: [
    {
      id: "sample-mea-a",
      tableId: "sample-service-limits",
      utility: "MEA",
      meterLabel: "ตัวอย่างชุดมิเตอร์ A",
      maxDeviceA: 50,
      maxLoadA: 40,
      minServiceMm2: 10,
      conditions: SAMPLE_NOTE,
    },
    {
      id: "sample-mea-b",
      tableId: "sample-service-limits",
      utility: "MEA",
      meterLabel: "ตัวอย่างชุดมิเตอร์ B",
      maxDeviceA: 100,
      maxLoadA: 80,
      minServiceMm2: 25,
      conditions: SAMPLE_NOTE,
    },
    {
      id: "sample-pea-c",
      tableId: "sample-service-limits",
      utility: "PEA",
      meterLabel: "ตัวอย่างชุดมิเตอร์ C",
      maxDeviceA: 63,
      maxLoadA: 50,
      minServiceMm2: 16,
      conditions: SAMPLE_NOTE,
    },
  ],
  minConductors: [
    { id: "min-branch", tableId: "sample-min-conductor", role: "branch", minMm2: 2.5, conditions: SAMPLE_NOTE },
    { id: "min-feeder", tableId: "sample-min-conductor", role: "feeder", minMm2: 6, conditions: SAMPLE_NOTE },
    { id: "min-service", tableId: "sample-min-conductor", role: "service", minMm2: 10, conditions: SAMPLE_NOTE },
  ],
  groundingConductors: [
    ...[20, 40, 63, 100, 160, 250, 400, 630, 1000].map((upTo, index) => ({
      id: `egc-${upTo}`,
      tableId: "sample-egc",
      role: "equipment" as const,
      upTo,
      cuMm2: [2.5, 4, 6, 10, 16, 25, 35, 50, 70][index] ?? 70,
      conditions: SAMPLE_NOTE,
    })),
    ...[16, 35, 70, 120, 185, 300, 1000].map((upTo, index) => ({
      id: `gec-${upTo}`,
      tableId: "sample-gec",
      role: "electrode" as const,
      upTo,
      cuMm2: [4, 6, 10, 16, 25, 35, 50][index] ?? 50,
      conditions: SAMPLE_NOTE,
    })),
  ],
  motorProtection: [
    motorRow("cage-dol-breaker", "induction-cage", "dol", "breaker", "any", 250),
    motorRow("cage-dol-fuse", "induction-cage", "dol", "fuse", "any", 300),
    motorRow("cage-dol-breaker-eh", "induction-cage", "dol", "breaker", "E-H", 300),
    motorRow("cage-star-breaker", "induction-cage", "star-delta", "breaker", "any", 200),
    motorRow("cage-star-fuse", "induction-cage", "star-delta", "fuse", "any", 250),
    motorRow("cage-soft-breaker", "induction-cage", "soft", "breaker", "any", 200),
    motorRow("cage-vfd-breaker", "induction-cage", "vfd", "breaker", "any", 150),
  ],
}

function motorRow(
  id: string,
  motorType: string,
  startMethod: "dol" | "star-delta" | "soft" | "vfd",
  device: "fuse" | "breaker",
  codeLetter: string,
  percentOfFlc: number,
) {
  return {
    id,
    tableId: "sample-motor-protection",
    motorType,
    startMethod,
    device,
    codeLetter,
    percentOfFlc,
    conditions: SAMPLE_NOTE,
  }
}

export const SAMPLE_AMPS_NOTE = SAMPLE_NOTE
