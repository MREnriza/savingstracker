import { memo, useMemo, useState } from 'react'
import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { useTheme } from '@mui/material/styles'
import { categoryTotals, monthlyTrend } from '../analytics'
import { useI18n } from '../i18n'
import type { Entry } from '../types'
import CategoryBars from './CategoryBars'
import TrendChart from './TrendChart'

type Range = 6 | 12 | 'all'

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <Stack direction="row" spacing={0.75} alignItems="center">
      <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: color }} />
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
    </Stack>
  )
}

/** Props for {@link Dashboard}. */
interface DashboardProps {
  /** All entries; the component derives its own monthly and category aggregates. */
  entries: Entry[]
}

/**
 * Right-hand column of the app: the monthly cash-flow chart (with a 6M / 12M /
 * All range switch) and the spending-by-category bars. Aggregations are
 * memoised on `entries` and the whole component is wrapped in `React.memo`, so
 * typing in the form does not recompute or re-render the charts.
 */
function Dashboard({ entries }: DashboardProps) {
  const { t } = useI18n()
  const theme = useTheme()
  const [range, setRange] = useState<Range>(12)

  const allPoints = useMemo(() => monthlyTrend(entries), [entries])
  const points = range === 'all' ? allPoints : allPoints.slice(-range)
  const totals = useMemo(() => categoryTotals(entries), [entries])
  const hasExpenses = Object.values(totals).some((value) => value > 0)

  return (
    <Stack spacing={2.5}>
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h6">{t('charts.cashflow')}</Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={range}
            onChange={(_, next: Range | null) => {
              if (next !== null) setRange(next)
            }}
            sx={{
              '& .MuiToggleButton-root': {
                px: 1.25,
                py: 0.25,
                fontSize: '0.75rem',
                borderColor: 'divider',
                color: 'text.secondary',
              },
              '& .MuiToggleButton-root.Mui-selected': {
                color: 'text.primary',
                bgcolor: 'action.selected',
              },
            }}
          >
            <ToggleButton value={6}>{t('charts.range6')}</ToggleButton>
            <ToggleButton value={12}>{t('charts.range12')}</ToggleButton>
            <ToggleButton value="all">{t('charts.rangeAll')}</ToggleButton>
          </ToggleButtonGroup>
        </Stack>

        {points.length === 0 ? (
          <Typography color="text.secondary" variant="body2" sx={{ py: 6, textAlign: 'center' }}>
            {t('charts.noData')}
          </Typography>
        ) : (
          <>
            <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap sx={{ mb: 1 }}>
              <Legend color={theme.palette.success.main} label={t('summary.income')} />
              <Legend color={theme.palette.error.main} label={t('summary.expenses')} />
              <Legend color={theme.palette.primary.main} label={t('charts.net')} />
            </Stack>
            <TrendChart points={points} />
          </>
        )}
      </Paper>

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3 }}>
        <Typography variant="h6" sx={{ mb: 2 }}>
          {t('charts.spending')}
        </Typography>
        {hasExpenses ? (
          <CategoryBars totals={totals} />
        ) : (
          <Typography color="text.secondary" variant="body2" sx={{ py: 4, textAlign: 'center' }}>
            {t('charts.noData')}
          </Typography>
        )}
      </Paper>
    </Stack>
  )
}

// `entries` only changes after a data refresh, so typing in the form does not
// re-run aggregations or re-render the charts.
export default memo(Dashboard)
