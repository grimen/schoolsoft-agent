import { z } from "zod";
import { join } from "node:path";
import { defineOperation, READ_ONLY } from "./types.js";
import { ChildSchema, withChild, FreshSchema } from "./_shared.js";
import { AgentError } from "../errors/index.js";
import { writePrivateFile } from "../private-files.js";

/**
 * A file name that is safe on every platform and stays inside its folder:
 * no separators, reserved characters or control characters, no leading or
 * trailing dots and spaces, at most 120 characters.
 */
export function safeFileName(name: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 120);
  return cleaned || "attachment";
}

export const saveNewsAttachments = defineOperation({
  name: "save_news_attachments",
  title: "Save news attachments",
  description: `Download the files attached to one news item (a veckobrev, for example) and save them
on this computer, so their contents can be read. Uses the signed-in session: no browser and
no new login.

Saved in news-<news_id>/ under the download folder (SCHOOLSOFT_DOWNLOAD_DIR, by default
downloads/ in the configuration directory), readable only by this user. A file saved again
replaces the earlier copy.

Args:
  - news_id (number): the news item, by its id from get_news.
  - name (string, optional): only the attachment with this name (names from get_news_item).
  - child_id (number, optional): from list_children.
  - fresh (boolean, optional): read the attachment list from SchoolSoft now.

Returns: { child, saved: [{ newsId, fileId, name, path, bytes, contentType }] }.

Use when: "vad står i veckobrevet", "läs bilagan till nyheten".`,
  input: {
    news_id: z.number().int().describe("The news item: its id from get_news"),
    name: z
      .string()
      .min(1)
      .optional()
      .describe("Only the attachment with this name (from get_news_item)"),
    child_id: ChildSchema,
    fresh: FreshSchema,
  },
  portal: ["getNewsAttachments", "getNewsAttachmentFile"],
  annotations: READ_ONLY,
  async run(ctx, { news_id, name, child_id }) {
    const { guardian, orgId, child, childSummary } = await withChild(ctx, child_id);
    const wanted = (
      await ctx.portal.getNewsAttachments(guardian.userId, orgId, child.studentId, news_id)
    ).filter((a) => name === undefined || a.name === name);
    if (wanted.length === 0)
      throw new AgentError({
        kind: "input",
        key: "news_attachment_not_found",
        params: { id: String(news_id), name: name ?? "" },
        hint: "news_item",
      });
    const dir = join(ctx.config.downloadDir, `news-${news_id}`);
    const used = new Set<string>();
    const saved = [];
    // One at a time: the request budget is shared, and an error stops the rest.
    for (const a of wanted) {
      const file = await ctx.portal.getNewsAttachmentFile(news_id, a.fileId);
      let fileName = safeFileName(a.name);
      for (let n = 2; used.has(fileName); n++) fileName = `${n}-${safeFileName(a.name)}`;
      used.add(fileName);
      const path = join(dir, fileName);
      writePrivateFile(path, file.bytes);
      saved.push({
        newsId: news_id,
        fileId: a.fileId,
        name: a.name,
        path,
        bytes: file.bytes.length,
        contentType: file.contentType,
      });
    }
    return { child: childSummary, saved };
  },
});
