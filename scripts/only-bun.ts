// preinstall guard: this repo only supports bun.
if (!process.env.npm_config_user_agent?.startsWith("bun")) {
  console.error("This repo uses bun. Run `bun install`.");
  process.exit(1);
}
