/**
 * Thin typed wrapper around the Savings Tracker REST API.
 *
 * On the web (Vite dev proxy or Spring Boot jar) all requests use relative
 * `/api/...` URLs. Inside the Android APK there is no server process, so every
 * call is routed to `offlineBackend.ts`, which implements the same operations
 * on-device (localStorage + SheetJS + the Frankfurter rates feed).
 */
import type { Entry, EntryType, ImportResult, NewEntry, Summary } from './types'
import * as offline from './offlineBackend'

/**
 * Performs a fetch and turns non-2xx responses into an `Error` carrying the
 * backend's `message` when one is present. Returns `undefined` for 204 replies.
 */
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`
    try {
      const body = await res.json()
      message = body.message ?? body.error ?? message
    } catch {
      // response was not JSON
    }
    throw new Error(message)
  }
  if (res.status === 204) {
    return undefined as T
  }
  return (await res.json()) as T
}

/**
 * Fetches the newest entries, newest first (filtering and limiting happen in
 * the backend).
 *
 * @param type optional filter for `INCOME` or `EXPENSE`
 * @returns up to 1000 entries
 */
export function listEntries(type?: EntryType): Promise<Entry[]> {
  if (offline.isAndroidApp()) return Promise.resolve(offline.listEntries(type))
  const params = new URLSearchParams({ limit: '1000' })
  if (type) params.set('type', type)
  return request<Entry[]>(`/api/entries?${params.toString()}`)
}

/**
 * Creates an entry. The backend converts the amount to EUR using the current
 * exchange rate and returns the stored entry.
 */
export function createEntry(entry: NewEntry): Promise<Entry> {
  if (offline.isAndroidApp()) {
    try {
      return Promise.resolve(offline.createEntry(entry))
    } catch (err) {
      return Promise.reject(err)
    }
  }
  return request<Entry>('/api/entries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  })
}

/** Replaces an existing entry with new values (including a new date/currency). */
export function updateEntry(id: number, entry: NewEntry): Promise<Entry> {
  if (offline.isAndroidApp()) {
    try {
      return Promise.resolve(offline.updateEntry(id, entry))
    } catch (err) {
      return Promise.reject(err)
    }
  }
  return request<Entry>(`/api/entries/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  })
}

/** Deletes an entry by id. */
export function deleteEntry(id: number): Promise<void> {
  if (offline.isAndroidApp()) {
    try {
      offline.deleteEntry(id)
      return Promise.resolve()
    } catch (err) {
      return Promise.reject(err)
    }
  }
  return request<void>(`/api/entries/${id}`, { method: 'DELETE' })
}

/** Fetches income, expense, net-saved and per-category totals in EUR. */
export function getSummary(): Promise<Summary> {
  if (offline.isAndroidApp()) return Promise.resolve(offline.getSummary())
  return request<Summary>('/api/summary')
}

/** Fetches EUR-based exchange rates (units of each currency per 1 EUR). */
export function getRates(): Promise<{ base: string; rates: Record<string, number> }> {
  if (offline.isAndroidApp()) return offline.getRates()
  return request<{ base: string; rates: Record<string, number> }>('/api/rates')
}

/**
 * Uploads a spreadsheet for import.
 *
 * @param file               CSV/XLSX file to upload
 * @param options.layout     `auto` (default), `cashflow` or `entries`
 * @param options.startYear  year of the first month row for cashflow imports
 */
export async function uploadImport(
  file: File,
  options: { layout?: string; startYear?: number } = {},
): Promise<ImportResult> {
  if (offline.isAndroidApp()) return offline.uploadImport(file, options)
  const form = new FormData()
  form.append('file', file)
  const params = new URLSearchParams()
  if (options.layout) params.set('layout', options.layout)
  if (options.startYear) params.set('startYear', String(options.startYear))
  const query = params.toString()
  return request<ImportResult>(`/api/import${query ? `?${query}` : ''}`, {
    method: 'POST',
    body: form,
  })
}

/**
 * Downloads an export. On the web the browser save dialog is triggered; in
 * the Android app the file is written to Downloads/Savings Tracker.
 *
 * @param layout `entries` (one row per entry) or `cashflow` (monthly table)
 * @param format file format for the entries layout (`csv` or `xlsx`)
 * @returns a confirmation message in the Android app, otherwise null
 */
export async function downloadExport(
  layout: 'entries' | 'cashflow',
  format: 'csv' | 'xlsx',
): Promise<string | null> {
  if (offline.isAndroidApp()) return offline.downloadExport(layout, format)
  const res = await fetch(`/api/export?layout=${layout}&format=${format}`)
  if (!res.ok) {
    throw new Error('Export failed')
  }
  const blob = await res.blob()
  const disposition = res.headers.get('Content-Disposition') ?? ''
  const match = /filename="?([^";]+)"?/.exec(disposition)
  const filename = match?.[1] ?? `export.${format}`
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
  return null
}
