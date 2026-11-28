/** Placeholder the admin replaces with a token, in the command shown before any token exists. */
export const TOKEN_PLACEHOLDER = '<token>';

/**
 * Where the MCP server answers: the public address of this page, which is the one behind a
 * reverse proxy, with the path of the route. Same host and port as the site.
 */
export function mcpServerUrl(origin: string = window.location.origin): string {
  return `${origin}/api/mcp`;
}

/** The command that registers the server in Claude Code. */
export function buildClaudeCodeCommand(serverUrl: string, token: string): string {
  return `claude mcp add --transport http carta ${serverUrl} --header "Authorization: Bearer ${token}"`;
}
