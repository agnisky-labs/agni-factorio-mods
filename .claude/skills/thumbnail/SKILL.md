---
name: thumbnail
description: Make or change a mod's thumbnail in the house style, from an SVG icon the maintainer provides. Use when the maintainer gives an icon for a mod, or asks for a thumbnail or a change to one.
---

# Thumbnail

Every mod thumbnail is built by `npm run thumbnail -- <mod>` in one house style (`scripts/lib/thumbnail.mjs`): 144x144, a dark
background, the maintainer's icon as a shaded orange silhouette with a drop shadow, and the Agni Sky mark in the bottom-right
corner. Don't draw a thumbnail by hand or change the style for one mod: the style is the same for every mod, and changing it is
the maintainer's call, for all of them.

1. **The icon.** The maintainer's SVG goes in `art/<mod>/icon.svg`, unchanged. It needs a `viewBox`, and no `<style>` or
   `<script>` element (colours as attributes); the script says so if not. Only its shape is used, so colours don't matter and
   holes are see-through. Don't edit the maintainer's artwork to make it pass: say what's wrong and ask.
2. **Build.** `npm run thumbnail -- <mod>` writes `mods/<mod>/thumbnail.png` (the mod must exist: `/new-mod` first). A thumbnail
   that was already there and looks different is kept as `art/<mod>/rounds/round-<n>.png`.
3. **Show it.** Read the PNG and show it at 144 px and at 64 px (the size in the mod portal's list), next to the previous round.
4. **Feedback rounds.** Size and position go in `art/<mod>/thumbnail.json`: `size` (the icon's longer side in px, default 96),
   `offsetX`, `offsetY` (px). Then build and show again. Anything else (colours, shadow, layout, the mark) is the house style:
   say so, and ask whether to change it for every mod.
5. **Done.** `npm test` checks every `thumbnail.png` is 144x144, and that one made from `art/<mod>/` is what the script builds
   now. Commit `art/<mod>/` (the icon, `thumbnail.json`, `rounds/`) with the PNG.

## The mark

`art/brand/agnisky-mark-on-dark.svg` is `mark-on-dark.svg` from https://brand.agnisky.com (v1). Its rules: flat, one brand
colour, no shadow, glow, outline or gradient, not rotated or stretched, at least 16 px, an eighth of its size clear around it.
Never edit the file; if the brand changes, replace it with the new file and rebuild every thumbnail.
