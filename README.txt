MEALBOARD — STARTER PROJECT

1. Open config.js.
2. Replace PASTE_YOUR_PROJECT_URL_HERE with your Supabase Project URL.
3. Replace PASTE_YOUR_PUBLISHABLE_KEY_HERE with your Supabase Publishable key.
   Do not use a secret/service-role key in browser code.
4. In Supabase SQL Editor, open schema-security.sql, copy it into a new query and Run.
   This sets up per-user Row Level Security policies. Do not skip this.
5. Run the site using a local development server, not by double-clicking index.html.
   In VS Code, install the free "Live Server" extension, right-click index.html,
   and choose "Open with Live Server".
6. Create an account using your email. If email confirmation is enabled,
   confirm the email before logging in.

CURRENT FEATURES
- Supabase email sign-up/login/logout
- User-specific recipes with ingredients and instructions
- Weekly Monday–Sunday meal planner (breakfast/lunch/dinner)
- Shopping list with check-off and delete
- Add recipe ingredients to shopping list
- Pantry ingredient tracker
- Favourites
- Responsive dark futuristic layout

NOTES
- This is a first working foundation, not the final complete product.
- Supabase free plan has quotas and may pause inactive projects.
- Browser publishable key is intended to be public; database access must be protected by RLS.
- Never expose database passwords or secret/service-role keys.
- The shopping list currently stores items in a shared personal list. Meal planner displays the current week.
