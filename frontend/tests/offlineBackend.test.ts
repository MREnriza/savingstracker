import { beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import {
  __resetOfflineBackendForTests,
  applySyncEntries,
  createEntry,
  deleteEntry,
  downloadExport,
  getRates,
  getSummary,
  listEntries,
  listSyncEntries,
  updateEntry,
  uploadImport,
} from '../src/offlineBackend.ts'
import type { Entry, SyncEntry } from '../src/types.ts'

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

interface SavedFile {
  filename: string
  mimeType: string
  base64: string
}

let storage: MemoryStorage
let savedFiles: SavedFile[]
let failNextSave: boolean

function installBridge(): void {
  ;(globalThis as unknown as { window: unknown }).window = {
    AndroidBridge: {
      isAndroidApp: () => true,
      setTheme: () => undefined,
      saveFile: (filename: string, mimeType: string, base64: string) => {
        if (failNextSave) {
          failNextSave = false
          return JSON.stringify({ ok: false, message: 'Disk full' })
        }
        savedFiles.push({ filename, mimeType, base64 })
        return JSON.stringify({
          ok: true,
          message: `Saved to Downloads/Savings Tracker/${filename}`,
        })
      },
    },
  }
}

function setStorage(key: string, value: string): void {
  storage.setItem(key, value)
}

function decodeText(base64: string): string {
  return Buffer.from(base64, 'base64').toString('utf8')
}

function decodeBytes(base64: string): Uint8Array {
  return new Uint8Array(Buffer.from(base64, 'base64'))
}

function workbookFile(rows: (string | number)[][], name = 'cashflow.xlsx'): File {
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, 'main')
  const bytes = new Uint8Array(
    XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer,
  )
  return new File([bytes], name, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

beforeEach(() => {
  storage = new MemoryStorage()
  savedFiles = []
  failNextSave = false
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  })
  installBridge()
  __resetOfflineBackendForTests()
})

describe('entries CRUD', () => {
  it('creates, converts, sorts, updates and deletes entries', () => {
    const expense = createEntry({
      date: '2025-01-15',
      type: 'EXPENSE',
      category: 'GROCERIES',
      amount: 12.5,
      currency: 'EUR',
      note: 'lunch',
    })
    const income = createEntry({
      date: '2025-01-10',
      type: 'INCOME',
      category: 'RENT',
      amount: 108,
      currency: 'usd',
    })
    const older = createEntry({
      date: '2024-12-31',
      type: 'EXPENSE',
      category: 'TRANSPORT',
      amount: 10,
      currency: 'EUR',
    })

    assert.equal(expense.id, 1)
    assert.equal(expense.amountEur, 12.5)
    assert.equal(expense.category, 'GROCERIES')
    assert.equal(income.currency, 'USD')
    assert.equal(income.exchangeRate, 1.08)
    assert.equal(income.amountEur, 100)
    assert.equal(income.category, null)
    assert.deepEqual(
      listEntries().map((entry) => entry.id),
      [expense.id, income.id, older.id],
    )
    assert.deepEqual(
      listEntries('INCOME').map((entry) => entry.id),
      [income.id],
    )

    const updated = updateEntry(expense.id, {
      date: '2025-02-01',
      type: 'EXPENSE',
      category: 'OTHER',
      amount: 20,
      currency: 'EUR',
      note: 'updated',
    })
    assert.equal(updated.createdAt, expense.createdAt)
    assert.equal(updated.amount, 20)
    assert.equal(updated.category, 'OTHER')
    assert.equal(updated.note, 'updated')
    assert.equal(listEntries()[0].id, expense.id)

    const summary = getSummary()
    assert.equal(summary.income, 100)
    assert.equal(summary.expenses, 30)
    assert.equal(summary.net, 70)
    assert.deepEqual(summary.expensesByCategory, {
      RENT: 0,
      GROCERIES: 0,
      TRANSPORT: 10,
      OTHER: 20,
    })

    deleteEntry(income.id)
    assert.equal(listEntries().length, 2)
    assert.throws(() => deleteEntry(999), /Entry 999 not found/)
  })

  it('persists data and returns defensive copies', () => {
    const created = createEntry({
      date: '2025-03-01',
      type: 'INCOME',
      amount: 50,
      currency: 'EUR',
    })
    const listed = listEntries()[0]
    listed.amount = 999
    listed.note = 'mutated'
    const again = listEntries()[0]
    assert.equal(again.amount, 50)
    assert.equal(again.id, created.id)
    assert.ok(storage.getItem('savings-tracker-data-v1')?.includes('"amount":50'))

    // A new create continues ids after what was stored.
    const next = createEntry({ date: '2025-03-02', type: 'INCOME', amount: 5, currency: 'EUR' })
    assert.equal(next.id, 2)
  })

  it('validates input and defaults the date to today', () => {
    assert.throws(
      () => createEntry({ type: 'EXPENSE', category: 'RENT', amount: 0, currency: 'EUR' }),
      /Amount must be at least 0.01/,
    )
    assert.throws(
      () => createEntry({ type: 'EXPENSE', amount: 10, currency: 'EUR' }),
      /Expenses need a category/,
    )
    assert.throws(
      () => createEntry({ type: 'INCOME', amount: 10, currency: 'XYZ' }),
      /Unsupported currency: XYZ/,
    )
    assert.throws(
      () => createEntry({ type: 'INCOME', amount: 10, currency: 'EURO' }),
      /Currency must be a 3-letter ISO code/,
    )
    assert.throws(
      () =>
        createEntry({
          date: '2025-02-30',
          type: 'INCOME',
          amount: 10,
          currency: 'EUR',
        }),
      /Invalid date/,
    )
    const created = createEntry({ type: 'INCOME', amount: 10, currency: 'EUR' })
    assert.match(created.date, /^\d{4}-\d{2}-\d{2}$/)
    assert.throws(() => updateEntry(42, { type: 'INCOME', amount: 5, currency: 'EUR' }), /not found/)
  })
})

