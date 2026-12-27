export interface SimpleChatMessage {
  role?: string;
  content?: string;
}

export interface GoalRequirementItem {
  requirement: string;
  stageIds: string[];
}

/**
 * Extracts concise, user-focused highlights from goal/ideas advisor chat history
 * so requirements discussed in chat are never dropped during roadmap generation.
 */
export function formatUserChatRequirements(
  history: unknown,
  label: string,
  maxMessages = 14,
  maxChars = 4500
): string {
  if (!Array.isArray(history) || history.length === 0) return '';
  const cleaned = (history as SimpleChatMessage[])
    .filter((m) => m && typeof m.content === 'string' && m.content.trim().length > 0)
    .slice(-maxMessages);
  if (cleaned.length === 0) return '';

  // Keep user messages in full priority (longer per-message limit than assistant replies)
  const lines: string[] = [];
  let totalLen = 0;
  for (const m of cleaned) {
    const isUser = m.role !== 'assistant';
    const limit = isUser ? 900 : 320;
    const text = String(m.content || '').replace(/\s+/g, ' ').trim().slice(0, limit);
    if (!text) continue;
    const line = `${isUser ? '- کاربر' : '- مشاور'}: ${text}`;
    if (totalLen + line.length > maxChars) {
      if (isUser && totalLen < maxChars) {
        lines.push(line.slice(0, Math.max(0, maxChars - totalLen)));
      }
      break;
    }
    lines.push(line);
    totalLen += line.length + 1;
  }
  if (lines.length === 0) return '';
  return `${label}:\n${lines.join('\n')}`;
}

/**
 * Validates and deduplicates goalRequirements returned by AI against the real stage IDs.
 */
export function sanitizeGoalRequirements(
  raw: unknown,
  validStageIds: Set<string>,
  limit = 24
): GoalRequirementItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: GoalRequirementItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as { requirement?: unknown; stageIds?: unknown };
    const requirement = String(obj.requirement ?? '').trim().slice(0, 260);
    if (!requirement) continue;
    const key = requirement.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const stageIds = Array.isArray(obj.stageIds)
      ? Array.from(
          new Set(
            obj.stageIds
              .map((id) => String(id ?? '').trim())
              .filter((id) => id && validStageIds.has(id))
          )
        ).slice(0, 6)
      : [];
    out.push({ requirement, stageIds });
    if (out.length >= limit) break;
  }
  return out;
}
