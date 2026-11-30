import type { Check, CheckStatus } from "./types.ts"

export function fmt(value: number | null | undefined, digits: number): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return value.toFixed(digits)
}

export function statusLabel(status: CheckStatus, custom?: string): string {
  if (custom) return custom
  switch (status) {
    case "pass":
      return "ผ่าน"
    case "fail":
      return "ไม่ผ่าน"
    case "unchecked":
      return "ยังไม่ได้ตรวจ"
    case "missing-data":
      return "ข้อมูลขาด"
    case "not-applicable":
      return "ไม่ใช้กับกรณีนี้"
  }
}

export function combineStatus(checks: Check[]): CheckStatus {
  if (checks.some((item) => item.status === "fail")) return "fail"
  if (checks.some((item) => item.status === "missing-data")) return "missing-data"
  if (checks.some((item) => item.status === "unchecked")) return "unchecked"
  if (checks.some((item) => item.status === "pass")) return "pass"
  return "not-applicable"
}

export function stableStringify(value: unknown): string {
  if (value === undefined) return "null"
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`
}

export function sizeReason(ampacity: CheckStatus, voltageDrop: CheckStatus, rolePrefix: string): string {
  const body = sizeReasonBody(ampacity, voltageDrop)
  if (!rolePrefix) return body
  if (body === "รับกระแสได้ แต่แรงดันตกเกินเกณฑ์") return `${rolePrefix}รับกระแสได้ แต่แรงดันตกเกินเกณฑ์`
  return `${rolePrefix}: ${body}`
}

function sizeReasonBody(ampacity: CheckStatus, voltageDrop: CheckStatus): string {
  if (ampacity === "missing-data" || voltageDrop === "missing-data") {
    return "ยังสรุปขนาดนี้ไม่ได้ เพราะข้อมูลตารางไม่ครบ"
  }
  if (ampacity === "pass" && voltageDrop === "pass") return "ผ่านเงื่อนไขที่เปิดตรวจ"
  if (ampacity === "pass" && voltageDrop === "fail") return "รับกระแสได้ แต่แรงดันตกเกินเกณฑ์"
  if (ampacity === "fail" && voltageDrop === "pass") return "แรงดันตกอยู่ในเกณฑ์ แต่พิกัดกระแสไม่พอ"
  if (ampacity === "fail" && voltageDrop === "fail") return "ทั้งพิกัดกระแสและแรงดันตกไม่ผ่าน"
  if (ampacity === "pass" && voltageDrop === "unchecked") return "ผ่านพิกัดกระแส ส่วนแรงดันตกไม่ได้เปิดตรวจ"
  if (ampacity === "fail" && voltageDrop === "unchecked") return "พิกัดกระแสไม่พอ"
  if (voltageDrop === "pass" && ampacity === "unchecked") return "ผ่านแรงดันตก ส่วนพิกัดกระแสไม่ได้เปิดตรวจ"
  if (voltageDrop === "fail" && ampacity === "unchecked") return "แรงดันตกเกินเกณฑ์"
  if (ampacity === "not-applicable" && voltageDrop === "not-applicable") return "ไม่ได้เปิดเงื่อนไขตรวจ"
  return "ยังสรุปไม่ได้"
}

export function almost(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps
}
