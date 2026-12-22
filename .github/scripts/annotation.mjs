// A workflow command must stay on one line, and file names and tool messages
// come from the pull request: escape them as @actions/core does.
function escapeData(value) {
  return String(value).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

function escapeProperty(value) {
  return escapeData(value).replaceAll(':', '%3A').replaceAll(',', '%2C');
}

/** GitHub annotation, e.g. annotation('error', { file, line, title }, 'message'). */
export function annotation(level, properties, message) {
  const list = Object.entries(properties)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `${name}=${escapeProperty(value)}`)
    .join(',');
  return `::${level}${list && ` ${list}`}::${escapeData(message)}`;
}
