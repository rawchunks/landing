# Rawchunks Blog

Owned editorial publication mounted at `https://www.rawchunks.space/blog` inside `landing/`'s one-push Vercel workflow, powered by Astro 7 SSR + Neon Postgres (`api.rawchunks.space/api/blog/*`) + optional Git MDX (`src/content/posts/*.mdx`).

## Publishing

- **Visual Studio (`/blog/admin`)**: Sign in with your Rawchunks account (or jump directly from `app.rawchunks.space` via shared `.rawchunks.space` session). Publishing writes to Neon Postgres and goes live on `www.rawchunks.space/blog` immediately with zero frontend redeployment.
- **Git MDX (`src/content/posts/*.mdx`)**: Developers can also author MDX articles directly in Git; SSR merges DB and MDX stories seamlessly.

## Scripts

```bash
npm run dev     # Astro 7 SSR dev server on http://localhost:3002/blog
npm run build   # astro check + Astro 7 SSR build
npm run preview # Local Node SSR preview on http://localhost:3002/blog
npm test        # Vitest unit tests
```
