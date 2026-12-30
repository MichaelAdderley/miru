**Status:** Expanded PRD for review · **Platform:** iPhone · **Working name:** Miru

**Product promise:** Paste links to a shirt and pants, see them together on a 3D model of your own body, then compare nearby sizes before you buy. Use the same avatar to try pieces you already own.

**Core question:** “Do these pieces look good together on me, and which size should I try first?” A realistic-looking render is not evidence that a garment will fit. The app makes clear which details come from the retailer, which are estimated, and which are unknown.

## Who it’s for and what v1 covers

Start with shoppers who already have two products in mind. The first version supports one saved avatar, one shirt and one pair of pants at a time, and comparison of two sizes of the same item. Start with a small set of supported retailers and simple garment cuts. Users can also add their own shirt or pants from photos for styling; unlabeled photos do not provide sizing data.

**Success:** After setup, a user can assemble an outfit from two supported links, rotate it to inspect the back, switch one item’s size without losing the other item, and explain why one size is suggested or why the app can’t recommend one.

## Core flow

1. **Create Me.** Guide the user through clothed front and back full-body photos, with framing and pose checks. Use height for scale. Ask for a side photo if needed for depth; let the user enter or correct tape measurements. Start with chest, waist, hips, and inseam, and ask for other measurements only if a garment needs them. Show a reusable, measurement-adjusted 3D avatar for confirmation. Label photo-derived measurements as estimates.
2. **Add a shirt and pants.** Paste each product URL or share it from Safari. Import and confirm the exact product, colorway, available size options if supplied, front/back images if supplied, and applicable size chart. Preserve the product link. The user can correct an imported variant before previewing it.
3. **Preview the outfit.** Drag to rotate 360°, pinch to zoom, and use Front, Side, or Back shortcuts. This is an interactive 3D model, not a generated turnaround video. If a garment’s back is missing, show an approximation with a visible label. Don’t invent logos, pockets, or back details and pass them off as real.
4. **Compare sizes.** Pick two sizes for one item at a time. Keep the avatar, camera angle, pose, colorway, and other garment fixed. Show the suggested size, what changes by measurement area, and why. Support an optional “closer” or “roomier” fit preference as a tie-breaker, not a replacement for the source data.

## Fit evidence and fallback behavior

**Garment measurements by size.** When comparable measurements are available for the exact item, compare them with the avatar’s confirmed measurements and show the difference by area. Examples: chest and sleeve for a shirt; waist, seat, and inseam for pants. Show that a measurement describes the garment, not the body. If the preview geometry is adjusted from those measurements, label the visual as an approximation. Don’t infer stretch, comfort, or drape from the numbers alone.

**Retailer body-size chart only.** Compare the user’s measurements with the brand’s stated ranges. Label the recommendation **“Based on retailer size chart.”** Call out measurements that land in different sizes or are between sizes. Don’t change the garment silhouette to imply a difference the source doesn’t establish. Keep the same 3D style preview while the size comparison changes beside it.

**Images only or conflicting data.** Show **“Style preview only · Not enough data to compare sizes.”** Offer product photos or a size-chart screenshot/manual entry when the link fails. Confirm whether a submitted chart describes a body or a garment, as well as units and variant. If those can’t be confirmed, leave sizing unavailable. Don’t silently substitute a generic brand chart for an item-specific chart.

**Example, not product data:** If a user’s waist is 33 inches and the retailer lists finished waist circumferences of 34 and 36 inches, show about 1 inch versus 3 inches of extra circumference at the comparable waist position. If the seat measurement is unavailable, show “Seat: not listed.” Don’t promise either size will feel right.

## What the first build needs to prove

Use one real test outfit with permission to use the product assets: one shirt, one pair of pants, and two adjacent sizes of one item. First verify that a measurement-adjusted avatar rotates smoothly with both pieces layered. Then verify the size comparison against retailer data and a real try-on before expanding retailer coverage. A size-aware 3D preview is a requirement for items with suitable measurements and garment assets, not a promise for every pasted URL.

