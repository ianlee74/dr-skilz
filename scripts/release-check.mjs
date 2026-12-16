import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// A completed run can be obsolete by the time it gets the publication lock.
export function candidateVersion(source, head, artifacts) {
  if (source !== head || !artifacts.length) return "";
  const platforms = ["windows", "macos"];
  const versions = platforms.map((platform) => {
    const prefix = "DrSkilz-" + platform + "-latest-";
    const builds = artifacts.filter(
      (a) => !a.expired && a.name.startsWith(prefix),
    );
    if (builds.length !== 1) throw Error("Expected one " + platform + " build");
    return builds[0].name.slice(prefix.length);
  });
  if (!/^\d+\.\d+\.\d+$/.test(versions[0]) || versions[0] !== versions[1])
    throw Error("Release versions do not match");
  return versions[0];
}

export function verifyAssets(version, files, manifests) {
  for (const ext of ["exe", "dmg", "zip"]) {
    if (
      !files.some((file) => file.includes(version) && file.endsWith("." + ext))
    )
      throw Error("Missing " + ext + " for " + version);
  }
  for (const manifest of manifests) {
    const lines = manifest.split(/\r?\n/);
    if (!lines.includes("version: " + version))
      throw Error("Incorrect updater version");
    const urls = lines
      .filter((line) => line.trim().startsWith("- url: "))
      .map((line) => line.trim().slice(7));
    if (!urls.length || urls.some((url) => !files.includes(url)))
      throw Error("Updater references missing download");
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { GITHUB_REPOSITORY, RUN_ID, SOURCE_SHA, GITHUB_OUTPUT, VERSION } =
    process.env;
  if (process.argv[2] === "assets") {
    verifyAssets(
      VERSION,
      readdirSync("packages"),
      ["latest.yml", "latest-mac.yml"].map((f) =>
        readFileSync("packages/" + f, "utf8"),
      ),
    );
  } else {
    const api = (route) =>
      JSON.parse(
        execFileSync(
          "gh",
          ["api", "repos/" + GITHUB_REPOSITORY + "/" + route],
          { encoding: "utf8" },
        ),
      );
    const version = candidateVersion(
      SOURCE_SHA,
      api("commits/main").sha,
      api("actions/runs/" + RUN_ID + "/artifacts").artifacts,
    );
    console.log(
      version
        ? "Releasing " + version
        : "No release needed or candidate superseded",
    );
    appendFileSync(GITHUB_OUTPUT, "version=" + version + "\n");
  }
}
