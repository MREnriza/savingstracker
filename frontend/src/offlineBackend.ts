/**
 * On-device backend used when the frontend runs inside the Android APK.
 *
 * The desktop/web app talks to the Spring Boot backend over `/api/**`. Inside
 * the APK there is no server process, so this module implements the same
 * operations in TypeScript: entries live in `localStorage`, exchange rates are
 * fetched from Frankfurter with the same offline fallback table as the Java
 * service, and CSV/XLSX import + export use SheetJS (loaded lazily so the
 * normal web bundle is unaffected).
 *
 * Behaviour mirrors the Java services closely (sorting, validation, rounding,
 * import layouts and export file names) so files round-trip between the two.
 */
import type {
  Entry,
  EntryType,
  ExpenseCategory,
  ImportResult,
  NewEntry,
  Summary,
  SyncEntry,
} from './types'

const DATA_KEY = 'savings-tracker-data-v1'
const RATES_KEY = 'savings-tracker-rates-v1'
const RATE_TTL_MS = 6 * 60 * 60 * 1000
const RATE_RETRY_MS = 15 * 60 * 1000
const RATE_TIMEOUT_MS = 4000
const MAX_LIST_ROWS = 1000

const ENTRY_HEADER = ['date', 'type', 'category', 'amount', 'currency', 'rate', 'amount_eur', 'note']
const CASHFLOW_HEADER = [
  'Month',
  'Dad / Savings',
  'Other / Income',
  'Rent',
  'Groceries',
  'Transport',
  'Others',
  'Net Saved / Lost',
]
const EXPENSE_CATEGORIES: ExpenseCategory[] = ['RENT', 'GROCERIES', 'TRANSPORT', 'OTHER']
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
const MONTH_NAMES_UPPER = MONTH_NAMES.map((name) => name.toUpperCase())

/** Fallback rates: units of the currency per 1 EUR (identical to CurrencyService.java). */
const KNOWN_RATES: Record<string, number> = {
  EUR: 1,
  USD: 1.08,
  GBP: 0.85,
  CHF: 0.94,
  JPY: 162.0,
  CAD: 1.47,
  AUD: 1.64,
  NZD: 1.78,
  CNY: 7.8,
  HKD: 8.42,
  SGD: 1.45,
  KRW: 1450,
  INR: 90.2,
  IDR: 17000,
  MYR: 4.8,
  PHP: 60.0,
  THB: 37.0,
  VND: 27000,
  QAR: 3.93,
  SAR: 4.05,
  AED: 3.97,
  ILS: 4.0,
  TRY: 37.1,
  PLN: 4.3,
  SEK: 11.3,
  NOK: 11.7,
  DKK: 7.46,
  CZK: 25.2,
  HUF: 400,
  RON: 4.97,
  BGN: 1.96,
  ISK: 150,
  BRL: 5.5,
  MXN: 18.5,
  ZAR: 20.0,
  EGP: 50.0,
  NGN: 1600,
  PKR: 300,
  BDT: 120,
  TWD: 34.0,
  KZT: 480,
  UAH: 42.0,
}

type XlsxModule = typeof import('xlsx')
type WorkSheet = import('xlsx').WorkSheet

/** In-memory shape persisted in localStorage. */
interface Database {
  entries: Entry[]
  nextId: number
}

/**
 * Generates a random UUID v4. Uses `crypto.randomUUID` when the WebView has
 * it and falls back to `getRandomValues`/Math.random on very old WebViews.
 */
