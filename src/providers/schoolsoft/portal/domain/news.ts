/**
 * `GET /eva/api/v2/parent/<userId>/schools/<orgId>/news/<newsId>` (Bearer):
 * one news item in full. Only its `attachments` are mapped; their shape is
 * the one message attachments have. Recorded live 2026-12-15.
 */
import { z } from "zod";
import type { NewsAttachment } from "../../../../core/portal/types.js";
import { parseUpstream } from "./parse.js";

const rawNewsItem = z.object({
  attachments: z
    .array(
      z.object({
        fileId: z.number().int(),
        name: z.string(),
        type: z
          .string()
          .nullish()
          .transform((v) => v ?? ""),
      }),
    )
    .nullish()
    .transform((v) => v ?? []),
});

export function toNewsAttachments(data: unknown): NewsAttachment[] {
  return parseUpstream(rawNewsItem, data, "getNewsAttachments").attachments.map((a) => ({
    fileId: a.fileId,
    name: a.name,
    type: a.type,
  }));
}
