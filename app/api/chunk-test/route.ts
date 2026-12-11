import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET() {
  // ① 不带向量，正常插入
  const created = await prisma.chunk.create({
    data: { content: 'W11 第一条 chunk：先证明能存' },
  });

  // ② 带向量 —— 故意开着，看 TypeScript 怎么拦你（看完注释掉）
  //   const withVector = await prisma.chunk.create({
  //     data: {
  //       content: '带上向量',
  //       embedding: [0.1, 0.2, 0.3],
  //     },
  //   });

  //   return NextResponse.json({ created, withVector });
  return NextResponse.json({ created });
}
