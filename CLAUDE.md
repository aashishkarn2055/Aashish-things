# Brand Post Studio: social posts and blog thumbnails for 11 logistics companies

Open it with the Brand Post Studio icon on the Desktop. Aashish sends updates (Settings shows "Update available"; click Install update).

```
Companies\<Company>\CLAUDE.md          the company's rules; read first for any work on it
Companies\<Company>\lessons\           strict-rules.md, lessons.md (says which other file to read)
Companies\<Company>\posts\             finished 1080x1350 posts;  thumbnails\  finished blog thumbnails
Companies\<Company>\essentials\<job>\  each job's working files
claude workspace\brand-post-generator\ the Studio: app\, brand-kits\, strategies\, logos\, fonts\, workflow\
```

Rules:
- Rank: brand kit + strategies > strict rules > learned rules > lessons. Never state a fact without a source.
- The website in the post decides the company, never the reference image.
- The company logo is always on the post: the original file, never redrawn or removed.
- "Design with Aashish" always stays in the Studio page.
- Never delete posts or job folders; the user does that.
- Don't change shared files (rules, kits, code): the next update replaces them.

## Google Drive: when the user has the Client ID and secret from Aashish

Team Drive folder: https://drive.google.com/drive/folders/127UP8X5qfQng51h5geSNW7x-a-WhJe7j

1. Check that the Studio runs at http://localhost:4401. If not, start it with `claude workspace\brand-post-generator\Brand Post Studio.cmd`.
2. Tell the user to open **Settings > Google Drive**. The folder link is filled in already.
3. They paste the Client ID and the Client secret, then click **Connect**. The first time takes about 1 minute.
4. They click **Open Google sign-in**, choose their own Google account and click **Allow**.
5. The row then says **Connected**. To publish: mark a post final, tick it, click **Publish**, pick the week.

- Never write the Client ID or secret into a file, a note or a commit. The Studio keeps them in `drive-key.json` itself.
- If Google says "Access blocked", or the account cannot open the folder, tell the user to ask Aashish.
- Publish only when the user asks. Never delete, move or share anything on Drive.
