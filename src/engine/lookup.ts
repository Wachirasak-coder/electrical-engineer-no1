import type {
  AmpacityRow,
  Dataset,
  GroupFactorRow,
  Insulation,
  LibraryCategory,
  ResistanceRow,
  TempFactorRow,
  TraceRef,
} from "./types.ts"

export function datasetLabel(dataset: Dataset): string {
  return dataset.kind === "sample" ? `${dataset.name} (ข้อมูลตัวอย่าง)` : `${dataset.name} ฉบับ ${dataset.edition}`
}

export function refOf(dataset: Dataset, tableId: string, rowId: string, title: string, category: LibraryCategory): TraceRef {
  return { datasetId: dataset.id, tableId, rowId, title, category }
}

export function findAmpacity(
  dataset: Dataset,
  query: {
    methodId: string
    variantId: string
    insulation: Insulation
    cores: "single" | "multi"
    loadedConductors: number
    sizeMm2: number
  },
): AmpacityRow | null {
  return (
    dataset.ampacity.find(
      (row) =>
        row.methodId === query.methodId &&
        row.variantId === query.variantId &&
        row.insulation === query.insulation &&
        row.cores === query.cores &&
        row.conductor === "Cu" &&
        row.loadedConductors === query.loadedConductors &&
        row.sizeMm2 === query.sizeMm2,
    ) ?? null
  )
}

export function findTempFactor(
  dataset: Dataset,
  medium: "air" | "ground",
  insulation: Insulation,
  tempC: number,
): TempFactorRow | null {
  return (
    dataset.temperatureFactors.find(
      (row) => row.medium === medium && row.insulation === insulation && row.tempC === tempC,
    ) ?? null
  )
}

export function findGroupFactor(
  dataset: Dataset,
  methodId: string,
  variantId: string,
  circuits: number,
): GroupFactorRow | null {
  return (
    dataset.groupingFactors.find(
      (row) => row.methodId === methodId && row.variantId === variantId && row.circuits === circuits,
    ) ?? null
  )
}

export function findResistance(dataset: Dataset, material: "Cu" | "Al", sizeMm2: number): ResistanceRow | null {
  return dataset.maxResistance.find((row) => row.material === material && row.sizeMm2 === sizeMm2) ?? null
}

export function smallestUpTo<T extends { upTo: number }>(rows: T[], value: number): T | null {
  const sorted = rows.filter((row) => row.upTo + 1e-9 >= value).sort((a, b) => a.upTo - b.upTo)
  return sorted[0] ?? null
}
