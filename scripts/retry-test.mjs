// 失败重试实验：看 AI SDK 到底重试几次、等多久、什么错才重试
//
// 跑法（在 ai-lab 目录下）：
//   export $(grep -v '^#' .env.local | xargs)
//   node scripts/retry-test.mjs
//
// 三个场景：
//   ① 本地假服务器一直返回 500  → 看它重试几次、间隔多久
//   ② 同一个假服务器 + maxRetries 0 → 一次就放弃
//   ③ 真实 API + 错误的 key（401）→ 看它重不重试

import { createServer } from "node:http";
import { generateText } from "ai";
import { createDeepSeek } from "@ai-sdk/deepseek";

const T0 = Date.now();
const ts = () => String(Date.now() - T0).padStart(6, " ") + "ms";
const line = (s = "") => console.log(s);
const head = (s) => {
  line();
  line("─".repeat(64));
  line(s);
  line("─".repeat(64));
};

// ── 假服务器：永远返回 500 ────────────────────────────────
let hits = 0;
const server = createServer((req, res) => {
  hits++;
  line(`  ← 服务器收到第 ${hits} 次请求   ${ts()}`);
  res.writeHead(500, { "content-type": "application/json" });
  res.end(
    JSON.stringify({ error: { message: "boom", type: "server_error" } }),
  );
});

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const fakeBase = `http://127.0.0.1:${port}/v1`;

async function run(label, { baseURL, apiKey, maxRetries } = {}) {
  const provider = createDeepSeek({
    apiKey: apiKey ?? process.env.DEEPSEEK_API_KEY ?? "fake-key",
    ...(baseURL ? { baseURL } : {}),
  });

  const started = Date.now();
  try {
    await generateText({
      model: provider("deepseek-flash"),
      prompt: "你好",
      ...(maxRetries === undefined ? {} : { maxRetries }),
      providerOptions: { deepseek: { thinking: { type: "disabled" } } },
    });
    line(`  ✅ ${label}：成功，用时 ${Date.now() - started}ms`);
  } catch (err) {
    line(
      `  ❌ ${label}：失败，用时 ${Date.now() - started}ms（${err.name}: ${String(
        err.message,
      ).slice(0, 70)}）`,
    );
  }
}

// ① 500 + 默认重试
head("① 假服务器一直 500，不传 maxRetries（默认值）");
hits = 0;
await run("默认重试", { baseURL: fakeBase });

// ② 500 + maxRetries: 0
head("② 同一个假服务器，maxRetries: 0");
hits = 0;
await run("不重试", { baseURL: fakeBase, maxRetries: 0 });

// ③ 真接口 + 错 key（401）
head("③ 真实接口 + 错误 key（认证失败）");
await run("401", { apiKey: "sk-this-key-is-wrong" });

// ④ 对照组：真接口 + 真 key
head("④ 对照组：真实接口 + 真实 key");
if (process.env.DEEPSEEK_API_KEY) {
  await run("正常请求");
} else {
  line("  跳过：终端里没有 DEEPSEEK_API_KEY（忘了 export？）");
}

server.close();
line();
