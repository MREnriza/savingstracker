import { useCallback, useEffect, useMemo, useState } from 'react'
import AddIcon from '@mui/icons-material/Add'
import RefreshIcon from '@mui/icons-material/Refresh'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import Container from '@mui/material/Container'
import CssBaseline from '@mui/material/CssBaseline'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogContentText from '@mui/material/DialogContentText'
import DialogTitle from '@mui/material/DialogTitle'
import IconButton from '@mui/material/IconButton'
import Snackbar from '@mui/material/Snackbar'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { ThemeProvider, useMediaQuery } from '@mui/material'
import type { PaletteMode } from '@mui/material'
import { createEntry, deleteEntry, getRates, getSummary, listEntries } from './api'
import AmountCard from './components/AmountCard'
import CategorySelect from './components/CategorySelect'
import Dashboard from './components/Dashboard'
import EditEntryDialog from './components/EditEntryDialog'
import HistoryList from './components/HistoryList'
import ImportExportMenu from './components/ImportExportMenu'
import LanguageMenu from './components/LanguageMenu'
import SummaryBar from './components/SummaryBar'
import SyncDialog from './components/SyncDialog'
import ThemeToggle from './components/ThemeToggle'
import TypeToggle from './components/TypeToggle'
import { formatMoney, parseAmount } from './format'
import {
  I18nContext,
  LOCALES,
  detectLanguage,
  isLanguage,
  translate,
  type Language,
} from './i18n'
import { isAndroidApp } from './offlineBackend'
import { isSyncConfigured, syncNow, type SyncOutcome } from './sync'
import { createAppTheme } from './theme'
import type { Entry, EntryType, ExpenseCategory, Summary } from './types'
import { PULL_THRESHOLD, usePullToRefresh } from './usePullToRefresh'

/** Snackbar payload shown after an action succeeds or fails. */
type Notice = { message: string; severity: 'success' | 'error' | 'info' }

/**
 * Root component of the Savings Tracker UI.
 *
 * Owns all application state and wires the providers together:
 * - colour mode: follows the OS preference until the user toggles it
 *   (persisted in `localStorage` under `color-mode`)
 * - language: device/browser language until the user picks one
 *   (persisted under `language`)
 * - entries, EUR summary and currency rates loaded from the backend
 *
 * Layout: a header with the title and utility menus, then a two-column grid
 * with the entry form + history on the left and the charts on the right
 * (stacked into one column on small screens).
 */
