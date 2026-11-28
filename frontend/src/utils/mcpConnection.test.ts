import { describe, it, expect } from 'vitest';
import { buildClaudeCodeCommand, mcpServerUrl, TOKEN_PLACEHOLDER } from './mcpConnection';

describe('mcpServerUrl', () => {
  it('adds the route to the given origin', () => {
    expect(mcpServerUrl('https://bar.example.com')).toBe('https://bar.example.com/api/mcp');
  });

  it('defaults to the origin of the page', () => {
    expect(mcpServerUrl()).toBe(`${window.location.origin}/api/mcp`);
  });
});

describe('buildClaudeCodeCommand', () => {
  it('registers the server with the token in the Authorization header', () => {
    expect(buildClaudeCodeCommand('https://bar.example.com/api/mcp', 'carta_abc')).toBe(
      'claude mcp add --transport http carta https://bar.example.com/api/mcp --header "Authorization: Bearer carta_abc"',
    );
  });

  it('keeps the placeholder to replace', () => {
    expect(buildClaudeCodeCommand('http://localhost/api/mcp', TOKEN_PLACEHOLDER)).toContain(
      'Bearer <token>"',
    );
  });
});
