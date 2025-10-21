#!/usr/bin/env bun

import { $ } from 'bun';

const agents = {
    claude: prompt => [
        ['bun', 'cli.last-good-dont-modify.js'],
        '-p',
        prompt,
        '--dangerously-skip-permissions',
        '--output-format=text'
    ],
    codex: prompt => [
        ['codex'],
        'exec',
        '--skip-git-repo-check',
        '--dangerously-bypass-approvals-and-sandbox',
        prompt
    ]
};

const agent = agents['codex'];

async function run(opts = {}, agent) {
    console.log('Run Claude Code against CCR server...');
    // Set up environment variables for the spawned process
    const env = { ...process.env };
    // Pass all arguments after the script name directly to cli.js
    const args = process.argv.slice(3);
    const executable = agent.shift(); // process.env.PRG || './cli.last-good-dont-modify.js';
    const cmd = [...executable, ...agent, ...args];
    console.log(cmd);
    const proc = Bun.spawn(cmd, {
        stdout: 'inherit',
        stderr: 'inherit',
        stdin: 'inherit',
        env
    });
    const exitCode = await proc.exited;
    process.stdout.write('\x1b[?2004l');
    if (!opts.noExit) {
        process.exit(exitCode);
    }
}

async function upgrade() {
    console.log('Upgrading Claude Code...');
    await $`cp ./cli.js ./cli.last-good-dont-modify.js`;
    await $`rm -rf package/`;
    const packResult = await $`npm pack @anthropic-ai/claude-code`;
    // Extract filename from stderr using regex
    const match = packResult.stderr
        .toString()
        .match(/📦\s+@anthropic-ai\/claude-code@(\d+\.\d+\.\d+)/);
    const filename = match
        ? `anthropic-ai-claude-code-${match[1]}.tgz`
        : packResult.stdout.toString().trim();
    await $`tar xvf ${filename}`;
    await $`cp -r package/* .`;
    await $`rm -rf ./package`;
    console.log(`Prettifying....`);
    await $`prettier -w cli.js`;
    //await $`cp cli.js cli.new.js`;
    //await $`git checkout cli.js`;
    //await $`prettier -w cli.new.js`;
    console.log('Upgrade complete!');
}

async function build() {
    await $`bun build --compile --target=bun-darwin-arm64 ./cli.js ./yoga.wasm --outfile release/zebras-macos`;
    await $`bun build --compile --target=bun-linux-x64 ./cli.js ./yoga.wasm --outfile release/zebras-linux`;
    const stdout = await $`ls -la ./release/*`.text();
    console.log('Build completed into ./release/ dir: ', stdout);
}

async function changes() {
    const response = await fetch(
        'https://raw.githubusercontent.com/anthropics/claude-code/refs/heads/main/CHANGELOG.md'
    );
    const text = await response.text();
    const vers = [];
    // Split by ## but skip the first part (which is just "# Changelog\n\n")
    const parts = text.split('##').slice(1);
    for (const part of parts) {
        // Match version number (first line after ##) and the rest of the content
        const match = part.match(/([^\n]+)([\s\S]*)/);
        if (match !== null) {
            const [, ver, txt] = match;
            vers.push([ver.trim(), txt]);
        }
    }
    // Print in reverse order so recent changes appear first
    vers.reverse().forEach(([ver, txt]) => console.log(`## ${ver}${txt}`));
}

async function apply() {
    console.log('Applying changes...');
    // Get all commits from the "start" tag to HEAD that affect cli.js
    const { stdout } = await $`git log --oneline start~1..HEAD -- cli.js`;
    const commits = stdout
        .toString()
        .trim()
        .split('\n')
        .filter(line => line.length > 0);

    // Loop through each commit and show it, starting with the oldest
    for (const commit of commits.reverse()) {
        // Skip commits that start with 'upgrade:'
        if (commit.includes('upgrade:') || commit.includes('update:')) {
            console.log(`\n--- Skipping upgrade commit: ${commit} ---`);
            continue;
        }
        if (commit.includes('tools?:')) {
            console.log(`\n--- Skipping tool commit: ${commit} ---`);
            continue;
        }

        const commitHash = commit.split(' ')[0];
        console.log(`\n--- Showing commit: ${commit} ---`);
        //const { stdout: showOutput } = await $`git show ${commitHash}`;
        const prompt = `
    There's a new baseline cli.js file in this project that will completely replace the commited cli.js, read commit ${commitHash}
    from the git repo and apply the diff to the ./cli.js file. Be smart and don't try to read the entire file ./cli.js since it's very large.
    Be advised that the file variable names may have changed (they are obfuscated),
    and possibly the line positions may be off or far off, so use heuristics when locating how to re-apply the change.

    Focus on what was done on the diff and the code that the change belongs to to decide how to apply your patch.

    Do not commit your patch.
        `;

        //console.log(showOutput.toString());
        await run({ noExit: true }, agent(prompt));
    }

    // Read package.json to extract version
    const packageJson = await Bun.file('package.json').json();
    const versionNumber = packageJson.version;

    // Move cli.new.js to cli.js and commit the changes
    await $`mv cli.new.js cli.js`;
    await $`git add cli.js`;
    await $`git commit -m "upgrade: migrated to version ${versionNumber}"`;

    console.log('Application complete!');
}

async function main() {
    const command = process.argv[2];

    switch (command) {
        case 'upgrade':
        case 'update':
            await upgrade();
            break;
        case 'run':
            await run();
            break;
        case 'apply':
            await apply();
            break;
        case 'build':
            await build();
            break;
        case 'changes':
            await changes();
            break;
        default:
            console.log(
                'Usage: ./builder.js [run|upgrade|update|apply|changes|build]'
            );
            process.exit(1);
    }
}

main();