describe('currency rates', () => {
  it('uses a fresh cached rate table', async () => {
    setStorage(
      'savings-tracker-rates-v1',
      JSON.stringify({
        rates: { USD: 2, EUR: 1 },
        expiresAt: Date.now() + 60_000,
      }),
    )
    __resetOfflineBackendForTests()
    const response = await getRates()
    assert.equal(response.base, 'EUR')
    assert.equal(response.rates.USD, 2)
    assert.equal(response.rates.EUR, 1)
    assert.equal(response.rates.GBP, 0.85)
    const entry = createEntry({ type: 'INCOME', amount: 10, currency: 'USD' })
    assert.equal(entry.amountEur, 5)
  })

  it('refreshes from Frankfurter, persists and backs off on failure', async () => {
    let fetchCalls = 0
    const originalFetch = globalThis.fetch
    try {
      globalThis.fetch = (async () => {
        fetchCalls++
        return {
          ok: true,
          json: async () => ({ base: 'EUR', rates: { USD: 1.25, GBP: 0.8 } }),
        } as Response
      }) as typeof fetch

      const response = await getRates()
      assert.equal(fetchCalls, 1)
      assert.equal(response.rates.USD, 1.25)
      assert.equal(response.rates.GBP, 0.8)
      assert.equal(response.rates.JPY, 162)
      assert.equal(response.rates.EUR, 1)
      const cached = JSON.parse(storage.getItem('savings-tracker-rates-v1')!)
      assert.equal(cached.rates.USD, 1.25)
      assert.ok(cached.expiresAt > Date.now())

      // Fresh cache: no further request.
      await getRates()
      assert.equal(fetchCalls, 1)

      // Expired cache + network failure: keep the built-in table and do not hammer the API.
      storage.clear()
      __resetOfflineBackendForTests()
      globalThis.fetch = (async () => {
        fetchCalls++
        throw new Error('offline')
      }) as typeof fetch
      const fallback = await getRates()
      assert.equal(fallback.rates.USD, 1.08)
      assert.equal(fetchCalls, 2)
      await getRates()
      assert.equal(fetchCalls, 2)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('entries CSV', () => {
  it('exports and re-imports entries with escaping', async () => {
    createEntry({
      date: '2025-01-15',
      type: 'EXPENSE',
      category: 'GROCERIES',
      amount: 12.5,
      currency: 'EUR',
      note: 'lunch, "cheap"',
    })
    createEntry({
      date: '2025-01-16',
      type: 'INCOME',
      amount: 108,
      currency: 'USD',
      note: 'bonus',
    })

    const message = await downloadExport('entries', 'csv')
    assert.equal(message, 'Saved to Downloads/Savings Tracker/entries-export.csv')
    assert.equal(savedFiles.length, 1)
    const saved = savedFiles[0]
    assert.equal(saved.filename, 'entries-export.csv')
    assert.equal(saved.mimeType, 'text/csv')
    const csv = decodeText(saved.base64)
    const lines = csv.split('\r\n').filter(Boolean)
    assert.equal(lines[0], 'date,type,category,amount,currency,rate,amount_eur,note')
    assert.equal(lines[1], '2025-01-16,INCOME,,108,USD,1.08,100,bonus')
    assert.equal(lines[2], '2025-01-15,EXPENSE,GROCERIES,12.5,EUR,1,12.5,"lunch, ""cheap"""')
    assert.ok(csv.endsWith('\r\n'))

    storage.removeItem('savings-tracker-data-v1')
    const result = await uploadImport(
      new File([decodeBytes(saved.base64)], 'entries-export.csv', { type: 'text/csv' }),
    )
    assert.equal(result.layout, 'entries-csv')
    assert.equal(result.imported, 2)
    assert.equal(result.skipped, 0)
    const entries = listEntries().sort((a, b) => a.date.localeCompare(b.date))
    assert.equal(entries[0].note, 'lunch, "cheap"')
    assert.equal(entries[1].amountEur, 100)
    assert.equal(entries[1].exchangeRate, 1.08)
  })

  it('skips invalid rows and accepts files without a .csv extension', async () => {
    const csv = [
      'date,type,category,amount,currency,rate,amount_eur,note',
      '2025-01-15,EXPENSE,GROCERIES,12.5,EUR,1,12.5,ok',
      '2025-01-16,EXPENSE,,10,EUR,,,missing category',
      '2025-02-30,INCOME,,10,EUR,,,bad date',
      '2025-01-17,INCOME,,10,XYZ,,,bad currency',
      '2025-01-18,INCOME,,not-a-number,EUR,,,bad amount',
      '2025-01-19,INCOME,,10,EUR,,,no trailing newline',
    ].join('\r\n')
    const result = await uploadImport(new File([csv], 'import-without-extension'))
    assert.equal(result.imported, 2)
    assert.equal(result.skipped, 4)
    assert.match(result.message, /skipped 4 invalid rows/)

    await assert.rejects(
      () => uploadImport(new File([new Uint8Array([0, 1, 2, 3, 4])], 'weird.bin')),
      /Unsupported file type/,
    )
  })
})

describe('entries XLSX', () => {
  it('exports and re-imports entries as a workbook', async () => {
    createEntry({
      date: '2025-01-15',
      type: 'EXPENSE',
      category: 'TRANSPORT',
      amount: 25.5,
      currency: 'USD',
      note: 'train',
    })
    createEntry({
      date: '2025-01-20',
      type: 'INCOME',
      amount: 200,
      currency: 'EUR',
    })

    await downloadExport('entries', 'xlsx')
    const saved = savedFiles[0]
    assert.equal(saved.filename, 'entries-export.xlsx')
    assert.match(saved.mimeType, /spreadsheetml/)
    const bytes = decodeBytes(saved.base64)
    assert.equal(bytes[0], 0x50)
    assert.equal(bytes[1], 0x4b)

    storage.removeItem('savings-tracker-data-v1')
    const result = await uploadImport(
      new File([bytes], 'entries-export.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    )
    assert.equal(result.layout, 'entries-xlsx')
    assert.equal(result.imported, 2)
    assert.equal(result.skipped, 0)
    const entries = listEntries().sort((a, b) => a.date.localeCompare(b.date))
    assert.equal(entries[0].category, 'TRANSPORT')
    assert.equal(entries[0].amount, 25.5)
    assert.equal(entries[0].currency, 'USD')
    assert.equal(entries[0].note, 'train')
    // Rate is recomputed from the fallback table when importing (1 USD = 1.08 EUR).
    assert.equal(entries[0].exchangeRate, 1.08)
    assert.equal(entries[0].amountEur, 23.6111)
  })
})

describe('cashflow XLSX', () => {
  const header = [
    'Month',
    'Dad / Savings',
    'Other / Income',
    'Rent',
    'Groceries',
    'Transport',
    'Others',
    'Net Saved / Lost',
  ]

  it('auto-detects the cashflow layout and rolls the year over', async () => {
    const file = workbookFile([
      header,
      ['January', 1000, 100, 500, 50, 20, 30],
      ['February', 1000, 0, 500, 60, 10, 0],
      ['January', 1000, 0, 500, 0, 0, 0],
    ])
    const result = await uploadImport(file, { layout: 'auto', startYear: 2025 })
    assert.equal(result.layout, 'cashflow')
    assert.equal(result.imported, 12)
    assert.equal(result.skipped, 0)

    const summary = getSummary()
    assert.equal(summary.net, 1430)
    const entries = listEntries()
    assert.equal(entries.filter((entry) => entry.date.startsWith('2026-')).length, 2)
    assert.ok(entries.every((entry) => entry.currency === 'EUR' && entry.exchangeRate === 1))
    assert.ok(entries.some((entry) => entry.note === 'Dad / Savings'))
    assert.ok(entries.some((entry) => entry.note === 'Other / Income'))
    assert.ok(entries.some((entry) => entry.date === '2026-01-01' && entry.category === 'RENT'))
  })

  it('honours explicit years and exports the monthly summary block', async () => {
    await uploadImport(
      workbookFile([
        header,
        ['Jan 2024', -1000, 0, 500, 50, 20, 30],
        ['Feb 2024', 0, 0, 500, 60, 10, 0],
        ['Summary', '', '', '', '', '', ''],
      ]),
      { layout: 'cashflow', startYear: 2030 },
    )
    let entries = listEntries()
    assert.equal(entries.length, 8)
    assert.ok(entries.every((entry) => entry.date.startsWith('2024-')))
    assert.ok(entries.some((entry) => entry.type === 'INCOME' && entry.amount === 1000))

    await downloadExport('cashflow', 'xlsx')
    const saved = savedFiles[0]
    assert.equal(saved.filename, 'cashflow-export.xlsx')
    const workbook = XLSX.read(decodeBytes(saved.base64), { type: 'array' })
    assert.equal(workbook.SheetNames[0], 'main')
    const sheet = workbook.Sheets.main
    const rows = XLSX.utils.sheet_to_json<(string | number)[]>(sheet, {
      header: 1,
      raw: true,
      defval: '',
    })
    assert.deepEqual(rows[0].slice(0, 8), header)
    assert.deepEqual(rows[1].slice(0, 8), ['January 2024', 1000, 0, 500, 50, 20, 30, 400])
    assert.deepEqual(rows[2].slice(0, 8), ['February 2024', 0, 0, 500, 60, 10, 0, -570])
    assert.equal(rows[1][9], 'Total Saved / Lost')
    assert.equal(rows[1][10], -170)
    assert.equal(rows[3][9], 'Groceries')
    assert.equal(rows[3][10], 110)
    assert.equal(rows[4][9], 'Transport')
    assert.equal(rows[4][10], 30)
    assert.equal(rows[5][9], 'Others')
    assert.equal(rows[5][10], 30)

    // Re-import the exported workbook: files round-trip between web and Android.
    storage.removeItem('savings-tracker-data-v1')
    const reimported = await uploadImport(new File([decodeBytes(saved.base64)], 'cashflow.xlsx'))
    assert.equal(reimported.layout, 'cashflow')
    assert.equal(reimported.imported, 8)
    entries = listEntries()
    assert.equal(getSummary().net, -170)
    assert.equal(entries.filter((entry) => entry.date.startsWith('2024-')).length, 8)
  })
})

describe('native save errors', () => {
  it('surfaces bridge failures to the UI', async () => {
    failNextSave = true
    await assert.rejects(() => downloadExport('entries', 'csv'), /Disk full/)
  })
})

/** Converts a stored entry into the sync wire shape. */
function toSync(entry: Entry): SyncEntry {
  return {
    syncId: entry.syncId,
    date: entry.date,
    type: entry.type,
    category: entry.category,
    amount: entry.amount,
    currency: entry.currency,
    exchangeRate: entry.exchangeRate,
    amountEur: entry.amountEur,
    note: entry.note,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    deleted: entry.deleted === true,
  }
}

describe('sync support', () => {
  it('keeps deletions as hidden tombstones and excludes them everywhere', async () => {
    const kept = createEntry({ date: '2025-01-10', type: 'INCOME', amount: 100, currency: 'EUR' })
    const removed = createEntry({
      date: '2025-01-11',
      type: 'EXPENSE',
      category: 'RENT',
      amount: 40,
      currency: 'EUR',
    })
    deleteEntry(removed.id)

    assert.deepEqual(listEntries().map((entry) => entry.id), [kept.id])
    assert.equal(getSummary().expenses, 0)
    assert.equal(getSummary().net, 100)
    assert.throws(
      () => updateEntry(removed.id, { type: 'INCOME', amount: 1, currency: 'EUR' }),
      /not found/,
    )
    assert.throws(() => deleteEntry(removed.id), /not found/)

    // The tombstone is still stored for the next sync...
    const syncRows = listSyncEntries()
    assert.equal(syncRows.length, 2)
    assert.equal(syncRows.filter((entry) => entry.deleted).length, 1)
    // ...but never leaks into an export.
    await downloadExport('entries', 'csv')
    assert.equal(decodeText(savedFiles[0].base64).trim().split('\r\n').length, 2)
  })

  it('backfills sync ids for data stored before the sync feature', () => {
    setStorage(
      'savings-tracker-data-v1',
      JSON.stringify({
        entries: [
          {
            id: 1,
            date: '2025-01-10',
            type: 'INCOME',
            category: null,
            amount: 10,
            currency: 'EUR',
            exchangeRate: 1,
            amountEur: 10,
            note: null,
            createdAt: '2025-01-10T08:00:00.000Z',
            updatedAt: '2025-01-10T08:00:00.000Z',
          },
        ],
        nextId: 2,
      }),
    )
    __resetOfflineBackendForTests()

    const entries = listEntries()
    assert.equal(typeof entries[0].syncId, 'string')
    assert.ok(entries[0].syncId.length > 0)
    const persisted = JSON.parse(storage.getItem('savings-tracker-data-v1')!)
    assert.equal(persisted.entries[0].syncId, entries[0].syncId, 'the sync id is persisted right away')
    assert.equal(persisted.entries[0].deleted, false)
  })

  it('merges server entries with last-write-wins and applies tombstones', () => {
    const local = createEntry({ date: '2025-02-01', type: 'INCOME', amount: 10, currency: 'EUR' })
    const base = toSync(local)
    const newer = new Date(Date.parse(local.updatedAt) + 60_000).toISOString()
    const older = new Date(Date.parse(local.updatedAt) - 60_000).toISOString()

    const fresh: SyncEntry = {
      ...base,
      syncId: 'server-only',
      amount: 5,
      amountEur: 5,
      createdAt: newer,
      updatedAt: newer,
    }

    const result = applySyncEntries([
      { ...base, amount: 99, amountEur: 99, updatedAt: newer }, // wins
      { ...base, amount: 1, amountEur: 1, updatedAt: older }, // ignored
      fresh, // added
    ])
    assert.deepEqual(result, { added: 1, updated: 1, ignored: 1 })
    const entries = listEntries()
    assert.equal(entries.length, 2)
    assert.equal(entries.find((entry) => entry.syncId === local.syncId)?.amount, 99)
    assert.equal(entries.find((entry) => entry.syncId === 'server-only')?.amount, 5)

    // A server tombstone deletes the local entry.
    const target = listEntries().find((entry) => entry.syncId === local.syncId)!
    const tombstoneAt = new Date(Date.parse(newer) + 60_000).toISOString()
    applySyncEntries([{ ...toSync(target), deleted: true, updatedAt: tombstoneAt }])
    assert.equal(listEntries().length, 1)
    assert.equal(listEntries()[0].syncId, 'server-only')
  })
})

