## ADDED Requirements

### Requirement: Saved theme applies before first paint

The saved theme preference SHALL be applied to the document by a synchronous script in the page head, before the app bundle loads, so the page never paints in the wrong theme.

#### Scenario: Dark preference on load
- **WHEN** a user whose saved preference is dark, or system with a dark OS, loads the app
- **THEN** the `dark` class and dark color scheme are set before first paint

#### Scenario: Light preference on a dark OS
- **WHEN** a user whose saved preference is light loads the app on a dark OS
- **THEN** the document stays in the light theme
