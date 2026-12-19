/**
 * Client side of the two-way sync between the Android app and the desktop
 * backend.
 *
 * The APK keeps working fully offline in `localStorage` (see
 * `offlineBackend.ts`); when a sync server is configured this module exchanges
 * the complete local dataset with `POST /api/sync` and merges the reply. The
 * server URL must use HTTPS - inside the WebView the page itself is served
 * from an HTTPS origin, so plain HTTP would be blocked as mixed content.
 *
 * Settings (server URL, optional shared token, last successful sync time) are
 * persisted under `savings-tracker-sync-v1`.
 */
import { applySyncEntries, isAndroidApp, listSyncEntries } from './offlineBackend'
import type { SyncEntry } from './types'

const SETTINGS_KEY = 'savings-tracker-sync-v1'
/** Give up on an unreachable server after this long. */
const REQUEST_TIMEOUT_MS = 15000

/** Persisted sync configuration and status. */
export interface SyncSettings {
  /** Base URL of the Spring Boot server, e.g. `https://my-pc.tail1234.ts.net`. */
  serverUrl: string
  /** Optional shared secret sent as `X-Sync-Token`. */
  token: string
  /** Server timestamp of the last successful sync, or null. */
  lastSyncAt: string | null
}

const EMPTY_SETTINGS: SyncSettings = { serverUrl: '', token: '', lastSyncAt: null }

/** Reads the persisted settings, falling back to empty defaults. */
export function loadSyncSettings(): SyncSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...EMPTY_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<SyncSettings>
    return {
      serverUrl: typeof parsed.serverUrl === 'string' ? parsed.serverUrl : '',
      token: typeof parsed.token === 'string' ? parsed.token : '',
      lastSyncAt: typeof parsed.lastSyncAt === 'string' ? parsed.lastSyncAt : null,
    }
  } catch {
    return { ...EMPTY_SETTINGS }
  }
}

/** Persists the settings (storage failures are ignored: sync still works for the session). */
export function saveSyncSettings(settings: SyncSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // quota/unavailable: the in-memory dialog state still drives this session
  }
}

/** True when a server URL has been configured on this device. */
export function isSyncConfigured(): boolean {
  return loadSyncSettings().serverUrl.trim() !== ''
}

/**
 * Trims a server URL and validates that it is HTTPS.
 *
 * @param raw URL as typed by the user
 * @returns the normalised URL (no trailing slash), or `''` when blank
 * @throws Error when the URL is malformed or not HTTPS
 */
export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (trimmed === '') return ''
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('Invalid server URL')
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('The sync server must use HTTPS')
  }
  return trimmed
}

/** What one sync changed locally and on the server. */
export interface SyncOutcome {
  /** Entries inserted locally. */
  added: number
  /** Local entries replaced by a newer server version. */
  updated: number
  /** Server entries identical or older than the local copy. */
  ignored: number
  /** Server-side count of incoming entries applied. */
  applied: number
  /** Server-side count of incoming entries rejected as invalid. */
  skipped: number
  /** Entries held by the server after the exchange. */
  total: number
}

/** Reply shape of `POST /api/sync`. */
interface SyncResponseBody {
  entries?: SyncEntry[]
  serverTime?: string
  applied?: number
  skipped?: number
}

/**
 * Pushes the complete local dataset to the sync server and merges its reply.
 *
 * @param options.overwrite replaces the server dataset with this device's
 *        data instead of merging (clean bootstrap when both sides already
 *        contain the same entries)
 * @throws Error with a user-facing message when unconfigured or unreachable
 */
export async function syncNow(options: { overwrite?: boolean } = {}): Promise<SyncOutcome> {
  if (!isAndroidApp()) {
    throw new Error('Sync is only available in the Android app')
  }
  const settings = loadSyncSettings()
  const serverUrl = normalizeServerUrl(settings.serverUrl)
  if (!serverUrl) {
    throw new Error('Configure the sync server first')
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  if (settings.token) {
    headers['X-Sync-Token'] = settings.token
  }

  let response: Response
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    response = await fetch(`${serverUrl}/api/sync`, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify({
        entries: listSyncEntries(),
        mode: options.overwrite ? 'overwrite' : 'merge',
      }),
    })
  } catch {
    throw new Error('Could not reach the sync server')
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) {
    let message = `Sync failed (${response.status})`
    try {
      const body = (await response.json()) as { message?: string }
      if (body.message) message = body.message
    } catch {
      // non-JSON error body
    }
    throw new Error(message)
  }

  const body = (await response.json()) as SyncResponseBody
  const entries = Array.isArray(body.entries) ? body.entries : []
  const merged = applySyncEntries(entries)
  saveSyncSettings({
    ...settings,
    serverUrl,
    lastSyncAt: body.serverTime ?? new Date().toISOString(),
  })
  return {
    ...merged,
    applied: body.applied ?? 0,
    skipped: body.skipped ?? 0,
    total: entries.length,
  }
}
