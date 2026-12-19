import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import { useI18n } from '../i18n'
import type { EntryType } from '../types'

/** Props for {@link TypeToggle}. */
interface Props {
  /** Active tab. */
  value: EntryType
  onChange: (value: EntryType) => void
}

/** Minimal underline tabs to switch the entry form between income and expenses. */
export default function TypeToggle({ value, onChange }: Props) {
  const { t } = useI18n()
  return (
    <ToggleButtonGroup
      exclusive
      value={value}
      onChange={(_, next: EntryType | null) => {
        if (next) onChange(next)
      }}
      sx={{
        width: '100%',
        borderBottom: 1,
        borderColor: 'divider',
        '& .MuiToggleButton-root': {
          flex: 1,
          border: 0,
          borderBottom: '2px solid transparent',
          borderRadius: 0,
          py: 1,
          color: 'text.secondary',
          fontSize: '0.95rem',
        },
        '& .MuiToggleButton-root:hover': { bgcolor: 'action.hover' },
        '& .MuiToggleButton-root.Mui-selected': {
          color: 'text.primary',
          borderBottomColor: 'primary.main',
          bgcolor: 'transparent',
        },
        '& .MuiToggleButton-root.Mui-selected:hover': { bgcolor: 'action.hover' },
      }}
    >
      <ToggleButton value="INCOME">{t('type.income')}</ToggleButton>
      <ToggleButton value="EXPENSE">{t('type.expenses')}</ToggleButton>
    </ToggleButtonGroup>
  )
}
