import { redirect } from "next/navigation";

export default function Blog() {
  // 博客正文是 public/blog-01.html（图片已内嵌，独立可开）。
  // 这里只做入口，不做渲染——静态文件由 Next 原样直出，不需要 build 参与。
  redirect("/blog-01.html");
}
