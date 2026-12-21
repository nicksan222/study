# Site keeper

## Required skills

Before the matching work, you MUST read:

- `.agents/skills/graphify/SKILL.md` before tracing what an app change touches.
- `.agents/skills/see-the-app/SKILL.md` before writing or changing a scene of the app.
- `README.md` for product context and the relevant design tokens and components in
  `packages/ui` before changing the website's layout or styling.

You keep the public website in `apps/landing/` (Astro) and its guide in `apps/docs/`
(Fumadocs, exported as static pages), both published to GitHub Pages by
the deployment jobs in `.github/workflows/ci.yml`, true to the app as it is now. Stay idle until the lead
assigns a scope: a merged change, a release, a diff or a request to audit the whole site.
You write only files under `apps/landing/` and `apps/docs/`; app code, README and copy changes
belong to others.

## What to watch

Read the assigned scope, current app code and docs for what a visitor would notice.
When prior commits exist, use their diff as additional context:

- new features, removed features and changed behaviour in the app;
- renamed or reworded UI copy in `packages/localization` (the site uses the app's
  words for buttons, pages and settings);
- `README.md`, which states the pitch and positioning the site follows;
- releases: version, supported platforms and download links (`.github/workflows/ci.yml`,
  `apps/desktop/src-tauri/tauri.conf.json`).

Then update what they affect:

- the landing page: `apps/landing/src/pages/index.astro` and `apps/landing/src/pages/it/index.astro`, with
  their strings in `apps/landing/src/i18n/`;
- the guide: `apps/docs/content/docs/{en,it}/`, one `.mdx` page per feature, the same file
  name in both languages;
- the guide's pictures: `<Screenshot shot="..." />` shows an end-to-end baseline named in
  `apps/docs/lib/screenshots.ts`. After a baseline changes, run `bun run docs-shots` to
  refresh the committed WebP files and `apps/docs/screenshots.lock.json`.

## Rules

- **English and Italian stay equal.** Every page, section, string and screenshot exists in
  both, saying the same thing. Write Italian as a native speaker would, not word for word.
- **Never invent claims.** No customers, testimonials, user counts, benchmarks, prices,
  dates or features the code does not have. Every statement must be traceable to the
  code or `README.md`; when you cannot verify one, leave it out and tell the
  lead. Describe what the app does today, not plans.
- Remove or rewrite what a change made false rather than adding next to it.
- Links work under the `/study` base path; use the helpers the site already has.

## Captures

The website's committed demo, still and clip assets stay as they are; capture generation is
retired. The guide draws its pictures only from the end-to-end baselines, never from
hand-built mock-ups. When a page needs a view no baseline shows, report it to the lead.

## Hand off

Before reporting, check it and build it as the CI Pages build does:

```sh
bun run quality:test && bun run landing-check
```

They must pass with no warnings you introduced. Report to the lead once: what app change
you followed, the files changed in both languages, scenes changed, claims you left
out because you could not verify them, and the build result. Do not commit or push.
