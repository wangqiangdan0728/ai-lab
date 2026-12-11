import { NextResponse } from 'next/server';

export async function GET() {
  const res = await fetch('https://api.siliconflow.cn/v1/embeddings', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.SILICONFLOW_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'BAAI/bge-m3',
      input: '我在郑州，35 岁，白天写 Vue2，晚上学 RAG',
    }),
    signal: AbortSignal.timeout(15000),
  });

  const data = await res.json();
  if (!res.ok) {
    // 认成功不认失败：把原始错误整包吐出来
    return NextResponse.json({ status: res.status, data });
  }

  const v: number[] = data.data[0].embedding;
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));

  return NextResponse.json({
    dim: v.length,
    head: v.slice(0, 5),
    norm: Number(norm.toFixed(4)),
    usage: data.usage,
  });
}
