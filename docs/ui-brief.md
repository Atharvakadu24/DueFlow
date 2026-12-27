# Dueflow UI & Landing Page Brief

## Color Palette (Dark Landing & Demo)

- **Background:** `#070B14`
- **Surface:** `#0E1524`
- **Primary Text:** `#E8EEF7`
- **Muted Text:** `#8B98AE`
- **Teal Accent:** `#2DD4BF`

## Landing Page Sections

1. **Hero**
   - Headline: "See your cash gap before it happens."
   - Primary actions: Try the live demo (`/demo`) and Sign in (`/login`).
   - Animated forecast paths narrowing into a clear prediction range, computed from real `@dueflow/engine` calculations.
2. **Interactive Proof**
   - Slider: "Biggest customer pays X days late."
   - Recalculates and redraws the forecast and shortfall risk using the actual engine.
3. **Problem**
   - Animated timeline comparing invoice due date with likely payment date.
4. **How It Works**
   - Import → Forecast → Chase.
5. **Product Tour**
   - Real screenshots of Runway, Chase Queue, and human-reviewed message drafts (synthetic data only).
6. **Under the Hood**
   - Monte Carlo simulation, weighted Kaplan–Meier survival curves, PostgreSQL row-level security (RLS), and deterministic testing.
7. **Honesty & Footer**
   - Synthetic demo data disclosure, forecast limitations, GitHub link, sign-in, and demo navigation.
   - Never include fabricated customer logos, testimonials, accuracy percentages, or unverified performance claims.

## Public Synthetic Demo (`/demo`)

- No login required; zero database writes.
- Deterministic seeded synthetic ledger (`@dueflow/synth`).
- Runs `@dueflow/engine` inside a Web Worker with static SSR fallback if JavaScript or animation is unavailable.
- Interactive assumptions, forecast ranges (P10/P50/P90), shortfall risk, and chase recommendations.

## Motion, Accessibility & Quality Targets

- Pause hero animation outside viewport; respect `prefers-reduced-motion`; no 3D libraries or particle backgrounds.
- Keyboard navigation, clear focus states, 390px mobile responsiveness, long customer names, large INR values, and dark/light theme readability.
- Mobile Lighthouse targets: Accessibility 95+, Performance 90+.
