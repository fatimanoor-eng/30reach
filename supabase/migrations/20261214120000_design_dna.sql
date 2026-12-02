-- Design DNA (2 Dec 2026): a richer design profile per brand, written by Groq (free) from the homepage
-- screenshot, the brand's colours and fonts, and the page's CSS: type scale and hierarchy, spacing rhythm,
-- radii, composition patterns, do / don't, image style recipe. Shape: supabase/functions/_shared/
-- design-dna-logic.ts (DesignDna). Written only by scan-site (service role, mode "dna"); the team reads it.
--
-- Nothing else changes: the brands table's grants and RLS ("team: read brands") already cover a new column.

alter table public.brands
  add column if not exists design_dna jsonb
    check (design_dna is null or jsonb_typeof(design_dna) = 'object');

comment on column public.brands.design_dna is
  'Design DNA (Groq, free): type scale, spacing, radii, composition, do / dont, image style. Null = not written yet.';
