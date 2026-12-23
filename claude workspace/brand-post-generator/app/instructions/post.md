# /brand-post

Project: `D:\Aashish-things\claude workspace\brand-post-generator` (run commands from there). Everything lives on D:\Aashish-things
(user rule); never use the old Downloads location.
Read `README.md` there first if anything below is unclear.

## Input
The user gives: an **idea** or **exact post copy** (with the company website), optionally a **post image**,
optionally a **reference post** (any brand, even a car ad) plus notes. If no text/idea was given, ask for it.

**Several texts in one message:** treat each text (separated by blank lines, numbering, or "post 1/2...") as
its own request and identify each one by the website inside that text. Make one brief per text. A text with no
website, or with websites of two different brands, is not guessed: list those and ask the user.
Show the user the plan first (text -> brand) before generating.

## Three kinds of image
- **Our post (dummy content):** the brand's own finished design with placeholder text. Keep its design
  exactly (photo, layout, icons, colors, type style) and replace only the dummy text with the real copy, in
  the same style. It is not a reference: no redesign and no 3 variations, one output per post image.
- **Reference:** any post, even another industry, whose design strategy we borrow (step 3).
- **Photo:** the main visual for a new post.
If it's unclear which one an image is, ask (in an automated job, treat it as the app labelled it).

## Content placement and changes
- Content placement from the user (e.g. "headline top-left, services as icon list at the bottom") is a hard
  layout instruction: give it to ChatGPT verbatim and check it in the result.
- A **change request** on finished posts: upload each finished post to a new ChatGPT chat with the exact
  changes, keep everything else the same, then put the real logo on again with fit-post.js. One output each.

## Automated jobs (Brand Post Studio app)
Jobs from `app/server.js` arrive as `claude -p` runs with the job folder, image roles and output paths in the
prompt. Nobody is watching: never ask questions; on any blocker write `result.json` with `{"error": ...}` and
stop. Use only the user's Brave browser (check `navigator.brave` first). Save outputs exactly where the job
prompt says.

## Steps

1. **Pick the company by website** (its unique id), never by guessing:
   `node workflow/make-brief.js --text "<copy, use \n for new lines>" [--mode idea] [--image <path>] [--reference <path>] [--notes "<notes>"]`
   - Exit code 2 / `MULTIPLE_COMPANIES`: two brands' websites in one text. Split it per post or ask.
   - Exit code 2 / `NO_COMPANY`: the website is not in the text. If the user gave a post image, read the
     website from that image yourself and rerun with `--brand <slug>`. Otherwise ask the user for it.
   - A website printed on the **reference** never decides the company.
   - Slugs: apl, byc, cargorate, eol, fr8, idealx, ift, igl, infox, ls, usgs, wcm.
2. **Read the brief** it printed (`...-brief.md`), plus `strategies/_global.md` and `strategies/<slug>.md`.
3. **Reference analysis** (only if a reference was given): look at it and write what makes it work
   (layout, hierarchy, crop, light, color logic, type treatment, negative space, focal point, the main trick)
   and how each maps to this brand. Put it into the brief's "Reference analysis" section.
   Only the design strategy transfers. The reference's text, colors, logo and brand never do, and the user's
   copy is never rewritten to match the reference (an idea's copy still comes from the brand's website).
4. **ChatGPT in Brave** (the user has granted access for this request): use the Claude in Chrome tools
   (`mcp__claude-in-chrome__*`; load them with ToolSearch in one call). Open your own new tab at
   https://chatgpt.com.
   **Work in parallel, never wait** (user rule): give each variation its own tab and its own new chat, and
   start the next one as soon as the previous prompt is sent, without waiting for the image. With several
   posts/brands, keep starting tabs until everything is generating, then go round the tabs collecting results.
   One brand per chat: never reuse a chat or tab for a different brand. In each new chat:
   - Upload the **original logo** (path in the brief; on_dark or on_light to suit the design), the post image
     and the reference if any, with `file_upload` on the file input.
   - **Font, every time** (user rule): first make the font sample with this post's own copy,
     `node workflow/font-sample.js <slug> <prefix>-font-sample.png "<headline>|<subhead>|<body>"`, and upload
     it with the brand's font files (listed in the brief). ChatGPT can't install a font but copies the letter
     shapes it sees. Before accepting any image, compare its lettering with the sample (a, g, R, G, Q, numbers,
     stroke weight, width); if it isn't the brand font, have ChatGPT redo only the text. After 2 failed tries,
     tell the user that version's font is off. Change requests get the sample too.
   - Paste the brief's "ChatGPT prompt" + your reference analysis + that tab's variation and its design
     principle (Variation 1, 2 or 3). All three must look different.
   - Check each result against the brief's "Checks before accepting an image". If it breaks a rule (wrong
     color/font, changed copy, redrawn logo, golden sun, rust, dirt, illustration, shapes/panels, visible faces, generic type),
     tell ChatGPT exactly what to fix and regenerate.
   - Never download images from ChatGPT (no download button, no Save dialog: the user hates that pop-up).
     Hand them to the Brand Post Studio receiver window with postMessage, as the job prompt describes; outside
     the app, run `node app/server.js` and use the same receiver route.
