import { memo } from 'react'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { formatMoney } from '../format'
import { useI18n } from '../i18n'
import { categoryKey, type ExpenseCategory } from '../types'

const COLORS: Record<ExpenseCategory, string> = {
  RENT: '#6366f1',
  GROCERIES: '#10b981',
  TRANSPORT: '#f59e0b',
  OTHER: '#94a3b8',
}

const ORDER: ExpenseCategory[] = ['RENT', 'GROCERIES', 'TRANSPORT', 'OTHER']

/** Props for {@link CategoryBars}. */
interface Props {
  /** EUR expense totals keyed by category. */
  totals: Record<ExpenseCategory, number>
}

/**
 * Horizontal bar chart of spending per category with amount and percentage
 * share. Bars are scaled relative to the largest category. Wrapped in
 * `React.memo` so it only re-renders when the totals change.
 */
function CategoryBars({ totals }: Props) {
  const { t, locale } = useI18n()
  const max = Math.max(1, ...ORDER.map((category) => totals[category]))
  const grandTotal = ORDER.reduce((sum, category) => sum + totals[category], 0)

  return (
    <Stack spacing={1.75}>
      {ORDER.map((category) => {
        const value = totals[category]
        const share = grandTotal > 0 ? Math.round((value / grandTotal) * 100) : 0
        return (
          <Box key={category}>
            <Stack direction="row" justifyContent="space-between" alignItems="baseline" sx={{ mb: 0.5 }}>
              <Typography variant="body2">{t(categoryKey(category))}</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                {formatMoney(value, 'EUR', locale)} · {share}%
              </Typography>
            </Stack>
            <Box sx={{ height: 8, borderRadius: 99, bgcolor: 'action.hover', overflow: 'hidden' }}>
              <Box
                sx={{
                  width: `${(value / max) * 100}%`,
                  height: '100%',
                  borderRadius: 99,
                  bgcolor: COLORS[category],
                  transition: 'width 200ms',
                }}
              />
            </Box>
          </Box>
        )
      })}
    </Stack>
  )
}

export default memo(CategoryBars)
