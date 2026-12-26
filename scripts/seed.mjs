// Adds the sample people and three accounts you can log in with. LOCAL only.
import { build } from "esbuild";
import { getPlatformProxy } from "wrangler";

const { env, dispose } = await getPlatformProxy();
if (env.APP_ENV !== "local") throw new Error("Only for local use. Copy .dev.vars.example to .dev.vars first.");
const code = (await build({ entryPoints: ["src/server/samples.ts"], bundle: true, format: "esm", write: false })).outputFiles[0].text;
const { addSamples } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
await addSamples(env);
const user = (id, name, gender) => env.DB.prepare("INSERT INTO users (id, email, name, gender, dob, id_status, created_at) VALUES (?,?,?,?,'1995-03-10','approved',?) ON CONFLICT DO NOTHING").bind(id, `${id}@example.com`, name, gender, Date.now());
await env.DB.batch([user("customer", "Sam", "man"), user("admin", "Admin", "woman")]);
await env.DB.prepare("UPDATE users SET email = 'wanjiru@example.com' WHERE id = 'sample-wanjiru'").run();
console.log("Done. Log in as customer@example.com, admin@example.com or wanjiru@example.com.");
await dispose();
