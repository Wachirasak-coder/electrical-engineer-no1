import { Fragment, useMemo, useState } from "react"
import { Link, NavLink, Route, Routes, useNavigate, useParams, useSearchParams } from "react-router-dom"
import { STANDARDS } from "../data/standards.ts"
import { createCircuit, createProject, defaultBreaker, defaultCable, defaultGrounding, defaultMotor, defaultPfc, defaultVoltageDrop, uid } from "../domain/defaults.ts"
import { DATA_STATUS, RIGHTS_STATUS } from "../engine/eit2556.ts"
import { EIT2564_ID, eit2564LibraryRows, eit2564Tables } from "../engine/eit2564.ts"
import { fmt, stableStringify, statusLabel } from "../engine/format.ts"
import { sizeBreaker } from "../engine/breaker.ts"
import { sizeCable } from "../engine/cable.ts"
import { calculateCircuit, displayStatus, isFresh, loadSummary } from "../engine/circuit.ts"
import { sizeGrounding } from "../engine/grounding.ts"
import { sizeMotor } from "../engine/motor.ts"
import { sizePowerFactor } from "../engine/pfc.ts"
import { lengthFromSi, lengthToSi, lengthUnit, tempFromSi, tempToSi, tempUnit } from "../engine/units.ts"
import { evaluateVoltageDrop } from "../engine/voltageDrop.ts"
import type { CableSizingInput, Check, Circuit, Dataset, Project, UnitSystem } from "../engine/types.ts"
import fontUrl from "../assets/fonts/Sarabun-Regular.ttf"
import { loadFont, renderReportPdf, reportBlocks } from "../report/pdf.ts"
import { useStore } from "../state/store.tsx"

