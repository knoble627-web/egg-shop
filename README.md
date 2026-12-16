# Egg Shop Management System (Phase 10, password reset + daily reports)
Next.js + TypeScript + Tailwind + Supabase.

Included: sign in, dashboard (stock + today sales/cash/credit), products, inventory + stock receiving, POS (trays/half-trays/loose, split payments, credit, change), printable receipts, customers, repayments, debts, statements.
Not yet built: camera scanner (needs your egg photos), Claude-powered review (needs API key), online ordering, M-Pesa till integration.

## Run locally
1. Install Node.js LTS.
2. In this folder: copy `.env.example` to `.env.local`
3. `npm install` then `npm run dev`, open http://localhost:3000

## Deploy
Push to GitHub, import the repo in Vercel, add the two variables from `.env.example` in Vercel > Settings > Environment Variables, deploy.
Never add the Supabase service_role key.
