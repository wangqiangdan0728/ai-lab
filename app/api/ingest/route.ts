import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { Prisma } from '@/lib/generated/prisma/client';
import { prisma } from '@/lib/prisma';
import { splitDoc } from '@/lib/chunk-doc';

export async function GET() {
  // ① 读文件 → 切块
  const file = path.join(process.cwd(), 'docs/阶段二-算账.md');
  const chunks = splitDoc(fs.readFileSync(file, 'utf8'));

  // ② 清空：先保证幂等（生产里不能这么干，会用 on conflict）
  await prisma.$queryRaw`truncate "Chunk"`;

  // ③ 一条 SQL 写 14 行
  const rows = chunks.map((c, i) => Prisma.sql`(${`chunk-${i}`}, ${c})`);
  await prisma.$queryRaw`
    insert into "Chunk" (id, content) values ${Prisma.join(rows)}
  `;

  // ④ 数一下 —— count(*) 回来是 bigint，直接塞 JSON 会炸
  const [row] = await prisma.$queryRaw<{ n: bigint }[]>`
    select count(*) as n from "Chunk"
  `;

  return NextResponse.json({ inserted: chunks.length, inDb: Number(row.n) });
}
