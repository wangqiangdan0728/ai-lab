import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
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

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get('doc');
  if (!raw) {
    return NextResponse.json({ error: '缺少 ?doc=' }, { status: 400 });
  }

  // ★ 只取文件名，防止 ?doc=../../etc/passwd 这种路径穿越
  const doc = path.basename(raw);
  const file = path.join(process.cwd(), 'docs', `${doc}.md`);
  if (!fs.existsSync(file)) {
    return NextResponse.json(
      { error: `找不到 docs/${doc}.md` },
      { status: 404 },
    );
  }

  const chunks = splitDoc(fs.readFileSync(file, 'utf8'));
  const { vecs, usage } = await embedBatch(chunks);

  // ★ id 带文档前缀，两篇文档不会撞
  const ids = chunks.map((_, i) => `${doc}-chunk-${i}`);

  // ★ 一次性：清掉老的无前缀 id（chunk-0 …）。跑过一次之后这行可以删。
  await prisma.$executeRaw`delete from "Chunk" where id like 'chunk-%'`;

  // ★ 只删这一篇的块：前缀 = 文档名 + '-chunk-'
  const deleted = await prisma.$executeRaw`
    delete from "Chunk" where id like ${doc + '-chunk-%'}
  `;

  const rows = chunks.map(
    (c, i) => Prisma.sql`(${ids[i]}, ${c}, ${toSql(vecs[i])}::vector)`,
  );
  await prisma.$queryRaw`
    insert into "Chunk" (id, content, embedding) values ${Prisma.join(rows)}
  `;

  const [withVec] = await prisma.$queryRaw<{ n: bigint }[]>`
    select count(*) filter (where embedding is not null) as n from "Chunk"
  `;
  const [total] = await prisma.$queryRaw<{ n: bigint }[]>`
    select count(*) as n from "Chunk"
  `;

  return NextResponse.json({
    doc,
    deleted: Number(deleted),
    inserted: chunks.length,
    firstId: ids[0],
    lastId: ids[ids.length - 1],
    totalInDb: Number(total.n),
    withVectorInDb: Number(withVec.n),
    tokens: usage?.total_tokens,
  });
}
