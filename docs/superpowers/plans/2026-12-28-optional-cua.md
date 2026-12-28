# Optional Cua Driver implementation plan

**Goal** Keep native controls first. Let Mac users select Cua Driver for desktop jobs.

**Architecture** Select one input backend per job. Keep the voice command, approval and stop paths.

**Tech stack** Electron, TypeScript and the MCP SDK.

**Spec** See ADR 0023.

1. Check pointer movement and text entry in a temporary field. Use cua-driver permissions status --json to check access.
2. Test selection, coordinates and cancellation in test/cua-input.test.ts. Connect input-cua.ts and agent/index.ts. Run npm test -- --maxWorkers=2 --dir test cua-input.test.ts.
3. Add the optional control to shared/settings.ts and renderer/settings.html and settings.ts. Run npm run typecheck.
4. Update both language files, docs/agent.md and ADR 0023. Run npm test -- --maxWorkers=2 --dir test i18n.test.ts settings-window.test.ts.
