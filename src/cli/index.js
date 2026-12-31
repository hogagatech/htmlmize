#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { ENGINE_PACKAGE, ENGINE_ROOT, createSite } from "../build/config.js";
import { describeError, runBuild } from "../build/build.js";
import { clean } from "../build/clean.js";

const HELP = `htmlmize ${ENGINE_PACKAGE.version}

Usage: htmlmize <command> [options]

Commands:
  dev                 Start the dev server with live reload
  build               Production build into dist/
  preview             Serve dist/ locally
  clean               Remove .htmlmize/ and dist/
  create <dir>        Create a new site from the starter template (add --ts for TypeScript)

Options:
  --root <dir>        Project directory (default: current directory)
  --port <n>          Dev/preview port
  --host [addr]       Expose on the network
  --inline-css        (build) inline stylesheets into the HTML
  --inline-js         (build) inline scripts into the HTML
  --trim-css          (build) remove unused CSS rules
  --trim-css          (build) remove unused CSS rules
  --no-minify         (build) skip HTML minification
  -h, --help          Show this help
  -v, --version       Show the version
`;

const VALUE_FLAGS = new Set(["root", "port", "template"]);

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h") flags.help = true;
    else if (arg === "-v") flags.version = true;
    else if (arg.startsWith("--")) {
      const [name, inline] = arg.slice(2).split("=");
      if (VALUE_FLAGS.has(name)) {
        const value = inline ?? argv[++i];
        if (value === undefined) throw new Error(`--${name} needs a value.`);
        flags[name] = value;
      } else if (name === "host") {
        flags.host = inline ?? (argv[i + 1] && !argv[i + 1].startsWith("-") ? argv[++i] : true);
      } else flags[name] = inline ?? true;
    } else positional.push(arg);
  }
  return { flags, positional };
}

function create(dir, template = "starter") {
  if (!dir) throw new Error("Usage: htmlmize create <dir>");
  if (!/^[A-Za-z0-9_-]+$/.test(template)) throw new Error(`Invalid template name "${template}".`);
  const source = path.join(ENGINE_ROOT, "templates", template);
  if (!fs.existsSync(source)) throw new Error(`Unknown template "${template}".`);
  const target = path.resolve(dir);
  if (fs.existsSync(target) && fs.readdirSync(target).length) throw new Error(`${target} already exists and is not empty.`);

  fs.cpSync(source, target, { recursive: true });
  // npm strips .gitignore from published packages, so the template ships it as _gitignore.
  const gitignore = path.join(target, "_gitignore");
  if (fs.existsSync(gitignore)) fs.renameSync(gitignore, path.join(target, ".gitignore"));

  const manifestPath = path.join(target, "package.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  manifest.name = path.basename(target).toLowerCase().replace(/[^a-z0-9-_]/g, "-");
  manifest.dependencies = { ...manifest.dependencies, "htmlmize": `^${ENGINE_PACKAGE.version}` };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  const cd = path.relative(process.cwd(), target) || ".";
  console.log(`Created ${target}\n\nNext:\n  cd ${cd}\n  npm install\n  npm run dev`);
}

async function main() {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  const [command, ...rest] = positional;

  if (flags.version) return console.log(ENGINE_PACKAGE.version);
  if (flags.help || !command || command === "help") return console.log(HELP);

  if (command === "create") return create(rest[0], flags.template ?? (flags.ts ? "starter-ts" : "starter"));

  const root = path.resolve(flags.root ?? process.cwd());
  const port = flags.port === undefined ? undefined : Number(flags.port);
  if (port !== undefined && !Number.isInteger(port)) throw new Error("--port must be a number.");

  switch (command) {
    case "dev": {
      const site = await createSite(root);
      const { createDevServer } = await import("../integrations/vite.js");
      await createDevServer(site, { port, host: flags.host });
      return;
    }
    case "build": {
      const site = await createSite(root);
      await runBuild(site, {
        inlineCss: flags["inline-css"] ? true : undefined,
        inlineJs: flags["inline-js"] ? true : undefined,
        trimCss: flags["trim-css"] ? true : undefined,
        minifyHtml: flags["no-minify"] ? false : undefined
      });
      return;
    }
    case "preview": {
      const site = await createSite(root);
      if (!fs.existsSync(site.dirs.dist)) throw new Error("Nothing to preview. Run `htmlmize build` first.");
      const { preview } = await import("../integrations/vite.js");
      await preview(site, { port, host: flags.host });
      return;
    }
    case "clean": {
      const site = await createSite(root);
      clean(site);
      return console.log("Removed .htmlmize/ and dist/.");
    }
    default:
      throw new Error(`Unknown command "${command}".\n\n${HELP}`);
  }
}

main().catch(error => {
  console.error(`\n✖ ${error.stage ? "BUILD FAILED" : "ERROR"}\n${describeError(error)}`);
  process.exitCode = 1;
});
