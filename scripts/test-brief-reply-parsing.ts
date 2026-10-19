import { parseBriefReply, type BriefReplyRequest } from "../src/brief/parse-brief-reply.js";

let failures = 0;
function check(text: string, expected: BriefReplyRequest | null) {
  const actual = parseBriefReply(text, 4);
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(ok ? "PASS" : "FAIL", "-", JSON.stringify(text), ok ? "" : `| got ${JSON.stringify(actual)}`);
}

check("link for 2", { action: "link", itemNumber: 2 });
check("give me the links", { action: "link", itemNumber: null });
check("the link for the first one please", { action: "link", itemNumber: 1 });
check("where can I read the fourth", { action: "link", itemNumber: 4 });
check("what is the second one about", { action: "explain", itemNumber: 2 });
check("explain the 3rd", { action: "explain", itemNumber: 3 });
check("tell me about the last one", { action: "explain", itemNumber: 4 });
check("send item two", { action: "explain", itemNumber: 2 });
check("2", { action: "explain", itemNumber: 2 });
check("what about number 9", null);
check("compare 1 and 2", null);
check("what happened on 14 October", null);
check("thanks", null);
check("tell me about the OpenAI one", null);

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);