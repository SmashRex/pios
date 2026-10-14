// In-memory record of the owner's messages the bot is still working on.
const inProgress = new Map<number, Set<number>>(); // chat id -> message ids
const overlapped = new Set<string>(); // "chatId:messageId"

// Call when the bot starts working on a message.
// If another message in the same chat is still unfinished, all of them are marked as overlapping.
export function startWorkingOnMessage(chatId: number, messageId: number) {
  const messages = inProgress.get(chatId) ?? new Set<number>();
  inProgress.set(chatId, messages);
  messages.add(messageId);

  if (messages.size > 1) {
    for (const id of messages) overlapped.add(`${chatId}:${id}`);
  }
}

// True if this message overlapped with another unfinished message.
export function isOverlapped(chatId: number, messageId: number): boolean {
  return overlapped.has(`${chatId}:${messageId}`);
}

// Call when the bot has finished with a message, whether or not it replied.
export function finishWorkingOnMessage(chatId: number, messageId: number) {
  const messages = inProgress.get(chatId);
  messages?.delete(messageId);
  if (messages && messages.size === 0) inProgress.delete(chatId);
  overlapped.delete(`${chatId}:${messageId}`);
}