5. **Fit to 1080x1350 and put the real logo on** (always, every final post):
   `node workflow/fit-post.js <downloaded image> <out.png> logos/<slug>/<on_dark|on_light file> "centerX,topY,width[,#hex]"`.
   Look at the image first and pick the spot and size the design calls for (normally where ChatGPT put its
   logo), large enough to fully cover ChatGPT's drawn logo, inside the 6% margin. Use on_dark on dark
   backgrounds, on_light on light. Add `,#hex` (the flat background color there) when ChatGPT's logo would
   still show around the real one. Then zoom in on the logo area: crisp, uncropped, nothing fake left. If a
   busy photo still shows the fake logo, ask ChatGPT for the same design with a clean spot there and redo.
   Where to save (user rule, never delete anything there). Company folder = the kit's `company` name:
   - Finished posts only: `D:\Aashish-things\Companies\<Company>\posts\<slug>-<stamp>-v1.png`, `-v2.png`, `-v3.png`.
     In a Brand Post Studio job, skip this: save only result-N in the job folder; the studio copies them
     into posts\ itself, and saving here too makes duplicate posts.
   - Working files (brief, raw images, anything else): `D:\Aashish-things\Companies\<Company>\essentials\<slug>-<stamp>\`.
   E.g. `D:\Aashish-things\Companies\INFO-X\posts\infox-202610231430-v1.png`. The prefix starts with the
   brand shortcut, e.g. `byc-202610231430-v1.png` (apl, byc, cargorate, eol, fr8, idealx, ift, igl, infox, ls,
   usgs, wcm). If `croppedPercent` > 10,
   check that no text or logo was cut; if it was, ask ChatGPT for a 4:5 version instead.
6. **Show the user** the 3 posts (Read the PNGs) and say where they are. Close the tabs you opened.

## How many samples
3 variations per brand per request (user rule: at least 3), each on a different design principle.

## Idea only
The post is designed around the idea (photo, layout, typography). Before sending anything to ChatGPT, open the
brand's website (WebFetch, or a Brave tab if blocked), read the pages about the topic and write the real copy
from it: only facts, services and numbers found there, in the brand voice. Save it in the brief's
"Copy from the website" section and put it in the prompt in place of the [COPY: ...] line. Never send
placeholder text like "Headline goes here".

## "3c"
When the request says "3c": eyebrow (only when the content suits one), heading, subheading, 3-4 short
pointers, each with a simple matching icon in the brand colors. Any part the user did not write comes from
the website. "3c" is an instruction, never printed on the post. Without "3c", choose the copy structure
yourself (what to include and how much); the content still comes from the website.

## Rules that never bend
- Real, ultra-realistic photography only. No illustrations, no geometric shapes as design elements (no colour
  panels, bands or boxes behind text; only a small button or a thin bottom strip for the website, sometimes),
  no golden sun / golden-hour glow, no rust, no dirt, no old ships.
- No human faces unless the user asks. Workers only when needed, few, faces never visible.
- Brand colors and the brand's assigned font only; original logo only; website visible.
- Real copy word for word; an idea gets real copy written from the brand's website, never placeholder text.
- No fixed templates. Typography must not be generic; when the user calls a style generic, add it to
  "Banned generic typography" in `strategies/_global.md`.
- BookYourCargo, Atlantic Pacific Lines and Ideal-X must never look alike (see their strategy files).

## Permission first (user rule)
Never change the brand post rules without the user's explicit OK in chat: strategies, brand kits, logos,
fonts, workflow code or this skill (including removing or replacing a logo). Describe the change and wait for
a yes. Making posts and everything else needs no OK. A hook enforces it and will prompt; never work around the prompt (for example by
writing the file another way). Briefs and finished posts in `D:\Aashish-things\` need no OK; never delete them.

## Changing the system (only after the user said yes)
- New brand rule or strategy: edit `strategies/<slug>.md` or `strategies/_global.md`, then
  `node workflow/build-workflow.js` (rebuilds the n8n workflow and the brief code make-brief.js uses).
- Brand kit fix: edit `brand-kits/<slug>.json`, then rebuild the same way.
