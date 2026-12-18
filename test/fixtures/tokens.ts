export type Theme = 'light' | 'dark'

const FONTS = {
  '--orca-font-sans':
    "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  '--orca-font-mono': "ui-monospace, 'SF Mono', 'Cascadia Code', Menlo, Consolas, monospace",
  '--orca-radius': '0.625rem'
}

// Plausible values for every variable Orca gives a frame (plugin-theme-tokens.md, "Frame CSS
// variables"), and only those, so the panel is drawn here with what it gets in Orca.
export const TOKENS: Record<Theme, Record<string, string>> = {
  light: {
    '--orca-background': '#ffffff',
    '--orca-foreground': '#171717',
    '--orca-card': '#ffffff',
    '--orca-card-foreground': '#171717',
    '--orca-popover': '#ffffff',
    '--orca-popover-foreground': '#171717',
    '--orca-primary': '#171717',
    '--orca-primary-foreground': '#fafafa',
    '--orca-secondary': '#f5f5f5',
    '--orca-secondary-foreground': '#171717',
    '--orca-muted': '#f5f5f5',
    '--orca-muted-foreground': '#737373',
    '--orca-accent': '#f0f0f0',
    '--orca-accent-foreground': '#171717',
    '--orca-destructive': '#dc2626',
    '--orca-destructive-foreground': '#fafafa',
    '--orca-border': '#e5e5e5',
    '--orca-input': '#e5e5e5',
    '--orca-ring': '#3b82f6',
    ...FONTS
  },
  dark: {
    '--orca-background': '#141414',
    '--orca-foreground': '#ededed',
    '--orca-card': '#1c1c1c',
    '--orca-card-foreground': '#ededed',
    '--orca-popover': '#1c1c1c',
    '--orca-popover-foreground': '#ededed',
    '--orca-primary': '#ededed',
    '--orca-primary-foreground': '#171717',
    '--orca-secondary': '#262626',
    '--orca-secondary-foreground': '#ededed',
    '--orca-muted': '#262626',
    '--orca-muted-foreground': '#a1a1a1',
    '--orca-accent': '#2a2a2a',
    '--orca-accent-foreground': '#ededed',
    '--orca-destructive': '#f05252',
    '--orca-destructive-foreground': '#fafafa',
    '--orca-border': '#2b2b2b',
    '--orca-input': '#333333',
    '--orca-ring': '#60a5fa',
    ...FONTS
  }
}
