# Spec Delta

## ADDED Requirements

### Requirement: Form tab layout

The Form tab SHALL group the model's name, active state, publication status and description in a General block, with the full-width description last. A long description SHALL remain fully viewable and editable. Below the small breakpoint the endpoint URL and request example SHALL use the full width with their copy action underneath, and the request example SHALL keep its line breaks.

#### Scenario: Phone width
- **WHEN** a saved model's Form tab is opened at 320px or 375px
- **THEN** each copy button is below its value and the page does not scroll horizontally
