# Ferret brand kit

**Ferret** is the new name for STIG Merge. The mascot is **Fritz the Ferret**, a sable ferret with a bandit mask and a shield badge. Ferrets are famous for sniffing out whatever is hidden in a burrow; Fritz does the same with what changed between two STIG checklists.

**Tagline:** *Ferret out what changed.*
**Descriptor:** STIG checklist merge & review

## Files

| File | Use |
|---|---|
| `ferret-mascot.svg` | Fritz on his own (transparent). Splash screens, docs, slides |
| `ferret-icon.svg` | App icon: Fritz on a navy rounded square with an amber badge |
| `ferret-logo.svg` | Horizontal lockup for light backgrounds |
| `ferret-logo-dark.svg` | Horizontal lockup for dark backgrounds |
| `ferret.ico` | Windows icon, 16 to 256 px (shortcuts, desktop) |
| `png/` | PNG exports: icon 16 to 1024 px, mascot 512 and 1024 px, both logos |

The SVGs are the masters. Make new sizes from them rather than scaling the PNGs.

## Colors

| Name | Hex | Use |
|---|---|---|
| Ferret Navy | `#1B2A41` | Primary. Sidebar, headers, primary buttons, wordmark |
| Badge Amber | `#E8A33D` | Accent. Active nav, highlights, the badge |
| Deep Amber | `#B9772F` | Tagline text on light backgrounds |
| Fur Caramel | `#C98546` | Mascot fur |
| Mask Brown | `#4A2E20` | Mascot mask and mouth |
| Cream | `#FBEBD3` / `#FFF6E6` | Mascot face; soft highlight backgrounds |

Status colors in the app: green `#1E7A35` (Not a Finding / Fixed), red `#B3261E` (Open / Regressed), amber `#8A5A00` (Not Reviewed / Still Open), blue `#1E4FA8` (informational).

## Type

System fonts only, so the app looks right on an airgapped machine with nothing installed: Segoe UI on Windows, San Francisco on macOS, the default sans on Linux. The wordmark is set in the heaviest weight available (Segoe UI Black on Windows).

## Rules of thumb

- Keep clear space around the logo of at least the badge's width.
- Don't recolor Fritz or put him on a busy photo. On dark backgrounds use the icon or the dark logo.
- At 16 to 32 px, use the icon, not the mascot alone.
