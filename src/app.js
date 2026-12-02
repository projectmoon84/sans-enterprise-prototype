import {
  GROUPS,
  TEAMS,
  VOUCHERS,
  ROLES,
  VOUCHER_GROUPS,
  groupsForVouchers,
  uid,
  parseCSV,
  validateCandidate,
} from "./data.js";
import { createStore, normaliseDatabase, STORAGE_KEY } from "./store.js";
import { describeEvent, recordedLabel } from "./activity.js";
const KEY = STORAGE_KEY;
const $ = (s) => document.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
// Material Symbols (Outlined, weight 300) — codepoints for the icons this prototype uses. The font is a trimmed copy in src/fonts.
const MS = {
  account_balance: "e84f",
  add: "e145",
  arrow_downward: "e5db",
  arrow_drop_down: "e5c5",
  arrow_forward: "e5c8",
  auto_stories: "e666",
  check: "e5ca",
  check_circle: "e86c",
  chevron_left: "e408",
  close: "e14c",
  database: "f20e",
  delete: "e872",
  download: "e171",
  edit: "e150",
  error: "e000",
  expand_less: "e5ce",
  expand_more: "e5cf",
  filter_alt: "ef4f",
  grid_view: "e9b0",
  group: "e7ef",
  groups: "f233",
  help: "e887",
  home: "e88a",
  info: "e88e",
  insert_chart: "e24b",
  insights: "f092",
  local_library: "e54b",
  mail: "e0be",
  menu: "e5d2",
  more_vert: "e5d4",
  person: "e7fd",
  refresh: "e5d5",
  schedule: "e192",
  school: "e80c",
  search: "e8b6",
  upload: "e2c6",
};
// Older short names used across the code, mapped to Material Symbols names.
const ICON_ALIAS = {
  users: "group",
  book: "local_library",
  building: "account_balance",
  grid: "grid_view",
  plus: "add",
  chevron: "expand_more",
  arrow: "arrow_forward",
  back: "chevron_left",
  trash: "delete",
  clock: "schedule",
  filter: "filter_alt",
};
const icon = (name) => {
  const n = ICON_ALIAS[name] || name;
  return `<span class="ms" data-icon="${n}" aria-hidden="true">&#x${MS[n] || MS.help};</span>`;
};
const btn = (label, action, kind = "", extra = "") =>
  `<button class="button ${kind}" data-action="${action}" ${extra}>${label}</button>`;
// Some stored values, such as statuses, are in sentence case. Show them in the client's title case.
const DISPLAY_LABELS = { "Pending invite": "Pending Invite", "Needs voucher": "Needs Voucher" };
const shown = (value) => DISPLAY_LABELS[value] || value;
const opts = (arr, value = "", blank = "Choose") =>
  `<option value="">${blank}</option>` +
  arr
    .map((x) => `<option value="${esc(x)}" ${x === value ? "selected" : ""}>${esc(shown(x))}</option>`)
    .join("");
let store,
  db,
  storageError = "";
