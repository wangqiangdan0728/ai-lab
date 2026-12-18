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

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get('q');
  const mode = req.nextUrl.searchParams.get('mode') ?? 'vector';
  if (!q) return NextResponse.json({ error: '缺少 ?q=' }, { status: 400 });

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
