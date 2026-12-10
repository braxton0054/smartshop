# UI Design Rules — SmartShop Design System

> Source: user-supplied 100-rule UI guide + Mobile-Friendly Layout guide (saved Dec 10, 2026).
> Project conventions: Operate-mode admin, vanilla CSS tokens in `public/style.css`, WhatsApp-green primary.

## Section 1: General Layout & Spacing (1-15)
1. Strict 8-point grid for margins/padding/sizing (8, 16, 24, 32).
2. Never center-align text blocks over 3 lines; left-align.
3. Generous whitespace to group related items, separate unrelated ones.
4. Clear visual hierarchy: most important element largest/most contrasting.
5. Primary actions above the fold.
6. Max 3 distinct content column widths per screen.
7. Align to a baseline grid for subconscious order.
8. Touch targets (buttons, icons) minimum 44x44px.
9. Line length 45-75 characters.
10. F/Z-pattern layout for heavy text/forms.
11. Gestalt proximity: group related items close together.
12. Avoid full-width text forms on desktop; cap form width ~600px.
13. Progressive disclosure (accordions) for complex info.
14. Consistent section margins (e.g., 48px breaks).
15. Thumb zones on mobile: primary nav at bottom.

## Section 2: Typography & Readability (16-30)
16. Max 2 font families per project.
17. Clean modern sans-serif (Inter, Poppins, Manrope, Roboto, SF Pro).
18. No decorative/script/novelty fonts for UI copy.
19. Minimum 16px body text on mobile (prevents iOS zoom).
20. Line-height 1.4-1.6 body; 1.1-1.3 headlines.
21. Limit weights: Regular 400, Medium 500, Bold 700.
22. Letter-spacing: tighten large headlines, open small uppercase.
23. Contrast ratio at least 4.5:1 for normal text (WCAG AA).
24. Left-align long paragraphs; center only short headlines/single lines.
25. Avoid all-caps for long strings; only small labels/tags.
26. Use color and weight, not just size, for hierarchy.
27. Paragraph spacing distinct (≈ line height) between blocks.
28. Truncate overflow with ellipsis rather than breaking layouts.
29. Avoid orphan words at paragraph ends in heroes.
30. Dark mode: off-white text (e.g., #E0E0E0), not pure white.

## Section 3: Color Theory & Contrast (31-45)
31. 60-30-10 rule: 60% neutral, 30% secondary, 10% accent.
32. Muted, softer tones in dark mode (no neon saturation).
33. Purposeful color: red errors, green success, yellow warnings.
34. Never color alone — add icons/text labels.
35. Avoid pure black backgrounds; use dark greys (#121212).
36. Subtle gradients for depth in headers/cards.
37. Slight brand tint in neutral greys to unify.
38. Buttons high contrast against background.
39. Primary accent only for the most important interactive elements.
40. Avoid pure white large backgrounds; use off-white (#F8F9FA).
41. Disabled states distinguishable but clearly inactive.
42. Blur/translucency (glassmorphism) sparingly for depth.
43. Palette limit: 1 Primary, 1 Secondary, 4 Neutrals, Semantic colors.
44. Hover states shift color slightly (≈ darken 10%).
45. Test UI in greyscale; hierarchy must survive without color.

## Section 4: Components & UI Elements (46-65)
46. Buttons: Default, Hover, Active, Focus, Disabled, Loading states.
47. Forms: vertical alignment (label above input).
48. Never placeholders as labels (they disappear on typing).
49. 2-3 options: radio buttons, not dropdowns.
50. Search: type + scroll through long lists.
51. Loading: skeleton loaders over spinners.
52. Progressive loading (text first, then images).
53. Modals: clear Close (X) button + escape/Cancel route.
54. Modals: dim background 40-60% black overlay.
55. Toggles: On clearly distinct from Off (color + shift).
56. Checkboxes = multiple selection; radios = single.
57. Breadcrumbs for deep hierarchies.
58. Tooltips only for supplementary info, never critical instructions.
59. Highlight active tab/page in navigation.
60. Designed empty states for no-data screens.
61. Empty states include a clear CTA.
62. Toasts at bottom/top, auto-dismiss 3-5s.
63. Icons share one stroke width/style.
64. Pair icons with text labels.
65. Table headers visually distinct (bold, sticky on scroll).

## Section 5: Card Design (66-75)
66. Grouping: only related info per card.
67. Containment: subtle 1px border or soft shadow.
68. Consistent corner radius across cards (12px or 16px).
69. Internal padding generous (min 16-24px).
70. Hierarchy in cards: title largest/boldest, subtitle smaller, data prominent.
71. Clickable cards: whole-card hover (lift/shadow).
72. Interactive data cards: mini charts/graphs for numbers in context.
73. Uniform image aspect ratios in cards (e.g., 16:9 or 1:1).
74. Scannability: bold key numbers.
75. Card overload: max one primary CTA per card.

## Section 6: UX & Cognitive Load (76-90)
76. Fitts's Law: important buttons large/easy targets.
77. Hick's Law: fewer choices, faster decisions.
78. Miller's Law: chunk info into 5-7 item groups.
79. Jakob's Law: match familiar patterns users already know.
80. Immediate visual feedback on every interaction.
81. Disable Submit until required fields filled (or validate per step).
82. Error text immediately below the field, red, with icon.
83. Errors explain how to fix, not just that it failed.
84. Support browser autofill (properly named inputs).
85. Clear button microcopy ("Create Account" not "Submit").
86. Active-voice, concise instructions.
87. Undo/back exit points everywhere.
88. Subtle depth (shadows/gradients) only to clarify clickability.
89. Consistency: same-looking buttons act the same app-wide.
90. All interactive elements keyboard-focusable (Tab).

## Section 7: Advanced Styling (91-100)
91. Layered shadows (stacked) for premium depth.
92. Soft, large, low-opacity shadows (rgba(0,0,0,0.05)).
93. Subtle borders (#E5E7EB) over heavy shadows.
94. Glassmorphism: backdrop blur 10px on overlays, sparingly.
95. Dark-mode depth: cards lighter than background for elevation.
96. Full-bleed images with gradient overlays for readability (marketing surfaces).
97. Consistent illustration style across empty states/onboarding.
98. Motion 200-500ms, ease-in-out family.
99. Animate entrances (fade/slide) for spatial context.
100. Polish: 1px misalignment reads as cheap — align everything.

---

# Mobile-Friendly Layout Rules

## Thumb Zone & Touch (1-10)
1. Primary actions/bottom nav in bottom third (thumb zone).
2. Min targets 44x44px (Apple) / 48dp (Android).
3. ≥8px spacing between tap targets.
4. Bottom navigation (3-5 destinations) over hamburger where feasible.
5. No critical actions in top corners on large phones.
6. Intuitive swipe gestures where they help (with button alternatives).
7. FAB only for the single primary action, bottom-right.
8. No hover-dependent critical info on mobile; use tap/active states.
9. Clear Back affordance for hierarchical screens.
10. Pull-to-refresh on lists.

## Mobile Typography (11-20)
11. ≥16px body inputs/text (no iOS auto-zoom).
12. 30-40 chars per line on mobile.
13. Line-height 1.4-1.6.
14. Short scannable chunks over long paragraphs.
15. Inline links padded/distinct enough to tap.
16. Ellipsis truncation; full text on detail view.
17. Headers scale down on mobile (~32-40px max).
18. Left-align; never justify on narrow screens.
19. High contrast for outdoor use (WCAG AA min).
20. Correct keyboard types (email/tel/number/search).

## Mobile Layout & Grid (21-30)
21. Single-column mobile layout; no horizontal scrolling for reading.
22. 8-point grid spacing.
23. Consistent 16/24px side margins.
24. Desktop card grids collapse to stacked cards.
25. Horizontal carousels only for secondary content.
26. Thin sticky headers.
27. Full-screen overlays / bottom sheets over small centered modals.
28. Safe-area insets (notch/home indicator) via env().
29. Accordions for heavy text (FAQs).
30. Forms stacked vertically, one input per row.

## Mobile Components (31-40)
31. Bottom sheets for contextual actions.
32. Segmented controls for simple switching.
33. Full-screen takeover for focused tasks (login/checkout).
34. Shorter forms on mobile — essential fields only.
35. Large checkboxes/radios (24px+, 44px tap area).
36. Bottom-anchored primary CTA in long flows.
37. Mobile-shaped skeleton loaders.
38. Toasts just above bottom nav, brief.
39. Respect native iOS/Android patterns.
40. Responsive images (srcset/sizes) sized for mobile.

## Mobile UX Best Practices (41-50)
41. Reduce cognitive load: "See more"/More menu for secondary features.
42. OS autofill support (passwords, addresses).
43. Password visibility toggle (eye icon).
44. Persistent access to the key destination (cart/tab bar).
45. Input masking/formatting as user types (phone, card).
46. Minimize typing (camera/scan where relevant).
47. Inline validation as fields lose focus, not only at submit.
48. Clear offline state/banner.
49. Buttons show loading state + disable on tap (no double-taps).
50. Active states, not hover, for touch feedback.

## Mobile Cards (51-60)
51. Full-width cards minus safe side margins.
52. Desktop horizontal cards become vertical on mobile.
53. Truncate card descriptions; details on the next screen.
54. Whole card tappable, not just the title.
55. Swipe actions on cards (with visible alternatives).
56. Consistent stacked card heights / masonry rhythm.
57. Reduce shadows on mobile; 1px borders or very soft shadows.
58. Primary CTA at card bottom.
59. Uniform image aspect ratio in vertical feeds.
60. ≤3 info pieces per mobile card (image, title, price).

## How SmartShop applies these (Operate admin, desktop-first shell + mobile adaptation)
- Tokens in `public/style.css` (8pt spacing scale, layered shadows, vehicle-green primary, off-white surfaces, dark `#E0E0E0`-family text).
- 44px targets, bottom-sheet modals + bottom tab bar on ≤800px (More opens the drawer), safe-area padding, 16px inputs.
- Skeleton loading with error+Retry states, labeled source tags in chats (never color alone), sticky table headers, modal X + Escape + focus management, hash deep-linking per view.
- Deferred by product shape: breadcrumbs (single-level admin), swipe actions (button alternatives exist), pull-to-refresh (polling refresh), FAB (primary actions live in page bars/bottom nav), srcset (product thumbs are fixed-size Contabo objects).

## Appendix: Holographic HUD theme (added Dec 10, from online FUI/HUD references)
Tokens: void `#020617`, panel `rgba(6,20,36,.85)`, cyan `#00e5ff`/`#22d3ee`, text `#d9f6ff`, muted `#84a9c4`, amber `#ffb300` (caution only), red `#ff3d5e` (critical only), green `#00e676` (confirmed).
Rules: sharp corners (2-4px); L-shaped corner brackets on every panel/dialog; thin luminous borders over fills; mono uppercase tracked labels, mono tabular numbers; scanline overlay + slow sweep (decorative, <0.15 opacity, off under reduced-motion); glow = priority (brighter = more important); real text full-opacity ≥4.5:1 — dim strokes are decoration only; status never color-alone (tags carry text labels); no fake telemetry — every readout maps to real data.
