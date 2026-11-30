import test from "node:test";
import assert from "node:assert/strict";
import { seed } from "../src/data.js";
import {
  createStore,
  migrateV2,
  seedDatabase,
  validateStoreDatabase,
  STORAGE_KEY,
  LEGACY_STORAGE_KEY,
  TEAM_COLORS,
} from "../src/store.js";

const memoryStorage = (initial = {}) => {
  const items = { ...initial };
  return {
    items,
    getItem: (key) => items[key] ?? null,
    setItem: (key, value) => {
      items[key] = String(value);
    },
  };
};
const student = (over = {}) => ({
  name: "New Person",
  email: "new.person@example.com",
  voucher: "Cyber Defense FY26",
  ...over,
});

test("v2 migration produces one person per email and keeps both roles", () => {
  const v2 = seed();
  const data = migrateV2(v2);
  const emails = data.people.map((p) => p.email);
  assert.equal(new Set(emails).size, emails.length);
  assert.equal(data.people.length, v2.users.length - 2);
  const ada = data.people.find((p) => p.email === "ada.whitfield@example.com");
  assert.ok(ada.portal && ada.student);
  assert.equal(ada.portal.role, "Admin");
  assert.equal(data.people.filter((p) => p.portal).length, 9);
  assert.equal(data.people.filter((p) => p.student).length, 14);
  assert.equal(validateStoreDatabase(data), data);
});

test("migration turns names into ids and preserves legacy activity as events", () => {
  const v2 = seed();
  v2.activity.push({
    id: "a1",
    message: "Old note",
    time: "2026-10-01T09:00:00.000Z",
  });
  const data = migrateV2(v2);
  assert.ok(data.vouchers.every((v) => v.id && v.adminGroupIds.length));
  const portal = data.people.find((p) => p.portal).portal;
  assert.ok(
    portal.voucherIds.every((id) => data.vouchers.some((v) => v.id === id)),
  );
  const legacy = data.events.find((event) => event.action === "legacy.note");
  assert.equal(legacy.legacyMessage, "Old note");
});

test("a v2 snapshot in browser storage is migrated and saved under the v3 key", () => {
  const storage = memoryStorage({
    [LEGACY_STORAGE_KEY]: JSON.stringify(seed()),
  });
  const store = createStore({ storage });
  assert.equal(store.snapshot().version, 3);
  assert.equal(JSON.parse(storage.items[STORAGE_KEY]).version, 3);
});

test("the legacy view keeps the flat shape the screens read", () => {
  const view = createStore().view();
  assert.equal(view.users.filter((u) => u.type === "portal").length, 9);
  assert.equal(view.users.filter((u) => u.type === "student").length, 14);
  assert.ok(view.users.every((u) => /--(portal|student)$/.test(u.id)));
  assert.ok(
    view.users
      .filter((u) => u.type === "student")
      .every(
        (u) =>
          u.vouchers.length === 1 &&
          u.groups.length <= 1 &&
          u.teams.length <= 1,
      ),
  );
});

test("adding a student with an existing portal email attaches a role to the same person", () => {
  const store = createStore();
  const before = store.snapshot().people.length;
  const marcus = store
    .snapshot()
    .people.find((p) => p.email === "marcus.okonjo@example.com");
  assert.ok(marcus.portal && !marcus.student);
  store.addStudent(
    student({ name: "Ignored", email: "marcus.okonjo@example.com" }),
  );
  const after = store.snapshot();
  assert.equal(after.people.length, before);
  const updated = after.people.find((p) => p.id === marcus.id);
  assert.ok(updated.student);
  assert.equal(updated.name, marcus.name);
});

test("duplicate roles for one email are rejected", () => {
  const store = createStore();
  store.addStudent(student());
  assert.throws(() => store.addStudent(student()), /already a student/);
});

test("role rules: students need a voucher, Limited Admins have one voucher, groups must be covered", () => {
  const store = createStore();
  assert.throws(() => store.addStudent(student({ voucher: "" })), /voucher/);
  assert.throws(
    () =>
      store.addStudent(
        student({ voucher: "Offensive Ops FY26", group: "APAC Operations" }),
      ),
    /not covered|invalid/i,
  );
  assert.throws(
    () =>
      store.invitePortalUser({
        name: "Lim Ited",
        email: "lim.ited@example.com",
        role: "Limited Admin",
        vouchers: ["Cyber Defense FY26", "Cloud Security FY26"],
        groups: ["Federal Division"],
        teams: [],
      }),
    /invalid portal access/,
  );
});

