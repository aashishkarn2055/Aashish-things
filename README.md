# Brand Post Studio

Makes social posts (1080 x 1350) and blog thumbnails (1920 x 1080) for 11 logistics companies, each in its own colors,
font and logo. You type the text; Claude plans the design and ChatGPT makes the images.

> **Keep this repository private.** It holds client brand files and a paid font. Don't share it or make it public.

## Install

You need a Windows PC, a Claude account, a ChatGPT account, and Brave or Chrome. For updates you also need a GitHub account
that Aashish has invited to this repository.

1. Get the installer folder from Aashish. **Don't use GitHub's "Download ZIP"**: that copy can't get updates.
2. Open `Setup.exe` in that folder and follow the questions. It installs what is missing and puts Studio in `D:\Aashish-things`.
   If Windows shows a blue warning, click **More info**, then **Run anyway**.
3. Add the Claude extension to your browser, sign in with the same Claude account, and allow it on chatgpt.com.
4. Sign in to ChatGPT in that browser.
5. Restart the PC, then open **Brand Post Studio** from the Desktop.

## Make a post

1. Click **Create**, then **Post**.
2. Paste the text with the company's website in it, or pick the company yourself. Add images if you have them.
3. Click **Make posts**. You get 3 versions.
4. Click **Change** on a version to ask for changes, or **Mark final** when it's done.

For a blog, choose **Thumbnail** and paste the blog link. You get 2 versions.

Keep the browser open while a post is being made, and don't close the ChatGPT tabs that Studio opens.

## Updates

Open **Settings** (the gear). It checks for updates by itself. When it says **Update available**, click **Install update**. Studio restarts by itself. To check again, click **Check for updates**.

- Your posts, thumbnails and job files stay as they are.
- Changes you made to Studio's own files (rules, brand kits, code) are replaced.
- Nothing from your PC is sent to GitHub.

## Where things are

| What | Where in `D:\Aashish-things` |
|---|---|
| Finished posts | `Companies\<Company>\posts\` |
| Finished thumbnails | `Companies\<Company>\thumbnails\` |
| A company's rules | `Companies\<Company>\CLAUDE.md` and `lessons\` |
| Brand colors, logos, fonts | `claude workspace\brand-post-generator\` |

How Studio works inside: [its own README](claude%20workspace/brand-post-generator/README.md).

## If something goes wrong

| Problem | Try this |
|---|---|
| Studio doesn't open | Open the Desktop icon again, or go to http://localhost:4401 |
| A post doesn't start or stops | Check that the browser is open, the Claude extension is signed in and ChatGPT is signed in. Then click **Try again** |
| It uses the wrong browser | **Settings** > **ChatGPT browser** |
| "Couldn't reach GitHub" | Check the internet, and that your GitHub account was invited |
| Studio is stuck | Run `Stop Brand Post Studio.cmd` in `claude workspace\brand-post-generator\`, then open Studio again. This also stops posts being made |

Still stuck? Ask Aashish.

## Not included yet

Fetch from Notion, voice typing, and the Ocean Pulse and Drayage Index reports.

## Publish to Google Drive

1. Ask Aashish for the Client ID and the Client secret.
2. Open **Settings > Google Drive**, paste both and click **Connect**. The folder link is filled in already.
3. Click **Open Google sign-in**, choose **your own** Gmail account and click **Allow**. Never use Aashish's account.
4. Mark a post final, tick it and click **Publish**.

## Studio on your phone (optional)

Sign in to Tailscale with **your own Gmail** account, never Aashish's Gmail. Your phone then reaches only your PC.

1. Install Tailscale (tailscale.com) on your PC and your phone. On both, choose **Sign in with Google** and use your own Gmail.
2. On the PC, open a terminal and run: `tailscale serve --bg 4401`. It shows your address, for example `https://your-pc.tail1234.ts.net`.
   If it says Serve is not enabled: open the link it shows, sign in with your Gmail, click **Enable**, and run the command again.
3. Open `D:\Aashish-things\.env` in Notepad (make the file if it is not there). Add this line with your address:
   `STUDIO_PHONE_ORIGIN=https://your-pc.tail1234.ts.net`
4. Open that address on your phone. The PC must be on (locked is fine).

## Claude usage

**Settings > Claude usage** shows your own Claude plan: the 5-hour session and this week, with the reset times.
It reads the Claude sign-in on your PC. Nothing is shared with Aashish.
