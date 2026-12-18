import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

const toSql = (v: number[]) => `[${v.join(',')}]`;

async function embedOne(text: string): Promise<number[]> {
  const res = await fetch('https://api.siliconflow.cn/v1/embeddings', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.SILICONFLOW_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model: 'BAAI/bge-m3', input: text }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json();
  if (!res.ok)
    throw new Error(`embedding ${res.status}: ${JSON.stringify(data)}`);
  return data.data[0].embedding;
}

// ===== 混合检索：RRF 按【排名】融合两路 =====
const RRF_K = 60; // 经验值：越小，第一名越吃香；越大，各名次越接近
const N = 10; // 每路取的候选数（比最终 3 个多，留给融合）
const KW_STRONG = 0.9; // 关键词"铁证"门槛 ← 先跑一次看实际分数，再回来改

/** 向量通道：出候选（带距离） */
async function vectorCandidates(q: string, n: number) {
  const v = await embedOne(q);
  return prisma.$queryRaw<{ id: string; distance: number }[]>`
    select id, (embedding <=> ${toSql(v)}::vector) as distance
    from "Chunk"
    where embedding is not null
    order by embedding <=> ${toSql(v)}::vector
    limit ${n}
  `;
}

/** 关键词通道：出候选（带相似度），和 mode=keyword 用的同一套算法 */
async function keywordCandidates(q: string, n: number) {
  return prisma.$queryRaw<{ id: string; score: number }[]>`
    select id, word_similarity(${q}, content) as score
    from "Chunk"
    order by word_similarity(${q}, content) desc
    limit ${n}
  `;
}

/**
 * 融合：1) 两路按排名算 RRF 分  2) 再过"够不够格"
 * 注意：融合只解决"排哪"，不解决"答不答"，所以阈值必须单独留一道。
 */
async function hybridSearch(q: string, t: number, limit: number) {
  const [vec, kw] = await Promise.all([
    vectorCandidates(q, N),
    keywordCandidates(q, N),
  ]);

  const rrf = new Map<string, number>();
  const add = (id: string, rank: number) =>
    rrf.set(id, (rrf.get(id) ?? 0) + 1 / (RRF_K + rank + 1));
  vec.forEach((r, i) => add(r.id, i));
  kw.forEach((r, i) => add(r.id, i));

  const distOf = new Map(vec.map((r) => [r.id, r.distance]));
  const scoreOf = new Map(kw.map((r) => [r.id, r.score]));

  return [...rrf.entries()]
    .sort((a, b) => b[1] - a[1]) // RRF 分高 = 两路都认
    .map(([id, s]) => ({
      id,
      rrf: Number(s.toFixed(4)),
      distance: distOf.get(id) ?? null,
      keywordScore: Number((scoreOf.get(id) ?? 0).toFixed(3)),
    }))
    .filter(
      (r) =>
        (r.distance !== null && r.distance <= t) || // ① 向量见过且够近
        r.keywordScore >= KW_STRONG, // ② 或关键词铁证 → 免检
    )
    .slice(0, limit);
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get('q');
  const mode = req.nextUrl.searchParams.get('mode') ?? 'vector';
  if (!q) return NextResponse.json({ error: '缺少 ?q=' }, { status: 400 });

  // ===== 融合模式：两路都查，按排名合并 =====
  if (mode === 'hybrid') {
    const t = Number(req.nextUrl.searchParams.get('t') ?? 0.5);
    const rows = await hybridSearch(q, t, 3);
    return NextResponse.json({ mode, t, kwStrong: KW_STRONG, rows });
  }

  // ===== 关键词通道：不调 embedding，纯字面 =====
  if (mode === 'keyword') {
    const rows = await prisma.$queryRaw<
      { id: string; head: string; score: number }[]
    >`
      select id,
             left(content, 80) as head,
             word_similarity(${q}, content) as score
      from "Chunk"
      order by word_similarity(${q}, content) desc
      limit 5
    `;
    return NextResponse.json({ mode, rows });
  }

  const v = await embedOne(q);

  const rows = await prisma.$queryRaw<
    { id: string; distance: number; sim: number; head: string }[]
  >`
    select id,
           (embedding <=> ${toSql(v)}::vector) as distance,
           (1 - (embedding <=> ${toSql(v)}::vector)) as sim,
           left(content, 80) as head
    from "Chunk"
    where embedding is not null
    order by embedding <=> ${toSql(v)}::vector
    limit 3
  `;

  return NextResponse.json(rows);
}
