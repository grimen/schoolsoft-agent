/**
 * React webview REST (`/rest-api/parent/...`) with the APP session cookies
 * from the token → cookie exchange, bound to one child (childInFocus).
 * Schedule, assignments and the subject rooms behind the React Ämne view.
 */
import type { PortalDownload, SubjectRoom } from "../../../../core/portal/types.js";
import type { CalendarEvent, Lesson } from "../../../../core/domain/schemas.js";
import { sortCalendar, toCalendarEvents } from "../domain/agenda.js";
import { toLessons } from "../domain/lessons.js";
import type { SchoolsoftHttp } from "./transport.js";
import { AgentError } from "../../../../core/errors/index.js";

export class WebviewApi {
  constructor(
    private readonly http: SchoolsoftHttp,
    private readonly cookieHeader: () => string | null,
  ) {}

  private sessionCookie(): string {
    const cookie = this.cookieHeader();
    if (!cookie)
      throw new AgentError({
        kind: "not_authenticated",
        key: "not_authenticated",
        params: { reason: "no session cookies" },
        hint: "login",
      });
    return cookie;
  }

  private cookie<T>(path: string): Promise<T> {
    return this.http.get<T>(path, { Cookie: this.sessionCookie() });
  }

  /**
   * A news attachment's file through the web page's download link: the app
   * API lists the files but does not serve them. `requestid1` is the news id
   * and `requestid2` is always 1 in every link seen (2026-12-15).
   */
  getNewsAttachmentFile(newsId: number, fileId: number): Promise<PortalDownload> {
    const query = new URLSearchParams({
      requestid1: String(newsId),
      requestid2: "1",
      object: "news",
      fileid: String(fileId),
    });
    return this.http.getFile(
      `/jsp/student/right_student_file_download.jsp?${query}`,
      this.sessionCookie(),
    );
  }

  getSession(): Promise<unknown> {
    return this.cookie<unknown>("/rest-api/session");
  }

  async getCalendar(startDate: string, endDate: string): Promise<CalendarEvent[]> {
    const query = new URLSearchParams({ start_date: startDate, end_date: endDate });
    // Sequential: never leave an in-flight sibling request behind during recovery.
    const lessons = toCalendarEvents(
      await this.cookie<unknown>(`/rest-api/parent/calendar/lessons/agenda?${query}`),
      "lesson",
    );
    const events = toCalendarEvents(
      await this.cookie<unknown>(`/rest-api/parent/calendar/event/agenda?${query}`),
      "event",
    );
    return sortCalendar([...lessons, ...events]);
  }

  async getScheduleWeek(week: number): Promise<Lesson[]> {
    return toLessons(await this.cookie<unknown>(`/rest-api/parent/calendar/lessons/week/${week}`));
  }

  getAssignmentsWeek(week: number, year: number): Promise<unknown[]> {
    return this.cookie<unknown[]>(
      `/rest-api/parent/ps/assignments/start-page?week=${week}&year=${year}`,
    );
  }

  async getAssignmentDetail(id: number): Promise<{ view: unknown; sections: unknown }> {
    const [view, sections] = await Promise.all([
      this.cookie<unknown>(`/rest-api/parent/ps/assignments/${id}/view`),
      this.cookie<unknown>(`/rest-api/parent/ps/assignments/${id}/sections`).catch(() => null),
    ]);
    return { view, sections };
  }

  /** Ämne: the room list, then each room's teachers. */
  async getSubjectRooms(): Promise<SubjectRoom[]> {
    const rooms = await this.cookie<
      { activityId: number; subject: string; groupNames?: string[]; isSubjectRoom?: boolean }[]
    >("/rest-api/parent/ps/subjectroom/all");
    return Promise.all(
      rooms
        .filter((r) => r.isSubjectRoom !== false)
        .map(async (r) => {
          const teachers = await this.cookie<{ firstName: string; lastName: string }[]>(
            `/rest-api/parent/ps/subjectroom/${r.activityId}/teachers`,
          );
          return {
            subject: r.subject,
            subjectId: r.activityId,
            groups: r.groupNames ?? [],
            teachers: teachers.map((t) => `${t.firstName} ${t.lastName}`.trim()),
          };
        }),
    );
  }
}
