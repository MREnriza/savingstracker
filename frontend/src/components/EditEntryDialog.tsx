import { useEffect, useMemo, useState } from 'react'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import { updateEntry } from '../api'
import { parseAmount, symbol } from '../format'
import { useI18n } from '../i18n'
import { EXPENSE_CATEGORIES, categoryKey, type Entry, type ExpenseCategory } from '../types'

/** Props for {@link EditEntryDialog}. */
interface Props {
  /** Entry being edited, or `null` when the dialog should be closed. */
  entry: Entry | null
  /** EUR-based rates used for the currency dropdown. */
  rates: Record<string, number>
  onClose: () => void
  /** Called after the update succeeded so the parent can refresh its data. */
  onSaved: () => void
  /** Reports validation or API errors to the parent's snackbar. */
  onError: (message: string) => void
}

/**
 * Modal form to change an entry's amount, currency, category (expenses only),
 * date and note. Type (income/expense) is fixed while editing.
 */
export default function EditEntryDialog({ entry, rates, onClose, onSaved, onError }: Props) {
  const { t } = useI18n()
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('EUR')
  const [category, setCategory] = useState<ExpenseCategory>('OTHER')
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!entry) return
    setAmount(String(entry.amount))
    setCurrency(entry.currency)
    setCategory(entry.category ?? 'OTHER')
    setDate(entry.date)
    setNote(entry.note ?? '')
  }, [entry])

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

  const handleSave = async () => {
    if (!entry) return
    const parsed = parseAmount(amount)
    if (parsed == null) {
      onError(t('notice.invalidAmount'))
      return
    }
    setSaving(true)
    try {
      await updateEntry(entry.id, {
        date,
        type: entry.type,
        category: entry.type === 'EXPENSE' ? category : null,
        amount: parsed,
        currency,
        note: note.trim() || null,
      })
      onSaved()
      onClose()
    } catch (err) {
      onError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={entry !== null} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ fontWeight: 600 }}>
        {entry?.type === 'INCOME' ? t('dialog.editIncome') : t('dialog.editExpense')}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            size="small"
            label={t('dialog.amount')}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            helperText={symbol(currency)}
            fullWidth
            autoFocus
          />
          <TextField
            select
            size="small"
            label={t('dialog.currency')}
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
            fullWidth
          >
            {currencies.map((code) => (
              <MenuItem key={code} value={code}>
                {code} · {symbol(code)}
              </MenuItem>
            ))}
          </TextField>
          {entry?.type === 'EXPENSE' && (
            <TextField
              select
              size="small"
              label={t('dialog.category')}
              value={category}
              onChange={(event) => setCategory(event.target.value as ExpenseCategory)}
              fullWidth
            >
              {EXPENSE_CATEGORIES.map((value) => (
                <MenuItem key={value} value={value}>
                  {t(categoryKey(value))}
                </MenuItem>
              ))}
            </TextField>
          )}
          <TextField
            size="small"
            label={t('dialog.date')}
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            InputLabelProps={{ shrink: true }}
            fullWidth
          />
          <TextField
            size="small"
            label={t('dialog.note')}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            fullWidth
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>{t('dialog.cancel')}</Button>
        <Button variant="contained" onClick={() => void handleSave()} disabled={saving}>
          {t('dialog.save')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
