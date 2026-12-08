#!/usr/bin/env python3
"""把 docs 里的 markdown 转成单文件 HTML，方便本地直接打开看排版。

用法：python3 scripts/md-preview.py docs/blog-01-正文.md public/blog-01.html
只支持这个项目用到的语法：标题、段落、引用、表格、图片、代码块、**粗体**、`行内代码`、原始 HTML。
"""
import io
import os
import re
import sys


def inline(text):
    text = re.sub(r'`([^`]+)`', r'<code>\1</code>', text)
    text = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', text)
    text = re.sub(r'!\[([^\]]*)\]\(([^)]+)\)', r'<img alt="\1" src="\2">', text)
    return text


def esc(text):
    return text.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def convert(md):
    lines = md.split('\n')
    out = []
    i = 0
    n = len(lines)
    while i < n:
        line = lines[i]

        # 代码块
        if line.startswith('```'):
            i += 1
            buf = []
            while i < n and not lines[i].startswith('```'):
                buf.append(esc(lines[i]))
                i += 1
            i += 1
            out.append('<pre><code>' + '\n'.join(buf) + '</code></pre>')
            continue

        # 原始 HTML 块（<details> … </details>）
        if line.lstrip().startswith('<details>'):
            buf = []
            while i < n:
                buf.append(lines[i])
                if '</details>' in lines[i]:
                    i += 1
                    break
                i += 1
            out.append('\n'.join(buf))
            continue

        # 表格
        if line.startswith('|') and i + 1 < n and re.match(r'^\|[\s:|-]+\|$', lines[i + 1].strip()):
            header = [c.strip() for c in line.strip().strip('|').split('|')]
            i += 2
            rows = []
            while i < n and lines[i].startswith('|'):
                rows.append([c.strip() for c in lines[i].strip().strip('|').split('|')])
                i += 1
            html = ['<table><thead><tr>']
            html += ['<th>' + inline(c) + '</th>' for c in header]
            html.append('</tr></thead><tbody>')
            for r in rows:
                html.append('<tr>' + ''.join('<td>' + inline(c) + '</td>' for c in r) + '</tr>')
            html.append('</tbody></table>')
            out.append('<div class="table-scroll">' + ''.join(html) + '</div>')
            continue

        # 图片单独成行 → figure
        m = re.match(r'^!\[([^\]]*)\]\(([^)]+)\)$', line.strip())
        if m:
            alt, src = m.group(1), m.group(2)
            src = re.sub(r'^/', '', src)  # 让 file:// 直接打开也能显示图片
            cap = ''
            if i + 2 < n and lines[i + 1].strip() == '' and lines[i + 2].startswith('> 图'):
                cap = re.sub(r'^>\s*', '', lines[i + 2]).strip()
                i += 3
            else:
                i += 1
            out.append('<figure><img alt="%s" src="%s">%s</figure>' % (
                alt, src, '<figcaption>' + inline(cap) + '</figcaption>' if cap else ''))
            continue

        # 引用
        if line.startswith('>'):
            buf = []
            while i < n and lines[i].startswith('>'):
                buf.append(re.sub(r'^>\s?', '', lines[i]))
                i += 1
            out.append('<blockquote>' + inline(' '.join(buf).strip()) + '</blockquote>')
            continue

        # 标题
        m = re.match(r'^(#{1,6})\s+(.*)$', line)
        if m:
            lvl = len(m.group(1))
            out.append('<h%d>%s</h%d>' % (lvl, inline(m.group(2).strip()), lvl))
            i += 1
            continue

        # 分割线
        if line.strip() == '---':
            out.append('<hr>')
            i += 1
            continue

        # 列表
        if re.match(r'^\s*(-\s|\d+\.\s)', line):
            ordered = bool(re.match(r'^\s*\d+\.\s', line))
            tag = 'ol' if ordered else 'ul'
            items = []
            while i < n and re.match(r'^\s*(-\s|\d+\.\s)', lines[i]):
                items.append(re.sub(r'^\s*(-\s|\d+\.\s)', '', lines[i]).strip())
                i += 1
            out.append('<%s>%s</%s>' % (tag, ''.join('<li>' + inline(it) + '</li>' for it in items), tag))
            continue

        # 空行
        if not line.strip():
            i += 1
            continue

        # 段落
        buf = []
        while i < n and lines[i].strip() and not re.match(r'^(#|>|\||```|<details>|---)', lines[i].strip()):
            buf.append(lines[i].strip())
            i += 1
        out.append('<p>' + inline(' '.join(buf)) + '</p>')

    return '\n'.join(out)