export function Shell() {
  const { dataset, datasets, setDatasetId } = useStore()
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          Electrical Engineer No.1
          <small>ออกแบบวงจรไฟฟ้า</small>
        </Link>
        <nav className="nav">
          <NavLink to="/" end>หน้าแรก</NavLink>
          <NavLink to="/calculator">คำนวณด่วน</NavLink>
          <NavLink to="/projects">โครงการของฉัน</NavLink>
          <NavLink to="/elecdata">คลังข้อมูล</NavLink>
          <NavLink to="/standards">มาตรฐาน</NavLink>
        </nav>
      </header>
      <div className="banner" data-testid="data-banner">
        <strong>{dataset.dataStatus || DATA_STATUS}</strong>
        <div>ฉบับ: {dataset.name}. ที่มาของตัวเลข: {dataset.source}. สิทธิ์: {dataset.rightsStatus || RIGHTS_STATUS}.</div>
        <label className="field edition-select">
          <span>ฉบับมาตรฐาน</span>
          <select aria-label="ฉบับมาตรฐาน" data-testid="edition-select" value={dataset.id} onChange={(event) => setDatasetId(event.target.value)}>
            {datasets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      </div>
      <main className="wrap">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/calculator" element={<CalculatorHome />} />
          <Route path="/calculator/cable-sizing" element={<CablePage />} />
          <Route path="/calculator/breaker" element={<BreakerPage />} />
          <Route path="/calculator/voltage-drop" element={<VoltagePage />} />
          <Route path="/calculator/grounding" element={<GroundPage />} />
          <Route path="/calculator/motor" element={<MotorPage />} />
          <Route path="/calculator/power-factor" element={<PfcPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/:projectId" element={<ProjectPage />} />
          <Route path="/projects/:projectId/circuits/:circuitId" element={<CircuitPage />} />
          <Route path="/elecdata" element={<LibraryPage />} />
          <Route path="/elecdata/:category" element={<LibraryPage />} />
          <Route path="/standards" element={<StandardsPage />} />
          <Route path="/standards/:id" element={<StandardsPage />} />
          <Route path="*" element={<p>ไม่พบหน้านี้</p>} />
        </Routes>
      </main>
    </>
  )
}

function Home() {
  return (
    <>
      <h1>ออกแบบวงจรแรงต่ำจากลิงก์ที่แชร์ได้</h1>
      <p>สำหรับวิศวกรไฟฟ้า ช่างไฟฟ้า ผู้รับเหมา และนักศึกษา เปิดเครื่องมือได้ทันทีบนมือถือ แท็บเล็ต และคอมพิวเตอร์ โดยไม่ต้องเข้าสู่ระบบ</p>
      <div className="home-choices">
        <Link className="choice" to="/calculator/cable-sizing"><strong>คำนวณด่วน</strong><p>เปิดขนาดสาย เบรกเกอร์ แรงดันตก สายดิน มอเตอร์ หรือตัวประกอบกำลังได้ทันที</p></Link>
        <Link className="choice" to="/projects"><strong>โครงการของฉัน</strong><p>ตารางวงจรในเครื่องนี้ กดแถวเพื่อออกแบบต่อ เพิ่มวงจรหรือทำสำเนาได้</p></Link>
      </div>
    </>
  )
}

const TOOLS = [
  ["/calculator/cable-sizing", "ขนาดสายไฟฟ้า", "เลือกขนาดจาก Ib หรือกำลัง แล้วตรวจแรงดันตก"],
  ["/calculator/breaker", "เบรกเกอร์และอุปกรณ์ป้องกัน", "ตรวจ Ib ≤ In ≤ Iz และแยกพิกัดตัดกระแส"],
  ["/calculator/voltage-drop", "แรงดันตก", "ความต้านทานตามอุณหภูมิและขนาดขั้นต่ำตามเกณฑ์"],
  ["/calculator/grounding", "สายดินและหลักดิน", "ตารางสายดิน ค่า adiabatic และแบบจำลองหลักดิน"],
  ["/calculator/motor", "วงจรมอเตอร์", "มอเตอร์เดี่ยวหรือสายป้อนหลายตัว"],
  ["/calculator/power-factor", "ปรับปรุงตัวประกอบกำลัง", "kvar สเต็ป รีแอกเตอร์ และสายชุดคาปาซิเตอร์"],
]

function CalculatorHome() {
  return (
    <>
      <h1>เครื่องมือคำนวณ</h1>
      <div className="home-choices">
        {TOOLS.map(([to, title, text]) => (
          <Link key={to} className="choice" to={to}><strong>{title}</strong><p>{text}</p></Link>
        ))}
      </div>
    </>
  )
}

function CablePage() {
  const { dataset, unitSystem, setUnitSystem, saveProject } = useStore()
  const navigate = useNavigate()
  const [input, setInput] = useState(defaultCable)
  const [result, setResult] = useState<ReturnType<typeof sizeCable> | null>(null)
  const [stamp, setStamp] = useState("")
  const fresh = result != null && stamp === stableStringify(input)
  const patch = (partial: Partial<CableSizingInput>) => setInput((current) => ({ ...current, ...partial }))
  return (
    <section>
      <h1>ขนาดสายไฟฟ้า</h1>
      <p>ฐานแรงดันตอนนี้คือ {input.phases === 1 ? "L–N" : "L–L"} {input.voltageV} V. {dataset.id === EIT2564_ID ? "แรงดันตกคิดจากตาราง ฐ.1–ฐ.4 (mV/A/m) ของ วสท. 2564 ช่อง รีแอกแตนซ์จึงไม่ใช้" : "รีแอกแตนซ์เริ่มที่ 0.08 Ω/km ตามชุดเดิม และแก้ได้"}</p>
      <div className="grid-2">
        <div className="card">
          <div className="form-grid">
            <Select label="ระบบ" value={String(input.phases)} onChange={(value) => patch(value === "1" ? { phases: 1, voltageKind: "LN", voltageV: 230, loadedConductors: 2 } : { phases: 3, voltageKind: "LL", voltageV: 400, loadedConductors: 3 })} options={[["3", "3 เฟสสมดุล"], ["1", "1 เฟส"]]} />
            <Select label="โหมดโหลด" value={input.loadMode} onChange={(value) => patch({ loadMode: value as CableSizingInput["loadMode"] })} options={[["current", "กรอก Ib"], ["kw", "จาก kW"], ["kva", "จาก kVA"]]} />
            {input.loadMode === "current" ? <NumberField label="Ib" unit="A" value={input.currentA} testId="ib" onChange={(currentA) => patch({ currentA })} /> : null}
            {input.loadMode === "kw" ? <NumberField label="กำลัง" unit="kW" value={input.powerKw} onChange={(powerKw) => patch({ powerKw })} /> : null}
            {input.loadMode === "kva" ? <NumberField label="กำลังปรากฏ" unit="kVA" value={input.powerKva} onChange={(powerKva) => patch({ powerKva })} /> : null}
            <NumberField label="แรงดัน" unit="V" value={input.voltageV} onChange={(voltageV) => patch({ voltageV: voltageV ?? 0 })} />
            <NumberField label="ตัวประกอบกำลัง" unit="" value={input.powerFactor} onChange={(powerFactor) => patch({ powerFactor, vdPowerFactor: powerFactor })} />
            <Select label="ฉนวน" value={input.insulation} onChange={(insulation) => patch({ insulation: insulation as "PVC" | "XLPE", conductorTempC: insulation === "PVC" ? 70 : 90 })} options={[["PVC", "PVC"], ["XLPE", "XLPE"]]} />
            <Select label="แกน" value={input.cores} onChange={(cores) => patch({ cores: cores as "single" | "multi" })} options={[["single", "แกนเดี่ยว"], ["multi", "หลายแกน"]]} />
            <NumberField label="ตัวนำที่มีกระแส" unit="เส้น" value={input.loadedConductors} onChange={(loadedConductors) => patch({ loadedConductors: loadedConductors ?? 0 })} />
            <Select label="วิธีติดตั้ง" value={input.methodId} onChange={(methodId) => patch({ methodId })} options={dataset.installationMethods.map((method) => [method.id, `${method.group} ${method.name}`])} />
            <TempField label={input.methodId === "g5" || input.methodId === "g6" ? "อุณหภูมิดิน" : "อุณหภูมิอากาศ"} celsius={input.ambientC} system={unitSystem} onChange={(ambientC) => patch({ ambientC })} />
            <NumberField label="จำนวนวงจรในกลุ่ม" unit="วงจร" value={input.circuitsInGroup} onChange={(circuitsInGroup) => patch({ circuitsInGroup: circuitsInGroup ?? 1 })} />
            <LengthField label="ระยะทางเที่ยวเดียว" meters={input.lengthM} system={unitSystem} testId="length" onChange={(lengthM) => patch({ lengthM })} />
            <NumberField label="เกณฑ์แรงดันตก" unit="%" value={input.vdLimitPct} onChange={(vdLimitPct) => patch({ vdLimitPct })} />
            {dataset.id === EIT2564_ID ? null : <NumberField label="รีแอกแตนซ์" unit="Ω/km" value={input.reactanceOhmPerKm} onChange={(reactanceOhmPerKm) => patch({ reactanceOhmPerKm, reactanceIsAssumption: false })} />}
          </div>
          {input.methodId === "g7" ? (
            <div className="form-grid">
              <Select label="ชนิดราง" value={input.trayType ?? "ladder"} onChange={(trayType) => patch({ trayType: trayType as CableSizingInput["trayType"] })} options={[["ladder", "บันได"], ["perforated", "รูพรุนแนวนอน"], ["perforated-vertical", "รูพรุนแนวตั้ง"], ["solid", "พื้นทึบ"]]} />
              <Select label="การจัดวาง" value={input.trayArrangement ?? "touching"} onChange={(trayArrangement) => patch({ trayArrangement: trayArrangement as CableSizingInput["trayArrangement"] })} options={[["touching", "ชิดกัน"], ["spaced", "เว้นระยะ"], ["trefoil", "สามเหลี่ยม"]]} />
              <label className="field"><span>ฝาปิด</span><input type="checkbox" checked={Boolean(input.trayCovered)} onChange={(event) => patch({ trayCovered: event.target.checked })} /></label>
            </div>
          ) : null}
          {(input.methodId === "g5" || input.methodId === "g6") ? (
            <div className="form-grid">
              <NumberField label="จำนวนวงจรในดิน" unit="วงจร" value={input.buriedCircuits ?? 1} onChange={(buriedCircuits) => patch({ buriedCircuits })} />
              <Select label="ระยะห่างในดิน" value={input.buriedSpacing ?? "touching"} onChange={(buriedSpacing) => patch({ buriedSpacing })} options={[["touching", "ชิดกัน"], ["one-diameter", "หนึ่งเส้นผ่านศูนย์กลาง"], ["125mm", "125 mm"], ["250mm", "250 mm"], ["500mm", "500 mm"]]} />
            </div>
          ) : null}
          <MethodArt methodId={input.methodId} />
          <div className="actions">
            <button className="btn primary" type="button" data-testid="calculate" onClick={() => { setResult(sizeCable(input, dataset)); setStamp(stableStringify(input)) }}>คำนวณ</button>
            <button className="btn" type="button" onClick={() => { setInput(defaultCable()); setResult(null) }}>ล้างค่า</button>
            <button className="btn" type="button" onClick={() => setUnitSystem(unitSystem === "SI" ? "US" : "SI")}>หน่วย {unitSystem}</button>
            <button className="btn" type="button" data-testid="save-project" onClick={() => { if (!fresh) return; const saved = calculateCircuit({ ...createCircuit(1), cable: input }, dataset); saveProject({ ...createProject("งานจากคำนวณด่วน", dataset.id), circuits: [saved] }) }}>บันทึก</button>
            <button className="btn" type="button" data-testid="send-to-breaker" onClick={() => sendBreaker(navigate, fresh ? result : null)}>ส่งไปตรวจเบรกเกอร์</button>
            <PdfButton projectName="คำนวณด่วน" circuit={fresh ? calculateCircuit({ ...createCircuit(1), cable: input }, dataset) : createCircuit(1)} dataset={dataset} />
          </div>
        </div>
        <ResultPanel fresh={fresh} result={result} />
      </div>
    </section>
  )
}

function ResultPanel({ fresh, result }: { fresh: boolean; result: ReturnType<typeof sizeCable> | null }) {
  if (!fresh || !result) return <div className="card" data-testid="result-state">{result ? "รอคำนวณใหม่" : "ยังไม่คำนวณ"}</div>
  return (
    <div className="card">
      <h2>ผล</h2>
      <p data-testid="recommended-size">ขนาดแนะนำ {result.recommendedSizeMm2 ?? "—"} mm²</p>
      <p className="num">Ib {fmt(result.ibA, 2)} A · {result.voltageBasis}</p>
      {result.soilNote ? <p>{result.soilNote}</p> : null}
      <div className="table-scroll">
        <table>
          <thead><tr><th>ขนาด</th><th className="num">It (A)</th><th className="num">Iz (A)</th><th className="num">ΔV (%)</th><th>เหตุผล</th></tr></thead>
          <tbody>
            {result.comparison.map((row) => (
              <tr key={row.role}><td>{row.role === "previous" ? "ก่อนหน้า" : row.role === "recommended" ? "แนะนำ" : "ถัดไป"} {row.sizeMm2}</td><td className="num">{fmt(row.itAmps, 2)}</td><td className="num">{fmt(row.izAmps, 2)}</td><td className="num">{fmt(row.vdPct, 2)}</td><td>{row.reason}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <CheckList checks={result.checks} />
    </div>
  )
}

function BreakerPage() {
  const { dataset } = useStore()
  const [params] = useSearchParams()
  const carry = readCarry()
  const [ib, setIb] = useState<number | null>(numberParam(params.get("ib")) ?? carry?.ibA ?? 100)
  const [iz, setIz] = useState<number | null>(numberParam(params.get("iz")) ?? carry?.izA ?? 117)
  const [size, setSize] = useState<number | null>(numberParam(params.get("size")) ?? carry?.sizeMm2 ?? 50)
  const [isc, setIsc] = useState<number | null>(null)
  const [icu, setIcu] = useState<number | null>(null)
  const [result, setResult] = useState<ReturnType<typeof sizeBreaker> | null>(null)
  const inputKey = `${ib}|${iz}|${size}|${isc}|${icu}`
  const [stamp, setStamp] = useState("")
  const fresh = result != null && stamp === inputKey
  return (
    <section>
      <h1>เบรกเกอร์และอุปกรณ์ป้องกัน</h1>
      <div className="card form-grid">
        <NumberField label="Ib" unit="A" value={ib} testId="breaker-ib" onChange={setIb} />
        <NumberField label="Iz" unit="A" value={iz} testId="breaker-iz" onChange={setIz} />
        <NumberField label="ขนาดสาย" unit="mm²" value={size} onChange={setSize} />
        <NumberField label="กระแสลัดวงจรคาดหมาย" unit="kA" value={isc} onChange={setIsc} />
        <NumberField label="พิกัดตัดกระแสของอุปกรณ์" unit="kA" value={icu} onChange={setIcu} />
      </div>
      <button className="btn primary" type="button" data-testid="breaker-calculate" onClick={() => {
        setResult(sizeBreaker({ ...defaultBreaker(), ibA: ib, izA: iz, cableSizeMm2: size, phases: 3, voltageV: 400, iscKa: isc, deviceIcuKa: icu }, dataset))
        setStamp(inputKey)
      }}>คำนวณ</button>
      <div className="card">
        {!fresh || !result ? <p>{result ? "รอคำนวณใหม่" : "ยังไม่คำนวณ"}</p> : (
          <>
            <p data-testid="breaker-in">In {fmt(result.inA, 0)} A</p>
            <CheckList checks={result.checks} />
          </>
        )}
      </div>
    </section>
  )
}

function VoltagePage() {
  const { dataset, unitSystem, setUnitSystem } = useStore()
  const [input, setInput] = useState(defaultVoltageDrop)
  const [result, setResult] = useState<ReturnType<typeof evaluateVoltageDrop> | null>(null)
  const [stamp, setStamp] = useState("")
  const fresh = result != null && stamp === stableStringify(input)
  return (
    <section>
      <h1>แรงดันตก</h1>
      <div className="card form-grid">
        <Select label="ระบบ" value={String(input.phases)} onChange={(value) => setInput({ ...input, phases: value === "1" ? 1 : 3, voltageKind: value === "1" ? "LN" : "LL" })} options={[["3", "3 เฟส"], ["1", "1 เฟส"]]} />
        <Select label="วัสดุ" value={input.material} onChange={(material) => setInput({ ...input, material: material as "Cu" | "Al" })} options={[["Cu", "ทองแดง"], ["Al", "อะลูมิเนียม"]]} />
        <NumberField label="ขนาดสาย" unit="mm²" value={input.sizeMm2} onChange={(sizeMm2) => setInput({ ...input, sizeMm2 })} />
        <NumberField label="กระแส" unit="A" value={input.currentA} onChange={(currentA) => setInput({ ...input, currentA })} />
        <LengthField label="ระยะทาง" meters={input.lengthM} system={unitSystem} onChange={(lengthM) => setInput({ ...input, lengthM })} />
        <NumberField label="แรงดันต้นทาง" unit="V" value={input.sendVoltageV} onChange={(sendVoltageV) => setInput({ ...input, sendVoltageV })} />
        <NumberField label="แรงดันตกต้นทาง" unit="V" value={input.upstreamDropV} onChange={(upstreamDropV) => setInput({ ...input, upstreamDropV })} />
        {dataset.id === EIT2564_ID ? (
          <>
            <Select label="ฉนวน" value={input.insulation ?? "PVC"} onChange={(insulation) => setInput({ ...input, insulation: insulation as "PVC" | "XLPE" })} options={[["PVC", "PVC (ฐ.1, ฐ.2)"], ["XLPE", "XLPE (ฐ.3, ฐ.4)"]]} />
            <Select label="แกน" value={input.cores ?? "single"} onChange={(cores) => setInput({ ...input, cores: cores as "single" | "multi" })} options={[["single", "แกนเดี่ยว"], ["multi", "หลายแกน"]]} />
            <Select label="วิธีติดตั้ง" value={input.methodId ?? "g2"} onChange={(methodId) => setInput({ ...input, methodId })} options={dataset.installationMethods.map((method) => [method.id, `${method.group} ${method.name}`])} />
            {(input.methodId ?? "g2") === "g7" ? <Select label="การจัดวางบนราง" value={input.trayArrangement ?? "touching"} onChange={(trayArrangement) => setInput({ ...input, trayArrangement: trayArrangement as "touching" | "trefoil" | "spaced" })} options={[["touching", "ชิดกัน"], ["trefoil", "สามเหลี่ยม"], ["spaced", "เว้นระยะ"]]} /> : null}
          </>
        ) : <TempField label="อุณหภูมิตัวนำ" celsius={input.conductorTempC ?? 70} system={unitSystem} onChange={(conductorTempC) => setInput({ ...input, conductorTempC })} />}
      </div>
      <div className="actions">
        <button className="btn primary" type="button" onClick={() => { setResult(evaluateVoltageDrop(input, dataset)); setStamp(stableStringify(input)) }}>คำนวณ</button>
        <button className="btn" type="button" onClick={() => setUnitSystem(unitSystem === "SI" ? "US" : "SI")}>หน่วย {unitSystem}</button>
      </div>
      <div className="card">
        {!fresh || !result ? <p>{result ? "รอคำนวณใหม่" : "ยังไม่คำนวณ"}</p> : (
          <>
            <p className="num" data-testid="vd-volts">ช่วงที่ตรวจ {fmt(result.sectionDropV, 2)} V ({fmt(result.sectionDropPct, 2)} %)</p>
            <p className="num">สะสมถึงปลายทาง {fmt(result.cumulativeDropV, 2)} V · แรงดันปลายทาง {fmt(result.receivingVoltageV, 2)} V</p>
            <p>ขนาดขั้นต่ำตามแรงดันตก {result.minimumSizeMm2 ?? "—"} mm² และพิกัดกระแสของขนาดนี้ยังไม่ได้ตรวจในเครื่องมือนี้</p>
            <p>{result.resistanceNote}</p>
            <CheckList checks={result.checks} />
          </>
        )}
      </div>
    </section>
  )
}

function GroundPage() {
  const { dataset } = useStore()
  const [device, setDevice] = useState<number | null>(32)
  const [phase, setPhase] = useState<number | null>(10)
  const [parallel, setParallel] = useState<number | null>(1)
  const [fault, setFault] = useState<number | null>(null)
  const [time, setTime] = useState<number | null>(null)
  const [soil, setSoil] = useState<number | null>(100)
  const [length, setLength] = useState<number | null>(2.4)
  const [diameter, setDiameter] = useState<number | null>(0.016)
  const [result, setResult] = useState<ReturnType<typeof sizeGrounding> | null>(null)
  return (
    <section>
      <h1>สายดินและหลักดิน</h1>
      <div className="card form-grid">
        <NumberField label="พิกัดอุปกรณ์" unit="A" value={device} onChange={setDevice} />
        <NumberField label="ขนาดตัวนำเฟส" unit="mm²" value={phase} onChange={setPhase} />
        <NumberField label="จำนวนสายขนานต่อเฟส" unit="เส้น" value={parallel} onChange={setParallel} />
        <NumberField label="กระแสผิดพร่อง" unit="A" value={fault} onChange={setFault} />
        <NumberField label="เวลาตัด" unit="s" value={time} onChange={setTime} />
        <NumberField label="ความต้านทานจำเพาะดิน" unit="Ω·m" value={soil} onChange={setSoil} />
        <NumberField label="ความยาวหลักดิน" unit="m" value={length} onChange={setLength} />
        <NumberField label="เส้นผ่านศูนย์กลางหลักดิน" unit="m" value={diameter} onChange={setDiameter} />
      </div>
      <button className="btn primary" type="button" onClick={() => setResult(sizeGrounding({ ...defaultGrounding(), deviceInA: device, phaseSizeMm2: phase, parallelPerPhase: parallel ?? 1, faultCurrentA: fault, faultTimeS: time, soilResistivityOhmM: soil, rodLengthM: length, rodDiameterM: diameter, lengthM: 20, isMotorCircuit: false, insulation: "PVC", systemVoltageV: 400, phases: 3 }, dataset))}>คำนวณ</button>
      {result ? <div className="card"><p>สายดินบริภัณฑ์ {fmt(result.equipmentMm2, 2)} mm² · สายต่อหลักดิน {fmt(result.electrodeMm2, 2)} mm² · adiabatic {fmt(result.adiabaticMm2, 2)} mm² · หลักดิน {fmt(result.rodOhm, 2)} Ω</p><CheckList checks={result.checks} /></div> : <p>ยังไม่คำนวณ</p>}
    </section>
  )
}

function MotorPage() {
  const { dataset } = useStore()
  const [input, setInput] = useState(defaultMotor)
  const [result, setResult] = useState<ReturnType<typeof sizeMotor> | null>(null)
  const motor = input.motors[0]
  return (
    <section>
      <h1>วงจรมอเตอร์</h1>
      {motor ? (
        <div className="card form-grid">
          <Select label="ที่มากระแส" value={motor.flcSource} onChange={(flcSource) => setInput({ ...input, motors: [{ ...motor, flcSource: flcSource as "nameplate" | "estimated" }] })} options={[["estimated", "ประมาณจากกำลัง"], ["nameplate", "จากป้ายชื่อ"]]} />
          <NumberField label="กำลังเอาต์พุต" unit="kW" value={motor.powerKw} onChange={(powerKw) => setInput({ ...input, motors: [{ ...motor, powerKw }] })} />
          <NumberField label="กระแสป้ายชื่อ" unit="A" value={motor.nameplateFlcA} onChange={(nameplateFlcA) => setInput({ ...input, motors: [{ ...motor, nameplateFlcA }] })} />
          <NumberField label="ประสิทธิภาพ" unit="" value={motor.efficiency} onChange={(efficiency) => setInput({ ...input, motors: [{ ...motor, efficiency }] })} />
          <Select label="การสตาร์ต" value={motor.startMethod} onChange={(startMethod) => setInput({ ...input, motors: [{ ...motor, startMethod: startMethod as typeof motor.startMethod }] })} options={[["dol", "ตรง"], ["star-delta", "สตาร์–เดลตา"], ["soft", "ซอฟต์สตาร์ต"], ["vfd", "อินเวอร์เตอร์"]]} />
          <Select label="ชนิดมอเตอร์ (แถวตารางป้องกันลัดวงจร)" value={motor.motorType} onChange={(motorType) => setInput({ ...input, motors: [{ ...motor, motorType, codeLetter: dataset.id === EIT2564_ID ? "any" : motorType }] })} options={motorTypeOptions(dataset)} />
          <NumberField label="ตั้งโอเวอร์โหลด" unit="% FLC" value={input.overloadPercent} onChange={(overloadPercent) => setInput({ ...input, overloadPercent })} />
          <Select label="โหมด" value={input.mode} onChange={(mode) => setInput({ ...input, mode: mode as "single" | "feeder" })} options={[["single", "มอเตอร์เดี่ยว"], ["feeder", "สายป้อนหลายมอเตอร์"]]} />
        </div>
      ) : null}
      {dataset.id === EIT2564_ID ? <p>โอเวอร์โหลดตามข้อ 6.3.12.1 ก) วสท. 2564 (มอเตอร์ขนาดเกิน 1 แรงม้า): ขนาดปรับตั้งไม่เกิน 125% ของพิกัดกระแสโหลดเต็มที่สำหรับมอเตอร์ที่มี service factor ไม่น้อยกว่า 1.15 หรืออุณหภูมิเพิ่มไม่เกิน 40 °C และไม่เกิน 100% สำหรับมอเตอร์อื่น ค่าเริ่มต้นจึงตั้ง 100%</p> : null}
      <button className="btn" type="button" onClick={() => setInput({ ...input, motors: [...input.motors, { ...defaultMotor().motors[0]!, id: `m-${input.motors.length + 1}`, name: `มอเตอร์ ${input.motors.length + 1}` }] })}>เพิ่มมอเตอร์</button>
      <button className="btn primary" type="button" onClick={() => setResult(sizeMotor(input, dataset))}>คำนวณ</button>
      {result ? (
        <div className="card">
          <p>{result.designCurrentSource}</p>
          <p>ขนาดสาย {result.recommendedCableMm2 ?? "—"} mm²</p>
          {result.starDelta ? <p>สตาร์–เดลตา: คอนแทคเตอร์หลักและเดลตาอิงกระแสเฟส FLC/√3 ส่วนคอนแทคเตอร์สตาร์ใช้ FLC/3 ตามชุดกฎของแอป</p> : null}
          <CheckList checks={result.checks.slice(0, 8)} />
        </div>
      ) : <p>ยังไม่คำนวณ</p>}
    </section>
  )
}

function PfcPage() {
  const { dataset } = useStore()
  const [input, setInput] = useState(defaultPfc)
  const [result, setResult] = useState<ReturnType<typeof sizePowerFactor> | null>(null)
  return (
    <section>
      <h1>ปรับปรุงตัวประกอบกำลัง</h1>
      <div className="card form-grid">
        <NumberField label="กำลังจริง" unit="kW" value={input.powerKw} onChange={(powerKw) => setInput({ ...input, powerKw })} />
        <NumberField label="PF ปัจจุบัน" unit="" value={input.pfNow} onChange={(pfNow) => setInput({ ...input, pfNow })} />
        <NumberField label="PF เป้าหมาย" unit="" value={input.pfTarget} onChange={(pfTarget) => setInput({ ...input, pfTarget })} />
        <NumberField label="ขนาดต่อสเต็ป" unit="kvar" value={input.stepKvar} onChange={(stepKvar) => setInput({ ...input, stepKvar })} />
        <NumberField label="ดีจูน" unit="%" value={input.detunePercent} onChange={(detunePercent) => setInput({ ...input, detunePercent })} />
        <NumberField label="แรงดันพิกัดคาปาซิเตอร์" unit="V" value={input.capacitorRatedVoltageV} onChange={(capacitorRatedVoltageV) => setInput({ ...input, capacitorRatedVoltageV })} />
        <NumberField label="ตัวคูณกระแสสาย" unit="เท่า" value={input.currentMultiplier} onChange={(currentMultiplier) => setInput({ ...input, currentMultiplier, currentMultiplierIsAssumption: false })} />
        <NumberField label="หน่วยพลังงานต่อเดือน" unit="kWh" value={input.monthlyKwh} onChange={(monthlyKwh) => setInput({ ...input, monthlyKwh })} />
        <NumberField label="อัตราที่กรอกเอง" unit="บาท/kvarh" value={input.rateBahtPerKvarh} onChange={(rateBahtPerKvarh) => setInput({ ...input, rateBahtPerKvarh })} />
      </div>
      <p>ถ้าไม่กรอกหน่วยพลังงานหรืออัตรา แอปจะแสดงเฉพาะผลทางไฟฟ้า มาตรฐาน วสท. 2564 ไม่มีอัตราค่าไฟหรือค่าปรับ kvar จึงต้องกรอกอัตราตามประกาศของการไฟฟ้าเอง</p>
      <button className="btn primary" type="button" onClick={() => setResult(sizePowerFactor(input, dataset))}>คำนวณ</button>
      {result ? <div className="card"><p>ต้องชดเชย {fmt(result.requiredKvar, 2)} kvar · ติดตั้ง {fmt(result.installedKvar, 2)} kvar · PF หลังชดเชย {fmt(result.pfAfter, 3)} · สาย {result.cableMm2 ?? "—"} mm²</p><CheckList checks={result.checks} /></div> : <p>ยังไม่คำนวณ</p>}
    </section>
  )
}

function ProjectsPage() {
  const { projects, saveProject, dataset, deleteProject } = useStore()
  const [name, setName] = useState("งานติดตั้งใหม่")
  return (
    <section>
      <h1>โครงการของฉัน</h1>
      <div className="actions">
        <input aria-label="ชื่อโครงการ" value={name} onChange={(event) => setName(event.target.value)} />
        <button className="btn primary" type="button" onClick={() => saveProject(createProject(name || "โครงการไม่มีชื่อ", dataset.id))}>เพิ่มโครงการ</button>
      </div>
      {projects.length === 0 ? <p>ยังไม่มีโครงการในเครื่องนี้ ข้อมูลอยู่เฉพาะเบราว์เซอร์นี้จนกว่าจะส่งออกไฟล์</p> : (
        <div className="table-scroll">
          <table>
            <thead><tr><th>ชื่อ</th><th>ชุดข้อมูล</th><th>จำนวนวงจร</th><th></th></tr></thead>
            <tbody>
              {projects.map((project) => (
                <tr key={project.id}><td><Link to={`/projects/${project.id}`}>{project.name}</Link></td><td>{project.datasetId}</td><td className="num">{project.circuits.length}</td><td><button className="btn warn" type="button" onClick={() => deleteProject(project.id)}>ลบ</button></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function ProjectPage() {
  const { projectId } = useParams()
  const { projects, saveProject, dataset } = useStore()
  const project = projects.find((item) => item.id === projectId)
  if (!project) return <p>ไม่พบโครงการ</p>
  const update = (next: Project) => saveProject({ ...next, updatedAt: new Date().toISOString() })
  return (
    <section>
      <h1>{project.name}</h1>
      <p>ชุดข้อมูลของโครงการนี้คือ {project.datasetId}. ถ้าไม่ตรงกับชุดที่เปิดอยู่ ผลจะขึ้นว่าข้อมูลคนละฉบับ</p>
      <div className="actions">
        <button className="btn" type="button" onClick={() => update({ ...project, circuits: [...project.circuits, createCircuit(project.circuits.length + 1)] })}>เพิ่มวงจร</button>
        <button className="btn" type="button" onClick={() => downloadJson(`${project.name}.json`, { fileType: "ee1-project", project, dataset })}>ส่งออก JSON</button>
      </div>
      <div className="table-scroll">
        <table>
          <thead><tr><th>ชื่อวงจร</th><th>ต้นทาง–ปลายทาง</th><th>โหลด</th><th className="num">ขนาดสาย (mm²)</th><th className="num">เบรกเกอร์ (A)</th><th className="num">แรงดันตก (%)</th><th>สถานะ</th></tr></thead>
          <tbody>
            {project.circuits.map((circuit) => {
              const status = displayStatus(circuit, dataset.id)
              const fresh = isFresh(circuit, dataset.id) ? circuit.committed : null
              return (
                <tr key={circuit.id}>
                  <td><Link to={`/projects/${project.id}/circuits/${circuit.id}`}>{circuit.name}</Link></td>
                  <td>{circuit.from} → {circuit.to}</td>
                  <td>{loadSummary(circuit)}</td>
                  <td className="num">{fresh ? fresh.cable.recommendedSizeMm2 ?? "—" : status.label}</td>
                  <td className="num">{fresh ? fmt(fresh.breaker.inA, 0) : status.label}</td>
                  <td className="num">{fresh ? fmt(fresh.voltageDrop.sectionDropPct, 2) : status.label}</td>
                  <td><span className={`status status-${status.overall ?? "unchecked"}`}>{status.label}</span></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function CircuitPage() {
  const { projectId, circuitId } = useParams()
  const { projects, saveProject, dataset, unitSystem } = useStore()
  const project = projects.find((item) => item.id === projectId)
  const circuit = project?.circuits.find((item) => item.id === circuitId)
  const [node, setNode] = useState<"source" | "breaker" | "cable" | "load">("cable")
  if (!project || !circuit) return <p>ไม่พบวงจร</p>
  const fresh = isFresh(circuit, dataset.id)
  const save = (next: Circuit) => saveProject({ ...project, circuits: project.circuits.map((item) => item.id === next.id ? next : item), updatedAt: new Date().toISOString() })
  const patchCable = (partial: Partial<CableSizingInput>) => save({ ...circuit, cable: { ...circuit.cable, ...partial } })
  return (
    <section>
      <h1>{circuit.name}</h1>
      <div className="point-list" aria-label="จุดบนแผนผัง">
        {(["source", "breaker", "cable", "load"] as const).map((item) => (
          <button key={item} className="btn" type="button" aria-current={node === item} onClick={() => setNode(item)}>{item === "source" ? "ตู้ต้นทาง" : item === "breaker" ? "เบรกเกอร์" : item === "cable" ? "สายป้อน" : "โหลด"}</button>
        ))}
      </div>
      <div className="designer">
        <Diagram circuit={circuit} fresh={fresh} selected={node} onSelect={setNode} />
        <div className={`sheet open`} role="dialog" aria-label="แก้จุดที่เลือก">
          {node === "source" ? <TextField label="ชื่อต้นทาง" value={circuit.from} onChange={(from) => save({ ...circuit, from })} /> : null}
          {node === "load" ? (
            <>
              <TextField label="ชื่อโหลด" value={circuit.to} onChange={(to) => save({ ...circuit, to })} />
              <NumberField label="Ib" unit="A" value={circuit.cable.currentA} onChange={(currentA) => patchCable({ currentA, loadMode: "current" })} />
              <NumberField label="ตัวประกอบกำลัง" unit="" value={circuit.cable.powerFactor} onChange={(powerFactor) => patchCable({ powerFactor, vdPowerFactor: powerFactor })} />
            </>
          ) : null}
          {node === "cable" ? (
            <>
              <Select label="วิธีติดตั้ง" value={circuit.cable.methodId} onChange={(methodId) => patchCable({ methodId })} options={dataset.installationMethods.map((method) => [method.id, method.name])} />
              <LengthField label="ระยะทาง" meters={circuit.cable.lengthM} system={unitSystem} onChange={(lengthM) => patchCable({ lengthM })} />
            </>
          ) : null}
          {node === "breaker" ? <Select label="ชุดพิกัด" value={circuit.breaker.seriesId ?? "iec-mcb"} onChange={(seriesId) => save({ ...circuit, breaker: { ...circuit.breaker, seriesId: seriesId as "iec-mcb" | "iec-mccb" | "nec", family: seriesId === "iec-mcb" ? "MCB" : "MCCB" } })} options={[["iec-mcb", "เบรกเกอร์ขนาดเล็ก"], ["iec-mccb", "เบรกเกอร์เคสโมล"], ["nec", "ชุด NEC"]]} /> : null}
          <div className="actions">
            <button className="btn primary" type="button" data-testid="circuit-calculate" onClick={() => save(calculateCircuit(circuit, dataset))}>คำนวณ</button>
            <button className="btn" type="button" onClick={() => { const copy = structuredClone(circuit); copy.id = uid("c"); copy.name = `${circuit.name} (สำเนา)`; saveProject({ ...project, circuits: [...project.circuits, copy], updatedAt: new Date().toISOString() }) }}>ทำสำเนา</button>
            <PdfButton projectName={project.name} circuit={circuit} dataset={dataset} />
          </div>
        </div>
      </div>
      {fresh && circuit.committed ? <CheckList checks={[...circuit.committed.cable.checks, ...circuit.committed.breaker.checks, ...circuit.committed.voltageDrop.checks]} /> : <p data-testid="circuit-state">{circuit.committed ? "รอคำนวณใหม่" : "ยังไม่คำนวณ"}</p>}
    </section>
  )
}

function Diagram({ circuit, fresh, selected, onSelect }: { circuit: Circuit; fresh: boolean; selected: string; onSelect: (node: "source" | "breaker" | "cable" | "load") => void }) {
  const committed = fresh ? circuit.committed : null
  const nodes = [
    ["source", 70, circuit.from],
    ["breaker", 250, committed ? `In ${fmt(committed.breaker.inA, 0)} A` : "รอคำนวณใหม่"],
    ["cable", 470, committed ? `${committed.cable.recommendedSizeMm2 ?? "—"} mm²` : "รอคำนวณใหม่"],
    ["load", 690, circuit.to],
  ] as const
  return (
    <svg className="sld" viewBox="0 0 820 180" role="img" aria-label="แผนผังเส้นเดียว">
      <line x1="70" y1="70" x2="690" y2="70" stroke="#003B70" strokeWidth="3" />
      {nodes.map(([id, x, label]) => (
        <g key={id} onClick={() => onSelect(id)} style={{ cursor: "pointer" }}>
          <circle cx={x} cy="70" r="18" fill={selected === id ? "#39BCE5" : "white"} stroke="#003B70" strokeWidth="3" />
          <text x={x} y="110" textAnchor="middle" fill="#192C3A" fontSize="14">{label}</text>
        </g>
      ))}
    </svg>
  )
}

function LibraryPage() {
  const { dataset } = useStore()
  const { category } = useParams()
  const [query, setQuery] = useState("")
  const rows = useMemo(() => [...libraryRows(dataset), ...(dataset.id === EIT2564_ID ? eit2564LibraryRows() : [])].filter((row) => {
    const bag = `${row.category} ${row.table} ${row.title} ${row.detail}`.toLowerCase()
    const categoryOk = !category || row.category === category
    return categoryOk && bag.includes(query.trim().toLowerCase())
  }), [dataset, category, query])
  return (
    <section>
      <h1>คลังข้อมูล</h1>
      <p>ทุกแถวมาจากชุด {dataset.name}. {dataset.dataStatus}</p>
      <input aria-label="ค้นคลัง" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ค้นตารางหรือเงื่อนไข" />
      <div className="actions">
        {["cable-types", "ampacity", "factors", "resistance", "breakers", "service", "grounding", "motor-protection"].map((item) => <Link key={item} to={`/elecdata/${item}`}>{libraryName(item)}</Link>)}
      </div>
      {rows.length === 0 ? <p>ไม่พบแถวที่ค้น</p> : (
        <div className="table-scroll">
          <table>
            <thead><tr><th>ตาราง</th><th>รายการ</th><th>เงื่อนไข</th><th>สถานะ</th></tr></thead>
            <tbody>{rows.slice(0, 80).map((row) => <tr key={row.id}><td>{row.table}</td><td>{row.title}</td><td>{row.detail}</td><td>{dataset.dataStatus}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function StandardsPage() {
  const { id } = useParams()
  const [query, setQuery] = useState("")
  const rows = STANDARDS.filter((item) => `${item.code} ${item.title} ${item.body} ${item.topic}`.toLowerCase().includes(query.trim().toLowerCase()))
  const selected = STANDARDS.find((item) => item.id === id)
  return (
    <section>
      <h1>คลังมาตรฐาน</h1>
      <input aria-label="ค้นมาตรฐาน" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ชื่อ เลขมาตรฐาน หน่วยงาน หรือหัวข้อ" />
      {selected ? <article className="card"><h2>{selected.code}</h2><p>{selected.title}</p><p>{selected.note}</p><p>หน่วยงาน {selected.body} · เครื่องมือ {selected.tools.join(", ") || "ยังไม่ผูกเครื่องมือ"}</p><p>{selected.dataStatus} · สิทธิ์ {selected.rightsStatus}</p></article> : null}
      <ul>{rows.map((item) => <li key={item.id}><Link to={`/standards/${item.id}`}>{item.code}</Link> — {item.topic} — {item.body}</li>)}</ul>
    </section>
  )
}

function CheckList({ checks }: { checks: Check[] }) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <div className="table-scroll">
      <table>
        <thead><tr><th>รายการ</th><th>สถานะ</th><th>สรุป</th></tr></thead>
        <tbody>
          {checks.map((check) => (
            <Fragment key={check.id}>
              <tr>
                <td><button className="btn" type="button" aria-expanded={open === check.id} onClick={() => setOpen(open === check.id ? null : check.id)}>{check.title}</button></td>
                <td><span className={`status status-${check.status}`}>{statusLabel(check.status, check.statusLabel)}</span></td>
                <td>{check.summary}</td>
              </tr>
              {open === check.id ? <tr><td colSpan={3}><p>สูตร {check.formula}</p><p>แทนค่า {check.substitution}</p><p>เหตุผล {check.reason}</p>{check.reference ? <p>ตาราง {check.reference.tableId}</p> : null}</td></tr> : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function NumberField({ label, unit, value, onChange, testId }: { label: string; unit: string; value: number | null; onChange: (value: number | null) => void; testId?: string }) {
  return (
    <label className="field"><span>{label}</span><span className="field-control"><input data-testid={testId} inputMode="decimal" value={value ?? ""} onChange={(event) => onChange(event.target.value.trim() === "" ? null : Number(event.target.value))} /><span className="unit">{unit}</span></span></label>
  )
}
function TextField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="field"><span>{label}</span><input value={value} onChange={(event) => onChange(event.target.value)} /></label>
}
function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: string[][] }) {
  return <label className="field"><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)}>{options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
}
function LengthField({ label, meters, system, onChange, testId }: { label: string; meters: number | null; system: UnitSystem; onChange: (meters: number | null) => void; testId?: string }) {
  const shown = meters == null ? null : lengthFromSi(meters, system)
  return <NumberField label={label} unit={lengthUnit(system)} value={shown} testId={testId} onChange={(value) => onChange(value == null ? null : lengthToSi(value, system))} />
}
function TempField({ label, celsius, system, onChange }: { label: string; celsius: number; system: UnitSystem; onChange: (celsius: number) => void }) {
  return <NumberField label={label} unit={tempUnit(system)} value={tempFromSi(celsius, system)} onChange={(value) => onChange(tempToSi(value ?? celsius, system))} />
}

function MethodArt({ methodId }: { methodId: string }) {
  const buried = methodId === "g5" || methodId === "g6"
  const tray = methodId === "g7"
  return (
    <svg viewBox="0 0 280 78" width="280" height="78" role="img" aria-label={buried ? "ภาพเส้นสายฝังดิน" : tray ? "ภาพเส้นสายบนราง" : "ภาพเส้นสายในท่อหรือบนผนัง"}>
      {buried ? (
        <>
          <path d="M8 28h264" stroke="#008878" />
          <path d="M8 46h264" stroke="#C4A574" />
          <rect x="118" y="34" width="44" height="16" fill="none" stroke="#003B70" />
          <path d="M126 42h28" stroke="#39BCE5" strokeWidth="3" />
        </>
      ) : tray ? (
        <>
          <path d="M16 50h248M16 62h248" stroke="#003B70" />
          <path d="M40 50v12M80 50v12M120 50v12M160 50v12M200 50v12M240 50v12" stroke="#003B70" />
          <path d="M24 40h232" stroke="#39BCE5" strokeWidth="4" />
        </>
      ) : (
        <>
          <rect x="20" y="18" width="240" height="42" fill="none" stroke="#003B70" />
          <path d="M36 32h208M36 46h208" stroke="#39BCE5" strokeWidth="3" />
        </>
      )}
    </svg>
  )
}

function PdfButton({ projectName, circuit, dataset }: { projectName: string; circuit: Circuit; dataset: Dataset }) {
  return <button className="btn" type="button" data-testid="export-pdf" onClick={() => exportPdf(projectName, circuit, dataset)}>ส่งออก PDF</button>
}

async function exportPdf(projectName: string, circuit: Circuit, dataset: Dataset) {
  const font = await loadFont(fontUrl)
  const project = { id: "quick", name: projectName, note: "", datasetId: dataset.id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), circuits: [circuit] }
  const file = await renderReportPdf("Electrical Engineer No.1 | ออกแบบวงจรไฟฟ้า", reportBlocks(project, circuit, dataset), font, `${dataset.dataStatus} · สิทธิ์เผยแพร่ ${dataset.rightsStatus}`)
  const blob = new Blob([file.bytes as unknown as BlobPart], { type: "application/pdf" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = "circuit-report.pdf"
  link.click()
  URL.revokeObjectURL(url)
}

function sendBreaker(navigate: (path: string) => void, result: ReturnType<typeof sizeCable> | null) {
  if (!result) return
  const iz = result.evaluated.find((row) => row.sizeMm2 === result.recommendedSizeMm2)?.izAmps ?? null
  const payload = { ibA: result.ibA, izA: iz, sizeMm2: result.recommendedSizeMm2 }
  sessionStorage.setItem("ee1-carry", JSON.stringify(payload))
  navigate(`/calculator/breaker?ib=${result.ibA ?? ""}&iz=${iz ?? ""}&size=${result.recommendedSizeMm2 ?? ""}`)
}

function readCarry(): { ibA: number | null; izA: number | null; sizeMm2: number | null } | null {
  try {
    const raw = sessionStorage.getItem("ee1-carry")
    return raw ? JSON.parse(raw) as { ibA: number | null; izA: number | null; sizeMm2: number | null } : null
  } catch {
    return null
  }
}

function numberParam(value: string | null): number | null {
  if (value == null || value === "") return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function downloadJson(name: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

function motorTypeOptions(dataset: Dataset): [string, string][] {
  const labels = new Map<string, string>(eit2564Tables().t6_3.rows.map((row) => [row.id, `${row.label} (ตาราง 6-3)`]))
  const ids = [...new Set(dataset.motorProtection.map((row) => row.motorType))]
  return ids.map((id) => [id, labels.get(id) ?? id])
}

function libraryRows(dataset: Dataset): { id: string; category: string; table: string; title: string; detail: string }[] {
  return [
    ...dataset.cableTypes.map((row) => ({ id: row.id, category: "cable-types", table: row.tableId, title: row.name, detail: row.conditions })),
    ...dataset.ampacity.map((row) => ({ id: row.id, category: "ampacity", table: row.tableId, title: `${row.sizeMm2} mm² ${row.insulation} ${row.methodId}`, detail: `${row.itAmps} A · ${row.conditions}` })),
    ...dataset.temperatureFactors.map((row) => ({ id: row.id, category: "factors", table: row.tableId, title: `${row.medium} ${row.insulation} ${row.tempC} °C`, detail: `ตัวคูณ ${row.factor}` })),
    ...dataset.groupingFactors.map((row) => ({ id: row.id, category: "factors", table: row.tableId, title: `${row.circuits} วงจร`, detail: `ตัวคูณ ${row.factor}` })),
    ...dataset.maxResistance.map((row) => ({ id: row.id, category: "resistance", table: row.tableId, title: `${row.material} ${row.sizeMm2} mm²`, detail: `${row.r20OhmPerKm} Ω/km` })),
    ...dataset.breakerRatings.slice(0, 80).map((row) => ({ id: row.id, category: "breakers", table: row.tableId, title: `${row.family} ${row.inAmps} A`, detail: row.conditions })),
    ...dataset.serviceLimits.map((row) => ({ id: row.id, category: "service", table: row.tableId, title: `${row.utility} ${row.meterLabel}`, detail: `อุปกรณ์สูงสุด ${row.maxDeviceA} A${row.maxLoadA == null ? "" : ` โหลดสูงสุด ${row.maxLoadA} A`}${row.minServiceMm2 ? ` สายทองแดง ≥ ${row.minServiceMm2} mm²` : ""}` })),
    ...dataset.groundingConductors.map((row) => ({ id: row.id, category: "grounding", table: row.tableId, title: `${row.role} ≤ ${row.upTo}`, detail: `${row.cuMm2} mm²` })),
    ...dataset.motorProtection.map((row) => ({ id: row.id, category: "motor-protection", table: row.tableId, title: row.motorType, detail: `${row.percentOfFlc} %` })),
  ]
}

function libraryName(id: string): string {
  const names: Record<string, string> = {
    "cable-types": "ชนิดสาย",
    ampacity: "พิกัดกระแส",
    factors: "ตัวคูณ",
    resistance: "ความต้านทาน / แรงดันตก",
    breakers: "เบรกเกอร์",
    service: "มิเตอร์",
    grounding: "สายดิน",
    "motor-protection": "มอเตอร์",
  }
  return names[id] ?? id
}
