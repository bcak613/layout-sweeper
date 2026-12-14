export function renderSkillMarkdown() {
  return `---
name: anti-slop-ui
description: Enforces anti-slop UI structure, archetype contracts, static lint checks, and multi-viewport DOM layout verification before shipping frontend changes.
---

# Anti-Slop UI Workflow

Follow this 3-step loop before and after editing any web UI route or component.

## Step 1: Lock the Archetype Contract Before Coding

Run the archetype resolver for the route or user job:

\`\`\`bash
npx github:bcak613/layout-sweeper resolve --route /your/route
# or explicitly by purpose:
npx github:bcak613/layout-sweeper resolve --purpose periodic-report --data-source etl_datamart
\`\`\`

Record and obey:
- **Template (\`P01\`–\`P08\`, \`EX\`)**: required section order and banned padding/wrapper additions.
- **CTA & Click Budget**: never exceed 1 primary CTA + 2 secondary buttons in headers; zero solid CTAs on read-only financial/ETL reports.
- **Active Micro-Rules (\`MR-*\`) & Overlay Ladder (\`OV-*\`)**: no stacked modals/drawers, no manual Refresh buttons on ETL reports, no per-row Save on bulk sheets.
- **Copy Discipline (\`U1\`–\`U16\`)**: delete editorial eyebrows, reflex subtitles, instructional botsplaining, decorative badges, and UI emojis.

## Step 2: Run Static Slop Scan

After implementing the UI, run the zero-dependency static scanner on touched files:

\`\`\`bash
npx github:bcak613/layout-sweeper scan src/
\`\`\`

Fix all findings (\`motion-transition-all\`, \`text-cut-hazard\`, \`typography-leading-none\`, \`viewport-stale-calc\`, \`rainbow-border-cluster\`, \`copy-botsplaining\`, \`copy-ui-emoji\`).

## Step 3: Sweep Rendered DOM Across 6 Viewports × 2 Font Scales

Verify the running app with real/seeded data across \`[390, 768, 1024, 1280, 1440, 1920]\` at \`100%\` and \`115%\` root font scale:

\`\`\`bash
npx github:bcak613/layout-sweeper sweep http://localhost:3000 --routes /your/route
\`\`\`

Ship only when both static scan and DOM sweep report **0 errors**.
`;
}

export function renderAgentsSnippet() {
  return `## Anti-Slop UI Gate (layout-sweeper)

Before editing or building any UI screen:
1. Run \`npx github:bcak613/layout-sweeper resolve --route <route>\` (or \`--purpose <slug>\`) and follow the returned Template, CTA Budget, IA Budgets, and Active Micro-Rules.
2. Never add card-in-card nesting, >=3-color rainbow border-left KPI strips, stacked tab tiers (>2), silent text clipping, or filler botsplaining copy.
3. After editing, run:
   - \`npx github:bcak613/layout-sweeper scan <touched-paths>\` (must return 0 errors)
   - \`npx github:bcak613/layout-sweeper sweep <dev-url> --routes <routes>\` across 6 widths (390..1920px) and 2 font scales (100%, 115%) with seeded data (never verify on an empty shell).
`;
}