function uuid(): string {
  const cryptoObj = typeof crypto !== 'undefined' ? crypto : undefined
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID()
  }
  const bytes = new Uint8Array(16)
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes)
  } else {
    for (let index = 0; index < bytes.length; index++) {
      bytes[index] = Math.floor(Math.random() * 256)
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** True when ISO timestamp `a` is strictly newer than `b` (numeric, so mixed precision works). */
function isNewer(a: string, b: string): boolean {
  const left = Date.parse(a)
  const right = Date.parse(b)
  return Number.isFinite(left) && Number.isFinite(right) && left > right
}

/** Returns true when the page is hosted inside the Android WebView shell. */
export function isAndroidApp(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.AndroidBridge?.saveFile === 'function' &&
    typeof window.AndroidBridge?.isAndroidApp === 'function' &&
    window.AndroidBridge.isAndroidApp()
  )
}

// ----------------------------------------------------------------- persistence

function freshDb(): Database {
  return { entries: [], nextId: 1 }
}

function isStoredEntry(value: unknown): value is Entry {
  if (!value || typeof value !== 'object') return false
  const entry = value as Record<string, unknown>
  return (
    typeof entry.id === 'number' &&
    Number.isInteger(entry.id) &&
    (entry.syncId === null || entry.syncId === undefined || typeof entry.syncId === 'string') &&
    (entry.deleted === null || entry.deleted === undefined || typeof entry.deleted === 'boolean') &&
    typeof entry.date === 'string' &&
    (entry.type === 'INCOME' || entry.type === 'EXPENSE') &&
    typeof entry.amount === 'number' &&
    Number.isFinite(entry.amount) &&
    typeof entry.currency === 'string' &&
    typeof entry.exchangeRate === 'number' &&
    Number.isFinite(entry.exchangeRate) &&
    typeof entry.amountEur === 'number' &&
    Number.isFinite(entry.amountEur) &&
    typeof entry.createdAt === 'string' &&
    typeof entry.updatedAt === 'string' &&
    (entry.category === null ||
      entry.category === undefined ||
      EXPENSE_CATEGORIES.includes(entry.category as ExpenseCategory)) &&
    (entry.note === null || entry.note === undefined || typeof entry.note === 'string')
  )
}

let cachedDbKey: string | null | undefined
let cachedDb: Database | undefined

function loadDb(): Database {
  let raw: string | null
  try {
    raw = localStorage.getItem(DATA_KEY)
  } catch {
    return freshDb()
  }
  // Reuse the parsed database while the stored JSON is unchanged. This avoids
  // re-parsing the whole localStorage payload for listEntries/getSummary or
  // consecutive operations; external storage edits change `raw` and invalidate.
  if (raw === cachedDbKey && cachedDb) return cachedDb
  if (!raw) {
    cachedDbKey = raw
    cachedDb = freshDb()
    return cachedDb
  }
  try {
    const parsed = JSON.parse(raw) as Partial<Database>
    if (!parsed || !Array.isArray(parsed.entries)) {
      cachedDbKey = raw
      cachedDb = freshDb()
      return cachedDb
    }
    const entries: Entry[] = []
    let backfilled = false
    for (const value of parsed.entries) {
      if (!isStoredEntry(value)) continue
      if (!value.syncId) {
        value.syncId = uuid()
        backfilled = true
      }
      if (value.deleted !== true) {
        value.deleted = false
      }
      entries.push({
        ...value,
        category: value.category ?? null,
        note: value.note ?? null,
      })
    }
    const maxId = entries.reduce((max, entry) => Math.max(max, entry.id), 0)
    const nextId =
      typeof parsed.nextId === 'number' && Number.isInteger(parsed.nextId) && parsed.nextId > maxId
        ? parsed.nextId
        : maxId + 1
    const db = { entries, nextId }
    if (backfilled) {
      // Persist the generated sync ids right away: regenerating them on every
      // launch would make the server treat the entries as new (duplicates).
      try {
        saveDb(db)
      } catch {
        cachedDbKey = raw
        cachedDb = db
      }
      return db
    }
    cachedDbKey = raw
    cachedDb = db
    return db
  } catch {
    cachedDbKey = raw
    cachedDb = freshDb()
    return cachedDb
  }
}

function invalidateDbCache(): void {
  cachedDbKey = undefined
  cachedDb = undefined
}

function saveDb(db: Database): void {
  let serialized: string
  try {
    serialized = JSON.stringify(db)
    localStorage.setItem(DATA_KEY, serialized)
  } catch {
    // Do not keep mutated-but-unsaved data in the cache.
    invalidateDbCache()
    throw new Error('Could not save data on this device')
  }
  cachedDbKey = serialized
  cachedDb = db
}

// ------------------------------------------------------------------ currencies

let activeRates: Record<string, number> = { ...KNOWN_RATES }
let ratesNextAttempt = 0
let ratesLoaded = false
let ratesRefresh: Promise<void> | null = null

function ensureRatesLoaded(): void {
  if (ratesLoaded) return
  ratesLoaded = true
  try {
    const raw = localStorage.getItem(RATES_KEY)
    if (!raw) return
    const cached = JSON.parse(raw) as { rates?: Record<string, unknown>; expiresAt?: unknown }
    const next: Record<string, number> = { ...KNOWN_RATES }
    if (cached?.rates && typeof cached.rates === 'object') {
      for (const [code, value] of Object.entries(cached.rates)) {
        const rate = Number(value)
        if (/^[A-Z]{3}$/.test(code) && Number.isFinite(rate) && rate > 0) {
          next[code] = rate
        }
      }
    }
    next.EUR = 1
    activeRates = next
    ratesNextAttempt = typeof cached.expiresAt === 'number' ? cached.expiresAt : 0
  } catch {
    // ignore corrupt cache and keep the built-in table
  }
}

async function refreshRates(): Promise<void> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), RATE_TIMEOUT_MS)
  try {
    const res = await fetch('https://api.frankfurter.dev/v1/latest?from=EUR', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body = (await res.json()) as { rates?: Record<string, unknown> }
    const next: Record<string, number> = { ...KNOWN_RATES, EUR: 1 }
    if (body?.rates && typeof body.rates === 'object') {
      for (const [code, value] of Object.entries(body.rates)) {
        const rate = Number(value)
        if (/^[A-Z]{3}$/.test(code) && Number.isFinite(rate) && rate > 0) {
          next[code] = rate
        }
      }
    }
    activeRates = next
    ratesNextAttempt = Date.now() + RATE_TTL_MS
    try {
      localStorage.setItem(
        RATES_KEY,
        JSON.stringify({ rates: activeRates, expiresAt: ratesNextAttempt }),
      )
    } catch {
      // storage full/unavailable: rates still work for this session
    }
  } catch {
    // keep the cached/fallback table and retry later
    ratesNextAttempt = Date.now() + RATE_RETRY_MS
  } finally {
    clearTimeout(timer)
  }
}

