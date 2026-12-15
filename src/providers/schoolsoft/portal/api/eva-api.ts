/**
 * Eva (`/eva/api/v1|v2/...`): the native app's API, Bearer token (JWT with
 * `user_type: PARENT`). Parent profile + children, lunch, news, messages,
 * calendar events. Verified live against Täby 2026-09-06; the news item
 * detail against a second tenant 2026-12-15.
 */
import type { GuardianParent, NewsAttachment } from "../../../../core/portal/types.js";
import type { LunchDay, Message } from "../../../../core/domain/schemas.js";
import type { SchoolsoftHttp } from "./transport.js";
import { AgentError } from "../../../../core/errors/index.js";
import { toGuardianParent } from "../domain/parent.js";
import { toLunchDays } from "../domain/lunch.js";
import { toMessages } from "../domain/inbox.js";
import { toNewsAttachments } from "../domain/news.js";

export class EvaApi {
  constructor(
    private readonly http: SchoolsoftHttp,
    private readonly accessToken: () => string | null,
  ) {}

  private async bearer<T>(path: string): Promise<T> {
    const token = this.accessToken();
    if (!token)
      throw new AgentError({
        kind: "not_authenticated",
        key: "not_authenticated",
        params: { reason: "no access token" },
        hint: "login",
      });
    return this.http.get<T>(path, { Authorization: `Bearer ${token}` });
  }

  async getParent(): Promise<GuardianParent> {
    return toGuardianParent(await this.bearer<unknown>("/eva/api/v1/parent"));
  }

  async getLunchWeek(orgId: number, week: number, year: number): Promise<LunchDay[]> {
    return toLunchDays(
      await this.bearer<unknown>(`/eva/api/v1/schools/${orgId}/lunchmenu/${week}`),
      year,
      week,
    );
  }

  getNews(userId: number, orgId: number, studentId: number): Promise<unknown[]> {
    return this.bearer<unknown[]>(
      `/eva/api/v2/parent/${userId}/schools/${orgId}/news?studentId=${studentId}&langId=1`,
    );
  }

  getNewsItem(userId: number, orgId: number, studentId: number, newsId: number): Promise<unknown> {
    return this.bearer<unknown>(
      `/eva/api/v2/parent/${userId}/schools/${orgId}/news/${newsId}?studentId=${studentId}&langId=1`,
    );
  }

  async getNewsAttachments(
    userId: number,
    orgId: number,
    studentId: number,
    newsId: number,
  ): Promise<NewsAttachment[]> {
    return toNewsAttachments(await this.getNewsItem(userId, orgId, studentId, newsId));
  }

  async getInbox(userId: number, orgId: number): Promise<Message[]> {
    return toMessages(
      await this.bearer<unknown>(`/eva/api/v1/parent/${userId}/schools/${orgId}/messages/inbox`),
    );
  }

  getMessage(userId: number, orgId: number, messageId: number): Promise<unknown> {
    return this.bearer<unknown>(
      `/eva/api/v1/parent/${userId}/schools/${orgId}/messages/${messageId}`,
    );
  }

  getNextCalendarEvent(userId: number, orgId: number, studentId: number): Promise<unknown> {
    return this.bearer<unknown>(
      `/eva/api/v1/parent/${userId}/schools/${orgId}/news/calendarevent/next?studentId=${studentId}`,
    );
  }
}
