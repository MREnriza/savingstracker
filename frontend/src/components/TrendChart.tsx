import { memo } from 'react'
import Box from '@mui/material/Box'
import { useTheme } from '@mui/material/styles'
import type { MonthPoint } from '../analytics'
import { useI18n } from '../i18n'

const W = 720
const H = 260
const PAD = { top: 12, right: 8, bottom: 30, left: 44 }

/** Month abbreviations per locale, computed once per locale and reused. */
const monthLabels = new Map<string, string[]>()

function monthNames(locale: string): string[] {
  let labels = monthLabels.get(locale)
  if (!labels) {
    labels = Array.from({ length: 12 }, (_, index) =>
      new Date(2024, index, 1).toLocaleDateString(locale, { month: 'short' }),
    )
    monthLabels.set(locale, labels)
  }
  return labels
}

/**
 * Picks a human-friendly axis step (1, 2, 5 or 10 times a power of ten) so the
 * requested number of ticks roughly fits the value span.
 */
function niceStep(span: number, count: number): number {
  const rough = span / count || 1
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)))
  const norm = rough / magnitude
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10
  return step * magnitude
}

/** Formats axis numbers compactly: 1000 -> "1k", 1500000 -> "1.5M". */
function compact(value: number): string {
  const abs = Math.abs(value)
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (abs >= 1000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return String(Math.round(value))
}

/**
 * Pure SVG combined chart for one series of months.
 *
 * - green bars: income per month
 * - red bars: expenses per month
 * - blue line + dots: net saved (`income - expenses`) per month
 *
 * The Y axis is scaled to cover zero and every bar/line value (computed in a
 * single pass), with rounded "nice" tick steps. Each month has an invisible
 * hover column with a `<title>` tooltip showing the exact EUR values. X labels
 * are thinned automatically so they stay readable for long ranges, and month
 * abbreviations are cached per locale. Colours come from the active MUI theme.
 * Wrapped in `React.memo` so form input does not re-render the SVG.
 */
function TrendChart({ points }: { points: MonthPoint[] }) {
  const theme = useTheme()
  const { locale } = useI18n()
  const n = points.length
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom

  // Single pass over the series instead of spreading values into Math.min/max,
  // which stays safe even for very long "All" ranges.
  let rawMin = 0
  let rawMax = 1
  for (const point of points) {
    if (point.net < rawMin) rawMin = point.net
    const high = Math.max(point.income, point.expenses)
    if (high > rawMax) rawMax = high
  }
  const step = niceStep(rawMax - rawMin, 4)
  const min = Math.floor(rawMin / step) * step
  const max = Math.ceil(rawMax / step) * step

  const ticks: number[] = []
  for (let value = min; value <= max + step / 2; value += step) {
    ticks.push(Math.round(value * 100) / 100)
  }

  const y = (value: number) => PAD.top + ((max - value) / (max - min)) * plotH
  const x = (index: number) => PAD.left + ((index + 0.5) / n) * plotW
  const barW = Math.max(3, Math.min(12, (plotW / n) * 0.3))
  const zeroY = y(0)
  const labelEvery = Math.max(1, Math.ceil(n / 10))

  const names = monthNames(locale)
  const monthLabel = (p: MonthPoint) => names[p.month - 1]

  const netPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.net).toFixed(1)}`)
    .join(' ')

  return (
    <Box
      component="svg"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Monthly income, expenses and net savings"
      sx={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
    >
      {ticks.map((tick) => (
        <g key={tick}>
          <line
            x1={PAD.left}
            x2={W - PAD.right}
            y1={y(tick)}
            y2={y(tick)}
            stroke={theme.palette.divider}
            strokeWidth={1}
          />
          <text
            x={PAD.left - 8}
            y={y(tick)}
            textAnchor="end"
            dominantBaseline="middle"
            fontSize={11}
            fill={theme.palette.text.secondary}
          >
            {compact(tick)}
          </text>
        </g>
      ))}

      <line
        x1={PAD.left}
        x2={W - PAD.right}
        y1={zeroY}
        y2={zeroY}
        stroke={theme.palette.text.secondary}
        strokeOpacity={0.5}
        strokeWidth={1}
      />

      {points.map((p, i) => {
        const cx = x(i)
        const incomeH = Math.max(0, zeroY - y(p.income))
        const expenseH = Math.max(0, zeroY - y(p.expenses))
        const showLabel = i % labelEvery === 0 || i === n - 1
        return (
          <g key={p.key}>
            <rect
              x={cx - barW - 1}
              y={y(p.income)}
              width={barW}
              height={incomeH}
              rx={1.5}
              fill={theme.palette.success.main}
            />
            <rect
              x={cx + 1}
              y={y(p.expenses)}
              width={barW}
              height={expenseH}
              rx={1.5}
              fill={theme.palette.error.main}
            />
            {showLabel && (
              <text
                x={cx}
                y={H - 10}
                textAnchor="middle"
                fontSize={11}
                fill={theme.palette.text.secondary}
              >
                {monthLabel(p)}
                {i === 0 || p.month === 1 ? ` '${String(p.year).slice(2)}` : ''}
              </text>
            )}
            <rect
              x={PAD.left + (i / n) * plotW}
              y={PAD.top}
              width={plotW / n}
              height={plotH}
              fill="transparent"
            >
              <title>
                {`${monthLabel(p)} ${p.year} — +${p.income.toFixed(2)} / −${p.expenses.toFixed(2)} EUR, net ${p.net.toFixed(2)} EUR`}
              </title>
            </rect>
          </g>
        )
      })}

      <path
        d={netPath}
        fill="none"
        stroke={theme.palette.primary.main}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {n <= 18 &&
        points.map((p, i) => (
          <circle key={p.key} cx={x(i)} cy={y(p.net)} r={2.5} fill={theme.palette.primary.main} />
        ))}
    </Box>
  )
}

// Memoised so typing in the amount field does not re-render the SVG.
export default memo(TrendChart)
