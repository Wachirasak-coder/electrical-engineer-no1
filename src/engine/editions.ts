import type { Dataset } from "./types.ts"

export const EIT2564_DATASET_ID = "eit-2564-standard"

/**
 * วสท. 2564 is the default: the bundled set is read from the attested PDF of
 * มาตรฐานการติดตั้งทางไฟฟ้าสำหรับประเทศไทย พ.ศ. 2564 (วสท. 022001-22).
 * An imported 2564 file the user attests to may replace it. วสท. 2556 stays a
 * separate edition code so its rows can never satisfy a 2564 lookup.
 */
export function chooseDefaultDataset(datasets: Dataset[]): Dataset {
  const bundled2564 = datasets.find((item) => item.id === EIT2564_DATASET_ID)
  if (bundled2564) return bundled2564
  const attested2564 = datasets.find(
    (item) => item.kind === "imported" && item.editionCode === "eit-2564" && item.userClaimsVerified,
  )
  if (attested2564) return attested2564
  const legacy2556 = datasets.find((item) => item.editionCode === "eit-2556")
  if (legacy2556) return legacy2556
  const sample = datasets.find((item) => item.kind === "sample")
  if (!sample) throw new Error("ไม่มีชุดข้อมูล")
  return sample
}

export function editionIsolated(dataset: Dataset): boolean {
  return dataset.editionCode === "sample" || dataset.editionCode === "eit-2556" || dataset.editionCode === "eit-2564"
}
