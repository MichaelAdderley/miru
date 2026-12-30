# Miru: v1 implementation plan

> **Superseded on 2026-12-30.** [docs/PRD.md](docs/PRD.md) is now the source of truth for Miru. See [docs/MIGRATION.md](docs/MIGRATION.md) for what changes and what comes next. This page is kept as a record of the earlier plan, so don't build from it.

**Status:** Approved 2026-12-27. You approved starting Phase 1 on 2026-12-27, before Phase 0 was finished. Still open from Phase 0: body accuracy on a real person, iPhone speed, Modal cost, likeness, and store permission. Phase 1 is built and tested locally; [SETUP.md](SETUP.md) lists what is left. On 2026-12-28 you asked to skip sign-in setup and get the main flow working first, so parts of Phases 2 and 3 now work on the Mac: measurements (with suggested sizes from height and weight), the 3D body and viewer, sample links, photo upload, color choice, and saved items. [Outfits](#outfits-jacket-shirt-pants-and-shoes) steps 1 to 4 work on the Mac too: the outfit home screen, saved outfits, items that follow a changed body, pants with the shirt tucked in or out, jackets worn open or closed, and shoes built from the photo or from a standard shape. Not built: body photos and approval, notifications, size suggestion, and real store links. Test results are in [RESULTS.md](experiments/phase0/RESULTS.md).

**Goal:** you and about 5 adult testers can build a 3D avatar, add a T-shirt from a link or photo, and view it in 3D on iPhone.

The agreed spec, assumptions and risks are in the [appendix](#appendix-a-spec).

**Changes since the spec:**

- **Monthly limit:** 5 try-ons a day for 6 people could reach 900 a month, or about $160 at an example cost of $0.18 each. There is now also a limit of **25 per person per month**, or 150 in total (about $27).
- **Outfits (2026-12-28):** jackets, pants, shoes and layering are now part of version 1. See [Outfits](#outfits-jacket-shirt-pants-and-shoes).
- **Earlier likeness check:** a small face-and-hair test moves into Phase 0, because no tool with confirmed commercial terms has been found yet.

## Phase 0: Prove the 3D works

*No sign-in or app screens, only scripts and a bare 3D viewer.*

1. **Set up:** create the code repository and Modal account. Keep body photos out of the repository.
2. **Body:** turn your photos into a 3D body with SAM 3D Body, then adjust MHR to your measurements.
3. **Shirt:** make one T-shirt template that follows the body's shape. Cut the shirt out of its photo and apply its color and graphic.
4. **Test set:** use 10 shirts, including plain, small logo, large graphic, stripes, dark and light. Photos you take of your own shirts avoid store restrictions.
5. **Likeness:** compare 2–3 face-and-hair approaches, checking the license of the code, model and training data.
6. **Stores:** read the terms of about 6 stores and shortlist up to 3 that allow our use. Do not bypass blocks.
7. **Phone:** view the result on your iPhone and measure speed, file size and cost.

### Go/no-go

| Check | Pass | If it fails |
|---|---|---|
| Shirts | 8 of 10 have the right color and main graphic | Limit shirt types or try a garment-generation tool |
| Body | Shoulder and thigh, which you don't enter, are within 3 cm of tape measurements | Ask for more measurements |
| Phone | At least 30 frames per second, files under 10 MB | Simplify models or change the 3D viewer |
| Cost | $0.25 or less per try-on | Use a smaller GPU or lower limits |
| Stores | At least one permits our use | Launch with photo upload only |
| Likeness | One usable license, and you recognize yourself | Pay for a tool, or revisit the requirement |

**You decide whether to continue.** Phase 1 doesn't start without your yes.

## Phase 1: App foundation

1. Create the Expo SDK 58 app, plus separate development and production Supabase projects.
2. Add Apple and email-code sign-in, with a separate email provider.
3. Create the database tables, with access rules limiting users to their own records.
4. Add private storage with short-lived file links.
5. Build the job system:
   - The server checks limits and reserves the cost before starting a job.
   - Modal reports back through a signed request.
   - Failed jobs retry once, and a scheduled check catches stuck jobs.
6. Add account deletion, automatic code checks and private error reporting.

**Done when:** a test job survives closing the app, never charges twice, and one user cannot open another's data.

## Phase 2: Avatar

1. Build the consent, 18+ confirmation and measurement screens, with metric and imperial units.
2. Build guided front, side, back and face capture, with checks for blur, lighting and full-body framing.
3. Remove location data from photos before upload.
4. Connect the Phase 0 body pipeline and send a notification when it finishes.
5. Build the rotate-and-zoom viewer, with approve and retake options.
6. Delete photos on approval, and unfinished captures after 7 days.

**Done when:** you can go from sign-up to an approved avatar on your iPhone, and the photos are confirmed deleted.

## Phase 3: Try-on

1. Read product links from approved stores only, and block all other addresses.
2. Add photo upload for when a link fails.
3. Build the confirmation screen for shirt, color and size chart.
4. Connect the shirt pipeline and show the result on the avatar.
5. Suggest a size from your chest measurement, or none if there is no chart.
6. Save try-ons, and refit them if the avatar changes.
7. Add clear messages for blocked links, poor photos, failed jobs, no internet and reached limits.

**Done when:** all 10 test shirts complete the full flow, at least 8 pass, and saved try-ons reopen without new processing.

## Outfits: jacket, shirt, pants and shoes

*Approved 2026-12-28. This comes before Phase 4 (likeness) and Phase 5 (testers), and brings other garments and layering into version 1.*

**Experience:** the outfit is the home screen. Your 3D body stays in the middle, with slots for jacket, shirt, pants and shoes under it.

1. Tap a slot to see your saved items of that type, and tap one to wear it. Any slot can stay empty.
2. Add an item from a link or photo. The app works out its type, and you can correct it.
3. Open or close the jacket, and tuck the shirt in or out.
4. Save the outfit to come back to it.

**How it works:** every item is its own 3D layer, made once and combined on the phone, so swapping items costs nothing. When the body changes, an item is refitted the next time it is worn.

| Step | Result | Done when |
|---|---|---|
| 1. Layers and slots (built 2026-12-28) | The new home screen using T-shirts, saved outfits, and shirts that follow a changed body | A saved shirt can be worn, taken off, saved in an outfit, and worn on a changed body |
| 2. Pants (built 2026-12-28) | First real outfits, with tuck in or out | You approve the 3D test on sample products, then the full flow works |
| 3. Jackets (built 2026-12-28) | Layering, open or closed | Same, and the shirt never shows through |
| 4. Shoes (built 2026-12-28) | The complete outfit | Same, after comparing standard shoe shapes with a tool that builds 3D from a photo |

Steps 2 to 4 each start with a 3D test on sample products. **You see the results before the screens are built.**

**Assumptions:** shirts means T-shirts first, with button-ups and hoodies after jackets. Limits count items added, not outfits, so 25 a month probably needs to go up. Fit still shows the look, not how tight something is. Testers could start after step 2.

## Phase 4: Realistic likeness

1. Add the chosen face, skin and hair approach to the avatar pipeline.
2. Blend the head and body, including skin tone at the neck.
3. Retake your photos, since the originals will have been deleted.
4. Fall back to the simple avatar if likeness generation fails.

**Done when:** you approve your own likeness, and body measurements remain accurate.

## Phase 5: Tester release

1. Test privacy rules, deletion, the spending cap, slow networks and denied permissions.
2. Check text size, contrast and VoiceOver on the main screens.
3. Write a plain-language privacy notice.
4. Release through TestFlight to about 5 adults with varied body types, skin tones and hair.
5. Collect ratings for shirt recognition and likeness, then fix the biggest problems.

**v1 is done when:** 8 of 10 shirts pass, most testers recognize themselves, and all privacy and spending tests pass.

## Budget

| Item | Monthly plan |
|---|---|
| Supabase | $0 during development, $25 during testing |
| Modal | $45 of usage at most, about $15 after the $30 credit |
| Email and other | Up to $10 |
| **Maximum** | **$50** |

New jobs stop at the Modal limit, while saved try-ons keep working. Apple's membership, about $99 a year, is separate.

## What is needed from you

- **Phase 0:** a Modal account, your photos and tape measurements, 10 shirts and your iPhone model.
- **Phase 1:** Apple Developer membership, Supabase and Expo accounts, and a domain for sign-in emails.
- **Phase 5:** about 5 adult testers.

You create the accounts and enter any passwords, keys or payment details yourself.

## Not in this plan

Android, garments other than those in [Outfits](#outfits-jacket-shirt-pants-and-shoes), sharing, comparison, image export, billing and a public App Store release. Before any public launch, get legal advice on body and face data and on using store images.

---

## Appendix A: Spec

**Product:** an iPhone app that shows how a T-shirt from a product link would look on a rotatable 3D version of you. It also suggests a size, but does not claim to simulate exact fit.

**Users:** you and about 5 adult testers. It may become a business, so core tools must allow commercial use.

### Scope

| In v1 | Out of v1 |
|---|---|
| Apple and email-code sign-in | Android release, billing |
| 3D avatar from photos and measurements | Garments other than jackets, shirts, pants and shoes |
| Face, skin and hair, added as a second stage | Fabric physics, comparing how sizes drape |
| T-shirts from 1–3 tested stores, plus photo upload | Safari sharing, comparison, image export |
| Saved try-ons, push notifications | Social features, animation |

### Core flows

1. **First use:** sign in, consent, enter measurements, take front, side, back and face photos, avatar builds, approve or retake, photos are deleted.
2. **Try-on:** paste a link, confirm the shirt, color and size chart, 3D shirt builds in the background, notification, rotate and zoom. This is the "aha" moment.
3. **Link fails:** upload a product photo and continue.
4. **Return visit:** open saved try-ons instantly.
5. **Leave:** delete the account and all its data.

### Data model

| Entity | Key contents |
|---|---|
| **Profile** | User, units, consent date |
| **Measurements** | Height, weight, chest, waist, hips (source of truth for body size) |
| **Capture** | Temporary private photos, deletion date |
| **Avatar** | 3D file, version, status; one active per user |
| **Garment** | Source link or upload, store, color, images, size chart |
| **Try-on** | Avatar version, garment, 3D file, suggested size |
| **Job** | Type, status, attempts, cost, error |

Each user can access only their own records. A unique key per job prevents duplicate charges.

### Architecture

Versions and licenses were checked on 2026-12-27.

- **App:** Expo SDK 58 with React Native 0.88.2 and React 19.3.0, matching Expo's template. Do not use React Native 0.89.1 with it.
- **3D display:** `three` with `@react-three/fiber` 9.8.2 and `expo-gl`. Declared version requirements are compatible; phone performance is untested.
- **Backend:** Supabase for sign-in, database, private storage and job tracking. Secrets and spending checks stay on the server.
- **3D processing:** Python jobs on Modal, billed per second.
- **Body:** [SAM 3D Body](https://github.com/facebookresearch/sam-3d-body) (SAM License, royalty-free with use restrictions) estimates shape, then [MHR](https://github.com/facebookresearch/MHR) (Apache 2.0) is adjusted to the measurements. [SMPL-X](https://smpl-x.is.tue.mpg.de/modellicense.html) is ruled out because its standard license is non-commercial.
- **Shirt:** fit a T-shirt template to the body, then apply the color and graphic from the product photos.

### Integrations

Apple sign-in, Expo push notifications, Supabase, Modal, an email provider, and the chosen stores. [Supabase's built-in email](https://supabase.com/docs/guides/auth/auth-smtp) only sends to pre-authorized addresses, currently 2 per hour, so testers need a separate provider.

## Appendix B: Assumptions

1. v1 is private and single-user, with no sharing.
2. Users are 18+, and the app is in English with metric and imperial units.
3. The avatar holds one fixed pose.
4. The shirt's back is plain if no back photo exists.
5. Size suggestions compare the chest measurement with the store's chart. With no chart, no suggestion is shown.
6. Unfinished captures are deleted after 7 days.
7. The avatar, including the face, is kept until it is replaced or the account is deleted.
8. Failed jobs retry once, then show a clear error.
9. The limits are 5 new try-ons per person per day and 25 per person per month.
10. Modal is the GPU provider.
11. New generations need internet.
12. There are separate development and production setups, and error logs contain no photos or measurements.
13. The $50 cap excludes Apple's developer membership, which TestFlight requires.

## Appendix C: Open risks

| Risk | Why it matters | How to handle it |
|---|---|---|
| **3D shirt quality** | Logos may warp, and hidden areas must be guessed | Test 10 shirts before building the app |
| **Realistic likeness** | No face-and-hair tool with confirmed commercial terms has been found | Separate experiment and license check |
| **Store access** | [Nike's terms](https://agreementservice.svs.nike.com/rest/agreement/termsOfUse/en/US/default/redirect/true) prohibit scraping and using its content with AI tools, so Nike is excluded. Uploading a Nike photo may not avoid this, and other stores may have similar terms | Check terms first; prefer approved feeds or permission |
| **Body accuracy** | Photos and five measurements may miss the real shape | Compare the avatar with tape measurements |
| **Sensitive data** | Body and face data may trigger biometric privacy laws | Consent, deletion, and legal advice before a public launch |
| **Photo deletion vs. staged likeness** | Early users must retake photos when likeness arrives | Invite testers after the likeness stage |
| **Cost** | Processing time is unknown | Measure it in Phase 0 |
| **Phone performance** | Detailed 3D may be slow | Test on a real iPhone early |
