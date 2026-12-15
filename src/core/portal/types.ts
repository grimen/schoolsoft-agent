/**
 * The Portal is what an operation talks to: one method per capability a
 * guardian's school portal offers, vendor-neutral. Each provider declares,
 * statically, which of its backends can fulfil a capability, in order:
 * its JSON APIs ("api") where they exist, otherwise a headless browser
 * over its web pages ("browser"). Routing is deterministic (see
 * composite.ts); the browser is never used for something an API serves.
 */

import type { CalendarEvent, Lesson, LunchDay, Message } from "../domain/schemas.js";

export type PortalProvider = "api" | "browser";

/**
 * Contract for every capability. Return shapes are documented per method.
 * Capabilities typed with the domain model (`core/domain`) are mapped and
 * validated by the provider; a raw answer that does not fit throws
 * ResponseDriftError. `unknown` marks capabilities still returned raw (E4.5).
 */
export interface Portal {
  // ----- api: Eva (Bearer) -----
  /** The guardian and their children, validated; drift throws ResponseDriftError. */
  getParent(): Promise<GuardianParent>;
  /** One ISO week's lunch menu; `year` is the ISO week-year, used to date each day. */
  getLunchWeek(orgId: number, week: number, year: number): Promise<LunchDay[]>;
  getNews(userId: number, orgId: number, studentId: number): Promise<unknown[]>;
  /** One news item in full (body, recipients, attachments), as the portal sends it. */
  getNewsItem(userId: number, orgId: number, studentId: number, newsId: number): Promise<unknown>;
  /** The files attached to one news item, validated; drift throws ResponseDriftError. */
  getNewsAttachments(
    userId: number,
    orgId: number,
    studentId: number,
    newsId: number,
  ): Promise<NewsAttachment[]>;
  /** Inbox summaries in the portal's order. */
  getInbox(userId: number, orgId: number): Promise<Message[]>;
  getMessage(userId: number, orgId: number, messageId: number): Promise<unknown>;
  getNextCalendarEvent(userId: number, orgId: number, studentId: number): Promise<unknown>;
  // ----- api: webview REST (cookies) -----
  getSession(): Promise<unknown>;
  /** The child in focus's lessons in one ISO week. */
  getScheduleWeek(week: number): Promise<Lesson[]>;
  /** Lessons and school events for the inclusive local date range, sorted by start. */
  getCalendar(startDate: string, endDate: string): Promise<CalendarEvent[]>;
  getAssignmentsWeek(week: number, year: number): Promise<unknown[]>;
  getAssignmentDetail(id: number): Promise<{ view: unknown; sections: unknown }>;
  /** Verksamhetslogg: activity log entries (legacy /rest endpoint, read-only POST with cookies). */
  getActivityLog(limit?: number): Promise<ActivityEntry[]>;
  /** One file attached to a news item, by the ids getNewsAttachments gives (cookies, not the token). */
  getNewsAttachmentFile(newsId: number, fileId: number): Promise<PortalDownload>;
  // ----- browser: legacy JSP pages (no API) -----
  /** Kontaktlistor: the child's class list as the page shows it. */
  getContacts(): Promise<ContactGroup[]>;
  /** Ämne: subject rooms with teachers and links. */
  getSubjectRooms(): Promise<SubjectRoom[]>;
  /** Bokningar: bookable / booked meeting slots (read only). */
  getBookings(): Promise<Booking[]>;
  /** Alla filer & länkar: shared files and links. */
  getFiles(): Promise<PortalFile[]>;
  // ----- browser + WEB session: SchoolSoft's GDPR-gated pages -----
  /** Betyg: grade tables (empty until the school publishes grades). */
  getGrades(): Promise<TablePage>;
  /** Elevdokument: student documents (title, created by, date, link). */
  getStudentDocuments(): Promise<TablePage>;
  /** Oanmäld frånvaro: unreported absence, or the "nothing to show" message. */
  getUnreportedAbsence(): Promise<TablePage>;
  /** Rapport: attendance report for the default week range. */
  getAttendanceReport(): Promise<TablePage>;
  /** Kriterier för bedömning: assessment criteria matrix for one subject. */
  /** Criteria for one subject, matched by name (case/diacritic-insensitive). */
  getAssessmentCriteria(subject: string, schoolType?: number): Promise<TablePage>;
  /** Avstämning: grade prognosis reconciliation dates (gated REST, web session). */
  getGradePrognosis(): Promise<{ reconciliationDates: unknown }>;
  // ----- api: writes (never repeated by session recovery; see WRITE_CAPABILITIES) -----
  /** Frånvaroanmälan: report the child in focus absent. Sends exactly one request. */
  reportAbsence(notice: AbsenceNotice): Promise<AbsenceReceipt>;
}

export type Capability = keyof Portal;

/** Every capability, for runtime iteration; the type test keeps it in step with the Portal interface. */
export const CAPABILITIES: readonly Capability[] = [
  "getParent",
  "getLunchWeek",
  "getNews",
  "getNewsItem",
  "getNewsAttachments",
  "getInbox",
  "getMessage",
  "getNextCalendarEvent",
  "getSession",
  "getScheduleWeek",
  "getCalendar",
  "getAssignmentsWeek",
  "getAssignmentDetail",
  "getActivityLog",
  "getNewsAttachmentFile",
  "getContacts",
  "getSubjectRooms",
  "getBookings",
  "getFiles",
  "getGrades",
  "getStudentDocuments",
  "getUnreportedAbsence",
  "getAttendanceReport",
  "getAssessmentCriteria",
  "getGradePrognosis",
  "reportAbsence",
];

