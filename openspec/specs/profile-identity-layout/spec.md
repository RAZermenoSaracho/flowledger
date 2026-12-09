# profile-identity-layout Specification

## Purpose

Defines the Profile identity header and General account summary so users can scan account identity, find account details, and use Profile reliably across screen sizes and themes.

## Requirements

### Requirement: Profile header contains identity summary only
The Profile page SHALL keep the profile picture, full name, email address, and current plan pill in its persistent header. The displayed full name SHALL have no visible “Name” label; the name editing control SHALL retain an accessible name. Preferred currency and member-since information SHALL be presented in General rather than the header.

#### Scenario: Header and General placement
- **WHEN** a user views Profile with account details loaded
- **THEN** the header shows the profile picture, full name without a visible Name label, email, and plan pill, while General shows preferred currency and member-since information

### Requirement: Profile layout uses available width responsively
The Profile identity summary SHALL use the available content width without horizontal page overflow at a 375 CSS-pixel viewport and at a 1280 CSS-pixel viewport. Long names and email addresses SHALL wrap or otherwise remain readable without compressing the profile picture or clipping the plan pill. Layout, text, and controls SHALL remain legible in both light and dark themes.

#### Scenario: Narrow mobile viewport with long identity values
- **WHEN** Profile is displayed at 375 CSS pixels with a long name and email in either theme
- **THEN** identity text remains readable, the profile picture and plan pill remain visible, and the page has no horizontal overflow

#### Scenario: Desktop viewport
- **WHEN** Profile is displayed at 1280 CSS pixels in either theme
- **THEN** the identity summary and General details use the available content area without an unintended narrow column or clipped content

### Requirement: Existing profile interactions remain available
Relocating account details SHALL preserve profile picture upload, name and email editing, validation feedback, save and cancel behavior, and Profile tab navigation. Changing or displaying preferred currency SHALL preserve its existing behavior.

#### Scenario: Edit and save identity
- **WHEN** a user edits a valid name or email and saves the change
- **THEN** the existing save flow persists the edit and returns to the updated identity display

#### Scenario: Cancel invalid or unsaved identity edit
- **WHEN** a user cancels an unsaved identity edit or receives existing field validation feedback
- **THEN** the existing cancel and validation behavior remains available

#### Scenario: Change profile picture and navigate tabs
- **WHEN** a user selects a profile picture or switches Profile tabs
- **THEN** the existing avatar upload selection and tab navigation behavior remains available

### Requirement: Profile runs on the shared Form View
Profile SHALL use `useFormDraft`, `FormView` and `EditableField` from `editable-form-view`, and SHALL NOT keep its own copy of the draft, dirty, save, cancel, error or unload-guard lifecycle. `useProfileDetails` SHALL supply only Profile's `initial`, `validate` and `save` plus its display helpers. The save SHALL keep the sequence email, then profile, then avatar. The avatar file SHALL be a field of the draft, so choosing one makes the draft dirty and Save uploads it. The email-change password prompt SHALL remain, opened through the view's `onSave`. Preferences, Security and Subscription tabs SHALL keep their own independent mutations. `GeneralTab` SHALL keep an open children area below its details.

#### Scenario: No behavior loss
- **WHEN** a user edits name, email or currency, picks an avatar, switches tabs, cancels or saves
- **THEN** each field is directly editable with no Edit button, and every pre-migration capability remains, including the draft surviving tab switches and the avatar uploading on Save

#### Scenario: Email change
- **WHEN** a user saves a changed email
- **THEN** the current-password prompt appears before any change is sent

#### Scenario: Section appended to General
- **WHEN** another change adds a child section to `GeneralTab`
- **THEN** it renders below the existing details without touching the draft

### Requirement: Profile header omits the email

The Profile header SHALL show the avatar, name, plan and any saved error, and SHALL NOT display or edit the email. The email SHALL remain an editable field in the General tab, saved through the same draft and password-prompt flow.

#### Scenario: No email under the name
- **WHEN** the Profile is opened
- **THEN** the header shows no email, and the email field is in the General tab

### Requirement: Replaced avatar files are deleted
After a new avatar is saved, the API SHALL delete the user's previous avatar file only when the previous `avatarUrl` is a local `/uploads/avatars/<name>` URL, the name starts with the user's id and a hyphen, the resolved path stays inside the avatar upload directory, and no other user references the same URL. External URLs and any other value SHALL NOT be touched. A missing file SHALL be ignored and any other delete failure SHALL be logged by error code only without failing the request. Uploaded images are stored as received, so EXIF metadata is not stripped.

#### Scenario: Avatar replaced
- **WHEN** a user uploads avatar A and then avatar B
- **THEN** A's URL returns 404 and B is served

#### Scenario: Foreign or external value
- **WHEN** the previous `avatarUrl` is an external URL, a traversal value, or another user's file
- **THEN** no file is deleted
