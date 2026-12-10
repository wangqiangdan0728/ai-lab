import { prisma } from '@/lib/prisma';

import {
  streamText,
  convertToModelMessages,
  createUIMessageStreamResponse,
  toUIMessageStream,
  type UIMessage,
  tool,
  stepCountIs,
} from 'ai';
import { deepSeek } from '@ai-sdk/deepseek';

import { z } from 'zod';

const weather = tool({
  description:
    '【演示用】返回写死的假数据，永远是晴 18℃。凡是真实的天气问题，不要用它，改用 webSearch。',
  inputSchema: z.object({
    city: z.string().describe('城市名，例如 郑州'),
  }),
  execute: async ({ city }) => {
    // 目前是假数据，先跑通链路。
    // 将来接真接口时，失败就 throw 一句「用户能听懂的话」——
    // 那句 message 会原样进模型的眼睛，它会照着你的话对用户说。
    return { city, weather: '晴', temperature: 18 };
  },
});
const countMyChats = tool({
  description: '统计用户一共创建过多少个对话（会话数量）',
  inputSchema: z.object({}),
  execute: async () => {
    const total = await prisma.conversation.count();
    console.log('[tool] 真的执行了：countMyChats', total);
    return { total };
  },
});

const webSearch = tool({
  description:
    '在互联网上搜索实时信息：新闻、天气、价格、最近发生的事。' +
    '问题涉及"今天/最近/现在"或你不确定的事实时，先搜再答，答案里要带上链接。',
  inputSchema: z.object({
    query: z.string().describe('搜索词，用自然语言，例如 郑州今天天气'),
  }),
  execute: async ({ query }) => {
    const started = Date.now();
    const res = await fetch('https://api.bocha.cn/v1/web-search', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.BOCHA_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, count: 5, summary: true }),
      // 卡住就快失败，别让用户干等（和 maxRetries 一个道理）
      signal: AbortSignal.timeout(10000),
    });

    const data = (await res.json()) as {
      code: number | string;
      message?: string;
      data?: {
        webPages?: {
          value?: {
            name: string;
            url: string;
            snippet?: string;
            summary?: string;
          }[];
        };
      };
    };

    // ★ 成功是 code:200（数字），失败是 code:"403"（字符串）+ message
    //   所以只认 === 200，别的全当失败。
    if (data.code !== 200) {
      console.log('[tool] 搜索失败', data.code, data.message);
      throw new Error('搜索服务暂时不可用');
    }

    const list = data.data?.webPages?.value ?? [];
    console.log(
      `[tool] 搜到 ${list.length} 条，用时 ${Date.now() - started}ms`,
    );

    // ★ 只回「标题 + 链接 + 摘要」。整坨 JSON 塞回去 = 白花 token + 全是噪声
    //   （siteIcon、isNavigational、isFamilyFriendly 模型根本不看）
    return list.map((p) => ({
      title: p.name,
      url: p.url,
      snippet: p.summary || p.snippet || '',
    }));
  },
});

export async function POST(req: Request) {
  const body = await req.json();
  const { messages, conversationId } = body;
  const lastUser = messages[messages.length - 1];
  const userText = lastUser.parts?.map((p: any) => p.text ?? '').join('') ?? '';

  // ★ 是不是这条会话的第一句话？—— 必须「先数、再写」，顺序反了就永远数是 1。
  const isFirstMessage =
    (await prisma.message.count({ where: { conversationId } })) === 0;

  await prisma.message.create({
    data: {
      conversationId,
      role: 'user',
      content: userText,
    },
  });

  // ★ 第一句话决定标题（前 20 字）。
  //   以前标题永远是「新对话」，侧边栏里十条全叫一个名字，等于没用。
  if (isFirstMessage && userText.trim()) {
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { title: userText.replace(/\s+/g, ' ').trim().slice(0, 20) },
    });
  }

  const result = streamText({
    model: deepSeek('deepseek-flash'),
    // ★ Day 48 定稿：system 管「哪片区域算答案」（位置 0），temperature 管「在区域里怎么挑」。
    //   以前这句是"回答尽量三句话以内" —— 答案空间在出题时就被砍掉了，温度调到多少都白搭。
    //   实测（day48-boundary）：同样 temp 1.2，带这句三次全是 3 句 / 138–163 字；
    //   去掉之后 14–24 句 / 1728–2406 字，输出 token 差 10 倍以上。
    system:
      '你是 wqd-ai 的中文助手。直接回答问题，不要客套开场，不要重复我的问题；' +
      '长度按需要来，能一句话说清就一句话，需要展开就分点讲清楚；' +
      '不确定的地方直接说不确定，不要编。',
    messages: await convertToModelMessages(messages),

    // ★ 1.2 的依据（W7 实验，不是拍脑袋）：
    //   名字重合度 0.51 < 0.67 < 1.80、名字种数 34 > 29 > 15，长尾词只在这一档浮出来；
    //   收敛任务 6 次（temp 0 / 1.2 各 3 次）没漏项、没编造，只差一个空格。
    temperature: 1.2,

    // 关掉思考模式（DeepSeek 默认是 enabled）
    // 好处：① 不再烧 reasoning token（按输出价算，很贵）
    //       ② 正文立刻开始吐，不用先干等一段"看不见的推理"
    //       ③ 才轮得到 temperature 说话（开着 thinking 时 temperature 无效）
    //          top_p 不用管：deepseek-flash 非思考模式恒 1.0，传了也被忽略（官方文档写明）
    providerOptions: {
      deepseek: { thinking: { type: 'disabled' } },
    },

    // ★ 关键：客户端断开 → 中止上游请求（省 token）
    abortSignal: req.signal,

    onFinish: async ({ text, usage }) => {
      await prisma.message.create({
        data: {
          conversationId,
          role: 'assistant',
          content: text,
          model: 'deepseek-flash',
          inputTokens: usage.inputTokens ?? null,
          outputTokens: usage.outputTokens ?? null,
          cacheHitTokens: usage.inputTokenDetails?.cacheReadTokens ?? null,
        },
      });
      await prisma.conversation.update({
        where: { id: conversationId },
        data: { updatedAt: new Date() },
      });
    },
    onAbort: ({ steps }) => {
      console.log('[chat] ⛔ 被中止（客户端断开）', {
        已完成步数: steps.length,
      });
    },
    onError: ({ error }) => {
      console.log('[chat] ❌ 出错', error);
    },

    tools: { weather, countMyChats, webSearch },
    stopWhen: stepCountIs(3), // ← 允许最多走 3 步
    onStepFinish: ({ toolCalls }) => {
      console.log('[tool] 模型申请调用：', JSON.stringify(toolCalls, null, 2));
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
