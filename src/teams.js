// Teams: a card or row list with health checks, a page per team with tabs
// (Members, Portal users with access, History), and one side panel for adding
// students. Moves and removals go through store.bulk(), so they share the
// permission checks, activity events and Undo used on Students.
// Loads after import-review.js and before motion.js.

var TEAMS_LAYOUT_KEY = "sans-teams-layout";

// ---------- Data helpers ----------
function teamRecords() {
  return store.snapshot().teams;
}
function teamById(id) {
  return teamRecords().find((team) => team.id === id);
}
function currentTeam() {
  return state.teamId ? teamById(state.teamId) : null;
}
function teamMembers(team) {
  return db.users.filter((u) => u.type === "student" && u.teams.includes(team.name));
}
function teamAccess(team) {
  return db.users.filter((u) => u.type === "portal" && u.teams.includes(team.name));
}
function teamEvents(team) {
  return store
    .snapshot()
    .events.filter(
      (event) =>
        (event.target?.type === "team" && event.target.id === team.id) ||
        event.changes?.some((change) => change.field === "team" && (change.from === team.name || change.to === team.name)),
    );
}
function teamSummary(team) {
  const members = teamMembers(team);
  const access = teamAccess(team);
  const groups = [...new Set(members.flatMap((u) => u.groups))];
  const last = teamEvents(team)[0]?.at || team.updatedAt || team.createdAt;
  return {
    ...team,
    members,
    access,
    groups,
    pending: members.filter((u) => u.status === "Pending invite").length,
    needsVoucher: members.filter((u) => u.status === "Needs voucher").length,
    last,
  };
}
function personName(id) {
  if (!id || id === "system") return "SANS";
  return store.snapshot().people.find((p) => p.id === id)?.name || "Someone";
}
function shortName(name) {
  const parts = String(name || "").trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}` : parts[0] || "";
}
function teamDayLabel(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const days = Math.floor((Date.now() - date.getTime()) / 86400000);
  if (days < 1) return "Today";
  if (days < 2) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
}
function readLayout() {
  try {
    return localStorage.getItem(TEAMS_LAYOUT_KEY) === "rows" ? "rows" : "cards";
  } catch {
    return "cards";
  }
}
function saveLayout(layout) {
  try {
    localStorage.setItem(TEAMS_LAYOUT_KEY, layout);
  } catch {}
}
function teamsState() {
  state.teamsQuery ??= "";
  state.teamsChip ??= "all";
  state.teamsSort ??= "name";
  state.teamsLayout ??= readLayout();
  state.teamSel ??= [];
  state.teamTab ??= "members";
  state.teamSearch ??= "";
  state.teamChip ??= "all";
  state.teamHistoryOpen ??= [];
  state.teamHistoryShown ??= 20;
  return state;
}

// ---------- Teams list ----------
var TEAMS_CHIPS = [
  ["all", "All", () => true],
  ["empty", "Empty", (t) => !t.members.length],
  ["hidden", "Not Visible to Anyone", (t) => !t.access.length],
];
var TEAMS_SORTS = [
  ["name", "Name A to Z", (a, b) => a.name.localeCompare(b.name)],
  ["members", "Most Members", (a, b) => b.members.length - a.members.length || a.name.localeCompare(b.name)],
  ["recent", "Recently Changed", (a, b) => Date.parse(b.last || 0) - Date.parse(a.last || 0)],
];

function healthTile(kind, tone, title, detail, go) {
  return `<button type="button" class="health-tile ${tone}" data-action="teams-health" data-go="${go}"><span class="health-dot" aria-hidden="true"></span><span class="health-text"><strong>${title}</strong><span>${detail}</span></span>${icon("arrow")}</button>`;
}
function teamsHealth(all) {
  const noTeam = db.users.filter((u) => u.type === "student" && !u.teams.length).length;
  const empty = all.filter((t) => !t.members.length).length;
  const hidden = all.filter((t) => !t.access.length).length;
  return `<div class="health-strip" role="group" aria-label="Team Health" data-spec="teams.health" data-spec-label="Team health strip">${
    noTeam
      ? healthTile("noTeam", "warn", `${pluralize(noTeam, "student")} in no team`, "They don't appear in any team report. Assign them", "no-team")
      : healthTile("noTeam", "ok", "Every student is in a team", "Nothing to assign", "no-team")
  }${
    empty
      ? healthTile("empty", "neutral", `${pluralize(empty, "empty team")}`, "Add team members, or remove teams you no longer need", "empty")
      : healthTile("empty", "ok", "No Empty Teams", "Every team has members", "empty")
  }${
    hidden
      ? healthTile("hidden", "neutral", `${pluralize(hidden, "team")} not visible to anyone`, "No portal user can see their reports", "hidden")
      : healthTile("hidden", "ok", "Every team is visible", "Each one has at least one portal user with access", "hidden")
  }</div>`;
}
// Toolbar icons, drawn as in Figma (Teams toolbar, node 3137:11317). Search is the design's own
// outline icon; the rest are Material glyphs, filled with currentColor so they follow each control's state.
var TEAMS_ICONS = {
  search: '<svg class="teams-icon" width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M17.5 17.5L14.5834 14.5833M16.6667 9.58333C16.6667 13.4954 13.4954 16.6667 9.58333 16.6667C5.67132 16.6667 2.5 13.4954 2.5 9.58333C2.5 5.67132 5.67132 2.5 9.58333 2.5C13.4954 2.5 16.6667 5.67132 16.6667 9.58333Z" stroke="currentColor" stroke-width="1.66667" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  expand: '<svg class="teams-icon" width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M12.4425 6.4425L9 9.8775L5.5575 6.4425L4.5 7.5L9 12L13.5 7.5L12.4425 6.4425Z" fill="currentColor"/></svg>',
  cards: '<svg class="teams-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2 2V7.33333H7.33333V2H2ZM6 6H3.33333V3.33333H6V6ZM2 8.66667V14H7.33333V8.66667H2ZM6 12.6667H3.33333V10H6V12.6667ZM8.66667 2V7.33333H14V2H8.66667ZM12.6667 6H10V3.33333H12.6667V6ZM8.66667 8.66667V14H14V8.66667H8.66667ZM12.6667 12.6667H10V10H12.6667V12.6667Z" fill="currentColor"/></svg>',
  rows: '<svg class="teams-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 18H21V16H3V18ZM3 13H21V11H3V13ZM3 6V8H21V6H3Z" fill="currentColor"/></svg>',
};
function teamsToolbar(all) {
  const counts = Object.fromEntries(TEAMS_CHIPS.map(([key, , test]) => [key, all.filter(test).length]));
  return `<div class="teams-toolbar" data-spec="teams.toolbar" data-spec-label="Search, filters and sort"><div class="search">${TEAMS_ICONS.search}<input id="teams-search" placeholder="Search teams" aria-label="Search teams" value="${esc(state.teamsQuery)}" autocomplete="off"></div><div class="chip-bar" role="group" aria-label="Quick filters">${TEAMS_CHIPS.map(
    ([key, label]) => `<button type="button" class="filter-chip${state.teamsChip === key ? " active" : ""}" data-action="teams-chip" data-chip="${key}" aria-pressed="${state.teamsChip === key}">${esc(label)}<span class="chip-count">${counts[key]}</span></button>`,
  ).join("")}</div><label class="teams-sort" for="teams-sort"><span>Sort</span><span class="teams-select"><select id="teams-sort">${TEAMS_SORTS.map(([key, label]) => `<option value="${key}" ${state.teamsSort === key ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>${TEAMS_ICONS.expand}</span></label><div class="view-toggle" role="group" aria-label="Layout" data-layout="${state.teamsLayout}" data-spec="teams.layout-toggle" data-spec-label="Cards and rows toggle"><span class="view-thumb" aria-hidden="true"></span>${["cards", "rows"]
    .map((layout) => `<button type="button" data-action="teams-layout" data-layout="${layout}" aria-pressed="${state.teamsLayout === layout}">${TEAMS_ICONS[layout]}${layout === "cards" ? "Cards" : "Rows"}</button>`)
    .join("")}</div></div>`;
}
// Switching between cards and rows: the highlight slides across, the list eases to its new height,
// and the new cards or rows arrive one after another. Reduced motion gets the switch on its own.
function switchTeamsLayout(layout) {
  const from = state.teamsLayout;
  const section = document.querySelector(".teams-card");
  const before = section ? section.getBoundingClientRect().height : 0;
  state.teamsLayout = layout;
  saveLayout(layout);
  render();
  if (from === layout || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // The toggle is redrawn with the page, so its highlight is moved from the old side by hand.
  const thumb = document.querySelector(".view-thumb");
  if (thumb && thumb.animate) {
    const step = thumb.offsetWidth + 2;
    const at = (side) => `translateX(${side === "rows" ? step : 0}px)`;
    thumb.animate([{ transform: at(from) }, { transform: at(layout) }], { duration: 320, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
  }
  const next = document.querySelector(".teams-card");
  if (next && before) {
    const after = next.getBoundingClientRect().height;
    if (Math.abs(after - before) > 1) {
      next.style.height = `${before}px`;
      next.style.overflow = "hidden";
      void next.offsetWidth;
      next.style.transition = "height 360ms var(--ease-out-expo)";
      next.style.height = `${after}px`;
      const done = () => {
        next.style.removeProperty("height");
        next.style.removeProperty("overflow");
        next.style.removeProperty("transition");
      };
      next.addEventListener("transitionend", done, { once: true });
      setTimeout(done, 450);
    }
  }
  const items = document.querySelectorAll(layout === "cards" ? ".team-grid > *" : ".teams-card tbody > tr");
  items.forEach((el, i) => {
    el.classList.add(layout === "cards" ? "motion-in" : "motion-row");
    el.style.setProperty("--motion-delay", `${Math.min(i, 12) * (layout === "cards" ? 35 : 18)}ms`);
  });
}
function teamsBulkBar() {
  const n = state.teamSel.length;
  return `<div class="bulk-bar" role="region" aria-label="Bulk Actions" data-spec="teams.bulk-bar" data-spec-label="Teams bulk bar"><span class="bulk-count" role="status">${pluralize(n, "team")} selected</span><div class="bulk-actions"><button type="button" class="button small" data-action="teams-bulk-delete">Remove…</button></div><button type="button" class="bulk-clear" data-action="teams-bulk-clear" aria-label="Clear Selection">Clear${icon("close")}</button></div>`;
}
function teamMenu(t, where) {
  const open = state.teamMenu === `${where}:${t.id}`;
  const canManage = actorCanBulk();
  return `<div class="menu-anchor team-menu-anchor"><button type="button" class="icon-btn kebab" data-action="team-menu" data-team="${esc(t.id)}" data-where="${where}" aria-label="Actions for ${esc(t.name)}" aria-haspopup="menu" aria-expanded="${open}">${menuIcon()}</button>${
    open
      ? `<div class="dropdown-menu team-dropdown" role="menu"><button type="button" role="menuitem" data-action="team-open" data-team="${esc(t.id)}">Open Team</button>${canManage ? `<button type="button" role="menuitem" data-action="team-edit" data-team="${esc(t.id)}">Edit Details</button><button type="button" role="menuitem" class="danger" data-action="team-delete" data-team="${esc(t.id)}">Remove Team…</button>` : ""}</div>`
      : ""
  }</div>`;
}
// Who can see a team, as a short sentence: "Ada W", "Ada W and Marcus O", "Ada W, Marcus O and Tom H",
// then "Ada W, Marcus O and 2 more". Names, not initials: they answer "who?" at a glance.
function accessNames(people) {
  const names = people.map((p) => shortName(p.name));
  if (names.length <= 2) return names.join(" and ");
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}
// Team card (Figma: Team card, node 3222:24483): a monogram tile beside the name, the member count in
// cyan, and a tray saying who can see reports. A team with no members drops its white panel and offers
// Add Team Members in its place; a team nobody can see offers Give Portal Users Access in the tray.
function teamCardParts(t) {
  const canManage = actorCanBulk();
  const selected = state.teamSel.includes(t.id);
  const check = canManage ? `<input type="checkbox" class="row-check team-check" data-team-select="${esc(t.id)}" aria-label="Select ${esc(t.name)}" ${selected ? "checked" : ""}>` : "";
  const head = `<div class="tc-head"><h2 class="tc-name" id="team-card-${esc(t.id)}"><button type="button" class="team-card-link" data-action="team-open" data-team="${esc(t.id)}">${esc(t.name)}</button></h2>${check}${teamMenu(t, "card")}</div>`;
  const desc = `<p class="tc-desc${t.description ? "" : " is-missing"}">${esc(t.description || "No Description")}</p>`;
  const cls = `team-card tc${selected ? " is-selected" : ""}${state.highlightTeam === t.id ? " is-new" : ""}`;
  const open = (extra = "") => `<article class="${cls}${extra}" aria-labelledby="team-card-${esc(t.id)}" data-spec="teams.card" data-spec-label="Team card">`;
  return { canManage, head, desc, open };
}
// Icons from the Figma team card (group-outline-300, visibility-outline-300), filled with currentColor.
var TC_ICONS = {
  group: '<svg class="tcf-icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M2.596 16.97C2.596 16.5053 2.716 16.106 2.956 15.772C3.19667 15.4387 3.52 15.172 3.926 14.972C4.79333 14.5587 5.65467 14.2293 6.51 13.984C7.36467 13.738 8.39333 13.615 9.596 13.615C10.7987 13.615 11.8277 13.738 12.683 13.984C13.5383 14.23 14.3997 14.559 15.267 14.971C15.6723 15.171 15.9953 15.438 16.236 15.772C16.476 16.106 16.596 16.505 16.596 16.969V17.577C16.596 17.8317 16.4963 18.0683 16.297 18.287C16.0977 18.5057 15.851 18.615 15.557 18.615H3.636C3.34267 18.615 3.096 18.5153 2.896 18.316C2.69667 18.1167 2.597 17.8703 2.597 17.577L2.596 16.97ZM20.366 18.616H18.373C18.441 18.4567 18.4953 18.2887 18.536 18.112C18.576 17.936 18.596 17.7577 18.596 17.577V16.923C18.596 16.343 18.4787 15.796 18.244 15.282C18.01 14.7673 17.6773 14.326 17.246 13.958C17.7373 14.058 18.2107 14.1967 18.666 14.374C19.1213 14.5513 19.5713 14.751 20.016 14.973C20.4493 15.191 20.789 15.47 21.035 15.81C21.281 16.15 21.404 16.521 21.404 16.923V17.577C21.404 17.8703 21.304 18.117 21.104 18.317C20.9053 18.5157 20.6593 18.616 20.366 18.616ZM9.596 11.385C8.77133 11.385 8.06533 11.091 7.478 10.503C6.89067 9.915 6.59667 9.209 6.596 8.385C6.59533 7.561 6.88933 6.85433 7.478 6.265C8.06667 5.67567 8.77267 5.38233 9.596 5.385C10.4193 5.38767 11.1257 5.681 11.715 6.265C12.3043 6.849 12.598 7.55567 12.596 8.385C12.594 9.21433 12.3003 9.92033 11.715 10.503C11.1297 11.0857 10.4233 11.3797 9.596 11.385ZM16.866 8.385C16.866 9.20967 16.572 9.91567 15.984 10.503C15.396 11.0903 14.69 11.3843 13.866 11.385C13.8233 11.385 13.7693 11.38 13.704 11.37C13.6387 11.36 13.5847 11.3497 13.542 11.339C13.8813 10.9237 14.1417 10.463 14.323 9.957C14.505 9.45167 14.596 8.92667 14.596 8.382C14.596 7.83733 14.501 7.31733 14.311 6.822C14.1203 6.32533 13.864 5.86167 13.542 5.431C13.596 5.41167 13.65 5.399 13.704 5.393C13.758 5.387 13.812 5.384 13.866 5.384C14.6907 5.384 15.3967 5.678 15.984 6.266C16.5713 6.854 16.8653 7.56 16.866 8.384M3.596 17.616H15.596V16.969C15.596 16.7343 15.5373 16.5293 15.42 16.354C15.3027 16.1787 15.092 16.0107 14.788 15.85C14.042 15.4513 13.2553 15.146 12.428 14.934C11.6007 14.722 10.6567 14.616 9.596 14.616C8.53533 14.616 7.591 14.722 6.763 14.934C5.93633 15.146 5.14967 15.4513 4.403 15.85C4.09967 16.01 3.88933 16.178 3.772 16.354C3.65467 16.5293 3.596 16.7343 3.596 16.969V17.616ZM9.596 10.385C10.146 10.385 10.617 10.189 11.009 9.797C11.401 9.405 11.5967 8.934 11.596 8.384C11.5953 7.834 11.3997 7.36333 11.009 6.972C10.6183 6.58067 10.1473 6.38467 9.596 6.384C9.04467 6.38333 8.574 6.57933 8.184 6.972C7.794 7.36467 7.598 7.83533 7.596 8.384C7.594 8.93267 7.79 9.40367 8.184 9.797C8.578 10.1903 9.04867 10.386 9.596 10.384"/></svg>',
  visibility: '<svg class="tcf-icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.005 15.154C13.021 15.154 13.883 14.7983 14.591 14.087C15.299 13.3757 15.6533 12.512 15.654 11.496C15.6547 10.48 15.299 9.61767 14.587 8.909C13.875 8.20033 13.0113 7.846 11.996 7.846C10.9807 7.846 10.1183 8.20167 9.409 8.913C8.69967 9.62433 8.34533 10.4883 8.346 11.505C8.34667 12.5217 8.70233 13.3837 9.413 14.091C10.1237 14.7983 10.9877 15.1527 12.005 15.154ZM12 14.2C11.25 14.2 10.6127 13.9377 10.088 13.413C9.56333 12.8883 9.30067 12.2507 9.3 11.5C9.29933 10.7493 9.562 10.112 10.088 9.588C10.614 9.064 11.2513 8.80133 12 8.8C12.7487 8.79867 13.3863 9.06133 13.913 9.588C14.4397 10.1147 14.702 10.752 14.7 11.5C14.698 12.248 14.4357 12.8857 13.913 13.413C13.3903 13.9403 12.7527 14.2027 12 14.2ZM12 18C10.0227 18 8.20933 17.4767 6.56 16.43C4.91067 15.3833 3.57867 14.012 2.564 12.316C2.48067 12.178 2.42133 12.0423 2.386 11.909C2.35067 11.7757 2.333 11.639 2.333 11.499C2.333 11.359 2.35067 11.2223 2.386 11.089C2.42133 10.9557 2.48067 10.8207 2.564 10.684C3.57933 8.988 4.91133 7.61667 6.56 6.57C8.20867 5.52333 10.022 5 12 5C13.978 5 15.7913 5.52333 17.44 6.57C19.0887 7.61667 20.421 8.98833 21.437 10.685C21.5203 10.8217 21.5797 10.9567 21.615 11.09C21.6503 11.2233 21.6677 11.3603 21.667 11.501C21.6663 11.6417 21.649 11.7783 21.615 11.911C21.581 12.0437 21.5217 12.1787 21.437 12.316C20.4217 14.0127 19.0893 15.3843 17.44 16.431C15.7907 17.4777 13.9773 18.0007 12 18ZM12 17C13.8833 17 15.6127 16.5043 17.188 15.513C18.7633 14.5217 19.9673 13.184 20.8 11.5C19.9667 9.81667 18.7623 8.47933 17.187 7.488C15.6117 6.49667 13.8827 6.00067 12 6C10.1173 5.99933 8.38833 6.49533 6.813 7.488C5.23767 8.48067 4.03333 9.818 3.2 11.5C4.03333 13.1833 5.23767 14.521 6.813 15.513C8.38833 16.505 10.1173 17.0007 12 17Z"/></svg>',
};
// Two-letter monogram from the team name: "Application Security" → AS, "Forensics Lab" → FL.
function teamMonogram(name) {
  const words = String(name || "").split(/\s+/).filter((w) => /^[A-Za-z0-9]/.test(w));
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "?").slice(0, 2);
  return letters.toUpperCase();
}
// A team's color (see TEAM_COLORS in store.js) as CSS variables, for its initials mark.
function teamColor(t) {
  return TEAM_COLORS.find((color) => color.key === t?.color) || TEAM_COLORS[0];
}
function teamMarkStyle(colorOrTeam) {
  const c = colorOrTeam && colorOrTeam.bg ? colorOrTeam : teamColor(colorOrTeam);
  return `--mark-bg:${c.bg};--mark-ink:${c.ink}`;
}
function teamCard(t) {
  const { canManage, head, desc, open } = teamCardParts(t);
  const link = (action, label) =>
    canManage ? `<button type="button" class="tc-tray-action" data-action="${action}" data-team="${esc(t.id)}">${label}</button>` : `<span class="tcf-quiet">${label === "Add Team Members" ? "No Members Yet" : "Nobody Can See Reports"}</span>`;
  const top = `<div class="tcf-top"><span class="tcf-monogram" style="${teamMarkStyle(t)}" aria-hidden="true">${esc(teamMonogram(t.name))}</span><div class="tcf-title">${head}${desc}</div></div>`;
  const members = t.members.length
    ? `<p class="tcf-members">${TC_ICONS.group}<span class="tcf-count"><b>${t.members.length}</b> ${t.members.length === 1 ? "team member" : "team members"}</span></p>`
    : `<p class="tcf-members is-none">${TC_ICONS.group}${link("team-add-students", "Add Team Members")}</p>`;
  let tray;
  if (!t.access.length) tray = `<div class="tc-tray tcf-tray is-action">${TC_ICONS.visibility}${link("team-give-access-from-list", "Give Portal Users Access")}</div>`;
  else {
    const note = t.needsVoucher ? `${pluralize(t.needsVoucher, "needs", "need")} a voucher` : t.pending ? `${pluralize(t.pending, "invite")} pending` : "";
    tray = `<div class="tc-tray tcf-tray"><span class="tc-tray-text">${pluralize(t.access.length, "person", "people")} can see reports</span>${note ? `<span class="tc-note">${note}</span>` : ""}</div>`;
  }
  return `${open(t.members.length ? "" : " is-unstaffed")}<div class="tc-panel tcf-panel">${top}${members}</div>${tray}</article>`;
}

function teamRow(t) {
  const canManage = actorCanBulk();
  const selected = state.teamSel.includes(t.id);
  return `<tr data-team-row="${esc(t.id)}" tabindex="0" class="${selected ? "is-selected" : ""}">${canManage ? `<td class="selection-col"><input type="checkbox" class="row-check team-check" data-team-select="${esc(t.id)}" aria-label="Select ${esc(t.name)}" ${selected ? "checked" : ""}></td>` : ""}<td><div class="person-name">${esc(t.name)}</div><div class="secondary${t.description ? "" : " is-missing"}">${esc(t.description || "No Description")}</div></td><td class="num">${t.members.length || `<span class="team-flag muted">Empty</span>`}</td><td class="num">${t.groups.length}</td><td>${t.access.length ? `<span class="access-cell">${esc(accessNames(t.access))}</span>` : `<span class="team-flag">Not Visible to Anyone</span>`}</td><td class="secondary">${esc(teamDayLabel(t.last))}</td><td class="menu-cell">${teamMenu(t, "row")}</td></tr>`;
}
function teamsListView() {
  teamsState();
  const canManage = actorCanBulk();
  const all = teamRecords().map(teamSummary);
  const chip = TEAMS_CHIPS.find(([key]) => key === state.teamsChip) || TEAMS_CHIPS[0];
  const sort = TEAMS_SORTS.find(([key]) => key === state.teamsSort) || TEAMS_SORTS[0];
  const q = state.teamsQuery.trim().toLowerCase();
  const shown = all
    .filter((t) => chip[2](t) && (!q || `${t.name} ${t.description || ""}`.toLowerCase().includes(q)))
    .sort(sort[2]);
  state.teamSel = state.teamSel.filter((id) => all.some((t) => t.id === id));
  const empty = !shown.length
    ? `<div class="empty teams-empty">${icon("search")}<h2>No Teams Match</h2><p>Try another search or clear the filter.</p>${btn("Clear Filters", "teams-clear-filters")}</div>`
    : "";
  const body =
    state.teamsLayout === "rows"
      ? `<div class="table-wrap" data-spec="teams.rows" data-spec-label="Teams table"><table class="teams-table"><thead><tr>${canManage ? `<th class="selection-col"><input type="checkbox" class="row-check team-check" data-team-select="all" aria-label="Select all visible teams" ${shown.length && shown.every((t) => state.teamSel.includes(t.id)) ? "checked" : ""}></th>` : ""}<th>Team</th><th class="num">Members</th><th class="num">Admin Groups</th><th>Portal Users With Access</th><th>Last Change</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>${shown.map(teamRow).join("")}</tbody></table></div>${empty}`
      : `${empty}<div class="team-grid">${shown.map(teamCard).join("")}${canManage && state.teamsChip === "all" && !q ? `<button type="button" class="team-card team-card-new" data-action="create-team" data-spec="teams.create-card" data-spec-label="Create team card">${icon("plus")}<span>Create Team</span></button>` : ""}</div>`;
  return `${heading("Teams", "Group students for reporting. Teams don't give anyone access to training or funding.", canManage ? btn(icon("plus") + "Create Team", "create-team", "primary") : "", undefined, { sticky: true })}${teamsHealth(all)}<section class="card teams-card" aria-label="Teams">${state.teamSel.length ? teamsBulkBar() : teamsToolbar(all)}${body}</section>`;
}

// ---------- Team page ----------
var TEAM_MEMBER_CHIPS = [
  ["all", "All", () => true],
  ["pending", "Pending invite", (u) => u.status === "Pending invite"],
  ["needsVoucher", "Needs voucher", (u) => u.status === "Needs voucher"],
];
function memberMatches(u) {
  const chip = TEAM_MEMBER_CHIPS.find(([key]) => key === state.teamChip) || TEAM_MEMBER_CHIPS[0];
  const q = state.teamSearch.trim().toLowerCase();
  return chip[2](u) && (!q || `${u.name} ${u.email}`.toLowerCase().includes(q));
}
function teamContext() {
  const team = currentTeam();
  const rows = team ? teamMembers(team) : [];
  return {
    key: "team",
    noun: ["team member", "team members"],
    rows,
    visible: rows.filter(memberMatches),
    run: storeRun,
    canEdit: actorCanBulk(),
    rowFor: (id) => rows.find((u) => u.id === id),
  };
}
function accessContext(team) {
  const rows = db.users.filter((u) => u.type === "portal");
  return { key: "teamAccess", noun: ["person", "people"], rows, visible: rows, run: storeRun, canEdit: actorCanBulk(), rowFor: (id) => rows.find((u) => u.id === id) };
}
function memberMenu(u) {
  const open = state.rowMenu === u.id;
  const canManage = actorCanBulk();
  return `<div class="menu-anchor row-menu-anchor"><button class="icon-btn kebab" aria-label="Actions for ${esc(u.name || u.email)}" aria-expanded="${open}" data-action="row-menu" data-id="${esc(u.id)}">${menuIcon()}</button>${
    open
      ? `<div class="dropdown-menu row-dropdown">${btn("Open Profile", "team-member-profile", "", `data-id="${esc(u.id)}"`)}${canManage ? `${btn("Move to Another Team…", "team-member-move", "", `data-id="${esc(u.id)}"`)}${btn("Remove From Team", "team-member-remove", "", `data-id="${esc(u.id)}"`)}` : ""}</div>`
      : ""
  }</div>`;
}
// The day a member joined the team (their effective date), e.g. "Oct 15, 2026". Shown in full, not
// "Today", because it's a record people check. A member with no date shows a dash with a spoken label.
function teamJoinedLabel(iso) {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return `<span class="unassigned" aria-label="Not recorded">—</span>`;
  return `<time datetime="${esc(iso.slice(0, 10))}">${esc(date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }))}</time>`;
}
function membersPanel(team) {
  const canManage = actorCanBulk();
  const ctx = teamContext();
  const rows = ctx.visible;
  const counts = Object.fromEntries(TEAM_MEMBER_CHIPS.map(([key, , test]) => [key, ctx.rows.filter(test).length]));
  const chips = `<div class="chip-bar" role="group" aria-label="Quick filters">${TEAM_MEMBER_CHIPS.map(
    ([key, label]) => `<button type="button" class="filter-chip${state.teamChip === key ? " active" : ""}" data-action="team-chip" data-chip="${key}" aria-pressed="${state.teamChip === key}">${esc(label)}<span class="chip-count">${counts[key]}</span></button>`,
  ).join("")}</div>`;
  const toolbarHtml = state.selected.length
    ? bulkBarHtml(ctx)
    : `<div class="team-members-toolbar teams-toolbar" data-spec="team.members-toolbar" data-spec-label="Search, filters and Add Team Members"><div class="search">${TEAMS_ICONS.search}<input id="team-member-search" placeholder="Search members" aria-label="Search members" value="${esc(state.teamSearch)}" autocomplete="off"></div>${chips}<span class="teams-toolbar-spacer"></span>${canManage ? btn(icon("plus") + "Add Team Members", "team-add-students", "primary", `data-team="${esc(team.id)}" id="team-add-button"`) : ""}</div>`;
  if (!ctx.rows.length)
    return `<section class="card team-panel" aria-label="Members" data-spec="team.empty" data-spec-label="Empty Team"><div class="empty team-empty">${icon("users")}<h2>No Members Yet</h2><p>Add team members to start reporting on ${esc(team.name)}. You can pick people who are already students, paste a list of emails, or upload a CSV.</p>${canManage ? btn("Add Team Members", "team-add-students", "primary", `data-team="${esc(team.id)}" id="team-add-button"`) : ""}</div></section>`;
  const allChecked = rows.length > 0 && rows.every((u) => state.selected.includes(u.id));
  return `<section class="card people-card team-panel" aria-label="Members" data-spec="team.members" data-spec-label="Members table">${toolbarHtml}<div class="table-wrap"><table class="people-table team-members-table"><colgroup><col class="col-check"><col class="col-person"><col class="col-joined"><col class="col-status"><col class="col-menu"></colgroup><thead><tr><th class="selection-col">${canManage ? checkRow("all", allChecked, "Select all visible members") : ""}</th><th>Name</th><th>Date Joined</th><th>Status</th><th></th></tr></thead><tbody>${
    rows.length
      ? rows
          .map(
            (u) =>
              `<tr${rowHighlight(u)}><td class="selection-col">${canManage ? checkRow(u.id, state.selected.includes(u.id), "Select " + (u.name || u.email)) : `<input type="hidden" data-select="${esc(u.id)}">`}</td><td><div class="person-name">${esc(u.name || u.email)}</div>${personMeta(u, u.email)}</td><td class="joined-cell">${teamJoinedLabel(u.teamJoinedAt)}</td><td class="status-cell">${labelStatus(u.status)}</td><td class="menu-cell">${memberMenu(u)}</td></tr>`,
          )
          .join("")
      : `<tr><td colspan="5"><div class="empty">${icon("search")}<h2>No Members Match</h2><p>Try another name or clear the filter.</p>${btn("Clear Filters", "team-clear-filters")}</div></td></tr>`
  }</tbody></table></div></section>`;
}
function accessPanel(team) {
  const canManage = actorCanBulk();
  const people = teamAccess(team);
  const intro = `<div class="team-panel-head"><p>Portal users with access can see this team's members and reports. They aren't members, and access doesn't change their role.</p>${canManage ? btn(icon("plus") + "Give Access", "team-give-access", "primary", 'id="team-give-access"') : ""}</div>`;
  if (!people.length)
    return `<section class="card team-panel" aria-label="Portal Users With Access" data-spec="team.access" data-spec-label="Portal Users With Access">${intro}<div class="empty team-empty">${icon("groups")}<h2>Nobody Can See This Team Yet</h2><p>Until someone has access, ${esc(team.name)}'s progress doesn't appear in anyone's reports.</p></div></section>`;
  return `<section class="card team-panel" aria-label="Portal Users With Access" data-spec="team.access" data-spec-label="Portal Users With Access">${intro}<div class="table-wrap"><table class="teams-table access-table"><thead><tr><th>Name</th><th>Role</th><th>Other Teams They Can See</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>${people
    .map((u) => {
      const others = u.teams.filter((name) => name !== team.name);
      return `<tr${rowHighlight(u)}><td><div class="access-person"><span class="face" aria-hidden="true">${esc(initial(u.name))}</span><div><div class="person-name">${esc(u.name)}</div><div class="secondary">${esc(u.email)}</div></div></div></td><td>${esc(u.role)}</td><td class="access-others">${others.length ? esc(others.length > 3 ? `${others.slice(0, 3).join(", ")} +${others.length - 3}` : others.join(", ")) : "This Team Only"}</td><td>${labelStatus(u.status)}</td><td class="menu-cell">${canManage ? `<button type="button" class="button small text" data-action="team-remove-access" data-id="${esc(u.id)}">Remove Access</button>` : ""}</td></tr>`;
    })
    .join("")}</tbody></table></div></section>`;
}
// ---------- History filters (ticket 8) ----------
// Search, Action and a date range, combined. Search covers the entry's wording, so it finds people by
// name (the member it happened to or whoever made the change) as well as teams. Dates are the day it was
// recorded, the same day the list is grouped by; a backdated entry still shows its effective date.
const TEAM_HISTORY_ACTIONS = [
  ["joined", "Joined"],
  ["left", "Left"],
  ["moved-in", "Moved In"],
  ["moved-out", "Moved Out"],
  ["access-given", "Access Given"],
  ["access-removed", "Access Removed"],
  ["details", "Team Created or Edited"],
];
const TEAM_HISTORY_YEARS_BACK = 5;
const TEAM_HISTORY_BLANK = { q: "", action: "", from: "", to: "" };
function teamHistoryFilter() {
  state.teamHistoryFilter ??= { ...TEAM_HISTORY_BLANK };
  return state.teamHistoryFilter;
}
function teamHistoryAction(event, team) {
  const change = event.subjectId && event.changes?.find((item) => item.field === "team");
  if (change) {
    if (change.to === team.name) return change.from ? "moved-in" : "joined";
    if (change.from === team.name) return change.to ? "moved-out" : "left";
  }
  if (event.action === "portal.team_access_added") return "access-given";
  if (event.action === "portal.team_access_removed") return "access-removed";
  if (event.action?.startsWith("team.")) return "details";
  return "other";
}
function localDayKey(iso) {
  return dayKey(new Date(iso));
}
function teamHistoryMatches(events, team, f) {
  const q = f.q.trim().toLowerCase();
  return events.filter((event) => {
    if (f.action && teamHistoryAction(event, team) !== f.action) return false;
    const day = localDayKey(event.at);
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
    if (q && !`${plainText(describeEvent(event))} ${event.subjectName || ""} ${event.actorName || ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}
function teamHistoryActive(f) {
  return Boolean(f.q.trim() || f.action || f.from || f.to);
}
// "Oct 1 – Nov 23, 2026", "Nov 23, 2026" for one day, or "Any Date".
function historyRangeLabel(f) {
  if (!f.from) return "Any Date";
  if (f.from === f.to) return joinLong(f.from);
  const a = keyDate(f.from);
  const b = keyDate(f.to);
  const sameYear = a.getFullYear() === b.getFullYear();
  return `${a.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })} – ${joinLong(f.to)}`;
}
function historyDateField(f) {
  return `<div class="field history-date-field"><span class="history-date-label" id="team-history-range-label">Date Range</span><div class="history-date${f.from ? " has-value" : ""}"><button type="button" class="history-date-button" id="team-history-range" data-action="team-history-date" aria-haspopup="dialog" aria-expanded="false" aria-labelledby="team-history-range-label team-history-range-value">${icon("schedule")}<span id="team-history-range-value">${esc(historyRangeLabel(f))}</span></button>${f.from ? `<button type="button" class="history-date-clear" data-action="team-history-date-clear" aria-label="Clear Date Range">${icon("close")}</button>` : ""}</div></div>`;
}
function historyFiltersHtml(team, events, f) {
  const counts = new Map();
  for (const event of events) counts.set(teamHistoryAction(event, team), (counts.get(teamHistoryAction(event, team)) || 0) + 1);
  const option = (value, text, chosen) => `<option value="${esc(value)}"${value === chosen ? " selected" : ""}>${esc(text)}</option>`;
  // Only the kinds of change this team's History holds, with how many of each.
  const actionOptions = TEAM_HISTORY_ACTIONS.filter(([key]) => counts.get(key) || key === f.action)
    .map(([key, label]) => option(key, `${label} (${counts.get(key) || 0})`, f.action))
    .join("");
  return `<form class="activity-filters team-history-filters" role="search" aria-label="Filter History" onsubmit="return false" data-spec="team.history-filters" data-spec-label="History filters"><div class="field history-search-field"><label for="team-history-search">Search</label><div class="search">${TEAMS_ICONS.search}<input id="team-history-search" type="search" placeholder="Search by name, team or action" value="${esc(f.q)}" autocomplete="off" aria-describedby="team-history-search-hint"></div><span class="sr-only" id="team-history-search-hint">Finds the member a change was about, or the person who made it, by name.</span></div><div class="field"><label for="team-history-action">Action</label><select id="team-history-action" data-history-filter="action">${option("", "All Actions", f.action)}${actionOptions}</select></div>${historyDateField(f)}</form>`;
}
function historyResultsHtml(team, events, f) {
  const all = store.snapshot().events;
  const matching = teamHistoryMatches(events, team, f);
  const visible = matching.slice(0, state.teamHistoryShown);
  const active = teamHistoryActive(f);
  const noun = (n) => (n === 1 ? "entry" : "entries");
  const status = active ? `Showing ${matching.length} of ${events.length} ${noun(events.length)}` : `${events.length} ${noun(events.length)}`;
  const head = `<div class="history-summary"><p class="activity-summary" role="status">${esc(status)}</p>${active ? btn("Clear Filters", "team-history-clear", "text small") : ""}</div>`;
  if (!matching.length)
    return `${head}<div class="profile-empty activity-empty history-empty">${icon("schedule")}<h3>No Entries Match</h3><p>Nothing in this team's History matches all of these filters. Try a wider date range or fewer filters.</p>${btn("Clear Filters", "team-history-clear")}</div>`;
  return `${head}${groupEventsByDay(visible)
    .map(
      (group) =>
        `<section class="activity-day"><h3>${esc(group.label)}</h3><ul aria-label="Activity on ${esc(group.label)}">${group.events.map((event) => activityEntryHtml(event, all, state.teamHistoryOpen.includes(event.id), "team-history-toggle")).join("")}</ul></section>`,
    )
    .join("")}${matching.length > visible.length ? `<div class="activity-more">${btn(`Show More (${matching.length - visible.length})`, "team-history-more", "small")}</div>` : ""}`;
}
function historyPanel(team) {
  const events = teamEvents(team);
  if (!events.length)
    return `<section class="card team-panel" aria-label="History"><div class="empty team-empty">${icon("schedule")}<h2>No History Yet</h2><p>Changes to this team and its members will appear here.</p></div></section>`;
  const f = teamHistoryFilter();
  return `<section class="card team-panel team-history" aria-label="History" data-spec="team.history" data-spec-label="Team History">${historyFiltersHtml(team, events, f)}<div id="team-history-results">${historyResultsHtml(team, events, f)}</div></section>`;
}
// Filtering repaints only the results, so the search box keeps its focus and caret.
function paintTeamHistory() {
  const team = teamById(state.teamId);
  const box = document.getElementById("team-history-results");
  if (!team || !box) return render();
  box.innerHTML = historyResultsHtml(team, teamEvents(team), teamHistoryFilter());
}
function refreshTeamHistory(focusSelector) {
  render();
  if (focusSelector) document.querySelector(focusSelector)?.focus();
}
function openHistoryDate() {
  const f = teamHistoryFilter();
  const max = dayKey(new Date());
  const min = `${new Date().getFullYear() - TEAM_HISTORY_YEARS_BACK}-01-01`;
  openDatePicker({
    trigger: document.getElementById("team-history-range"),
    label: "Date Range",
    range: true,
    value: { start: f.from, end: f.to },
    min,
    max,
    align: "left",
    dataSpec: "team.history-date-picker",
    validate: (key) => (!keyDate(key) ? "Enter a valid date." : key > max ? "The date can't be in the future." : key < min ? `Choose a date after ${joinLong(min)}.` : ""),
    apply({ start, end }) {
      f.from = start;
      f.to = end;
      state.teamHistoryShown = 20;
      refreshTeamHistory("#team-history-range");
    },
  });
}
// ---------- Team page ----------
// A header, three tabs (each with a count and a preview) joined to the selected tab's panel beneath.
var TEAM_TABS = ["members", "access", "history"];
function teamTile(key, team, s, events) {
  const selected = state.teamTab === key;
  // Figma (node 3254:12002): a white card per tab with its name, a large count and a one-line preview.
  // The selected one gets a cyan outline. History has no count: its preview sits at the foot of the card.
  const label = (long, short) => `<span class="team-tile-label"><span class="long">${long}</span><span class="short" aria-hidden="true">${short}</span></span>`;
  const count = (n, one, many) => `<span class="team-tile-count">${n}<span class="sr-only"> ${n === 1 ? one : many}</span></span>`;
  let body;
  if (key === "members") {
    const active = s.members.filter((u) => u.status === "Active").length;
    const parts = [
      [active, "Active"],
      [s.pending, "Pending"],
      [s.needsVoucher, "Needs Voucher"],
    ].filter(([n]) => n);
    body = `${label("Members", "Members")}${count(s.members.length, "team member", "team members")}<span class="team-tile-detail">${parts.length ? parts.map(([n, text]) => `${n} ${text}`).join(", ") : "No Members Yet"}</span>`;
  } else if (key === "access") {
    body = `${label("Portal Users With Access", "Access")}${count(s.access.length, "person", "people")}<span class="team-tile-detail">${
      s.access.length ? `<span class="team-tile-names">${esc(accessNames(s.access))}</span>` : `<span class="team-flag">Not Visible to Anyone</span>`
    }</span>`;
  } else {
    const latest = events[0];
    body = `${label("History", "History")}<span class="sr-only">${pluralize(events.length, "change")}</span><span class="team-tile-detail is-foot">${
      latest ? `Last change:<br>${esc(teamDayLabel(latest.at))}${latest.actorName ? ` by ${esc(latest.actorName)}` : ""}` : `Created ${esc(teamDayLabel(team.createdAt))}`
    }</span>`;
  }
  return `<button type="button" role="tab" class="team-tile" id="team-tab-${key}" aria-selected="${selected}" aria-controls="team-panel" tabindex="${selected ? 0 : -1}" data-action="team-tab" data-tab="${key}">${body}</button>`;
}
function teamPageView() {
  teamsState();
  const team = currentTeam();
  if (!team) {
    state.teamId = null;
    return teamsListView();
  }
  const s = teamSummary(team);
  const events = teamEvents(team);
  const canManage = actorCanBulk();
  const panel = state.teamTab === "access" ? accessPanel(team) : state.teamTab === "history" ? historyPanel(team) : membersPanel(team);
  const description = team.description
    ? `<p class="team-desc">${esc(team.description)}</p>`
    : `<p class="team-desc is-missing">${canManage ? `<button type="button" class="button-link" data-action="team-edit" data-team="${esc(team.id)}">Add a Description</button> so people can tell similar teams apart.` : "No Description"}</p>`;
  return `${breadcrumb([{ label: "Teams", action: "teams-back" }, { label: team.name }])}<header class="team-hero" data-spec="team.header" data-spec-label="Team header"><span class="tcf-monogram team-hero-mark" style="${teamMarkStyle(team)}" aria-hidden="true">${esc(teamMonogram(team.name))}</span><div class="team-hero-text"><h1 class="team-title">${esc(team.name)}</h1>${description}<p class="team-meta">Created by ${esc(personName(team.createdBy))} on ${esc(new Date(team.createdAt).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" }))}</p></div>${canManage ? teamMenu(team, "page") : ""}</header><div class="team-tiles" role="tablist" aria-label="${esc(team.name)}" data-spec="team.tabs" data-spec-label="Team summary tabs">${TEAM_TABS.map((key) => teamTile(key, team, s, events)).join("")}</div><div class="team-panel-wrap" role="tabpanel" id="team-panel" aria-labelledby="team-tab-${state.teamTab}">${panel}</div>`;
}

// Switching tabs: the cyan outline moves to the new card (a CSS transition), the panel eases to its new height, and the new
// panel slides in from the side you moved towards, its rows following one after another.
function switchTeamTab(tab) {
  const fromIndex = TEAM_TABS.indexOf(state.teamTab);
  const toIndex = TEAM_TABS.indexOf(tab);
  const wrap = document.getElementById("team-panel");
  const before = wrap ? wrap.getBoundingClientRect().height : 0;
  state.teamTab = tab;
  state.selected = [];
  state.rowMenu = null;
  render();
  document.getElementById(`team-tab-${tab}`)?.focus({ preventScroll: true });
  if (fromIndex === toIndex || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const next = document.getElementById("team-panel");
  if (!next) return;
  const after = next.getBoundingClientRect().height;
  if (before && Math.abs(after - before) > 1) {
    next.animate([{ height: `${before}px` }, { height: `${after}px` }], { duration: 380, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
  }
  const panel = next.firstElementChild;
  if (panel) {
    panel.style.setProperty("--team-dx", `${toIndex > fromIndex ? 24 : -24}px`);
    panel.classList.add("team-panel-in");
    panel.addEventListener("animationend", (e) => e.target === panel && panel.classList.remove("team-panel-in"));
  }
  next.querySelectorAll("tbody > tr, .activity-day").forEach((el, i) => {
    el.classList.add(el.matches("tr") ? "motion-row" : "motion-in");
    el.style.setProperty("--motion-delay", `${80 + Math.min(i, 12) * 22}ms`);
  });
}

// Opening a team, or going back: the team's name travels between its card (or row) and the page title,
// while the rest of the page changes around it.
function teamNameEl(id) {
  return document.getElementById(`team-card-${id}`) || document.querySelector(`[data-team-row="${CSS.escape(id)}"] .person-name`);
}
function flyTitle(fromRect, fromSize, target) {
  if (!fromRect || !target || !target.animate) return;
  const to = target.getBoundingClientRect();
  const size = parseFloat(getComputedStyle(target).fontSize) || 1;
  const scale = fromSize / size;
  target.style.transformOrigin = "0 0";
  target.animate(
    [{ transform: `translate(${fromRect.left - to.left}px, ${fromRect.top - to.top}px) scale(${scale})` }, { transform: "none" }],
    { duration: 560, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
  );
}
function changeTeamPage(change, fromEl, findTarget) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fromRect = fromEl && !still ? fromEl.getBoundingClientRect() : null;
  const fromSize = fromEl ? parseFloat(getComputedStyle(fromEl).fontSize) : 0;
  const sameView = state.view === "teams";
  if (sameView && !still) ghostOutgoingPage();
  change();
  if (still) return;
  const main = document.getElementById("main");
  if (sameView && main) staggerIn(main, PAGE_DELAY);
  const target = findTarget();
  if (!fromRect || !target) return;
  // The travelling title must be visible from the start, so its block doesn't fade in.
  const block = target.closest(".team-hero, .team-card, tr");
  if (block) {
    // Everything around the title waits, then settles in once the title has nearly landed.
    block.classList.remove("motion-in", "motion-row");
    let delay = 240;
    for (let el = target; el && el !== block; el = el.parentElement) {
      [...el.parentElement.children].forEach((sib) => {
        if (sib === el) return;
        sib.classList.add("motion-in");
        sib.style.setProperty("--motion-delay", `${delay}ms`);
        delay += 50;
      });
    }
  }
  flyTitle(fromRect, fromSize, target);
}

// ---------- Wiring into the app ----------
const teamsBaseContent = content;
content = function () {
  if (state.view === "teams") return state.teamId ? teamPageView() : teamsListView();
  return teamsBaseContent();
};
// A profile opened from a team (Members or Portal Users With Access) trails back through that team.
// "Teams" uses the sidebar's own navigate action, which already clears the open team.
// The sidebar follows the same route: a profile opened from a team keeps Groups → Teams current.
const teamsBaseNavView = navView;
navView = function () {
  if (state.view === "profile" && state.profileReturnTeam && teamById(state.profileReturnTeam)) return "teams";
  return teamsBaseNavView();
};
const teamsBaseProfileCrumbs = profileCrumbs;
profileCrumbs = function (current) {
  const team = state.profileReturnTeam && teamById(state.profileReturnTeam);
  if (!team) return teamsBaseProfileCrumbs(current);
  return breadcrumb([{ label: "Teams", action: "navigate", attrs: 'data-view="teams"' }, { label: team.name, action: "team-return" }, { label: current }]);
};
const teamsBaseBulkContext = bulkContext;
bulkContext = function () {
  if (state.view === "teams" && state.teamId && (state.teamTab || "members") === "members") return teamContext();
  return teamsBaseBulkContext();
};
const teamsBaseMainActions = mainActions;
mainActions = function (ctx) {
  if (ctx.key === "team") return [["team-move", "Move to Another Team"], ["adminGroup", "Set Admin Group"], ["team-remove", "Remove From Team"]];
  return teamsBaseMainActions(ctx);
};
const teamsBaseMoreItems = moreMenuItems;
moreMenuItems = function (ctx) {
  if (ctx.key === "team") return [["export", "Export Selected"]];
  return teamsBaseMoreItems(ctx);
};
const teamsBaseBulkPicker = openBulkPicker;
openBulkPicker = function (ctx, kind, anchor) {
  if (ctx.key === "team" && kind === "team-move") return openMovePicker(selectedRows(ctx), anchor, `[data-action="bulk-open"][data-kind="team-move"]`);
  if (ctx.key === "team" && kind === "team-remove") return removeMembers(selectedRows(ctx));
  return teamsBaseBulkPicker(ctx, kind, anchor);
};
const teamsBaseOpenProfile = openProfile;
openProfile = function (id) {
  const fromTeam = state.view === "teams" && state.teamId ? state.teamId : null;
  // Set the route before the profile renders, so the trail, sidebar and address never show a stale team.
  state.profileReturnTeam = fromTeam;
  state.profileReturnTab = fromTeam ? state.teamTab || "members" : null;
  teamsBaseOpenProfile(id);
};

// ---------- Moving and removing members ----------
function openMovePicker(rows, anchor, returnSelector) {
  const team = currentTeam();
  const others = db.teams.filter((name) => name !== team.name);
  openPopover(anchor, {
    title: rows.length === 1 ? `Move ${rows[0].name || rows[0].email} to` : `Move ${pluralize(rows.length, "team member")} to`,
    items: others.map((name) => ({ value: name, label: name })),
    placeholder: "Search teams",
    returnSelector,
    footer: [{ label: "Create a New Team", run: () => createTeamThen((name) => moveMembers(rows, name)) }],
    onPick: (name) => moveMembers(rows, name),
  });
}
function finishMemberChange(result, message, extra = []) {
  state.selected = [];
  state.rowMenu = null;
  const ctx = teamContext();
  const actions = [];
  if (result.applied.length && result.undoId) actions.push({ label: "Undo", run: () => undoBulk(ctx, result) });
  actions.push(...extra);
  if (result.skipped.length) actions.push({ label: "Details", run: () => showBulkResult(ctx, "team", {}, result) });
  const skipped = result.skipped.length ? ` · ${result.skipped.length} skipped` : "";
  toastWith(result.applied.length ? message + skipped : `No changes made${skipped}`, actions);
  render();
}
function moveMembers(rows, name) {
  const target = teamRecords().find((t) => t.name === name);
  const result = storeRun("team", rows.map((r) => r.id), { team: name });
  if (!result) return;
  finishMemberChange(result, `Moved ${pluralize(result.applied.length, "team member")} to ${name}`, target ? [{ label: "View Team", run: () => openTeam(target.id) }] : []);
}
function removeMembers(rows) {
  const team = currentTeam();
  const result = storeRun("team", rows.map((r) => r.id), { team: "" });
  if (!result) return;
  finishMemberChange(result, `Removed ${pluralize(result.applied.length, "team member")} from ${team.name}. They're still students.`);
}

// ---------- Navigation ----------
function openTeam(id, tab = "members") {
  teamsState();
  state.teamId = id;
  state.teamTab = tab;
  state.teamSearch = "";
  state.teamChip = "all";
  state.teamHistoryShown = 20;
  state.teamHistoryFilter = { ...TEAM_HISTORY_BLANK };
  state.teamMenu = null;
  state.profileReturnTeam = null;
  changeTeamPage(() => navigate("teams"), teamNameEl(id), () => document.querySelector(".team-title"));
}
function leaveTeam() {
  const id = state.teamId;
  state.teamId = null;
  state.teamMenu = null;
  changeTeamPage(() => navigate("teams"), document.querySelector(".team-title"), () => teamNameEl(id));
}

// ---------- Create, edit and remove ----------
// Color swatches: radio buttons (so arrow keys move between them), each showing the team's initials in that color.
function teamColorField(name, chosen) {
  const initials = esc(teamMonogram(name || "Team"));
  return `<fieldset class="field team-color-field"><legend>Color</legend><div class="team-swatches">${TEAM_COLORS.map(
    (c) => `<label class="team-swatch" style="${teamMarkStyle(c)}" title="${esc(c.label)}"><input type="radio" name="color" value="${esc(c.key)}" ${c.key === chosen ? "checked" : ""}><span class="team-swatch-mark" aria-hidden="true">${initials}</span><span class="sr-only">${esc(c.label)}</span></label>`,
  ).join("")}</div><p class="hint">Helps people tell teams apart on cards and the team page. The name always shows too.</p></fieldset>`;
}
function teamForm({ title, submit, name = "", description = "", id = "", color = "" }) {
  state.modal = "team-form";
  const chosen = color || nextTeamColor(teamRecords());
  openModal(
    title,
    "",
    `<form id="team-form" data-team="${esc(id)}"><div class="field"><label for="team-form-name">Team Name</label><input id="team-form-name" name="name" required autocomplete="off" value="${esc(name)}" placeholder="For example, Cloud Platform"></div><div class="field"><label for="team-form-description">Description <span class="optional">Optional</span></label><textarea id="team-form-description" name="description" rows="3" placeholder="What this team does, so people can tell it apart from similar teams">${esc(description)}</textarea></div>${teamColorField(name, chosen)}<p class="inline-error" id="team-form-error" role="alert"></p><p class="hint">Teams are for reporting. Adding someone to a team doesn't change their voucher, admin group or access.</p></form>`,
    `<div class="actions">${btn("Cancel", "close-modal", "text")}<button class="button primary" type="submit" form="team-form">${esc(submit)}</button></div>`,
    "",
    true,
  );
  $("#team-form-name")?.focus();
}
function openDeleteTeam(id) {
  const team = teamById(id);
  if (!team) return;
  const s = teamSummary(team);
  const others = db.teams.filter((name) => name !== team.name);
  state.modal = "team-delete";
  state.deleteTeamId = id;
  const members = s.members.length;
  const move = members
    ? `<p>${pluralize(members, "team member is", "team members are")} in this team. Choose where they go.</p><div class="choice-list" role="radiogroup" aria-label="Where Team Members Go">${
        others.length
          ? `<label class="choice"><input type="radio" name="team-delete-mode" value="move" checked><span class="choice-text">Move Them To</span><select id="team-delete-target" aria-label="Team to Move Them To">${others.map((name) => `<option>${esc(name)}</option>`).join("")}</select></label>`
          : ""
      }<label class="choice"><input type="radio" name="team-delete-mode" value="clear" ${others.length ? "" : "checked"}><span class="choice-text">Leave Them With No Team<small>You can add them to a team later.</small></span></label></div>`
    : `<p>${esc(team.name)} has no team members.</p>`;
  openModal(
    `Remove ${esc(team.name)}?`,
    "",
    `<div data-spec="teams.delete-dialog" data-spec-label="Remove team dialog">${move}<p class="hint team-delete-history">The team’s history stays in the activity log.</p>${typeConfirmField("team-delete-name", team.name, "Removing a team can’t be undone.")}</div>`,
    `<div class="actions">${btn("Cancel", "close-modal", "text")}${btn("Remove Team", "team-delete-confirm", "danger", 'id="team-delete-confirm" disabled')}</div>`,
    "",
    true,
  );
}
function syncDeleteConfirm() {
  const button = $("#team-delete-confirm");
  const team = teamById(state.deleteTeamId);
  if (button && team) button.disabled = !typeConfirmMatches("team-delete-name", team.name);
}
function confirmDeleteTeam() {
  const team = teamById(state.deleteTeamId);
  if (!team || !typeConfirmMatches("team-delete-name", team.name)) return;
  const members = teamMembers(team);
  const mode = document.querySelector("input[name=team-delete-mode]:checked")?.value;
  const target = $("#team-delete-target")?.value;
  try {
    let lost = 0;
    dispatch((st) => {
      if (members.length) st.bulk("team", members.map((u) => u.id), { team: mode === "move" ? target : "" });
      lost = st.deleteTeam(team.id);
    });
    $("#modal").close();
    state.modal = null;
    state.teamSel = (state.teamSel || []).filter((id) => id !== team.id);
    if (state.teamId === team.id) state.teamId = null;
    navigate("teams");
    toast(`Removed ${team.name}${members.length ? `. ${pluralize(members.length, "team member")} ${mode === "move" ? `moved to ${target}` : "now in no team"}` : ""}${lost ? `. ${pluralize(lost, "person", "people")} lost access` : ""}.`);
  } catch (error) {
    db = store.view();
    render();
    toast(error.message);
  }
}
function openBulkDeleteTeams() {
  const chosen = state.teamSel.map(teamById).filter(Boolean).map(teamSummary);
  const deletable = chosen.filter((t) => !t.members.length);
  const kept = chosen.filter((t) => t.members.length);
  state.modal = "teams-bulk-delete";
  state.bulkDeleteIds = deletable.map((t) => t.id);
  openModal(
    deletable.length ? `Remove ${pluralize(deletable.length, "empty team")}?` : "These teams have members",
    "",
    `${deletable.length ? `<p class="bulk-line">${deletable.map((t) => esc(t.name)).join(", ")}</p>` : ""}${deletable.some((t) => t.access.length) ? `<p class="bulk-line">Portal users with access to ${deletable.length === 1 ? "it" : "them"} will lose that access.</p>` : ""}${deletable.length ? typeConfirmField("teams-bulk-delete-name", bulkTeamsPhrase(deletable), "Removing a team can’t be undone.") : ""}${kept.length ? `<div class="bulk-skipped"><p><strong>${pluralize(kept.length, "team")} will be kept</strong></p><ul>${kept.map((t) => `<li><strong>${esc(t.name)}</strong>: ${pluralize(t.members.length, "member")}. Open the team to move them, then remove it.</li>`).join("")}</ul></div>` : ""}`,
    `<div class="actions">${btn(deletable.length ? "Cancel" : "Close", "close-modal", deletable.length ? "text" : "primary")}${deletable.length ? btn(`Remove ${pluralize(deletable.length, "team")}`, "teams-bulk-delete-confirm", "danger", 'id="teams-bulk-delete-confirm" disabled') : ""}</div>`,
    "",
    true,
  );
}
// One team: type its name. Several: type the count, as in "3 teams".
function bulkTeamsPhrase(teams) {
  return teams.length === 1 ? teams[0].name : pluralize(teams.length, "team");
}
function bulkTeamsConfirmed() {
  const teams = (state.bulkDeleteIds || []).map(teamById).filter(Boolean);
  return teams.length > 0 && typeConfirmMatches("teams-bulk-delete-name", bulkTeamsPhrase(teams));
}
function confirmBulkDeleteTeams() {
  if (!bulkTeamsConfirmed()) return;
  const ids = state.bulkDeleteIds || [];
  try {
    dispatch((st) => ids.forEach((id) => st.deleteTeam(id)));
    $("#modal").close();
    state.modal = null;
    state.teamSel = [];
    render();
    toast(`Removed ${pluralize(ids.length, "team")}`);
  } catch (error) {
    db = store.view();
    render();
    toast(error.message);
  }
}

// ---------- Portal users with access ----------
function openGiveAccess(team, anchor) {
  const people = db.users.filter((u) => u.type === "portal" && !u.teams.includes(team.name));
  if (!people.length) return toast("Every portal user already has access to this team.");
  openPopover(anchor, {
    title: `Give access to ${team.name}`,
    items: people.map((u) => ({ value: u.id, label: `${u.name} · ${u.role}` })),
    multi: true,
    placeholder: "Search portal users",
    note: "They'll see this team's members and reports. Their role doesn't change.",
    applyLabel: "Give Access",
    returnSelector: "#team-give-access",
    onPick: (ids) => {
      const ctx = accessContext(team);
      runBulkFlow(ctx, "portalAccess", { field: "team", mode: "add", names: [team.name] }, ids.map((id) => ctx.rowFor(id)).filter(Boolean));
    },
  });
}

// ---------- Add Team Members to a team: one dialog, three tabs ----------
// Choose Existing Team Members (pick from the directory), Invite New Team Members (the same entry form as
// Students → Add Students → Individuals) and Upload a CSV (the same import). All three live in the app's
// one dialog under one title, so switching tabs swaps the content without replaying the entrance.
// Invite and CSV are the existing flows with this team filled in; once a student is saved or a file is
// chosen the tabs step aside, because the person has committed to that route.
var TEAM_ADD_TABS = [
  ["choose", "Choose Existing Team Members"],
  ["invite", "Invite New Team Members"],
  ["csv", "Upload a CSV"],
];
function addPanelState() {
  return state.addPanel;
}
// ---------- Date joined (ticket 6) ----------
// One effective date for everyone added in one go, in all three tabs. It defaults to today and can go
// back up to two years, never forward. Stored as midday UTC on that day (or now, for today), so it shows
// as the same day in any US time zone.
var TEAM_JOIN_YEARS_BACK = 2;
function dayKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function joinLimits() {
  const today = new Date();
  const earliest = new Date(today);
  earliest.setFullYear(today.getFullYear() - TEAM_JOIN_YEARS_BACK);
  return { min: dayKey(earliest), max: dayKey(today) };
}
function joinError(key) {
  const { min, max } = joinLimits();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || "") || Number.isNaN(Date.parse(key))) return "Enter a valid date.";
  if (key > max) return "The date can't be in the future.";
  if (key < min) return `Choose a date within the last ${TEAM_JOIN_YEARS_BACK} years.`;
  return "";
}
function joinIso(key) {
  return key === joinLimits().max ? new Date().toISOString() : `${key}T12:00:00.000Z`;
}
// The chosen date, or null after showing why it can't be used (the picker opens so it can be fixed).
function checkedJoinDate() {
  const p = addPanelState();
  if (!p) return null;
  const error = joinError(p.joinedOn);
  p.joinError = error;
  const message = document.getElementById("team-join-error");
  if (message) message.textContent = error;
  if (error) openJoinPicker();
  return error ? null : joinIso(p.joinedOn);
}
// The date as people read it: "Today", or "Nov 3, 2026".
function joinLabel(key) {
  if (key === joinLimits().max) return "Today";
  return joinLong(key) || "Choose a Date";
}
function joinLong(key) {
  const date = keyDate(key);
  return date ? date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
}
function keyDate(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || "")) return null;
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return date.getMonth() === m - 1 ? date : null;
}
// Typed dates: "11/3/2026", "11-3-26" or "Nov 3, 2026". Returns a day key or "".
function parseJoinText(text) {
  const raw = String(text || "").trim();
  const us = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  let date = null;
  if (us) {
    const year = us[3].length === 2 ? 2000 + Number(us[3]) : Number(us[3]);
    date = new Date(year, Number(us[1]) - 1, Number(us[2]));
    if (date.getMonth() !== Number(us[1]) - 1) date = null;
  } else if (/[a-z]/i.test(raw) && /\d{4}/.test(raw)) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  return date ? dayKey(date) : "";
}
// Sits beside the dialog's primary button: "Date Joined [Today]". Clicking it opens a calendar
// (designed in SANS UI, Date picker menu, single date) that can also be typed into. Nothing changes
// until Apply.
function teamJoinControl() {
  const p = addPanelState();
  const error = p.joinError || "";
  return `<div class="team-join" data-spec="teams.add-date" data-spec-label="Date joined"><span class="team-join-label" id="team-join-label">Date Joined</span><button type="button" class="team-join-button" data-action="team-join-edit" aria-haspopup="dialog" aria-expanded="false" aria-labelledby="team-join-label team-join-value" aria-describedby="team-join-hint team-join-error">${icon("schedule")}<span id="team-join-value">${esc(joinLabel(p.joinedOn))}</span>${icon("chevron")}</button><span class="sr-only" id="team-join-hint">Applies to everyone you add now. Choose an earlier date if they joined the team before today.</span><p class="team-join-error" id="team-join-error" role="alert">${esc(error)}</p></div>`;
}

// ---------- The calendar ----------
// One date picker (SANS UI "Date picker menu") shared by Date Joined (single date, Figma 1150:6988) and
// the History date range (range, Figma 1150:1926). openDatePicker(spec) takes:
//   trigger   the button that opens it (gets aria-expanded; focus returns to it)
//   label     what is being chosen, e.g. "Date Joined"
//   min, max  day keys outside which days are disabled
//   validate  (key) => error message or ""
//   single:  value (day key or "") and apply(key)
//   range:   range: true, value { start, end } (keys or "") and apply({ start, end })
// US calendars: weeks start on Sunday.
const DATE_WEEKDAYS = [["Su", "Sunday"], ["Mo", "Monday"], ["Tu", "Tuesday"], ["We", "Wednesday"], ["Th", "Thursday"], ["Fr", "Friday"], ["Sa", "Saturday"]];
// The open picker: { spec, root, view: Date (first of month), focus: key, draft: key (single) or
// start/end/hover (range) }
let joinPicker = null;
const DATE_ARROW_BACK = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 12H5m0 0 6 6m-6-6 6-6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const DATE_ARROW_NEXT = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14m0 0-6-6m6 6-6 6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// Rolling ranges ending today.
const DATE_PRESETS = [
  ["week", "Last Week", (d) => d.setDate(d.getDate() - 6)],
  ["month", "Last Month", (d) => d.setMonth(d.getMonth() - 1, d.getDate() + 1)],
  ["year", "Last Year", (d) => d.setFullYear(d.getFullYear() - 1, d.getMonth(), d.getDate() + 1)],
];
function presetRange(key) {
  const preset = DATE_PRESETS.find(([k]) => k === key);
  const start = new Date();
  preset[2](start);
  return { start: dayKey(start), end: dayKey(new Date()) };
}
function datePickerHtml(spec) {
  const label = esc(spec.label);
  const month = `<div class="date-pop-month"><button type="button" class="date-pop-nav" data-date-nav="-1" aria-label="Previous Month">${DATE_ARROW_BACK}</button><p class="date-pop-title" aria-live="polite"></p><button type="button" class="date-pop-nav" data-date-nav="1" aria-label="Next Month">${DATE_ARROW_NEXT}</button></div>`;
  const field = (which, name) => `<input type="text" class="date-pop-input" id="date-pop-${which}" data-date-field="${which}" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="mm/dd/yyyy" aria-label="${name}, mm/dd/yyyy" aria-describedby="date-pop-text-error">`;
  const entry = spec.range
    ? `<div class="date-pop-entry is-range">${field("start", "Start Date")}<span class="date-pop-dash" aria-hidden="true">–</span>${field("end", "End Date")}</div><div class="date-pop-presets" role="group" aria-label="Quick Ranges">${DATE_PRESETS.map(([key, text]) => `<button type="button" class="date-pop-preset" data-date-preset="${key}">${text}</button>`).join("")}</div>`
    : `<div class="date-pop-entry">${field("single", label)}<button type="button" class="date-pop-today" data-date-today>Today</button></div>`;
  return `<div class="date-pop${spec.range ? " is-range" : ""}" role="dialog" aria-modal="false" aria-label="Choose ${label}" data-spec="${esc(spec.dataSpec || "teams.add-date-picker")}" data-spec-label="${label} picker"><div class="date-pop-content">${month}${entry}<p class="date-pop-error" id="date-pop-text-error" role="alert"></p><div class="date-pop-grid" role="grid" aria-label="${label}"${spec.range ? ' aria-multiselectable="true"' : ""}></div></div><div class="date-pop-footer"><button type="button" class="button" data-date-cancel>Cancel</button><button type="button" class="button primary" data-date-apply>Apply</button></div></div>`;
}
// The range as drawn: the chosen start and end, or start to the hovered day while picking the end.
function drawnRange() {
  const p = joinPicker;
  if (!p.spec.range || !p.start) return null;
  let end = p.end || (p.hover && p.hover !== p.start ? p.hover : "");
  if (!end) return { start: p.start, end: p.start };
  return end < p.start ? { start: end, end: p.start } : { start: p.start, end };
}
function paintJoinPicker(focusDay) {
  if (!joinPicker) return;
  const { root, view, spec } = joinPicker;
  const { min, max } = spec;
  const today = dayKey(new Date());
  const month = view.getMonth();
  root.querySelector(".date-pop-title").textContent = view.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const prevEnd = new Date(view.getFullYear(), month, 0);
  const nextStart = new Date(view.getFullYear(), month + 1, 1);
  root.querySelector('[data-date-nav="-1"]').disabled = dayKey(prevEnd) < min;
  root.querySelector('[data-date-nav="1"]').disabled = dayKey(nextStart) > max;
  const todayButton = root.querySelector("[data-date-today]");
  if (todayButton) todayButton.disabled = today < min || today > max;
  const range = drawnRange();
  const chosen = spec.range ? [joinPicker.start, joinPicker.end].filter(Boolean) : [joinPicker.draft];
  const start = new Date(view.getFullYear(), month, 1 - view.getDay());
  const focus = joinPicker.focus;
  const head = `<div class="date-pop-row" role="row">${DATE_WEEKDAYS.map(([short, long]) => `<span class="date-pop-weekday" role="columnheader"><abbr title="${long}">${short}</abbr></span>`).join("")}</div>`;
  let rows = "";
  for (let w = 0; w < 6; w += 1) {
    let cells = "";
    for (let d = 0; d < 7; d += 1) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d);
      const key = dayKey(date);
      const out = key < min || key > max;
      const ends = range && range.start !== range.end;
      const inBand = ends && key >= range.start && key <= range.end;
      const selected = range ? key === range.start || key === range.end : chosen.includes(key);
      const classes = [
        "date-pop-day",
        date.getMonth() !== month && "is-outside",
        key === today && "is-today",
        selected && "is-selected",
        inBand && "in-range",
        ends && key === range.start && "range-start",
        ends && key === range.end && "range-end",
        range && !joinPicker.end && joinPicker.hover && "is-preview",
      ].filter(Boolean).join(" ");
      const label = `${date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}${key === today ? ", Today" : ""}`;
      cells += `<span role="gridcell" aria-selected="${Boolean(selected || inBand)}"><button type="button" class="${classes}" data-date-key="${key}" tabindex="${key === focus ? 0 : -1}" aria-label="${label}"${out ? " disabled" : ""}>${date.getDate()}${key === today ? '<span class="date-pop-dot" aria-hidden="true"></span>' : ""}</button></span>`;
    }
    rows += `<div class="date-pop-row" role="row">${cells}</div>`;
  }
  const grid = root.querySelector(".date-pop-grid");
  const hadFocus = grid.contains(document.activeElement);
  grid.innerHTML = head + rows;
  if (hadFocus && !focusDay) root.querySelector(`[data-date-key="${focus}"]`)?.focus({ preventScroll: true });
  root.querySelectorAll("[data-date-preset]").forEach((button) => {
    const r = presetRange(button.dataset.datePreset);
    button.setAttribute("aria-pressed", String(joinPicker.start === r.start && joinPicker.end === r.end));
  });
  if (focusDay) root.querySelector(`[data-date-key="${focus}"]`)?.focus();
}
function showMonthOf(key) {
  const date = keyDate(key);
  joinPicker.view = new Date(date.getFullYear(), date.getMonth(), 1);
}
function fillDateFields(skip) {
  const p = joinPicker;
  const set = (which, key) => {
    const input = p.root.querySelector(`[data-date-field="${which}"]`);
    if (input && which !== skip) input.value = key ? joinLong(key) : "";
  };
  if (p.spec.range) {
    set("start", p.start);
    set("end", p.end);
  } else set("single", p.draft);
}
function setJoinDraft(key, { focusDay = false, fromTyping = false } = {}) {
  if (!joinPicker) return;
  joinPicker.draft = key;
  joinPicker.focus = key;
  showMonthOf(key);
  if (!fromTyping) fillDateFields();
  showJoinTextError("");
  paintJoinPicker(focusDay);
}
// A click in range mode: the first picks the start, the second the end (swapping if it's earlier);
// a third starts again.
function pickRangeDay(key) {
  const p = joinPicker;
  if (!p.start || p.end) {
    p.start = key;
    p.end = "";
  } else if (key < p.start) {
    p.end = p.start;
    p.start = key;
  } else p.end = key;
  p.hover = "";
  p.focus = key;
  fillDateFields();
  showJoinTextError("");
  paintJoinPicker(true);
}
function showJoinTextError(message) {
  if (!joinPicker) return;
  joinPicker.root.querySelector(".date-pop-error").textContent = message;
  joinPicker.root.querySelectorAll(".date-pop-input").forEach((input) => input.setAttribute("aria-invalid", String(Boolean(message) && input === document.activeElement)));
}
// Opens below the trigger when it fits, otherwise above (in a dialog footer, usually above). Fixed to
// the viewport so a dialog's scrolling body can't clip it.
function placeJoinPicker() {
  if (!joinPicker) return;
  const button = joinPicker.spec.trigger;
  if (!button?.isConnected) return closeJoinPicker({ refocus: false });
  const gap = 8;
  const edge = 12;
  const box = button.getBoundingClientRect();
  const pop = joinPicker.root;
  pop.style.maxHeight = "";
  const width = pop.offsetWidth;
  const below = window.innerHeight - box.bottom - gap - edge;
  const above = box.top - gap - edge;
  const up = below < pop.offsetHeight && above > below;
  // Short screens: never cover the button; the calendar scrolls inside instead.
  pop.style.maxHeight = `${Math.max(200, up ? above : below)}px`;
  const height = pop.offsetHeight;
  const top = up ? box.top - gap - height : box.bottom + gap;
  const left = joinPicker.spec.align === "left" ? Math.min(box.left, window.innerWidth - edge - width) : Math.min(Math.max(edge, box.right - width), window.innerWidth - edge - width);
  pop.style.top = `${Math.round(top)}px`;
  pop.style.left = `${Math.round(Math.max(edge, left))}px`;
  pop.classList.toggle("is-above", up);
  pop.style.transformOrigin = `${Math.round(box.left + box.width / 2 - left)}px ${up ? "100%" : "0"}`;
}
function openDatePicker(spec) {
  const button = spec.trigger;
  if (!button?.isConnected) return;
  if (joinPicker?.root.isConnected && joinPicker.spec.trigger === button) return joinPicker.root.querySelector(".is-selected, [tabindex='0']")?.focus();
  if (joinPicker) closeJoinPicker({ refocus: false });
  const wrap = document.createElement("div");
  wrap.innerHTML = datePickerHtml(spec);
  const root = wrap.firstElementChild;
  button.parentElement.append(root);
  const today = dayKey(new Date());
  const fallback = today > spec.max ? spec.max : today < spec.min ? spec.min : today;
  if (spec.range) {
    const { start = "", end = "" } = spec.value || {};
    joinPicker = { spec, root, start, end, hover: "", focus: start || fallback, view: new Date() };
    showMonthOf(end || start || fallback);
    fillDateFields();
    paintJoinPicker(false);
  } else {
    const start = spec.value && !spec.validate(spec.value) ? spec.value : fallback;
    joinPicker = { spec, root, draft: start, focus: start, view: new Date() };
    setJoinDraft(start);
    // An empty value opens on today without choosing it yet.
    if (!spec.value) {
      joinPicker.draft = "";
      fillDateFields();
      paintJoinPicker(false);
    }
  }
  button.setAttribute("aria-expanded", "true");
  placeJoinPicker();
  requestAnimationFrame(() => root.classList.add("is-open"));
  root.querySelector(`[data-date-key="${joinPicker.focus}"]`)?.focus({ preventScroll: true });
}
function closeJoinPicker({ refocus = true } = {}) {
  if (!joinPicker) return;
  const { root, spec } = joinPicker;
  joinPicker = null;
  const button = spec.trigger;
  button?.setAttribute("aria-expanded", "false");
  root.classList.remove("is-open");
  root.classList.add("is-closing");
  const done = () => root.remove();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) done();
  else {
    root.addEventListener("transitionend", done, { once: true });
    setTimeout(done, 200);
  }
  if (refocus && button?.isConnected && root.contains(document.activeElement)) button.focus();
}
// Text typed but not yet matched to a day still counts when Apply is pressed.
function readTypedDate(which, current) {
  const input = joinPicker.root.querySelector(`[data-date-field="${which}"]`);
  const text = input.value.trim();
  if (!text || text === joinLong(current)) return { key: text ? current : "" };
  const key = parseJoinText(text);
  const problem = key ? joinPicker.spec.validate(key) : "Enter a date like 11/03/2026.";
  return problem ? { problem, input } : { key };
}
function applyJoinPicker() {
  if (!joinPicker) return;
  const { spec } = joinPicker;
  const fail = (problem, input) => {
    showJoinTextError(problem);
    input?.focus();
    input?.setAttribute("aria-invalid", "true");
  };
  if (spec.range) {
    const start = readTypedDate("start", joinPicker.start);
    if (start.problem) return fail(start.problem, start.input);
    const end = readTypedDate("end", joinPicker.end);
    if (end.problem) return fail(end.problem, end.input);
    let a = start.key;
    let b = end.key || start.key; // one day chosen: that day alone
    if (!a && b) a = b;
    if (!a) return fail("Choose a start date, or Cancel.", joinPicker.root.querySelector('[data-date-field="start"]'));
    if (b < a) [a, b] = [b, a];
    closeJoinPicker();
    return spec.apply({ start: a, end: b });
  }
  const typed = readTypedDate("single", joinPicker.draft);
  if (typed.problem) return fail(typed.problem, typed.input);
  if (!typed.key) return fail("Choose a day, or Cancel.", joinPicker.root.querySelector('[data-date-field="single"]'));
  closeJoinPicker();
  spec.apply(typed.key);
}
function joinPickerMove(key, days, months) {
  const date = keyDate(key);
  const next = months ? new Date(date.getFullYear(), date.getMonth() + months, Math.min(date.getDate(), new Date(date.getFullYear(), date.getMonth() + months + 1, 0).getDate())) : new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  const { min, max } = joinPicker.spec;
  const target = dayKey(next) < min ? min : dayKey(next) > max ? max : dayKey(next);
  joinPicker.focus = target;
  if (joinPicker.spec.range && joinPicker.start && !joinPicker.end) joinPicker.hover = target;
  showMonthOf(target);
  paintJoinPicker(true);
}
// Date Joined, in the Add Team Members dialog.
function openJoinPicker() {
  const p = addPanelState();
  const trigger = document.querySelector(".team-join .team-join-button");
  if (!p || !trigger) return;
  openDatePicker({
    trigger,
    label: "Date Joined",
    value: p.joinedOn,
    ...joinLimits(),
    validate: joinError,
    apply(key) {
      p.joinedOn = key;
      p.joinError = "";
      const message = document.getElementById("team-join-error");
      if (message) message.textContent = "";
      const value = document.getElementById("team-join-value");
      if (value) value.textContent = joinLabel(key);
    },
  });
}
function teamAddTeam() {
  return state.addPanel && teamById(state.addPanel.teamId);
}
// Which tab the dialog is showing, or null once the person is past the first step of a route.
function teamAddTab() {
  if (!teamAddTeam()) return null;
  if (state.modal === "team-add") return "choose";
  if ((state.modal === "student-detail" || state.modal === "student-new" || state.modal === "student-saved") && !state.drafts.length) return "invite";
  if ((state.modal === "upload" || state.modal === "uploading") && !state.upload?.fileName) return "csv";
  return null;
}
function teamAddTabs(active) {
  return `<div class="drawer-tabs team-add-tabs" role="tablist" aria-label="How to Add Team Members">${TEAM_ADD_TABS.map(
    ([key, label]) => `<button type="button" role="tab" id="team-add-tab-${key}" aria-selected="${active === key}" tabindex="${active === key ? 0 : -1}" data-action="team-add-tab" data-tab="${key}">${label}</button>`,
  ).join("")}</div>`;
}
// Every dialog step inside this flow gets the team's title; the entry steps also get the tabs.
const teamsBaseOpenModal = openModal;
openModal = function (title, description, body, footer = "", stepsHtml = "", compact = false) {
  const team = teamAddTeam();
  const inFlow = team && /^(team-add|student-|upload|uploading|discard)/.test(state.modal || "");
  const tab = teamAddTab();
  if (inFlow && state.modal !== "discard") {
    title = `Add Team Members to ${esc(team.name)}`;
    if (tab) {
      description = "Choose people already in your organization, invite new ones, or upload a CSV.";
      stepsHtml = teamAddTabs(tab) + stepsHtml;
      // The date sits right before the buttons, so it's read just before adding.
      if (footer.includes('<div class="actions">')) footer = footer.replace('<div class="actions">', `${teamJoinControl()}<div class="actions">`);
      compact = false;
    }
  }
  const result = teamsBaseOpenModal(title, description, body, footer, stepsHtml, compact);
  if (inFlow) teamMemberWording($("#modal"));
  $("#modal").classList.toggle("team-add-modal", Boolean(inFlow && state.modal !== "discard"));
  if (inFlow && tab) {
    $("#modal").dataset.spec = "teams.add-panel"; // name kept from the old side panel: Hobnob notes are attached to it
    $("#modal").dataset.specLabel = "Add team members dialog";
  }
  return result;
};
// The invite and CSV steps are the Students page's own forms. Inside a team's dialog the people being
// added are the team's members, so their wording says so. Only visible text changes (never ids, names
// or table data), and a capital after a sentence start stays sentence case.
function teamMemberWording(root) {
  if (!root) return;
  const swap = (text) =>
    text.replace(/([.!?]\s+|)\b(S|s)tudent(s?)\b/g, (m, start, cap, plural, at) => {
      const word = "eam member" + (plural ? "s" : "");
      if (cap === "s") return start + "t" + word;
      const opensSentence = start !== "" || !text.slice(0, at).trim();
      const titled = /^\s+[A-Z]/.test(text.slice(at + m.length)); // "Student Email" is a title-case label
      return start + (opensSentence && !titled ? "T" + word : "Team M" + word.slice(5));
    });
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (/student/i.test(n.nodeValue) && !n.parentElement.closest("td, select, option, script, style") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  nodes.forEach((n) => (n.nodeValue = swap(n.nodeValue)));
  root.querySelectorAll("input[placeholder*='student' i]").forEach((el) => (el.placeholder = "Enter their email"));
}
// New students invited from a team start in that team, and the next one does too.
const teamsBaseStudentForm = studentForm;
studentForm = function (...args) {
  const team = teamAddTeam();
  if (team && !(state.studentEntry || {}).team && args[0] == null) state.studentEntry = { ...(state.studentEntry || {}), team: team.name };
  return teamsBaseStudentForm(...args);
};
// A CSV chosen from a team fills in that team for any row that doesn't name one.
const teamsBaseStageCSV = stageCSV;
stageCSV = function (...args) {
  const team = teamAddTeam();
  const joinedAt = team ? checkedJoinDate() : null;
  if (team && !joinedAt) return; // the date field says what's wrong
  const result = teamsBaseStageCSV(...args);
  if (team && state.upload?.rows)
    state.upload.rows.forEach((row) => {
      if (!row.team) row.team = team.name;
      if (row.team === team.name) row.teamJoinedAt = joinedAt;
    });
  return result;
};
// Invitations sent from a team's dialog carry the chosen date for that team.
const teamsBaseStudentSend = studentSend;
studentSend = function (...args) {
  const team = teamAddTeam();
  if (team) {
    const joinedAt = checkedJoinDate();
    if (!joinedAt) return toast("Check the Date Joined before sending.");
    state.drafts.forEach((d) => {
      if (d.team === team.name) d.teamJoinedAt = joinedAt;
    });
  }
  return teamsBaseStudentSend(...args);
};
$("#modal").addEventListener("close", () => {
  if (!state.addPanel) return;
  const back = state.addPanel.returnFocus;
  state.addPanel = null;
  $("#modal").classList.remove("team-add-modal");
  if (back) setTimeout(() => document.getElementById(back)?.focus(), 0);
});
function openAddPanel(teamId) {
  const team = teamById(teamId);
  if (!team) return;
  state.addPanel = { teamId, q: "", team: "any", group: "any", voucher: "any", picked: [], joinedOn: joinLimits().max, joinError: "", returnFocus: document.activeElement?.id || "team-add-button" };
  showTeamAddTab("choose");
}
function showTeamAddTab(tab) {
  const team = teamAddTeam();
  if (!team) return;
  if (tab === "choose") {
    state.modal = "team-add";
    paintAddPanel(true);
    setTimeout(() => $("#drawer-search")?.focus(), 0);
  } else if (tab === "invite") {
    state.studentEntry = { team: team.name };
    state.entryOpen = true;
    state.reuseAssignments = false;
    state.modal = "student-new";
    studentForm();
  } else {
    state.upload = null;
    uploadForm();
  }
}
function closeAddPanel() {
  if ($("#modal").open) closeModal();
}
function addCandidates(p, team) {
  const q = p.q.trim().toLowerCase();
  return db.users
    .filter((u) => u.type === "student")
    .filter((u) => !q || `${u.name} ${u.email}`.toLowerCase().includes(q))
    .filter((u) => p.team === "any" || (p.team === "none" ? !u.teams.length : u.teams.includes(p.team)))
    .filter((u) => p.group === "any" || (p.group === "none" ? !u.groups.length : u.groups.includes(p.group)))
    .filter((u) => p.voucher === "any" || (p.voucher === "none" ? !u.vouchers.length : u.vouchers.includes(p.voucher)))
    .sort((a, b) => Number(a.teams.includes(team.name)) - Number(b.teams.includes(team.name)) || (a.name || a.email).localeCompare(b.name || b.email));
}
function selectFilter(id, label, value, options) {
  return `<label class="drawer-filter" for="${id}"><span>${label}</span><select id="${id}">${options.map(([v, text]) => `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(text)}</option>`).join("")}</select></label>`;
}
// Choose Existing Team Members. The first paint opens the tab; later paints (typing, ticking, filtering)
// redraw only the body and footer, keeping focus, caret and list scroll where they were.
function paintAddPanel(open = false) {
  const p = addPanelState();
  const team = teamAddTeam();
  if (!p || !team || state.modal !== "team-add") return;
  const modal = $("#modal");
  const focus = document.activeElement?.id;
  const caret = document.activeElement?.selectionStart;
  const listScroll = modal.querySelector(".drawer-list")?.scrollTop || 0;
  const picked = p.picked.map((id) => db.users.find((u) => u.id === id)).filter(Boolean);
  const moving = picked.filter((u) => u.teams.length).length;
  const fresh = picked.length - moving;
  const list = addCandidates(p, team);
  const eligible = list.filter((u) => !u.teams.includes(team.name));
  const allOn = eligible.length > 0 && eligible.every((u) => p.picked.includes(u.id));
  const body = `<div class="drawer-section"><div class="search drawer-search">${icon("search")}<input id="drawer-search" placeholder="Search name or email" aria-label="Search people" value="${esc(p.q)}" autocomplete="off"></div><div class="drawer-filters">${selectFilter("drawer-team", "Team", p.team, [["any", "Any Team"], ["none", "No Team"], ...db.teams.filter((n) => n !== team.name).map((n) => [n, n])])}${selectFilter("drawer-group", "Admin Group", p.group, [["any", "Any"], ["none", "No Admin Group"], ...db.groups.map((n) => [n, n])])}${selectFilter("drawer-voucher", "Voucher", p.voucher, [["any", "Any"], ["none", "No Voucher"], ...db.vouchers.map((n) => [n, n])])}</div><label class="drawer-select-all"><input type="checkbox" class="row-check" id="drawer-all" ${allOn ? "checked" : ""} ${eligible.length ? "" : "disabled"}><span>Select all ${eligible.length} matching</span></label><div class="drawer-list" role="group" aria-label="People">${
    list.length
      ? list
          .slice(0, 300)
          .map((u) => {
            const inTeam = u.teams.includes(team.name);
            const where = inTeam ? `Already in ${team.name}` : u.teams.length ? `In ${u.teams[0]}` : "No Team";
            return `<label class="drawer-person${inTeam ? " is-disabled" : ""}${p.picked.includes(u.id) ? " is-picked" : ""}"><input type="checkbox" class="row-check" data-pick="${esc(u.id)}" ${p.picked.includes(u.id) ? "checked" : ""} ${inTeam ? "disabled" : ""}><span class="face">${esc(initial(u.name || u.email))}</span><span class="drawer-person-text"><strong>${esc(u.name || u.email)}</strong><span>${esc(where)}${u.groups.length ? ` · ${esc(u.groups[0])}` : ""}</span></span>${!inTeam && u.teams.length ? `<span class="move-tag">Moves</span>` : ""}</label>`;
          })
          .join("")
      : `<p class="drawer-empty">No one matches. Try another search or filter, or invite them as new team members.</p>`
  }</div></div>`;
  const summary = picked.length
    ? `<strong>${pluralize(picked.length, "person", "people")} selected</strong><span>${[moving ? `${moving} will move from ${moving === 1 ? "another team" : "other teams"}` : "", fresh ? `${fresh} ${fresh === 1 ? "has" : "have"} no team yet` : ""].filter(Boolean).join(" · ")}</span>`
    : `<strong>No one selected yet</strong><span>Pick the people to add to this team</span>`;
  const footer = `<div class="drawer-summary" role="status">${summary}</div><div class="actions">${btn("Cancel", "close-modal")}${btn(picked.length ? `Add ${pluralize(picked.length, "Team Member")}` : "Add Team Members", "drawer-add", "primary", picked.length ? "" : "disabled")}</div>`;
  if (open || !modal.open || !modal.querySelector(".drawer-section")) {
    openModal("", "", body, footer);
    modal.querySelector(".modal-body")?.classList.add("drawer-body");
    modal.querySelector(".modal-footer")?.classList.add("drawer-foot");
    return;
  }
  modal.querySelector(".modal-body").innerHTML = body;
  modal.querySelector(".modal-footer").innerHTML = footer.replace('<div class="actions">', `${teamJoinControl()}<div class="actions">`);
  const listEl = modal.querySelector(".drawer-list");
  if (listEl) listEl.scrollTop = listScroll;
  if (focus && document.getElementById(focus)) {
    const el = document.getElementById(focus);
    el.focus({ preventScroll: true });
    if (typeof caret === "number" && el.setSelectionRange) el.setSelectionRange(caret, caret);
  }
}
function addPicked() {
  const p = addPanelState();
  const team = teamById(p.teamId);
  const ids = [...p.picked];
  if (!ids.length || !team) return;
  const joinedAt = checkedJoinDate();
  if (!joinedAt) return;
  closeAddPanel();
  if (state.teamId !== team.id) openTeam(team.id);
  const result = storeRun("team", ids, { team: team.name, joinedAt });
  if (!result) return;
  state.highlight = new Set(result.applied.map((a) => a.id));
  setTimeout(() => {
    state.highlight = null;
    if (state.view === "teams") render();
  }, 4000);
  const ctx = teamContext();
  const actions = [];
  if (result.applied.length && result.undoId) actions.push({ label: "Undo", run: () => undoBulk(ctx, result) });
  if (result.skipped.length) actions.push({ label: "Details", run: () => showBulkResult(ctx, "team", { team: team.name }, result) });
  toastWith(
    result.applied.length
      ? `Added ${pluralize(result.applied.length, "team member")} to ${team.name}${result.skipped.length ? ` · ${result.skipped.length} skipped` : ""}`
      : `No changes made${result.skipped.length ? ` · ${result.skipped.length} skipped` : ""}`,
    actions,
  );
  state.teamTab = "members";
  render();
}

