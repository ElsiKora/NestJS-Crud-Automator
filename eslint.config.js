import { createConfig } from "@elsikora/eslint-config";

const config = {
	ignores: ["package-lock.json", "yarn.lock", "bun.lock", "pnpm-lock.yaml", "dist", "bin", "build", "out", "www", "public/build", "_site", "release", "node_modules", ".env", ".env.local", ".env.*", "coverage", ".cache", "public", "static", "assets", "uploads", "*.png", "*.jpg", "*.jpeg", "*.gif", "*.svg", "*.ico", "*.md", "*.mdx", "tmp", ".temp", "**/*.d.ts", "**/*.spec.ts", "**/*.test.ts", "**/*.e2e-spec.ts", "__tests__", "test", "tests", ".rollup.cache"],
};

export default [
	config,
	...(await createConfig({
		withCheckFile: true,
		withJavascript: true,
		withJsDoc: true,
		withJson: true,
		withMarkdown: true,
		withNest: true,
		withNode: true,
		withNoSecrets: true,
		withPackageJson: true,
		withPerfectionist: true,
		withPrettier: true,
		withRegexp: true,
		withSonar: true,
		withStylistic: true,
		withTypeorm: true,
		withTypescriptStrict: true,
		withUnicorn: true,
		withYaml: true,
	})),
	{
		files: ["**/*.ts"],
		rules: {
			// The code style of this project writes every type (the `typedef` rule), which this rule of typescript-eslint 8.79 forbids.
			"@elsikora/typescript/no-unnecessary-type-annotations": "off",
		},
	},
];