export default function App() {
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)')
  const [modeOverride, setModeOverride] = useState<PaletteMode | null>(() => {
    const stored = localStorage.getItem('color-mode')
    return stored === 'dark' || stored === 'light' ? stored : null
  })
  const mode: PaletteMode = modeOverride ?? (prefersDark ? 'dark' : 'light')
  const theme = useMemo(() => createAppTheme(mode), [mode])

  const [language, setLanguageState] = useState<Language>(() => {
    const stored = localStorage.getItem('language')
    return isLanguage(stored) ? stored : detectLanguage()
  })
  const setLanguage = (next: Language) => {
    setLanguageState(next)
    localStorage.setItem('language', next)
  }
  const i18n = useMemo(
    () => ({
      language,
      locale: LOCALES[language],
      t: (key: string) => translate(language, key),
      setLanguage,
    }),
    [language],
  )
  const t = i18n.t
  const locale = i18n.locale

  const [type, setType] = useState<EntryType>('EXPENSE')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('EUR')
  const [category, setCategory] = useState<ExpenseCategory>('GROCERIES')
  const [entries, setEntries] = useState<Entry[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [rates, setRates] = useState<Record<string, number>>({ EUR: 1 })
  const [editing, setEditing] = useState<Entry | null>(null)
  const [deleting, setDeleting] = useState<Entry | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [loading, setLoading] = useState(true)

  // Keep the Android status/navigation bars in sync with the in-app theme toggle.
  useEffect(() => {
    window.AndroidBridge?.setTheme?.(mode)
  }, [mode])

  const toggleMode = () => {
    const next: PaletteMode = mode === 'dark' ? 'light' : 'dark'
    setModeOverride(next)
    localStorage.setItem('color-mode', next)
  }

  const notify = useCallback((message: string, severity: Notice['severity'] = 'success') => {
    setNotice({ message, severity })
  }, [])

  /** Reloads entries and the EUR summary after any mutation or import. */
  const refresh = useCallback(async () => {
    try {
      const [list, totals] = await Promise.all([listEntries(), getSummary()])
      setEntries(list)
      setSummary(totals)
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    getRates()
      .then((response) => setRates(response.rates))
      .catch(() => {
        /* offline: EUR only */
      })
  }, [])

  const [syncOpen, setSyncOpen] = useState(false)

  /** Formats the local effect of a sync for the snackbar. */
  const describeSync = useCallback(
    (outcome: SyncOutcome) =>
      t('sync.done')
        .replace('{added}', String(outcome.added))
        .replace('{updated}', String(outcome.updated)),
    [t],
  )

  // Android: sync with the configured server right after launch. Failures are
  // silent so the app keeps working offline on the local data.
  useEffect(() => {
    if (!isAndroidApp() || !isSyncConfigured()) return
    syncNow()
      .then(() => refresh())
      .catch(() => {
        /* unreachable server: stay offline */
      })
  }, [refresh])

  /**
   * Manual refresh: in the APK this syncs with the server (opening the sync
   * dialog when none is configured); in the browser it reloads from the API.
   */
  const handleRefresh = useCallback(async () => {
    if (isAndroidApp()) {
      if (!isSyncConfigured()) {
        setSyncOpen(true)
        return
      }
      try {
        const outcome = await syncNow()
        await refresh()
        notify(describeSync(outcome))
      } catch (err) {
        notify((err as Error).message, 'error')
      }
      return
    }
    await refresh()
    getRates()
      .then((response) => setRates(response.rates))
      .catch(() => {
        /* offline: keep the current rates */
      })
    notify(t('notice.refreshed'))
  }, [describeSync, notify, refresh, t])

  const pull = usePullToRefresh(handleRefresh, isAndroidApp() && !syncOpen)

  /** Validates the amount and creates a new entry, then clears the input. */
  const handleAdd = async () => {
    const parsed = parseAmount(amount)
    if (parsed == null) {
      notify(t('notice.invalidAmount'), 'error')
      return
    }
    try {
      await createEntry({
        type,
        category: type === 'EXPENSE' ? category : null,
        amount: parsed,
        currency,
      })
      setAmount('')
      await refresh()
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  /** Confirms and deletes the entry selected for deletion. */
  const handleDelete = async () => {
    if (!deleting) return
    try {
      await deleteEntry(deleting.id)
      setDeleting(null)
      await refresh()
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const parsedAmount = parseAmount(amount)
  const converted =
    currency !== 'EUR' && parsedAmount != null && rates[currency]
      ? parsedAmount / rates[currency]
      : null

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <I18nContext.Provider value={i18n}>
        <Container maxWidth="lg" sx={{ py: { xs: 2.5, md: 4 } }}>
          <Stack spacing={3}>
            {isAndroidApp() && (
              <Box
                aria-hidden
                sx={{
                  height: pull.refreshing ? 32 : pull.distance,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  transition: pull.distance === 0 ? 'height 150ms ease' : 'none',
                }}
              >
                <CircularProgress
                  size={22}
                  variant={pull.refreshing ? 'indeterminate' : 'determinate'}
                  value={Math.min(100, (pull.distance / PULL_THRESHOLD) * 100)}
                />
              </Box>
            )}
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Typography variant="h6" sx={{ fontWeight: 700 }}>
                {t('app.title')}
              </Typography>
              <Stack direction="row" spacing={0.5} alignItems="center">
                {!isAndroidApp() && (
                  <IconButton aria-label={t('refresh.aria')} onClick={() => void handleRefresh()}>
                    <RefreshIcon />
                  </IconButton>
                )}
                <LanguageMenu />
                <ThemeToggle mode={mode} onToggle={toggleMode} />
                <ImportExportMenu
                  onSync={isAndroidApp() ? () => setSyncOpen(true) : undefined}
                  onImported={(message) => {
                    notify(message)
                    void refresh()
                  }}
                  onError={(message) => notify(message, 'error')}
                />
              </Stack>
            </Stack>

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 420px) minmax(0, 1fr)' },
                gap: { xs: 3, md: 4 },
                alignItems: 'start',
              }}
            >
              <Box component="section" aria-label="Entry form and history">
                <Stack spacing={2}>
                  <TypeToggle value={type} onChange={setType} />

                  <Box>
                    <Stack direction="row" spacing={1.5} alignItems="center">
                      <AmountCard
                        amount={amount}
                        onAmountChange={setAmount}
                        currency={currency}
                        onCurrencyChange={setCurrency}
                        rates={rates}
                      />
                      <IconButton
                        aria-label={t('amount.addAria')}
                        onClick={() => void handleAdd()}
                        sx={{
                          width: 64,
                          height: 64,
                          flexShrink: 0,
                          borderRadius: 2.5,
                          bgcolor: 'primary.main',
                          color: 'primary.contrastText',
                          '&:hover': { bgcolor: 'primary.dark' },
                        }}
                      >
                        <AddIcon sx={{ fontSize: 28 }} />
                      </IconButton>
                    </Stack>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: 'block', minHeight: 18, mt: 0.75, pl: 0.5 }}
                    >
                      {converted != null ? `≈ ${formatMoney(converted, 'EUR', locale)}` : ' '}
                    </Typography>
                  </Box>

                  {type === 'EXPENSE' && <CategorySelect value={category} onChange={setCategory} />}

                  {summary && <SummaryBar summary={summary} />}

                  <Box sx={{ pt: 1 }}>
                    <HistoryList entries={entries} onEdit={setEditing} onDelete={setDeleting} />
                  </Box>

                  {loading && (
                    <Typography color="text.secondary" variant="body2">
                      {t('loading')}
                    </Typography>
                  )}
                </Stack>
              </Box>

              <Box component="section" aria-label="Data visualisations">
                <Dashboard entries={entries} />
              </Box>
            </Box>
          </Stack>

          <EditEntryDialog
            entry={editing}
            rates={rates}
            onClose={() => setEditing(null)}
            onSaved={() => {
              void refresh()
              notify(t('notice.entryUpdated'))
            }}
            onError={(message) => notify(message, 'error')}
          />

          {isAndroidApp() && (
            <SyncDialog
              open={syncOpen}
              onClose={() => setSyncOpen(false)}
              onSynced={(outcome) => {
                void refresh()
                notify(describeSync(outcome))
              }}
              onError={(message) => notify(message, 'error')}
            />
          )}

          <Dialog open={deleting !== null} onClose={() => setDeleting(null)} fullWidth maxWidth="xs">
            <DialogTitle>{t('dialog.deleteTitle')}</DialogTitle>
            <DialogContent>
              <DialogContentText>{t('dialog.deleteBody')}</DialogContentText>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
              <Button onClick={() => setDeleting(null)}>{t('dialog.cancel')}</Button>
              <Button color="error" variant="contained" onClick={() => void handleDelete()}>
                {t('dialog.delete')}
              </Button>
            </DialogActions>
          </Dialog>

          <Snackbar
            open={notice !== null}
            autoHideDuration={4000}
            onClose={() => setNotice(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
          >
            <Alert
              severity={notice?.severity ?? 'info'}
              onClose={() => setNotice(null)}
              variant="filled"
              sx={{ width: '100%' }}
            >
              {notice?.message}
            </Alert>
          </Snackbar>
        </Container>
      </I18nContext.Provider>
    </ThemeProvider>
  )
}
