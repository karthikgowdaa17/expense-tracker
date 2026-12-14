# Expense Tracker

A modern, full‑stack personal finance dashboard built with **Next.js 16**, **React 19**, **Tailwind CSS**, and **Turso**. Track income, expenses, budgets, and recurring transactions with interactive charts and a clean, responsive UI.

---

## Live Demo

🔗 **[https://expense-tracker-one-nu-55.vercel.app](https://expense-tracker-one-nu-55.vercel.app)**

---

## Features

| Area | What works today |
|------|------------------|
| **Authentication** | Email/password sign‑up & sign‑in with JWT access + refresh tokens (protected routes, session persistence). |
| **Dashboard** | Monthly overview, net‑worth cards, recent transactions, category breakdown charts. |
| **Expense & Income Tracking** | Add, edit, delete transactions; choose category, account, payment method, notes. |
| **Transactions** | Paginated, filterable list with search, date range, type, category, account. |
| **Categories** | Default + custom categories (icon + colour), CRUD via modal dialogs. |
| **Budgets** | Per‑category monthly budgets with progress bars and over‑budget alerts. |
| **Recurring Transactions** | Define frequency (daily…yearly), start/end dates; UI for managing recurring transactions. |
| **Analytics / Charts** | Recharts‑powered line & bar charts for income vs expense, savings rate, category trends. |
| **Profile / Settings** | Editable profile (name, avatar URL), theme (light/dark/system), currency, financial‑year start month. |
| **Currency & Financial‑Year** | Multi‑currency support (INR, USD, EUR, GBP) and configurable fiscal year start. |
| **Data Persistence** | All data stored in SQLite: Turso in production, a local file in development. Every query is scoped to the signed‑in user. |


---

## Tech Stack

| Layer | Technologies |
|-------|--------------|
| **Framework** | Next.js 16 (App Router), React 19 |
| **Styling** | Tailwind CSS 4, Radix UI primitives, `clsx` / `tailwind-merge` |
| **State & Forms** | React Hook Form + Zod, Zustand (global UI state) |
| **Charts** | Recharts |
| **Auth & DB** | Custom JWT auth, Turso / libSQL (`@libsql/client`) |
| **Date handling** | date‑fns |
| **Icons** | Lucide React |
| **Notifications** | Sonner (toast) |
| **Type safety** | TypeScript 5, ESLint 9 (Next.js config) |
| **Build / Deploy** | Vercel (auto‑deploy from GitHub) |

---

## Project Structure

```
src/
├─ app/                     # Next.js App Router pages & layouts
│  ├─ (dashboard)/          # Protected dashboard routes
│  │  ├─ dashboard/         # Main overview
│  │  ├─ transactions/      # Transaction list & detail
│  │  ├─ categories/        # Category management
│  │  ├─ budgets/           # Budget UI
│  │  ├─ recurring/         # Recurring transactions
│  │  ├─ analytics/         # Charts & insights
│  │  ├─ settings/          # Profile, preferences, data tools
│  │  └─ layout.tsx         # Sidebar + header wrapper
│  ├─ api/[...path]/        # All API requests → handlers in src/server
│  ├─ auth/                 # Login / signup / password reset / verify email
│  └─ layout.tsx            # Root layout, ProvidersWrapper
├─ components/
│  ├─ ui/                   # Radix‑based reusable UI primitives
│  ├─ dashboard/            # Dashboard‑specific widgets
│  ├─ layout/               # Header, Sidebar, DashboardLayout
│  └─ providers-wrapper.tsx # ThemeProvider, AuthProvider, Toaster
├─ lib/
│  ├─ api/                  # Browser-side API client
│  └─ calculation-engine.ts # Aggregations, metrics, chart data prep
├─ server/                 # API: routes, repositories, migrations, Turso client
├─ utils/
│  ├─ currency.ts           # Formatting, conversion helpers
│  └─ date.ts               # Fiscal‑year, range utilities
└─ types/
   └─ index.ts              # Shared TypeScript interfaces
server/data/               # Local development database (SQLite)
supabase/                  # Old Supabase schema (no longer used)
```

---

## Getting Started

### Prerequisites
- Node.js ≥ 22

### Run locally
```bash
npm install
npm run dev
```
Open http://localhost:3000 and create an account.

The frontend and the API run together in this one Next.js app (the API lives in
`src/app/api/[...path]/route.ts` and `src/server/`). Locally, no setup is needed:
with no `TURSO_DATABASE_URL` set, data is stored in the SQLite file
`server/data/expense-tracker.db`. Database migrations run automatically.

### Production build
```bash
npm run build
npm start
```

---

## Deployment (free: Vercel Hobby + Turso)

1. **Create a free Turso database** at [turso.tech](https://turso.tech). From its
   dashboard, copy the database URL (starts with `libsql://`) and create an auth token.
2. **Add environment variables in Vercel** (Project → Settings → Environment Variables):

   | Name | Value |
   |------|-------|
   | `TURSO_DATABASE_URL` | the `libsql://…` URL |
   | `TURSO_AUTH_TOKEN` | the Turso auth token |
   | `JWT_SECRET` | a long random string, e.g. the output of `openssl rand -hex 32` |

   Remove `NEXT_PUBLIC_API_BASE_URL` if it is set: the API is now on the same site.
3. **Redeploy.** Tables are created automatically on the first request.

Keep `JWT_SECRET` private and don't change it casually: changing it signs everyone out.

### Recurring transactions
There is no always-on server, so due recurring transactions are created when the
app loads your transactions (and from the **Generate** button on the Recurring page).

### Moving existing local data to Turso (optional)
Turso can create a database from an existing SQLite file; see the Turso docs for
the current command. Use `server/data/expense-tracker.db` as the source.

---

## Future Improvements

- **Avatar upload** – integrate Supabase Storage for profile pictures.  
- **Multi‑account transfers** – UI + backend for moving money between accounts.  
- **Advanced budgeting** – roll‑over, envelope budgeting, alerts via email/push.  
- **PDF/CSV export** – richer reporting for accountants.  
- **Mobile‑first PWA** – offline support, installable web app.  
- **Unit & integration tests** – Vitest + React Testing Library + Playwright.  
- **Dark‑mode persistence** – already via `next-themes`, but add system‑sync toggle.  

---

## Author

**Karthik Gowda**  
🔗 [GitHub](https://github.com/karthikgowda) · [LinkedIn](https://linkedin.com/in/karthikgowda)

---

*Built with ❤️ using Next.js, Turso, and Tailwind CSS.*