# CAISSON web

The landing page and the app in one Next.js 16 project, with React 19 and [viem](https://viem.sh). Styles are written by
hand in two files, `src/app/globals.css` for the landing page and `src/app/app/app.css` for the app.

```bash
npm ci
npm run dev      # http://localhost:5600
npm run build    # also checks the types
```

The landing page works alone and shows example data when no services run. The app needs the
[local setup](../README.md#run-it-locally).

| Where | What |
| --- | --- |
| `src/app/api/x` | Passes data requests to the indexer and server, and adds pictures and links to each coin |
| `src/app/api/rpc` | Passes read-only calls to the node |
| `src/components` | Landing page sections |
| `src/components/app` | App shell, trade tickets, charts and one file per page in `pages/` |
| `src/lib/app` | Chain access, routes for swaps, formatting, translations |
| `src/lib/i18n.ts`, `src/lib/app/zh.ts` | English and Chinese text |

Settings are listed in [`.env.example`](.env.example). The test wallet in `src/lib/app/devwallet.ts` holds Foundry's public
keys and appears only on the local fork.
