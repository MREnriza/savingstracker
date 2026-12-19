/**
 * Application theme factory.
 *
 * Creates the minimal, flat Material UI theme for the requested colour mode.
 * Components read palette, border and background tokens from here so light and
 * dark mode stay consistent; the only intentional exceptions are the four fixed
 * category-bar accent colours in `CategoryBars`, which read well on both modes.
 *
 * Palette overview:
 * - primary: blue accent (used for the add button and the net-savings line)
 * - success: green (income amounts, chart bars)
 * - error:   red (expense amounts, chart bars)
 * - background.default is the page colour, background.paper the card colour
 * - divider is the 1px border colour used on outlined cards
 */
import { createTheme, type PaletteMode } from '@mui/material/styles'

/**
 * Builds the MUI theme for `mode`.
 *
 * @param mode `'light'` or `'dark'`
 */
export function createAppTheme(mode: PaletteMode) {
  const dark = mode === 'dark'
  return createTheme({
    palette: {
      mode,
      primary: {
        main: dark ? '#60a5fa' : '#2563eb',
        dark: dark ? '#3b82f6' : '#1d4ed8',
        contrastText: dark ? '#0b1118' : '#ffffff',
      },
      success: { main: dark ? '#4ade80' : '#16a34a' },
      error: { main: dark ? '#f87171' : '#dc2626' },
      background: dark
        ? { default: '#0f1115', paper: '#161a21' }
        : { default: '#fafafa', paper: '#ffffff' },
      text: dark
        ? { primary: '#e5e7eb', secondary: '#9ca3af' }
        : { primary: '#111827', secondary: '#6b7280' },
      divider: dark ? '#262b33' : '#e5e7eb',
    },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
      button: { textTransform: 'none', fontWeight: 500 },
      h6: { fontWeight: 600, fontSize: '1rem' },
    },
    components: {
      MuiPaper: { defaultProps: { elevation: 0 } },
      MuiButton: { defaultProps: { disableElevation: true } },
      MuiIconButton: { defaultProps: { size: 'small' } },
    },
  })
}
