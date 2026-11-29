# UI / UX and Visual Design Specification

## 1. Art direction

Create a distinctive, premium desktop utility with the restraint and clarity of excellent native software. The result must not resemble a generic AI-generated SaaS admin template.

Desired qualities:
- confident typography;
- disciplined spacing;
- strong information hierarchy;
- purposeful use of color;
- precise alignment;
- restrained motion;
- dense enough for a power-user utility, but not cluttered;
- clear states and excellent empty/error states;
- coherent visual language across every screen.

Avoid:
- gratuitous gradients;
- glassmorphism everywhere;
- neon accents on every component;
- excessive rounded cards;
- oversized hero sections in a desktop utility;
- fake charts, fake activity, or decorative metrics;
- emoji used as interface icons;
- random icon styles;
- generic sidebar + card-grid dashboard copied from templates;
- excessive microcopy and marketing slogans inside the app.

## 2. Design process requirement

Before writing production UI:
1. Inspect the project and identify available design skills/instructions in the agent environment.
2. If available, explicitly read and apply skills named Impeccable, Taste, Emil, Frontend Design, or equivalent design-system / UI craft skills.
3. Do not assume a skill exists if it is not installed. Search available skill directories and agent documentation; report what was found.
4. Create a short visual direction and design rationale.
5. Define tokens for color, typography, spacing, radii, borders, shadows, and motion.
6. Build one polished representative screen and review it at realistic desktop dimensions.
7. Only then extend the system to the remaining screens.
8. Run a visual critique pass: hierarchy, alignment, contrast, density, consistency, keyboard focus, and empty/loading/error states.

The design skills are guidance, not a substitute for product-specific judgment. Do not copy a reference product pixel-for-pixel.

## 3. Main application layout

Suggested information architecture:
- Downloads
- Queue
- Completed
- Categories
- Activity / History
- Settings

Main downloads view:
- compact top bar with app identity, add-download action, and global controls;
- optional narrow navigation rail/sidebar;
- primary list/table of downloads;
- clear status, filename, size, progress, speed, ETA, and actions;
- bottom or compact status area for global transfer speed and active count.

Prioritize the download list. This is a utility, not a marketing landing page.

## 4. Screens and states

Required:
- Main downloads list.
- Add-download dialog with URL, filename, destination, and advanced options.
- Download details / properties.
- Queue view and reorder interaction.
- Completed history.
- Settings.
- First-run empty state.
- Permission / folder selection state.
- Error and retry states.
- Paused and completed states.

## 5. Interaction quality

- Keyboard navigation and visible focus states.
- Clear confirmation for destructive actions.
- Context menu and row actions should be discoverable.
- Progress updates should not cause layout jitter.
- Long filenames and URLs must truncate gracefully with accessible full-value reveal.
- Use proper loading skeletons only when they improve perceived continuity.
- Respect reduced-motion preferences.
- Provide useful tooltips, but do not hide essential information exclusively in tooltips.

## 6. Responsive desktop behavior

Design for a minimum practical window size and test narrow desktop widths. The app should remain usable when resized. Avoid a mobile-first layout that wastes desktop space.

## 7. Frontend implementation

- Use reusable components and a small, coherent design-token system.
- Use semantic HTML and accessible controls.
- Keep API and state-management logic out of presentation components.
- Type all Tauri command/event payloads.
- Never ship mock data as if it were live.
- If a backend feature is not implemented, show a clearly labeled disabled/coming-later state rather than a fake working control.

## 8. Visual acceptance checklist

- Does it look like a real desktop utility rather than a template?
- Is the download list the visual center of gravity?
- Are active, paused, queued, failed, and completed states instantly distinguishable?
- Are typography and spacing consistent?
- Are colors used semantically and sparingly?
- Do controls have hover, pressed, focus, disabled, and loading states?
- Are empty, error, and long-content cases designed?
- Is the UI polished at both standard and narrow desktop widths?
