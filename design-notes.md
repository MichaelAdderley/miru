# Miru: design notes

> **Replaced on 2026-12-30.** The app now follows the "Claude" page of the Miru file in Figma: gray cards on black, Tilt Warp headlines, and one display mannequin. Its values are in `src/theme.ts`. The notes below describe the first look, and are kept only for history.

**Inspiration:** the Skims iOS app, for its minimalist UI. Borrow the restraint, not the brand. Do not reuse its logo, photography, exact typeface or copy.

**Sources, in order of priority:**

1. Five Mobbin screenshots supplied on 2026-12-27: welcome, product image, sort sheet, color filter, size filter.
2. Six public [App Store screenshots](https://apps.apple.com/us/app/skims/id6449501345), used only to fill gaps.

The two sets show different styles. The App Store set is sharper and near-black. The Mobbin set is **warmer, browner and rounder**, and is the one to follow.

## What the references show

Values were sampled from the screenshots, so they are close but not exact. Sizes assume a 393 pt wide screen.

| Element | Skims |
|---|---|
| Page | Nearly pure white, `#FFFDFE` |
| Titles | Bold condensed capitals in warm brown, about `#5C514C` |
| Primary button | Brown fill `#907064`, white condensed capitals, about 46 pt tall, about 8 pt corners |
| Secondary button | Same size and shape, brown outline, no fill |
| Third choice | Plain text, no container |
| Choices (size, color) | Pale circles `#F8F6F9`, about 59 pt, four per row |
| Rows | Plain text, generous height, hairline dividers |
| Product image | Edge to edge on a pale studio background `#F0EDF1`, controls floating on top |
| Bottom sheet | White, rounded top corners, dimmed screen behind |
| Welcome | Full-screen photo fading to near-black `#1F1B18`, text and buttons in the lower half |
| Side margins | About 24 pt |

## Miru tokens

| Token | Value | Use | Contrast on white |
|---|---|---|---|
| Background | `#FFFFFF` | Main screens | |
| Surface | `#F6F4F3` | Avatar stage, choice circles, cards | |
| Title | `#4F443F` | Titles, section labels, icons | 9.4:1 |
| Body | `#5A5553` | Main text | 7.4:1 |
| Caption | `#6B6562` | Hints, swatch names | 5.7:1 |
| Accent | `#86665A` | Primary button, selected state, active tab, progress | 5.2:1 |
| Control border | `#94857D` | Outlines of text fields and choices | 3.6:1 |
| Divider | `#EEEBEA` | Decorative hairlines only | |
| Dark | `#1F1B18` | Welcome screen fade | 17.1:1 |
| Error | `#A63D2F` | Error text and icons, always with words | 6.3:1 |

- **Type:** a free condensed sans-serif such as Barlow Condensed for titles, section labels and buttons, in capitals. The iOS system font for everything else.
- **Shape:** 8 pt corners on buttons, images and cards; 16 pt on sheet tops; full circles for sizes and colors.
- **Spacing:** 24 pt side margins on an 8 pt grid.
- **Buttons:** at least 48 pt tall. One filled button per screen, one outlined at most, anything else as plain text.
- **Motion:** short and quiet. The avatar is the only thing that should draw attention by moving.

## Screens

- **Welcome:** follows the "Start" screen in the Miru Figma file, drawn for a 402 × 874 screen. A full-screen photo, the logo under the clock, a two-line headline in Tilt Warp, then "Continue with Email" in black and Apple's own white button. The photo is exported from Figma at 2x, with its color changes and darker layer included. If Apple sign-in fails, a white box above the buttons says so. No guest option, because avatars need an account.
- **Try-on viewer:** follows the product image screen. The avatar fills the screen on the pale stage. Back arrow top left. Shirt name, colors, suggested size and one action sit in a bottom sheet that pulls up.
- **Measurements:** follows the filter screen. Condensed labels, hairline dividers, one open section at a time, action fixed at the bottom.
- **Confirm shirt:** color circles with names under them, then size circles. The suggested size is labeled "Suggested", not shown by color alone.
- **Unit and account choices:** follow the sort sheet, with a tick beside the current choice.
- **Home:** the avatar wearing the current outfit, with round slots for jacket, shirt, pants and shoes under it. A slot opens a list of saved items over the bottom of the page, and the body moves up to stay in view. With pants on, a two-way choice sits above the button: Untucked or Tucked in. With a jacket on, there is one for Closed or Open. Opening Shoes moves the view down to the feet and offers From photo or Standard, because the photo version can guess wrong.
- **Add an item:** one link field, with "Use a photo" as the outlined second choice. Next, the photo and what it is (guessed from the name), plus length and front or back for pants. For shoes: the kind of shoe, a row of small photos if the store has several, and a tap on the photo to mark which shoe to use.
- **Body capture:** one instruction and one action per screen.
- **Waiting:** a thin progress line and one plain sentence. The user can leave.
- **Navigation:** three tabs at most: Home, Avatar, Account. Outline icons with labels.

## Where to differ from Skims

- **Darker accent.** White text on their brown measures 4.48:1, just under the 4.5:1 minimum. Ours is slightly darker.
- **Clear selected states.** Their pale circles are almost invisible against white, and none of the screenshots shows a selected one. Ours get a border, and fill with the accent when selected.
- **White swatches need an outline,** or they disappear.
- **No promotion:** no banners, badges or rewards.
- **Text over images** only on the welcome screen.
- **Body imagery** should be neutral and suit any body type or gender.
- Support larger text sizes and keep touch targets at 44 pt or larger.

## Still to design without a reference

Text entry, loading, empty and error states, photo capture, and the avatar approval screen.
