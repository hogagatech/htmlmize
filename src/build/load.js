import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const RUNTIME_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "runtime");
const JSX_SHIM = path.join(RUNTIME_DIR, "jsx-shim.js");

// Aliased factory names: a page that declares its own `h` cannot shadow them.
export const JSX_FACTORY = "__siteH";
export const JSX_FRAGMENT = "__siteFragment";
export const RESOLVE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".json"];

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SKIP = { siteEngineSkip: true };

/**
 * esbuild plugin that gives project code three ways to import a project file:
 *
 *   "../components/Navbar.jsx"     relative       (esbuild built in)
 *   "/components/Navbar.jsx"       root-relative  (the project root, not the disk root)
 *   "@/components/Navbar.jsx"      alias          (config.alias, "@" -> project root by default)
 *
 * Extensions may be omitted. The browser (Vite) side is configured to match in
 * integrations/vite.js.
 */
export function projectResolverPlugin({ root, alias = {} }) {
  const aliases = Object.entries(alias).map(([key, target]) => ({ key, dir: path.resolve(root, target) }));
  return {
    name: "htmlmize:project-resolver",
    setup(api) {
      for (const { key, dir } of aliases) {
        // esbuild uses Go regexes (no lookahead): match the prefix, then check the boundary here.
        api.onResolve({ filter: new RegExp(`^${escapeRegExp(key)}`) }, async args => {
          if (args.pluginData?.siteEngineSkip) return undefined;
          if (args.path !== key && !args.path.startsWith(`${key}/`)) return undefined;
          const result = await api.resolve(dir + args.path.slice(key.length), {
            kind: args.kind, importer: args.importer, resolveDir: root, pluginData: SKIP
          });
          return result.errors.length ? { errors: result.errors } : { path: result.path };
        });
      }

      api.onResolve({ filter: /^\// }, async args => {
        if (args.pluginData?.siteEngineSkip) return undefined;
        // Already a real absolute path inside the project (generated code, entry points).
        if (args.path === root || args.path.startsWith(root + path.sep) || args.path.startsWith(root + "/")) return undefined;
        const result = await api.resolve(path.join(root, args.path), {
          kind: args.kind, importer: args.importer, resolveDir: root, pluginData: SKIP
        });
        // Not a project file: leave it to esbuild as an ordinary absolute path.
        return result.errors.length ? undefined : { path: result.path };
      });
    }
  };
}

export function clearCache(cacheDir) {
  fs.rmSync(cacheDir, { recursive: true, force: true });
}

/**
 * Compile a page/component/config file with esbuild and import it.
 * Gives project files JSX in .js/.jsx, extensionless imports and the three
 * import styles above. npm packages (including "htmlmize") stay external
 * and resolve from node_modules as usual.
 */
export async function compileModule(file, { root, cacheDir, alias = {}, namespace = false }) {
  const result = await build({
    entryPoints: [file],
    absWorkingDir: root,
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "node20",
    packages: "external",
    logLevel: "silent",
    loader: { ".js": "jsx", ".ts": "ts", ".tsx": "tsx", ".css": "empty" },
    resolveExtensions: RESOLVE_EXTENSIONS,
    jsx: "transform",
    jsxFactory: JSX_FACTORY,
    jsxFragment: JSX_FRAGMENT,
    inject: [JSX_SHIM],
    plugins: [projectResolverPlugin({ root, alias })]
  }).catch(error => {
    const first = error.errors?.[0];
    const where = first?.location
      ? `${path.relative(root, path.resolve(root, first.location.file))}:${first.location.line}`
      : path.relative(root, file);
    throw new Error(`Could not compile ${where}: ${first?.text || error.message}`, { cause: error });
  });

  const code = result.outputFiles[0].text;
  const name = crypto.createHash("sha1").update(file).update(code).digest("hex").slice(0, 16);
  fs.mkdirSync(cacheDir, { recursive: true });
  const output = path.join(cacheDir, `${name}.mjs`);
  if (!fs.existsSync(output)) fs.writeFileSync(output, code);

  try {
    const module = await import(pathToFileURL(output).href);
    return namespace ? module : (module.default ?? module);
  } catch (error) {
    throw new Error(`Could not load ${path.relative(root, file)}: ${error.message}`, { cause: error });
  }
}
