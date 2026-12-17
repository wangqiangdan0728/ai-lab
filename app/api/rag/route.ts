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

type Row = { id: string; distance: number; content: string };

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get('q');
  if (!q) return NextResponse.json({ error: '缺少 ?q=' }, { status: 400 });

  const rawT = Number(req.nextUrl.searchParams.get('t') ?? 0.5);
  const t = Number.isNaN(rawT) ? 0.5 : rawT;

  // ① 一个问题的三种说法
  const { text: rewrites } = await generateText({
    model: deepSeek('deepseek-flash'),
    prompt: `把下面这个用户问题改写成 3 种不同的说法，用于检索一个中文技术文档。
尽量用文档里可能出现的书面词，不要写成问句，不要解释。
只输出 3 行，每行一句。

用户问题：${q}`,
  });

  const variants = [
    q,
    ...rewrites
      .split('\n')
      .map((s) => s.replace(/^\s*[-*\d.、)）]+/, '').trim())
      .filter(Boolean),
  ]
    .filter((s, i, arr) => arr.indexOf(s) === i)
    .slice(0, 4);

  // ② 每个说法各搜一次，按 id 去重、保留最小距离
  const best = new Map<string, Row>();

  for (const v of variants) {
    const vec = await embedOne(v);
    const found = await prisma.$queryRaw<Row[]>`
      select id, (embedding <=> ${toSql(vec)}::vector) as distance, content
      from "Chunk"
      where embedding is not null
      order by embedding <=> ${toSql(vec)}::vector
      limit 3
    `;
    for (const r of found) {
      const d = Number(r.distance);
      const old = best.get(r.id);
      if (!old || d < Number(old.distance)) {
        best.set(r.id, { ...r, distance: d });
      }
    }
  }

  // ③ 排序 → 过阈值 → 取前 3
  const rows = [...best.values()]
    .filter((r) => Number(r.distance) <= t)
    .sort((a, b) => Number(a.distance) - Number(b.distance))
    .slice(0, 3);

  // ★ 一条都没有：不调模型
  if (rows.length === 0) {
    return NextResponse.json({
      answer: '库里没有相关资料。',
      hits: [],
      usedModel: false,
      variants,
    });
  }

  // ④ 拼材料
  const material = rows
    .map(
      (r, i) =>
        `[${i + 1}] (${r.id}，距离 ${Number(r.distance).toFixed(3)})\n${r.content}`,
    )
    .join('\n\n---\n\n');

  // ⑤ 生成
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
      distance: Number(Number(r.distance).toFixed(3)),
    })),
    usedModel: true,
    variants,
  });
}
