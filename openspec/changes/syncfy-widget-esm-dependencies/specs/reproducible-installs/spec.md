## ADDED Requirements

### Requirement: Syncfy widget dependencies are lockfile-controlled
The web app SHALL load the Syncfy widget through its package entry point so that every third-party library the widget uses is bundled from the versions in `package-lock.json`. The app SHALL NOT load a vendor pre-bundled build (the UMD file) that carries its own copies of those libraries.

#### Scenario: Patched library reaches the build
- **WHEN** the lockfile pins a patched vue-i18n and the web app is built
- **THEN** the built output contains only that vue-i18n version, not the version the widget's UMD file embeds

#### Scenario: Widget stays out of the main chunk
- **WHEN** the web app is built
- **THEN** the widget code is in a lazily loaded chunk fetched when a connect or resync flow opens