// ---------- Events ----------
document.addEventListener(
  "click",
  (event) => {
    const target = event.target.closest("[data-action]");
    // Clicking Teams in the sidebar always goes back to the list.
    if (target?.dataset.action === "navigate" && target.dataset.view === "teams") {
      state.teamId = null;
      state.teamMenu = null;
      return;
    }
    // A click on a team row (not on its controls) opens the team.
    if (!target) {
      const tr = event.target.closest("#main .teams-table tr[data-team-row]");
      if (tr && !event.target.closest("input,button,a,label,select,.menu-anchor")) openTeam(tr.dataset.teamRow);
      if (state.teamMenu && !event.target.closest(".team-menu-anchor")) {
        state.teamMenu = null;
        render();
      }
      return;
    }
    const a = target.dataset.action;
    const stop = () => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    if (state.teamMenu && a !== "team-menu" && !target.closest(".team-dropdown")) state.teamMenu = null;
    switch (a) {
      case "create-team":
        stop();
        teamForm({ title: "Create Team", submit: "Create Team" });
        return;
      case "team-open":
        stop();
        openTeam(target.dataset.team);
        return;
      case "teams-back":
      case "team-return": {
        stop();
        const id = a === "team-return" ? state.profileReturnTeam : null;
        if (id) openTeam(id, state.profileReturnTab || "members");
        else leaveTeam();
        return;
      }
      case "team-menu": {
        stop();
        const key = `${target.dataset.where}:${target.dataset.team}`;
        state.teamMenu = state.teamMenu === key ? null : key;
        render();
        document.querySelector(".team-dropdown button")?.focus({ preventScroll: true });
        return;
      }
      case "team-edit": {
        stop();
        const team = teamById(target.dataset.team);
        state.teamMenu = null;
        render();
        if (team) teamForm({ title: "Edit Team Details", submit: "Save Changes", name: team.name, description: team.description || "", id: team.id, color: team.color });
        return;
      }
      case "team-delete":
        stop();
        state.teamMenu = null;
        render();
        openDeleteTeam(target.dataset.team);
        return;
      case "team-delete-confirm":
        stop();
        confirmDeleteTeam();
        return;
      case "teams-chip":
        stop();
        state.teamsChip = target.dataset.chip;
        render();
        return;
      case "teams-clear-filters":
        stop();
        state.teamsChip = "all";
        state.teamsQuery = "";
        render();
        return;
      case "teams-layout":
        stop();
        switchTeamsLayout(target.dataset.layout);
        document.querySelector(`[data-action="teams-layout"][data-layout="${state.teamsLayout}"]`)?.focus();
        return;
      case "teams-health": {
        stop();
        const go = target.dataset.go;
        if (go === "no-team") {
          chipKey().students = "noTeam";
          navigate("students");
        } else {
          state.teamsChip = state.teamsChip === go ? "all" : go;
          render();
        }
        return;
      }
      case "teams-bulk-clear":
        stop();
        state.teamSel = [];
        render();
        return;
      case "teams-bulk-delete":
        stop();
        openBulkDeleteTeams();
        return;
      case "teams-bulk-delete-confirm":
        stop();
        confirmBulkDeleteTeams();
        return;
      case "team-tab":
        stop();
        switchTeamTab(target.dataset.tab);
        return;
      case "team-chip":
        stop();
        state.teamChip = target.dataset.chip;
        render();
        return;
      case "team-clear-filters":
        stop();
        state.teamChip = "all";
        state.teamSearch = "";
        render();
        return;
      case "team-add-students":
        stop();
        if (state.teamId !== target.dataset.team) openTeam(target.dataset.team);
        openAddPanel(target.dataset.team);
        return;
      case "team-give-access-from-list":
        stop();
        openTeam(target.dataset.team, "access");
        setTimeout(() => {
          const button = $("#team-give-access");
          if (button) openGiveAccess(currentTeam(), button);
        }, 60);
        return;
      case "team-give-access":
        stop();
        openGiveAccess(currentTeam(), target);
        return;
      case "team-remove-access": {
        stop();
        const team = currentTeam();
        const ctx = accessContext(team);
        const row = ctx.rowFor(target.dataset.id);
        if (row) runBulkFlow(ctx, "portalAccess", { field: "team", mode: "remove", names: [team.name] }, [row]);
        return;
      }
      case "team-member-profile":
        stop();
        state.rowMenu = null;
        openProfile(target.dataset.id);
        return;
      case "team-member-move": {
        stop();
        const row = teamContext().rowFor(target.dataset.id);
        const kebab = document.querySelector(`[data-action="row-menu"][data-id="${target.dataset.id}"]`);
        state.rowMenu = null;
        render();
        const anchor = document.querySelector(`[data-action="row-menu"][data-id="${target.dataset.id}"]`) || kebab;
        if (row && anchor) openMovePicker([row], anchor, `[data-action="row-menu"][data-id="${target.dataset.id}"]`);
        return;
      }
      case "team-member-remove": {
        stop();
        const row = teamContext().rowFor(target.dataset.id);
        if (row) removeMembers([row]);
        return;
      }
      case "team-history-toggle": {
        stop();
        const id = target.dataset.id;
        state.teamHistoryOpen = state.teamHistoryOpen.includes(id) ? state.teamHistoryOpen.filter((x) => x !== id) : [...state.teamHistoryOpen, id];
        render();
        document.querySelector(`[data-action="team-history-toggle"][data-id="${id}"]`)?.focus();
        return;
      }
      case "team-history-more":
        stop();
        state.teamHistoryShown += 20;
        render();
        return;
      case "team-history-date":
        stop();
        if (joinPicker?.root.isConnected && joinPicker.spec.trigger === target) closeJoinPicker();
        else openHistoryDate();
        return;
      case "team-history-date-clear":
        stop();
        Object.assign(teamHistoryFilter(), { from: "", to: "" });
        state.teamHistoryShown = 20;
        refreshTeamHistory("#team-history-range");
        return;
      case "team-history-clear":
        stop();
        state.teamHistoryFilter = { ...TEAM_HISTORY_BLANK };
        state.teamHistoryShown = 20;
        refreshTeamHistory("#team-history-search");
        return;
      // ----- Add Team Members dialog -----
      case "team-add-tab":
        stop();
        if (target.getAttribute("aria-selected") !== "true") showTeamAddTab(target.dataset.tab);
        setTimeout(() => document.getElementById(`team-add-tab-${target.dataset.tab}`)?.focus(), 30);
        return;
      // Invitations sent from a team's dialog come back to that team, not the Students page.
      case "finish-students":
        if (teamAddTeam()) {
          stop();
          const id = state.addPanel.teamId;
          state.addPanel.returnFocus = "";
          $("#modal").close();
          state.modal = null;
          openTeam(id);
          state.teamTab = "members";
          render();
        }
        return;
      case "drawer-add":
        stop();
        addPicked();
        return;
      case "team-join-edit":
        stop();
        if (joinPicker?.root.isConnected) closeJoinPicker();
        else openJoinPicker();
        return;
    }
  },
  true,
);
document.addEventListener(
  "change",
  (event) => {
    const el = event.target;
    // Team cards and rows on the list
    if (el.dataset?.teamSelect) {
      event.stopImmediatePropagation();
      const all = teamRecords().map(teamSummary);
      if (el.dataset.teamSelect === "all") {
        const visibleIds = [...document.querySelectorAll("[data-team-select]")].map((b) => b.dataset.teamSelect).filter((id) => id !== "all");
        state.teamSel = el.checked ? [...new Set([...state.teamSel, ...visibleIds])] : state.teamSel.filter((id) => !visibleIds.includes(id));
      } else
        state.teamSel = el.checked ? [...new Set([...state.teamSel, el.dataset.teamSelect])] : state.teamSel.filter((id) => id !== el.dataset.teamSelect);
      state.teamSel = state.teamSel.filter((id) => all.some((t) => t.id === id));
      render();
      document.querySelector(`[data-team-select="${el.dataset.teamSelect}"]`)?.focus({ preventScroll: true });
      return;
    }
    // Member rows on a team page: "all" means the visible members of this team
    if (state.view === "teams" && state.teamId && el.dataset?.select) {
      event.stopImmediatePropagation();
      const visible = teamContext().visible.map((u) => u.id);
      if (el.dataset.select === "all")
        state.selected = el.checked ? [...new Set([...state.selected, ...visible])] : state.selected.filter((id) => !visible.includes(id));
      else
        state.selected = el.checked ? [...new Set([...state.selected, el.dataset.select])] : state.selected.filter((id) => id !== el.dataset.select);
      render();
      document.querySelector(`[data-select="${el.dataset.select}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (el.id === "teams-sort") {
      state.teamsSort = el.value;
      render();
      $("#teams-sort")?.focus();
      return;
    }
    // Add Team Members panel
    const p = state.addPanel;
    if (!p) return;
    if (el.dataset?.pick) {
      p.picked = el.checked ? [...new Set([...p.picked, el.dataset.pick])] : p.picked.filter((id) => id !== el.dataset.pick);
      paintAddPanel();
    } else if (el.id === "drawer-all") {
      const team = teamById(p.teamId);
      const eligible = addCandidates(p, team).filter((u) => !u.teams.includes(team.name)).map((u) => u.id);
      p.picked = el.checked ? [...new Set([...p.picked, ...eligible])] : p.picked.filter((id) => !eligible.includes(id));
      paintAddPanel();
    } else if (["drawer-team", "drawer-group", "drawer-voucher"].includes(el.id)) {
      p[el.id.slice(7)] = el.value;
      paintAddPanel();
    }
  },
  true,
);
document.addEventListener("input", (event) => {
  const el = event.target;
  if (el.id === "team-delete-name") {
    syncDeleteConfirm();
  } else if (el.id === "teams-bulk-delete-name") {
    const button = $("#teams-bulk-delete-confirm");
    if (button) button.disabled = !bulkTeamsConfirmed();
  } else if (el.id === "teams-search") {
    state.teamsQuery = el.value;
    render();
  } else if (el.id === "team-history-search") {
    teamHistoryFilter().q = el.value;
    state.teamHistoryShown = 20;
    paintTeamHistory();
  } else if (el.id === "team-member-search") {
    state.teamSearch = el.value;
    render();
  } else if (state.addPanel && el.id === "drawer-search") {
    state.addPanel.q = el.value;
    paintAddPanel();
  }
});
document.addEventListener(
  "keydown",
  (event) => {
    // Arrow keys move between the Add Team Members tabs.
    if (event.target.matches?.(".team-add-tabs [role='tab']") && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const keys = TEAM_ADD_TABS.map(([k]) => k);
      const i = keys.indexOf(event.target.dataset.tab);
      const next = event.key === "Home" ? 0 : event.key === "End" ? keys.length - 1 : (i + (event.key === "ArrowRight" ? 1 : -1) + keys.length) % keys.length;
      showTeamAddTab(keys[next]);
      setTimeout(() => document.getElementById(`team-add-tab-${keys[next]}`)?.focus(), 30);
      return;
    }
    if (event.key === "Enter" && event.target.matches?.("#main .teams-table tr[data-team-row]")) openTeam(event.target.dataset.teamRow);
    // The summary tiles are a tab list: arrow keys, Home and End move between them.
    if (event.target.matches?.(".team-tile") && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const i = TEAM_TABS.indexOf(state.teamTab);
      const next = event.key === "Home" ? 0 : event.key === "End" ? TEAM_TABS.length - 1 : (i + (event.key === "ArrowRight" ? 1 : -1) + TEAM_TABS.length) % TEAM_TABS.length;
      switchTeamTab(TEAM_TABS[next]);
    }
    if (event.key === "Escape" && state.teamMenu) {
      state.teamMenu = null;
      render();
    }
  },
  true,
);
// The calendar's own clicks and keys. Nothing reaches the page or dialog behind it while it's open.
document.addEventListener(
  "click",
  (event) => {
    if (!joinPicker) return;
    const root = joinPicker.root;
    if (!root.contains(event.target)) {
      if (!joinPicker.spec.trigger.contains(event.target)) closeJoinPicker({ refocus: false });
      return;
    }
    const { min, max } = joinPicker.spec;
    const day = event.target.closest("[data-date-key]");
    const nav = event.target.closest("[data-date-nav]");
    const preset = event.target.closest("[data-date-preset]");
    if (day && !day.disabled) {
      if (joinPicker.spec.range) pickRangeDay(day.dataset.dateKey);
      else setJoinDraft(day.dataset.dateKey, { focusDay: true });
    } else if (nav && !nav.disabled) {
      const step = Number(nav.dataset.dateNav);
      joinPicker.view = new Date(joinPicker.view.getFullYear(), joinPicker.view.getMonth() + step, 1);
      const first = dayKey(joinPicker.view);
      const last = dayKey(new Date(joinPicker.view.getFullYear(), joinPicker.view.getMonth() + 1, 0));
      const keep = joinPicker.spec.range ? joinPicker.start : joinPicker.draft;
      joinPicker.focus = keep >= first && keep <= last ? keep : first < min ? min : last > max ? max : first;
      paintJoinPicker(false);
    } else if (preset) {
      const r = presetRange(preset.dataset.datePreset);
      Object.assign(joinPicker, { start: r.start < min ? min : r.start, end: r.end, hover: "", focus: r.end });
      showMonthOf(r.end);
      fillDateFields();
      showJoinTextError("");
      paintJoinPicker(false);
    } else if (event.target.closest("[data-date-today]:not(:disabled)")) setJoinDraft(dayKey(new Date()), { focusDay: true });
    else if (event.target.closest("[data-date-cancel]")) closeJoinPicker();
    else if (event.target.closest("[data-date-apply]")) applyJoinPicker();
    event.stopPropagation();
  },
  true,
);
// While picking a range's end, the band follows the pointer.
document.addEventListener("mouseover", (event) => {
  if (!joinPicker?.spec.range || !joinPicker.start || joinPicker.end) return;
  const day = event.target.closest?.(".date-pop [data-date-key]:not(:disabled)");
  if (!day || day.dataset.dateKey === joinPicker.hover) return;
  const key = day.dataset.dateKey;
  joinPicker.hover = key;
  paintJoinPicker(false);
});
document.addEventListener(
  "keydown",
  (event) => {
    if (!joinPicker || !joinPicker.root.contains(event.target)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      return closeJoinPicker();
    }
    if (event.target.matches(".date-pop-input")) {
      if (event.key === "Enter") {
        event.preventDefault();
        applyJoinPicker();
      }
      return;
    }
    const day = event.target.closest("[data-date-key]");
    if (!day) return;
    const moves = { ArrowLeft: [-1], ArrowRight: [1], ArrowUp: [-7], ArrowDown: [7], PageUp: [0, -1], PageDown: [0, 1] };
    const key = day.dataset.dateKey;
    if (event.key === "Home" || event.key === "End") {
      const date = keyDate(key);
      event.preventDefault();
      return joinPickerMove(key, event.key === "Home" ? -date.getDay() : 6 - date.getDay());
    }
    if (moves[event.key]) {
      event.preventDefault();
      joinPickerMove(key, moves[event.key][0], moves[event.key][1] || 0);
    }
  },
  true,
);
// Typing a full date moves the calendar to it.
document.addEventListener("input", (event) => {
  const which = event.target.dataset?.dateField;
  if (!joinPicker || !which) return;
  const key = parseJoinText(event.target.value);
  const ok = key && !joinPicker.spec.validate(key);
  if (!ok) return showJoinTextError("");
  if (which === "single") return setJoinDraft(key, { fromTyping: true });
  joinPicker[which] = key;
  joinPicker.hover = "";
  joinPicker.focus = key;
  showMonthOf(key);
  showJoinTextError("");
  paintJoinPicker(false);
});
document.addEventListener("focusout", (event) => {
  if (!joinPicker || !joinPicker.root.contains(event.target)) return;
  const next = event.relatedTarget;
  if (next && !joinPicker.root.contains(next) && !joinPicker.spec.trigger.contains(next)) closeJoinPicker({ refocus: false });
});
window.addEventListener("resize", () => placeJoinPicker());
document.addEventListener("scroll", () => placeJoinPicker(), true);
$("#modal").addEventListener("close", () => joinPicker && $("#modal").contains(joinPicker.root) && closeJoinPicker({ refocus: false }));
// Person and Action filters.
document.addEventListener("change", (event) => {
  const key = event.target.dataset?.historyFilter;
  if (!key) return;
  teamHistoryFilter()[key] = event.target.value;
  state.teamHistoryShown = 20;
  refreshTeamHistory(`#${event.target.id}`);
});
// The swatches show the team's initials, so they follow the name as it's typed.
document.addEventListener("input", (event) => {
  if (event.target.id !== "team-form-name") return;
  const initials = teamMonogram(event.target.value.trim() || "Team");
  document.querySelectorAll(".team-swatch-mark").forEach((el) => (el.textContent = initials));
});
document.addEventListener(
  "submit",
  (event) => {
    if (event.target.id !== "team-form") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const form = new FormData(event.target);
    const name = String(form.get("name") || "").trim();
    const description = String(form.get("description") || "").trim();
    const color = String(form.get("color") || "");
    const id = event.target.dataset.team;
    try {
      let newId = id;
      dispatch((st) => {
        if (id) st.updateTeam(id, { name, description, color });
        else newId = st.createTeam(name, description, color);
      });
      $("#modal").close();
      state.modal = null;
      if (id) {
        toast("Team updated");
      } else {
        toast(`Created ${name}`);
        openTeam(newId);
        openAddPanel(newId);
      }
    } catch (error) {
      $("#team-form-error").textContent = error.message;
      $("#team-form-name")?.focus();
    }
  },
  true,
);