/** Mirrors `GET /api/rates`: cached EUR-based rates, refreshed from Frankfurter. */
export async function getRates(): Promise<{ base: string; rates: Record<string, number> }> {
  ensureRatesLoaded()
  if (Date.now() >= ratesNextAttempt) {
    if (!ratesRefresh) {
      ratesRefresh = refreshRates().finally(() => {
        ratesRefresh = null
      })
    }
    await ratesRefresh
  }
  return { base: 'EUR', rates: { ...activeRates } }
}

function normalizeCurrency(raw: string | null | undefined): string {
  if (raw == null || raw.trim() === '') return 'EUR'
  const code = raw.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(code)) {
    throw new Error('Currency must be a 3-letter ISO code')
  }
  return code
}

function rateFor(currency: string): number {
  ensureRatesLoaded()
  const rate = activeRates[currency]
  if (rate == null) throw new Error(`Unsupported currency: ${currency}`)
  return rate
}

/** Resets the in-memory rate and database caches; intended for tests. */
export function __resetOfflineBackendForTests(): void {
  ratesLoaded = false
  activeRates = { ...KNOWN_RATES }
  ratesNextAttempt = 0
  ratesRefresh = null
  cachedDbKey = undefined
  cachedDb = undefined
}

// ------------------------------------------------------------------- utilities

/** Half-up rounding matching BigDecimal.setScale(..., RoundingMode.HALF_UP). */
function roundHalfUp(value: number, decimals: number): number {
  const factor = 10 ** decimals
  const rounded = Math.round(Math.abs(value) * factor + Number.EPSILON) / factor
  return value < 0 ? -rounded : rounded
}

function toEur(amount: number, rate: number): number {
  if (!rate) return roundHalfUp(amount, 4)
  return roundHalfUp(amount / rate, 4)
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function localToday(): string {
  const now = new Date()
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

function validIsoDate(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }
  return value
}

function nowIso(): string {
  return new Date().toISOString()
}

function cloneEntry(entry: Entry): Entry {
  return { ...entry }
}

function compareNewestFirst(a: Entry, b: Entry): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1
  return b.id - a.id
}

/** Plain decimal representation like BigDecimal.stripTrailingZeros().toPlainString(). */
function plain(value: number): string {
  if (!Number.isFinite(value)) return ''
  if (value === 0) return '0'
  const text = value.toFixed(8)
  const trimmed = text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text
  return trimmed === '-0' ? '0' : trimmed
}

const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/

/** Strict decimal parser mirroring `new BigDecimal(raw.replace(",", "."))`. */
function parseDecimal(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.')
  if (!DECIMAL_PATTERN.test(cleaned)) return null
  const value = Number(cleaned)
  return Number.isFinite(value) ? value : null
}

// -------------------------------------------------------------------- entries

interface EntryValues {
  date: string
  type: EntryType
  category: ExpenseCategory | null
  amount: number
  currency: string
  exchangeRate: number
  amountEur: number
  note: string | null
}

function resolveEntryValues(input: NewEntry): EntryValues {
  if (!input || (input.type !== 'INCOME' && input.type !== 'EXPENSE')) {
    throw new Error('Invalid entry type')
  }
  const amount = Number(input.amount)
  if (!Number.isFinite(amount) || amount < 0.01) {
    throw new Error('Amount must be at least 0.01')
  }
  let category = input.category ?? null
  if (input.type === 'EXPENSE') {
    if (!category || !EXPENSE_CATEGORIES.includes(category)) {
      throw new Error('Expenses need a category')
    }
  } else {
    category = null
  }
  const date = input.date == null ? localToday() : validIsoDate(input.date)
  if (!date) throw new Error('Invalid date')
  const currency = normalizeCurrency(input.currency)
  const exchangeRate = rateFor(currency)
  if (input.note != null && String(input.note).length > 255) {
    throw new Error('Note must be at most 255 characters')
  }
  const roundedAmount = roundHalfUp(amount, 4)
  return {
    date,
    type: input.type,
    category,
    amount: roundedAmount,
    currency,
    exchangeRate,
    amountEur: toEur(roundedAmount, exchangeRate),
    note: input.note ?? null,
  }
}

