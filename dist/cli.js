#!/usr/bin/env node
import { runCli } from "./cli-commands.js";
const result = await runCli(process.argv.slice(2));
if (result.stdout) {
    process.stdout.write(result.stdout);
}
if (result.stderr) {
    process.stderr.write(result.stderr);
}
if (result.exitCode !== 0) {
    process.exit(result.exitCode);
}
//# sourceMappingURL=cli.js.map