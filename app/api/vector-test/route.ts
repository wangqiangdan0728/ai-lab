import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// 1024 维：前一半 0.1、后一半 0
const v1 = Array.from({ length: 1024 }, (_, i) => (i < 512 ? 0.1 : 0));
// 反过来：前一半 0、后一半 0.1 —— 跟 v1 垂直
const v2 = Array.from({ length: 1024 }, (_, i) => (i < 512 ? 0 : 0.1));

// pgvector 认的文本格式就是 "[0.1,0.2,...]"
const toSql = (v: number[]) => `[${v.join(',')}]`;

export async function GET() {
  // ① 每次跑都清空重来，保证结果一样
  await prisma.$queryRaw`delete from "Chunk"`;

  // ② 写两条 —— ✓ 只能这么写，prisma.chunk.create 塞不进向量
  await prisma.$queryRaw`
    insert into "Chunk" (id, content, embedding)
    values ('c1', '前一半 0.1', ${toSql(v1)}::vector),
           ('c2', '后一半 0.1', ${toSql(v2)}::vector)
  `;

  // ③ 拿 v1 当探针，问「谁跟我最像」
  const rows = await prisma.$queryRaw<
    { id: string; content: string; distance: number }[]
  >`
    select id, content, (embedding <=> ${toSql(v1)}::vector) as distance
    from "Chunk"
    order by embedding <=> ${toSql(v1)}::vector
    limit 5
  `;

  return NextResponse.json({ rows });
}
