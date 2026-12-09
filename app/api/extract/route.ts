import { generateObject } from 'ai';
import { deepSeek } from '@ai-sdk/deepseek';
import { z } from 'zod';

export async function POST(req: Request) {
  const { text } = await req.json();

  const result = await generateObject({
    model: deepSeek('deepseek-flash'),
    schema: z.object({
      city: z.string(),
      weather: z.string(),
      temperature: z.number().nullable().describe('原文没给就给 null，不要猜'),
      tip: z.string().describe('一句给用户的出行建议'),
    }),
    prompt: `把这句话抽成结构化信息：${text}`,
    providerOptions: {
      deepseek: { thinking: { type: 'disabled' } },
    },
  });

  return Response.json(result.object);
}
