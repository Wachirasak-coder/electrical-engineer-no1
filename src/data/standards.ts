import tables from "./eit2564.tables.json"

export type StandardEntry = {
  id: string
  code: string
  title: string
  body: string
  topic: string
  edition: string
  sourceUrl: string
  fetchedAt: string
  dataStatus: string
  rightsStatus: string
  note: string
  tools: string[]
}

const META = tables.meta
const VERIFIED = "ตัวเลขตรวจกับเล่มมาตรฐาน วสท. 2564"
const RIGHTS_EIT = "ลิขสิทธิ์ของวิศวกรรมสถานแห่งประเทศไทยฯ"
const CITED = "อ้างถึงในมาตรฐาน วสท. 2564 (ไม่ได้นำตัวเลขจากเอกสารฉบับนี้โดยตรง)"
const EIT_SOURCE = `${META.title} (${META.code}) · ISBN ${META.isbn}`

function entry(partial: Omit<StandardEntry, "sourceUrl" | "fetchedAt" | "dataStatus" | "rightsStatus"> & Partial<StandardEntry>): StandardEntry {
  return { sourceUrl: EIT_SOURCE, fetchedAt: META.effective, dataStatus: CITED, rightsStatus: "ตามเจ้าของมาตรฐาน", ...partial }
}

