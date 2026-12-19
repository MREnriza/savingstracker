import FormControl from '@mui/material/FormControl'
import InputLabel from '@mui/material/InputLabel'
import MenuItem from '@mui/material/MenuItem'
import Select from '@mui/material/Select'
import { useI18n } from '../i18n'
import { EXPENSE_CATEGORIES, categoryKey, type ExpenseCategory } from '../types'

/** Props for {@link CategorySelect}. */
interface Props {
  /** Currently selected expense category. */
  value: ExpenseCategory
  onChange: (value: ExpenseCategory) => void
}

/** Dropdown to pick one of the four expense categories; labels are translated. */
export default function CategorySelect({ value, onChange }: Props) {
  const { t } = useI18n()
  return (
    <FormControl fullWidth size="small">
      <InputLabel id="category-label">{t('category.label')}</InputLabel>
      <Select
        labelId="category-label"
        label={t('category.label')}
        value={value}
        onChange={(event) => onChange(event.target.value as ExpenseCategory)}
        sx={{ borderRadius: 2.5 }}
      >
        {EXPENSE_CATEGORIES.map((category) => (
          <MenuItem key={category} value={category}>
            {t(categoryKey(category))}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  )
}
