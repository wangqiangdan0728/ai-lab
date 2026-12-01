#!/usr/bin/env node
/**
 * W7 · Day 45–46 · 参数实验：同一 prompt × temperature 0 / 0.7 / 1.2 × 各 10 次
 *
 * 复用 scripts/complete.mjs（带超时 + 重试 + 默认已关 thinking）。
 * 原始数据落到 scripts/lab-data/temperature-<时间>.jsonl，一行一条。
 *
 * ⚠️ 为什么必须关 thinking：
 *    DeepSeek 文档写明「思考模式下 temperature 不生效」，
 *    而 thinking 默认是开着的 —— 不关就是 30 条看起来一样的假数据。
 *    complete.mjs 的默认参数已经替我们关掉了。
 *
 * 运行：
 *   nvm use 22
 *   export DEEPSEEK_API_KEY="sk-..."
 *   node scripts/temperature-lab.mjs --dry   # 先跑 1 次，验证通路（省钱）
 *   node scripts/temperature-lab.mjs         # 跑满 30 次
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { complete } from './complete.mjs';

// —— 控制变量：这个 prompt 全程不许改 ——
const PROMPT =
  '给一家郑州的烩面馆起 5 个店名。只输出名字，一行一个，不要编号，不要解释。';

const TEMPS = [0, 0.7, 1.2];
const RUNS_PER_TEMP = 10;
const DRY = process.argv.includes('--dry');

async function main() {
  if (!process.env.DEEPSEEK_API_KEY) {
    console.error('❌ 没找到 DEEPSEEK_API_KEY');
    console.error('   方式 A：export DEEPSEEK_API_KEY="sk-..."');
    console.error('   方式 B：node --env-file=.env.local scripts/temperature-lab.mjs');
    process.exit(1);
  }

  const outDir = path.join(import.meta.dirname, 'lab-data');
  await fs.mkdir(outDir, { recursive: true });

  const stamp = new Date()
    .toISOString()
    .slice(0, 19)
    .replace(/[:T]/g, '-');
  const outFile = path.join(outDir, `temperature-${stamp}.jsonl`);

  const temps = DRY ? [0] : TEMPS;
  const runs = DRY ? 1 : RUNS_PER_TEMP;

  console.log(`📝 prompt：${PROMPT}`);
  console.log(`📁 输出：${outFile}\n`);

  for (const temp of temps) {
    for (let run = 1; run <= runs; run++) {
      const t0 = Date.now();

      // complete() 里没有 max_tokens，默认 8K；这个 prompt 的答案很短，够用
      const data = await complete([{ role: 'user', content: PROMPT }], {
        temperature: temp,
      });

      const ms = Date.now() - t0;
      const choice = data.choices?.[0];

      const row = {
        temp,
        run,
        prompt: PROMPT,
        output: choice?.message?.content ?? '',
        // 空字符串说明 key 配错了 / 被风控了，早点看见
        emptyOutput: !(choice?.message?.content ?? '').trim(),
        // 有没有 reasoning_content —— 有就说明 thinking 其实没关掉
        hasReasoning: Boolean(choice?.message?.reasoning_content),
        finishReason: choice?.finish_reason ?? null,
        outputTokens: data.usage?.completion_tokens ?? null,
        promptTokens: data.usage?.prompt_tokens ?? null,
        ms,
        at: new Date().toISOString(),
      };

      await fs.appendFile(outFile, JSON.stringify(row) + '\n');

      console.log(
        `temp=${temp}  run=${String(run).padStart(2, ' ')}/${runs}` +
          `  ${String(ms).padStart(5, ' ')}ms` +
          `  ${String(row.outputTokens).padStart(3, ' ')} tok` +
          `  finish=${row.finishReason}` +
          (row.hasReasoning ? '  ⚠️ 有 reasoning_content（thinking 没关）' : '') +
          (row.emptyOutput ? '  ⚠️ 输出为空' : ''),
      );
    }
  }

  console.log(`\n✅ 完成。原始数据：${outFile}`);
  if (DRY) {
    console.log('   这是 --dry 试跑，只有 1 条。确认没问题后去掉 --dry 跑满 30 次。');
  }
}

main().catch((err) => {
  console.error('❌ 实验中断：', err.message);
  process.exit(1);
});
