import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { resolve, join, dirname, basename } from "node:path";
import { spawnSync } from "node:child_process";

const tempRoot = resolve("node_modules/.tmp");
const auditor = resolve("scripts/audit-publication.py");
const approved =
  "123456789012" + "-" + "a".repeat(32) + ".apps." + "googleusercontent.com";
const different =
  "123456789012" + "-" + "b".repeat(32) + ".apps." + "googleusercontent.com";
let fixture: string;
const git = (...args: string[]) => {
  const r = spawnSync("git", ["-C", fixture, ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("Audit fixture git command failed");
};
beforeEach(async () => {
  await mkdir(tempRoot, { recursive: true });
  fixture = await mkdtemp(join(tempRoot, "publication-audit-"));
  git("init", "-b", "main");
  git("config", "user.name", "Starlight00-debug");
  git(
    "config",
    "user.email",
    "279907018+Starlight00-debug@users.noreply.github.com",
  );
  await writeFile(join(fixture, ".gitignore"), "dist\nreport.local\n");
  await writeFile(join(fixture, "README.md"), "Synthetic audit fixture\n");
  git("add", ".");
  git("commit", "-m", "Synthetic fixture");
  await mkdir(join(fixture, "dist"));
  await writeFile(join(fixture, "dist/app.js"), JSON.stringify(approved));
});
afterEach(async () => {
  const target = resolve(fixture);
  if (
    dirname(target) !== tempRoot ||
    !basename(target).startsWith("publication-audit-")
  )
    throw new Error("Refusing unsafe fixture cleanup");
  await rm(target, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 40,
  });
});
async function audit(allow = true, value = approved) {
  const args = [
    auditor,
    "--repo",
    fixture,
    "--require-public-identities",
    "--output",
    join(fixture, "report.local"),
  ];
  if (allow) args.push("--allow-configured-google-client-id");
  const r = spawnSync("python", args, {
    encoding: "utf8",
    env: { ...process.env, VITE_GOOGLE_CLIENT_ID: value },
  });
  let report;
  try {
    report = JSON.parse(await readFile(join(fixture, "report.local"), "utf8"));
  } catch {
    /* Invalid configuration fails before a report. */
  }
  return { ...r, report };
}
it("requires an explicit exception even for the configured build ID", async () => {
  const r = await audit(false);
  expect(r.status).toBe(1);
  expect(
    r.report.findings.some((f) => f.category === "google-oauth-client-id"),
  ).toBe(true);
});
it("allows only the exact configured ID in an untracked build artifact", async () => {
  const r = await audit();
  expect(r.status).toBe(0);
  expect(r.report.approvedBuildClientIdOccurrences).toBe(1);
  expect(r.stdout).not.toContain(approved);
});
it("rejects a different ID while allowing the exact approved one", async () => {
  await writeFile(
    join(fixture, "dist/app.js"),
    JSON.stringify([approved, different]),
  );
  const r = await audit();
  expect(r.status).toBe(1);
  expect(r.report.approvedBuildClientIdOccurrences).toBe(1);
  expect(
    r.report.findings.some((f) => f.category === "google-oauth-client-id"),
  ).toBe(true);
  expect(r.stdout).not.toContain(different);
});
it("continues rejecting the approved ID in source and full history", async () => {
  await writeFile(join(fixture, "source.js"), JSON.stringify(approved));
  git("add", "source.js");
  git("commit", "-m", "Synthetic prohibited source value");
  const r = await audit();
  expect(r.status).toBe(1);
  expect(
    r.report.findings.some(
      (f) =>
        f.scope === "history-blob" && f.category === "google-oauth-client-id",
    ),
  ).toBe(true);
  expect(
    r.report.findings.some(
      (f) =>
        f.scope === "tracked-file" && f.category === "google-oauth-client-id",
    ),
  ).toBe(true);
});
it("keeps token detection enabled beside the approved build ID", async () => {
  await writeFile(
    join(fixture, "dist/app.js"),
    JSON.stringify([approved, "ghp_" + "x".repeat(30)]),
  );
  const r = await audit();
  expect(r.status).toBe(1);
  expect(r.report.findings.some((f) => f.category === "github-token")).toBe(
    true,
  );
});
it("fails closed if an explicit exception has no configured ID", async () => {
  const r = await audit(true, "");
  expect(r.status).toBe(1);
  expect(r.stderr).toContain("missing or malformed");
});

// Construct credential-shaped fixtures only at runtime. Never use actual secrets.
const secretCases = [
  {
    name: "OAuth prefix",
    category: "google-oauth-client-secret",
    payload: () => JSON.stringify("GOC" + "SPX-" + "Aa1_-".repeat(4)),
  },
  {
    name: "client secret JSON without the prefix",
    category: "google-oauth-client-secret-json",
    payload: () =>
      JSON.stringify(
        { ["client" + "_secret"]: "synthetic-" + "x".repeat(24) },
        null,
        2,
      ),
  },
  {
    name: "refresh token candidate",
    category: "google-refresh-token",
    payload: () => JSON.stringify("1" + "//" + "Aa1_-".repeat(8)),
  },
];
for (const specimen of secretCases) {
  describe(specimen.name, () => {
    it.each(["build", "source", "history"] as const)(
      "rejects the %s location with the approved ID exception enabled",
      async (location) => {
        const payload = specimen.payload();
        if (location === "build")
          await writeFile(join(fixture, "dist/credential.json"), payload);
        else {
          await writeFile(join(fixture, "credential.json"), payload);
          git("add", "credential.json");
          if (location === "history") {
            git("commit", "-m", "Synthetic credential regression fixture");
            git("rm", "credential.json");
            git("commit", "-m", "Remove synthetic fixture from current tree");
          }
        }
        const r = await audit();
        expect(r.status).toBe(1);
        expect(r.report.passed).toBe(false);
        const scope =
          location === "build"
            ? "build-file"
            : location === "source"
              ? "tracked-file"
              : "history-blob";
        expect(
          r.report.findings.some(
            (f) => f.category === specimen.category && f.scope === scope,
          ),
        ).toBe(true);
        expect(r.report.approvedBuildClientIdOccurrences).toBe(1);
        expect(r.stdout).not.toContain(payload);
        if (location === "history")
          expect(
            r.report.findings.some(
              (f) =>
                f.scope === "tracked-file" && f.category === specimen.category,
            ),
          ).toBe(false);
      },
    );
  });
}
it("keeps empty JSON values and short token-prefix mentions out of secret findings", async () => {
  await writeFile(
    join(fixture, "dist/template.json"),
    JSON.stringify({
      ["client" + "_secret"]: "",
      note: "GOC" + "SPX-" + "a".repeat(19),
      refresh: "1" + "//" + "b".repeat(19),
    }),
  );
  const r = await audit();
  expect(r.status).toBe(0);
  expect(r.report.findings).toEqual([]);
});

describe("owner-reviewed compressed PNG false positive", () => {
  const path = "docs/layout22-evidence/chromium-piano-dark-390x844.png";
  async function picture() {
    const data = await readFile(resolve(path));
    await mkdir(dirname(join(fixture, path)), { recursive: true });
    return data;
  }
  it("permits only the exact approved PNG and reports the reviewed byte span in source/history", async () => {
    await writeFile(join(fixture, path), await picture());
    git("add", path);
    git("commit", "-m", "Reviewed generated screenshot");
    const r = await audit();
    expect(r.status).toBe(0);
    expect(
      r.report.reviewedPngFalsePositives.map((v) => [v.scope, v.span]),
    ).toEqual([
      ["history-blob", [831, 837]],
      ["tracked-file", [831, 837]],
    ]);
  });
  it("rejects the identical bytes under another path", async () => {
    await writeFile(join(fixture, "wrong.png"), await picture());
    git("add", "wrong.png");
    const r = await audit();
    expect(r.status).toBe(1);
    expect(
      r.report.findings.some(
        (v) => v.path === "wrong.png" && v.category === "email-value",
      ),
    ).toBe(true);
    expect(r.report.reviewedPngFalsePositives).toEqual([]);
  });
  it("rejects changed bytes and detects additional email/ID/secret patterns in the same file", async () => {
    const suffix = Buffer.from(
      JSON.stringify([
        "synthetic" + "@" + "example.test",
        different,
        "GOC" + "SPX-" + "Aa1_-".repeat(4),
      ]),
    );
    await writeFile(
      join(fixture, path),
      Buffer.concat([await picture(), suffix]),
    );
    git("add", path);
    const r = await audit();
    expect(r.status).toBe(1);
    expect(r.report.reviewedPngFalsePositives).toEqual([]);
    for (const category of [
      "email-value",
      "google-oauth-client-id",
      "google-oauth-client-secret",
    ])
      expect(
        r.report.findings.some(
          (v) => v.path === path && v.category === category,
        ),
      ).toBe(true);
  });
  it("does not exempt a different category or match location even with the approved path/hash", async () => {
    const r = spawnSync(
      "python",
      [
        "-c",
        [
          "import sys,pathlib",
          "sys.path.insert(0,'scripts')",
          "from publication_review import is_reviewed_png_match as allowed",
          `p=${JSON.stringify(path)}`,
          "data=pathlib.Path(p).read_bytes()",
          "assert allowed(data,p,'email-value',831,837)",
          "assert not allowed(data,p,'google-oauth-client-secret',831,837)",
          "assert not allowed(data,p,'email-value',832,838)",
          "assert not allowed(data,p,'email-value',0,6)",
        ].join(";"),
      ],
      { encoding: "utf8" },
    );
    expect(r.status).toBe(0);
  });
});