export const STANDARDS: StandardEntry[] = [
  entry({
    id: "eit-2564",
    code: `วสท. 2564 (${META.code})`,
    title: `${META.title} (${META.englishTitle})`,
    body: META.publisher,
    topic: "การติดตั้ง",
    edition: `2564 · ${META.printing} · ${META.effective}`,
    dataStatus: VERIFIED,
    rightsStatus: RIGHTS_EIT,
    note:
      "ชุดข้อมูลเริ่มต้นของแอป ตัวเลขอ่านจากเล่มมาตรฐาน: ตารางที่ 3-4, 3-5, 4-1, 4-2, 5-8, 5-20 ถึง 5-23, 5-27 ถึง 5-33 (รวม 5-30 (ก), 5-32 (ก)), 5-40, 5-40(ก), 5-41, 5-43 ถึง 5-46, 6-1, 6-3, ภาคผนวก ง, ญ.1–ญ.4 และ ฐ.1–ฐ.4 พร้อมข้อ 3.1.2, 3.1.3, 3.2.1, 3.4.1, 3.4.2, 3.5.2.3, 3.6.1, 3.6.2, 6.3.5.1, 6.3.5.2, 6.3.7, 6.3.12.1 และ 6.3.21. ไม่มีอัตราค่าไฟ ค่าปรับ kvar รายการคอนแทกเตอร์ หรือตารางความต้านทานตัวนำในฉบับนี้",
    tools: ["ขนาดสาย", "เบรกเกอร์", "แรงดันตก", "สายดิน", "มอเตอร์", "ตัวประกอบกำลัง (ขนาดสาย)"],
  }),
  entry({
    id: "eit-2556",
    code: "วสท. 2556",
    title: "มาตรฐานการติดตั้งทางไฟฟ้าสำหรับประเทศไทย พ.ศ. 2556 (ชุดตัวเลขเดิม)",
    body: "วิศวกรรมสถานแห่งประเทศไทย ในพระบรมราชูปถัมภ์ (วสท.)",
    topic: "การติดตั้ง",
    edition: "2556",
    sourceUrl: "ชุดตัวเลขเดิมของแอป",
    fetchedAt: "-",
    dataStatus: "ยังไม่ตรวจกับต้นฉบับมาตรฐาน",
    rightsStatus: "รอตรวจสอบ",
    note: "เก็บไว้เป็นฉบับแยกเพื่อเปิดงานเก่าเท่านั้น ไม่ใช่ค่าเริ่มต้น ตัวเลขชุดนี้ไม่ปนกับฉบับ 2564",
    tools: ["ขนาดสาย", "เบรกเกอร์", "แรงดันตก", "สายดิน", "มอเตอร์"],
  }),
  entry({
    id: "iec-60898",
    code: "IEC 60898",
    title: "เซอร์กิตเบรกเกอร์สำหรับบ้านอยู่อาศัยและอาคารทั่วไป",
    body: "IEC",
    topic: "อุปกรณ์ป้องกัน",
    edition: "ตามภาคผนวก ง วสท. 2564",
    dataStatus: VERIFIED,
    note: `ภาคผนวก ง ระบุพิกัดกระแสใช้งาน ${tables.mcbRatingsA.values.join(", ")} A และพิกัดกระแสลัดวงจร Icn ${tables.mcbIcnKa.values.join(", ")} kA แอปใช้ลำดับพิกัดนี้กับ MCB`,
    tools: ["เบรกเกอร์"],
  }),
  entry({
    id: "iec-60947-2",
    code: "IEC 60947-2",
    title: "เซอร์กิตเบรกเกอร์แรงต่ำสำหรับงานอุตสาหกรรม",
    body: "IEC",
    topic: "อุปกรณ์ป้องกัน",
    edition: "ตามภาคผนวก จ วสท. 2564",
    note: "ภาคผนวก จ อธิบายประเภทการใช้งาน Icu Ics และ Icw แต่ไม่ได้กำหนดลำดับพิกัดกระแส ลำดับพิกัด MCCB ในแอปจึงติดป้าย \"ไม่อยู่ใน วสท. 2564\" ผู้ใช้ต้องตรวจกับแคตตาล็อก",
    tools: ["เบรกเกอร์", "มอเตอร์"],
  }),
  entry({
    id: "iec-60502-1",
    code: "IEC 60502-1",
    title: "สายกำลังฉนวนเอกซ์ทรูดแรงต่ำ",
    body: "IEC",
    topic: "สายไฟฟ้า",
    edition: "ตามรหัสชนิดเคเบิลในตารางบทที่ 5",
    note: "ตารางพิกัดกระแส 5-20 ถึง 5-33 ของ วสท. 2564 ระบุรหัสชนิดเคเบิลตามมาตรฐานนี้",
    tools: ["ขนาดสาย"],
  }),
  entry({
    id: "iec-60227",
    code: "60227 IEC / มอก. 11-2553",
    title: "สายไฟฟ้าหุ้มฉนวนพีวีซี",
    body: "IEC / สำนักงานมาตรฐานผลิตภัณฑ์อุตสาหกรรม",
    topic: "สายไฟฟ้า",
    edition: "ตามรหัสชนิดเคเบิลในตารางบทที่ 5",
    note: "ตารางพิกัดกระแสสาย PVC ของ วสท. 2564 (เช่น 5-20, 5-21, 5-30) ระบุรหัส 60227 IEC 01, 02, 05, 06, 10 และตาราง 5-22 ระบุ มอก.11 แอปยังไม่มีรายการรหัสสายแยกทีละแถว",
    tools: ["คลังชนิดสาย"],
  }),
  entry({
    id: "bs-7671",
    code: "BS 7671",
    title: "Requirements for Electrical Installations",
    body: "BSI / IET",
    topic: "แรงดันตก",
    edition: "ตามภาคผนวก ฐ วสท. 2564",
    note: "ภาคผนวก ฐ ระบุว่าตารางแรงดันตก ฐ.1–ฐ.4 (mV/A/m) อ้างอิงตาม BS 7671 เป็นค่าสูงสุดช่วง PF 0.85 lagging ถึง 1 แอปใช้ตาราง ฐ จากเล่ม วสท. 2564 โดยตรง",
    tools: ["แรงดันตก", "ขนาดสาย"],
  }),
  entry({
    id: "mea-pea",
    code: "ตารางที่ 3-4 / 3-5 วสท. 2564",
    title: "พิกัดเครื่องวัดหน่วยไฟฟ้า เครื่องป้องกันกระแสเกิน และตัวนำประธาน",
    body: "การไฟฟ้านครหลวง / การไฟฟ้าส่วนภูมิภาค (ตามที่ วสท. 2564 พิมพ์ไว้)",
    topic: "สายประธาน",
    edition: "2564",
    dataStatus: VERIFIED,
    rightsStatus: RIGHTS_EIT,
    note: "ตารางที่ 3-5 หมายเหตุ 7 ให้อ้างอิงมาตรฐานปัจจุบันของการไฟฟ้าส่วนภูมิภาคด้วย ตรวจประกาศของการไฟฟ้าก่อนยื่นแบบ",
    tools: ["เบรกเกอร์"],
  }),
]
