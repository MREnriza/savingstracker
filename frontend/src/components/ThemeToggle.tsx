import DarkModeIcon from '@mui/icons-material/DarkMode'
import LightModeIcon from '@mui/icons-material/LightMode'
import IconButton from '@mui/material/IconButton'
import type { PaletteMode } from '@mui/material'
import { useI18n } from '../i18n'

/** Props for {@link ThemeToggle}. */
interface Props {
  /** Currently active palette mode. */
  mode: PaletteMode
  /** Switches between light and dark. */
  onToggle: () => void
}

/** Header button showing a sun or moon icon to toggle the colour scheme. */
export default function ThemeToggle({ mode, onToggle }: Props) {
  const { t } = useI18n()
  return (
    <IconButton onClick={onToggle} aria-label={t('theme.toggle')}>
      {mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}
    </IconButton>
  )
}