Production-grade cloth simulation is a later decision. Specialist tools fit garments from patterns and use fabric properties to assess stretch. A retail photo and size chart do not establish those details. See CLO’s garment fitting workflow (https://support.clo3d.com/hc/en-us/articles/115013660447-How-do-you-fit-3D-Garments-in-CLO) and fabric-dependent strain maps (https://support.clo3d.com/hc/en-us/articles/56500755006617--Fit-Map-Strain-Map). Levi’s sizing guide (https://help.levi.com/hc/en-us/articles/360025097092-Levi-s-Product-Size-Guide) is an example of a chart that tells the shopper how to measure their body.

## Privacy and scope limits

Keep body photos, measurements, and the avatar private by default. Prefer on-device processing; if a service is needed, explain what will be uploaded, why, and how long it will be kept before asking for consent. Offer deletion of photos, measurements, and the saved avatar; no public sharing or model training on personal photos in v1. Keep retailer imports within permitted access and use; don’t bypass blocked pages.

**Out of scope for v1:** Universal retailer coverage, live AR or video, full closet management, social profiles, checkout, and promises about fit in motion or guaranteed sizing.

## Acceptance checks

- Create an avatar from guided capture and correct a measurement. Reopen the app and verify that the correction persists and affects sizing. Poor or incomplete captures request a retake or manual input.
- Import two supported links and verify the exact colors and sizes against the listings. Render both pieces together and rotate through front, side, and back without losing either item.
- Switch between two sizes with garment measurements. Verify that the numbers and any labeled 3D changes match the source, the body stays fixed, and the other garment does not change.
- Test a body-size chart, a missing chart, ambiguous units, and a missing back image. Each follows the right fallback without making up data or implying measured fit.
- Compare the two size recommendations with a real try-on. Record mismatches by area and what data was missing. Test that deleting the avatar removes it and its associated body data.

**Recommended approach:** React Native and Expo for the iPhone app, a Swift/RealityKit view for interactive 3D, on-device TypeScript sizing rules, and a separate TypeScript importer for permitted retailers.

## Implementation specification

### 1. Product boundaries and release gates

- **Prototype:** In one Expo development-build screen on a real iPhone, load one bundled avatar, shirt and pair of pants. Rotate to the back and swap between two pre-authored sizes of one garment without resetting the camera or changing the other item. Use fixture links and measurements rather than a live importer. Then compare the result to a real try-on. No photorealism, account, payment, or live retailer integration is needed.
- **Private beta:** Add guided photo capture and manual corrections, one permitted retailer adapter, camera-roll and size-chart fallbacks, an offline demo, and a small set of consented real-device fit checks. Validate import and 3D separately so a broken retailer page doesn’t mask a rendering issue.
- **App Store v1:** Ship one clearly named retailer or curated catalog and only categories we can support: for example, basic shirts and straight-leg pants. Users can also add their own pieces as style references. Require a useful experience with no account and document whether the measurements-only path works offline. Don’t advertise live sizing or broad retailer coverage without evidence.
- **Later:** More retailers, automatic garment creation, additional body profiles, cloud sync, photo likeness, movement and cloth simulation, other platforms, and monetization. None is a dependency for the first product test.

### 2. Functional requirements and screen states

#### FR-01 · Create and manage a body profile

Provide **Create my avatar** and **Try a sample** on first launch. Keep the sample labeled and do not imply it represents the user. For personal setup, guide front and back capture in the same neutral stance, level camera and consistent light; request a side view only when needed for depth. Reject cropped or multi-person frames and explain how to retake. Provide the full manual path when camera access is declined, capture fails, or the user prefers a tape measure.

Use height to scale a template and editable measurements to adjust supported dimensions. Record how each value was obtained, its units, and when it was last edited. Show which fields are necessary for the current chart instead of requiring all measurements upfront. Make appearance controls cosmetic and keep them separate from fit calculations. Replacing the profile invalidates earlier fit results and recomputes them when reopened. Include a single **Delete avatar and body data** action with a confirmation and a clear success state.

#### FR-02 · Import and confirm two items

Paste an HTTPS product link from either slot. Offer direct paste before building a Safari Share extension. Show resolving, imported, needs confirmation, unsupported link, timeout, and unavailable product as distinct states. Preserve the other slot when an import fails. Never substitute a different product or color silently. Allow changing a linked size or color and clearly identify which variant is displayed. When a product has more than one option, let the user select or confirm it before sizing. If the store supplies availability, show when it was checked and distinguish a sold-out size from one with missing data.

Cropping garment photos or adding a size-chart screenshot is a fallback, not a reason to claim automatic coverage. For photographed clothes without a matching 3D asset, allow an explicitly labeled generic style representation where sensible or keep the item as a photo reference until an asset exists. Keep the original link for the user to open at the retailer. No purchases in the app.

#### FR-03 · Assemble and inspect the outfit

The outfit screen contains a body viewer, two item slots and a size comparison entry point. Rotate continuously, zoom, and jump to front, side or back. Provide buttons with VoiceOver labels as alternatives to gestures. Keep scale, camera, pose and lighting stable while switching sizes. Garments should not visibly intersect each other or the avatar in the supported reference views; if a combination breaks, fall back to the style reference and say why. Show placeholders while loading, a retry action on failure, and a static reference when a 3D asset is unavailable.

Label the level of visual fidelity: **Garment model** for a verified asset, **Approximate garment** for a template, or **Photo reference only** when no defensible 3D representation exists. An approximate back stays labeled even when the front is well documented. Save the latest outfit locally and restore it after relaunch.

#### FR-04 · Compare sizes and explain the result

Compare one piece at a time. The comparison shows exact size labels as sold, including separate waist and inseam where present, measurement areas, data source, and fit preference when used. Suggested language: **Suggested size**, **Between sizes**, or **Insufficient data**. Each result states what made the difference: for example, “M matches your chest range; your waist falls in L.” Don’t force a single winner if the inputs conflict. Where data allows, let a closer-versus-roomier preference break a tie while keeping the reasoning visible.

Use a deterministic rules engine. Normalize units but preserve the source display. Compare only measurements with the same landmarks and dimensions. For example, double a flat width only when the retailer defines it as half of that garment circumference; never double a circumference or inseam. Compare against the brand’s stated body ranges if that’s the source. For finished garment dimensions, report measurable room or length differences, not wearability claims. Fabric composition alone is not a stretch measurement. No invented numerical confidence percentage. Don’t recolor the avatar or add a tightness heatmap unless validated against the data that would drive it.

### 3. Recommended stack

- **iPhone app: React Native + Expo + TypeScript.** React Native owns onboarding, navigation, photo selection, product links, outfit controls, and the size comparison. Run deterministic fit rules on the device in TypeScript, separately from rendering. Cancel stale imports when a user switches items. Use a compatible stable Expo SDK and React Native release. Proposed first-beta deployment target: iOS 26, subject to tester devices; this is separate from the SDK Apple requires for uploads (https://developer.apple.com/support/upcoming-requirements/). No Android release in v1; the iOS viewer does not carry over automatically.
- **3D viewer: Swift + RealityKit (https://developer.apple.com/documentation/realitykit/loading-entities-from-a-file) in a local Expo native view module (https://docs.expo.dev/modules/native-view-tutorial/).** Pass resolved avatar and garment asset references, selected size, and discrete camera commands from React Native. Return ready, loaded and error events. Keep frame-by-frame rendering, orbit gestures, lighting, and camera state on the native side. Load separate USDZ assets for avatar and garments; swap pre-authored size meshes without recreating the scene. RealityKit renders prepared geometry; it does not reconstruct garments or determine fit. Test native integration using an Expo development build (https://docs.expo.dev/develop/), not Expo Go. Rebuild when Swift or native configuration changes.
- **Asset authoring: Blender (https://docs.blender.org/manual/en/4.5/files/import_export/usd.html) and a small rights-cleared asset library.** Use one neutral avatar with controlled shape changes, consistent units and origins, a defined standing pose, and two garment slots. Author matching body/garment setups and check front, side, and back for intersections. Export USDZ, verify materials, shape changes and textures on the target iPhone. Keep a baked-mesh fallback if the morph/export pipeline does not preserve the result. Avoid an automatic 2D-to-3D service for v1.
- **Capture and chart reading: Expo image picking with an iOS-native Vision module where needed.** Use system photo selection or guided in-app capture; let users proceed with measurements only. Use Apple Vision pose landmarks (https://developer.apple.com/documentation/vision/identifying-3d-human-body-poses-in-images) to assess framing or pose and text recognition (https://developer.apple.com/documentation/vision/vnrecognizetextrequest) for chart screenshots. Add these after the 3D test; let users confirm OCR, and don’t treat pose landmarks as a calibrated body scan.
- **On-device data: Expo SQLite (https://docs.expo.dev/versions/latest/sdk/sqlite/) plus app-private files.** Store profiles, manual corrections, saved outfits and provenance locally. Keep raw capture transient unless the user saves it; exclude it from logs. Apply iOS file protection as appropriate and verify backup behavior before making any device-only claim. Keep demo assets and fit calculation usable offline.
- **Importer: TypeScript on a supported Node.js LTS with Fastify (https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/), managed container hosting and one retailer adapter.** Use one endpoint for validated product data, not a general-purpose web browser. Prefer permitted retailer feeds or authorized API access; otherwise read allowed Product/ProductGroup JSON-LD (https://developers.google.com/search/docs/appearance/structured-data/product-variants) plus the retailer’s designated chart page. Use a short-lived cache keyed by retailer, product/variant and market; add durable catalog storage only if needed. Store only licensed assets and cache only as permitted. No user database or AI service in the prototype.

### 4. Service contract and data model

- **Import request:** Product URL, market and locale, and the expected garment slot. No selfies, avatar or body measurements. Keep meaningful variant parameters while dropping unnecessary tracking parameters. Rate-limit requests and enforce an explicit approved-domain list for fetches and redirects. Reject non-HTTPS links, private network destinations and unsupported content. Bound request time and response size; don’t log full URLs or raw pages.
- **Product record:** Stable retailer ID, canonical URL, name, category, market, source timestamp, variants, garment assets or photos, and any warnings. Each variant stores a retailer ID, colorway, size label, availability if known, and the approved assets and chart applicable to it.
- **Chart record:** Origin URL or user screenshot, last checked date, product/variant/market scope, explicit body-versus-garment type, and measured area, landmark, unit, and interval or point value for every row. Store the original values and the normalized values. Missing or ambiguous values stay unknown; don’t auto-fill from another retailer or other style.
- **Local records:** BodyProfile, Measurement, Outfit, FitComparison and SavedAsset. A saved fit result records input versions and rules version so the app knows when to refresh it. Keep body records separate from the public product cache.
- **Fit calculation:** Run locally. For each area return the source value, the comparable user value, result category, and text explanation. Present the evidence quality separately for sizing and visuals; a strong chart can coexist with an approximate 3D model. Missing data doesn’t become “regular fit.”

### 5. Privacy, reliability and accessibility

- **Data minimization:** Don’t require a face photo, account, location, ads SDK, tracking SDK or cloud avatar. Show how photos and measurements are used before capture. Ask for camera permission at capture, not at launch. Treat photos, measurements and mesh files as personal data. Outside of the prototype, any proposal to send personal data to an external provider must include purpose, recipient, retention, deletion and explicit consent before upload, plus a manual path that avoids upload.
- **Deletion:** A deletion removes the saved profile, associated body assets, user-controlled local capture files and personalized fit results. Define what remains in system backups or Photos separately; don’t imply the app can delete original photos or backups it doesn’t control. Check that deleting a profile doesn’t remove a separately saved product link.
- **Performance targets, to validate:** On the slowest supported test iPhone, aim for a usable bundled 3D scene within three seconds of opening, rotation at 30 fps or better once loaded, and a preloaded size switch within one second. Give import feedback immediately, use a bounded timeout, and preserve the current outfit on failure. Profile memory and thermal behavior after repeated item and size switches.
- **Accessibility:** Dynamic Type in controls and fit results; VoiceOver names and logical order; large tap areas; text labels alongside colors; Reduce Motion respected. No essential result depends on interacting with 3D. Include textual differences and optional front/side/back reference views.
- **Monitoring:** Record aggregate import outcomes, latency and failures without raw URLs or body data. In beta, use voluntary task feedback and tester notes for purchase-confidence questions. No claim of fewer returns until measured against real outcomes.

### 6. Test plan and definition of done

1. **Unit tests:** Inches and centimeters, halves and ranges, waist × inseam labels, finished-versus-body chart handling, tied sizes, missing landmarks, variant changes, and correct fit preference tie-breakers. Use fixed fixtures with a known expected answer and regional chart variants.
2. **Import tests:** Supported product URL, deep link with variant, unavailable variant, unsupported retailer, timeout, missing photos, mismatched market and sizes found only in a screenshot. Check that the correct piece stays selected after a failed replacement and that source fields remain inspectable.
3. **Visual and device tests:** Rotate a real outfit on at least the oldest and newest intended iPhones. Compare two sizes with front, side and back held constant. Check full-body framing and geometry across more than one set of proportions. Test airplane mode, interrupted capture, denied permissions, relaunch and deletion.
4. **Real fit check:** First compare one outfit in two adjacent sizes on a consenting adult. Record the app’s recommendation and expected differences before the wearer tries on the pieces; compare chest or waist, seat and length, and ask which size they’d keep. Then repeat with a small set of adult testers and additional supported styles before broadening claims. A confident but unsupported result is a blocker, even if a recommendation happened to be right.
5. **Usability targets:** As a proposed first gate, at least four of five testers can import the supported outfit, find the back view, and compare two sizes without help. All five should be able to tell a style-only preview from a sizing result. A five-person check is a usability signal, not proof of sizing accuracy.

### 7. App Store checklist

- Choose the publisher and App Store seller name before enrollment. Apple enrollment (https://developer.apple.com/help/account/membership/program-enrollment/) distinguishes individuals from organizations. Review the legal-entity provision in Apple’s guidelines for apps requiring sensitive user information if the capture design calls for it.
- Confirm rights to use the retailer content, charts, textures and 3D assets, and maintain a record of their source and permitted use. Check App Review guideline 5.2 (https://developer.apple.com/app-store/review/guidelines/#intellectual-property) before adding stores.
- Prepare a support URL, privacy-policy URL, truthful screenshots and copy that disclose supported retailers and the difference between style previews and size guidance. Complete age-rating and App Store privacy disclosures (https://developer.apple.com/app-store/app-privacy-details/) from the final data inventory; inspect privacy manifests (https://developer.apple.com/documentation/bundleresources/privacy-manifest-files) and SDK dependencies. If accounts are added later, include in-app account deletion as required.
- Provide App Review with a seeded demo and clear instructions for the live flow, including approved sample links. Keep the live service available during review and make the demo usable without personal photos. Use local Xcode or EAS for development builds and an EAS store build and submission (https://docs.expo.dev/submit/testflight/) for TestFlight and App Store Connect. Test the signed store build on a real device. App Review and release are separate from uploading the build.
- Start the beta free, without paywalls or ads. Decide later whether charges are for digital app features or whether any retailer relationship is merely a link out; check Apple’s current payment rules before building either path.

## Decisions to make first

1. **Fit promise:** Approve evidence-labeled size guidance, not predicted fabric drape or guaranteed fit.
2. **First fixture and rights:** Choose one shirt, one pair of pants, two adjacent sizes, and one retailer with usable charts and permission to reuse the required material.
3. **Avatar fidelity:** Approve an on-device, measurement-adjusted avatar as the prototype baseline, then decide which capture improvements earn their place in v1.
4. **Publishing:** Choose the seller and initial launch market; confirm the minimum iPhone and iOS version after profiling.
5. **Go/no-go:** Move beyond the fixture only if the wearer finds the size difference useful, the 3D view remains believable from the back, and every sizing claim can point to its source. If the retailer cannot supply the needed data or assets, narrow support or ship a clearly labeled style preview plus chart comparison rather than fabricating fit.
