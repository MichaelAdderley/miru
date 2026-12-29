# Phase 0 results so far (2026-12-27)

**Not ready for a go/no-go decision.** The method works on stand-ins. Product links now work end to end on sample-store products. Nothing has been tested on a real person, a real merchant's photo, a real iPhone or Modal.

| Check | Pass mark | Result so far | Status |
|---|---|---|---|
| Shirts | 8 of 10 right color and main graphic | **25 of 29 unseen product links** on first try (sample stores), judged by eye. 14 of 16 worn by a person | Passes on sample data |
| Body | Shoulder and thigh within 3 cm | 19 of 20 **synthetic** bodies (10 people, two bone-size variations each); worst 2.98 cm (thigh), 3.53 cm (shoulder) | Waiting for a real person |
| Phone | 30+ frames per second, files under 10 MB | Files 1.5-2.1 MB: pass. Speed unknown | Needs a real iPhone |
| Cost | $0.25 or less per try-on | Shirt step takes about 0.5 s on a Mac CPU, no GPU. Modal cost not measured | Needs Modal |
| Stores | At least one permits our use | Shopify's official Catalog accepts product links from Shopify stores. Its rules need checking for 3D use and saved try-ons | Promising, one question open |
| Likeness | One usable license, and you recognize yourself | No face test run. Best candidate: project the face photo onto MHR's own head, plus preset hair | Open |

## Caveats

- The synthetic people come from the same body model used to fit them, and were all 167-180 cm tall, so the body result is optimistic. Thigh is the weak spot, often 2-3 cm off.
- Before any real measurements were seen, the two check points were moved to where a tape goes. Shoulders used to be the distance between the joints inside the body, about 35 cm, which no tape can match. Now it is bony tip to bony tip across the back. Thigh is now 2.5 cm below the crotch. Earlier body scores (10 of 10) used the old points.
- `python my_body.py path/to/measurements.json` runs the real test. It keeps personal data outside the project, rejects likely typos, and never uses shoulders or thigh for the fit. It built one body for a real person from two known and three estimated measurements. Shoulders and thigh were not measured, so this is **not** an accuracy result.
- The shirt follows the body closely. It does not simulate loose fabric or show how a size would fit.
- The face shown is not a likeness.
- Store terms were read by machine and are not legal advice.

## Product links

- `links.py` turns a link into title, price, options and photos. `build_links.py` runs 10 links fixed before any result was seen.
- Real stores: Shopify's Catalog resolved 2 of 2 real links tried, without an account. Links outside Shopify, such as Nike, return nothing and need the photo fallback.
- Only data was read for real stores. Shopify asks for made-up data in tests, so 3D tests use its sample stores (mock.shop).
- `photos.py` picks the best photo and cuts the shirt out, using SAM 2.1 tiny (Meta, Apache 2.0, 156 MB, in `assets/`, not in git).
- Unseen links, first try, before any fix: batch 1 (`unseen_links.json`) 14 of 16; batch 2 (`unseen_links_2.json`) 11 of 13. Batch 2 lists 14, but one repeats a batch 1 photo and is not counted.
- Misses: a flower print taken for the shirt, without a warning (fixed); a shirt rejected because its description said "back" (fixed); one worn shirt rejected with a message; a baseball-style shirt that lost its dark sleeves.
- Both earlier failures (worn by a person, outdoor mannequin) now work, and all 10 original links and 10 drawn shirts still build.
- Picker: right on the one sample product with 8 real photos, and on 11 of 12 sets made by editing sample photos. The miss is a close-up of a print. The rules were adjusted on those sets, so expect somewhat less on real stores.
- Known limits: crop tops and V-necks are drawn as a regular crew-neck T-shirt; contrasting sleeves are lost; without a back photo, the back is plain.
- Time: about 1 s to read a link and 0.5 s to build the shirt on this Mac's graphics chip, or about 9 s for a product with 11 photos. Not measured on Modal.
- All test photos are sample-store photos. No real merchant's photo has been through the 3D step, and no striped shirt was among the links.
- Open rules: images may only be used with the merchant's listing, copies may not be re-hosted, and caching is limited to 24 hours or not allowed, depending on the page. Saved try-ons contain the shirt image, so this affects the design.
  Sources: https://shopify.dev/docs/agents/catalog and https://www.shopify.com/catalog/agents.md

## The viewer

- The iOS simulator draws this on the CPU at about 1 frame per second, so it says nothing about phone speed.
- expo-gl accepts frames faster than it can draw them. Without waiting for each frame, the view stays blank and a frame counter reads a false 60. `Viewer.tsx` waits.
- `three` 0.188's CommonJS build crashes on React Native. `metro.config.js` redirects it to the ES module build.
- Checked in the simulator: models load and switch, auto-turn, drag to turn, pinch to zoom. Quick gestures can be missed there because it is so slow.

