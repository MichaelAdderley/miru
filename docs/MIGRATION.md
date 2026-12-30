# Miru: moving to the PRD

**Status:** Approved 2026-12-30. Work is on the `prototype` branch.

| Step | Progress |
|---|---|
| 1. Save the old version, prepare the Mac | Old version tagged `cloud-version`. Waiting for the Xcode update, your Apple ID in Xcode, and CocoaPods |
| 2. One offline screen on your iPhone | Code written. Not built or opened on an iPhone yet |
| 3. Prove the viewer with made-up models | Code and models written. The 3D scene works in a simulator test app: turning, zoom, the three views, size switches and errors. Not built inside the app, and not opened on an iPhone |
| 4. Choose and measure the real outfit | Not started. `assets/fixtures/outfit.json` holds made-up products and numbers until then |
| 5. Make the 3D files | The method works: `make_fixtures.py` shapes the shirt to the chest width and length in the JSON, and checks the finished files to within 1 cm. Waiting for real numbers |
| 6. Sizing rules and labels | Done in `src/lib/fit/`, tested against known answers, including the PRD's 33-inch waist example. Real charts still have to come from step 4 |
| 7. Put the screen together | Built with the made-up outfit and a made-up body chart. First launch offers a labeled sample or your own measurements, which are kept with the latest outfit in SQLite on the phone (`src/lib/store.ts`). **Delete avatar and body data** removes all of it and keeps the product links. Any new avatar or photo has to be saved in the `body` folder listed there, so that deleting finds it. Every garment shows how far its 3D shape can be trusted. The 3D body isn't shaped to measurements yet, and there are no product links |
| 8 and 9 | Not started |

The start and measurements screens are back, rebuilt to work without an account. Adding an item is still out of the app; its old code is in `cloud-version`, to reuse at the Private beta gate.

[PRD.md](PRD.md) is the source of truth. This page lists where [plan.md](../plan.md) and the current code disagree with it, then proposes how to build the PRD's Prototype gate.

## In short

- **The current app is a different design.** It needs an account, keeps bodies and clothes on a server, and builds each 3D item with Python on a computer. The PRD wants all of that on the phone, with prepared 3D files.
- **Little of the app's code carries over:** the buttons and text styles, the unit conversion, and the approach to testing. The Phase 0 body and clothing tools are useful for preparing the first 3D files.
- **The biggest missing piece is sizing.** Nothing today compares two sizes. Clothes are shaped to sit a set distance from the body, so every size would look the same.
- **Proposed order:** get the new 3D viewer running on your iPhone with made-up models first, because that is the least proven part. Make the real clothes after that.

## 1. Conflicts

