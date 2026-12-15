## ADDED Requirements

### Requirement: Replaced avatar files are deleted
After a new avatar is saved, the API SHALL delete the user's previous avatar file only when the previous `avatarUrl` is a local `/uploads/avatars/<name>` URL, the name starts with the user's id and a hyphen, the resolved path stays inside the avatar upload directory, and no other user references the same URL. External URLs and any other value SHALL NOT be touched. A missing file SHALL be ignored and any other delete failure SHALL be logged by error code only without failing the request. Uploaded images are stored as received, so EXIF metadata is not stripped.

#### Scenario: Avatar replaced
- **WHEN** a user uploads avatar A and then avatar B
- **THEN** A's URL returns 404 and B is served

#### Scenario: Foreign or external value
- **WHEN** the previous `avatarUrl` is an external URL, a traversal value, or another user's file
- **THEN** no file is deleted
