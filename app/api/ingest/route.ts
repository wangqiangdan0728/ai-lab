import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { Prisma } from '@/lib/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { splitDoc } from '@/lib/chunk-doc';

const toSql = (v: number[]) => `[${v.join(',')}]`;

async function embedBatch(texts: string[]) {
  const res = await fetch('https://api.siliconflow.cn/v1/embeddings', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.SILICONFLOW_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model: 'BAAI/bge-m3', input: texts }),
    signal: AbortSignal.timeout(60000),
  });
  const data = await res.json();
  if (!res.ok)
    throw new Error(`embedding ${res.status}: ${JSON.stringify(data)}`);

  // ★ 用 index 回填，不靠数组顺序
  const vecs: number[][] = [];
  for (const d of data.data) vecs[d.index] = d.embedding;
  return { vecs, usage: data.usage };
}

export async function GET() {
  const file = path.join(process.cwd(), 'docs/阶段二-算账.md');
  const chunks = splitDoc(fs.readFileSync(file, 'utf8'));

  const { vecs, usage } = await embedBatch(chunks);

  await prisma.$queryRaw`truncate "Chunk"`;

  const rows = chunks.map(
    (c, i) => Prisma.sql`(${`chunk-${i}`}, ${c}, ${toSql(vecs[i])}::vector)`,
  );
  await prisma.$queryRaw`
    insert into "Chunk" (id, content, embedding) values ${Prisma.join(rows)}
  `;

  const [row] = await prisma.$queryRaw<{ n: bigint }[]>`
    select count(*) filter (where embedding is not null) as n from "Chunk"
  `;

  return NextResponse.json({
    inserted: chunks.length,
    withVector: Number(row.n),
    tokens: usage.total_tokens,
  });
}
