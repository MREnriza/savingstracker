/**
 * Pure aggregation helpers that turn the flat entry list into chart data.
 */
import { EXPENSE_CATEGORIES, type Entry, type ExpenseCategory } from './types'

/** One month of the cash-flow series; all values are in EUR. */
export interface MonthPoint {
  /** Sortable key in `yyyy-MM` form. */
  key: string
  year: number
  /** 1-based month number (1 = January). */
  month: number
  income: number
  expenses: number
  /** `income - expenses`; positive means money was saved. */
  net: number
}

const round2 = (value: number) => Math.round(value * 100) / 100

/**
 * Builds a continuous monthly series from the first to the last month that has
 * entries. Months without entries are included with zeros so the trend line
 * has no gaps. Entries are summed using their stored EUR value.
 *
 * Time complexity is O(N + M), where N is the number of entries and M is the
 * number of months spanned: bucket keys come straight from the ISO date string
 * (`yyyy-MM`), the min/max keys are tracked in the same pass (no sort), and
 * zero-filled months are generated once at the end.
 */
export function monthlyTrend(entries: Entry[]): MonthPoint[] {
  // Entry dates are ISO `yyyy-MM-dd`, so the first seven characters already are
  // the `yyyy-MM` bucket key: no Date parsing or sorting is required. Tracking
  // the min/max key during the single pass keeps the whole function O(N);
  // entries are expected newest first, so every bucket is usually seen already.
  const totals = new Map<string, { income: number; expenses: number }>()
  let minKey = ''
  let maxKey = ''
  for (const entry of entries) {
    const key = entry.date.slice(0, 7)
    const bucket = totals.get(key)
    if (bucket) {
      if (entry.type === 'INCOME') {
        bucket.income += entry.amountEur
      } else {
        bucket.expenses += entry.amountEur
      }
    } else {
      totals.set(key, {
        income: entry.type === 'INCOME' ? entry.amountEur : 0,
        expenses: entry.type === 'EXPENSE' ? entry.amountEur : 0,
      })
    }
    if (minKey === '' || key < minKey) minKey = key
    if (maxKey === '' || key > maxKey) maxKey = key
  }
  if (totals.size === 0) {
    return []
  }

  const [startYear, startMonth] = minKey.split('-').map(Number)
  const [endYear, endMonth] = maxKey.split('-').map(Number)

  const points: MonthPoint[] = []
  let year = startYear
  let month = startMonth
  while (year < endYear || (year === endYear && month <= endMonth)) {
    const key = `${year}-${String(month).padStart(2, '0')}`
    const bucket = totals.get(key) ?? { income: 0, expenses: 0 }
    const income = round2(bucket.income)
    const expenses = round2(bucket.expenses)
    points.push({ key, year, month, income, expenses, net: round2(income - expenses) })
    month += 1
    if (month > 12) {
      month = 1
      year += 1
    }
  }
  return points
}

/** Sums EUR spending per expense category; every category is present in the result. */
export function categoryTotals(entries: Entry[]): Record<ExpenseCategory, number> {
  const totals = Object.fromEntries(
    EXPENSE_CATEGORIES.map((category) => [category, 0]),
  ) as Record<ExpenseCategory, number>

  for (const entry of entries) {
    if (entry.type === 'EXPENSE' && entry.category) {
      totals[entry.category] += entry.amountEur
    }
  }
  for (const category of EXPENSE_CATEGORIES) {
    totals[category] = round2(totals[category])
  }
  return totals
}
