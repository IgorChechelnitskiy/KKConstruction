# KK Construction GbR

`npm ci` installs dependencies. `npm run dev` starts the local site. `npm run build` writes the deployable site to `dist/`, and `npm run preview` serves that build locally.

## Content and configuration

- Edit services in `src/content/landingPage.ts`. Gallery entries live in `src/content/gallery.json`. Add completed work to a future **Referenzen** section using approved photos.
- Edit the company and contact copy in `src/pages/LandingPage.tsx`. Reflect content changes in the no-JavaScript markup in `index.html`.
- Add official social URLs in `src/config/socialLinks.ts`. Update the legal pages in `impressum/index.html` and `datenschutz/index.html` with the approved text.
- Copy `.env.example` to `.env.local` for local configuration. Set `VITE_FORMSPREE_FORM_ID` to the form endpoint ID. Set `VITE_SITE_URL` to the public HTTPS homepage URL to generate the sitemap, canonical URL, and absolute social preview image. Supply the same variables in the hosting build environment.
- Git is the current editing workflow. Agree with the company on the ongoing workflow and access before handover.

## Local photo editor

To add an MP4 or WebM to the public gallery, place it in `public/images/` and add an entry to `src/content/gallery.json` with its filename, description (`alt`), and `origin`. An optional `poster` points to a JPEG, PNG, or WebP thumbnail in the same asset directory. Without a poster, the browser attempts to show an early video frame.

Start `npm run dev` and open `http://localhost:5173/admin/editor/` (use the port shown by Vite). Add JPEG, PNG, or WebP files up to 5 MB, edit the alt text and provenance, reorder entries, or remove them from the gallery. Uploads are stored in `public/images/gallery/`. Removing an entry keeps the image file on disk. Commit the JSON and new image files to publish them through the normal build and deploy workflow.

The Vite editor writes to the source files. The hosted editor described below writes to Cloudflare storage.

## Local Cloudflare foundation

With Node.js 22.12 or newer, run these commands from the project directory:

```sh
npm run build
npm run cloudflare:migrate
npm run cloudflare:import
npm run cloudflare:dev
```

Open the URL printed by Wrangler. The React gallery reads the ordered list from D1 through `GET /api/gallery`. Images, posters, and videos are served from R2 through `/api/gallery/media/`, with byte ranges for video seeking. The bundled gallery remains available for static hosting, API failures, and the no-JavaScript view.

The import reads `src/content/gallery.json` and the referenced files under `public/images/`. Rerunning it refreshes matching entries and media files without creating duplicates. It keeps entries that are absent from the JSON. `wrangler.local.jsonc` uses a placeholder database ID and local development resources. Production deployment requires real resource bindings and Access-protected admin routes.

## Cloudflare staging

`wrangler.staging.jsonc` binds the Worker to the staging D1 database and R2 bucket. After signing in with Wrangler, prepare a fresh staging database with:

```sh
npm run cloudflare:staging:migrate
npm run cloudflare:staging:import
```

These commands write to the remote staging resources. Use the import to seed staging before editing its gallery through the admin page.

## Cloudflare production

`wrangler.production.jsonc` binds the Worker to the separate production D1 database and R2 bucket. Prepare the new database with `npm run cloudflare:production:migrate` and seed it once with `npm run cloudflare:production:import`.

Build with `VITE_SITE_URL=https://kkconstruction.de/` and the verified Formspree endpoint, then deploy with `npx wrangler deploy --config wrangler.production.jsonc`. The production Worker serves `kkconstruction.de` via a Worker Route on the proxied apex DNS records and uses a separate Cloudflare Access application for the admin routes. Keep the IONOS mail records in Cloudflare DNS.

## Cloudflare Access for the hosted editor

In Cloudflare Zero Trust, create one **Self-hosted** Access application on the hostname that will serve the editor. Add the four paths `/admin`, `/admin/*`, `/api/admin`, and `/api/admin/*` to that application. Create an **Allow** policy with the approved admin email addresses. Use the same application for both admin route groups so they share an audience tag. The homepage, `/api/gallery`, and its media routes remain public.

Set these runtime variables on the deployed Worker:

- `ACCESS_TEAM_DOMAIN` is the full team URL, such as `https://your-team.cloudflareaccess.com`.
- `ACCESS_AUD` is the application’s **Application Audience (AUD) Tag** from its settings.

Carry over the `assets.run_worker_first` patterns from `wrangler.local.jsonc` so the Worker checks Access before serving admin assets. The Worker verifies Access JWTs against the configured issuer and audience. With the Access variables missing, Wrangler blocks admin routes, while the separate Vite editor stays available for local development.

After signing in through Access, open `/admin/` on the Worker hostname. The editor supports selection of up to five photos or videos in one batch, metadata editing, reordering, and deletion. A batch uploads each file separately. Videos up to 100 MB stream to R2. The editor sends a generated poster separately when the browser can capture one. If a file fails, previously completed uploads stay saved. D1 stores the published list and order. Deletion removes the gallery reference and attempts to delete unreferenced R2 objects. Failed R2 deletions are logged, and unreferenced objects are excluded from the public media API.

Run the JSON import to seed a fresh database. Once the hosted editor becomes the source of truth, rerunning the import can restore entries previously removed in the editor. The bundled gallery used for static hosting, an API outage, or the no-JavaScript view remains a build-time snapshot.

[Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [Access JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)

## Launch acceptance

1. Obtain approved Impressum and privacy texts and the official Instagram URL. Verify the contact details taken from the draft. Publish the approved legal pages and remove their draft notices and `noindex` directives. Replace or remove the draft PDF from the published output.
2. Configure the official recipient and verify notification delivery through Formspree. Test the honeypot, form errors, and a successful submission.
3. On staging, record hosting and log-retention details, Formspree behavior, and the intro’s browser storage. Verify consent requirements against the deployed site and the approved legal text.
4. Configure HTTPS redirects and host-level security headers. Back up the source, deployment settings, and form configuration, then verify that a known-good build can be restored.
5. Test Safari, Chrome, Firefox, and Edge at phone, tablet, and desktop widths. Check keyboard navigation, focus, contrast, zoom, reduced motion, the no-JavaScript path, image loading, and Core Web Vitals.
6. Confirm image rights and AI provenance, review the animation with the owner and Igor using `?intro=1`, and transfer repository, hosting, domain, and Formspree access. Obtain final approval before deployment.
