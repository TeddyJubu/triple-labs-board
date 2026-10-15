import * as React from "react"

/**
 * A small, safe Markdown renderer for what the agent writes: headings, paragraphs,
 * bullet and numbered lists, bold, italic, inline code and links. It builds React
 * elements (never HTML strings), so nothing in the text can run as code.
 */

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((?:https?:\/\/|mailto:)[^)\s]+\)|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g

function inline(text: string, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = []
  let last = 0
  let n = 0
  for (const match of text.matchAll(INLINE)) {
    const token = match[0]
    const at = match.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    const k = `${key}-${n++}`
    if (token.startsWith("**")) out.push(<strong key={k} className="font-semibold">{token.slice(2, -2)}</strong>)
    else if (token.startsWith("`")) out.push(<code key={k} className="rounded-[4px] bg-fill-2 px-1 font-mono text-[0.92em]">{token.slice(1, -1)}</code>)
    else if (token.startsWith("[")) {
      const [, label, href] = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/) ?? []
      out.push(
        <a key={k} href={href} target="_blank" rel="noreferrer" className="text-accent-ink underline decoration-accent/40 underline-offset-2 hover:decoration-accent">
          {label}
        </a>
      )
    } else if (token.startsWith("http")) {
      out.push(
        <a key={k} href={token} target="_blank" rel="noreferrer" className="break-all text-accent-ink underline decoration-accent/40 underline-offset-2 hover:decoration-accent">
          {token.replace(/^https?:\/\/(www\.)?/, "")}
        </a>
      )
    } else out.push(<em key={k}>{token.slice(1, -1)}</em>)
    last = at + token.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function Markdown({ text, className = "" }: { text: string; className?: string }) {
  const blocks: React.ReactNode[] = []
  const lines = text.replace(/\r/g, "").split("\n")
  let i = 0
  let key = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/)
    if (heading) {
      const level = heading[1].length
      blocks.push(
        <p key={key++} className={level <= 2 ? "mt-1 text-[14px] font-semibold" : "mt-1 text-[13px] font-semibold"}>
          {inline(heading[2], `h${key}`)}
        </p>
      )
      i++
      continue
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]/.test(line)
      const items: { depth: number; text: string }[] = []
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) {
        const depth = Math.min(2, Math.floor((lines[i].match(/^\s*/)?.[0].length ?? 0) / 2))
        items.push({ depth, text: lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, "") })
        i++
      }
      const List = ordered ? "ol" : "ul"
      blocks.push(
        <List key={key++} className={`flex flex-col gap-1 ${ordered ? "list-decimal" : "list-disc"} pl-5 marker:text-label-3`}>
          {items.map((item, n) => (
            <li key={n} style={{ marginLeft: item.depth * 16 }}>
              {inline(item.text, `l${key}-${n}`)}
            </li>
          ))}
        </List>
      )
      continue
    }
    const paragraph: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s|^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) {
      paragraph.push(lines[i].trim())
      i++
    }
    blocks.push(<p key={key++}>{inline(paragraph.join(" "), `p${key}`)}</p>)
  }
  return <div className={`flex flex-col gap-2 leading-[1.5] ${className}`}>{blocks}</div>
}
