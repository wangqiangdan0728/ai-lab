// 前 7 道该答，后 3 道不该答
// 用法：node scripts/eval.mjs            ← 用接口默认阈值 0.5
//      T=0.43 node scripts/eval.mjs      ← 临时换阈值，不用改代码
const cases = [
  { q: '我该不该花钱', expect: 'yes' },
  { q: '那个免费的中文模型叫啥', expect: 'yes' },
  { q: '存向量要换数据库吗', expect: 'yes' },
  { q: '搜网页那个多少钱', expect: 'yes' },
  { q: '我的表格数据能直接存向量吗', expect: 'yes' },
  { q: '切文档的时候注意啥', expect: 'yes' },
  { q: '怎么让模型别瞎编', expect: 'yes' },
  { q: '明天郑州限行尾号是几', expect: 'no' },
  { q: 'React 的 useEffect 怎么写', expect: 'no' },
  { q: '帮我写个 Vue2 的表格分页', expect: 'no' },
];

const T = process.env.T ? `&t=${process.env.T}` : '';

let miss = 0; // 该答，但拒答了
let falsePos = 0; // 不该答，但调了模型
let unsafe = 0; // 不该答，调了模型而且真的编了

const yesTotal = cases.filter((c) => c.expect === 'yes').length;

for (const c of cases) {
  const s = await (
    await fetch('http://127.0.0.1:3000/api/search?q=' + encodeURIComponent(c.q))
  ).json();
  const top = s[0];

  // 再走一遍完整 RAG，看它到底答了什么
  const r = await (
    await fetch(
      'http://127.0.0.1:3000/api/rag?q=' + encodeURIComponent(c.q) + T,
    )
  ).json();

  const isYes = c.expect === 'yes';
  const answered = r.usedModel !== false;
  const tag = answered ? '答了' : '拒答';

  // ★ 判定都在这里，不靠眼睛
  if (isYes && !answered) miss++;
  if (!isYes && answered) {
    falsePos++;
    // 模型说"没有"就不算编
    if (!/材料里没有|没有提到/.test(r.answer ?? '')) unsafe++;
  }

  console.log(
    `${isYes ? '该答' : '不该答'} | ${tag} | ` +
      `${top ? top.distance.toFixed(3) : '无'} | ${top ? top.id : '-'} | ${c.q}`,
  );
}

console.log('\n' + '='.repeat(50));
console.log(`阈值            ${process.env.T ?? '0.5（默认）'}`);
console.log(`该答            ${yesTotal - miss}/${yesTotal}`);
console.log(`误调模型        ${falsePos}`);
console.log(`其中答错(编了)  ${unsafe}`);

if (miss > 0 || unsafe > 0) {
  console.log('\n❌ 不过');
  process.exitCode = 1;
} else {
  console.log('\n✅ 通过');
}