/**
 * Capabilities that change something at the school portal. Session recovery
 * renews the session for them but never repeats the call: a write that may
 * have been sent is not sent again without the user asking.
 */
export const WRITE_CAPABILITIES: readonly Capability[] = ["reportAbsence"];

/** Provider order per capability, declared by each SchoolProvider. */
export type CapabilityRouting = Partial<Record<Capability, readonly PortalProvider[]>>;

// ----- shapes returned by browser capabilities -----

export interface ContactPerson {
  name: string;
  role: string;
  email?: string;
  phone?: string;
}
export interface ContactGroup {
  title: string;
  people: ContactPerson[];
}
export interface SubjectRoom {
  subject: string;
  /** SchoolSoft subject-room id (`activityId` in the REST API). */
  subjectId: number;
  /** Class / group names the room belongs to. */
  groups: string[];
  teachers: string[];
}

/** A server-rendered page made of tables: what the gated pages are. */
export interface TablePage {
  title: string;
  /** Informational text shown instead of, or above, the tables (e.g. "nothing to show"). */
  message?: string;
  sections: TableSection[];
}
export interface TableSection {
  heading?: string;
  headers: string[];
  rows: { cells: string[]; url?: string }[];
}
export interface ActivityEntry {
  id: number;
  /** ISO datetime. */
  date: string;
  title: string;
  author?: string;
  /** Post body (text blocks), or the summary when the post has no text block. */
  text: string;
  summary?: string;
  images?: number;
  recipients?: string;
  comments: number;
}
export interface Booking {
  title: string;
  description?: string;
  slots: { start: string; end?: string; status: "available" | "booked" | "closed" | "unknown" }[];
  /** Label/value pairs shown beside the booking (e.g. status), as the page words them. */
  info?: Record<string, string>;
}
export interface PortalFile {
  name: string;
  category?: string;
  url: string;
  type: "file" | "link";
}
/** A file attached to a news item. */
export interface NewsAttachment {
  fileId: number;
  name: string;
  /** The portal's word for the kind of file, e.g. "PDF". */
  type: string;
}
/** A file as the portal sent it. */
export interface PortalDownload {
  bytes: Uint8Array;
  /** The answer's Content-Type, when it named one. */
  contentType: string | null;
}

// ----- writes -----

/** An absence report in vendor-neutral terms; dates and times are local wall-clock strings. */
export interface AbsenceNotice {
  studentId: number;
  /** Inclusive, YYYY-MM-DD. */
  startDate: string;
  endDate: string;
  fullDay: boolean;
  /** HH:MM, only when fullDay is false. */
  fromTime?: string;
  toTime?: string;
  reason?: string;
}
/** What the portal answered; the body is passed on as it came. */
export interface AbsenceReceipt {
  status: number;
  response: unknown;
}

// ----- shapes shared with the API portal -----

export interface GuardianChildSchool {
  orgId: number;
  name: string;
  className: string;
}
export interface GuardianChild {
  studentId: number;
  firstName: string;
  lastName: string;
  schools: GuardianChildSchool[];
}
export interface GuardianParent {
  userId: number;
  firstName: string;
  lastName: string;
  children: GuardianChild[];
}

// ----- errors -----

import { AgentError } from "../errors/index.js";

/** Kept for callers that embed the install instruction in their own text. */
export const BROWSER_INSTALL_HINT =
  'This needs the headless browser: run "schoolsoft-agent browser install" once (downloads Chromium), or point SCHOOLSOFT_BROWSER_CDP at a CDP endpoint.';

/** A GDPR-gated capability was requested without a web-login session. */
export class WebLoginRequiredError extends AgentError {
  constructor(capability: string) {
    super({
      kind: "not_authenticated",
      key: "web_login_required",
      params: { what: capability },
      hint: "login_web",
    });
  }
}

/** A browser-only capability was requested but no browser session is available. */
export class BrowserRequiredError extends AgentError {
  constructor(capability: string, reason?: string) {
    super({
      kind: "not_available",
      key: "browser_required",
      params: { what: capability, reason },
      hint: "browser_install",
    });
  }
}

/** The page redirected to SchoolSoft's "log in again" gate (GDPR-protected content). */
export class PortalGatedError extends AgentError {
  constructor(page: string) {
    super({ kind: "not_authenticated", key: "portal_gated", params: { page }, hint: "login_web" });
  }
}

/** The page redirected to the login page: the cookie session is gone. */
export class SessionLostError extends AgentError {
  readonly web: boolean;
  /** `idleMinutes`: how long the web session had gone unused, when the session history knows. */
  constructor(page: string, web = false, idleMinutes?: number) {
    super({
      kind: "not_authenticated",
      key: !web
        ? "app_session_lost"
        : idleMinutes === undefined
          ? "web_session_lost"
          : "web_session_lost_after",
      params: { page, minutes: idleMinutes },
      hint: web ? "login_web" : "login",
    });
    this.web = web;
  }
}

export class CapabilityNotSupportedError extends AgentError {
  constructor(capability: string, provider: string) {
    super({
      kind: "not_available",
      key: "capability_not_supported",
      params: { what: capability, provider },
    });
  }
}