/** Mirrors `GET /api/entries?type=&limit=1000` (newest first, tombstones hidden). */
export function listEntries(type?: EntryType): Entry[] {
  let rows = loadDb().entries.filter((entry) => !entry.deleted)
  if (type) rows = rows.filter((entry) => entry.type === type)
  return rows
    .slice()
    .sort(compareNewestFirst)
    .slice(0, MAX_LIST_ROWS)
    .map(cloneEntry)
}

/** Mirrors `POST /api/entries`. */
export function createEntry(input: NewEntry): Entry {
  const db = loadDb()
  const timestamp = nowIso()
  const entry: Entry = {
    id: db.nextId++,
    syncId: uuid(),
    ...resolveEntryValues(input),
    deleted: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  db.entries.push(entry)
  saveDb(db)
  return cloneEntry(entry)
}

/** Mirrors `PUT /api/entries/{id}`. */
export function updateEntry(id: number, input: NewEntry): Entry {
  const db = loadDb()
  const existing = db.entries.find((entry) => entry.id === id && !entry.deleted)
  if (!existing) throw new Error(`Entry ${id} not found`)
  Object.assign(existing, resolveEntryValues(input), { updatedAt: nowIso() })
  saveDb(db)
  return cloneEntry(existing)
}

/**
 * Mirrors `DELETE /api/entries/{id}`, as a tombstone: the entry stays stored
 * with `deleted: true` so the deletion can reach the other device on sync.
 */
export function deleteEntry(id: number): void {
  const db = loadDb()
  const entry = db.entries.find((candidate) => candidate.id === id && !candidate.deleted)
  if (!entry) throw new Error(`Entry ${id} not found`)
  entry.deleted = true
  entry.updatedAt = nowIso()
  saveDb(db)
}

/** Mirrors `GET /api/summary` (tombstones excluded). */
export function getSummary(): Summary {
  const byCategory: Record<ExpenseCategory, number> = {
    RENT: 0,
    GROCERIES: 0,
    TRANSPORT: 0,
    OTHER: 0,
  }
  let income = 0
  let expenses = 0
  for (const entry of loadDb().entries) {
    if (entry.deleted) continue
    const value = entry.amountEur
    if (entry.type === 'INCOME') {
      income += value
    } else {
      expenses += value
      if (entry.category) byCategory[entry.category] += value
    }
  }
  const expensesByCategory: Partial<Record<ExpenseCategory, number>> = {}
  for (const category of EXPENSE_CATEGORIES) {
    expensesByCategory[category] = roundHalfUp(byCategory[category], 2)
  }
  return {
    income: roundHalfUp(income, 2),
    expenses: roundHalfUp(expenses, 2),
    net: roundHalfUp(income - expenses, 2),
    expensesByCategory,
  }
}

// ------------------------------------------------------------------------ sync

/** Copies the wire fields of a sync entry (everything but the local id). */
function syncFields(entry: SyncEntry): Omit<Entry, 'id'> {
  return {
    syncId: entry.syncId,
    date: entry.date,
    type: entry.type,
    category: entry.category ?? null,
    amount: entry.amount,
    currency: entry.currency,
    exchangeRate: entry.exchangeRate,
    amountEur: entry.amountEur,
    note: entry.note ?? null,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    deleted: entry.deleted === true,
  }
}

/**
 * Returns every stored entry (tombstones included) in the shape the sync
 * server expects.
 */
export function listSyncEntries(): SyncEntry[] {
  return loadDb().entries.map((entry) => ({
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
  }))
}

/** Counts describing what one merge changed locally. */
export interface SyncMergeResult {
  added: number
  updated: number
  ignored: number
}

/**
 * Merges the server dataset into the local one with last-write-wins on
 * `updatedAt` (equal timestamps keep the local copy - the mirror image of the
 * server rule, so both sides converge on the server's version).
 *
 * @param remote entries returned by the sync endpoint, tombstones included
 */
export function applySyncEntries(remote: SyncEntry[]): SyncMergeResult {
  const db = loadDb()
  const bySyncId = new Map<string, Entry>()
  for (const entry of db.entries) bySyncId.set(entry.syncId, entry)
  let added = 0
  let updated = 0
  let ignored = 0
  for (const incoming of remote) {
    if (!incoming || typeof incoming.syncId !== 'string' || incoming.syncId === '') {
      ignored++
      continue
    }
    const local = bySyncId.get(incoming.syncId)
    if (!local) {
      const entry: Entry = { id: db.nextId++, ...syncFields(incoming) }
      db.entries.push(entry)
      bySyncId.set(entry.syncId, entry)
      added++
    } else if (isNewer(incoming.updatedAt, local.updatedAt)) {
      const { createdAt: _createdAt, ...fields } = syncFields(incoming)
      Object.assign(local, fields)
      updated++
    } else {
      ignored++
    }
  }
  if (added > 0 || updated > 0) saveDb(db)
  return { added, updated, ignored }
}

// ----------------------------------------------------------------------- import

interface ParsedMonth {
  month: number
  year: number | null
}

function parseMonth(label: string): ParsedMonth | null {
  if (!label || label.trim() === '') return null
  const parts = label.trim().split(/\s+/)
  const word = parts[0].toUpperCase()
  let month = 0
  for (let index = 0; index < MONTH_NAMES_UPPER.length; index++) {
    const candidate = MONTH_NAMES_UPPER[index]
    if (candidate === word || (word.length >= 3 && candidate.startsWith(word))) {
      month = index + 1
      break
    }
  }
  if (month === 0) return null
  let year: number | null = null
  if (parts.length > 1) {
    const digits = parts[1].replace(/[^0-9]/g, '')
    if (digits) {
      const parsed = Number.parseInt(digits, 10)
      if (parsed >= 1900 && parsed <= 2200) year = parsed
    }
  }
  return { month, year }
}

function rowValue(row: string[], index: number): string {
  return index < row.length ? row[index].trim() : ''
}

function saveEntryRow(db: Database, row: string[]): void {
  if (row.length < 4) throw new Error('Not enough columns')
  const date = validIsoDate(rowValue(row, 0))
  if (!date) throw new Error('Invalid date')
  const typeRaw = rowValue(row, 1).toUpperCase()
  if (typeRaw !== 'INCOME' && typeRaw !== 'EXPENSE') throw new Error('Invalid type')
  const type = typeRaw as EntryType
  const categoryRaw = rowValue(row, 2)
  let category: ExpenseCategory | null = null
  if (categoryRaw !== '') {
    const upper = categoryRaw.toUpperCase()
    if (!EXPENSE_CATEGORIES.includes(upper as ExpenseCategory)) {
      throw new Error('Invalid category')
    }
    category = upper as ExpenseCategory
  }
  const amount = parseDecimal(rowValue(row, 3).replace(',', '.'))
  if (amount === null || amount <= 0) throw new Error('Amount must be positive')
  if (type === 'EXPENSE' && category === null) throw new Error('Expense without category')

  const currency = normalizeCurrency(rowValue(row, 4))
  const rateRaw = rowValue(row, 5)
  const amountEurRaw = rowValue(row, 6)
  let parsedRate: number | null = null
  if (rateRaw !== '') {
    parsedRate = parseDecimal(rateRaw)
    if (parsedRate === null) throw new Error('Invalid rate')
  }
  let parsedAmountEur: number | null = null
  if (amountEurRaw !== '') {
    parsedAmountEur = parseDecimal(amountEurRaw)
    if (parsedAmountEur === null) throw new Error('Invalid EUR amount')
  }
  const effectiveRate = parsedRate !== null ? parsedRate : rateFor(currency)
  const timestamp = nowIso()
  db.entries.push({
    id: db.nextId++,
    syncId: uuid(),
    deleted: false,
    date,
    type,
    category: type === 'EXPENSE' ? category : null,
    amount: roundHalfUp(amount, 4),
    currency,
    exchangeRate: effectiveRate,
    amountEur:
      parsedAmountEur !== null ? roundHalfUp(parsedAmountEur, 4) : toEur(amount, effectiveRate),
    note: rowValue(row, 7),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
}

function saveEntryRows(db: Database, rows: string[][], layout: string): ImportResult {
  let imported = 0
  let skipped = 0
  let first = true
  for (const row of rows) {
    if (first && row.length > 0 && 'date' === row[0].trim().toLowerCase()) {
      first = false
      continue
    }
    first = false
    try {
      saveEntryRow(db, row)
      imported++
    } catch {
      skipped++
    }
  }
  return {
    layout,
    imported,
    skipped,
    message: `Imported ${imported} entries${skipped > 0 ? `, skipped ${skipped} invalid rows` : ''}`,
  }
}

function parseCsvLine(line: string): string[] {
  const out: string[] = []
  let current = ''
  let quoted = false
  for (let index = 0; index < line.length; index++) {
    const ch = line[index]
    if (quoted) {
      if (ch === '"') {
        if (index + 1 < line.length && line[index + 1] === '"') {
          current += '"'
          index++
        } else {
          quoted = false
        }
      } else {
        current += ch
      }
    } else if (ch === '"') {
      quoted = true
    } else if (ch === ',') {
      out.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  out.push(current)
  return out
}

function parseCsv(bytes: Uint8Array): string[][] {
  let text = new TextDecoder('utf-8').decode(bytes)
  if (text.startsWith('\uFEFF')) text = text.slice(1)
  const rows: string[][] = []
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() !== '') rows.push(parseCsvLine(line))
  }
  return rows
}

function cellString(XLSX: XlsxModule, cell: import('xlsx').CellObject | undefined): string {
  if (!cell) return ''
  switch (cell.t) {
    case 's':
      return String(cell.v ?? '').trim()
    case 'n': {
      const format = typeof cell.z === 'string' ? cell.z : ''
      if (format && XLSX.SSF.is_date(format)) {
        const parsed = XLSX.SSF.parse_date_code(Number(cell.v))
        if (parsed) {
          return `${String(parsed.y).padStart(4, '0')}-${pad2(parsed.m)}-${pad2(parsed.d)}`
        }
      }
      return plain(Number(cell.v))
    }
    case 'd': {
      const date = cell.v as Date
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
    }
    case 'b':
      return String(Boolean(cell.v))
    default:
      return ''
  }
}

/** Reads the first sheet into absolute, trimmed string rows (columns A..H at least). */
function sheetRows(XLSX: XlsxModule, sheet: WorkSheet): string[][] {
  const ref = sheet['!ref']
  if (!ref) return []
  const range = XLSX.utils.decode_range(ref)
  const rows: string[][] = []
  const lastCol = Math.max(range.e.c, ENTRY_HEADER.length - 1)
  for (let r = 0; r <= range.e.r; r++) {
    const row: string[] = []
    for (let c = 0; c <= lastCol; c++) {
      row.push(cellString(XLSX, sheet[XLSX.utils.encode_cell({ r, c })]))
    }
    rows.push(row)
  }
  return rows
}

function saveCashflowCell(
  db: Database,
  date: string,
  type: EntryType,
  category: ExpenseCategory | null,
  raw: string,
  note: string | null,
): number {
  const value = parseDecimal(raw)
  if (value === null || value === 0) return 0
  const rounded = roundHalfUp(Math.abs(value), 4)
  const timestamp = nowIso()
  db.entries.push({
    id: db.nextId++,
    syncId: uuid(),
    deleted: false,
    date,
    type,
    category,
    amount: rounded,
    currency: 'EUR',
    exchangeRate: 1,
    amountEur: rounded,
    note,
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  return 1
}

function importCashflow(db: Database, rows: string[][], startYear?: number): ImportResult {
  let imported = 0
  let year = startYear ?? new Date().getFullYear()
  let lastMonth: number | null = null
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] ?? []
    const parsed = parseMonth(row[0] ?? '')
    if (!parsed) continue
    if (parsed.year !== null) {
      year = parsed.year
    } else if (lastMonth !== null && parsed.month < lastMonth) {
      year++
    }
    lastMonth = parsed.month
    const date = `${String(year).padStart(4, '0')}-${pad2(parsed.month)}-01`
    imported += saveCashflowCell(db, date, 'INCOME', null, row[1] ?? '', 'Dad / Savings')
    imported += saveCashflowCell(db, date, 'INCOME', null, row[2] ?? '', 'Other / Income')
    imported += saveCashflowCell(db, date, 'EXPENSE', 'RENT', row[3] ?? '', null)
    imported += saveCashflowCell(db, date, 'EXPENSE', 'GROCERIES', row[4] ?? '', null)
    imported += saveCashflowCell(db, date, 'EXPENSE', 'TRANSPORT', row[5] ?? '', null)
    imported += saveCashflowCell(db, date, 'EXPENSE', 'OTHER', row[6] ?? '', null)
  }
  return {
    layout: 'cashflow',
    imported,
    skipped: 0,
    message: `Imported ${imported} entries from the cashflow table`,
  }
}

function importEntriesXlsx(db: Database, rows: string[][]): ImportResult {
  const filtered = rows
    .map((row) => row.slice(0, ENTRY_HEADER.length))
    .filter((row) => row.some((value) => value.trim() !== ''))
  return saveEntryRows(db, filtered, 'entries-xlsx')
}

async function importWorkbook(
  db: Database,
  bytes: Uint8Array,
  layout: string,
  startYear?: number,
): Promise<ImportResult> {
  const XLSX = await import('xlsx')
  let workbook: import('xlsx').WorkBook
  try {
    workbook = XLSX.read(bytes, { type: 'array', cellNF: true, cellDates: false })
  } catch {
    throw new Error('Could not read workbook')
  }
  const sheetName = workbook.SheetNames[0]
  if (!sheetName) return saveEntryRows(db, [], 'entries-xlsx')
  const rows = sheetRows(XLSX, workbook.Sheets[sheetName])
  const a1 = (rows[0]?.[0] ?? '').toLowerCase()
  const normalizedLayout = layout.toLowerCase()
  const cashflow =
    normalizedLayout === 'cashflow' || (normalizedLayout === 'auto' && a1.includes('month'))
  return cashflow ? importCashflow(db, rows, startYear) : importEntriesXlsx(db, rows)
}

async function readFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    return new Uint8Array(await file.arrayBuffer())
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'))
    reader.readAsArrayBuffer(file)
  })
}

