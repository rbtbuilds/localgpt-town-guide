-- LocalGPT Phase 1: pgvector schema for RAG retrieval.
-- Adds rag_chunks (text + metadata) and rag_embeddings (vector(1024)) tables,
-- plus the match_chunks RPC used by the Linear RAG path and gc_orphaned_chunks
-- used by the build-rag-index ingestion job.

create extension if not exists vector;

create table public.rag_chunks (
  id           uuid primary key default gen_random_uuid(),
  source_type  text not null check (source_type in ('guide','merchant','event')),
  source_id    text not null,
  source_url   text,
  content      text not null,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index rag_chunks_source_id_uidx on public.rag_chunks (source_id);
create index rag_chunks_metadata_gin on public.rag_chunks using gin (metadata);
create index rag_chunks_source on public.rag_chunks (source_type, source_id);

create table public.rag_embeddings (
  chunk_id   uuid primary key references public.rag_chunks(id) on delete cascade,
  embedding  vector(1024)
);

create index rag_emb_hnsw on public.rag_embeddings
  using hnsw (embedding vector_cosine_ops) with (m = 16, ef_construction = 64);

-- match_chunks RPC -- Linear RAG retrieval entry point.
-- Returns chunks whose cosine similarity to query_embedding meets the threshold,
-- ordered by distance (closest first), capped at match_count.
create or replace function public.match_chunks(
  query_embedding vector(1024),
  match_threshold float default 0.7,
  match_count int default 8
) returns table (
  chunk_id    uuid,
  source_type text,
  source_id   text,
  source_url  text,
  content     text,
  metadata    jsonb,
  similarity  float
) language sql stable as $$
  select c.id, c.source_type, c.source_id, c.source_url, c.content, c.metadata,
         1 - (e.embedding <=> query_embedding) as similarity
  from public.rag_embeddings e
  join public.rag_chunks c on c.id = e.chunk_id
  where 1 - (e.embedding <=> query_embedding) >= match_threshold
  order by e.embedding <=> query_embedding
  limit match_count;
$$;

-- gc_orphaned_chunks RPC -- called by ingestion at end of a full rebuild.
-- Deletes rag_chunks whose source_id is not in the provided valid_ids array
-- (rag_embeddings rows cascade away via the chunk_id FK).
create or replace function public.gc_orphaned_chunks(valid_ids text[])
returns integer language plpgsql as $$
declare
  deleted int;
begin
  delete from public.rag_chunks where source_id <> all (valid_ids);
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

-- RLS: rag_chunks and rag_embeddings are read by the Edge runtime via the
-- anon/service role on the server, not exposed to client SDKs. Default-deny
-- by enabling RLS without any policies (service role bypasses RLS).
alter table public.rag_chunks enable row level security;
alter table public.rag_embeddings enable row level security;
