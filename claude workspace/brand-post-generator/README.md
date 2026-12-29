# Brand post generator (Studio + ChatGPT)

One form input becomes a ChatGPT brief for the right company; the posts themselves are generated in
ChatGPT (Brave), 3 variations per request, no fixed templates. The **website** in the post text or the post
image is the company's unique id. A reference post never decides the company.

```
Form: What are you giving (Idea / Content / Image + content), Text, Image, Reference, Reference notes
  -> Prepare input ................. finds the website in the post text
  -> Website only in post image? .... if not in the text, Claude reads the post image (never the reference)
  -> Route by website ............... one output per company (+ "Company not found")
  -> <Company> ChatGPT brief ........ that brand's kit + global strategy + brand strategy, 3 design principles
  -> Save request files ............. ~/.n8n-files/brand-posts/<id>-<slug>-brief.md (+ -image, -reference)
  -> Request saved page
Then Claude: analyses the reference, uploads logo/image/reference to ChatGPT, asks for 3 variations,
checks them against the brief, and fits each to 1080 x 1350.
```

## Brand Post Studio (the everyday app)

Double-click **`Brand Post Studio.cmd`** (or `node app/server.js`), it opens http://localhost:4400 in Brave.
- **Company:** pick one, or leave *Detect from the website* (the website in the text or image decides).
- **Exact content** or **Just an idea**, then the text.
- Images, each marked **Our post** (dummy text: keep design, replace text), **Reference** (borrow its
  style) or **Photo** (main visual). Optional extra instructions. Content placement is planned for you.
- *Make posts* opens a new tab for the job. A fresh background Claude Code session runs the `/brand-post`
  skill, opens new ChatGPT tabs in Brave (checks it really is Brave), and each finished 1080 x 1350 post
  with the real logo appears in the tab as soon as it is ready.
- **Choose this one** downloads that post (`<brand>-<date>-v<n>.png`). **Request changes** applies to the
  chosen post (or all), in a new tab. Failed jobs have **Try again**.
