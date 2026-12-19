import { useMemo } from 'react'
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown'
import InputBase from '@mui/material/InputBase'
import MenuItem from '@mui/material/MenuItem'
import Paper from '@mui/material/Paper'
import Select from '@mui/material/Select'
import { symbol } from '../format'
import { useI18n } from '../i18n'

/** Props for {@link AmountCard}. */
interface Props {
  /** Raw text in the amount input. */
  amount: string
  onAmountChange: (value: string) => void
  /** Selected ISO currency code. */
  currency: string
  onCurrencyChange: (value: string) => void
  /** EUR-based rates used to populate the currency dropdown. */
  rates: Record<string, number>
}

/**
 * Fixed-height amount field with a vertically centred numeric input and a
 * compact currency selector on the right. The sorted currency list is memoised
 * on the rate table so typing does not re-sort it on every keystroke.
 */
export default function AmountCard({ amount, onAmountChange, currency, onCurrencyChange, rates }: Props) {
  const { t } = useI18n()

  // Only recompute when the rate table changes, not on every amount keystroke.
  const currencies = useMemo(
    () =>
      Object.keys(rates).sort((a, b) => {
        if (a === 'EUR') return -1
        if (b === 'EUR') return 1
        return a.localeCompare(b)
      }),
    [rates],
  )

  return (
    <Paper
      variant="outlined"
      sx={{
        flex: 1,
        minWidth: 0,
        height: 64,
        px: 2,
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        borderRadius: 2.5,
      }}
    >
      <InputBase
        value={amount}
        onChange={(event) => onAmountChange(event.target.value)}
        placeholder="0.00"
        inputProps={{ inputMode: 'decimal', 'aria-label': t('dialog.amount') }}
        sx={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          alignItems: 'center',
          fontSize: '1.75rem',
          fontWeight: 500,
          lineHeight: 1,
          '& input': {
            p: 0,
            height: 40,
            lineHeight: '40px',
            '&::placeholder': { color: 'text.disabled', opacity: 1 },
          },
        }}
      />

      <Select
        variant="standard"
        disableUnderline
        value={currency}
        onChange={(event) => onCurrencyChange(event.target.value)}
        IconComponent={ArrowDropDownIcon}
        inputProps={{ 'aria-label': t('dialog.currency') }}
        sx={{
          flexShrink: 0,
          fontSize: '0.9rem',
          fontWeight: 500,
          color: 'text.secondary',
          '& .MuiSelect-select': { py: 0.5, pl: 0.5, pr: '22px !important' },
          '& .MuiSelect-icon': { right: 0, fontSize: '1.25rem' },
        }}
      >
        {currencies.map((code) => (
          <MenuItem key={code} value={code} sx={{ fontSize: '0.9rem' }}>
            {code} · {symbol(code)}
          </MenuItem>
        ))}
      </Select>
    </Paper>
  )
}
