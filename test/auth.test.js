import test from "node:test";
import assert from "node:assert/strict";
import { hasWorkspaceAccess } from "../src/auth.js";

test("owner and administrator have full access to both workspaces", () => {
  for (const role of ["owner", "administrator"]) {
    assert.equal(hasWorkspaceAccess({ role, lead_access: "none", career_access: "none" }, "leads", "manage"), true);
    assert.equal(hasWorkspaceAccess({ role, lead_access: "none", career_access: "none" }, "career", "manage"), true);
  }
});

test("lead researcher cannot access career workspace", () => {
  const access = { role: "lead_researcher", lead_access: "manage", career_access: "none" };
  assert.equal(hasWorkspaceAccess(access, "leads", "read"), true);
  assert.equal(hasWorkspaceAccess(access, "leads", "manage"), true);
  assert.equal(hasWorkspaceAccess(access, "career", "read"), false);
});

test("career manager cannot access business leads", () => {
  const access = { role: "career_manager", lead_access: "none", career_access: "manage" };
  assert.equal(hasWorkspaceAccess(access, "career", "read"), true);
  assert.equal(hasWorkspaceAccess(access, "career", "manage"), true);
  assert.equal(hasWorkspaceAccess(access, "leads", "read"), false);
});

test("viewer can read only explicitly granted workspaces", () => {
  const access = { role: "viewer", lead_access: "read", career_access: "none" };
  assert.equal(hasWorkspaceAccess(access, "leads", "read"), true);
  assert.equal(hasWorkspaceAccess(access, "leads", "manage"), false);
  assert.equal(hasWorkspaceAccess(access, "career", "read"), false);
});

test("missing permissions fail closed", () => {
  assert.equal(hasWorkspaceAccess(null, "leads", "read"), false);
  assert.equal(hasWorkspaceAccess({ role: "viewer" }, "leads", "read"), false);
});