def embed_images(html, root):
    """把 <img src="..."> 换成 base64 内嵌，双击打开也不怕路径不对。"""
    import base64
    import mimetypes
    import os

    def repl(m):
        src = m.group(1)
        path = os.path.join(root, src)
        if not os.path.exists(path):
            return m.group(0)
        mime = mimetypes.guess_type(path)[0] or 'image/png'
        data = base64.b64encode(open(path, 'rb').read()).decode('ascii')
        return 'src="data:%s;base64,%s"' % (mime, data)

    return re.sub(r'src="([^"]+)"', repl, html)


TPL = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>__TITLE__</title>
<style>
  :root { color-scheme: light; }
  body {
    margin: 0; padding: 48px 20px 120px; background: #fcfcfb; color: #1a1a1a;
    font: 17px/1.95 -apple-system, "PingFang SC", "Noto Sans SC", sans-serif;
  }
  main { max-width: 720px; margin: 0 auto; }
  h1 { font-size: 30px; line-height: 1.4; margin: 0 0 8px; }
  h2 { font-size: 23px; margin: 56px 0 16px; padding-top: 24px; border-top: 1px solid #e8e6e1; }
  h3 { font-size: 19px; margin: 32px 0 12px; }
  p { margin: 0 0 20px; }
  blockquote {
    margin: 20px 0; padding: 12px 18px; border-left: 3px solid #d9d4c8;
    background: #f7f5f0; color: #4a4a48; font-size: 15.5px; border-radius: 0 6px 6px 0;
  }
  figure { margin: 32px 0; text-align: center; }
  figure img { max-width: 100%; border-radius: 8px; border: 1px solid #ece9e3; }
  figcaption { margin-top: 10px; font-size: 14px; color: #8a867c; }
  table { width: 100%; border-collapse: collapse; margin: 24px 0; font-size: 15px; }
  th, td { border: 1px solid #e5e2db; padding: 9px 12px; text-align: left; vertical-align: top; }
  th { background: #f4f2ec; font-weight: 600; }
  code {
    background: #f1efe9; padding: 1px 5px; border-radius: 4px;
    font-family: "SF Mono", Menlo, monospace; font-size: 14px;
  }
  pre { background: #f6f4ef; padding: 16px; border-radius: 8px; overflow-x: auto; }
  pre code { background: none; padding: 0; }
  hr { border: none; border-top: 1px dashed #e0ddd5; margin: 40px 0; }
  details { margin: 24px 0; font-size: 15px; color: #6b675e; }
  summary { cursor: pointer; color: #8a867c; }
  strong { font-weight: 600; }
  .table-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }

  @media (max-width: 640px) {
    body { padding: 28px 16px 90px; font: 16px/1.9 -apple-system, "PingFang SC", sans-serif; }
    h1 { font-size: 24px; }
    h2 { font-size: 19px; margin: 40px 0 12px; padding-top: 18px; }
    blockquote { font-size: 14.5px; padding: 10px 14px; }
    table { font-size: 13px; }
    th, td { padding: 6px 8px; }
    figure { margin: 24px 0; }
    pre { font-size: 12.5px; padding: 12px; }
  }
</style>
</head>
<body><main>
__BODY__
</main></body>
</html>
"""


def main():
    if len(sys.argv) < 3:
        print('用法: md-preview.py <输入.md> <输出.html>')
        sys.exit(1)
    src, dst = sys.argv[1], sys.argv[2]
    md = io.open(src, encoding='utf-8').read()
    title = '预览'
    for line in md.split('\n'):
        if line.startswith('# '):
            title = line[2:].strip()
            break
    html = TPL.replace('__TITLE__', esc(title)).replace('__BODY__', convert(md))
    if '--embed' in sys.argv:
        root = os.path.dirname(os.path.abspath(dst))
        html = embed_images(html, root)
    io.open(dst, 'w', encoding='utf-8').write(html)
    print('wrote', dst)


if __name__ == '__main__':
    main()
