-- LocalGPT Phase 4: match_sponsored_merchants RPC.
--
-- Given a query embedding, finds sponsored (sponsor_tier IS NOT NULL) merchants
-- whose RAG chunks have a cosine similarity above min_similarity. Ranks first
-- by tier (platinum > gold > silver > bronze), then by similarity. The
-- application layer (apps/web/lib/sponsored.ts) calls this scorer AFTER the
-- answer is generated; the model itself never sees sponsor tier.
--
-- Divergence from plan: merchants.tags does not exist in this schema; tags
-- live on public.listings (one-to-one with merchants via merchant_id). We
-- left-join listings to surface l.tags. status = 'active' (not 'live') per
-- migration 0001's merchant_status enum.
--
-- Spec: docs/superpowers/specs/2026-05-28-localgpt-design.md sec.9.

create or replace function public.match_sponsored_merchants(
  query_embedding vector(1024),
  min_similarity float default 0.55,
  limit_count int default 8
) returns table (
  merchant_id  uuid,
  slug         text,
  name         text,
  category     text,
  tags         text[],
  sponsor_tier public.sponsor_tier_enum,
  similarity   float
) language sql stable as $$
  with merchant_chunks as (
    select c.metadata->>'merchant_id' as merchant_id,
           max(1 - (e.embedding <=> query_embedding)) as max_sim
    from public.rag_chunks c
    join public.rag_embeddings e on e.chunk_id = c.id
    where c.source_type = 'merchant'
    group by c.metadata->>'merchant_id'
  )
  select m.id as merchant_id,
         m.slug,
         m.name,
         m.category::text as category,
         coalesce(l.tags, '{}'::text[]) as tags,
         m.sponsor_tier,
         mc.max_sim as similarity
  from public.merchants m
  join merchant_chunks mc on mc.merchant_id = m.id::text
  left join public.listings l on l.merchant_id = m.id
  where m.sponsor_tier is not null
    and m.status = 'active'
    and mc.max_sim >= min_similarity
  order by
    case m.sponsor_tier
      when 'platinum' then 4
      when 'gold' then 3
      when 'silver' then 2
      when 'bronze' then 1
    end desc,
    mc.max_sim desc
  limit limit_count;
$$;
