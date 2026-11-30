import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { REFERENCE_DATASET } from "../engine/eit2556.ts"
import { chooseDefaultDataset } from "../engine/editions.ts"
import type { Dataset, Project, UnitSystem } from "../engine/types.ts"
import { parseDataset } from "../data/parseDataset.ts"

const PROJECTS_KEY = "ee1-projects-v1"
const PREFS_KEY = "ee1-prefs-v1"

type Prefs = { unitSystem: UnitSystem; datasetId: string }

type StoreValue = {
  ready: boolean
  unitSystem: UnitSystem
  setUnitSystem: (value: UnitSystem) => void
  dataset: Dataset
  datasets: Dataset[]
  importDataset: (raw: unknown) => { ok: true } | { ok: false; errors: string[] }
  projects: Project[]
  saveProject: (project: Project) => void
  deleteProject: (id: string) => void
}

const StoreContext = createContext<StoreValue | null>(null)

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [unitSystem, setUnitSystem] = useState<UnitSystem>("SI")
  const [extraDatasets, setExtraDatasets] = useState<Dataset[]>([])
  const [datasetId, setDatasetId] = useState(REFERENCE_DATASET.id)
  const [projects, setProjects] = useState<Project[]>([])

  useEffect(() => {
    const prefs = readJson<Prefs>(PREFS_KEY)
    const saved = readJson<Project[]>(PROJECTS_KEY) ?? []
    const imported = readJson<Dataset[]>("ee1-datasets-v1") ?? []
    setProjects(saved)
    setExtraDatasets(imported)
    if (prefs?.unitSystem) setUnitSystem(prefs.unitSystem)
    if (prefs?.datasetId) setDatasetId(prefs.datasetId)
    setReady(true)
  }, [])

  const datasets = useMemo(() => [REFERENCE_DATASET, ...extraDatasets], [extraDatasets])
  const dataset = datasets.find((item) => item.id === datasetId) ?? chooseDefaultDataset(datasets)

  useEffect(() => {
    if (!ready) return
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects))
    localStorage.setItem(PREFS_KEY, JSON.stringify({ unitSystem, datasetId: dataset.id }))
    localStorage.setItem("ee1-datasets-v1", JSON.stringify(extraDatasets))
  }, [ready, projects, unitSystem, dataset.id, extraDatasets])

  const value: StoreValue = {
    ready,
    unitSystem,
    setUnitSystem,
    dataset,
    datasets,
    importDataset(raw) {
      const parsed = parseDataset(raw)
      if (!parsed.ok) return parsed
      setExtraDatasets((current) => [...current.filter((item) => item.id !== parsed.dataset.id), parsed.dataset])
      setDatasetId(parsed.dataset.id)
      return { ok: true }
    },
    projects,
    saveProject(project) {
      setProjects((current) => {
        const next = current.some((item) => item.id === project.id)
          ? current.map((item) => (item.id === project.id ? project : item))
          : [project, ...current]
        return next
      })
    },
    deleteProject(id) {
      setProjects((current) => current.filter((item) => item.id !== id))
    },
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext)
  if (!value) throw new Error("store")
  return value
}