function isZip(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 0x03 && bytes[3] === 0x04) ||
      (bytes[2] === 0x05 && bytes[3] === 0x06) ||
      (bytes[2] === 0x07 && bytes[3] === 0x08))
  )
}

function isCfb(bytes: Uint8Array): boolean {
  const signature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
  return bytes.length >= signature.length && signature.every((byte, index) => bytes[index] === byte)
}

function looksLikeText(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 4096))
  for (const byte of sample) {
    if (byte === 0) return false
  }
  return true
}

/**
 * Mirrors `POST /api/import?layout=auto|cashflow|entries&startYear=`.
 * CSV is always treated as the entries layout; XLSX/XLS files auto-detect the
 * cashflow sheet by its "Month" header unless a layout is forced.
 */
export async function uploadImport(
  file: File,
  options: { layout?: string; startYear?: number } = {},
): Promise<ImportResult> {
  const name = (file?.name ?? '').toLowerCase()
  const layout = options.layout ?? 'auto'
  const db = loadDb()
  let result: ImportResult
  try {
    if (name.endsWith('.csv')) {
      result = saveEntryRows(db, parseCsv(await readFileBytes(file)), 'entries-csv')
    } else if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
      result = await importWorkbook(db, await readFileBytes(file), layout, options.startYear)
    } else {
      // Some Android document providers hand over files without a useful extension.
      const bytes = await readFileBytes(file)
      if (isZip(bytes) || isCfb(bytes)) {
        result = await importWorkbook(db, bytes, layout, options.startYear)
      } else if (looksLikeText(bytes)) {
        result = saveEntryRows(db, parseCsv(bytes), 'entries-csv')
      } else {
        throw new Error('Unsupported file type. Use .csv or .xlsx')
      }
    }
    saveDb(db)
    return result
  } catch (err) {
    // Parsing or saving failed after possible partial in-memory changes: drop
    // the cache so the next read reloads the last persisted state.
    invalidateDbCache()
    throw err
  }
}

