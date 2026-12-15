# Going live (summary - the full click-by-click guide is in the chat)
1. Upload this project to a PRIVATE GitHub repository (never upload .env.local).
2. Import the repository in Vercel. Add environment variables:
   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (from .env.example)
   ANTHROPIC_API_KEY (only if you use Claude Review) - server only.
3. Deploy. In Supabase > Authentication > URL Configuration set Site URL to your Vercel address.
4. Open the address on a phone and use "Add to Home Screen".
