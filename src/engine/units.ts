import type { UnitSystem } from "./types.ts"

const FT_PER_M = 3.280839895013123

export function mToFt(meters: number): number {
  return meters * FT_PER_M
}

export function ftToM(feet: number): number {
  return feet / FT_PER_M
}

export function cToF(celsius: number): number {
  return (celsius * 9) / 5 + 32
}

export function fToC(fahrenheit: number): number {
  return ((fahrenheit - 32) * 5) / 9
}

export function lengthToSi(value: number, system: UnitSystem): number {
  return system === "SI" ? value : ftToM(value)
}

export function lengthFromSi(meters: number, system: UnitSystem): number {
  return system === "SI" ? meters : mToFt(meters)
}

export function tempToSi(value: number, system: UnitSystem): number {
  return system === "SI" ? value : fToC(value)
}

export function tempFromSi(celsius: number, system: UnitSystem): number {
  return system === "SI" ? celsius : cToF(celsius)
}

export function lengthUnit(system: UnitSystem): string {
  return system === "SI" ? "m" : "ft"
}

export function tempUnit(system: UnitSystem): string {
  return system === "SI" ? "°C" : "°F"
}
