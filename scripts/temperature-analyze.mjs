#!/usr/bin/env node
/**
 * W7 · Day 47 · 第二指标：名字复用率（解决「唯一输出数撞天花板」）
 *
 * 为什么需要它：
 *   0.7 和 1.2 的唯一输出数都是 10/10，指标撞顶了 —— 没法区分。
 *   所以换个口径：不看「整段有没有重复」，而看「名字层面重复到什么程度」。
 *
 * 三个指标：
 *   ① 位置种数：第 k 个名字在 10 条里有几种写法（k=1..5）
 *   ② 平均重合度：任意两条输出里，有几个名字完全相同（0–5，越小越发散）
 *   ③ 全局名字种数：所有输出加起来，一共有多少个不同的名字
 *
 * 运行：
 *   nvm use 22
 *   node scripts/temperature-analyze.mjs scripts/lab-data/temperature-2026-11-30T07-52-*.jsonl
 */
import fs from 'node:fs/promises';

const file = process.argv[2];
if (!file) {
  console.error('用法：node scripts/temperature-analyze.mjs <xxx.jsonl>');
  process.exit(1);
}

const rows = (await fs.readFile(file, 'utf8'))
  .split(/\r?\n/)
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l));

// 一行输出 → 名字数组（顺手去掉「1.」「1、」这类编号）
function toNames(output) {
  return output
    .trim()
    .split(/\r?\n/)
    .map((s) => s.replace(/^\s*\d+\s*[.、)]\s*/, '').trim())
    .filter(Boolean);
}

const byTemp = new Map();
for (const r of rows) {
  if (!byTemp.has(r.temp)) byTemp.set(r.temp, []);
  byTemp.get(r.temp).push(r);
}

const POSITIONS = 5;
const stats = [];

for (const [temp, list] of byTemp) {
  const nameSets = list.map((r) => new Set(toNames(r.output)));

  // ① 位置种数：只看「有第 k 个名字」的行
  const posVariants = [];
  for (let k = 0; k < POSITIONS; k++) {
    const seen = new Set();
    for (const r of list) {
      const names = toNames(r.output);
      if (names[k]) seen.add(names[k]);
    }
    posVariants.push(seen.size);
  }

  // ② 平均重合度：两两之间相同名字的个数，取平均
  let sumPairs = 0;
  let pairCount = 0;
  for (let i = 0; i < nameSets.length; i++) {
    for (let j = i + 1; j < nameSets.length; j++) {
      let same = 0;
      for (const nm of nameSets[i]) if (nameSets[j].has(nm)) same++;
      sumPairs += same;
      pairCount++;
    }
  }
  const avgOverlap = pairCount ? sumPairs / pairCount : 0;

  // ③ 全局名字种数
  const allNames = new Set();
  for (const s of nameSets) for (const nm of s) allNames.add(nm);

  // 顺带：整段唯一数（复算一遍，用来跟旧指标对上）
  const uniqueOutputs = new Set(list.map((r) => r.output.trim())).size;

  stats.push({
    temp,
    n: list.length,
    uniqueOutputs,
    posVariants,
    avgOverlap,
    globalUnique: allNames.size,
    avgTokens:
      Math.round(
        (list.reduce((s, r) => s + (r.outputTokens ?? 0), 0) / list.length) * 10,
      ) / 10,
  });
}

// —— 表 1：总体 ——
console.log('\n### 表 1 · 总体\n');
console.log(
  '| temp | 条数 | 唯一输出 | 平均 token | 平均重合度 | 全局名字种数 |',
);
console.log('|---|---|---|---|---|---|');
for (const s of stats) {
  console.log(
    `| ${s.temp} | ${s.n} | ${s.uniqueOutputs} | ${s.avgTokens} | ${s.avgOverlap.toFixed(2)} | ${s.globalUnique} |`,
  );
}

// —— 表 2：位置种数 ——
console.log('\n### 表 2 · 每个位置有几种写法（满格 10 = 10 条全不一样）\n');
console.log('| temp | 第 1 个 | 第 2 个 | 第 3 个 | 第 4 个 | 第 5 个 |');
console.log('|---|---|---|---|---|---|');
for (const s of stats) {
  console.log(
    `| ${s.temp} | ${s.posVariants.map((v) => `${v}/10`).join(' | ')} |`,
  );
}

// —— 表 3：名字清单（给肉眼看词根用）——
console.log('\n### 表 3 · 各温度用到的名字（前 12 个，按出现次数排序）\n');
for (const [temp, list] of byTemp) {
  const freq = new Map();
  for (const r of list) {
    for (const nm of toNames(r.output)) freq.set(nm, (freq.get(nm) ?? 0) + 1);
  }
  const top = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  console.log(
    `\n**temp=${temp}**（共 ${freq.size} 种名字）\n`,
  );
  console.log(top.map(([nm, c]) => `${nm}×${c}`).join('、'));
}

console.log('\n📄 数据来源：' + file + '\n');
