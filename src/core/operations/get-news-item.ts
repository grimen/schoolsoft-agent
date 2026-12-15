import { z } from "zod";
import { defineOperation, READ_ONLY } from "./types.js";
import { ChildSchema, withChild, FreshSchema } from "./_shared.js";

export const getNewsItem = defineOperation({
  name: "get_news_item",
  title: "Get one news item",
  description: `Get one news item in full: its body as plain text too, who it was sent to, and
its attachments (a veckobrev, for example). get_news only says whether there are any.

Args:
  - news_id (number): the news item, by its id from get_news.
  - child_id (number, optional): from list_children.
  - fresh (boolean, optional): read from SchoolSoft now instead of a recent in-memory copy.

Returns: { child, news: { id, title, description, strippedDescription, fromDate, toDate, category,
author, read, attachments: [{ fileId, name, type }], groupRecipients, ... } }.
To read an attachment, save it with save_news_attachments.

Use when: "vad står i nyheten", "vilka bilagor har veckobrevet".`,
  input: {
    news_id: z.number().int().describe("The news item: its id from get_news"),
    child_id: ChildSchema,
    fresh: FreshSchema,
  },
  portal: ["getNewsItem"],
  annotations: READ_ONLY,
  async run(ctx, { news_id, child_id }) {
    const { guardian, orgId, child, childSummary } = await withChild(ctx, child_id);
    const news = await ctx.portal.getNewsItem(guardian.userId, orgId, child.studentId, news_id);
    return { child: childSummary, news };
  },
});
