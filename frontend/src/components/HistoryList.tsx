import { memo, useMemo } from 'react'
import Box from '@mui/material/Box'
import IconButton from '@mui/material/IconButton'
import List from '@mui/material/List'
import ListItem from '@mui/material/ListItem'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import DeleteIcon from '@mui/icons-material/DeleteOutline'
import EditIcon from '@mui/icons-material/EditOutlined'
import { formatDateHeader, formatMoney } from '../format'
import { useI18n } from '../i18n'
import { categoryKey, type Entry } from '../types'

/** Props for {@link HistoryList}. */
interface Props {
  /** Entries to display, expected newest first. */
  entries: Entry[]
  onEdit: (entry: Entry) => void
  onDelete: (entry: Entry) => void
}

/**
 * History of the loaded entries grouped by day. Each row shows the signed
 * original amount, category (or "Income"), the EUR equivalent for non-EUR
 * entries, and edit/delete actions. Notes are visible in the edit dialog.
 * Wrapped in `React.memo` so typing in the amount field does not re-render it.
 */
function HistoryList({ entries, onEdit, onDelete }: Props) {
  const { t, locale } = useI18n()

  const groups = useMemo(() => {
    const map = new Map<string, Entry[]>()
    for (const entry of entries) {
      const list = map.get(entry.date) ?? []
      list.push(entry)
      map.set(entry.date, list)
    }
    return [...map.entries()]
  }, [entries])

  return (
    <Box>
      <Typography variant="h6" sx={{ mb: 1 }}>
        {t('history.title')}
      </Typography>

      {groups.length === 0 && (
        <Typography color="text.secondary" variant="body2" sx={{ py: 4, textAlign: 'center' }}>
          {t('history.empty')}
        </Typography>
      )}

      {groups.map(([date, items]) => (
        <Box key={date} sx={{ mb: 2 }}>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
            {formatDateHeader(date, locale)}
          </Typography>
          <Paper variant="outlined" sx={{ mt: 0.75, borderRadius: 2.5, overflow: 'hidden' }}>
            <List disablePadding>
              {items.map((entry, index) => {
                const isIncome = entry.type === 'INCOME'
                const label = entry.category ? t(categoryKey(entry.category)) : t('type.income')
                return (
                  <ListItem
                    key={entry.id}
                    divider={index < items.length - 1}
                    sx={{ py: 0.75, '& .row-actions': { opacity: { xs: 1, md: 0 } }, '&:hover .row-actions': { opacity: 1 } }}
                    secondaryAction={
                      <Stack direction="row" className="row-actions" sx={{ transition: 'opacity 120ms' }}>
                        <IconButton aria-label="edit" onClick={() => onEdit(entry)}>
                          <EditIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                        <IconButton aria-label="delete" onClick={() => onDelete(entry)}>
                          <DeleteIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                      </Stack>
                    }
                  >
                    <Stack direction="row" spacing={1.5} alignItems="baseline" sx={{ minWidth: 0, flexWrap: 'wrap' }}>
                      <Typography
                        sx={{
                          fontWeight: 600,
                          fontSize: '0.9rem',
                          fontVariantNumeric: 'tabular-nums',
                          color: isIncome ? 'success.main' : 'error.main',
                        }}
                      >
                        {isIncome ? '+' : '−'} {formatMoney(entry.amount, entry.currency, locale)}
                      </Typography>
                      <Typography variant="body2">{label}</Typography>
                      {entry.currency !== 'EUR' && (
                        <Typography variant="caption" color="text.secondary">
                          ≈ {formatMoney(entry.amountEur, 'EUR', locale)}
                        </Typography>
                      )}
                    </Stack>
                  </ListItem>
                )
              })}
            </List>
          </Paper>
        </Box>
      ))}
    </Box>
  )
}

// Entries and setState callbacks are stable between mutations, so the (up to
// 1000-row) history does not re-render on every keystroke in the amount field.
export default memo(HistoryList)
