// The route a question reached, as one short label.
export function routeOf(r) {
  if (r.kind === 'answer') return `answer:${r.intent}`;
  if (r.kind === 'tool') return `tool:${r.tool.name}:${r.tool.args.orderId}`;
  if (r.gapId) return `gap:${r.gapId}`;
  return `${r.kind}:${r.reason}`;
}
