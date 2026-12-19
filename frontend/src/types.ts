/**
 * Shared domain types mirroring the backend DTOs.
 */

/** Income adds to savings, expense subtracts from it. */
export type EntryType = 'INCOME' | 'EXPENSE'

/** Fixed expense categories (income entries have no category). */
export type ExpenseCategory = 'RENT' | 'GROCERIES' | 'TRANSPORT' | 'OTHER'

/** An entry as returned by the API. */
export interface Entry {
  id: number
  /** Stable cross-device identifier used by the sync protocol. */
  syncId: string
  /** ISO date `yyyy-MM-dd`. */
  date: string
  type: EntryType
  category: ExpenseCategory | null
  /** Original amount in `currency`. */
  amount: number
  currency: string
  /** Units of `currency` per 1 EUR when the entry was recorded. */
  exchangeRate: number
  /** EUR equivalent used for totals and charts. */
  amountEur: number
  note: string | null
  createdAt: string
  updatedAt: string
  /** Sync tombstone: deleted entries stay stored so the deletion can propagate. */
  deleted?: boolean
}

/**
 * An entry as exchanged with the sync server: everything but the local
 * numeric id, with the tombstone flag always present.
 */
export interface SyncEntry {
  syncId: string
  date: string
  type: EntryType
  category: ExpenseCategory | null
  amount: number
  currency: string
  exchangeRate: number
  amountEur: number
  note: string | null
  createdAt: string
  updatedAt: string
  deleted: boolean
}

/** Payload for creating or updating an entry. */
export interface NewEntry {
  /** Defaults to today on the backend when omitted. */
  date?: string
  type: EntryType
  category?: ExpenseCategory | null
  amount: number
  /** Defaults to EUR when omitted. */
  currency: string
  note?: string | null
}

/** Aggregated EUR totals returned by `/api/summary`. */
export interface Summary {
  income: number
  expenses: number
  net: number
  expensesByCategory: Partial<Record<ExpenseCategory, number>>
}

/** Result of an import request. */
export interface ImportResult {
  layout: string
  imported: number
  skipped: number
  message: string
}

/** Ordered list of expense categories used in selects and charts. */
export const EXPENSE_CATEGORIES: ExpenseCategory[] = ['RENT', 'GROCERIES', 'TRANSPORT', 'OTHER']

/**
 * Translation key for a category, e.g. `RENT` -> `"category.rent"`.
 */
export function categoryKey(category: ExpenseCategory): string {
  return `category.${category.toLowerCase()}`
}