test("a failed command leaves the database unchanged", () => {
  const store = createStore();
  const before = JSON.stringify(store.snapshot());
  assert.throws(() =>
    store.addStudents([
      student(),
      student({ email: "second@example.com", voucher: "" }),
    ]),
  );
  assert.equal(JSON.stringify(store.snapshot()), before);
});

test("archiving keeps the record but hides it from lists", () => {
  const store = createStore();
  const target = store
    .view()
    .users.find((u) => u.type === "student" && !store.getPerson(u.id).portal);
  store.archivePerson(target.id);
  const snap = store.snapshot();
  assert.ok(snap.people.find((p) => p.id === target.personId).archivedAt);
  assert.ok(!store.listStudents().some((p) => p.id === target.personId));
  assert.ok(!store.view().users.some((u) => u.personId === target.personId));
});

test("archiving a dual-role person hides both role rows", () => {
  const store = createStore();
  const ada = store
    .view()
    .users.filter((u) => u.email === "ada.whitfield@example.com");
  assert.equal(ada.length, 2);
  store.archivePerson(ada.find((u) => u.type === "student").id);
  const left = store
    .view()
    .users.filter((u) => u.email === "ada.whitfield@example.com");
  assert.deepEqual(left, []);
});

test("profile details update shared fields and write structured events", () => {
  const store = createStore();
  const person = store
    .snapshot()
    .people.find(
      (candidate) => candidate.email === "marcus.okonjo@example.com",
    );
  const before = store.snapshot().events.length;
  store.updatePersonDetails(person.id, {
    name: "Marcus Okonjo-Smith",
    email: person.email,
    workRole: "Security Director",
  });
  const snapshot = store.snapshot();
  const updated = snapshot.people.find(
    (candidate) => candidate.id === person.id,
  );
  assert.equal(updated.name, "Marcus Okonjo-Smith");
  assert.equal(updated.workRole, "Security Director");
  assert.equal(snapshot.events.length, before + 2);
  assert.ok(
    snapshot.events
      .slice(0, 2)
      .every(
        (event) =>
          event.action === "person.details_updated" &&
          event.subjectId === person.id &&
          event.via === "profile",
      ),
  );
});

test("profile role removal preserves a second role and archives a roleless person", () => {
  const store = createStore();
  const dual = store
    .snapshot()
    .people.find((person) => person.portal && person.student);
  store.removeStudent(dual.id);
  let snapshot = store.snapshot();
  let updated = snapshot.people.find((person) => person.id === dual.id);
  assert.ok(updated.portal);
  assert.equal(updated.student, undefined);
  assert.equal(updated.archivedAt, undefined);
  assert.equal(snapshot.events[0].action, "student.removed");

  const studentOnly = snapshot.people.find(
    (person) => person.student && !person.portal,
  );
  store.removeStudent(studentOnly.id);
  snapshot = store.snapshot();
  updated = snapshot.people.find((person) => person.id === studentOnly.id);
  assert.equal(updated.student, undefined);
  assert.ok(updated.archivedAt);
  assert.ok(!store.view().users.some((row) => row.personId === studentOnly.id));
});

test("the signed-in person cannot remove their own portal access", () => {
  const store = createStore();
  const actorId = store.snapshot().session.actorId;
  assert.throws(
    () => store.removePortalAccess(actorId),
    /another administrator/,
  );
  assert.ok(store.getPerson(actorId).portal);
});

test("status, bulk status, team and CSV commands persist", () => {
  const storage = memoryStorage();
  const store = createStore({ storage });
  const row = store
    .view()
    .users.find((u) => u.type === "student" && u.status === "Pending invite");
  store.changeStatus(row.id, "Active");
  assert.equal(
    store.view().users.find((u) => u.id === row.id).status,
    "Active",
  );
  store.createTeam("Incident Response");
  assert.throws(() => store.createTeam("incident response"), /unique/);
  const ids = store.addStudents([
    student(),
    student({ email: "two@example.com", team: "Incident Response" }),
  ]);
  assert.equal(ids.length, 2);
  store.commitCsvImport([student({ email: "three@example.com" })]);
  const reloaded = createStore({ storage });
  assert.equal(
    reloaded.snapshot().people.length,
    store.snapshot().people.length,
  );
  assert.ok(
    reloaded
      .view()
      .users.some(
        (u) =>
          u.email === "two@example.com" && u.teams[0] === "Incident Response",
      ),
  );
});

test("team lookups separate members from access", () => {
  const store = createStore();
  const team = store.snapshot().teams[0];
  assert.ok(
    store.peopleInTeam(team.id).every((p) => p.student.teamId === team.id),
  );
  assert.ok(
    store
      .peopleWithTeamAccess(team.id)
      .every((p) => p.portal.teamIds.includes(team.id)),
  );
});

