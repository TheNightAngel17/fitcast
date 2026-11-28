# Packaged-build settings persistence (issue #24)

Question: does `electron-store` (`app/src/main/settings.ts`) work in a packaged build, or does it need `extraResources`/asar changes (old Known Gap 5)?

## Verified

Built with `npm ci`, `npx electron-vite build`, then `npx electron-builder --dir` (electron-builder 25.1.8, Electron 33.4.11, `win.signAndEditExecutable: false` kept). Output: `app/dist/win-unpacked/` (gitignored via `dist/`). Packaging succeeded with no config change.

- `out/main/index.js` is bundled with `externalizeDepsPlugin()`, so it keeps `require("electron-store")` at runtime.
- `resources/app.asar` contains `out/main/index.js` and `node_modules/electron-store` (8.2.0) plus its runtime deps (`conf`, `atomically`, `dot-prop`, `env-paths`, `debounce-fn`, `ajv`, ...). electron-builder includes production `dependencies` automatically, so the `files` globs (`out/**/*`, `resources/**/*`) do not need to list them.
- electron-store 8.x is pure JS (CommonJS, no native addon), so asar packing is fine and nothing needs `asarUnpack`. Only `usb` (ANT+) is native and lands in `app.asar.unpacked`.
- Source read of electron-store: it writes `<name>.json` under `app.getPath('userData')` (on Windows `%APPDATA%\fitcast\fitcast-settings.json`, from package name `fitcast`; the productName `FitCast` may be used instead). That is a real filesystem directory outside the asar, so it is writable. Writes never target the asar.

## NOT verified

The unpacked `FitCast.exe` was **not launched** in this environment (the sandbox denied running the GUI exe), so the write-quit-relaunch round trip was not performed and the actual settings file path on disk was not observed. The conclusion that persistence works is based on the static packaging evidence above, not on a runtime test.

Suggested manual check: run `FitCast.exe --user-data-dir=<tmp> --remote-debugging-port=9333`, attach via CDP, call `window.api.setSetting('ftp', 321)`, quit, relaunch with the same `--user-data-dir`, call `getSetting('ftp')`, and look for `<tmp>\fitcast-settings.json`.

## Conclusion

No `extraResources`/asar config change is needed. Known Gap 5 in `app/CLAUDE.md` was corrected accordingly.
