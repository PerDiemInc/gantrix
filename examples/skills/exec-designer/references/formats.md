# Format-Specific Design Specifications

- **Mobile app (`design/mockups/<screen>.html`)**: 390x844 iPhone frame (360x800 Android if requested), top 59px & bottom 34px safe areas, <=5 tab items, 44x44pt / 48x48dp touch targets with 8px spacing, primary action within bottom thumb reach, include empty/loading/error states.
- **Website (`design/mockups/<page>.html`)**: Mobile-first at 375px, 768px, 1024px, 1440px with zero horizontal overflow; clear hero headline + single primary CTA above the fold + real nav and footer.
- **Dashboard (`design/mockups/<view>.html`)**: Lead with 3–5 KPI tiles (value, delta, period). Line for trends, bar for comparisons (zero baseline), tables for exact values; no 3D charts or >4-slice pies; visible data freshness.
- **Marketing (`design/marketing/<name>.html`)**: Exact dimensions — IG post 1080x1080/1350, story 1080x1920, LinkedIn/X 1200x628, A4/Letter flyer with `@page` + 3mm bleed (>=48pt headline), email 600px wide inline CSS.
- **Business card (`design/print/business-card.html`)**: `@page` 3.5x2in (US) or 85x55mm (EU), front & back pages, 3mm bleed, 3mm safe inset, name 10–12pt, details 7–9pt, nothing under 6pt. Note: Print -> Save as PDF, margins none.
- **Slide deck**: Use `google-slides` skill when attached, otherwise write `design/slides/outline.md` (1 idea per slide, title states takeaway, <=4 bullets, details in speaker notes).