test("snapshots export and import round-trip", () => {
  const a = createStore();
  a.addStudent(student());
  const b = createStore();
  b.replaceDatabase(a.snapshot());
  assert.deepEqual(b.snapshot(), a.snapshot());
  assert.throws(
    () => b.replaceDatabase({ version: 3, people: [] }),
    /valid prototype/,
  );
});

test("storage failures surface as a storage error and leave data intact", () => {
  const storage = memoryStorage();
  const store = createStore({ storage });
  storage.setItem = () => {
    throw new Error("quota");
  };
  assert.throws(
    () => store.createTeam("Blocked"),
    (e) => e.code === "storage",
  );
  assert.ok(!store.snapshot().teams.some((t) => t.name === "Blocked"));
});

test("seed database validates", () => {
  assert.equal(seedDatabase().version, 3);
});

test("updateTeam renames and describes a team, logging each change", () => {
  const store = createStore();
  const team = store.snapshot().teams.find((t) => t.name === "Cloud Platform");
  store.updateTeam(team.id, { name: "Cloud Engineering", description: "Builds the cloud" });
  const after = store.snapshot().teams.find((t) => t.id === team.id);
  assert.equal(after.name, "Cloud Engineering");
  assert.equal(after.description, "Builds the cloud");
  const actions = store.snapshot().events.slice(0, 2).map((e) => e.action);
  assert.deepEqual(actions.sort(), ["team.description_changed", "team.renamed"]);
  assert.throws(() => store.updateTeam(team.id, { name: "Security Operations" }), /already has that name/);
});

test("deleteTeam needs an empty team and removes portal access to it", () => {
  const store = createStore();
  const team = store.snapshot().teams.find((t) => t.name === "Security Operations");
  assert.ok(store.peopleInTeam(team.id).length > 0);
  assert.throws(() => store.deleteTeam(team.id), /Move this team's members/);
  const members = store.view().users.filter((u) => u.type === "student" && u.teams.includes(team.name));
  store.bulk("team", members.map((u) => u.id), { team: "" });
  const lost = store.deleteTeam(team.id);
  assert.ok(lost > 0);
  assert.ok(!store.snapshot().teams.some((t) => t.id === team.id));
  assert.ok(store.snapshot().people.every((p) => !p.portal?.teamIds?.includes(team.id)));
  assert.equal(store.snapshot().events[0].action, "team.deleted");
});

test("createTeam keeps a description", () => {
  const store = createStore();
  const id = store.createTeam("Red Team", "Offensive exercises");
  assert.equal(store.snapshot().teams.find((t) => t.id === id).description, "Offensive exercises");
});

test("teams get a color: seeded, new, chosen, changed and backfilled", () => {
  const keys = TEAM_COLORS.map((c) => c.key);
  const seeded = seedDatabase();
  assert.ok(seeded.teams.every((t) => keys.includes(t.color)), "every seeded team has a palette color");
  assert.equal(new Set(seeded.teams.map((t) => t.color)).size, Math.min(seeded.teams.length, keys.length), "seeded teams differ");

  const store = createStore({ storage: memoryStorage() });
  const auto = store.createTeam("Incident Response");
  const used = store.snapshot().teams.filter((t) => t.id !== auto).map((t) => t.color);
  const autoColor = store.snapshot().teams.find((t) => t.id === auto).color;
  assert.ok(keys.includes(autoColor));
  if (used.length < keys.length) assert.ok(!used.includes(autoColor), "a new team gets an unused color while one is free");
  const picked = store.createTeam("Blue Team", "", "violet");
  assert.equal(store.snapshot().teams.find((t) => t.id === picked).color, "violet");
  const odd = store.createTeam("Red Team", "", "not-a-color");
  assert.ok(keys.includes(store.snapshot().teams.find((t) => t.id === odd).color), "an unknown color falls back to the palette");
  store.updateTeam(picked, { color: "amber" });
  assert.equal(store.snapshot().teams.find((t) => t.id === picked).color, "amber");
  store.updateTeam(picked, { color: "neon" });
  assert.equal(store.snapshot().teams.find((t) => t.id === picked).color, "amber", "an unknown color is ignored");

  const old = structuredClone(seeded);
  old.teams.forEach((t) => delete t.color);
  const back = createStore({ initialData: old }).snapshot();
  assert.ok(back.teams.every((t) => keys.includes(t.color)), "teams saved before colors get one on load");
});

test("every team color passes WCAG AA for its initials", () => {
  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const c of TEAM_COLORS) {
    const [a, b] = [lum(c.bg), lum(c.ink)].sort((x, y) => y - x);
    assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${c.label} contrast`);
  }
});