- Images never go through Downloads (no Save dialog). Claude clicks a button it adds to the ChatGPT page,
  which opens a small `localhost:4400/receive` window; ChatGPT hands each image to it with postMessage and
  it uploads to `/api/jobs/<id>/upload` (ChatGPT's security policy blocks sending to localhost directly).
  The old Downloads mover (`bpstudio-<job>-raw-N`) stays only as a fallback.
- Each company has `D:\Aashish-things\Companies\<Company>\posts\` (finished posts only, e.g. `infox-20261023-155809-v1.png`) and
  `essentials\<job>\` (inputs, raw ChatGPT images, results, prompt, log). A job whose website is only in an image
  waits in `D:\Aashish-things\Companies\_Company not found yet\` and moves when done. The app never deletes anything; the user
  deletes a post in Explorer or with the Delete button on the image (Recycle Bin), and it disappears from the
  app. Don't restart the server while a job runs (it ends that job's Claude session). Other location: `BPS_HOME`.
  Test: `node app/test/storage-test.js` (offline, uses `app/test/fake-claude.js`).
- **3 steps per new post** (all Sonnet since 2026-12-17; small changes are made in Photoshop, vector work in Illustrator, through `workflow/ps-run.js`): Sonnet plans with no browser (company, brief, copy,
  reference analysis, the 3 ChatGPT prompts and font sample, in `plan.md`; `log-plan.jsonl`); Sonnet drives ChatGPT
  from that plan (`log.jsonl`); once the posts are in, Sonnet checks them once (`check.json`, `log-check.jsonl`) and
  each clear miss becomes a "Final check:" fix flag the open session makes (not logged as your correction).
  Change requests run the Sonnet step only. Models: `MODEL` in server.js (`BPS_MODEL_PLAN|RUN|CHECK` override).
- **Slim logs + flush** (2026-11-27): job logs drop browser screenshots as they are written (`app/slim-logs.js`;
  they made logs 1.5 GB). Studio also flushes 1 min after start-up and daily: slims any big log older than an hour
  and removes test folders (`%TEMP%\bps-*`) older than a day. Posts, raw-N/result-N images and job files are never
  touched. One-off on any Companies folder: `node app/slim-logs.js <Companies folder>`.
  **Weekly clean-up** (D:\Aashish-things): removes log screenshots, everything in `assets\deletable\`,
  test folders older than a day and git loose objects; never posts or job images. Three ways, all preview first:
  Studio shows the list the first time it opens each week (from Monday) with **Clean now**; `Clean up.cmd`
  (double-click, asks Y/N); or say "clean" to Claude (`/clean` skill). Code: `cleanup()` in `app/slim-logs.js`,
  `GET|POST /api/cleanup`.
- Keep Brave open with the Claude extension connected and ChatGPT signed in. `CONCURRENCY=4` jobs at once (more wait in line).
- **Mark final** (on the image, on hover): the post is done (real text, changes made). It is recorded in
  `Companies\<Company>\lessons\finalized.json` (nothing is copied or moved) and a small background Claude session
  runs as `<slug>-learner` to file what the post teaches into that company's `lessons\`. Click the green
  **Finalized** badge to unmark; the learner then withdraws those lessons. A finalized post's own trash icon still
  deletes it (preview to Leftovers); its lessons stay until unmarked from the "Finalized but deleted in Explorer" line.
  Bulk delete, "Delete all" and the viewer's Delete are back, but never touch finalized posts: they can be ticked (for Upload) but bulk Delete skips them, and only their own trash icon deletes them (`isFinalKey` in index.html).
- **Publish to Drive**: connect once in Settings > Google Drive, then tick finalized posts > **Publish** > pick the week.
- **Model badge** (2026-12-08): a job's header shows the Claude model and step now running, and after it the models used
  (`models.json` in the job folder, written by `claude()` in server.js; `modelChips` in index.html).
- **Blog thumbnails** (2026-11-27): sidebar **Create** has a **Post | Thumbnail** switch that morphs the form (`draft.kind`); company pages have **Posts | Thumbnails** tabs. Paste a blog link or its content,
  *Make thumbnails*: a job (`lib: "thumbnails"`) runs the `/blog-thumbnail` skill (`D:\Aashish-things\.claude\skills\blog-thumbnail`,
  strict `lessons.md`) in one session (no plan/check step), 2 versions, 1920x1080, saved to `Companies\<Company>\thumbnails\`
  as `<blog-slug>-v1.jpg` (all JPG, max 350 KB; slug = the blog's own image file name if it has one; the Finalized one becomes `<blog-slug>.jpg`). Variety: `workflow/thumb-recipe.js` picks camera/placement/light/mood/logo that
  differ from the company's last 8 (`lessons\thumbnail-history.json`). Afterwards the learner reads the job's `blog.md`
  (`MODE: content`) and keeps only language patterns. Everything else is the posts code with a library switch: list,
  previews (`/tthumb/`), viewer, select, bulk delete, Mark final, Change, Leftovers. Test: `node app/test/thumbnails-test.js`.
- Every finished change request and fix is appended to `lessons\corrections.md` by the app, then the learner
  runs (`MODE: corrections`). Learner runs: one per company at a time, logged in `lessons\learner.log` (`app/learn.js`).
- Every job's prompt points the session at `Companies\<Company>\CLAUDE.md` and `lessons\lessons.md`.
  Company files come from `node app/company-setup.js` (templates in `app/templates/company/`; never overwrites).
  Tests: `app/test/learn-test.js`, `app/test/company-setup-test.js`.
- **Stats tab** (sidebar footer, chart icon): graphs of requests, mistakes by type, fix not done, lesson skipped, learning delay, lessons added, tokens and cost (list price) by day, company, project and step, generation time, failures, company compare. Code: `app/stats.js`, route `GET /api/stats`. Zero token cost.
- **Settings > Storage**: disk use per company (posts, thumbnails, job folders, logs, lessons, other), cached 10 min, Refresh. Route `GET /api/storage`.
- `Companies\<Company>\lessons\log-learner.jsonl`: one line per learner run (tokens, cost, time, rules before and after), written by `app/learn.js`. The clean-up covers it as `log*.jsonl`.
- Stats test: `node app/test/stats-test.js`.

## Companies and routing keys

| Company | Website(s) that route to it | Font |
|---|---|---|
| Atlantic Pacific Lines (`apl`) | atlanticpacificlines.com | Lato |
| BookYourCargo (`byc`) | bookyourcargo.com | Manrope |
| CARGORATES.ai (`cargorate`) | cargorates.ai, cargorate.ai | Work Sans |
| Express Ocean Logistics (`eol`) | expressocean.us | Inter |
| FR8 Logistik (`fr8`) | fr8-logistik.de | Work Sans |
| Ideal-X (`idealx`) | idealx.us | Outfit |
| IFT (`ift`) | ift.com | Poppins |
| INFO-X (`infox`) | infox.com | Outfit |
| Integrated Global Logistics (`igl`) | integratedgl.com | Gotham |
| Linear Shipping (`ls`) | linearshipping.com | Oswald |
| US Global Shipping (`usgs`) | us-globalshipping.com | Poppins |
| WCM Worldwide (`wcm`) | wcmchs.com | Titillium Web |

## Folders

- `brand-kits/<slug>.json`: colors, gradients, logos, font, voice, layout guidance (`brand-kits/_schema.md`)
- `strategies/_global.md`: rules for every post, banned generic typography, design-principle pool
- `strategies/<slug>.md`: brand rules (INFO-X, IGL, APL, BYC, Ideal-X, Linear so far)
- `logos/<slug>/`: original logos to upload to ChatGPT; `fonts/`: brand fonts
- `render-service/`: local HTML-to-PNG helper, used to fit images to exactly 1080 x 1350
- `workflow/build-workflow.js`: generates `workflow/brand-post-generator.n8n.json` (the brief code; rebuilt automatically)
- `workflow/make-brief.js`, `identify.js`, `fit-post.js` (`--size WxH`), `export-post.js` (JPG/WebP under a max KB), `font-sample.js`: used by Studio jobs.
  Output chip (Create > Post): the job's `output` {w,h,format,maxKB}; a JPG/WebP post is published to posts\ as that file, the PNG master is tidied away.

## Run it

Use Brand Post Studio (`Brand Post Studio.cmd`, http://localhost:4400). The n8n app is retired (2026-11-25):
nothing needs n8n running. `workflow/brand-post-generator.n8n.json` is still used, because `make-brief.js` runs
the brief code inside it.

## Change something

Edit a brand kit or a strategy file. The next brief rebuilds the workflow file by itself (`make-brief.js` runs
`build-workflow.js` when a kit, strategy, `identify.js` or the builder is newer). No re-import, no manual step.
When you mark a typography style as generic, add it to the banned list in `strategies/_global.md`.

