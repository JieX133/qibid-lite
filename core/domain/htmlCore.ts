// Copyright (c) 2026 中山市零启数字科技有限公司. All rights reserved.
/**
 * 零内部依赖的纯 HTML / URL 文本底座：
 * 收拢 `htmlExtract`、`attachmentFinder`、`loginPage`、`attachmentSiteRules`、`dedupe`、`ccgp*`、`browser` 共用的基础原语，
 * 打破 `domain/` 内部环与跨层重复实现（ADR-002）。
 */

const ENTITY: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: "\"",
  apos: "'",
  nbsp: " ",
  "#39": "'",
};

/** 码点合法区间：BMP 外到 0x10FFFF；UTF-16 代理区 D800–DFFF 不允许。超界实体保留原文，不抛错。 */
function cpOrLiteral(all: string, cp: number): string {
  return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
    ? String.fromCodePoint(cp)
    : all;
}

export function decodeHtml(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (all, hex: string) => cpOrLiteral(all, Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (all, dec: string) => cpOrLiteral(all, Number(dec)))
    .replace(/&([a-z#0-9]+);/gi, (m, name: string) => ENTITY[name.toLowerCase()] ?? m);
}

/** 单遍解码：先还原 `&amp;`，双重编码的 `&amp;nbsp;` 才能在同一遍/下一遍变成空格。 */
function decodeEntitiesOnce(title: string): string {
  return title
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (all, hex: string) => cpOrLiteral(all, Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (all, dec: string) => cpOrLiteral(all, Number(dec)));
}

/** 011 D5：信源标题里漏出的 HTML 实体（`&nbsp;` `&amp;` `&#12345;`）还原成文字，界面与看板只见正常标题。永不抛错。 */
export function decodeTitleEntities(title: string): string {
  if (!title.includes("&")) return title;
  let out = title;
  for (let pass = 0; pass < 2 && out.includes("&"); pass += 1) {
    try {
      const next = decodeEntitiesOnce(out);
      if (next === out) break;
      out = next;
    } catch {
      break;
    }
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

export function stripTags(html: string): string {
  return decodeHtml(html.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

/**
 * 保留块边界折成空白的去标签工具（供 `ccgp` / `ccgpAward` 等正则字段提取：防止相邻单元格/段落粘连）。
 */
export function stripTagsSpaced(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&ldquo;|&rdquo;|&quot;/g, "\"")
    .replace(/\s+/g, " ")
    .trim();
}

export function htmlToText(html: string, cap = 40_000): string {
  const stripped = html
    .replace(/<(script|style|noscript|iframe)[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_all, level: string, inner: string) => `\n${"#".repeat(Math.min(4, Number(level)))} ${stripTags(inner)}\n`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|section|article)>/gi, "\n")
    .replace(/<\/tr>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " | ")
    .replace(/<[^>]+>/g, "");
  return decodeHtml(stripped)
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, cap);
}

export function resolveUrl(href: string, base: string): string | null {
  const raw = decodeHtml(href).trim();
  if (raw === "" || raw.startsWith("#")) return null;
  try {
    const u = new URL(raw, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** 仅允许合法的 http(s) URL 写入 `<a href>`，拒绝 javascript:/file:/data: 及含控制字符的畸形串。 */
export function safeHttpUrl(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  if (trimmed === "" || /[\u0000-\u001f\u007f]/.test(trimmed) || !/^https?:\/\//i.test(trimmed)) return null;
  try {
    const u = new URL(trimmed);
    return u.protocol === "http:" || u.protocol === "https:" ? trimmed : null;
  } catch {
    return null;
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}
