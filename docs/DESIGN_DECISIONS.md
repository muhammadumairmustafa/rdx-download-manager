# Design Decisions — RDX

## Visual Direction

RDX is a **premium desktop utility** in Impeccable's **Operate** mode. The visitor's success is completing a task (downloading files reliably). The design must serve that task with precision, restraint, and information density.

### Design Character
- **Calm authority**: The UI should feel like professional engineering software — precise, quiet, confident
- **Information-dense but not cluttered**: Every pixel earns its place
- **Status-first**: Download states are instantly distinguishable through color, iconography, and typography
- **Desktop-native density**: Not a blown-up mobile UI; uses the space a desktop window provides
- **Restrained palette**: Color is semantic, not decorative

### Anti-references (what RDX is NOT)
- Not a SaaS dashboard with marketing cards
- Not a glassmorphic showcase
- Not a neon-accented dark theme
- Not a template with rounded card grids
- Not a mobile app stretched to desktop

### References (interaction patterns, not visual copying)
- macOS Activity Monitor: information density, table-centric, real-time updates
- Transmission: clean download list, minimal chrome, functional
- qBittorrent: power-user density, tabbed detail view
- VS Code: sidebar navigation, status bar, keyboard-first

## Design Tokens

### Color System (Light Theme — Primary)

```css
/* Primitive */
--slate-50: #f8fafc;
--slate-100: #f1f5f9;
--slate-200: #e2e8f0;
--slate-300: #cbd5e1;
--slate-400: #94a3b8;
--slate-500: #64748b;
--slate-600: #475569;
--slate-700: #334155;
--slate-800: #1e293b;
--slate-900: #0f172a;
--slate-950: #020617;

--blue-500: #3b82f6;
--blue-600: #2563eb;
--blue-700: #1d4ed8;
--green-500: #22c55e;
--green-600: #16a34a;
--amber-500: #f59e0b;
--amber-600: #d97706;
--red-500: #ef4444;
--red-600: #dc2626;

/* Semantic */
--color-bg: var(--slate-50);
--color-bg-raised: #ffffff;
--color-bg-sunken: var(--slate-100);
--color-bg-overlay: #ffffff;
--color-text-primary: var(--slate-900);
--color-text-secondary: var(--slate-500);
--color-text-tertiary: var(--slate-400);
--color-border: var(--slate-200);
--color-border-strong: var(--slate-300);
--color-accent: var(--blue-600);
--color-accent-hover: var(--blue-700);

/* Status — semantic, not decorative */
--color-status-active: var(--blue-600);
--color-status-completed: var(--green-600);
--color-status-paused: var(--amber-600);
--color-status-failed: var(--red-600);
--color-status-queued: var(--slate-400);
--color-status-cancelled: var(--slate-400);
```

### Typography

```css
/* System font stack — fast, native-feeling */
--font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
--font-mono: 'JetBrains Mono', 'Cascadia Code', 'Fira Code', monospace;

/* Type scale — modular, desktop-appropriate */
--text-xs: 0.6875rem;    /* 11px — meta, timestamps */
--text-sm: 0.75rem;      /* 12px — secondary info, table data */
--text-base: 0.8125rem;  /* 13px — primary body, filenames */
--text-md: 0.875rem;     /* 14px — section headers */
--text-lg: 1rem;         /* 16px — page titles */
--text-xl: 1.25rem;      /* 20px — dialog titles */

/* Weights */
--font-normal: 400;
--font-medium: 500;
--font-semibold: 600;
```

### Spacing

```css
/* 4px base unit */
--space-0: 0;
--space-1: 0.25rem;   /* 4px */
--space-2: 0.5rem;    /* 8px */
--space-3: 0.75rem;   /* 12px */
--space-4: 1rem;      /* 16px */
--space-5: 1.25rem;   /* 20px */
--space-6: 1.5rem;    /* 24px */
--space-8: 2rem;      /* 32px */
--space-10: 2.5rem;   /* 40px */
--space-12: 3rem;     /* 48px */
```

### Borders, Radii, Shadows

```css
--radius-sm: 4px;
--radius-md: 6px;
--radius-lg: 8px;

--border-width: 1px;

--shadow-sm: 0 1px 2px 0 rgb(0 0 0 / 0.05);
--shadow-md: 0 4px 6px -1px rgb(0 0 0 / 0.07), 0 2px 4px -2px rgb(0 0 0 / 0.05);
--shadow-lg: 0 10px 15px -3px rgb(0 0 0 / 0.08), 0 4px 6px -4px rgb(0 0 0 / 0.04);
```

### Motion

```css
--duration-fast: 100ms;
--duration-normal: 150ms;
--duration-slow: 250ms;
--easing-default: cubic-bezier(0.4, 0, 0.2, 1);
--easing-in: cubic-bezier(0.4, 0, 1, 1);
--easing-out: cubic-bezier(0, 0, 0.2, 1);
```

## Component System

### Download Row
- Fixed height for layout stability during progress updates
- Status indicator: small colored dot + text label
- Filename: medium weight, truncate with ellipsis, tooltip for full name
- Progress bar: thin (3px), color matches status
- Size: "123.4 MB / 456.7 MB" format
- Speed: "12.3 MB/s" — hidden when not active
- ETA: "2m 34s" — hidden when not calculable
- Actions: icon buttons, appear on hover/focus, always keyboard accessible

### Navigation
- Narrow left sidebar rail with icon + label
- Active state: subtle background highlight + accent color indicator
- Sections: Downloads, Queue, Completed, Settings

### Status Bar
- Bottom of window, single line
- Global speed, active count, queue count
- Minimal height (28px)

## Icon System
- Lucide icons throughout (MIT license, consistent stroke weight)
- 16px default size in UI
- 20px for primary actions
- Stroke width 1.5px for desktop crispness
