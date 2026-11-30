import type { Dataset } from "./types.ts"

/**
 * วสท. 2564 is preferred only when an imported dataset of that edition
 * carries the user's attestation. Bundled tables never claim to be วสท.
 * 2556 stays a separate edition code so its rows cannot satisfy a 2564 lookup.
 */
export function chooseDefaultDataset(datasets: Dataset[]): Dataset {
  const attested2564 = datasets.find(
    (item) => item.kind === "imported" && item.editionCode === "eit-2564" && item.userClaimsVerified,
  )
  if (attested2564) return attested2564
  const reference2556 = datasets.find((item) => item.editionCode === "eit-2556")
  if (reference2556) return reference2556
  const sample = datasets.find((item) => item.kind === "sample")
  if (!sample) throw new Error("ไม่มีชุดข้อมูล")
  return sample
}

export function editionIsolated(dataset: Dataset): boolean {
  return dataset.editionCode === "sample" || dataset.editionCode === "eit-2556" || dataset.editionCode === "eit-2564"
}
