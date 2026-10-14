import {
  finishWorkingOnMessage,
  isOverlapped,
  startWorkingOnMessage,
} from "../src/telegram/track-overlapping-messages.js";

const chat = 1;

startWorkingOnMessage(chat, 100);
console.log("1) single message ->", isOverlapped(chat, 100), "(expect false)");
finishWorkingOnMessage(chat, 100);

startWorkingOnMessage(chat, 201);
startWorkingOnMessage(chat, 202);
console.log("2) two arrive together ->", isOverlapped(chat, 201), isOverlapped(chat, 202), "(expect true true)");
finishWorkingOnMessage(chat, 201);
finishWorkingOnMessage(chat, 202);

startWorkingOnMessage(chat, 300);
finishWorkingOnMessage(chat, 300);
startWorkingOnMessage(chat, 301);
console.log("3) one after another ->", isOverlapped(chat, 301), "(expect false)");
finishWorkingOnMessage(chat, 301);

const four = [401, 402, 403, 404];
for (const id of four) startWorkingOnMessage(chat, id);
console.log("4) burst of four ->", four.map((id) => isOverlapped(chat, id)), "(expect all true)");
for (const id of four) finishWorkingOnMessage(chat, id);

startWorkingOnMessage(chat, 500);
startWorkingOnMessage(chat, 501);
finishWorkingOnMessage(chat, 500);
console.log("5) second still tagged after first finishes ->", isOverlapped(chat, 501), "(expect true)");
finishWorkingOnMessage(chat, 501);

startWorkingOnMessage(1, 600);
startWorkingOnMessage(2, 601);
console.log("6) two different chats ->", isOverlapped(1, 600), isOverlapped(2, 601), "(expect false false)");
finishWorkingOnMessage(1, 600);
finishWorkingOnMessage(2, 601);