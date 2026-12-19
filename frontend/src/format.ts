/**
 * Currency and number formatting helpers shared across the UI.
 *
 * All `Intl` formatter instances are created once per locale (and currency) and
 * cached, because constructing them is far more expensive than formatting a
 * value and lists call `formatMoney` once per row.
 */

/** Display symbols for the currencies supported by the backend. */
export const CURRENCY_SYMBOLS: Record<string, string> = {
  EUR: '€',
  USD: '$',
  GBP: '£',
  JPY: '¥',
  CHF: 'CHF',
  CAD: 'C$',
  AUD: 'A$',
  NZD: 'NZ$',
  CNY: '¥',
  HKD: 'HK$',
  SGD: 'S$',
  KRW: '₩',
  INR: '₹',
  IDR: 'Rp',
  MYR: 'RM',
  PHP: '₱',
  THB: '฿',
  VND: '₫',
  QAR: 'QR',
  SAR: 'SR',
  AED: 'AED',
  ILS: '₪',
  TRY: '₺',
  PLN: 'zł',
  SEK: 'kr',
  NOK: 'kr',
  DKK: 'kr',
  CZK: 'Kč',
  HUF: 'Ft',
  RON: 'lei',
  BGN: 'лв',
  ISK: 'kr',
  BRL: 'R$',
  MXN: 'MX$',
  ZAR: 'R',
  EGP: 'E£',
  NGN: '₦',
  PKR: '₨',
  BDT: '৳',
  TWD: 'NT$',
  KZT: '₸',
  UAH: '₴',
}

/** Returns the short symbol for a currency code, falling back to the code itself. */
export function symbol(currency: string): string {
  return CURRENCY_SYMBOLS[currency] ?? currency
}

/**
 * Cache of `Intl.NumberFormat` instances keyed by `locale|currency`.
 * Constructing a formatter is comparatively expensive and it is immutable once
 * created, so reusing it makes rendering long lists O(1) per row instead of
 * rebuilding ICU state on every call.
 */
const moneyFormatters = new Map<string, Intl.NumberFormat>()

function moneyFormatter(locale: string, currency: string): Intl.NumberFormat {
  const key = `${locale}|${currency}`
  let formatter = moneyFormatters.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
    })
    moneyFormatters.set(key, formatter)
  }
  return formatter
}

/** Cache of `Intl.DateTimeFormat` instances for short day headings, keyed by locale. */
const dayFormatters = new Map<string, Intl.DateTimeFormat>()

function dayFormatter(locale: string): Intl.DateTimeFormat {
  let formatter = dayFormatters.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
    dayFormatters.set(locale, formatter)
  }
  return formatter
}

/**
 * Formats a value as currency for the given locale. Formatters are cached, so
 * repeated calls with the same locale/currency pair are cheap.
 *
 * @param value    numeric amount
 * @param currency ISO currency code (default EUR)
 * @param locale   BCP-47 locale used for grouping/decimal separators (default en-IE)
 */
export function formatMoney(value: number, currency = 'EUR', locale = 'en-IE'): string {
  try {
    return moneyFormatter(locale, currency).format(value)
  } catch {
    // Invalid locale or currency code: fall back to a plain symbol + number.
    return `${symbol(currency)} ${value.toFixed(2)}`
  }
}

/**
 * Parses user input into a positive amount. Accepts both "12.34" and "12,34"
 * and returns null for empty, non-numeric or non-positive input.
 */
export function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/\s/g, '').replace(',', '.')
  if (!cleaned) return null
  const value = Number(cleaned)
  return Number.isFinite(value) && value > 0 ? value : null
}

/** Formats an ISO date (`yyyy-MM-dd`) as a short day heading such as "Nov 20". */
export function formatDateHeader(date: string, locale = 'en-US'): string {
  try {
    return dayFormatter(locale).format(new Date(`${date}T00:00:00`))
  } catch {
    // Invalid locale: fall back to a fixed English-style format.
    return new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }
}