**Keep** means it stays as it is. **Change** means it is rebuilt or edited. **Remove** means it leaves the app. Old code stays available in Git (see [step 1](#step-1-save-the-old-version-and-prepare-the-mac)).

### The seven you named

| # | PRD | plan.md and the code today | Decision | Files |
|---|---|---|---|---|
| 1 | **On the phone.** No cloud avatar and no AI service in the prototype. No automatic 2D-to-3D service in v1 (§3, §5) | Python jobs on Modal build the body and every item. The app sends jobs and checks on them every 2 seconds | **Remove** from the app. **Keep** the Python shape tools for preparing 3D files on the Mac | Remove: `src/lib/jobs.ts`, `src/lib/models.ts`, `workers/*`, `supabase/functions/{jobs,job-callback,job-sweep}`, `supabase/functions/_shared/{dispatch,signature}.ts`<br>Keep: `experiments/phase0/{body,shirt,pants,outfit}.py` |
| 2 | **No account required** (§1, §5) | Every screen except sign-in needs a session, and the app shows "Not connected yet" without a Supabase address | **Remove** | Remove: `src/app/{email,code,account}.tsx`, `src/lib/{sign-in,supabase}.ts`, `src/lib/session.tsx`, `supabase/templates/code.html`<br>Change: `src/app/_layout.tsx`, `src/app/welcome.tsx`, `app.json` |
| 3 | **Local storage:** SQLite and private files on the phone (§3) | Measurements, bodies, items, outfits and photos are in Supabase tables and three storage buckets | **Remove** Supabase. **Change** to local storage at the Private beta gate. The prototype saves nothing | Remove: `src/lib/saved.ts`, `supabase/migrations/*`, `.env.example`<br>Change: `src/app/index.tsx`, `src/app/measurements.tsx`, `src/lib/products.ts`<br>Keep: the `expo-sqlite` package |
| 4 | **Swift and RealityKit** in a local Expo module, USDZ files, development build (§3) | `three`, React Three Fiber and `expo-gl`, GLB files, Expo Go | **Change:** new viewer. Keep the old one behind `EXPO_PUBLIC_VIEWER=three` until the new one works on an iPhone, then **remove** it | New: `modules/miru-viewer/`, `src/lib/fixture.ts`, `assets/fixtures/`<br>Remove later: `src/components/model-viewer.tsx`, `src/lib/{layers,inside,stand}.ts` and their tests, `experiments/phase0/Viewer.tsx`<br>Change: `metro.config.js`, `package.json`, `app.json` |
| 5 | **Compare two sizes** of one item, with the camera, body and other item unchanged (Core flow 4, FR-04) | plan.md lists comparison as out of v1 and plans only a chest-based suggestion. Neither is built. The database has unused `size_chart` and `suggested_size` columns. `src/lib/suggest.ts` guesses body measurements, not clothing sizes | **Change:** build new | New: `src/fit/` (rules and tests), two size files for one item |
| 6 | **Evidence labels** for sizing and for the 3D model, including "Based on retailer size chart.", "Style preview only · Not enough data to compare sizes." and **Garment model** / **Approximate garment** / **Photo reference only** | None. Guessed backs and standard shoe shapes appear without a label. Only suggested body sizes are marked | **Change:** build new | New: labels in `src/fit/` and on the outfit screen<br>Replaced: `src/components/outfit-builder.tsx` |
| 7 | **Delete avatar and body data** as one action that leaves saved product links alone (FR-01, §5) | The only choice is deleting the whole account, which removes everything | **Change:** build at the Private beta gate, when there is saved data | Remove: `supabase/functions/delete-account`<br>Replaced: `src/app/account.tsx` |

### Others I found

| # | PRD | plan.md and the code today | Decision | Files |
|---|---|---|---|---|
| 8 | **Two slots:** shirt and pants. No full closet (Out of scope) | Four slots with jackets and shoes, open/closed, tucking, and a list of saved outfits | **Remove** jackets, shoes and the outfit list. **Change** to two slots and one remembered outfit. The prototype has one fixed way of wearing the shirt | `src/components/{outfit-builder,shoe-photo}.tsx`, `src/app/add.tsx`, `experiments/phase0/{jacket,jacket_photo,shoe,shoe_photo,shoe_shapes,shoe_tool}.py` |
| 9 | Measurements are **chest, waist, hips and inseam**, plus height for scale. Ask only for what the chart needs | Weight is required and inseam is missing | **Change:** add inseam, drop weight | `src/lib/units.ts`, `src/app/measurements.tsx`, `experiments/phase0/body.py` |
| 10 | Record **where each value came from**, its units and when it was edited | One date for the whole set, and no record of which sizes we suggested | **Change** at the Private beta gate | `src/app/measurements.tsx`, `src/lib/units.ts` |
| 11 | Photos give estimates, and tape measurements correct them | Typical sizes are filled in from height and weight. The PRD doesn't mention this | **Your choice, later.** If it stays, label the sizes as estimates and don't use them for sizing until confirmed | `src/lib/suggest.ts` and its test |
| 12 | First launch offers **Create my avatar** and **Try a sample** | Continue with Email or Apple | **Change** at the Private beta gate. The photo, logo and headline can stay, but the buttons need a new Figma design | `src/app/welcome.tsx`, `design-notes.md` |
| 13 | **Front, Side and Back** buttons with VoiceOver names, and Reduce Motion | Drag, pinch and a VoiceOver turn action. No buttons and no Reduce Motion | **Change:** part of the new viewer | `modules/miru-viewer/` |
| 14 | Confirm the **exact size and color**, keep the retailer link, and never swap silently | Color can be chosen, but sizes and stock are never read. The link is saved but not shown | **Change** at the Private beta gate | `src/app/add.tsx`, `src/lib/products.ts`, `supabase/functions/_shared/products.ts` |
| 15 | Importer is a **separate Fastify service** for one approved retailer | A Supabase function that needs sign-in and reads Shopify's sample stores only | **Change** at the Private beta gate. Its strict store list and link checks are worth copying | `supabase/functions/product`, `supabase/functions/_shared/{products,kinds}.ts` |
| 16 | Clothing photos are for **styling only** | A photo is uploaded and turned into a 3D item | **Remove** the upload. Photo references come at the Private beta gate | `src/app/add.tsx`, `src/lib/products.ts` |
| 17 | Monitoring uses **totals only**, with no body data | Cleaned error reports go to Supabase | **Remove** the sending. **Keep** the cleaning code | Remove: `src/lib/errors.ts`, its import in `index.js`<br>Keep: `src/lib/clean-error.ts` and its test |
| 18 | **iPhone only**, iOS 26 proposed | Android and web settings are still there. No bundle ID or minimum iOS version | **Change** | `app.json`, `package.json` |
| 19 | Photo likeness is **Later**. No face photo is required | plan.md makes it Phase 4 and part of "v1 is done" | **Remove** from v1. No code exists | `plan.md` only |
| 20 | Capture stays **on the phone**, using Apple Vision, after the 3D test | plan.md uploads front, side, back and face photos to SAM 3D Body | **Remove** the cloud version. No code exists | `plan.md` only |
| 21 | No notifications, processing limits or monthly budget are needed for local work | Push notifications (not built), daily and monthly limits, and a $50 budget | **Remove** | `supabase/migrations/*`, `plan.md` |
| 22 | Release gates are **Prototype, Private beta, App Store v1** | Phases 0 to 5, ending with 5 testers | **Change:** use the PRD's gates | `plan.md`, `SETUP.md` |

### What stays

- **App framework:** Expo SDK 58, React Native, TypeScript and Expo Router, as the PRD asks.
- **Look:** `src/theme.ts`, the fonts, and `src/components/{button,choice,field,screen,text}.tsx`.
- **Logic:** `src/lib/units.ts` with its tests, once inseam is added and weight is dropped.
- **Checks:** type, lint and test checks in `.github/workflows/checks.yml`. They run on Linux, so they can't build the Swift viewer. That gets checked on this Mac.
- **Supabase project and local 3D files:** nothing is deleted. I would not push the five waiting database updates.

## 2. Build plan for the Prototype gate

**Goal:** one screen on your iPhone with one avatar, one shirt, one pair of pants, and two sizes of one of them. No network and no account.

**Not included:** photo capture, entering measurements, links, saving, the new welcome screen and photorealism.

Each step ends with something you can check. I stop after steps 3, 5 and 8 for you to look.

### Step 1: Save the old version and prepare the Mac

- Mark today's `main` with a Git tag, `cloud-version`, so the old app can always be reopened. Work on a new `prototype` branch, and leave `main` alone until the gate passes.
- **You:** update Xcode from 26.1. Expo SDK 58 needs [26.4 or later](https://docs.expo.dev/versions/latest/). Then sign in to Xcode with your Apple ID, because this Mac has no signing certificate. A paid membership [isn't needed](https://docs.expo.dev/develop/development-builds/introduction/) for this.
- **With your OK:** install CocoaPods, which the iPhone build needs, and Blender. Neither is on this Mac. I'll give the exact version, source and size first.

**Done when:** Xcode is updated and signed in, and the old version is tagged.

### Step 2: One offline screen on your iPhone

- Take the sign-in, Supabase and jobs code out of the app on the `prototype` branch. The `three` viewer stays behind `EXPO_PUBLIC_VIEWER=three` until step 3 is done. Leave the `supabase/` and `workers/` folders until the gate passes.
- Add `expo-dev-client`, a bundle ID and iOS 26 as the minimum.
- Create the Swift module with an empty RealityKit view that reports ready, loaded and error to the app.

**Done when:** the screen opens on your iPhone, not in Expo Go, and the app contains no network code of its own.

### Step 3: Prove the viewer with made-up models

- Load a made-up body, shirt and pants as separate USDZ files, plus a second shirt file that is clearly bigger.
- Drag to turn, pinch to zoom, and Front, Side and Back buttons. RealityKit handles the camera and drawing, and React Native only sends commands.
- Swap the shirt without rebuilding the scene.
- Once you're happy with it on your iPhone, remove the old `three` viewer and its packages.

**Done when:** on your iPhone, swapping from a side view keeps the camera, body and pants exactly where they were, and turning looks smooth. **You look before I continue.**

### Step 4: Choose and measure the real outfit

This can happen during steps 2 and 3.

- **You:** pick a plain shirt in two neighboring sizes and one pair of pants, all of which can be tried on. Plain means no logo or print, which avoids most rights questions.
- **You:** lay each piece flat, measure it with my checklist, and take a few photos of the front and back. No person in them.
- I record each number with its source, unit and exact measuring points, plus the product link and the retailer's own size chart.

**Done when:** both sizes have measured numbers for the same points, and the right to use every photo and file is written down.

### Step 5: Make the 3D files

- **Avatar:** one neutral avatar in a relaxed standing pose, built with the Phase 0 body tools. A second one uses the wearer's measurements for the real try-on.
- **Clothes:** the shirt in two sizes and one pair of pants, shaped in Blender to the measured widths and lengths. The Phase 0 meshes are only a starting point, because they follow the body instead of a size.
- Check front, side and back for skin or cloth poking through, in every combination.
- Label the clothes **Approximate garment** unless a shape is checked closely enough against the real piece.

**Done when:** each 3D size measures within 1 cm of the real piece at the measured points, nothing pokes through from the front, side or back, and Apple's USDZ checker passes. **You look before I continue.**

### Step 6: Sizing rules and labels

- Write the rules in plain TypeScript, separate from the 3D: compare matching points only, show the difference by area, and say "not listed" when a number is missing.
- Results are **Suggested size**, **Between sizes** or **Insufficient data**, each with its reason and source. No confidence percentages.
- Clothing measurements alone show how much room there is, not which size is right. A suggested size therefore needs the retailer's size chart. A closer or roomier preference only breaks a tie.
- Test inches and centimeters, halves, ranges, waist × inseam, flat widths, body charts against clothing measurements, ties, missing points and preferences.

**Done when:** every test has a known answer and passes, including the PRD's 33-inch waist example.

### Step 7: Put the screen together

- The 3D view, the two items with their links and labels, the size switch, and the comparison beside it.
- The comparison is complete as text, so nothing depends on using the 3D view. Add VoiceOver names, larger text and Reduce Motion.
- Show a loading state, and a clear message with Try again if a 3D file fails.

**Done when:** everything in the PRD's Prototype paragraph works on one screen.

### Step 8: Test on your iPhone

Use a release build. A development build gets its code from the Mac, so it can't prove the app works offline.

| Check | Target |
|---|---|
| Opens in airplane mode | Works fully |
| Time until the scene is usable | 3 seconds or less |
| Turning | 30 frames per second or more |
| Switching size | 1 second or less |
| 50 size switches in a row | Memory stays steady and the phone doesn't overheat |
| VoiceOver and largest text | Every result can be reached and read |

The three speed targets come from the PRD. The rest are my way of testing what it asks for.

**Done when:** all six pass, or you've seen the ones that don't.

### Step 9: Real try-on, then your decision

- Save the app's result and expected differences **before** anyone tries the clothes on.
- The wearer tries both sizes. Record chest or waist, seat and length, and which size they would keep.

**Go only if** the PRD's three conditions hold: the wearer finds the size difference useful, the 3D view is believable from the back, and every sizing claim points to its source. One wearer shows whether the idea works, not how accurate it is.

## 3. After the gate

1. **Clean up:** with your OK, remove `supabase/`, `workers/`, and the jacket, shoe and link experiments. Then merge to `main`, and rewrite `SETUP.md` and `design-notes.md`. The hosted Supabase project is a separate question.
2. **Private beta:** new welcome screen, measurements with sources, local storage, the delete action, guided photos, then one approved retailer.
3. **App Store v1:** the PRD's store checklist.

I would write a detailed plan for each one when you get there.

## 4. Decisions for you

Approving this plan accepts the suggested answers, unless you say otherwise.

| Question | Suggested answer |
|---|---|
| Which item gets two sizes? | **The shirt.** It is easier to measure and model than pants |
| Whose clothes? | **Your own**, or ones you can buy and return. Shopify's sample products can't be tried on |
| Can clothing measurements alone lead to a suggested size? | **No.** Show the difference by area, and suggest a size only from the retailer's size chart. This is my reading of the PRD, which allows either |
| Who is the wearer? | **You**, if you're comfortable with that. Any adult who agrees also works |
| Where do the wearer's body file and measurements go? | **Only on this Mac and the test iPhone.** The GitHub repository is public, so Git ignores them and it holds only the neutral avatar |
| What happens to the old code? | **Tag it, then remove it on a branch**, as in steps 1 and 2 |
| Minimum iOS? | **26**, as the PRD proposes. Your paired iPhone 15 Pro has 26.4.2 |
| Bundle ID? | **A temporary one** for testing. You choose the permanent one before TestFlight |

## 5. Risks

| Risk | How the plan handles it |
|---|---|
| **The two sizes look almost the same.** Neighboring sizes often differ by only a few centimeters | Show the numbers beside the model, and never exaggerate the shape |
| **3D cloth isn't real fabric.** It shows measured size, not drape or stretch | The **Approximate garment** label, and no comfort claims |
| **Making clothes to exact sizes by hand is new here** | Step 5 has its own check before the screen is built |
| **The iPhone 15 Pro is a fast phone,** so passing on it says little about older ones | Test an older iPhone before the Private beta |
| **Rights to 3D files.** The repository's MIT license could appear to cover them | Record each file's source, and state which files the license leaves out |
| **A free Apple ID** limits how long test builds keep working | Reinstall when needed. TestFlight later needs the paid membership |

## 6. What I checked

- **Code:** the app's screens and libraries, the server functions, the database updates and the 3D pipeline, against the PRD and `plan.md`.
- **3D files:** two made-up Phase 0 models converted to USDZ with tools already on this Mac, and both passed Apple's checker. This was a throwaway test outside the project. On 2026-12-30 a throwaway simulator app also opened converted files in RealityKit and swapped a shirt. Nothing has been opened on a phone.
- **RealityKit:** the installed iPhone tools include what the viewer needs, for iOS 18 and later.
- **Building:** Xcode 26.1 can't build the app, because Expo's ready-made code was compiled with a newer Swift (6.3.1, against 6.2.1 here). The viewer's Expo-facing code was only checked against a stand-in with Expo's published signatures.
- **Not checked:** anything on a real iPhone, whether Xcode's update brings other changes, and retailer rights.
