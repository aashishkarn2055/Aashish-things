# Studio themes

A theme changes the Studio screen only. It never touches posts, thumbnails, prompts or job files.

## Add a theme

1. Make a folder `app/themes/<id>/` (letters, numbers, `-`).
2. Add `theme.css`. Its first line is the name shown in Settings: `/* name: My theme */`.
3. Start every rule with `:root[data-skin="<id>"]`. Copy the colour variables from `mithila/theme.css`.
4. Put pictures in the same folder (`.svg .png .jpg .webp`, letters and `-` in the name).
5. Reload Studio. The theme is in Settings. Teammates get it with the next update.

Do not change the `.mark` colours: keep the four "Classic look" rules in each theme.
Check: `node app/test/themes-test.js`.

## Mithila pictures

`border.svg` and `band.svg` are drawn as code. `fish.jpg` (empty screens) was made in ChatGPT.
No picture behind the page: Aashish tried a Janaki Mandir background (2026-12-07) and said it looked bad, even very faint.
The temple pictures are in `D:\zimox-branch\assets\deletable\mithila-theme\`.

Mithila is the default (Aashish, 2026-12-07, later the same day). Classic is a choice in Settings > Theme.
`themes-test` passes. Still to check on screen: a page with real posts.
