import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const outputDirectory = join(projectRoot, "dist");

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });

for (const entry of ["index.html", "styles.css", "logo.png", "assets/js", "basics", "hadith", "pillars", "schools"]) {
  await cp(join(projectRoot, entry), join(outputDirectory, entry), { recursive: true });
}

await mkdir(join(outputDirectory, "data"), { recursive: true });
for (const filename of ["hadith-books.json", "pillars.json", "schools.json", "sources.json"]) {
  await cp(join(projectRoot, "data", filename), join(outputDirectory, "data", filename));
}

await mkdir(join(outputDirectory, "assets"), { recursive: true });
await Promise.all([
  build({
    entryPoints: [join(projectRoot, "app.js")],
    outfile: join(outputDirectory, "assets", "app.bundle.js"),
    bundle: true,
    format: "esm"
  }),
  build({
    entryPoints: [join(projectRoot, "assets", "js", "hadith-library.js")],
    outfile: join(outputDirectory, "assets", "hadith-library.bundle.js"),
    bundle: true,
    format: "esm"
  })
]);