try {
  store = createStore({ storage: localStorage });
} catch (e) {
  store = createStore();
  storageError =
    "Saved data could not be loaded. A temporary demo is open; export your changes before closing.";
}
db = store.view();
const state = {
  view: "portal",
  search: "",
  role: "",
  status: "",
  team: "",
  menu: false,
  drafts: [],
  portal: {},
  staged: [],
  modal: null,
  editing: null,
};
let toastTimer;
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").classList.remove("visible"), 4200);
}
// Every data change goes through a store command. Screens read `db`, a flat
// view of the store that is rebuilt after each change.
function dispatch(command, message) {
  try {
    command(store);
  } catch (e) {
    if (e.code !== "storage") throw e;
    toast(
      "Changes could not be saved. Allow browser storage or export your data.",
    );
    return false;
  }
  storageError = "";
  db = store.view();
  if (message) toast(message);
  render();
  return true;
}
function initial(name) {
  return name
    .split(/\s+/)
    .map((s) => s[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}
function labelStatus(s) {
  return `<span class="badge ${s === "Pending invite" ? "pending" : s === "Suspended" ? "suspended" : s === "Needs voucher" ? "needs-voucher" : ""}">${esc(shown(s))}</span>`;
}
function navigate(view) {
  state.view = view;
  state.search = "";
  state.role = "";
  state.status = "";
  state.team = "";
  state.menu = false;
  render();
  window.scrollTo(0, 0);
}
function nav(label, view, ico, sub = false) {
  return `<button class="nav-btn ${sub ? "sub" : ""} ${state.view === view ? "active" : ""}" data-action="navigate" data-view="${view}" ${state.view === view ? 'aria-current="page"' : ""}>${sub ? "" : icon(ico)}${label}</button>`;
}
function render() {
  const focus = document.activeElement?.id,
    position = document.activeElement?.selectionStart;
  $("#app").innerHTML =
    `<header class="topbar"><button class="icon-btn mobile-menu" data-action="mobile-menu" aria-label="Toggle navigation">${icon("menu")}</button><div class="logo" aria-label="SANS">SANS</div><span class="org">Organization Name</span><div class="right"><span class="demo-label"><span class="dot"></span>Interactive prototype</span>${btn(icon("database") + "Demo Data", "data")}<span class="avatar" title="Demo administrator">MS</span></div></header><aside class="sidebar" aria-label="Main navigation">${nav("Home", "home", "home")}${nav("Learning", "learning", "book")}${nav("Account & Finance", "finance", "building")}<div class="nav-divider"></div><div class="nav-section">ADMIN</div><div class="nav-btn">${icon("users")}People</div>${nav("Portal Users", "portal", "", true)}${nav("Students", "students", "", true)}<div class="nav-divider"></div><div class="nav-section">GROUPS</div>${nav("Admin Groups", "groups", "grid")}${nav("Teams", "teams", "users")}<div class="sidebar-bottom">${nav("Help & Support", "help", "help")}<div class="sidebar-note">Demo environment<br>Changes stay in this browser.</div></div></aside><main class="page" id="main">${storageError ? `<div class="note warning">${icon("info")}${esc(storageError)}</div>` : ""}${content()}</main>`;
  if (focus && document.getElementById(focus)) {
    const el = document.getElementById(focus);
    el.focus();
    if (typeof position === "number" && el.setSelectionRange)
      el.setSelectionRange(position, position);
  }
}
function content() {
  if (state.view === "home") return home();
  if (state.view === "import") return importView();
  if (["teams", "groups"].includes(state.view)) return directory();
  if (["help", "learning", "finance"].includes(state.view))
    return supportingView();
  return peopleView();
}
// Breadcrumb trail shown above a page in place of a back button. `items` runs from the top of the trail to the
// current page: every item but the last takes an `action` (and optional `attrs`) and is a button back to that
// step; the last is the current page. Callers build the trail from where the person came from, not a fixed path.
// On narrow screens the CSS shrinks it to a single "‹ Parent" link.
function breadcrumb(items) {
  const last = items.length - 1;
  return `<nav class="breadcrumb" aria-label="Breadcrumb" data-spec="nav.breadcrumb" data-spec-label="Breadcrumb"><ol>${items
    .map((item, i) =>
      i === last
        ? `<li class="breadcrumb-current"><span aria-current="page" title="${esc(item.label)}">${esc(item.label)}</span></li>`
        : `<li${i === last - 1 ? ' class="breadcrumb-parent"' : ""}><button type="button" class="breadcrumb-link" data-action="${item.action}" ${item.attrs || ""} title="${esc(item.label)}">${icon("back")}<span>${esc(item.label)}</span></button><span class="breadcrumb-sep" aria-hidden="true">/</span></li>`,
    )
    .join("")}</ol></nav>`;
}
function heading(title, description, actions = "", eyebrow = "People") {
  return `<div class="page-head"><div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p class="muted">${description}</p></div><div class="head-actions">${actions}</div></div>`;
}
// Sticky page header actions (see heading() in fidelity.js, the header every page uses). Once a sticky
// header scrolls under the top bar, a slim bar with the page title slides in beneath it and the header's
// own action buttons pin into it. They're the same elements, so label, style and focus order don't change.
function syncPageBar() {
  const root = document.documentElement;
  const head = document.querySelector(".page-head.has-sticky-actions");
  const topbar = document.querySelector(".topbar");
  const main = document.querySelector("main.page");
  if (!head || !topbar || !main) {
    root.classList.remove("page-bar-on");
    return;
  }
  const top = topbar.getBoundingClientRect().bottom;
  const box = main.getBoundingClientRect();
  root.style.setProperty("--bar-top", `${top}px`);
  root.style.setProperty("--bar-left", `${box.left}px`);
  root.style.setProperty("--bar-pad", getComputedStyle(main).paddingRight);
  const r = head.getBoundingClientRect();
  const on = r.top + r.height / 2 < top; // the buttons have gone under the top bar
  // Keep the header's height while its buttons are pinned, so nothing below it moves.
  if (on && !head.style.minHeight) head.style.minHeight = `${head.offsetHeight}px`;
  head.classList.toggle("is-stuck", on);
  root.classList.toggle("page-bar-on", on);
}
window.addEventListener("scroll", syncPageBar, { passive: true });
window.addEventListener("resize", syncPageBar);
function peopleView() {
  const portal = state.view === "portal",
    type = portal ? "portal" : "student";
  const all = db.users.filter((u) => u.type === type);
  const users = all.filter(
    (u) =>
      (u.name + " " + u.email)
        .toLowerCase()
        .includes(state.search.toLowerCase()) &&
      (!state.role || u.role === state.role) &&
      (!state.status || u.status === state.status) &&
      (!state.team || u.teams.includes(state.team)),
  );
  const actions = portal
    ? btn(icon("plus") + "Invite Portal User", "invite", "primary")
    : `<div class="menu-anchor">${btn("Add Students" + icon("chevron"), "student-menu", "primary", 'aria-expanded="' + state.menu + '"')}${state.menu ? `<div class="dropdown-menu"> <button data-action="add-student">${icon("users")} &nbsp; Individuals</button><button data-action="upload">${icon("upload")} &nbsp; Upload a CSV</button></div>` : ""}</div>`;
  return (
    heading(
      portal ? "Portal Users" : "Students",
      portal
        ? `${all.length} people can access this portal.`
        : "Manage training records. Students do not have access to this portal.",
      actions,
    ) +
    `<section class="card" aria-label="${portal ? "Portal Users" : "Students"} list"><div class="toolbar">${btn(icon("download") + "Export CSV", "export-csv", "small")}<span class="filter-label">Filter</span>${portal ? `<select id="role-filter" data-filter="role" aria-label="Filter by role">${opts(ROLES, state.role, "All Roles")}</select>` : `<select id="team-filter" data-filter="team" aria-label="Filter by team">${opts(db.teams, state.team, "All Teams")}</select>`}<select id="status-filter" data-filter="status" aria-label="Filter by status">${opts(["Active", "Pending invite", "Suspended"], state.status, "All Statuses")}</select><div class="search">${icon("search")}<input id="people-search" placeholder="Search name or email" aria-label="Search name or email" value="${esc(state.search)}"></div></div><div class="table-wrap"><table><thead><tr><th>Name</th>${portal ? "<th>Access</th>" : "<th>Admin Groups</th><th>Team</th>"}<th>Last Modified</th><th>Status</th><th><span class="secondary">Manage</span></th></tr></thead><tbody>${users.length ? users.map((u) => `<tr><td><div class="person"><span class="initials">${esc(initial(u.name || u.email))}</span><div><div class="person-name">${esc(u.name || u.email)}</div><div class="secondary">${esc(portal ? u.role : u.workRole)}</div><div class="secondary">${esc(u.email)}</div></div></div></td>${portal ? `<td class="scope">${u.vouchers.length} ${u.vouchers.length === 1 ? "Voucher" : "Vouchers"} &bull; ${u.groups.length} Admin ${u.groups.length === 1 ? "Group" : "Groups"} &bull; ${u.teams.length} ${u.teams.length === 1 ? "Team" : "Teams"}<div class="secondary">${esc(u.groups.join(", ") || "No admin groups")}</div></td>` : `<td class="scope">${esc(u.groups.join(", ") || "Unassigned")}</td><td class="scope">${esc(u.teams.join(", ") || "Unassigned")}</td>`}<td><div>Demo administrator</div><div class="secondary">${new Date(u.updatedAt).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}</div></td><td>${labelStatus(u.status)}</td><td><button class="icon-btn" data-action="edit-user" data-id="${esc(u.id)}" aria-label="Edit ${esc(u.name || u.email)}">${icon("edit")}</button></td></tr>`).join("") : `<tr><td colspan="6"><div class="empty">${icon("search")}<h2>No People Found</h2><p>Try another name or clear your filters.</p>${btn("Clear Filters", "clear-filters")}</div></td></tr>`}</tbody></table></div><div class="table-foot"><span>Showing ${users.length} of ${all.length} ${portal ? "portal users" : "students"}</span><span>Saved locally &bull; Demo data</span></div></section>`
  );
}
function home() {
  const portal = db.users.filter((u) => u.type === "portal"),
    students = db.users.filter((u) => u.type === "student");
  return (
    heading(
      "A clear view of your people",
      "Manage access, organize teams, and keep training moving.",
      btn(icon("plus") + "Invite Portal User", "invite", "primary"),
      "Enterprise portal",
    ) +
    `<div class="stats">${[
      [
        "Portal Users",
        portal.length,
        "People with access to the portal",
        "users",
      ],
      [
        "Students",
        students.length,
        "Training records in your organization",
        "book",
      ],
      [
        "Pending Invitations",
        db.users.filter((u) => u.status === "Pending invite").length,
        "Awaiting Acceptance",
        "mail",
      ],
    ]
      .map(
        ([l, n, h, i]) =>
          `<div class="stat"><div class="stat-title">${l}${icon(i)}</div><div class="number">${n}</div><p class="hint">${h}</p></div>`,
      )
      .join(
        "",
      )}</div><div class="overview-grid"><section class="card"><h2>Recent Activity</h2><p class="secondary">Changes Made in This Demo</p>${
      db.events.length
        ? db.events
            .slice(0, 6)
            .map(
              (event) =>
                `<div class="activity-row"><span class="activity-icon">${icon("clock")}</span><div>${describeEvent(event)}<p class="secondary">${recordedLabel(event.at)}</p></div></div>`,
            )
            .join("")
        : `<div class="empty">${icon("clock")}<h2>Your Next Step Starts Here</h2><p>Invite a portal user or add students. Changes will appear in this activity feed.</p></div>`
    }</section><section class="card"><h2>People & Access</h2>${[
      [
        "Manage Portal Users",
        "Control who can sign in and what they can access",
        "portal",
      ],
      [
        "Manage Students",
        "Add and organize people receiving training",
        "students",
      ],
      [
        "Explore Teams",
        "See how people are grouped across your organization",
        "teams",
      ],
    ]
      .map(
        ([t, s, v]) =>
          `<button class="quick-link" data-action="navigate" data-view="${v}"><span><strong>${t}</strong><span class="secondary">${s}</span></span>${icon("arrow")}</button>`,
      )
      .join("")}</section></div>`
  );
}
function directory() {
  const teams = state.view === "teams",
    items = teams ? db.teams : db.groups;
  return (
    heading(
      teams ? "Teams" : "Admin Groups",
      teams
        ? "Organize students around the work they do."
        : "Define the organizational reach of portal access.",
      teams ? btn(icon("plus") + "Create Team", "create-team", "primary") : "",
      "Groups",
    ) +
    `<div class="directory">${items
      .map((name, i) => {
        const members = db.users.filter((u) =>
          (teams ? u.teams : u.groups).includes(name),
        );
        return `<section class="card"><div class="directory-icon">${icon(teams ? "users" : "grid")}</div><h2>${esc(name)}</h2><p>${members.filter((u) => u.type === "student").length} students &bull; ${members.filter((u) => u.type === "portal").length} portal users</p>${btn("View People" + icon("arrow"), "directory-members", "", 'data-name="' + esc(name) + '"')}</section>`;
      })
      .join("")}</div>`
  );
}
function supportingView() {
  if (state.view === "help")
    return (
      heading(
        "Make the Most of This Prototype",
        "A safe place to explore the admin workflows.",
        "",
        "Help & Support",
      ) +
      `<section class="card"><h2>Try the Main Flows</h2><ol class="help-list"><li>Invite a portal user, choose a role and access, confirm, then send.</li><li>Open Students → Add students → Individuals. Add one or several students, review, and send.</li><li>Open Students → Add students → Upload a CSV. Use the sample or upload the template.</li><li>Correct invalid import rows before adding them to your mock database.</li><li>Edit a person to change their details, suspend access, or simulate invitation acceptance.</li></ol><div class="note">${icon("info")}No emails are sent. There is no connection to SANS systems. Records are saved in this browser, and each recipient of the package gets an independent demo.</div>${btn("Manage Demo Data", "data", "primary")}</section>`
    );
  const learning = state.view === "learning";
  return (
    heading(
      learning ? "Learning" : "Account & Finance",
      learning
        ? "Training is managed through your student records."
        : "Demo voucher balances for stakeholder walkthroughs.",
      "",
      learning ? "Training" : "Organization",
    ) +
    `<section class="card"><h2>${learning ? "Training Overview" : "Training Vouchers"}</h2>${learning ? `<p class="muted">This prototype focuses on people and access. Open a student record to view their training voucher and team.</p><br>${btn("View Students", "navigate", "primary", 'data-view="students"')}` : `<div class="table-wrap"><table><thead><tr><th>Voucher</th><th>Assigned Students</th><th>Status</th></tr></thead><tbody>${VOUCHERS.map((v) => `<tr><td>${v}</td><td>${db.users.filter((u) => u.type === "student" && u.vouchers.includes(v)).length}</td><td>${labelStatus("Active")}</td></tr>`).join("")}</tbody></table></div>`}</section>`
  );
}
function openModal(
  title,
  description,
  body,
  footer = "",
  steps = "",
  compact = false,
) {
  const modal = $("#modal");
  modal.className = compact ? "compact" : "";
  modal.innerHTML = `<div class="modal-header"><h2 id="modal-title">${title}</h2><button class="icon-btn modal-close" data-action="close-modal" aria-label="Close dialog">${icon("close")}</button>${description ? `<p>${description}</p>` : ""}${steps}</div><div class="modal-body">${body}</div>${footer ? `<div class="modal-footer">${footer}</div>` : ""}`;
  if (!modal.open) modal.showModal();
  else modal.scrollTop = 0;
  const input = modal.querySelector(
    'input:not([type="checkbox"]):not([type="radio"]),select',
  );
  if (input) setTimeout(() => input.focus(), 0);
}
function closeModal() {
  if (state.modal === "student-detail" || state.modal === "student-review") {
    if (state.drafts.length) {
      state.modal = "discard";
      openModal(
        "Discard this draft?",
        "These students have not been added yet.",
        `<p class="muted">Your saved student records will be kept. Only this unsent draft will be discarded.</p>`,
        `<div class="actions">${btn("Keep Editing", "keep-draft")}${btn("Discard Draft", "discard-draft", "danger")}</div>`,
        "",
        true,
      );
      return;
    }
  }
  $("#modal").close();
  state.modal = null;
  state.editing = null;
}
function steps(first, second, index) {
  return `<div class="steps"><div class="step active ${index > 1 ? "done" : ""}"><i>${index > 1 ? "✓" : "1"}</i>${first}</div><span class="step-line"></span><div class="step ${index === 2 ? "active" : ""}"><i>2</i>${second}</div></div>`;
}
function choices(name, items, selected = []) {
  return `<div class="scope-options checks">${items.map((x) => `<label class="check"><input type="checkbox" name="${name}" value="${esc(x)}" ${selected.includes(x) ? "checked" : ""}>${esc(x)}</label>`).join("")}</div>`;
}
function invite() {
  state.portal = {
    email: "",
    name: "",
    role: "Admin",
    groups: [],
    teams: [],
    vouchers: [],
  };
  portalForm();
}
function permissionCopy(role) {
  return role === "Admin"
    ? [
        "Approve training requests for their vouchers and admin groups.",
        "Manage voucher settings, teams and student assignments.",
        "Invite and manage portal users.",
        "View reporting for their vouchers.",
      ]
    : role === "Limited Admin"
      ? [
          "Approve training requests for their voucher, within their admin groups.",
          "Add and manage students within their voucher and admin groups.",
          "View reporting for their voucher.",
        ]
      : [
          "View reporting and activity for their vouchers.",
          "View student records for their teams.",
        ];
}
function summary(p) {
  return `<div class="summary-panel"><h3>Access Summary</h3><p class="secondary">${p.role === "Viewer" ? "Read-only visibility" : p.role === "Admin" ? "Full Management" : "Training Administration"} within the selected area.</p><br>${[
    ["Admin Groups", p.groups],
    ["Voucher Access", p.vouchers],
    ["Team Access", p.teams],
  ]
    .map(
      ([l, a]) =>
        `<div class="summary-block"><span>${l}</span>${esc(a.join(", ") || "None Selected")}</div>`,
    )
    .join("")}<div class="permissions"><h3>Permissions</h3>${permissionCopy(
    p.role,
  )
    .map(
      (t) => `<div class="permission">${icon("check")}<span>${t}</span></div>`,
    )
    .join("")}</div></div>`;
}
function portalForm() {
  state.modal = "portal-detail";
  const p = state.portal;
  openModal(
    "Invite Portal User",
    "Choose what this person can access. They will be able to sign in to the portal.",
    `<form id="portal-form"><div class="two-column"><div class="form-panel"><div class="field"><label for="portal-name">Full Name <span class="required">*</span></label><input id="portal-name" name="name" required value="${esc(p.name)}" placeholder="e.g. Samira Khan" autocomplete="off"></div><div class="field"><label for="portal-email">Email Address <span class="required">*</span></label><input id="portal-email" type="email" name="email" required value="${esc(p.email)}" placeholder="name@company.com" autocomplete="off"></div><div class="field"><label>Choose Role <span class="required">*</span></label><div class="role-picker">${ROLES.map((r, i) => `<label class="role-option"><input type="radio" name="role" value="${r}" ${p.role === r ? "checked" : ""}><strong>${r}</strong><small>${["Full management in their assigned area", "Day-to-day training administration", "Read-only reporting and activity"][i]}</small></label>`).join("")}</div></div>${[
      ["Admin Groups", "groups", db.groups],
      ["Voucher Access", "vouchers", VOUCHERS],
      ["Team Access", "teams", db.teams],
    ]
      .map(
        ([l, n, a]) =>
          `<section class="field-section"><label>${l} ${n === "groups" ? '<span class="required">*</span>' : ""}</label>${choices(n, a, p[n])}</section>`,
      )
      .join(
        "",
      )}<p class="inline-error" id="portal-error" role="alert"></p></div><div id="permission-preview">${summary(p)}</div></div></form>`,
    `<span class="secondary">Demo invitation · no email will be sent</span><div class="actions">${btn("Cancel", "close-modal", "text")}<button class="button primary" type="submit" form="portal-form">Review Invitation</button></div>`,
    steps("Role and Access", "Review & Send", 1),
  );
}
function readPortal() {
  const fd = new FormData($("#portal-form"));
  state.portal = {
    name: fd.get("name").trim(),
    email: fd.get("email").trim().toLowerCase(),
    role: fd.get("role"),
    groups: fd.getAll("groups"),
    teams: fd.getAll("teams"),
    vouchers: fd.getAll("vouchers"),
  };
  return state.portal;
}
function portalReview() {
  state.modal = "portal-review";
  const p = state.portal;
  openModal(
    "Invite Portal User",
    "Review the details and confirm that this person may be invited.",
    `<div class="review-detail"><div class="form-panel"><h2>Summary</h2>${[
      ["Name", p.name],
      ["Email", p.email],
      ["Role", p.role],
      ["Admin Groups", p.groups.join(", ")],
      ["Voucher Access", p.vouchers.join(", ") || "None Selected"],
      ["Team Access", p.teams.join(", ") || "None Selected"],
    ]
      .map(
        ([l, v]) =>
          `<div class="summary-block"><span>${l}</span>${esc(v)}</div>`,
      )
      .join(
        "",
      )}</div>${summary(p)}</div><label class="check consent"><input id="send-consent" type="checkbox">I confirm this person may be granted portal access with the role and scope shown above.</label>`,
    `<span class="secondary">An invitation will be recorded in this demo.</span><div class="actions">${btn("Back to Role and Access", "portal-back", "text")}${btn("Send Invitation", "portal-send", "primary", 'id="send-button" disabled')}</div>`,
    steps("Role and Access", "Review & Send", 2),
  );
}
function portalSend() {
  if (!$("#send-consent")?.checked) return;
  const p = state.portal;
  if (
    db.users.some(
      (u) => u.type === "portal" && u.email.toLowerCase() === p.email,
    )
  ) {
    toast(
      "That email is already a portal user. Go back and use another email.",
    );
    return;
  }
  const ok = dispatch(
    (st) =>
      st.invitePortalUser({
        ...p,
        accountSetup:
          !linkedPerson(p.email, "student") && !accountLinked(p.email),
      }),
    "Portal invitation saved",
  );
  if (ok) {
    state.modal = "success";
    openModal(
      "Invitation recorded",
      "",
      `<div class="success-body"><div class="success-icon">${icon("check")}</div><h2>Invite Sent</h2><p>${esc(p.name)} appears in Portal users as <strong>Pending invite</strong>.</p><p class="hint">This is a simulated invitation. No email was sent.</p></div>`,
      `<div class="actions">${btn("Done", "finish-portal", "primary")}</div>`,
      "",
      true,
    );
  }
}
function studentForm(editIndex = null) {
  state.modal = "student-detail";
  state.editing = editIndex;
  const s = editIndex === null ? {} : state.drafts[editIndex];
  openModal(
    "Add Students",
    "Add each student and choose where their training is funded and managed.",
    `<div class="note">${icon("info")}Students receive a simulated invitation and do not get access to this portal.</div>${state.drafts.map((d, i) => `<div class="student-draft"><span class="success-icon" style="width:26px;height:26px;margin:0">${icon("check")}</span><div class="details"><strong>${esc(d.email)}</strong><div class="secondary">${esc(d.voucher)} &bull; ${esc(d.group || "No Admin Group")} &bull; ${esc(d.team || "Unassigned")}</div></div><button class="icon-btn" data-action="draft-edit" data-index="${i}" aria-label="Edit ${esc(d.email)}">${icon("edit")}</button><button class="icon-btn" data-action="draft-delete" data-index="${i}" aria-label="Remove ${esc(d.email)}">${icon("trash")}</button></div>`).join("")}<form id="student-form" class="form-panel"><div class="form-grid"><div class="field"><label for="student-name">Full Name <span class="required">*</span></label><input id="student-name" name="name" required value="${esc(s.name || "")}" placeholder="e.g. Alex Chen"></div><div class="field"><label for="student-email">Email Address <span class="required">*</span></label><input id="student-email" name="email" type="email" required value="${esc(s.email || "")}" placeholder="name@company.com"></div><div class="field"><label for="student-voucher">Voucher <span class="required">*</span></label><select id="student-voucher" name="voucher" required>${opts(VOUCHERS, s.voucher)}</select><p class="hint">Pays for their training.</p></div><div class="field"><label for="student-group">Admin Group</label><select id="student-group" name="group">${opts(db.groups, s.group, "Leave Unassigned")}</select><p class="hint">Routes approvals and requests.</p></div><div class="field"><label for="student-team">Team</label><select id="student-team" name="team">${opts(db.teams, s.team, "Leave Unassigned")}</select></div><div class="field"><label for="student-work">Work Role</label><input id="student-work" name="workRole" value="${esc(s.workRole || "SOC Analyst I")}"></div></div><p class="inline-error" id="student-error" role="alert"></p><div style="text-align:right"><button class="button" type="submit">${editIndex === null ? "Save Student" : "Update Student"}</button></div></form>`,
    `<span class="secondary">${state.drafts.length} ${state.drafts.length === 1 ? "student" : "students"} ready to review</span><div class="actions">${btn("Cancel", "close-modal", "text")}${btn("Review Students", "student-review", "primary", state.drafts.length ? "" : "disabled")}</div>`,
    steps("Add Student Details", "Review & Send", 1),
  );
}
function saveStudent() {
  const form = $("#student-form");
  const fd = new FormData(form);
  const d = {
    id: uid(),
    name: fd.get("name").trim(),
    email: fd.get("email").trim().toLowerCase(),
    voucher: fd.get("voucher"),
    group: fd.get("group"),
    team: fd.get("team"),
    workRole: fd.get("workRole").trim() || "Student",
  };
  const others = state.drafts.filter((_, i) => i !== state.editing);
  const errors = validateCandidate(d, db.users, others, db);
  if (!d.name) errors.unshift("Enter a name");
  if (errors.length) {
    $("#student-error").textContent = errors.join(". ");
    return;
  }
  if (state.editing === null) state.drafts.push(d);
  else state.drafts[state.editing] = d;
  studentForm();
  toast("Student saved to this draft. Add another or review.");
}
function studentReview() {
  state.modal = "student-review";
  openModal(
    "Add Students",
    "Check each student before sending. You can return to make changes without losing your work.",
    `<div class="table-wrap"><table><thead><tr><th>Name / Email</th><th>Voucher</th><th>Admin Group</th><th>Team</th><th></th></tr></thead><tbody>${state.drafts.map((d, i) => `<tr><td>${esc(d.name)}<div class="secondary">${esc(d.email)}</div></td><td class="scope">${esc(d.voucher)}</td><td>${esc(d.group || "Unassigned")}</td><td>${esc(d.team || "Unassigned")}</td><td><button class="button-link" data-action="draft-edit" data-index="${i}">Edit</button></td></tr>`).join("")}</tbody></table></div><label class="check consent"><input id="send-consent" type="checkbox">I confirm these people are employees or contractors of our organization and may be invited for training.</label>`,
    `<span class="secondary">${state.drafts.length} ${state.drafts.length === 1 ? "student will" : "students will"} receive a simulated invitation</span><div class="actions">${btn("Back", "student-back", "text")}${btn("Send Invitations", "student-send", "primary", 'id="send-button" disabled')}</div>`,
    steps("Add Student Details", "Review & Send", 2),
  );
}
function toStudentInput(d) {
  return {
    name: d.name || d.email.split("@")[0].replace(/[._]/g, " "),
    email: d.email.trim().toLowerCase(),
    group: d.group || "",
    team: d.team || "",
    voucher: d.voucher,
    workRole: d.workRole || "Student",
    accountSetup: !linkedPerson(d.email, "portal") && !accountLinked(d.email),
    ...(d.teamJoinedAt ? { teamJoinedAt: d.teamJoinedAt } : {}),
  };
}
function studentSend() {
  if (!$("#send-consent")?.checked) return;
  const drafts = state.drafts;
  const invalid = drafts.flatMap((d) =>
    validateCandidate(d, db.users, drafts, db),
  );
  if (invalid.length) {
    toast("A record has changed. Go back and check duplicate emails.");
    return;
  }
  if (
    dispatch(
      (st) => st.addStudents(drafts.map(toStudentInput)),
      "Students added to your mock database",
    )
  ) {
    const count = drafts.length;
    state.drafts = [];
    state.modal = "success";
    openModal(
      "Students added",
      "",
      `<div class="success-body"><div class="success-icon">${icon("check")}</div><h2>${count} of ${count} invitations recorded</h2><p>Your students are now listed with a Pending invite status.</p><p class="hint">No email was sent. You can simulate acceptance from a student’s edit dialog.</p></div>`,
      `<div class="actions">${btn("View Students", "finish-students", "primary")}</div>`,
      "",
      true,
    );
  }
}
// The template is headings only: an example row would be imported if someone forgot to delete it.
// The byte-order mark makes Excel open it as UTF-8, so names like Zoë survive.
const TEMPLATE =
  "\uFEFFName,Email (required),Voucher,Admin group,Team,Work role\r\n";
const SAMPLE =
  "name,email,voucher,admin_group,team,work_role\r\nAlex Chen,alex.chen@example.com,Cyber Defense FY26,Federal Division,Security Operations,SOC Analyst I\r\nSamira Khan,samira.khan@example.com,Cloud Security FY26,EMEA Operations,Cloud Platform,Cloud Security Engineer\r\nJamie Lee,jamie.lee@example.com,,Federal Division,,SOC Analyst I\r\nTaylor Morgan,taylor.invalid,Leadership FY26,,,Security Program Lead\r\nRiley Ng,riley.ng@example.com,Offensive Ops FY26,APAC Operations,Security Operations,SOC Analyst II\r\n";
function download(name, text, type = "text/plain") {
  const a = document.createElement("a");
  const url = URL.createObjectURL(new Blob([text], { type }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function uploadForm(error = "") {
  state.modal = "upload";
  state.menu = false;
  render();
  openModal(
    "Import Students via CSV",
    "Add multiple students, review their assignments, and resolve any issues before importing.",
    `<div class="note">${icon("info")}<div>1. <button class="button-link" data-action="csv-template">Download the CSV Template</button><br>2. Add student details<br>3. Choose your file below</div></div>${error ? `<p class="inline-error" role="alert">${esc(error)}</p>` : ""}<div class="upload-zone">${icon("upload")}<label for="csv-file">Choose a CSV File</label><input type="file" id="csv-file" accept=".csv,text/csv"><p>CSV files only · up to 500 rows · 2 MB maximum</p></div><p class="hint" style="margin-top:16px">Want to walk through the flow without a file? The sample includes two valid students and two rows to correct.</p>`,
    `<div class="actions">${btn("Cancel", "close-modal", "text")}${btn("Use Sample CSV", "sample-csv", "primary")}</div>`,
  );
}
function stageCSV(text, name) {
  try {
    state.staged = parseCSV(text);
  } catch (e) {
    uploadForm(e.message);
    return;
  }
  state.modal = "uploading";
  openModal(
    "Import Students via CSV",
    "Checking student records and assignments.",
    `<div class="file-row">${icon("upload")}<div style="flex:1"><strong>${esc(name)}</strong><p class="hint">${state.staged.length} records found</p><div class="progress-track"><div></div></div></div></div>`,
  );
  setTimeout(() => {
    if (state.modal !== "uploading") return;
    $("#modal").close();
    state.modal = null;
    navigate("import");
  }, 950);
}
function importErrors(row) {
  return validateCandidate(row, db.users, state.staged, db);
}
function importView() {
  const invalid = state.staged.filter((r) => importErrors(r).length),
    valid = state.staged.length - invalid.length;
  return (
    `<button class="back" data-action="import-cancel">${icon("back")}Back to Students</button>` +
    heading(
      "Review Students",
      "Check the imported details before adding people to your organization.",
      btn(
        `Add ${valid} valid ${valid === 1 ? "student" : "students"}`,
        "import-commit",
        "primary",
        valid ? "" : "disabled",
      ),
      "CSV import",
    ) +
    `<section class="card">${invalid.length ? `<div class="note warning">${icon("info")}<div><strong>${invalid.length} ${invalid.length === 1 ? "row needs" : "rows need"} attention</strong><p>Correct the highlighted records using Edit. You can also import valid rows now and keep working on the remaining rows.</p></div></div>` : `<div class="note success">${icon("check")}All ${valid} students are ready to add.</div>`}<div class="table-wrap"><table><thead><tr><th>Name / Email</th><th>Work Role</th><th>Voucher</th><th>Admin Group / Team</th><th>Status</th><th>Manage</th></tr></thead><tbody>${state.staged
      .map((r, i) => {
        const e = importErrors(r);
        return `<tr><td><div class="person-name">${esc(r.name || "Name not provided")}</div><span class="secondary">${esc(r.email)}</span></td><td>${esc(r.workRole)}</td><td class="scope">${esc(r.voucher || "Not Assigned")}</td><td class="scope">${esc(r.group || "Unassigned")}<div class="secondary">${esc(r.team || "No Team")}</div></td><td>${e.length ? `<div class="row-error">${e.map(esc).join("<br>")}</div>` : '<span class="badge">Ready</span>'}</td><td><div class="table-row-actions"><button class="icon-btn" data-action="edit-import" data-index="${i}" aria-label="Edit import row ${i + 1}">${icon("edit")}</button><button class="icon-btn" data-action="remove-import" data-index="${i}" aria-label="Remove import row ${i + 1}">${icon("trash")}</button></div></td></tr>`;
      })
      .join(
        "",
      )}</tbody></table></div><div class="table-foot"><span>${valid} ready &bull; ${invalid.length} to correct &bull; ${state.staged.length} total</span>${btn("Cancel Import", "import-cancel", "text small")}</div></section>`
  );
}
function editForm(id, index = null) {
  state.modal = index === null ? "edit-user" : "edit-import";
  state.editing = index === null ? id : index;
  const u =
    index === null ? db.users.find((u) => u.id === id) : state.staged[index];
  if (!u) return;
  const isImport = index !== null,
    portal = u.type === "portal";
  openModal(
    isImport
      ? "Correct Student Details"
      : "Edit " + (portal ? "Portal User" : "Student"),
    isImport
      ? "Fix the record before adding it to your mock database."
      : "Changes are saved to the mock database in this browser.",
    `<form id="edit-form"><div class="form-grid"><div class="field"><label for="edit-name">Full Name <span class="required">*</span></label><input id="edit-name" name="name" required value="${esc(u.name)}"></div><div class="field"><label for="edit-email">Email Address <span class="required">*</span></label><input id="edit-email" type="email" name="email" required value="${esc(u.email)}"></div>${portal ? `<div class="field"><label for="edit-role">Role</label><select id="edit-role" name="role">${opts(u.role === "SSO Admin" ? [...ROLES, "SSO Admin"] : ROLES, u.role)}</select></div>` : `<div class="field"><label for="edit-voucher">Voucher <span class="required">*</span></label><select id="edit-voucher" name="voucher" required>${opts(VOUCHERS, isImport ? u.voucher : u.vouchers[0])}</select></div><div class="field"><label for="edit-work">Work Role</label><input id="edit-work" name="workRole" value="${esc(u.workRole)}"></div>`}${portal ? `<div class="field"><label>Admin Groups</label>${choices("groups", db.groups, u.groups)}</div><div class="field"><label>Teams</label>${choices("teams", db.teams, u.teams)}</div><div class="field"><label>Voucher Access</label>${choices("vouchers", VOUCHERS, u.vouchers)}</div>` : `<div class="field"><label for="edit-group">Admin Group</label><select id="edit-group" name="group">${opts(db.groups, isImport ? u.group : u.groups[0], "Leave Unassigned")}</select></div><div class="field"><label for="edit-team">Team</label><select id="edit-team" name="team">${opts(db.teams, isImport ? u.team : u.teams[0], "Leave Unassigned")}</select></div>`}${!isImport ? `<div class="field"><label for="edit-status">Status</label><select id="edit-status" name="status">${opts(["Active", "Pending invite", "Suspended"], u.status)}</select><p class="hint">Choose Active to simulate accepting an invitation.</p></div>` : ""}</div><p class="inline-error" id="edit-error" role="alert"></p></form>`,
    `${!isImport ? btn(icon("trash") + "Remove…", "delete-user", "danger", 'data-id="' + esc(u.id) + '"') : ""}<div class="actions">${btn("Cancel", "close-modal", "text")}<button class="button primary" type="submit" form="edit-form">Save Changes</button></div>`,
  );
}
function saveEdit() {
  const fd = new FormData($("#edit-form"));
  const old =
    state.modal === "edit-user"
      ? db.users.find((u) => u.id === state.editing)
      : state.staged[state.editing];
  const data = {
    name: fd.get("name").trim(),
    email: fd.get("email").trim().toLowerCase(),
    voucher: fd.get("voucher"),
    group: fd.get("group"),
    team: fd.get("team"),
    workRole: fd.get("workRole")?.trim() || "Student",
  };
  const existing = db.users.filter((u) => u.id !== old.id);
  let errors =
    old.type === "portal"
      ? []
      : validateCandidate(
          data,
          existing,
          state.modal === "edit-import"
            ? state.staged.filter((u) => u.id !== old.id)
            : [],
          db,
        );
  if (
    old.type === "portal" &&
    existing.some((u) => u.email.toLowerCase() === data.email)
  )
    errors.push("This email already exists");
  if (!data.name) errors.push("Enter a name");
  if (
    state.modal === "edit-user" &&
    !["Active", "Pending invite", "Suspended"].includes(fd.get("status"))
  )
    errors.push("Choose a status");
  if (
    old.type === "portal" &&
    ![...ROLES, "SSO Admin"].includes(fd.get("role"))
  )
    errors.push("Choose a role");
  if (errors.length) {
    $("#edit-error").textContent = errors.join(". ");
    return;
  }
  if (state.modal === "edit-import") {
    state.staged[state.editing] = { ...old, ...data };
    render();
    $("#modal").close();
    state.modal = null;
    toast("Import row updated");
    return;
  }
  const ok = dispatch(
    (st) =>
      old.type === "portal"
        ? st.editPortalAccess(old.id, {
            name: data.name,
            email: data.email,
            role: fd.get("role"),
            vouchers: fd.getAll("vouchers"),
            groups: fd.getAll("groups"),
            teams: fd.getAll("teams"),
            status: fd.get("status"),
          })
        : st.editStudentDetails(old.id, {
            name: data.name,
            email: data.email,
            voucher: data.voucher,
            group: data.group,
            team: data.team,
            workRole: data.workRole,
            status: fd.get("status"),
          }),
    "Changes saved",
  );
  if (ok) {
    $("#modal").close();
    state.modal = null;
  }
}
function importCommit() {
  const valid = state.staged.filter((r) => !importErrors(r).length);
  if (!valid.length) return;
  if (
    dispatch(
      (st) => st.commitCsvImport(valid.map(toStudentInput)),
      `${valid.length} students added to the mock database`,
    )
  ) {
    state.staged = state.staged.filter((r) => !valid.includes(r));
    if (state.staged.length) render();
    else navigate("students");
  }
}
function dataModal() {
  state.modal = "data";
  openModal(
    "Demo Data",
    "Your own resettable dataset, stored in this browser.",
    `<div class="note">${icon("database")}This package runs locally. Each person has a separate copy of the mock data. Export a snapshot to share an exact dataset with someone else.</div><div class="data-grid"><div><strong>${db.users.filter((u) => u.type === "portal").length}</strong>Portal Users</div><div><strong>${db.users.filter((u) => u.type === "student").length}</strong>Students</div><div><strong>${db.teams.length}</strong>Teams</div></div><div class="data-actions">${btn(icon("download") + "Export Database Snapshot", "export-db")}<label class="button" for="db-file">${icon("upload")}Import database snapshot<input hidden type="file" id="db-file" accept=".json,application/json"></label>${btn(icon("refresh") + "Reset to original demo data", "reset-db", "danger")}</div><p class="hint">Demo records only. Browser storage is not an authenticated production database.</p>`,
    `<div class="actions">${btn("Done", "close-modal", "primary")}</div>`,
    "",
    true,
  );
}
function csvEscape(v) {
  return '"' + String(v ?? "").replaceAll('"', '""') + '"';
}
document.addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    if (event.target.id === "portal-form") {
      const p = readPortal();
      if (!p.name || !p.groups.length) {
        $("#portal-error").textContent =
          "Enter a name and select at least one Admin Group.";
        return;
      }
      if (
        db.users.some(
          (u) => u.type === "portal" && u.email.toLowerCase() === p.email,
        )
      ) {
        $("#portal-error").textContent =
          "This email is already a portal user. Edit the existing record instead.";
        return;
      }
      portalReview();
    } else if (event.target.id === "student-form") saveStudent();
    else if (event.target.id === "edit-form") saveEdit();
    else if (event.target.id === "team-form") {
      const name = new FormData(event.target).get("name").trim();
      if (
        !name ||
        db.teams.some((t) => t.toLowerCase() === name.toLowerCase())
      ) {
        $("#team-error").textContent = "Enter a unique team name.";
        return;
      }
      if (dispatch((st) => st.createTeam(name), "Team created")) {
        $("#modal").close();
        state.modal = null;
      }
    }
  } catch (e) {
    toast("The action could not be completed. " + e.message);
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "people-search") {
    state.search = e.target.value;
    render();
  }
});
document.addEventListener("change", async (e) => {
  const el = e.target;
  if (el.dataset.filter) {
    state[el.dataset.filter] = el.value;
    render();
  }
  if (el.id === "send-consent") $("#send-button").disabled = !el.checked;
  if (el.closest("#portal-form")) {
    const p = readPortal();
    $("#permission-preview").innerHTML = summary(p);
  }
  if (el.id === "csv-file" && el.files[0]) {
    const f = el.files[0];
    if (f.size > 2 * 1024 * 1024) {
      uploadForm("Split it into smaller files of up to 500 students and import them one at a time.", "That file is over 2 MB");
      return;
    }
    try {
      stageCSV(await f.text(), f.name);
    } catch (err) {
      uploadForm(err.message);
    }
  }
  if (el.id === "db-file" && el.files[0]) {
    try {
      if (el.files[0].size > 5 * 1024 * 1024)
        throw Error("This file is too large.");
      const imported = normaliseDatabase(JSON.parse(await el.files[0].text()));
      state.pendingDatabase = imported;
      state.modal = "import-db";
      openModal(
        "Replace your demo database?",
        "This replaces the data saved in this browser.",
        `<p class="muted">The snapshot contains ${imported.people.length} people and ${imported.teams.length} teams. Export your current database first if you want to keep it.</p>`,
        `<div class="actions">${btn("Cancel", "data")}${btn("Replace Database", "confirm-import-db", "primary")}</div>`,
        "",
        true,
      );
    } catch (err) {
      toast(err.message);
    }
  }
});
document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const a = target.dataset.action,
    id = target.dataset.id,
    index = Number(target.dataset.index);
  try {
    switch (a) {
      case "navigate":
        navigate(target.dataset.view);
        break;
      case "mobile-menu":
        $(".sidebar").classList.toggle("open");
        break;
      case "clear-filters":
        state.search = state.role = state.status = state.team = "";
        render();
        break;
      case "invite":
        invite();
        break;
      case "close-modal":
        closeModal();
        break;
      case "portal-back":
        portalForm();
        break;
      case "portal-send":
        portalSend();
        break;
      case "finish-portal":
        $("#modal").close();
        state.modal = null;
        navigate("portal");
        break;
      case "student-menu":
        state.menu = !state.menu;
        render();
        break;
      case "add-student":
        state.menu = false;
        state.drafts = [];
        render();
        studentForm();
        break;
      case "student-review":
        studentReview();
        break;
      case "student-back":
        studentForm();
        break;
      case "student-send":
        studentSend();
        break;
      case "draft-edit":
        studentForm(index);
        break;
      case "draft-delete":
        state.drafts.splice(index, 1);
        studentForm();
        break;
      case "keep-draft":
        studentForm();
        break;
      case "discard-draft":
        state.drafts = [];
        $("#modal").close();
        state.modal = null;
        break;
      case "finish-students":
        $("#modal").close();
        state.modal = null;
        navigate("students");
        break;
      case "upload":
        uploadForm();
        break;
      case "csv-template":
        download("SANS-students-template.csv", TEMPLATE, "text/csv");
        break;
      case "sample-csv":
        stageCSV(SAMPLE, "SANS-sample-students.csv");
        break;
      case "edit-import":
        editForm(null, index);
        break;
      case "remove-import":
        state.staged.splice(index, 1);
        render();
        if (!state.staged.length) navigate("students");
        break;
      case "import-commit":
        importCommit();
        break;
      case "import-cancel":
        state.modal = "cancel-import";
        openModal(
          "Cancel this import?",
          "These rows have not yet been added.",
          `<p class="muted">Any students you already imported will remain in the database.</p>`,
          `<div class="actions">${btn("Keep Reviewing", "close-modal")}${btn("Cancel Import", "confirm-cancel-import", "danger")}</div>`,
          "",
          true,
        );
        break;
      case "confirm-cancel-import":
        state.staged = [];
        $("#modal").close();
        state.modal = null;
        navigate("students");
        break;
      case "edit-user":
        editForm(id);
        break;
      case "delete-user": {
        const u = db.users.find((u) => u.id === id);
        state.modal = "delete";
        openModal(
          "Delete this demo record?",
          u.name,
          `<p class="muted">This removes ${esc(u.email)} from your local mock database. You can restore the original sample data using Demo data → Reset.</p>`,
          `<div class="actions">${btn("Cancel", "edit-user", "", 'data-id="' + esc(id) + '"')}${btn("Delete Record", "confirm-delete", "danger", 'data-id="' + esc(id) + '"')}</div>`,
          "",
          true,
        );
        break;
      }
      case "confirm-delete":
        if (dispatch((st) => st.archivePerson(id), "Record deleted")) {
          $("#modal").close();
          state.modal = null;
        }
        break;
      case "data":
        dataModal();
        break;
      case "export-db":
        download(
          "sans-demo-database.json",
          JSON.stringify(store.snapshot(), null, 2),
          "application/json",
        );
        toast("Database snapshot exported");
        break;
      case "confirm-import-db":
        if (
          dispatch(
            (st) => st.replaceDatabase(state.pendingDatabase),
            "Database imported",
          )
        ) {
          state.staged = [];
          state.drafts = [];
          $("#modal").close();
          state.modal = null;
          navigate("portal");
        }
        break;
      case "reset-db":
        state.modal = "reset";
        openModal(
          "Reset the demo database?",
          "Return to the original demo portal users and students.",
          `<p class="muted">This clears records and activity you added in this browser. Export a snapshot first if you want to keep them.</p>`,
          `<div class="actions">${btn("Cancel", "data")}${btn("Reset Demo Data", "confirm-reset", "danger")}</div>`,
          "",
          true,
        );
        break;
      case "confirm-reset":
        if (dispatch((st) => st.reset(), "Demo data reset")) {
          state.staged = [];
          state.drafts = [];
          $("#modal").close();
          state.modal = null;
          navigate("portal");
        }
        break;
      case "export-csv": {
        const type = state.view === "portal" ? "portal" : "student";
        const headers = [
          "name",
          "email",
          "role",
          "status",
          "voucher",
          "admin_group",
          "team",
        ];
        const rows = db.users
          .filter((u) => u.type === type)
          .map((u) => [
            u.name,
            u.email,
            u.role,
            u.status,
            u.vouchers.join("; "),
            u.groups.join("; "),
            u.teams.join("; "),
          ]);
        download(
          "sans-" + type + "-users.csv",
          [headers, ...rows]
            .map((r) => r.map(csvEscape).join(","))
            .join("\r\n"),
          "text/csv",
        );
        break;
      }
      case "create-team":
        state.modal = "team";
        openModal(
          "Create Team",
          "Organize students around a shared area of work.",
          `<form id="team-form"><div class="field"><label for="team-name">Team Name</label><input id="team-name" name="name" required placeholder="e.g. Incident Response"></div><p class="inline-error" id="team-error" role="alert"></p></form>`,
          `<div class="actions">${btn("Cancel", "close-modal", "text")}<button class="button primary" type="submit" form="team-form">Create Team</button></div>`,
          "",
          true,
        );
        break;
      case "directory-members": {
        const name = target.dataset.name;
        const list = db.users.filter((u) =>
          (state.view === "teams" ? u.teams : u.groups).includes(name),
        );
        state.modal = "members";
        openModal(
          esc(name),
          `${list.length} people assigned`,
          list.length
            ? list
                .map(
                  (u) =>
                    `<div class="student-draft"><span class="initials">${esc(initial(u.name))}</span><div class="details"><strong>${esc(u.name)}</strong><p class="secondary">${esc(u.email)} &bull; ${u.type === "portal" ? esc(u.role) : "Student"}</p></div>${labelStatus(u.status)}</div>`,
                )
                .join("")
            : '<div class="empty"><h2>No People Assigned Yet</h2><p>Edit a person to assign them to this group.</p></div>',
          `<div class="actions">${btn("Done", "close-modal", "primary")}</div>`,
        );
        break;
      }
    }
  } catch (e) {
    toast("The action could not be completed. " + e.message);
  }
});
$("#modal").addEventListener("cancel", (e) => {
  e.preventDefault();
  closeModal();
});
window.addEventListener("storage", (e) => {
  if (e.key === KEY && e.newValue) {
    try {
      store.acceptExternalDatabase(JSON.parse(e.newValue));
      db = store.view();
      render();
      toast("Demo database updated in another tab");
    } catch {
      toast("Another tab saved an incompatible database. Reload to recover.");
    }
  }
});
render();
