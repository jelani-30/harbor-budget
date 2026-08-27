# Harbor

A local-first budgeting app for your PC. Inspired by YNAB’s “give every dollar a job” method, with envelope-style categories, accounts, goals, and reports. Nothing leaves your machine.

## Why this instead of YNAB / Monarch / Rocket Money

| App | Best for | Catch |
|---|---|---|
| **YNAB** | Actually changing spending habits (zero-based) | ~$109/year, cloud, learning curve |
| **Monarch** | Couples + net worth dashboard | ~$100/year, bank sync in the cloud |
| **Rocket Money** | Finding / cancelling subscriptions | Weaker as a real budget |
| **Harbor** | Same zero-based idea, private, free, offline | You enter transactions yourself |

Harbor copies the parts that work: assign every pound (or dollar) to a category before you spend it, roll leftover money forward, and move money when life happens.

## Run it locally

### Option A — just open it
Double-click `index.html`. Works in Chrome, Edge, Firefox, or Safari.

### Option B — tiny local server (recommended)
From this folder:

**Windows (PowerShell or cmd)**
```bat
start.bat
```

**macOS / Linux**
```bash
chmod +x start.sh
./start.sh
```

Or:
```bash
python3 -m http.server 8765
```

Then open http://127.0.0.1:8765

Data is stored in your browser’s localStorage for this origin. A local server keeps the origin stable so your budget doesn’t “disappear” if you later open the file from a different path.

## Backup

Use **Export JSON** in Settings regularly. That file is your full backup. You can import it on another computer or after clearing the browser.

## What’s included

- Zero-based monthly budget (Ready to assign)
- Envelope categories with available / assigned / activity
- Multiple accounts (checking, savings, cash, credit)
- Transactions with search and filters
- Move money between categories
- Savings goals
- Recurring templates you can apply
- Month reports
- GBP / USD / EUR / other currency
- Dark / light theme
- JSON backup + CSV export

No bank login. That’s intentional: local and private.