## Skin showing through

- On larger bodies, skin came through the cloth in the armpits. Covered skin there is now moved inward (`_tuck` in `shirt.py`).
- Checked on made-up bodies of 75, 86 and 140 kg: gone on the first two, a few small spots left on the 140 kg one.

## Needed to finish

1. A Modal account, and a Hugging Face account with SAM 3D Body access approved.
2. Front, side, back and face photos, kept outside this repository.
3. Tape measurements: height, weight, chest, waist, hips, shoulder width, thigh.
4. An iPhone to run the viewer on.

## Pants (2026-12-28)

Outfit step 2. Sample products from mock.shop, made-up bodies. This is the 3D test from before the screens were built. [In the app](#pants-in-the-app-2026-12-28) has what changed after it.

**How it works:** `pants_photo.py` cuts the pants out and finds the crotch, the hems and each leg's edges. `pants.py` shapes them around the body, with leg width taken from the photo, and flattens the artwork leg by leg. `outfit.py` makes the shirt hang over the waistband or tuck into it.

| Check | Result |
|---|---|
| First unseen set, 24 photos | 19 clean, 3 cut-off photos turned down correctly, 1 single leg wrongly accepted, 1 ragged. Both mistakes then fixed |
| Second unseen set, 36 photos from 12 new stores | All 36 found, 6 with notches from hands on the hips. Notches, pinched hems and color blotches then fixed |
| Third unseen set, 18 photos from 6 new stores | 17 accepted, 1 of them with a slightly rough edge. 1 turned down correctly: beige leggings with a matching top |
| Pants through the shirt, or a gap at the waist | None in 266 outfits seen from 12 directions. The check catches both kinds when planted |
| Time on this Mac | About 0.5 s to read a photo alone, up to 1.8 s with three builds running, and 0.2 s to shape pants |

The last changes, to side seams and to what counts as plain cloth, came after the third set, so they have no unseen test of their own.

**Known limits**
- Every pair reached the ankle, and photos of the back were used as the front. Both are fixed in the app.
- Side stripes wobble at the hip, and prints mirror at the side seam.
- Without a photo of the back, the back is a plain guess with no pockets.
- Fit shows the look, not how tight something is.

**See it:** run `python3 -m http.server 8123 --bind 127.0.0.1` in the project folder and open `/experiments/phase0/pants_demo.html`. It needs the files `build_pants.py` makes, which stay out of git. `pants_check.html` is the show-through check.

### Pants in the app (2026-12-28)

- **One file per pair, about 2 MB.** It also holds the body without the covered skin, and the T-shirt's shape both tucked in and hanging over the waistband. All T-shirts have the same shape on one body, so any saved shirt works with any saved pants, and tucking needs no new file. `src/lib/layers.ts` puts the files together.
- **Length and side are asked, not measured.** Across 98 photos, a capri and a full-length wide pair can have the same proportions, and descriptions almost never say which side is shown. The app guesses the length from the name, assumes the photo shows the front, and lets the person correct both.
- **Photos of the back** go on the back, pockets included, and the front is then plain. With photos of both sides, both are used.
- **Other clothes:** 13 of 29 photos of skirts, tops, jackets and similar were first accepted as pants. Asking for a visible gap between the legs cut that to 2: a jacket, and a sweatshirt photo that really shows leggings. No real pair was lost. Pants photographed with the legs together are now turned down.
- **Names:** all 295 pants among 475 sample products were recognized, and nothing else was called pants.
- **Show-through:** none in 29 more outfits, including cropped pants, on five bodies.
- **Cropped** is one length, three quarters of the way to the ankle. Shorts are turned down.
- **Tried in the app (simulator, made-up bodies):** full-length, cropped, photo of the back, own photo, tucking, saving and reopening an outfit, taking pants off, and a changed body. New pants took 2 to 3 seconds, refits under half a second. Waist labels that show in the photo also show on the 3D pants.

## Jackets (2026-12-28)

Outfit step 3, the 3D test. Sample products from mock.shop, made-up bodies. The app version is described [below](#jackets-in-the-app-2026-12-28).

**How it works:** `jacket_photo.py` cuts the jacket out and finds the collar, cuffs, hem, sleeve lines and front opening. `jacket.py` shapes it over the shirt and pants, with length and width taken from the photo. One file per jacket holds it both open and closed, plus notes on how much room there is inside. `under()` in `wear.js` uses those notes to leave out or press inward whatever is worn underneath, so any jacket works over any saved shirt and pants, and opening it needs no new file.

| Check | Result |
|---|---|
| Photos used while building, 36 | 34 accepted. 2 turned down: one shows two pictures, one is cut off at the bottom |
| First unseen photos, 48 | 47 accepted. The front line was off on 8, and one included its stand. Fixed after |
| Second unseen photos, 24 from 24 other stores, code frozen | 22 accepted, 1 cut-off hood turned down correctly, 1 coat on a mannequin seen from behind missed. Of the 22: 2 lost a lighter collar and cuffs, 1 cream blazer on a cream form was ragged, 1 was a photo of the back. Building them in 3D then showed a crash on back photos, wrong sleeves on a wide coat, a pale line behind a belt, and prints missing from the back. All four fixed |
| Shirt, pants or skin through the cloth, final code | 400 outfits: 20 jackets, 5 bodies, open and closed, shirt in and out, seen from all around. Closed: no pixels in front of the cloth in 200 outfits, and at most 2 stray pixels of background. Open: at most 0.009% of the jacket's pixels, all at the shirt's neckline seen through the opening, which is correct |
| The same check with the rule turned off | Finds problems in all 60 outfits tried, so the check works |
| Time and size on this Mac | About 2 s to read a photo with four running at once, about 0.25 s to shape a jacket for a body, 1.5 to 2.2 MB per jacket |

The last fixes came after the second unseen set, so they have no unseen test of their own.

**Known limits**
- The back is a plain guess unless there is a photo of the back. All-over prints are mirrored onto it.
- Hoods become a high collar. Belts stay in place when the coat is open, cut at the front.
- The lining is a darker shade of the cloth, not the real one.
- White or cream jackets on a similar background can lose parts or keep some of the dress form. Lighter collars and cuffs can go missing.
- Photos taken at an angle put the front line slightly off. Photos from the side look odd.
- Sleeveless vests are not handled. The app turns them down by name, and by photo when no long sleeves are visible.
- Photos of the back need the person to say so, as with pants.
- Not tried on a phone, on real store photos, or on other kinds of clothes.
- Fit shows the look, not how tight something is.

**See it:** with the same server as for pants, open `/experiments/phase0/jacket_demo.html`. It needs the files `build_jackets.py` makes, which stay out of git. `jacket_check.html` is the show-through check, and `&control=1` turns the rule off.

### Jackets in the app (2026-12-28)

- **One file per jacket** holds it open and closed, so switching needs no new file. `src/lib/inside.ts` keeps everything worn underneath inside the jacket. It gave the same result as the 3D test's version in all 144 comparisons.
- **Closed is the starting choice**, since most product photos show jackets closed. Open or closed is saved with each outfit.
- **Front or back is asked**, as with pants.
- **Long sleeves are now required in the photo.** Before this, 12 of 26 photos of other clothes were accepted as jackets. Now 8 are: hoodies, a shirt, black jeans, shorts, a tank top and an exercise dress. This only matters if the person picks Jacket for them. The cost: 101 of the 108 jacket photos are accepted, down from 103. One of the two lost is a sleeveless vest, the other a real jacket.
- **Plain backs:** a quilted puffer got black bands across its back, because dark seams were read as stripes. Fixed, along with false dark lines at the collar or hem of about a dozen others. Real trims stayed.
- **Show-through, after that fix:** 200 outfits (10 jackets, 5 bodies). Closed: no pixels in front of the cloth, at most 1 stray background pixel. Open: at most 0.009%, at the shirt's neckline, as before.
- **Tried in the app (simulator, made-up bodies):** a jacket over the plain T-shirt, over a shirt and pants, open and closed, tucked in and out, a store color, a photo of the back, swapping, taking off, saving and reopening an outfit, a changed body, and a T-shirt photo sent as a jacket, which was turned down with a clear message. New jackets took 2 to 3 seconds. Refits took under half a second in the worker.
- **Not tried in the app:** your own photo of a jacket, and a real phone.

## Shoes (2026-12-28)

Outfit step 4, the 3D test: standard shapes against a photo-to-3D tool, from the same photos. Sample products from mock.shop, made-up bodies. This was approved, and shoes are now in the app: see [Shoes in the app](#shoes-in-the-app-2026-12-28).

**Recommendation:** build the shoe from the photo when one shoe shows from the side or at an angle, and fall back to a standard shape otherwise.

**How it works**
- `shoe_photo.py` cuts one shoe out of the photo.
- **Standard:** `shoe_shapes.py` has ten shoes made from formulas. The product name picks one, and the photo gives its colors.
- **From the photo:** `shoe_tool.py` runs TripoSG, which gives a shape without color. `shoe.py` seals and simplifies it, works out where the camera was, and puts the photo on it. The hidden side is a mirror image, or a plain color from similar spots.
- **On the body, both ways:** the foot bends to the heel height, the body stands higher by the sole, boot shafts widen to fit the leg, and covered skin is left out. `step()` in `wear.js` puts pants over low shoes and into tall boots, under any saved shirt, pants and jacket.

| Check | Standard | From the photo |
|---|---|---|
| 13 shoes seen from the side or at an angle | Right type, few details | 13 look like the product |
| 7 shoes seen only from the front | Right type | 4 right shape with plain sides, 3 got a heel they don't have |
| 2 photos cut out as a pair | Usable | Both wrong: two shoes on each foot |
| 2 bad cut-outs | Right type, one with wrong colors | Both wrong |
| Time on this Mac | About 1 s | 80 s alone, up to about 3.5 min while the Mac was busy, plus 10 s for the photo |
| Fitting one body | About 1 s | About 1 s |
| File | 0.9 MB | 1.6 to 2.1 MB |

- **Unseen photos:** 10 of these 24 shoes were picked by type before looking, with the code frozen. From the photo, 5 were usable and 5 wrong (2 pairs, 2 bad cut-outs, 1 invented heel). The standard shape gave the right type for all 10.
- **Changed after seeing them:** the new pump lost the skin and shoe edge around its heel, so `_front()` now finds the end of the opening from the insole. All 24 shoes were fitted again, and the show-through check was run again. The fix has not been tried on other new shoes. The counts above did not change.
- **Cut-outs on 48 unseen photos:** about 36 were one clean shoe, 8 were pairs, 4 included something else.
- **Invented heels:** `doubt()` flags heels too high for the type of shoe. It caught 2 of 3. It missed a ballet flat with a small heel.
- **Skin or shoes through each other:** 208 looks (12 shoes, both ways, 3 or 5 bodies, with jeans and bare legs) from 12 sides. Standard: no skin over the shoe. From the photo: at most 1.05% of the shoe's pixels, where the ankle rests on a sneaker's edge. Nothing came through the pants, apart from tall boots worn over them on purpose. With the skin made thicker as a control (run before the last fix), the check finds it.

**The tool:** TripoSG, code and model under the MIT license, so a business may use it. The model is 7.4 GB on disk. Parts with other licenses (its background remover, its fast decoder, a mesh cleaner) are not used. It ran without changes to its own code.

**Known limits**
- The tool guesses whatever the photo hides. Most sample products have a single photo, so it often can't be avoided there.
- Pairs were not split yet in this test. The app now does it.
- Patterns on the sides are lost when the photo is from the front. Fine details, such as laces, blur up close.
- Left and right are mirror images, and the inner side copies the outer one.
- The standard shape depends on the product name, and has one heel shape and one height for each type.
- Sizing shows the look. Every shoe is scaled to the foot, so it doesn't show whether a size is tight.
- Not tested: a rented cloud computer (time and cost), a real phone, or real store photos.

**See it:** with the same server as for pants, open `/experiments/phase0/shoe_demo.html`. It needs files made by `build_shoes.py`, which stay out of git. `shoe_through.html` is the show-through check (`&control=1` for the control), and `shoe_check.html` shows close-ups.

## Shoes in the app (2026-12-28)

Outfit step 4, the screens. Tried in the iPhone simulator with the local backend and the real 3D code, on sample products and a made-up body.

**What was added**
- **Pairs:** `shoe_photo.py` splits a pair and keeps the front shoe. A tap on the photo picks another one.
- **Both versions are kept.** The shoe file holds the one from the photo and the standard one, so switching is instant. If the photo tool fails, only the standard one is made.
- **Starting version:** `doubt()` starts with the standard shape if the heel is too high for that kind of shoe, a flat is taller than 12 cm, or the outline from above doesn't look like a shoe.
- **A changed body** refits the saved shoe in about 1 second, without the photo tool or the store.

| Check | Result |
|---|---|
| 13 pairs in 96 sample photos | 11 give one clean shoe. 2 black pairs stay joined, and tapping doesn't help |
| Starting version for the 24 test shoes | Standard for all 6 wrong shapes, photo for all 18 good ones. The rules were set on these same shoes |
| Kind of shoe from 383 sample names | 371 seen as shoes, 0 seen as other clothes, 12 unknown |
| Refit | Same shape to 0.0 mm, and the picture is unchanged after 5 refits |
| Time on this Mac, in the app | 60 to 100 s for one pair of shoes, longer if several items are waiting |
| Simulator | Ankle boots and riding boots from pair photos, front-view loafers, jeans, a jacket, saving an outfit, and changing the body |

**Found in the simulator and fixed**
- The riding boots stood on an invented 15 cm heel, which lifted the body and bent the shafts, because the photo tool had filled the shaft like a block. `insole()` now uses the gap under the arch when the inside is far above it. None of the 24 test shoes changed.
- Pressing Return right after typing a link could send it without its last letters.

**Known limits**
- A clear photo of something else, marked as shoes, isn't refused. It becomes a standard shoe in its colors. An empty photo can do the same.
- On a heavier body, the neck and chin can show through the collar of a closed jacket.
- Not tested: Modal (time and cost), a real phone, or real store photos.
