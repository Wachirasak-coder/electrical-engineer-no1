import type { Dataset } from "../engine/types.ts"

export function parseDataset(raw: unknown): { ok: true; dataset: Dataset } | { ok: false; errors: string[] } {
  if (!raw || typeof raw !== "object") return { ok: false, errors: ["ไฟล์ไม่ใช่อ็อบเจ็กต์"] }
  const record = raw as Partial<Dataset>
  const errors: string[] = []
  if (!record.id) errors.push("ไม่มีรหัสชุดข้อมูล")
  if (!record.name) errors.push("ไม่มีชื่อชุดข้อมูล")
  if (!record.editionCode) errors.push("ไม่มีรหัสฉบับ")
  if (!record.source) errors.push("ไม่มีแหล่งที่มา")
  if (!record.licenseNote && !record.rightsStatus) errors.push("ไม่มีสถานะสิทธิ์เผยแพร่")
  if (!Array.isArray(record.ampacity)) errors.push("ไม่มีตารางพิกัดกระแส")
  if (errors.length) return { ok: false, errors }
  return {
    ok: true,
    dataset: {
      ...(record as Dataset),
      kind: "imported",
      userClaimsVerified: Boolean(record.userClaimsVerified),
      dataStatus: record.dataStatus || "นำเข้าโดยผู้ใช้ — แอปไม่ได้ตรวจกับต้นฉบับ",
      rightsStatus: record.rightsStatus || record.licenseNote || "รอตรวจสอบ",
      fetchedAt: record.fetchedAt ?? null,
    },
  }
}
