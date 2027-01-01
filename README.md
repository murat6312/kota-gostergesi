# Kota

A small Windows window that answers one question: **which Claude Code chat is eating my weekly quota?**

Double-click the desktop icon, read the ranked list, close the window. Nothing stays running after the figures are in, and it uses no quota: it reads files that are already on the computer and asks Claude Code for the current usage, which does not call a model.

![The window with sample data](docs/ekran.png)

## What it shows

- **Weekly quota**: how full it is and when it renews. A quick estimate appears first; the real figure replaces it about a minute later.
- **Ranked list**: every chat with its share of the weekly quota and when it was last active. A green dot marks a chat that is running right now.
- **Used elsewhere**: quota spent outside this computer (cloud sessions, claude.ai, phone), as its own row in every tab.
- **Three tabs**: this week, last 24 hours, and the current 5-hour limit. The first two are in percent of the weekly quota; the third is in percent of the 5-hour limit, counted from when that window opened. In every tab the rows add up to the figure on top, give or take rounding.

## Install

Needs Windows, [Node.js](https://nodejs.org) 22 or newer, Microsoft Edge and a signed-in `claude` command. There are no packages to install.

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
  H["Claude Code get_usage"] --> D
  D --> G["veri/durum.js"]
  G --> C
```

1. Each reply in the chat logs (`~/.claude/projects`) carries its token counts. They are weighted by the model's list price, because the exact quota formula is not published.
2. Replies are counted once, even when a forked chat carries a copy of them. Helper agents count towards the chat that started them.
3. Claude Code's `get_usage` control request gives the real weekly and 5-hour percentages and the time the 5-hour window ends. It is sent with `skip_behaviors`, because without it (and with `claude -p "/usage"`) Claude Code first reads every transcript of the last seven days, which takes minutes once the logs reach several gigabytes. The request is marked experimental, so a Claude Code update can break it; the window then says the real figure could not be read. Older readings, and those the app records (`%APPDATA%/Claude`), reveal when the counter restarted, including an extra restart in the middle of a week.
4. Price becomes quota points at a fixed rate that belongs to the Ultra plan; after a plan change `PUAN_DOLAR` and `BES_ORAN` in `hesap.js` need a new measurement. Whatever the local logs cannot explain is shown as used elsewhere. For the last 24 hours that part is interpolated between readings, because nothing records when it was spent.
5. Logs only grow at the end, so each run continues where the previous one stopped. The first run takes several seconds, later ones well under a second.

| File | Role |
|---|---|
| `ac.js` | Opens the window, runs the calculation, exits |
| `hesap.js` | Reads the logs and does the arithmetic |
| `pencere.html` | The window itself (light and dark) |
| `kur.ps1` | Creates the desktop shortcut |
| `veri/` | Result and cache, not in git |

## Limits

- Shares are estimates and can be a few points off; so is the "used elsewhere" row, which is a remainder. It cannot say which device or chat it was.
- The last 24 hours are an estimate: Claude has no daily counter. They are more accurate when the window is opened often. Usage elsewhere before a weekly reset is left out.
- If the real figure cannot be read, the window says that it shows an estimate.
- The renewal time (Tuesday 04:00 Turkey time) the points-per-dollar rate (including the holiday promotion that ends on 3 January 2027) and the model prices are constants at the top of `hesap.js`. Update them if the plan or the price list changes.

## Tests

```powershell
node --test
```
