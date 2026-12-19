import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { __resetOfflineBackendForTests, createEntry, listEntries } from '../src/offlineBackend.ts'
import {
  isSyncConfigured,
  loadSyncSettings,
  normalizeServerUrl,
  saveSyncSettings,
  syncNow,
} from '../src/sync.ts'
import type { SyncEntry } from '../src/types.ts'

class MemoryStorage {
  private readonly values = new Map<string, string>()

  get length(): number {
    return this.values.size
  }

  clear(): void {
    this.values.clear()
  }

  getItem(key: string): string | null {
    return this.values.has(key) ? this.values.get(key)! : null
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null
  }

  removeItem(key: string): void {
    this.values.delete(key)
  }

  setItem(key: string, value: string): void {
    this.values.set(key, String(value))
  }
}

let storage: MemoryStorage
let fetchCalls: { url: string; init?: RequestInit }[]
let originalFetch: typeof fetch

function installBridge(): void {
  ;(globalThis as unknown as { window: unknown }).window = {
    AndroidBridge: {
      isAndroidApp: () => true,
      setTheme: () => undefined,
      saveFile: () => JSON.stringify({ ok: true, message: 'saved' }),
    },
  }
}

function mockFetch(handler: (url: string, init?: RequestInit) => Response): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    fetchCalls.push({ url, init })
    return handler(url, init)
  }) as typeof fetch
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const remoteEntry: SyncEntry = {
  syncId: 'remote-1',
  date: '2025-01-02',
  type: 'EXPENSE',
  category: 'OTHER',
  amount: 4,
  currency: 'EUR',
  exchangeRate: 1,
  amountEur: 4,
  note: null,
  createdAt: '2025-01-02T00:00:00.000Z',
  updatedAt: '2025-01-02T00:00:00.000Z',
  deleted: false,
}

beforeEach(() => {
  storage = new MemoryStorage()
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  })
  installBridge()
  __resetOfflineBackendForTests()
  fetchCalls = []
  originalFetch = globalThis.fetch
})

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('sync settings', () => {
  it('round-trips through localStorage with safe defaults', () => {
    assert.deepEqual(loadSyncSettings(), { serverUrl: '', token: '', lastSyncAt: null })
    assert.equal(isSyncConfigured(), false)

    saveSyncSettings({
      serverUrl: 'https://pc.tailnet.ts.net',
      token: 'secret',
      lastSyncAt: '2025-06-01T12:00:00Z',
    })
    assert.deepEqual(loadSyncSettings(), {
      serverUrl: 'https://pc.tailnet.ts.net',
      token: 'secret',
      lastSyncAt: '2025-06-01T12:00:00Z',
    })
    assert.equal(isSyncConfigured(), true)

    storage.setItem('savings-tracker-sync-v1', '{not json')
    assert.deepEqual(loadSyncSettings(), { serverUrl: '', token: '', lastSyncAt: null })
  })

  it('only accepts HTTPS server URLs', () => {
    assert.equal(normalizeServerUrl('   '), '')
    assert.equal(normalizeServerUrl(' https://example.com/ '), 'https://example.com')
    assert.equal(normalizeServerUrl('https://example.com/base/'), 'https://example.com/base')
    assert.throws(() => normalizeServerUrl('http://192.168.1.5:8080'), /HTTPS/)
    assert.throws(() => normalizeServerUrl('not a url'), /Invalid server URL/)
  })
})

describe('syncNow', () => {
  it('is only available inside the Android app', async () => {
    ;(globalThis as unknown as { window: unknown }).window = {}
    await assert.rejects(() => syncNow(), /only available in the Android app/)
  })

  it('requires a configured server', async () => {
    await assert.rejects(() => syncNow(), /Configure the sync server first/)
  })

  it('posts the full dataset and merges the reply', async () => {
    saveSyncSettings({ serverUrl: 'https://server.example/', token: 'secret', lastSyncAt: null })
    const local = createEntry({ date: '2025-01-01', type: 'INCOME', amount: 10, currency: 'EUR' })
    mockFetch(() =>
      jsonResponse({
        entries: [remoteEntry],
        serverTime: '2025-06-01T12:00:00Z',
        applied: 1,
        skipped: 0,
      }),
    )

    const outcome = await syncNow()

    assert.equal(fetchCalls.length, 1)
    assert.equal(fetchCalls[0].url, 'https://server.example/api/sync')
    const init = fetchCalls[0].init!
    assert.equal((init.headers as Record<string, string>)['X-Sync-Token'], 'secret')
    const body = JSON.parse(String(init.body)) as { entries: SyncEntry[]; mode: string }
    assert.equal(body.mode, 'merge')
    assert.equal(body.entries.length, 1)
    assert.equal(body.entries[0].syncId, local.syncId)

    assert.equal(outcome.added, 1)
    assert.equal(outcome.total, 1)
    assert.equal(loadSyncSettings().lastSyncAt, '2025-06-01T12:00:00Z')
    assert.equal(listEntries().length, 2)
  })

  it('sends overwrite mode when asked', async () => {
    saveSyncSettings({ serverUrl: 'https://server.example', token: '', lastSyncAt: null })
    mockFetch(() => jsonResponse({ entries: [], serverTime: '2025-06-01T12:00:00Z' }))

    await syncNow({ overwrite: true })

    const body = JSON.parse(String(fetchCalls[0].init!.body)) as { mode: string }
    assert.equal(body.mode, 'overwrite')
    assert.equal(
      (fetchCalls[0].init!.headers as Record<string, string>)['X-Sync-Token'],
      undefined,
      'no token header without a token',
    )
  })

  it('surfaces server and network errors', async () => {
    saveSyncSettings({ serverUrl: 'https://server.example', token: '', lastSyncAt: null })
    mockFetch(() => jsonResponse({ message: 'Invalid sync token' }, 401))
    await assert.rejects(() => syncNow(), /Invalid sync token/)

    globalThis.fetch = (async () => {
      throw new TypeError('failed to fetch')
    }) as typeof fetch
    await assert.rejects(() => syncNow(), /Could not reach the sync server/)
  })
})
