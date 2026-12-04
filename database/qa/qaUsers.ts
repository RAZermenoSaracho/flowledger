/** Indexes the configured viewer and QA users by their scenario actor keys. */
export function indexQaUsers(rows: { id: string; username: string }[], viewerUsername: string): Record<string, string> {
  return Object.fromEntries(rows.flatMap(({ id, username }) => {
    if (username === viewerUsername) return [["viewer", id]];
    if (username.startsWith("ui_qa_")) return [[username.slice("ui_qa_".length), id]];
    return [];
  }));
}
