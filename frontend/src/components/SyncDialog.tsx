import { useEffect, useState } from 'react'
import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useI18n } from '../i18n'
import {
  loadSyncSettings,
  normalizeServerUrl,
  saveSyncSettings,
  syncNow,
  type SyncOutcome,
} from '../sync'

/** Props for {@link SyncDialog}. */
interface Props {
  open: boolean
  onClose: () => void
  /** Called after a successful sync (the caller reloads the lists). */
  onSynced: (outcome: SyncOutcome) => void
  onError: (message: string) => void
}

/**
 * Android-only dialog that configures the sync server and exchanges data with
 * it. The URL, token and last-sync time persist in localStorage; the
 * destructive "replace server data" action needs a second confirmation.
 */
export default function SyncDialog({ open, onClose, onSynced, onError }: Props) {
  const { t, locale } = useI18n()
  const [serverUrl, setServerUrl] = useState('')
  const [token, setToken] = useState('')
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmOverwrite, setConfirmOverwrite] = useState(false)

  useEffect(() => {
    if (!open) return
    const settings = loadSyncSettings()
    setServerUrl(settings.serverUrl)
    setToken(settings.token)
    setLastSyncAt(settings.lastSyncAt)
    setConfirmOverwrite(false)
  }, [open])

  const persist = (patch: { serverUrl?: string; token?: string }) => {
    saveSyncSettings({ ...loadSyncSettings(), ...patch })
  }

  const run = async (overwrite: boolean) => {
    setConfirmOverwrite(false)
    setBusy(true)
    try {
      const url = normalizeServerUrl(serverUrl)
      if (!url) throw new Error(t('sync.needUrl'))
      saveSyncSettings({ ...loadSyncSettings(), serverUrl: url, token: token.trim() })
      const outcome = await syncNow({ overwrite })
      setLastSyncAt(loadSyncSettings().lastSyncAt)
      onSynced(outcome)
      onClose()
    } catch (err) {
      onError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const formattedLastSync = lastSyncAt ? new Date(lastSyncAt).toLocaleString(locale) : null

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('sync.title')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <TextField
            label={t('sync.serverUrl')}
            placeholder="https://my-pc.tailnet.ts.net"
            value={serverUrl}
            onChange={(event) => {
              setServerUrl(event.target.value)
              persist({ serverUrl: event.target.value })
            }}
            fullWidth
            autoComplete="off"
          />
          <TextField
            label={t('sync.token')}
            type="password"
            value={token}
            onChange={(event) => {
              setToken(event.target.value)
              persist({ token: event.target.value })
            }}
            fullWidth
            autoComplete="off"
          />
          <Typography variant="body2" color="text.secondary">
            {formattedLastSync
              ? t('sync.lastSync').replace('{time}', formattedLastSync)
              : t('sync.never')}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {t('sync.hint')}
          </Typography>
          {confirmOverwrite && (
            <Alert
              severity="warning"
              action={
                <Stack direction="row" spacing={1}>
                  <Button color="error" size="small" onClick={() => void run(true)}>
                    {t('sync.overwriteYes')}
                  </Button>
                  <Button size="small" onClick={() => setConfirmOverwrite(false)}>
                    {t('dialog.cancel')}
                  </Button>
                </Stack>
              }
            >
              {t('sync.overwriteConfirm')}
            </Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, justifyContent: 'space-between' }}>
        <Button
          color="error"
          disabled={busy}
          onClick={() => setConfirmOverwrite(true)}
        >
          {t('sync.overwrite')}
        </Button>
        <Stack direction="row" spacing={1}>
          <Button onClick={onClose} disabled={busy}>
            {t('dialog.cancel')}
          </Button>
          <Button
            variant="contained"
            onClick={() => void run(false)}
            disabled={busy}
            startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            {t('sync.now')}
          </Button>
        </Stack>
      </DialogActions>
    </Dialog>
  )
}
