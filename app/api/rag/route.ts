import { NextRequest, NextResponse } from 'next/server';
import { generateText } from 'ai';
import { deepSeek } from '@ai-sdk/deepseek';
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
  if (!res.ok) throw new Error(`embedding ${res.status}`);
  return data.data[0].embedding;
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get('q');
  if (!q) return NextResponse.json({ error: '缺少 ?q=' }, { status: 400 });

  // ① 检索
  const v = await embedOne(q);
  const rows = await prisma.$queryRaw<
    { id: string; distance: number; content: string }[]
  >`
    select id, (embedding <=> ${toSql(v)}::vector) as distance, content
    from "Chunk"
    where embedding is not null
    order by embedding <=> ${toSql(v)}::vector
    limit 3
  `;

  // ② 拼材料
  const material = rows
    .map(
      (r, i) =>
        `[${i + 1}] (${r.id}，距离 ${Number(r.distance).toFixed(3)})\n${r.content}`,
    )
    .join('\n\n---\n\n');

  // ③ 生成
  const { text } = await generateText({
    model: deepSeek('deepseek-flash'),
    system: `你要只依据下面的材料回答问题。
材料里没有的信息，直接回答"材料里没有提到"，绝对不要猜，也不要用你自己的知识补充。
回答时用 [1]、[2] 这样的编号标明依据的是哪一条。

材料：
${material}`,
    prompt: q,
  });

  return NextResponse.json({
    answer: text,
    hits: rows.map((r) => ({
      id: r.id,
      distance: Number(r.distance.toFixed(3)),
    })),
  });
}
