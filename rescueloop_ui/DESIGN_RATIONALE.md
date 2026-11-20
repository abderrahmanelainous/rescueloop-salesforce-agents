# RescueLoop AI design rationale

## Direction

The Recovery Workbench is an incident record for Nexora Assurance. A narrow graphite rail holds the product and workspace navigation. The investigation stays on a porcelain canvas, with white working surfaces and a single blue action color. The opening view pairs the recovery path with an evidence ledger. The verified result anchors the page, with the original simulated trigger and Salesforce evidence visible beside it.

## Design references

- Compact navigation and a dedicated toolbar keep incident context and search in predictable places. [Linear’s design refresh](https://linear.app/now/behind-the-latest-design-refresh)
- The outcome leads, followed by supporting facts and an action that opens the underlying record. [Stripe](https://stripe.com/)
- The lifecycle orders the key decisions into a single narrative. [incident.io’s incident timeline](https://incident.io/changelog/tell-the-full-story-with-your-incident-timeline)
- The evidence inspector places facts, hypotheses, and source excerpts within reach of the incident. [Sentry’s issue details](https://sentry.io/changelog/new-issue-details-ui-now-available/)
- Neutral surfaces, a compact type scale, and monospace for evidence give the record a consistent hierarchy. [Vercel Geist](https://vercel.com/geist)
- Compact rows and filters make the audit ledger easier to scan. [IBM Carbon’s data table guidance](https://carbondesignsystem.com/components/data-table/usage/)
- Visible focus, predictable keyboard order, and native dialogs support keyboard navigation. [Microsoft Fluent 2 accessibility guidance](https://fluent2.microsoft.design/accessibility)
- The relationship inspector exposes familiar Salesforce object names and field identifiers. [Lightning Design System](https://www.lightningdesignsystem.com/) · [Salesforce CampaignMember reference](https://developer.salesforce.com/docs/platform/object-reference/references/standard-objects/object-campaignmember.html)

## Design system

Geist carries navigation and body text. Geist Mono carries case identifiers, filenames, timestamps, and API values. Working text runs at 13–15 px, section headings at 17–19 px, and incident titles at 30–34 px. Common spacing increments are 4, 8, 12, 16, 24 and 32 px. Borders are 1 px. Controls and panels use 7–10 px radii.

Porcelain and graphite establish surface hierarchy. Slate supports secondary text. Blue marks selection and action, green marks verified outcomes, amber marks reported or pending evidence, and red marks a rejected decision. State badges include text. CSS custom properties in `src/styles.css` define the reusable values.

Each lifecycle row opens its corresponding work surface. Evidence opens in a focused dialog that returns focus to its trigger. Agent reports and audit JSON use expandable sections. The same navigation collapses into a drawer on small screens. Demo controls support both pointer and keyboard, with reduced-motion preferences respected.

The layout centers on one case, a clear recovery path, and a short set of source-backed facts. The workbench uses rows, a relationship diagram, and evidence disclosures to explain the incident. Its geometry, typography, and small set of state colors carry the visual identity.
