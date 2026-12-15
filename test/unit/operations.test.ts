/**
 * Operations run directly against a real SessionManager with fakes —
 * the surface-independent contract every adapter relies on.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { getOperation, NotAuthenticatedError, type Operation } from "../../src/core/index.js";
import { makeContext } from "../helpers/fakes.js";
import { isoWeekDate } from "../../src/core/domain/time.js";

const op = (name: string) => getOperation(name) as Operation;
const run = (
  name: string,
  ctx: Parameters<Operation["run"]>[0],
  args: Record<string, unknown> = {},
) => op(name).run(ctx, args as never) as Promise<Record<string, any>>;

test("read operations before login throw NotAuthenticatedError", async () => {
  const { ctx } = makeContext();
  await assert.rejects(run("get_schedule", ctx), NotAuthenticatedError);
  const status = await run("auth_status", ctx);
  assert.equal(status.authenticated, false);
  assert.match(status.reason, /Not logged in/);
});

test("login → schedule defaults to the child in focus", async () => {
  const { ctx } = makeContext();
  const login = await run("login", ctx);
  assert.equal(login.status, "logged_in");
  const s = await run("get_schedule", ctx, { week: 35 });
  assert.equal(s.week, 35);
  assert.deepEqual(s.child, { id: 100, firstName: "Ett" });
  assert.equal(s.lessons[0].title, "Matematik");
});

test("child_id switches focus, list_children reflects it, unknown ids are rejected before any side effect", async () => {
  const { ctx, strategy } = makeContext();
  await run("login", ctx);
  const s = await run("get_schedule", ctx, { child_id: 101 });
  assert.equal(s.child.id, 101);
  const kids = await run("list_children", ctx);
  assert.equal(kids.children.length, 2);
  assert.equal(kids.childInFocus, 101);
  await assert.rejects(run("get_lunch_menu", ctx, { child_id: 999 }), /No child with id 999/);
  assert.equal(strategy.context?.childInFocus, 101, "focus unchanged after rejection");
});

test("lunch, assignments, assignment detail, news carry the child and pass ids through", async () => {
  const { ctx } = makeContext();
  await run("login", ctx);
  const lunch = await run("get_lunch_menu", ctx, { week: 37 });
  assert.equal(lunch.week, 37);
  assert.deepEqual(lunch.days[0].dishes, [{ kind: "Lunch", description: "Spagetti" }]);
  assert.equal(lunch.days[0].date, isoWeekDate(lunch.year, 37, 5));
  const a = await run("get_assignments", ctx, { week: 37, year: 2026 });
  assert.deepEqual(a.assignments, [{ id: 7, title: "Läxa" }]);
  const d = await run("get_assignment_detail", ctx, { id: 7 });
  assert.equal(d.assignment.view.id, 7);
  const n = await run("get_news", ctx, { limit: 1 });
  assert.equal(n.news.length, 1);
});

test("messages: unread filter, limit, single fetch", async () => {
  const { ctx } = makeContext();
  await run("login", ctx);
  assert.equal((await run("get_messages", ctx)).messages.length, 2);
  assert.deepEqual(
    (await run("get_messages", ctx, { unread_only: true })).messages.map((m: any) => m.id),
    [5],
  );
  assert.equal((await run("get_messages", ctx, { limit: 1 })).messages.length, 1);
  assert.equal((await run("get_message", ctx, { id: 5 })).message.message, "Full text");
});

test("auth_status after login reports children; logout invalidates", async () => {
  const { ctx } = makeContext();
  await run("login", ctx);
  const st = await run("auth_status", ctx);
  assert.equal(st.authenticated, true);
  assert.equal(st.school, "testskola");
  assert.equal(st.children.length, 2);
  assert.deepEqual(await run("logout", ctx), { status: "logged_out" });
  await assert.rejects(run("get_news", ctx), NotAuthenticatedError);
});

test("find_school works without a session and uses the config dir cache", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { writeFileSync } = await import("node:fs");
  const configDir = mkdtempSync(join(tmpdir(), "cfg-"));
  writeFileSync(
    join(configDir, "schools.json"),
    JSON.stringify({
      fetchedAt: Date.now(),
      schools: [{ name: "Täby kommun - Rösjöskolan", slug: "taby", orgId: 20 }],
    }),
  );
  const { ctx } = makeContext({ config: { configDir } });
  const r = await run("find_school", ctx, { query: "rösjö" });
  assert.equal(r.schools[0].slug, "taby");
  assert.equal(op("find_school").annotations.requiresAuth, false);
});

test("browser-backed and web-gated operations return the child plus the portal page", async () => {
  const { ctx } = makeContext();
  await run("login", ctx);
  for (const [name, key] of [
    ["get_subject_rooms", "subjects"],
    ["get_bookings", "bookings"],
    ["get_files", "files"],
    ["get_grades", "page"],
    ["get_student_documents", "page"],
    ["get_unreported_absence", "page"],
    ["get_attendance_report", "page"],
    ["get_grade_prognosis", "reconciliationDates"],
  ] as const) {
    const r = await run(name, ctx);
    assert.ok(r.child, `${name} names the child`);
    assert.ok(key in r, `${name} returns ${key}: ${Object.keys(r)}`);
  }
  const crit = await run("get_assessment_criteria", ctx, { subject: "Bild" });
  assert.equal(crit.page.title, "Kriterier Bild");
});

test("get_news_item: the item in full for the child, by its id", async () => {
  const { ctx } = makeContext();
  await run("login", ctx);
  const r = await run("get_news_item", ctx, { news_id: 528556 });
  assert.ok(r.child, "names the child");
  assert.equal(r.news.id, 528556);
  assert.deepEqual(r.news.attachments, [{ fileId: 688790, name: "Vecka 50.pdf", type: "PDF" }]);
});

test("save_news_attachments: one news item's files saved privately in the download folder", async () => {
  const { mkdtempSync, readFileSync, statSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const downloadDir = join(mkdtempSync(join(tmpdir(), "ss-save-")), "downloads");
  const { ctx } = makeContext({ config: { downloadDir } });
  await run("login", ctx);
  const r = await run("save_news_attachments", ctx, { news_id: 528556 });
  const dir = join(downloadDir, "news-528556");
  assert.deepEqual(r.saved, [
    {
      newsId: 528556,
      fileId: 688790,
      name: "Vecka 50.pdf",
      path: join(dir, "Vecka 50.pdf"),
      bytes: "%PDF 528556/688790".length,
      contentType: "application/pdf",
    },
    {
      newsId: 528556,
      fileId: 688791,
      name: "Matsedel.pdf",
      path: join(dir, "Matsedel.pdf"),
      bytes: "%PDF 528556/688791".length,
      contentType: "application/pdf",
    },
  ]);
  assert.equal(readFileSync(join(dir, "Vecka 50.pdf"), "utf8"), "%PDF 528556/688790");
  if (process.platform !== "win32") {
    assert.equal(statSync(join(dir, "Vecka 50.pdf")).mode & 0o777, 0o600, "only the user");
    assert.equal(statSync(downloadDir).mode & 0o777, 0o700);
  }
  const one = await run("save_news_attachments", ctx, { news_id: 528556, name: "Vecka 50.pdf" });
  assert.deepEqual(
    one.saved.map((s: { fileId: number }) => s.fileId),
    [688790],
    "name picks one; saved again, the same file is replaced",
  );

  for (const args of [{ news_id: 1 }, { news_id: 528556, name: "Annan.pdf" }])
    await assert.rejects(
      run("save_news_attachments", ctx, args),
      (e: Error & { key?: string; kind?: string }) =>
        e.key === "news_attachment_not_found" && e.kind === "input",
    );
  await assert.rejects(
    run("save_news_attachments", ctx, { news_id: 1 }),
    /News item 1 has no attachment\./,
  );
  await assert.rejects(
    run("save_news_attachments", ctx, { news_id: 1, name: "x.pdf" }),
    /no attachment named "x\.pdf"/,
  );
});

test("save_news_attachments: unsafe and repeated names stay inside the item's folder", async () => {
  const { mkdtempSync, readdirSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fakePortal } = await import("../helpers/fakes.js");
  const downloadDir = mkdtempSync(join(tmpdir(), "ss-save-"));
  const { ctx } = makeContext({
    config: { downloadDir },
    portal: {
      ...fakePortal,
      getNewsAttachments: async () => [
        { fileId: 1, name: "../../etc/passwd", type: "" },
        { fileId: 2, name: "Soc för ...pdf", type: "PDF" },
        { fileId: 3, name: "Soc för ...pdf", type: "PDF" },
        { fileId: 4, name: " .. ", type: "" },
      ],
    } as never,
  });
  await run("login", ctx);
  const r = await run("save_news_attachments", ctx, { news_id: 7 });
  const dir = join(downloadDir, "news-7");
  assert.deepEqual(
    r.saved.map((s: { path: string }) => s.path),
    [
      join(dir, "_.._etc_passwd"),
      join(dir, "Soc för ...pdf"),
      join(dir, "2-Soc för ...pdf"),
      join(dir, "attachment"),
    ],
  );
  assert.equal(readdirSync(dir).length, 4);
});

test("safeFileName: separators, reserved and control characters, edges and length", async () => {
  const { safeFileName } = await import("../../src/core/operations/save-news-attachments.js");
  assert.equal(safeFileName("Vecka 50.pdf"), "Vecka 50.pdf");
  assert.equal(safeFileName('a/b\\c:d*e?f"g<h>i|j\u0001k\u007f'), "a_b_c_d_e_f_g_h_i_j_k_");
  assert.equal(safeFileName("..hidden. "), "hidden");
  assert.equal(safeFileName("x".repeat(200)).length, 120);
  assert.equal(safeFileName("..."), "attachment");
});

test("get_assignments around New Year: the default year is the week's own, not the calendar year", async (t) => {
  const { ctx } = makeContext();
  await run("login", ctx);
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 2, 12) });
  // Saturday 2 January 2027 lies in ISO week 53 of 2026.
  const first = await run("get_assignments", ctx);
  assert.deepEqual([first.week, first.year], [53, 2026]);
  t.mock.timers.setTime(Date.UTC(2025, 11, 30, 12));
  // Tuesday 30 December 2025 lies in ISO week 1 of 2026.
  const last = await run("get_assignments", ctx);
  assert.deepEqual([last.week, last.year], [1, 2026]);
  const asked = await run("get_assignments", ctx, { week: 2 });
  assert.deepEqual([asked.week, asked.year], [2, 2026], "a week alone means the one nearest today");
  const explicit = await run("get_assignments", ctx, { week: 53, year: 2020 });
  assert.deepEqual(
    [explicit.week, explicit.year],
    [53, 2020],
    "an explicit year is taken as given",
  );
});

test("defaults and explicit inputs: activity log limit, assignments week/year, lunch week, news limit, contacts", async () => {
  const { ctx } = makeContext();
  await run("login", ctx);
  assert.ok(Array.isArray((await run("get_activity_log", ctx)).entries));
  const a = await run("get_assignments", ctx);
  assert.ok(Array.isArray(a.assignments));
  const l = await run("get_lunch_menu", ctx, { week: 40 });
  assert.equal(l.week, 40);
  const thisWeek = await run("get_lunch_menu", ctx);
  assert.ok(thisWeek.week >= 1 && thisWeek.week <= 53);
  const n = await run("get_news", ctx);
  assert.equal(n.news.length, 1);
  const c = await run("get_contacts", ctx);
  assert.ok(Array.isArray(c.groups));
});

test("list_children copes with a child without a school; auth_status: cleared store while live, and non-auth errors propagate", async () => {
  const { ctx, store } = makeContext();
  await run("login", ctx);
  const saved = store.load()!;
  store.save({
    ...saved,
    guardian: {
      ...saved.guardian!,
      children: [
        ...saved.guardian!.children,
        { studentId: 7, firstName: "Ny", lastName: "X", schools: [] },
      ],
    },
  });
  const fresh = makeContext({ store });
  await fresh.ctx.manager.ensureSession();
  const kids = await run("list_children", fresh.ctx);
  const ny = kids.children.find((k: { id: number }) => k.id === 7);
  assert.deepEqual(ny, { id: 7, firstName: "Ny", schoolName: null, className: null });
  assert.equal(kids.guardianName, "Test Testsson");

  store.clear();
  const st = await run("auth_status", fresh.ctx);
  assert.equal(st.authenticated, true);
  assert.equal(st.savedAt, undefined);

  const broken = makeContext();
  broken.ctx.manager.ensureSession = async () => {
    throw new Error("disk on fire");
  };
  await assert.rejects(run("auth_status", broken.ctx), /disk on fire/);
});

test("login with background: true returns the URL and auth_status reports the login in progress and its outcome", async () => {
  const { MemoryPendingLoginStore } = await import("../../src/core/index.js");
  const pending = new MemoryPendingLoginStore();
  const { ctx } = makeContext({ pending });
  const before = await run("auth_status", ctx);
  assert.equal(before.loginInProgress, null);
  const started = await run("login", ctx, { background: true });
  assert.equal(started.status, "login_started");
  assert.match(started.next, /auth_status/);
  await new Promise((r) => setImmediate(r));
  const after = await run("auth_status", ctx);
  assert.equal(after.authenticated, true);
  assert.equal(after.loginInProgress, null, "the fake login finished at once");
  pending.write({ state: "failed", startedAt: Date.now(), error: "cancelled" });
  const failed = await run("auth_status", ctx);
  assert.equal(failed.loginInProgress.state, "failed");
  assert.equal(failed.loginInProgress.error, "cancelled");
});

test("isoWeek treats Sunday as the last day of its week", async () => {
  const { isoWeek } = await import("../../src/core/operations/_shared.js");
  assert.equal(isoWeek(new Date("2026-09-06T12:00:00Z")), 36, "Sunday 2026-09-06 is still week 36");
  assert.equal(isoWeek(new Date("2026-09-07T12:00:00Z")), 37);
});
