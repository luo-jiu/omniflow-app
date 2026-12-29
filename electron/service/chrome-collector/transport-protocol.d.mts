import type { Readable } from 'node:stream'

type Session = { pid: number; token: string }
export const HOST: string
export const ORIGIN: string
export const MARKER: string
export const REQUEST_LIMIT: number
export const LOCAL_LIMIT: number
export const RESPONSE_LIMIT: number
export const READ_MS: number
export const REPLY_MS: number
export function directory(): string
export function checkDirectory(): void
export function installed(): boolean
export function readSession(): Session
export function endpoint(session: Session): string
export function encodeFrame(value: unknown, limit: number): Buffer
export function readFrame(stream: Readable, limit: number, timeout: number): Promise<Record<string, unknown>>