// ----------------------------------------------------------------------- export

function csvEscape(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

function csvRow(values: string[]): string {
  return values.map(csvEscape).join(',')
}

function buildEntriesCsv(entries: Entry[]): string {
  const lines = [ENTRY_HEADER.join(',')]
  for (const entry of entries) {
    lines.push(
      csvRow([
        entry.date,
        entry.type,
        entry.category ?? '',
        plain(entry.amount),
        entry.currency,
        plain(entry.exchangeRate),
        plain(entry.amountEur),
        entry.note ?? '',
      ]),
    )
  }
  return `${lines.join('\r\n')}\r\n`
}

async function buildEntriesXlsx(entries: Entry[]): Promise<Uint8Array> {
  const XLSX = await import('xlsx')
  const rows: (string | number)[][] = [ENTRY_HEADER]
  for (const entry of entries) {
    rows.push([
      entry.date,
      entry.type,
      entry.category ?? '',
      entry.amount,
      entry.currency,
      entry.exchangeRate,
      entry.amountEur,
      entry.note ?? '',
    ])
  }
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  sheet['!cols'] = ENTRY_HEADER.map(() => ({ wch: 16 }))
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, 'entries')
  return new Uint8Array(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
}

interface CashflowBucket {
  dadSavings: number
  otherIncome: number
  rent: number
  groceries: number
  transport: number
  other: number
}

async function buildCashflowXlsx(entries: Entry[]): Promise<Uint8Array> {
  const XLSX = await import('xlsx')
  const months = new Map<string, CashflowBucket>()
  for (const entry of entries) {
    const key = entry.date.slice(0, 7)
    let bucket = months.get(key)
    if (!bucket) {
      bucket = { dadSavings: 0, otherIncome: 0, rent: 0, groceries: 0, transport: 0, other: 0 }
      months.set(key, bucket)
    }
    const value = entry.amountEur ?? 0
    if (entry.type === 'INCOME') {
      if ((entry.note ?? '').toLowerCase().includes('other')) {
        bucket.otherIncome += value
      } else {
        bucket.dadSavings += value
      }
    } else if (entry.category === 'RENT') {
      bucket.rent += value
    } else if (entry.category === 'GROCERIES') {
      bucket.groceries += value
    } else if (entry.category === 'TRANSPORT') {
      bucket.transport += value
    } else if (entry.category === 'OTHER') {
      bucket.other += value
    }
  }

  const grid: (string | number)[][] = []
  const setCell = (rowIndex: number, colIndex: number, value: string | number) => {
    while (grid.length <= rowIndex) grid.push([])
    const row = grid[rowIndex]
    while (row.length < colIndex) row.push('')
    row[colIndex] = value
  }
  CASHFLOW_HEADER.forEach((label, index) => setCell(0, index, label))

  let rowIndex = 1
  let totalNet = 0
  let totalGroceries = 0
  let totalTransport = 0
  let totalOther = 0
  const sortedMonths = [...months.keys()].sort()
  for (const key of sortedMonths) {
    const bucket = months.get(key)!
    const year = Number(key.slice(0, 4))
    const month = Number(key.slice(5, 7))
    const dadSavings = roundHalfUp(bucket.dadSavings, 4)
    const otherIncome = roundHalfUp(bucket.otherIncome, 4)
    const rent = roundHalfUp(bucket.rent, 4)
    const groceries = roundHalfUp(bucket.groceries, 4)
    const transport = roundHalfUp(bucket.transport, 4)
    const other = roundHalfUp(bucket.other, 4)
    const net = roundHalfUp(
      dadSavings + otherIncome - rent - groceries - transport - other,
      4,
    )
    setCell(rowIndex, 0, `${MONTH_NAMES[month - 1]} ${year}`)
    setCell(rowIndex, 1, dadSavings)
    setCell(rowIndex, 2, otherIncome)
    setCell(rowIndex, 3, rent)
    setCell(rowIndex, 4, groceries)
    setCell(rowIndex, 5, transport)
    setCell(rowIndex, 6, other)
    setCell(rowIndex, 7, net)
    totalNet += net
    totalGroceries += groceries
    totalTransport += transport
    totalOther += other
    rowIndex++
  }

  // Summary block in columns J-K, matching ImportExportService.exportCashflow().
  setCell(1, 9, 'Total Saved / Lost')
  setCell(1, 10, roundHalfUp(totalNet, 4))
  setCell(3, 9, 'Groceries')
  setCell(3, 10, roundHalfUp(totalGroceries, 4))
  setCell(4, 9, 'Transport')
  setCell(4, 10, roundHalfUp(totalTransport, 4))
  setCell(5, 9, 'Others')
  setCell(5, 10, roundHalfUp(totalOther, 4))

  const sheet = XLSX.utils.aoa_to_sheet(grid)
  const range = XLSX.utils.decode_range(sheet['!ref'] ?? 'A1')
  for (let r = 1; r <= range.e.r; r++) {
    for (let c = 0; c <= 10; c++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })]
      if (cell && cell.t === 'n' && c !== 0) cell.z = '#,##0.00'
    }
  }
  sheet['!cols'] = [
    { wch: 18 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 15 },
    { wch: 2 },
    { wch: 20 },
  ]
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, 'main')
  return new Uint8Array(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

function saveWithBridge(filename: string, mimeType: string, bytes: Uint8Array): string {
  const bridge = typeof window !== 'undefined' ? window.AndroidBridge : undefined
  if (!bridge?.saveFile) throw new Error('Saving files is only available in the Android app')
  let response: string
  try {
    response = bridge.saveFile(filename, mimeType, bytesToBase64(bytes))
  } catch {
    throw new Error('Could not save the export')
  }
  let parsed: { ok?: boolean; message?: string } | null = null
  try {
    parsed = JSON.parse(response) as { ok?: boolean; message?: string }
  } catch {
    // fall through with a generic error
  }
  if (!parsed?.ok) throw new Error(parsed?.message || 'Could not save the export')
  return parsed.message || `Saved ${filename}`
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/**
 * Mirrors `GET /api/export` and saves the generated file on the device.
 *
 * @returns a user-facing confirmation message from the native bridge
 */
export async function downloadExport(
  layout: 'entries' | 'cashflow',
  format: 'csv' | 'xlsx',
): Promise<string> {
  const entries = loadDb()
    .entries.filter((entry) => !entry.deleted)
    .slice()
    .sort(compareNewestFirst)
  if (layout === 'cashflow') {
    const bytes = await buildCashflowXlsx(entries)
    return saveWithBridge('cashflow-export.xlsx', XLSX_MIME, bytes)
  }
  if (format === 'xlsx') {
    const bytes = await buildEntriesXlsx(entries)
    return saveWithBridge('entries-export.xlsx', XLSX_MIME, bytes)
  }
  const bytes = new TextEncoder().encode(buildEntriesCsv(entries))
  return saveWithBridge('entries-export.csv', 'text/csv', bytes)
}
