import { useRef, useState } from 'react'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import FileDownloadIcon from '@mui/icons-material/FileDownloadOutlined'
import FileUploadIcon from '@mui/icons-material/FileUploadOutlined'
import MoreVertIcon from '@mui/icons-material/MoreVert'
import SyncIcon from '@mui/icons-material/Sync'
import { downloadExport, uploadImport } from '../api'
import { useI18n } from '../i18n'

/** Props for {@link ImportExportMenu}. */
interface Props {
  /** Called with the translated success message after an import. */
  onImported: (message: string) => void
  onError: (message: string) => void
  /** Opens the sync dialog; only provided inside the Android app. */
  onSync?: () => void
}

/**
 * Overflow menu in the header with import/export actions.
 *
 * Imports: cashflow.xlsx (asks for the year of the first row) and flat entries
 * files (CSV is always treated as entries; for XLSX/XLS the layout is
 * auto-detected from the header row). Exports: entries as CSV or XLSX, and the
 * monthly cashflow table as XLSX (ready for Google Sheets).
 */
export default function ImportExportMenu({ onImported, onError, onSync }: Props) {
  const { t } = useI18n()
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null)
  const [cashflowOpen, setCashflowOpen] = useState(false)
  const [startYear, setStartYear] = useState(String(new Date().getFullYear()))
  const entriesInput = useRef<HTMLInputElement>(null)

  const closeMenu = () => setAnchorEl(null)

  const run = async (action: () => Promise<string | null>) => {
    closeMenu()
    try {
      const message = await action()
      if (message) onImported(message)
    } catch (err) {
      onError((err as Error).message)
    }
  }

  const handleEntriesFile = async (file?: File) => {
    if (!file) return
    try {
      const result = await uploadImport(file)
      onImported(t('notice.imported').replace('{n}', String(result.imported)))
    } catch (err) {
      onError((err as Error).message)
    }
  }

  const handleCashflowFile = async (file?: File) => {
    if (!file) return
    const year = Number(startYear)
    if (!Number.isInteger(year) || year < 1900 || year > 2200) {
      onError(t('notice.invalidYear'))
      return
    }
    try {
      const result = await uploadImport(file, { layout: 'cashflow', startYear: year })
      onImported(t('notice.imported').replace('{n}', String(result.imported)))
      setCashflowOpen(false)
    } catch (err) {
      onError((err as Error).message)
    }
  }

  return (
    <>
      <IconButton
        onClick={(event) => setAnchorEl(event.currentTarget)}
        aria-label={t('menu.aria')}
      >
        <MoreVertIcon />
      </IconButton>

      <Menu anchorEl={anchorEl} open={anchorEl !== null} onClose={closeMenu}>
        {onSync && (
          <>
            <MenuItem onClick={() => { closeMenu(); onSync() }}>
              <ListItemIcon><SyncIcon fontSize="small" /></ListItemIcon>
              {t('menu.sync')}
            </MenuItem>
            <Divider />
          </>
        )}
        <MenuItem onClick={() => { closeMenu(); setCashflowOpen(true) }}>
          <ListItemIcon><FileUploadIcon fontSize="small" /></ListItemIcon>
          {t('menu.importCashflow')}
        </MenuItem>
        <MenuItem onClick={() => { closeMenu(); entriesInput.current?.click() }}>
          <ListItemIcon><FileUploadIcon fontSize="small" /></ListItemIcon>
          {t('menu.importEntries')}
        </MenuItem>
        <Divider />
        <MenuItem onClick={() => void run(() => downloadExport('entries', 'csv'))}>
          <ListItemIcon><FileDownloadIcon fontSize="small" /></ListItemIcon>
          {t('menu.exportEntriesCsv')}
        </MenuItem>
        <MenuItem onClick={() => void run(() => downloadExport('entries', 'xlsx'))}>
          <ListItemIcon><FileDownloadIcon fontSize="small" /></ListItemIcon>
          {t('menu.exportEntriesXlsx')}
        </MenuItem>
        <MenuItem onClick={() => void run(() => downloadExport('cashflow', 'xlsx'))}>
          <ListItemIcon><FileDownloadIcon fontSize="small" /></ListItemIcon>
          {t('menu.exportCashflow')}
        </MenuItem>
      </Menu>

      <input
        ref={entriesInput}
        type="file"
        accept=".csv,.xlsx,.xls"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          void handleEntriesFile(file)
        }}
      />

      <Dialog open={cashflowOpen} onClose={() => setCashflowOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{t('cashflow.title')}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {t('cashflow.hint')}
          </Typography>
          <TextField
            label={t('cashflow.year')}
            type="number"
            value={startYear}
            onChange={(event) => setStartYear(event.target.value)}
            fullWidth
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setCashflowOpen(false)}>{t('dialog.cancel')}</Button>
          <Button component="label" variant="contained">
            {t('cashflow.choose')}
            <input
              type="file"
              accept=".xlsx,.xls"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                void handleCashflowFile(file)
              }}
            />
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
