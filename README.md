# Kota

A small Windows window that answers one question: **which Claude Code chat is eating my weekly quota?**

Double-click the desktop icon, read the ranked list, close the window. It does nothing in the background and uses no quota: it only reads files that are already on the computer and never goes online.

![The window with sample data](docs/ekran.png)

## What it shows

- **Weekly quota**: roughly how full it is and when it renews.
- **Ranked list**: every chat with its share of the weekly quota and when it was last active. A green dot marks a chat that is running right now.
- **Three ranges**: this week, last 24 hours, last 5 hours. All shares are in the same unit (percent of the weekly quota) and all bars share one scale, so they can be compared.

## Install

Needs Windows, [Node.js](https://nodejs.org) 22 or newer and Microsoft Edge. There are no packages to install.

```powershell
powershell -ExecutionPolicy Bypass -File .\kur.ps1
```

This puts a `Kota` shortcut on the desktop. To remove the tool, delete the shortcut and this folder.

## How it works

```mermaid
flowchart LR
  A["Desktop shortcut"] --> B["ac.js"]
  B --> C["Window"]
  B --> D["hesap.js"]
  E[("Chat logs")] --> D
  F[("Chat titles, quota history")] --> D
  D --> G["veri/durum.js"]
  G --> C
```

1. Each reply in the chat logs (`~/.claude/projects`) carries its token counts. They are weighted by the model's list price, because the exact quota formula is not published.
2. Replies are counted once, even when a forked chat carries a copy of them. Helper agents count towards the chat that started them.
3. The app occasionally records the real quota percentage (`%APPDATA%/Claude`). Those records turn price into quota points and reveal when the counter restarted, including an extra restart in the middle of a week.
4. Logs only grow at the end, so each run continues where the previous one stopped. The first run takes several seconds, later ones well under a second.

| File | Role |
|---|---|
| `ac.js` | Opens the window, runs the calculation, exits |
| `hesap.js` | Reads the logs and does the arithmetic |
| `pencere.html` | The window itself (light and dark) |
| `kur.ps1` | Creates the desktop shortcut |
| `veri/` | Result and cache, not in git |

## Limits

- Shares are estimates and can be a few points off. On 26 December 2026 the window said 99% while the real figure was 96%. The exact percentage is in the usage ring under the message box in Claude.
- Usage from a phone, claude.ai or another computer is not in the local logs, so it is missing from the list.
- The renewal time (Tuesday 04:00 Turkey time) and the model prices are constants at the top of `hesap.js`. Update them if the plan or the price list changes.

## Tests

```powershell
node --test
```
