import { memo } from 'react'
import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { formatMoney } from '../format'
import { useI18n } from '../i18n'
import type { Summary } from '../types'

/** Props for {@link SummaryBar}. */
interface Props {
  /** Totals from `/api/summary`. */
  summary: Summary
}

/** Single figure (label above a formatted EUR amount) inside the summary row. */
function Stat({ label, value, color, locale }: { label: string; value: number; color?: string; locale: string }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" noWrap>
        {label}
      </Typography>
      <Typography
        sx={{ fontWeight: 600, fontSize: '0.95rem', fontVariantNumeric: 'tabular-nums', color }}
        noWrap
      >
        {formatMoney(value, 'EUR', locale)}
      </Typography>
    </Box>
  )
}

/**
 * Compact three-column summary: net saved, income and expenses (all in EUR).
 * Wrapped in `React.memo` so it only re-renders when the summary changes.
 */
function SummaryBar({ summary }: Props) {
  const { t, locale } = useI18n()
  return (
    <Paper variant="outlined" sx={{ p: 1.75, borderRadius: 2.5 }}>
      <Stack direction="row" spacing={2} justifyContent="space-between">
        <Stat
          label={t('summary.net')}
          value={summary.net}
          color={summary.net >= 0 ? 'success.main' : 'error.main'}
          locale={locale}
        />
        <Stat label={t('summary.income')} value={summary.income} locale={locale} />
        <Stat label={t('summary.expenses')} value={summary.expenses} locale={locale} />
      </Stack>
    </Paper>
  )
}

export default memo(SummaryBar)
