import MarkdownIt from 'markdown-it'

// 工程文档只渲染文本、代码和表格，不执行 HTML，也不加载外部图片。
const markdown = new MarkdownIt({ html: false, linkify: false, breaks: true })
markdown.disable(['image', 'link', 'autolink'])
export function renderDocumentMarkdown(value: string) {
  return markdown.render(value)
}
